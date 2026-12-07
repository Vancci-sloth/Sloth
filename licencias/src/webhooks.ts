/** Webhooks y verificación de firmas de Mercado Pago, NOWPayments y Stripe. */
import { iguales, mp, nowpayments, type Env, type Fila, type PagoCripto, type PagoMp } from './base.ts'
import { extras } from './extras.ts'
import { firmaDeStripe, sesion, type SesionStripe } from './stripe.ts'

/** Lo que trajo un aviso, por si la búsqueda aún no lo ve: el pago de Mercado Pago, los pagos de cripto o las sesiones de Stripe. */
export type Otros = { mp?: PagoMp; cripto?: PagoCripto[]; sesiones?: SesionStripe[] }
type Refrescar = (env: Env, fila: Fila, otros?: Otros) => Promise<Fila>

/**
 * Un aviso de Mercado Pago: llega con cada cobro o cambio de estado. Se procesa antes de responder `ok` para que
 * Mercado Pago reintente si falla D1 o su propia API.
 */
export async function webhook(req: Request, env: Env, url: URL, refrescar: Refrescar): Promise<Response> {
  const c = (await req.json().catch(() => ({}))) as { type?: string; data?: { id?: string | number } }
  const id = url.searchParams.get('data.id') ?? (c.data?.id === undefined ? '' : String(c.data.id))
  const tipo = url.searchParams.get('type') ?? c.type ?? ''
  if (!id || !(await firmaDeMercadoPago(req.headers.get('x-signature'), req.headers.get('x-request-id'), id, env.MP_WEBHOOK_SECRET)))
    return new Response('Firma inválida', { status: 401 })
  await aviso(env, tipo, id, refrescar)
  return new Response('ok')
}

async function aviso(env: Env, tipo: string, id: string, refrescar: Refrescar) {
  if (tipo === 'payment') {
    const p = await mp<PagoMp>(env, 'GET', `/v1/payments/${encodeURIComponent(id)}`)
    const fila = p.external_reference ? await env.DB.prepare('SELECT * FROM licencias WHERE id = ?').bind(p.external_reference).first<Fila>() : null
    // Los cobros de las suscripciones también avisan aquí: esos los cuenta su suscripción.
    if (fila?.preferencia) await refrescar(env, fila, { mp: p })
    return
  }
  let preapproval: string | undefined
  if (tipo === 'subscription_preapproval') preapproval = id
  if (tipo === 'subscription_authorized_payment') preapproval = (await mp<{ preapproval_id?: string }>(env, 'GET', `/authorized_payments/${encodeURIComponent(id)}`)).preapproval_id
  if (!preapproval) return
  const fila = await env.DB.prepare('SELECT * FROM licencias WHERE preapproval = ?').bind(preapproval).first<Fila>()
  if (fila) await refrescar(env, fila)
}

/**
 * Un aviso de NOWPayments: llega con cada cambio de un pago. Se comprueba su firma y se lee el pago de su API, que dice
 * de qué fila es (`order_id`), antes de responder `ok` para que reintente si falla D1.
 */
export async function webhookCripto(req: Request, env: Env, refrescar: Refrescar): Promise<Response> {
  const a = (await req.json().catch(() => null)) as { payment_id?: number | string } | null
  if (!a || !(await firmaDeNowpayments(a, req.headers.get('x-nowpayments-sig'), env.NOWPAYMENTS_IPN_SECRET))) return new Response('Firma inválida', { status: 401 })
  const id = String(a.payment_id ?? '')
  if (/^\d+$/.test(id)) await avisoCripto(env, id, refrescar)
  return new Response('ok')
}

async function avisoCripto(env: Env, id: string, refrescar: Refrescar) {
  const p = await nowpayments<PagoCripto>(env, 'GET', `/v1/payment/${id}`)
  const fila = p.order_id ? await env.DB.prepare('SELECT * FROM licencias WHERE id = ?').bind(p.order_id).first<Fila>() : null
  if (fila?.cripto) await refrescar(env, fila, { cripto: [p] })
}

/**
 * Un aviso de Stripe. Se comprueba su firma y se procesa antes de responder `ok`: si D1 o Stripe fallan, Stripe
 * reintenta y no se pierden reembolsos ni contracargos (`charge.*`).
 */
export async function webhookStripe(req: Request, env: Env, refrescar: Refrescar): Promise<Response> {
  const texto = await req.text()
  if (!(await firmaDeStripe(req.headers.get('stripe-signature'), texto, env.STRIPE_WEBHOOK_SECRET, Date.now()))) return new Response('Firma inválida', { status: 401 })
  const e = JSON.parse(texto) as AvisoStripe
  await avisoStripe(env, e, refrescar)
  return new Response('ok')
}

interface AvisoStripe {
  type?: string
  data?: {
    object?: {
      id?: string
      client_reference_id?: string | null
      metadata?: Record<string, string>
      payment_intent?: string | null
      refunded?: boolean
      status?: string
    }
  }
}

async function avisoStripe(env: Env, e: AvisoStripe, refrescar: Refrescar) {
  const tipo = e.type ?? ''
  const o = e.data?.object ?? {}
  if (await (await extras()).avisoStripe?.(env, tipo, o)) return
  const porId = (id: string | null | undefined) => (id ? env.DB.prepare('SELECT * FROM licencias WHERE id = ?').bind(id).first<Fila>() : null)
  if (tipo.startsWith('checkout.session.') && o.id) {
    const fila = await porId(o.client_reference_id)
    // Se vuelve a leer: el aviso podría ser viejo.
    if (fila?.stripe) await refrescar(env, fila, { sesiones: [await sesion(env, o.id)] })
    return
  }
  if (tipo.startsWith('customer.subscription.') && o.id) {
    const fila = (await env.DB.prepare('SELECT * FROM licencias WHERE stripe = ?').bind(o.id).first<Fila>()) ?? (await porId(o.metadata?.licencia))
    if (fila?.stripe) await refrescar(env, fila)
    return
  }
  // Un reembolso completo, o un contracargo cerrado: el pago deja de valer (o vuelve a valer, si se ganó).
  const estado = tipo === 'charge.refunded' && o.refunded ? 'refunded' : tipo === 'charge.dispute.closed' ? (o.status === 'lost' ? 'charged_back' : o.status === 'won' ? 'approved' : '') : ''
  if (!estado || !o.payment_intent) return
  const pago = await env.DB.prepare('SELECT licencia FROM stripe_pagos WHERE intento = ?').bind(o.payment_intent).first<{ licencia: string }>()
  if (!pago) return
  await env.DB.prepare('UPDATE stripe_pagos SET estado = ? WHERE intento = ?').bind(estado, o.payment_intent).run()
  const fila = await porId(pago.licencia)
  if (fila) await refrescar(env, fila)
}

/**
 * La firma de un aviso de NOWPayments (`x-nowpayments-sig`): el HMAC-SHA512 en hex, con la clave de los avisos, del
 * aviso en JSON con sus llaves en orden alfabético, también las de adentro.
 */
export async function firmaDeNowpayments(aviso: unknown, firma: string | null, secreto: string | undefined): Promise<boolean> {
  if (!firma || !secreto?.trim()) return false
  const ordenado = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(ordenado) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordenado((v as Record<string, unknown>)[k])])) : v
  const llave = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto.trim()), { name: 'HMAC', hash: 'SHA-512' }, false, ['sign'])
  const hex = [...new Uint8Array(await crypto.subtle.sign('HMAC', llave, new TextEncoder().encode(JSON.stringify(ordenado(aviso)))))].map((b) => b.toString(16).padStart(2, '0')).join('')
  return iguales(hex, firma.trim().toLowerCase())
}

/**
 * La firma de un aviso: `x-signature` trae `ts` y `v1`, el HMAC-SHA256 en hex de `id:<data.id>;request-id:<x-request-id>;ts:<ts>;`
 * con la clave secreta de los webhooks. El `data.id` alfanumérico va en minúsculas.
 */
export async function firmaDeMercadoPago(cabecera: string | null, solicitud: string | null, id: string, secreto: string | undefined): Promise<boolean> {
  if (!cabecera || !solicitud || !secreto) return false
  const partes = Object.fromEntries(cabecera.split(',').map((p) => p.split('=').map((s) => s.trim())))
  if (!partes.ts || !partes.v1) return false
  const manifiesto = `id:${/^[a-z0-9]+$/i.test(id) ? id.toLowerCase() : id};request-id:${solicitud};ts:${partes.ts};`
  const llave = await crypto.subtle.importKey('raw', new TextEncoder().encode(secreto), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const firma = [...new Uint8Array(await crypto.subtle.sign('HMAC', llave, new TextEncoder().encode(manifiesto)))].map((b) => b.toString(16).padStart(2, '0')).join('')
  return iguales(firma, partes.v1)
}
