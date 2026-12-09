/** Tipos, constantes y ayudantes compartidos por todo el Worker de cobro y comunidad (`licencias/src/`). */
import { DE_APOYO } from './planes.ts'
import { htmlDeCorreo } from './plantilla-correo.ts'

export interface Env {
  DB: D1Database
  DESCARGAS: R2Bucket
  /** La llave de `npm run publicar`, que solo vive en GitHub (el secreto PUBLICAR): sube versiones y lo puede todo. */
  PUBLICAR?: string
  /**
   * La llave del creador en su computadora (%APPDATA%\lafabrica\licencias\admin.txt): la comunidad, las voces y los apoyos a
   * mano, pero no publicar. Ahí la leen sus agentes, y con ella no se reparte una versión a todos.
   */
  ADMIN?: string
  /** Las suscripciones de Mercado Pago: `prueba`, la vendedora de prueba (`MP_ACCESS_TOKEN`); `produccion`, la real. */
  MP_MODO: 'prueba' | 'produccion'
  MP_ACCESS_TOKEN: string
  MP_ACCESS_TOKEN_PRODUCCION?: string
  MP_WEBHOOK_SECRET?: string
  /** La llave secreta de Stripe, que cobra la tarjeta: con `sk_live_` de verdad; con `sk_test_`, en su modo de prueba. Sin ella (o sin la de sus avisos), no se ofrece. */
  STRIPE_SECRET_KEY?: string
  /** El secreto de firma (`whsec_…`) del webhook de Stripe. */
  STRIPE_WEBHOOK_SECRET?: string
  /** El cobro con cripto: `prueba`, el sandbox de NOWPayments; `produccion`, de verdad. Sin su llave, no se ofrece. */
  NOWPAYMENTS_MODO: 'prueba' | 'produccion'
  NOWPAYMENTS_API_KEY?: string
  /** La clave de sus avisos (IPN), con la que firman cada uno. */
  NOWPAYMENTS_IPN_SECRET?: string
  /** La llave privada Ed25519 en PKCS8 y base64. */
  FIRMA: string
  /** La app de Google de La Fábrica para YouTube (`src/youtube.ts`), solo para quien apoya. Sin las dos, no se ofrece. */
  YOUTUBE_CLIENT_ID?: string
  YOUTUBE_CLIENT_SECRET?: string
  /** La dirección de este Worker, para la página a la que vuelve el cliente tras pagar. */
  ORIGEN: string
  /** El apoyo de cada mes con menos de `PRECIO_CADA` personas, y hasta donde le baja a cada quien (`escalera.ts`). */
  PRECIO_MENSUAL: number
  /** El de 12 y el de 6 meses, pagados de una vez. */
  PRECIO_ANUAL: number
  PRECIO_SEMESTRAL: number
  /** La escalera: cuánto sube el apoyo por cada `PRECIO_CADA` personas que apoyan, y cuánto le baja a cada quien cada mes. Sin ellos, no hay. */
  PRECIO_SUBE?: number
  PRECIO_SUBE_MXN?: number
  PRECIO_CADA?: number
  /** Lo menos que se apoya con el monto que elija cada quien, al mes o de una vez. */
  APOYO_MINIMO: number
  /** Desde cuánto al mes es un apoyo grande: su insignia en la comunidad. */
  APOYO_GRANDE: number
  /** La moneda de esos precios (p. ej. `USD`). */
  MONEDA: string
  /** Los mismos, en pesos, para quien paga con Mercado Pago (solo cobra en MXN). */
  PRECIO_MENSUAL_MXN: number
  PRECIO_ANUAL_MXN: number
  PRECIO_SEMESTRAL_MXN: number
  APOYO_MINIMO_MXN: number
  APOYO_GRANDE_MXN: number
  /** Con cripto, lo menos que se apoya con el monto elegido: NOWPayments no acepta menos en las redes más usadas. */
  APOYO_MINIMO_CRIPTO: number
  /** Los lugares gratis de por vida que se dieron cuando La Fábrica se vendía: ya no se dan. */
  GRATIS: number
  /** Las primeras personas que apoyan, fundadoras (hasta `FUNDADORES_HASTA` si se pone, una fecha ISO). */
  FUNDADORES: number
  FUNDADORES_HASTA?: string
  /** Para los correos (avisos de cobro y folios). Sin ella, no se mandan: se anotan en el registro. */
  RESEND_API_KEY?: string
  /** De quién salen (`La Fábrica <avisos@lafabrica.invalid>`, dominio verificado en Resend) y adónde se responden. */
  CORREO_DE: string
  CORREO_RESPUESTA: string
  /**
   * Las llaves de socio de Voices Cloning (`pk_live_…`), cada una su cuenta y su saldo: `VOICES_PK_LIVE` y, si hay más,
   * `VOICES_PK_LIVE_2`, `_3`… Sin ninguna, la app no ofrece sus voces (`voz.ts`).
   */
  VOICES_PK_LIVE?: string
  [llave: `VOICES_PK_LIVE_${number}`]: string | undefined
  /** Los créditos de voz con que se da de alta a cada quien la primera vez que abre las voces de Voices Cloning. */
  VOZ_CREDITOS?: number
  /** Con `"1"`, las voces de Voices Cloning son solo del creador, aunque alguien más tenga créditos. */
  VOZ_SOLO_CREADOR?: string
  /** Con `"1"`, la app del celular solo abre a quien apoya hoy (`celular.ts`). */
  CELULAR_SOLO_APOYO?: string
  /**
   * Con `"1"`, todo lo que era de quien apoya es de todos (`gratis`): los estilos y los modelos 3D de la comunidad, el
   * dictado, la app de YouTube, la app del celular y las versiones nuevas desde el primer día. Ver docs/MONETIZACION.md.
   */
  TODO_GRATIS?: string
  /**
   * Las llaves de Deepgram de La Fábrica para el dictado de quien apoya (`dictado.ts`): `DEEPGRAM_API_KEY` y, si hay más,
   * `DEEPGRAM_API_KEY_2`, `_3`…, que se usan en orden y se saltan al acabarse. Sin ninguna, no se ofrece.
   */
  DEEPGRAM_API_KEY?: string
  [llave: `DEEPGRAM_API_KEY_${number}`]: string | undefined
  /** Los minutos que dicta cada quien al día con esas llaves; 30 si no se pone. */
  DICTADO_MINUTOS?: number
  /** Con menos saldo que esto (en dólares), una llave se salta; 0.05 si no se pone. */
  DICTADO_SALDO_MINIMO?: number
}

/**
 * `anual` y `semestral`: 12 y 6 meses pagados de una vez; `unico`: un apoyo de una vez, que vale un mes; `gratis`: un
 * lugar gratis de por vida, de cuando La Fábrica se vendía; `cuenta`: una cuenta gratis, sin apoyo.
 */
export type Plan = 'mensual' | 'anual' | 'semestral' | 'unico' | 'gratis' | 'cuenta'
/**
 * Los de Mercado Pago, `gratis` para un lugar gratis de por vida o una cuenta (para quitárselos, `cancelled`) y
 * `pagado` para un año pagado de una vez, que vale hasta `pagado_hasta` sin renovarse.
 * `vetada`: la bloqueó el creador, a mano; su correo ya no entra a la comunidad ni abre otra cuenta.
 */
export type Estado = 'pending' | 'authorized' | 'paused' | 'cancelled' | 'gratis' | 'pagado' | 'vetada'

export interface Fila {
  id: string
  clave: string
  email: string
  plan: Plan
  monto: number
  /** La moneda de `monto`: la de `MONEDA` al crearse. */
  moneda: string
  fundador: number
  preapproval: string | null
  enlace: string | null
  estado: Estado
  pagado_hasta: string | null
  autorizada: string | null
  creada: string
  revisada: string | null
  acepto: string | null
  terminos: string | null
  folio: string | null
  cancelada: string | null
  avisado_para: string | null
  /** Cuándo aceptó Resend el correo con la clave. Vacía con el pago ya confirmado: el cron lo reintenta (`reenviarClaves`). */
  clave_enviada?: string | null
  /** El modo (`produccion` o `prueba`) con que se creó. */
  modo: string
  /** Un año pagado de una vez con Mercado Pago: el último pago de Checkout Pro que se abrió para ella. */
  preferencia: string | null
  /** Pagada con cripto (el mes, el año o de una vez): la última factura de NOWPayments que se abrió para ella. */
  cripto: string | null
  /** Pagada con tarjeta, en Stripe: su última sesión de Checkout (`cs_…`) y, pagado el mensual, su suscripción (`sub_…`). */
  stripe: string | null
  /** El enlace de Fundador con que se abrió (`enlaces_fundador`): al confirmarse el primer pago, ya no sirve a nadie más. */
  enlace_fundador?: string | null
  /** Lo pagado de más cuando el apoyo bajó a $10, en días (`bajar-apoyo.ts`): en lo pagado de una vez, se suman a sus pagos. */
  extra_dias?: number
  /** Hasta cuándo vale con esos días: una suscripción no baja de ahí al volver a leerse. */
  extra_hasta?: string | null
  /** La suscripción de Mercado Pago que se pausó para no cobrar antes de `extra_hasta`: el cron la reanuda ese día. */
  reanudar?: string | null
  extra_avisado?: string | null
  /** Hasta dónde baja su cobro de cada mes, en su moneda (`escalera.ts`); vacío, no baja. */
  piso?: number | null
  /** El `pagado_hasta` del mes con que ya bajó: una vez por cada mes pagado. */
  bajado?: string | null
}

/** Lo que el cobro guarda de una suscripción o de los pagos del año. `hasta`: su próximo cobro o su fin, si se sabe. */
export interface Lectura {
  estado: Estado
  hasta?: string
}

/** Un año (o un mes, el apoyo `unico` y el mensual con cripto) pagado de una vez, con Mercado Pago, cripto o tarjeta: no se renueva solo. */
export const deUnaVez = (f: Pick<Fila, 'preferencia' | 'cripto' | 'stripe' | 'plan'>) => !!(f.preferencia || f.cripto || (f.stripe && f.plan !== 'mensual'))
/** Quién cobra la suscripción de la fila, o quién cobró el primer año: para los correos y la página de gracias. */
export const pasarela = (f: Pick<Fila, 'preapproval' | 'preferencia' | 'cripto' | 'stripe'>) => (f.stripe ? 'Stripe' : f.cripto ? 'NOWPayments' : 'Mercado Pago')

/** Cuántos se han unido: los lugares gratis tomados y las suscripciones pagadas alguna vez (de ellas, las de fundador). */
export interface Cuenta {
  fundadores: number
  /** Las que apoyan hoy con el precio de Fundador o más, cada mes o una vez: pagadas y sin vencer, aunque ya cancelaran. */
  apoyan: number
}

export type Tarifas = Pick<
  Env,
  | 'FUNDADORES'
  | 'FUNDADORES_HASTA'
  | 'PRECIO_MENSUAL'
  | 'PRECIO_ANUAL'
  | 'PRECIO_SEMESTRAL'
  | 'PRECIO_SUBE'
  | 'PRECIO_SUBE_MXN'
  | 'PRECIO_CADA'
  | 'APOYO_MINIMO'
  | 'APOYO_GRANDE'
  | 'MONEDA'
  | 'PRECIO_MENSUAL_MXN'
  | 'PRECIO_ANUAL_MXN'
  | 'PRECIO_SEMESTRAL_MXN'
  | 'APOYO_MINIMO_MXN'
  | 'APOYO_GRANDE_MXN'
>

/** Lo que cuesta el apoyo en una moneda: el sugerido al mes, los 6 y los 12 meses, y de cuánto a cuánto se elige. */
export interface Precios {
  /** El apoyo de hoy, con las personas que apoyan: lo que paga el primer mes quien entra. */
  mensual: number
  /** Hasta dónde le baja, y lo que cuesta con menos de `cada` personas. */
  base: number
  /** Cuánto sube por cada `cada` personas y cuánto baja cada mes; 0 sin escalera. */
  paso: number
  anual: number
  semestral: number
  minimo: number
  grande: number
  maximo: number
  moneda: string
}

/** Con qué se paga: tarjeta (Stripe, en `MONEDA`), Mercado Pago (en pesos) o cripto (NOWPayments, en `MONEDA`). */
export type Pasarela = 'mercadopago' | 'tarjeta' | 'cripto'

export interface Preapproval {
  id: string
  status: string
  init_point?: string
  next_payment_date?: string
  external_reference?: string
}

/** Un pago de Mercado Pago, con lo que se lee de él. */
export interface PagoMp {
  id: number
  status: string
  transaction_amount: number
  currency_id: string
  date_approved?: string | null
  external_reference?: string | null
}

/** Un pago de NOWPayments: el que hace el cliente con la moneda que eligió en la factura. `order_id` es su fila. */
export interface PagoCripto {
  payment_id: number | string
  payment_status: string
  price_amount: number
  price_currency: string
  order_id?: string | null
  updated_at?: string
}

const MP = 'https://api.mercadopago.com'
const NOWPAYMENTS = { produccion: 'https://api.nowpayments.io', prueba: 'https://api-sandbox.nowpayments.io' }
export const DIA = 24 * 3600_000
/** Sin internet, La Fábrica sigue abierta hasta una semana desde la última respuesta. */
const SIN_CONEXION = 7 * DIA
/** Las computadoras que pueden usar una clave a la vez: las que preguntaron en los últimos `VISTO`. */
export const EQUIPOS = 2
const VISTO = 30 * DIA
/** 32 letras y números sin los que se confunden (0, 1, I, O). */
const ALFABETO = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export const CLAVE = /^SLOTH(-[2-9A-HJ-NP-Z]{4}){4}$/
export const EQUIPO = /^[\w-]{8,64}$/
export const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** Quién vende, al pie de cada correo (art. 76 Bis III de la LFPC): su nombre, domicilio y contacto están en los términos de la página, no aquí. */
const PROVEEDOR = 'La Fábrica, de Vancci · Quién vende, su domicilio y su contacto: https://lafabrica.invalid/terminos'

export class Rechazo extends Error {
  status: number
  /** Lo que dijo la pasarela: para decidir en el código, nunca para el cliente (puede traer pedazos de una llave). */
  detalle?: string
  constructor(status: number, mensaje: string, detalle?: string) {
    super(mensaje)
    this.status = status
    this.detalle = detalle
  }
}

/**
 * Si una fila de `licencias` hace fundadora a su correo: un apoyo de Fundador pagado y sin vencer (al acabarse lo pagado,
 * el lugar se libera; desde el 6 de noviembre de 2026, para todos), o un lugar gratis de por vida que sigue en pie. `t` es
 * el nombre de la tabla en la consulta.
 */
export function esFundador(t: string) {
  return `((${t}.fundador = 1 AND ${t}.autorizada IS NOT NULL AND julianday(${t}.pagado_hasta) > julianday('now')) OR (${t}.plan = 'gratis' AND ${t}.estado = 'gratis'))`
}

/** Si La Fábrica es gratis para todos (`TODO_GRATIS`): entonces todos «apoyan» y no hay nada cerrado. */
export const gratis = (env: Pick<Env, 'TODO_GRATIS'>) => env.TODO_GRATIS === '1'

/**
 * Si un correo apoya hoy, como lo ve la comunidad (la insignia de `comunidad.ts`, que abre la tienda de estilos): un
 * apoyo suyo pagado y sin vencer, o su lugar gratis de por vida. Va firmado en su licencia (`firmada`).
 */
export async function apoyaHoy(env: Env, email: string): Promise<boolean> {
  if (gratis(env)) return true
  return !!(await env.DB.prepare(
    `SELECT 1 FROM licencias l WHERE l.email = ? AND l.plan IN (${DE_APOYO}, 'gratis') AND l.modo = 'produccion'
     AND (${esFundador('l')} OR julianday(l.pagado_hasta) > julianday('now')) LIMIT 1`
  )
    .bind(email)
    .first())
}

/**
 * Si quien pregunta apoya hoy: la app manda su clave y su computadora (`x-sloth-clave`, `x-sloth-equipo`); la clave vale
 * en esa computadora y su correo tiene un apoyo vigente (mensual, de 6 o 12 meses o de una vez) o un lugar gratis de por vida.
 */
export async function apoya(req: Request, env: Env): Promise<boolean> {
  if (gratis(env)) return true
  const clave = (req.headers.get('x-sloth-clave') ?? '').replace(/\s+/g, '').toUpperCase()
  const equipo = req.headers.get('x-sloth-equipo') ?? ''
  if (!CLAVE.test(clave) || !EQUIPO.test(equipo)) return false
  const ahora = Date.now()
  const suya = await env.DB.prepare('SELECT l.email, l.estado, l.pagado_hasta FROM licencias l JOIN equipos e ON e.clave = l.clave WHERE l.clave = ? AND e.equipo = ?')
    .bind(clave, equipo)
    .first<Pick<Fila, 'email' | 'estado' | 'pagado_hasta'>>()
  if (!suya || !vigencia(suya, ahora).activa) return false
  const { results } = await env.DB.prepare(`SELECT estado, pagado_hasta FROM licencias WHERE email = ? AND plan IN (${DE_APOYO}, 'gratis')`)
    .bind(suya.email)
    .all<Pick<Fila, 'estado' | 'pagado_hasta'>>()
  return results.some((f) => vigencia(f, ahora).activa)
}

/** `iso` más `dias` días, en ISO. */
export function masDias(iso: string, dias: number): string {
  return dias ? new Date(Date.parse(iso) + dias * DIA).toISOString() : iso
}

/**
 * Si abre La Fábrica y hasta cuándo, sin volver a preguntar. Autorizada, abre mientras Stripe o Mercado Pago la mantengan así
 * (reintentan los cobros que fallan y la cancela si no puede); cancelada, en pausa o pagada de una vez, hasta el fin de
 * lo pagado. Un lugar gratis abre siempre.
 */
export function vigencia(f: Pick<Fila, 'estado' | 'pagado_hasta'>, ahora: number): { activa: boolean; hasta: number } {
  const pagado = f.pagado_hasta ? Date.parse(f.pagado_hasta) : 0
  if (f.estado === 'authorized' || f.estado === 'gratis') return { activa: true, hasta: ahora + SIN_CONEXION }
  if (pagado > ahora) return { activa: true, hasta: Math.min(pagado, ahora + SIN_CONEXION) }
  return { activa: false, hasta: ahora }
}

/**
 * Anota que `?2` usa la clave `?1` si las demás vistas desde `?4` son menos de `?5`. Contar y anotar es un solo paso:
 * si fueran dos, varias computadoras que piden a la vez pasarían todas el conteo.
 */
export const EQUIPO_NUEVO =
  'INSERT INTO {tabla} (clave, equipo, visto) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM {tabla} WHERE clave = ?1 AND equipo != ?2 AND visto > ?4) < ?5 ON CONFLICT (clave, equipo) DO UPDATE SET visto = excluded.visto'

/** Guarda que esta computadora (o este celular, con `tabla`) usa la clave. `false` si ya la usan `max` otras. */
export async function recordarEquipo(env: Env, clave: string, equipo: string, ahora: number, tabla: 'equipos' | 'celulares' = 'equipos', max = EQUIPOS): Promise<boolean> {
  const r = await env.DB.prepare(EQUIPO_NUEVO.replaceAll('{tabla}', tabla))
    .bind(clave, equipo, new Date(ahora).toISOString(), new Date(ahora - VISTO).toISOString(), max)
    .run()
  return r.meta.changes > 0
}

export async function porClave(env: Env, valor: unknown): Promise<Fila> {
  const clave = String(valor ?? '').replace(/\s+/g, '').toUpperCase()
  const fila = CLAVE.test(clave) ? await env.DB.prepare('SELECT * FROM licencias WHERE clave = ?').bind(clave).first<Fila>() : null
  if (!fila) throw new Rechazo(404, 'No encontramos esa clave. Revisa que esté bien escrita.')
  return fila
}

export function equipoDe(c: Record<string, unknown>): string {
  const equipo = String(c.equipo ?? '')
  if (!EQUIPO.test(equipo)) throw new Rechazo(400, 'Falta el identificador de esta computadora.')
  return equipo
}

/** `SLOTH-XXXX-XXXX-XXXX-XXXX`: 80 bits al azar. */
export function nuevaClave(): string {
  return `SLOTH-${letras(16).match(/.{4}/g)!.join('-')}`
}

/** `n` letras y números al azar de `ALFABETO` (5 bits cada uno). */
export function letras(n: number): string {
  return [...crypto.getRandomValues(new Uint8Array(n))].map((b) => ALFABETO[b % 32]).join('')
}

/**
 * Anota algo que `quien` hizo (`tipo`) si en el último día lleva menos de `max`: contar y anotar es un solo paso, así
 * que varias peticiones a la vez no se lo saltan, y borrar lo hecho no lo devuelve (migración 0012).
 */
export const CUPO = 'INSERT INTO cupos (quien, tipo, creado) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM cupos WHERE quien = ?1 AND tipo = ?2 AND creado > ?4) < ?5'

export async function cupo(env: Env, quien: string, tipo: string, max: number): Promise<boolean> {
  const ahora = Date.now()
  const r = await env.DB.prepare(CUPO).bind(quien, tipo, new Date(ahora).toISOString(), new Date(ahora - DIA).toISOString(), max).run()
  return r.meta.changes > 0
}

/** Anota el aviso a `?1` de tipo `?2` si no se le dio en la última semana (`?5`); 0 cambios si ya se le dio. */
export const VIGILAR =
  'INSERT INTO vigilados (email, tipo, motivo, avisado) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (email, tipo) DO UPDATE SET motivo = excluded.motivo, avisado = excluded.avisado WHERE vigilados.avisado < ?5'
export const BLOQUEADA = 'Bloqueamos tu cuenta por actividad sospechosa.'

/**
 * Le avisa por correo a `email` que se vio actividad sospechosa en su cuenta (`motivo`) y que queda vigilada, o que se
 * bloqueó, con copia a soporte. Una vez por semana de cada cosa. Un correo que falla no detiene lo demás.
 */
export async function vigilar(env: Env, email: string, motivo: string, bloqueada = false): Promise<void> {
  const ahora = Date.now()
  const tipo = bloqueada ? 'bloqueada' : 'vigilada'
  const r = await env.DB.prepare(VIGILAR).bind(email, tipo, motivo, new Date(ahora).toISOString(), new Date(ahora - 7 * DIA).toISOString()).run()
  if (!r.meta.changes) return
  const suyo = bloqueada
    ? [`${BLOQUEADA} Ya no entra a la comunidad, y con este correo no se abre otra.`]
    : [`Detectamos actividad sospechosa en tu cuenta: ${motivo}.`, 'Desde ahora tu cuenta queda vigilada. Si sigue, la bloqueamos y ya no entras a la comunidad.']
  await Promise.all([
    correo(env, email, 'Actividad sospechosa en tu cuenta de La Fábrica', ['Hola:', ...suyo, 'Si crees que es un error, responde a este correo.']),
    correo(env, env.CORREO_RESPUESTA, `Cuenta ${tipo}: ${email}`, [`${email}: ${motivo}.`, bloqueada ? 'Ya estaba bloqueada; se le avisó.' : 'Se le avisó que queda vigilada.'])
  ]).catch((e) => console.error('Correo de vigilancia', e instanceof Error ? e.message : e))
}

/** La conexión de quien pide, resumida: para su cupo, sin guardar su IP. */
export async function conexion(req: Request): Promise<string> {
  return `ip:${await resumen(`sloth:${redDe(req.headers.get('cf-connecting-ip') ?? '')}`)}`
}

/** `texto` resumido (SHA-256, sus primeros 12 bytes en hex): para contar sin guardar la IP ni el correo. */
export async function resumen(texto: string): Promise<string> {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto)))].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * La red de una IP, para los cupos: una IPv4 entera; de una IPv6, su /64, porque una sola conexión casera tiene 2^64
 * direcciones y con cada una se saltaría el cupo.
 */
export function redDe(ip: string): string {
  if (!ip.includes(':')) return ip
  const [antes, despues] = ip.toLowerCase().split('::')
  const a = antes ? antes.split(':') : []
  const d = despues === undefined ? [] : despues ? despues.split(':') : []
  const grupos = despues === undefined ? a : [...a, ...Array(Math.max(0, 8 - a.length - d.length)).fill('0'), ...d]
  return `${grupos
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`
}

/** Si pide quien publica, con la llave `PUBLICAR`. */
export const conLlave = (req: Request, env: Env) => !!env.PUBLICAR && iguales(req.headers.get('authorization') ?? '', `Bearer ${env.PUBLICAR}`)

/** Si pide el creador: con su llave `ADMIN`, o con la de publicar, que también lo es. */
export const delCreador = (req: Request, env: Env) => conLlave(req, env) || (!!env.ADMIN && iguales(req.headers.get('authorization') ?? '', `Bearer ${env.ADMIN}`))

/** Compara sin cortar en la primera diferencia: el tiempo no dice cuánto se acertó. */
export function iguales(a: string, b: string): boolean {
  let distinta = a.length ^ b.length
  for (let i = 0; i < a.length; i++) distinta |= a.charCodeAt(i) ^ (b.charCodeAt(i) || 0)
  return distinta === 0
}

function tokenMp(env: Env): string {
  const token = env.MP_MODO === 'produccion' ? env.MP_ACCESS_TOKEN_PRODUCCION : env.MP_ACCESS_TOKEN
  if (!token) throw new Error(`Falta el token de Mercado Pago del modo ${env.MP_MODO}.`)
  return token
}

export async function mp<T>(env: Env, metodo: string, ruta: string, cuerpo?: unknown, extra: Record<string, string> = {}): Promise<T> {
  const r = await fetch(`${MP}${ruta}`, {
    method: metodo,
    headers: { authorization: `Bearer ${tokenMp(env)}`, 'content-type': 'application/json', ...extra },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
  })
  const datos = (await r.json().catch(() => ({}))) as { message?: string }
  if (!r.ok) {
    // Solo el estado y el mensaje: nada del cliente.
    console.error('Mercado Pago', metodo, ruta.replace(/\?.*$/, '').replace(/\/[\w-]{12,}$/, '/…'), r.status, datos.message ?? '')
    throw new Rechazo(r.status, 'Mercado Pago no respondió bien. Intenta otra vez en un momento.', datos.message)
  }
  return datos as T
}

/** Una llamada a NOWPayments, con su llave del modo de hoy. */
export async function nowpayments<T>(env: Env, metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  if (!env.NOWPAYMENTS_API_KEY) throw new Error(`Falta la llave de NOWPayments del modo ${env.NOWPAYMENTS_MODO}.`)
  const r = await fetch(`${NOWPAYMENTS[env.NOWPAYMENTS_MODO]}${ruta}`, {
    method: metodo,
    headers: { 'x-api-key': env.NOWPAYMENTS_API_KEY, 'content-type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
  })
  const datos = (await r.json().catch(() => ({}))) as { message?: string }
  if (!r.ok) {
    // Solo el estado y el mensaje: nada del cliente.
    console.error('NOWPayments', metodo, ruta.replace(/\/\d+$/, '/…'), r.status, datos.message ?? '')
    throw new Rechazo(r.status, 'NOWPayments no respondió bien. Intenta otra vez en un momento.', datos.message)
  }
  return datos as T
}

export async function cuerpo(req: Request): Promise<Record<string, unknown>> {
  const c = await req.json().catch(() => null)
  if (!c || typeof c !== 'object') throw new Rechazo(400, 'Petición inválida.')
  return c as Record<string, unknown>
}

export function base64(texto: string): Uint8Array {
  return Uint8Array.from(atob(texto), (c) => c.charCodeAt(0))
}

export function json(datos: unknown, status = 200, cabeceras: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(datos), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...cabeceras } })
}

/** Manda un correo con Resend. `false` si no hay llave todavía: se anota y no se marca como enviado. */
export async function correo(env: Env, para: string, asunto: string, parrafos: string[], idempotencia?: string): Promise<boolean> {
  if (!env.RESEND_API_KEY) {
    console.log('Correo sin mandar (falta RESEND_API_KEY):', asunto)
    return false
  }
  const pie = `${PROVEEDOR} · ${env.CORREO_RESPUESTA}`
  // El texto se viste solo, con los colores de La Fábrica (`plantilla-correo.ts`); `text` queda para quien no lee HTML.
  const html = htmlDeCorreo(asunto, parrafos, { origen: env.ORIGEN, pie: PROVEEDOR, respuesta: env.CORREO_RESPUESTA, interno: para === env.CORREO_RESPUESTA })
  const cuerpo = JSON.stringify({ from: env.CORREO_DE, to: [para], reply_to: env.CORREO_RESPUESTA, subject: asunto, text: [...parrafos, '', pie].join('\n\n'), html })
  const llave = idempotencia ?? crypto.randomUUID()
  // Con demasiados a la vez (429) o una falla suya (5xx), Resend pide volver a intentar: dos veces más, con pausa.
  for (let intento = 0; ; intento++) {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      // Resend pide un User-Agent, y el fetch de un Worker no manda ninguno. La llave de idempotencia, la misma en cada
      // intento de este correo, evita mandarlo dos veces si un intento sí llegó pero su respuesta no.
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, 'content-type': 'application/json', 'user-agent': 'sloth-licencias', 'idempotency-key': llave },
      body: cuerpo
    })
    if (r.ok) return true
    if (intento < 2 && (r.status === 429 || r.status >= 500)) {
      await new Promise((listo) => setTimeout(listo, 1500 * (intento + 1)))
      continue
    }
    throw new Error(`Resend respondió ${r.status}: ${(await r.text()).slice(0, 200)}`)
  }
}

/** «21 de noviembre de 2026», en la hora de la Ciudad de México. */
export function fecha(iso: string): string {
  return new Date(iso).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'America/Mexico_City' })
}
