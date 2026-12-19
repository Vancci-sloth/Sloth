/**
 * El cobro de Sloth: el apoyo mensual, de 6 meses o anual con Stripe, Mercado Pago o cripto, las cuentas gratis y la
 * clave que revisa la app (`server/licencia.ts`). Sloth es gratis: el apoyo es opcional y quita el recordatorio de la
 * app. La página (sloth.vancci.org) suscribe desde el navegador (`POST /suscribir`, que da el enlace de pago) y,
 * pagada, `/gracias` enseña el instalador; la clave llega por correo. La app crea una cuenta gratis con su `equipo`
 * (`plan: 'gratis'`, que da una de plan `cuenta`) para entrar a la comunidad; su clave solo llega por correo (`unirse`).
 * Al abrir y cada pocas horas, Sloth pregunta cómo va su clave (`POST /licencia`). La respuesta va firmada con `FIRMA`
 * (Ed25519): Sloth la guarda y, sin internet, vale hasta su `hasta` sin que se pueda alargar a mano.
 *
 * En D1, `licencias` (una por suscripción o lugar gratis) y `equipos` (las computadoras de cada clave, `EQUIPOS` como
 * mucho). Cada cobro de una fila de una vez suma sus meses (`mesesDe`), y el cron avisa antes de que se acabe con un
 * enlace para pagar el siguiente (`/renovar`), con la misma clave.
 *
 * También se paga con Mercado Pago (`pasarela: 'mercadopago'`), que solo cobra en pesos (`mxn` en `/precio`): el
 * mensual es una suscripción (`preapproval`) y el año o el apoyo de una vez, un pago de Checkout Pro (`preferencia`),
 * con OXXO, SPEI y meses sin intereses. Se leen, se cancelan y avisan (`POST /webhook`) en Mercado Pago.
 * Con tarjeta (`pasarela: 'tarjeta'`) cobra Stripe (`stripe.ts`), en `MONEDA` y con tarjetas de cualquier país: el
 * mensual es una suscripción y el año o el apoyo de una vez, un pago suelto de Stripe Checkout (`stripe`). Se leen, se
 * cancelan y avisan (`POST /webhook/stripe`) allá.
 * Y con cripto (`pasarela: 'cripto'`), en NOWPayments y en `MONEDA`: no hay cobro automático, así que el mes, el año y
 * el apoyo de una vez son cada uno una factura (`cripto`) que se paga con la moneda que se elija, desde Binance o
 * cualquier wallet. El mensual vale un mes por pago y, como el año, el cron avisa antes de que se acabe con el enlace
 * del siguiente. Cada aviso (`POST /webhook/cripto`) trae un pago, que se vuelve a leer de su API y se guarda en
 * `cripto_pagos`.
 *
 * El apoyo sugerido cuesta lo mismo para todos (`PRECIO_MENSUAL`, `PRECIO_SEMESTRAL` o `PRECIO_ANUAL`). Desde el 4 de
 * noviembre de 2026 el mensual también va con el monto que elija cada quien (desde `APOYO_MINIMO`; con `APOYO_GRANDE` o
 * más, la insignia de apoyo grande), y hay un apoyo de una vez (`unico`): una orden como la del año, que vale un mes.
 * Desde el 28 de noviembre de 2026 `APOYO_MINIMO` es el precio de Fundador: ya no se apoya con menos (antes, desde $1), y
 * un apoyo de una vez de menos no se repite (`renovar`). Vuelve el anual y llega el semestral; desde el 30 de noviembre, a
 * $100 y $55 (1,999 y 1,099 MXN).
 * Ser Fundador (`fundador`) da más beneficios que a quien llega después. Lo es quien paga el precio de Fundador
 * (`PRECIO_MENSUAL`) o más, cada mes o una vez, mientras lo pagado no vence (`esFundador`): al vencer, el lugar se libera.
 * Por la página son `FUNDADORES` lugares como mucho (llenos, la página solo enseña el grande y «Lo que gustes»); con un enlace
 * de invitación del creador (`enlaces_fundador`, que da `npm run fundador`), que es de una sola persona y deja de servir
 * con su primer pago, la página ofrece el precio de Fundador aunque los lugares estén ocupados. Cada suscripción conserva el monto y la moneda con que se creó: las de antes
 * del 30 de octubre de 2026 siguen en pesos; las nuevas, en `MONEDA`. Desde el 13 de noviembre de 2026 el apoyo es uno
 * solo, de $10 (199 MXN), que es también el de Fundador: las de más bajaron a $10 y lo pagado de más se les dio como
 * tiempo (`bajar-apoyo.ts`). Desde el 18 de noviembre de 2026 ese precio es una escalera (`escalera.ts`): sube
 * `PRECIO_SUBE` por cada `PRECIO_CADA` personas que apoyan, y a quien entra con el precio del día le baja lo mismo cada
 * mes hasta `PRECIO_MENSUAL`, que sigue siendo el de Fundador y el que cuenta en `apoyan`.
 * Cuando Sloth se vendía, las primeras personas se unieron gratis de por vida (plan `gratis`, `GRATIS` como mucho): son
 * fundadoras como las primeras que apoyan (`esFundador`), con lo nuevo `ANTICIPO` antes y sin el recordatorio. Ya no se
 * dan.
 *
 * También da el instalador: `GET /descargar` es la última versión, libre; la de Mac (Intel), la de Mac con Apple Silicon,
 * la de Mac con macOS 12 y la de Linux, con `?so=mac`, `?so=mac-arm64`, `?so=mac12` y `?so=linux` (también en `/version`). Está en R2
 * (`DESCARGAS`) y lo sube `npm run publicar` por partes, con `PUBLICAR`: pesa más de lo que aceptan wrangler (300 MiB)
 * y una petición a un Worker (100 MB). `ultima.json` dice cuál es la última. Y las actualizaciones de la app instalada
 * (electron-updater): `GET /actualizaciones/latest.yml` dice cuál es la nueva (quien apoya la recibe `ANTICIPO` antes:
 * a los demás se les sigue dando la anterior, que se guarda en `anterior/` al publicar; el creador la da a todos antes,
 * en un live, con `liberar`, y la app lo ve en su vistazo a `GET /ultima`), y de su instalador baja solo los pedazos
 * que cambiaron, con el mapa de bloques de cada versión (`.blockmap`). Se quedan los mapas de todas, los últimos
 * instaladores y el de la anterior; si este falta, a todos se les da la última.
 *
 * Lo que pide la Ley Federal de Protección al Consumidor (art. 76 Bis VIII y IX) para un cobro recurrente: suscribirse
 * exige aceptar el cobro automático y los términos (se guarda cuándo y qué versión), cancelar da un folio, y el cron de
 * cada mañana avisa por correo (Resend) al menos 5 días antes de cada cobro. El año pagado de una vez no tiene cobro
 * automático: se aceptan sus términos y el pago único.
 *
 * Y la comunidad (`/comunidad/*`, en `comunidad.ts`), de quien tiene una licencia activa, y la voz de Voices Cloning
 * (`/voz/*`, en `voz.ts`), que guarda aquí la llave del socio. Y la copia de cada Sloth, para traerla a otra computadora
 * con la misma clave (`/respaldo*`, en `respaldo.ts`). Y la vigía (`/vigia/*`, en `vigia.ts`): las Sloth de los clientes
 * avisan, sin decir quiénes son, cuando Google Flow o AI Studio les fallan, y la del creador lo lee.
 */
import { actualizarCelular } from './actualizar-celular.ts'
import {
  BLOQUEADA,
  CLAVE,
  CUPO,
  DIA,
  EMAIL,
  EQUIPO,
  EQUIPOS,
  EQUIPO_NUEVO,
  Rechazo,
  VIGILAR,
  apoya,
  apoyaHoy,
  base64,
  conLlave,
  conexion,
  correo,
  cuerpo,
  cupo,
  deUnaVez,
  delCreador,
  equipoDe,
  esFundador,
  fecha,
  iguales,
  json,
  letras,
  masDias,
  mp,
  nowpayments,
  nuevaClave,
  pasarela,
  porClave,
  recordarEquipo,
  redDe,
  resumen,
  vigencia,
  vigilar,
  type Cuenta,
  type Env,
  type Estado,
  type Fila,
  type Lectura,
  type PagoCripto,
  type PagoMp,
  type Pasarela,
  type Plan,
  type Preapproval,
  type Precios,
  type Tarifas
} from './base.ts'
import { celular } from './celular.ts'
import { aLaVista, comunidad, creditos, olvidarSueltos } from './comunidad.ts'
import {
  actualizaciones,
  deTodos,
  descargar,
  instaladorDe,
  liberada,
  liberar,
  publicar,
  rangoDe,
  servir,
  sistema,
  sistemaDelBinario,
  sistemaDelYml,
  sobran,
  ultimaLigera,
  ultimaPara,
  versionDe
} from './descargas.ts'
import { guardado } from './guardado.ts'
import { gracias, renovacion } from './paginas.ts'
import { SIN_COBRAR, cancelarStripe, cancelarYaStripe, leerStripe, modoStripe, pagoDeSesion, sesion, sesionStripe, suscripcionStripe, type PagoStripe } from './stripe.ts'
import { extras } from './extras.ts'
import { olvidarRegistroVoz, vigilarVoz, voz } from './voz.ts'
import { dictado, olvidarDictado } from './dictado.ts'
import { entregarRifas } from './rifa.ts'
import { avisoCorreo } from './aviso-correo.ts'
import { bajarApoyo, reanudarPausadas } from './bajar-apoyo.ts'
import { bajarCadaMes, comoBaja, comoSigue, pasoEn, precioDe, siVuelves, tuPrecioSeQueda } from './escalera.ts'
import { olvidarRespaldos, respaldo } from './respaldo.ts'
import { olvidarSenales, vigia } from './vigia.ts'
import { LOGO_PNG } from './logo-correo.ts'
import { HOST_ENTRADA, olvidarWeb, web } from './web.ts'
import { firmaDeMercadoPago, firmaDeNowpayments, webhook, webhookCripto, webhookStripe, type Otros } from './webhooks.ts'
import { youtube } from './youtube.ts'
import { DE_APOYO, mesesDe, porMeses } from './planes.ts'

export { DE_APOYO, mesesDe } from './planes.ts'
export {
  BLOQUEADA,
  CLAVE,
  CUPO,
  EMAIL,
  EQUIPO,
  EQUIPO_NUEVO,
  Rechazo,
  VIGILAR,
  apoya,
  apoyaHoy,
  conLlave,
  conexion,
  correo,
  cuerpo,
  cupo,
  deUnaVez,
  delCreador,
  esFundador,
  fecha,
  iguales,
  json,
  letras,
  masDias,
  mp,
  nuevaClave,
  pasarela,
  porClave,
  recordarEquipo,
  redDe,
  vigencia,
  vigilar,
  type Cuenta,
  type Env,
  type Estado,
  type Fila,
  type Lectura,
  type PagoMp,
  type Precios
}
export { deTodos, instaladorDe, liberada, liberar, rangoDe, servir, sistema, sistemaDelBinario, sistemaDelYml, sobran, versionDe }
export { firmaDeMercadoPago, firmaDeNowpayments }

/** El modo activo del entorno (`produccion` o `prueba`), según Stripe o Mercado Pago. */
export const modoActivo = (env: Pick<Env, 'STRIPE_SECRET_KEY' | 'MP_MODO'>): 'prueba' | 'produccion' => (env.STRIPE_SECRET_KEY ? modoStripe(env) : env.MP_MODO)

/** Lo más que se apoya de una sola vez con el monto que elija cada quien, en cada moneda. */
const APOYO_MAXIMO: Record<string, number> = { USD: 1000, MXN: 20000 }

/**
 * El estado de un pago de NOWPayments, con el nombre de Mercado Pago que entiende `leerPagos`. Vale desde que la red lo
 * confirmó (`confirmed`), aunque NOWPayments aún no lo mande a la wallet; el que pagó de menos (`partially_paid`) no
 * vale: se arregla con soporte.
 */
const COBRO_CRIPTO: Record<string, string> = {
  waiting: 'pending',
  confirming: 'pending',
  confirmed: 'approved',
  sending: 'approved',
  finished: 'approved',
  partially_paid: 'rejected',
  failed: 'rejected',
  expired: 'rejected',
  cancelled: 'rejected',
  refunded: 'refunded'
}
/** Los pagos que valen: aprobados, o en reclamo mientras no se resuelva en contra (entonces pasan a `charged_back`). */
const VALEN = new Set(['approved', 'in_mediation'])
/** Cada cuánto se vuelve a leer de Stripe o Mercado Pago una suscripción al revisarla; pendiente, casi siempre (esperan el pago). */
const REVISAR = 6 * 3600_000
const REVISAR_PENDIENTE = 10_000
/** Las cuentas gratis que se piden (o se vuelven a pedir) desde una misma conexión en un día. */
const CUENTAS_AL_DIA = 5
/** Los correos de cuenta que recibe una misma dirección en un día: pedirla otra vez no manda correos sin fin. */
const CORREOS_AL_DIA = 3
/** Los pagos que se abren desde una misma conexión en un día (un doble clic no cuenta: reusa el de la última hora). */
const PAGOS_AL_DIA = 20
/** La versión de los términos que acepta el cliente: la fecha de su «Última actualización» (sloth.vancci.org/terminos). */
const TERMINOS = /^\d{4}-\d{2}-\d{2}$/

/** Un enlace de invitación de Fundador que sigue en pie (`enlaces_fundador`): sin revocar y sin que nadie haya pagado con él. */
async function enlaceFundador(env: Env, codigo: unknown): Promise<boolean> {
  if (typeof codigo !== 'string' || !/^[A-Za-z0-9]{8,32}$/.test(codigo)) return false
  return !!(await env.DB.prepare('SELECT 1 FROM enlaces_fundador WHERE codigo = ? AND revocado IS NULL AND usado IS NULL').bind(codigo).first())
}
/** Se avisa del cobro cuando faltan esto o menos días: el cron corre cada mañana, así que el aviso llega con 6 o 7. */
const AVISO = 7 * DIA
/** Lo que la página de Sloth llama desde el navegador. */
const PUBLICAS = new Set(['/precio', '/version', '/suscribir', '/creditos'])

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url)
    // La entrada de Sloth en la web tiene su propio dominio, donde no vive nada más (src/web.ts).
    if (url.hostname === HOST_ENTRADA) {
      url.pathname = `/web${url.pathname === '/' ? '' : url.pathname}`
      return web(req, env, url).catch((e) => (e instanceof Rechazo ? json({ error: e.message }, e.status) : json({ error: 'Algo falló. Intenta otra vez en un momento.' }, 500)))
    }
    if (!PUBLICAS.has(url.pathname)) return atender(req, env, ctx, url)
    // La página de Sloth (sloth.vancci.org) enseña el precio y la versión, y suscribe: también sus errores se leen.
    const r =
      req.method === 'OPTIONS'
        ? new Response(null, { status: 204, headers: { 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' } })
        : await atender(req, env, ctx, url)
    r.headers.set('access-control-allow-origin', '*')
    return r
  },

  /** Cada 10 minutos, las claves que no salieron, los premios de la rifa y si se cayeron las voces; cada mañana, el aviso de los cobros que vienen. */
  async scheduled(evento: ScheduledController, env: Env, ctx: ExecutionContext) {
    if (evento.cron === '*/10 * * * *') {
      ctx.waitUntil(reenviarClaves(env).catch((e) => console.error('Claves sin mandar', e instanceof Error ? e.message : e)))
      ctx.waitUntil(entregarRifas(env, ctx).catch((e) => console.error('Premios de la rifa', e instanceof Error ? e.message : e)))
      ctx.waitUntil(reanudarPausadas(env).catch((e) => console.error('Reanudar pausadas', e instanceof Error ? e.message : e)))
      ctx.waitUntil(vigilarVoz(env).catch((e) => console.error('Vigilar la voz', e instanceof Error ? e.message : e)))
      return
    }
    ctx.waitUntil(avisarCobros(env).catch((e) => console.error('Avisos de cobro', e instanceof Error ? e.message : e)))
    ctx.waitUntil(env.DB.prepare('DELETE FROM cupos WHERE creado < ?').bind(new Date(Date.now() - 2 * DIA).toISOString()).run())
    ctx.waitUntil(olvidarRegistroVoz(env).catch((e) => console.error('Registro de la voz', e instanceof Error ? e.message : e)))
    ctx.waitUntil(olvidarDictado(env).catch((e) => console.error('Uso del dictado', e instanceof Error ? e.message : e)))
    ctx.waitUntil(olvidarSueltos(env).catch((e) => console.error('Archivos sueltos de la comunidad', e instanceof Error ? e.message : e)))
    ctx.waitUntil(olvidarRespaldos(env).catch((e) => console.error('Copias que nadie renueva', e instanceof Error ? e.message : e)))
    ctx.waitUntil(olvidarWeb(env).catch((e) => console.error('Sloth en la web', e instanceof Error ? e.message : e)))
    ctx.waitUntil(olvidarSenales(env).catch((e) => console.error('Señales de la vigía', e instanceof Error ? e.message : e)))
  }
} satisfies ExportedHandler<Env>

async function atender(req: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response> {
  try {
    if (req.method === 'GET' && url.pathname === '/precio') return json(await precios(env, url.searchParams.get('fundador') ?? undefined))
    // Los Fundadores que pidieron salir en los créditos de la página.
    if (req.method === 'GET' && url.pathname === '/creditos') return json({ fundadores: await creditos(env) })
    // El logo de los correos (`plantilla-correo.ts`).
    if (req.method === 'GET' && url.pathname === '/correo/sloth.png')
      return new Response(Uint8Array.from(atob(LOGO_PNG), (c) => c.charCodeAt(0)), {
        headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' }
      })
    if (req.method === 'GET' && url.pathname === '/version') return json(await ultimaPara(req, env, sistema(url.searchParams.get('so'))))
    if (req.method === 'GET' && url.pathname === '/ultima') return await ultimaLigera(req, env, ctx, sistema(url.searchParams.get('so')))
    if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname === '/descargar') return await descargar(req, env, url)
    if ((req.method === 'GET' || req.method === 'HEAD') && url.pathname.startsWith('/actualizaciones/')) return await actualizaciones(req, env, url)
    if (url.pathname.startsWith('/publicar/')) return await publicar(req, env, url)
    if (req.method === 'GET' && url.pathname === '/gracias') return await gracias(env, url, REVISAR_PENDIENTE, refrescar)
    if (req.method === 'GET' && url.pathname === '/renovar') return await renovacion(env, url, renovar)
    if (req.method === 'POST' && url.pathname === '/webhook/cripto') return await webhookCripto(req, env, refrescar)
    if (req.method === 'POST' && url.pathname === '/webhook/stripe') return await webhookStripe(req, env, refrescar)
    if (req.method === 'POST' && url.pathname === '/webhook') return await webhook(req, env, url, refrescar)
    if (req.method === 'POST' && url.pathname === '/suscribir') return await suscribir(env, await cuerpo(req), await conexion(req))
    if (req.method === 'POST' && url.pathname === '/licencia') return await licencia(env, await cuerpo(req))
    if (req.method === 'POST' && url.pathname === '/cancelar') return await cancelar(env, await cuerpo(req))
    if (req.method === 'POST' && url.pathname === '/soltar') return await soltar(env, await cuerpo(req))
    if (req.method === 'POST' && url.pathname === '/pago') return await pago(env, await cuerpo(req))
    if (req.method === 'POST' && url.pathname === '/a-mano') return await aMano(req, env)
    if (req.method === 'POST' && url.pathname === '/bajar-apoyo') return await bajarApoyo(req, env)
    if (req.method === 'POST' && url.pathname === '/aviso-correo') return await avisoCorreo(req, env)
    if (req.method === 'POST' && url.pathname === '/celular') return await celular(req, env, await cuerpo(req))
    if (url.pathname.startsWith('/celular/')) return await actualizarCelular(req, env, url)
    if (url.pathname === '/comunidad' || url.pathname.startsWith('/comunidad/')) return await comunidad(req, env, url, ctx)
    if (url.pathname === '/voz' || url.pathname.startsWith('/voz/')) return await voz(req, env, ctx, url)
    if (url.pathname === '/dictado' || url.pathname.startsWith('/dictado/')) return await dictado(req, env, ctx, url)
    if (url.pathname === '/respaldo' || url.pathname.startsWith('/respaldo/')) return await respaldo(req, env, url)
    if (url.pathname === '/youtube' || url.pathname.startsWith('/youtube/')) return await youtube(req, env, url)
    if (url.pathname.startsWith('/vigia/')) return await vigia(req, env, url)
    if (url.pathname === '/web' || url.pathname.startsWith('/web/')) return await web(req, env, url)
    const suya = await (await extras()).rutas?.(req, env, ctx, url)
    if (suya) return suya
    return json({ error: 'No existe' }, 404)
  } catch (error) {
    if (error instanceof Rechazo) return json({ error: error.message }, error.status)
    console.error(url.pathname, error instanceof Error ? error.message : error)
    if ((url.pathname === '/comunidad' || url.pathname.startsWith('/comunidad/')) && esTopeDeD1(error)) return json({ error: comunidadCaida() }, 503)
    return json({ error: 'Algo falló en el cobro de Sloth. Intenta otra vez en un momento.' }, 500)
  }
}

/** D1 cortó por el tope del día del plan gratis (lecturas o escrituras). Vuelve a medianoche UTC. */
export const esTopeDeD1 = (e: unknown) => /exceeded D1's .*limit/i.test(e instanceof Error ? e.message : String(e))

/** Lo que ve la comunidad mientras D1 está en su tope, con la hora a la que vuelve (en la del centro de México). */
export function comunidadCaida(ahora = new Date()): string {
  const vuelve = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate() + 1))
  const hora = vuelve.toLocaleTimeString('es-MX', { hour: 'numeric', minute: '2-digit', timeZone: 'America/Mexico_City' })
  return `Los servidores de la comunidad se cayeron por tanto apoyo, jajaja. Vuelven a las ${hora} (hora del centro de México). Si quieren comentar algo mientras, únanse a la comunidad: ${WHATSAPP}`
}
const WHATSAPP = 'https://chat.whatsapp.com/KXzXmw8yPLYKlTJHGuVSXd'

/**
 * El precio de hoy. Las suscripciones de prueba y las cuentas gratis no cuentan: solo las pagadas de verdad y los lugares
 * gratis de por vida. `quedan`: los lugares públicos de Fundador libres. Con un enlace de Fundador en pie (`codigo`),
 * `fundador`: la página ofrece ese apoyo. `apoyan`: quienes tienen pagado y sin vencer el precio de Fundador o más, cada
 * mes o una vez. Contarlos recorre `licencias` entera: la página los lee guardados (`guardado.ts`); al apoyar (`alDia`),
 * que es cuando se decide quién es Fundador, se cuentan en el momento.
 */
async function precios(env: Env, codigo?: unknown, alDia = false) {
  const contar = () =>
    env.DB.prepare(
      `SELECT COUNT(CASE WHEN ${esFundador('licencias')} THEN 1 END) AS fundadores,
              COUNT(CASE WHEN julianday(pagado_hasta) > julianday('now') AND ((moneda = ? AND monto >= ?) OR (moneda = 'MXN' AND monto >= ?)) THEN 1 END) AS apoyan
       FROM licencias WHERE plan IN (${DE_APOYO}) AND modo = 'produccion'`
    )
      .bind(env.MONEDA, Number(env.PRECIO_MENSUAL), Number(env.PRECIO_MENSUAL_MXN))
      .first<Cuenta>()
  const c = alDia ? await contar() : await guardado(env, 'precio', contar)
  // Mercado Pago solo se ofrece con su token del modo de hoy.
  const conMp = !!(env.MP_MODO === 'produccion' ? env.MP_ACCESS_TOKEN_PRODUCCION : env.MP_ACCESS_TOKEN)
  // Cripto, con la llave y la clave de los avisos de NOWPayments; cobra los mismos precios, en `MONEDA`, pero el monto
  // elegido va desde `APOYO_MINIMO_CRIPTO`.
  const conCripto = !!(env.NOWPAYMENTS_API_KEY && env.NOWPAYMENTS_IPN_SECRET)
  const t = tarifa(c ?? { fundadores: 0, apoyan: 0 }, env, conMp)
  const cripto: Precios = { mensual: t.mensual, base: t.base, paso: t.paso, anual: t.anual, semestral: t.semestral, minimo: Number(env.APOYO_MINIMO_CRIPTO), grande: t.grande, maximo: t.maximo, moneda: t.moneda }
  const fundador = codigo !== undefined && (await enlaceFundador(env, codigo))
  // La tarjeta, con Stripe y la clave de sus avisos, a los mismos precios en `MONEDA`.
  const conTarjeta = !!(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET)
  // Cuántos estilos tiene la tienda de la comunidad (los que ven todos, como `sinApoyo` en `tienda.ts`), para que la página
  // diga «Más de N estilos». Si la consulta falla, no va: el precio no depende de ella.
  const estilos = await env.DB.prepare(`SELECT COUNT(*) AS n FROM publicaciones WHERE categoria = 'estilos' AND ${aLaVista()}`)
    .first<{ n: number }>()
    .then((f) => f?.n ?? 0, () => 0)
  return {
    ...t,
    ...(estilos ? { estilos } : {}),
    ...(conCripto ? { cripto } : {}),
    ...(conTarjeta ? { tarjeta: true } : {}),
    ...(fundador ? { fundador: true } : {})
  }
}

/** Lo que paga hoy el primer mes quien entra, en la moneda que se pida: `undefined` sin escalera o si no se pudo contar. */
async function apoyoDeHoy(env: Env): Promise<(moneda: string) => number | undefined> {
  const t = await precios(env).catch(() => undefined)
  return (moneda) => (!t?.paso ? undefined : moneda === 'MXN' ? t.mxn?.mensual : moneda === t.moneda ? t.mensual : undefined)
}

/**
 * El precio sugerido, el mismo para todos, y desde cuánto se apoya con el monto que elija cada quien (`minimo`) o es un
 * apoyo grande (`grande`), en `MONEDA` (con Stripe) y, con `conMp`, en pesos (`mxn`, con Mercado Pago). `quedan`: los
 * lugares de fundador que quedan; `apoyan`, para las metas del roadmap y para la escalera (`escalera.ts`): `mensual` es
 * `base` más `paso` por cada `cada` personas que apoyan.
 */
export function tarifa(c: Cuenta, env: Tarifas, conMp = false, ahora = Date.now()) {
  const abierto = !env.FUNDADORES_HASTA || ahora < Date.parse(env.FUNDADORES_HASTA)
  const cada = Number(env.PRECIO_CADA) || 0
  const escalera = (base: number, sube: unknown) => {
    const paso = (cada && Number(sube)) || 0
    return { mensual: precioDe(base, paso, cada, c.apoyan), base, paso }
  }
  const mxn: Precios = {
    ...escalera(Number(env.PRECIO_MENSUAL_MXN), env.PRECIO_SUBE_MXN),
    anual: Number(env.PRECIO_ANUAL_MXN),
    semestral: Number(env.PRECIO_SEMESTRAL_MXN),
    minimo: Number(env.APOYO_MINIMO_MXN),
    grande: Number(env.APOYO_GRANDE_MXN),
    maximo: APOYO_MAXIMO.MXN,
    moneda: 'MXN'
  }
  return {
    quedan: abierto ? Math.max(0, Number(env.FUNDADORES) - c.fundadores) : 0,
    ...escalera(Number(env.PRECIO_MENSUAL), env.PRECIO_SUBE),
    anual: Number(env.PRECIO_ANUAL),
    semestral: Number(env.PRECIO_SEMESTRAL),
    minimo: Number(env.APOYO_MINIMO),
    grande: Number(env.APOYO_GRANDE),
    maximo: APOYO_MAXIMO[env.MONEDA] ?? APOYO_MAXIMO.USD,
    moneda: env.MONEDA,
    ...(conMp && mxn.mensual ? { mxn } : {}),
    cada,
    apoyan: c.apoyan
  }
}

/**
 * Cuánto se cobra: el anual y el semestral, su precio; el mensual, el de hoy si no se elige otro; el de una vez, el que se elija.
 * El elegido va en enteros de su moneda, de `minimo` a `maximo`. Sin monto lo
 * pide la app de antes de la escalera (su tienda dice «$10 USD al mes»): también paga el de hoy, por decisión del
 * creador, y el monto y cómo baja los ve en la página de pago de Stripe antes de pagar.
 */
export function montoDe(plan: 'mensual' | 'anual' | 'semestral' | 'unico', elegido: unknown, p: Pick<Precios, 'mensual' | 'anual' | 'semestral' | 'minimo' | 'maximo' | 'moneda'>): number {
  if (plan === 'anual') return p.anual
  if (plan === 'semestral') return p.semestral
  if (elegido === undefined && plan === 'mensual') return p.mensual
  const monto = Number(elegido)
  if (!Number.isInteger(monto) || monto < p.minimo || monto > p.maximo)
    throw new Rechazo(400, `Elige un monto entero de $${p.minimo.toLocaleString('es-MX')} a $${p.maximo.toLocaleString('es-MX')} ${p.moneda}.`)
  return monto
}

/**
 * Crea la suscripción mensual o el pago del año, pendiente de pago, y da el enlace donde el cliente paga, nada
 * más: la clave de un apoyo solo llega al correo, al confirmarse el pago. Cualquiera puede escribir el correo de otro, y
 * la comunidad junta las claves de un mismo correo: verla aquí o en `/gracias` sería entrar como esa persona. La app de
 * antes (con su `equipo`) esperaba la clave aquí: se le dice que apoye desde la página. Con `plan` `gratis`, una cuenta
 * gratis (solo desde la app), que también va por correo.
 */
async function suscribir(env: Env, c: Record<string, unknown>, desde: string): Promise<Response> {
  const email = String(c.email ?? '').trim().toLowerCase()
  if (!EMAIL.test(email) || email.length > 254) throw new Rechazo(400, 'Escribe un correo válido.')
  const plan: Plan = c.plan === 'gratis' || c.plan === 'anual' || c.plan === 'semestral' || c.plan === 'unico' ? c.plan : 'mensual'
  if (plan !== 'gratis' && c.equipo !== undefined)
    throw new Rechazo(409, 'Para apoyar, entra a sloth.vancci.org: tu clave te llega por correo al confirmarse el pago. Luego escríbela en Opciones de Sloth, en «Ya apoyo».')
  const equipo = plan === 'gratis' ? equipoDe(c) : undefined
  if (c.pasarela === 'paypal') throw new Rechazo(400, 'Ya no aceptamos pagos con PayPal: elige tarjeta, Mercado Pago o cripto.')
  // Con Mercado Pago, en pesos; con tarjeta (Stripe) o con cripto, en `MONEDA`.
  const pasa: Pasarela = c.pasarela === 'mercadopago' || c.pasarela === 'cripto' ? c.pasarela : 'tarjeta'
  // El consentimiento expreso de los términos y, si se paga cada mes, del cobro automático (LFPC art. 76 Bis VIII), con
  // la versión aceptada. Con cripto no hay cobro automático: cada mes es un pago.
  const terminos = String(c.terminos ?? '')
  if (c.acepto !== true || !TERMINOS.test(terminos))
    throw new Rechazo(
      400,
      plan === 'gratis' ? 'Para unirte, acepta los términos.' : plan === 'mensual' && pasa !== 'cripto' ? 'Para suscribirte, acepta el cobro automático y los términos.' : 'Para apoyar, acepta el pago y los términos.'
    )
  const acepto = new Date().toISOString()
  if (plan === 'gratis') return unirse(env, email, equipo!, acepto, terminos, desde, c.porCorreo === true)
  const t = await precios(env, c.fundador, true)
  if ((pasa === 'mercadopago' && !t.mxn) || (pasa === 'tarjeta' && !t.tarjeta) || (pasa === 'cripto' && !t.cripto)) throw new Rechazo(400, 'Por ahora no se puede pagar así: elige otra forma de pago.')
  // La página de la tarjeta de Mercado Pago (`/pagar`, hasta el 6 de noviembre de 2026) mandaba el monto en pesos y su
  // token: abierta desde antes, cobraría esos pesos como dólares.
  if (pasa === 'tarjeta' && c.tarjeta !== undefined) throw new Rechazo(400, 'La página de pago cambió: vuelve a sloth.vancci.org, elige tu apoyo y «Tarjeta» otra vez.')
  // En pesos con Mercado Pago; con cripto, su propio mínimo; con tarjeta, los de `MONEDA`.
  const p: Precios = pasa === 'mercadopago' ? t.mxn! : pasa === 'cripto' ? t.cripto! : t
  const monto = montoDe(plan, c.monto, p)
  // Con una ya pagada, otra cobraría dos veces; con un lugar gratis de por vida, no hace falta. Con una cuenta, sí se apoya.
  await sinOtra(env, email, true)
  // Un doble clic, o volver a abrir el pago: la misma suscripción pendiente de la última hora, si sigue en el monto, la
  // moneda y la pasarela de hoy.
  const columnas = { mercadopago: '(preapproval IS NOT NULL OR preferencia IS NOT NULL)', cripto: 'cripto IS NOT NULL', tarjeta: 'stripe IS NOT NULL' }
  const previa = await env.DB.prepare(
    `SELECT * FROM licencias WHERE email = ? AND plan = ? AND monto = ? AND moneda = ? AND estado = 'pending' AND enlace IS NOT NULL AND ${columnas[pasa]} AND coalesce(enlace_fundador, '') = ? AND creada > ? ORDER BY creada DESC LIMIT 1`
  )
    .bind(email, plan, monto, p.moneda, t.fundador ? String(c.fundador) : '', new Date(Date.now() - 3600_000).toISOString())
    .first<Fila>()
  if (previa) {
    await env.DB.prepare('UPDATE licencias SET acepto = ?, terminos = ? WHERE id = ?').bind(acepto, terminos, previa.id).run()
    return json({ enlace: previa.enlace })
  }
  // Cada intento abre un pago en la pasarela y una fila: pocos al día por conexión, que nadie llene D1 ni alarme a la pasarela.
  if (!(await cupo(env, desde, 'pago', PAGOS_AL_DIA))) throw new Rechazo(429, 'Desde esta conexión ya se abrieron muchos pagos hoy. Prueba mañana, o escríbenos.')

  // Fundador, cada mes o una vez, con el precio de Fundador de su moneda (`base`) o más: con un enlace de Fundador que
  // nadie ha usado (aunque no queden lugares; el enlace queda usado con su pago), o en uno de los lugares públicos libres.
  const conEnlace = !!t.fundador && !porMeses(plan) && monto >= p.base
  const deFundador = conEnlace || (t.quedan > 0 && !porMeses(plan) && monto >= p.base)
  // El mensual al precio del día baja cada mes hasta su piso (`escalera.ts`); con cripto, no menos de lo que acepta
  // NOWPayments. Quien elige otro monto se queda con él. La página y la app dicen cuál es (`sugerido`) con el monto que
  // enseñaron: si el precio cambió mientras tanto, paga ese y le baja igual, que es lo que aceptó. La página y la app
  // de antes de la escalera no lo dicen: baja si es el precio de hoy (el que va sin monto).
  const piso = Math.max(p.base, p.minimo)
  const baja = plan === 'mensual' && monto > piso && (c.sugerido === true || monto === p.mensual)
  const fila: Fila = {
    id: crypto.randomUUID(),
    clave: nuevaClave(),
    email,
    plan,
    monto,
    moneda: p.moneda,
    fundador: deFundador ? 1 : 0,
    enlace_fundador: conEnlace ? String(c.fundador) : null,
    preapproval: null,
    enlace: null,
    estado: 'pending',
    pagado_hasta: null,
    autorizada: null,
    creada: acepto,
    revisada: null,
    acepto,
    terminos,
    folio: null,
    cancelada: null,
    avisado_para: null,
    modo: { mercadopago: env.MP_MODO, tarjeta: modoStripe(env), cripto: env.NOWPAYMENTS_MODO }[pasa],
    preferencia: null,
    cripto: null,
    stripe: null,
    piso: baja ? piso : null
  }
  await env.DB.prepare('INSERT INTO licencias (id, clave, email, plan, monto, moneda, fundador, enlace_fundador, estado, creada, acepto, terminos, modo, piso) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(fila.id, fila.clave, email, plan, fila.monto, fila.moneda, fila.fundador, fila.enlace_fundador, fila.estado, fila.creada, acepto, terminos, fila.modo, fila.piso ?? null)
    .run()
  // Dónde se paga y en qué columna queda: la suscripción mensual, o el pago de los 12 o 6 meses o del apoyo de una vez.
  let abierto: { columna: 'preapproval' | 'preferencia' | 'cripto' | 'stripe'; id: string; enlace: string }
  try {
    if (pasa === 'cripto') abierto = { columna: 'cripto', ...(await facturaCripto(env, fila)) }
    else if (pasa === 'tarjeta') abierto = { columna: 'stripe', ...(await pagoStripe(env, fila)) }
    else abierto = plan === 'mensual' ? { columna: 'preapproval', ...(await suscripcionMp(env, fila)) } : { columna: 'preferencia', ...(await preferenciaMp(env, fila)) }
  } catch (error) {
    await env.DB.prepare('DELETE FROM licencias WHERE id = ?').bind(fila.id).run()
    await env.DB.prepare('DELETE FROM stripe_pagos WHERE licencia = ?').bind(fila.id).run()
    const quien = { mercadopago: 'Mercado Pago', tarjeta: 'Stripe', cripto: 'NOWPayments' }[pasa]
    // La suscripción de Mercado Pago rechaza (400) ciertos correos: se dice por qué y qué hacer.
    if (error instanceof Rechazo && pasa === 'mercadopago' && plan === 'mensual' && error.status === 400) throw new Rechazo(400, mensualRechazado(error.message))
    throw error instanceof Rechazo ? new Rechazo(502, `${quien} no pudo abrir el pago. Revisa tu correo e intenta otra vez.`) : error
  }
  await env.DB.prepare(`UPDATE licencias SET ${abierto.columna} = ?, enlace = ?, revisada = ? WHERE id = ?`).bind(abierto.id, abierto.enlace, new Date().toISOString(), fila.id).run()
  return json({ enlace: abierto.enlace })
}

/** Lo que se paga, como lo ven las pasarelas: sin acentos ni «·» (con ellos, Mercado Pago contesta «Parameters passed are invalid»). */
export const NOMBRE_DE_PAGO = { mensual: 'Sloth - apoyo mensual', anual: 'Sloth - plan anual', semestral: 'Sloth - plan de 6 meses', unico: 'Sloth - apoyo de una vez' }
export const nombreDePago = (plan: string) => NOMBRE_DE_PAGO[plan as keyof typeof NOMBRE_DE_PAGO] ?? NOMBRE_DE_PAGO.unico

/** La suscripción mensual en Mercado Pago, de su monto en pesos (con tarjeta). Lleva la fila en `external_reference`. */
async function suscripcionMp(env: Env, f: Fila): Promise<{ id: string; enlace: string }> {
  const p = await mp<Preapproval>(env, 'POST', '/preapproval', {
    // Sin acentos ni «·»: con ellos, Mercado Pago contesta «Parameters passed are invalid».
    reason: 'Sloth - plan mensual',
    external_reference: f.id,
    payer_email: f.email,
    auto_recurring: { frequency: 1, frequency_type: 'months', transaction_amount: f.monto, currency_id: f.moneda },
    back_url: `${env.ORIGEN}/gracias?s=${f.id}`,
    status: 'pending'
  })
  if (!p.init_point) throw new Rechazo(502, 'Mercado Pago no dio el enlace de pago')
  return { id: p.id, enlace: p.init_point }
}

/**
 * Por qué Mercado Pago no abrió el cobro de cada mes (`/preapproval`, 400), dicho al cliente. El más común: el correo es
 * de una cuenta de Mercado Pago o Mercado Libre de otro país («Payer is associated with a different site»), y Mercado
 * Pago México no le cobra cada mes. Con tarjeta (Stripe), sí.
 */
export function mensualRechazado(mensaje: string): string {
  if (/different site/i.test(mensaje)) return 'Ese correo es de una cuenta de Mercado Pago de otro país, y Mercado Pago México no le cobra cada mes. Elige «Tarjeta», que acepta tarjetas de cualquier país, o apoya una sola vez.'
  if (/payer|email/i.test(mensaje)) return 'Mercado Pago no aceptó ese correo para el cobro de cada mes. Elige «Tarjeta», o apoya una sola vez.'
  return 'Mercado Pago no pudo abrir el cobro de cada mes. Elige «Tarjeta», o apoya una sola vez.'
}

/**
 * El pago con tarjeta en Stripe Checkout: la sesión y adónde va el cliente. El año y el apoyo de una vez quedan además
 * en `stripe_pagos`, por cobrar, para contarse cuando se paguen.
 */
async function pagoStripe(env: Env, f: Fila): Promise<{ id: string; enlace: string }> {
  const s = await sesionStripe(env, f, comoBaja(env, f))
  if (!s.url) throw new Rechazo(502, 'Stripe no dio el enlace de pago')
  if (f.plan !== 'mensual') await guardarPagoStripe(env, f, pagoDeSesion(s))
  return { id: s.id, enlace: s.url }
}

/**
 * Los 12 o 6 meses, o un apoyo de una vez, en Checkout Pro de Mercado Pago: con todos sus medios (tarjeta, OXXO, SPEI,
 * meses sin intereses en los de varios meses). Sus pagos se buscan por la fila (`external_reference`).
 */
async function preferenciaMp(env: Env, f: Fila): Promise<{ id: string; enlace: string }> {
  const vuelta = `${env.ORIGEN}/gracias?s=${f.id}`
  const p = await mp<{ id: string; init_point: string }>(env, 'POST', '/checkout/preferences', {
    items: [{ id: { anual: 'sloth-anual', semestral: 'sloth-6-meses' }[f.plan as 'anual'] ?? 'sloth-una-vez', title: nombreDePago(f.plan), quantity: 1, unit_price: f.monto, currency_id: f.moneda }],
    payer: { email: f.email },
    external_reference: f.id,
    back_urls: { success: vuelta, pending: vuelta, failure: vuelta },
    auto_return: 'approved',
    // Hasta tantas mensualidades como meses vale (el año, 12); sin intereses, las que se ofrezcan en «Comisiones y MSI» del
    // panel de Mercado Pago.
    payment_methods: { installments: f.plan === 'unico' ? 1 : mesesDe(f.plan) },
    statement_descriptor: 'SLOTH'
  })
  return { id: p.id, enlace: p.init_point }
}

/**
 * Un mes, 12 o 6 meses o un apoyo de una vez, con cripto: una factura de NOWPayments en `MONEDA`, donde el cliente elige con
 * qué moneda paga. Lleva la fila en `order_id`, y sus pagos avisan a `/webhook/cripto`.
 */
async function facturaCripto(env: Env, f: Fila): Promise<{ id: string; enlace: string }> {
  const vuelta = `${env.ORIGEN}/gracias?s=${f.id}`
  const i = await nowpayments<{ id: number | string; invoice_url?: string }>(env, 'POST', '/v1/invoice', {
    price_amount: f.monto,
    price_currency: f.moneda.toLowerCase(),
    order_id: f.id,
    order_description: f.plan === 'mensual' ? 'Sloth - un mes de apoyo' : nombreDePago(f.plan),
    ipn_callback_url: `${env.ORIGEN}/webhook/cripto`,
    success_url: vuelta,
    cancel_url: vuelta
  })
  if (!i.invoice_url) throw new Rechazo(502, 'NOWPayments no dio el enlace de pago')
  return { id: String(i.id), enlace: i.invoice_url }
}

/**
 * Abre el pago del año siguiente de un año pagado de una vez (de los 6 meses siguientes, o de otro mes, el de una vez),
 * con la misma pasarela: la misma fila y la misma clave. Un mes de un monto que ya no se ofrece (`menosDelMinimo`) no
 * se repite: lleva a elegir el apoyo en la página, o dice que se elige ahí cuando se acabe. Da adónde ir a pagar.
 */
async function renovar(env: Env, f: Fila): Promise<string> {
  if (menosDelMinimo(env, f)) {
    if (!vigencia(f, Date.now()).activa) return 'https://sloth.vancci.org/#pago'
    throw new Rechazo(
      409,
      `El apoyo de $${f.monto.toLocaleString('es-MX')} ${f.moneda} ya no se ofrece. Cuando se acabe el tuyo, el ${fecha(f.pagado_hasta!)}, elige tu apoyo en sloth.vancci.org: cada mes, 6 o 12 meses.`
    )
  }
  // Cada vez abre un cobro nuevo en la pasarela: un enlace del correo pedido sin parar (un escáner, o quien lo tenga)
  // los apilaría, y los de Stripe pendientes se vuelven a leer en cada `refrescar`.
  if (!(await cupo(env, f.id, 'renovar', 10))) throw new Rechazo(429, 'Ya pediste muchos enlaces para pagar hoy. Usa el último que abriste o intenta mañana.')
  // Con tarjeta, otra sesión de Stripe.
  if (f.stripe) {
    const s = await pagoStripe(env, f)
    await env.DB.prepare('UPDATE licencias SET stripe = ?, enlace = ? WHERE id = ?').bind(s.id, s.enlace, f.id).run()
    return s.enlace
  }
  // Con cripto, otra factura: el siguiente mes o año.
  if (f.cripto) {
    const i = await facturaCripto(env, f)
    await env.DB.prepare('UPDATE licencias SET cripto = ?, enlace = ? WHERE id = ?').bind(i.id, i.enlace, f.id).run()
    return i.enlace
  }
  // Pagado con Mercado Pago: otra vez con Mercado Pago, en pesos.
  if (f.preferencia) {
    const p = await preferenciaMp(env, f)
    await env.DB.prepare('UPDATE licencias SET preferencia = ?, enlace = ? WHERE id = ?').bind(p.id, p.enlace, f.id).run()
    return p.enlace
  }
  return 'https://sloth.vancci.org/#pago'
}

/**
 * Una cuenta gratis, para la comunidad, activa desde ya. Su clave solo va al correo: así cada cuenta es de un correo
 * de verdad, y quien escribe uno ajeno no entra. Pedirla otra vez la vuelve a mandar, pocas veces al día. La misma
 * computadora con el mismo correo (reinstaló Sloth) recupera la suya, y también un lugar gratis de por vida que ya
 * tuviera: el `equipo` solo no basta, porque cualquier programa de esa computadora lo lee. `desde` (su conexión) pide
 * pocas al día. La app de antes no manda `porCorreo` y espera la clave: se le dice dónde escribirla.
 */
async function unirse(env: Env, email: string, equipo: string, acepto: string, terminos: string, desde: string, porCorreo: boolean): Promise<Response> {
  const suya = await env.DB.prepare("SELECT l.clave FROM licencias l JOIN equipos e ON e.clave = l.clave WHERE e.equipo = ? AND l.email = ? AND l.estado = 'gratis' LIMIT 1")
    .bind(equipo, email)
    .first<{ clave: string }>()
  if (suya) return json({ clave: suya.clave })
  if (await env.DB.prepare("SELECT 1 FROM licencias WHERE email = ? AND estado = 'vetada'").bind(email).first()) {
    await vigilar(env, email, 'pidió otra cuenta con su correo bloqueado', true)
    throw new Rechazo(403, BLOQUEADA)
  }
  let clave = (await env.DB.prepare("SELECT clave FROM licencias WHERE email = ? AND plan = 'cuenta' AND estado = 'gratis' LIMIT 1").bind(email).first<{ clave: string }>())?.clave
  // Antes de los cupos: a quien ya apoya no se le hace cuenta ni se le manda correo, así que insistir no gasta nada y
  // siempre lee que use su clave (la app le abre dónde escribirla), no que pidió muchas cuentas.
  if (!clave) await sinOtra(env, email, false)
  if (!(await cupo(env, desde, 'cuenta', CUENTAS_AL_DIA))) throw new Rechazo(429, 'Desde esta conexión ya se pidieron muchas cuentas hoy. Prueba mañana.')
  if (!(await cupo(env, await resumen(`correo:${email}`), 'correo', CORREOS_AL_DIA)))
    throw new Rechazo(429, `Ya te mandamos tu clave a ${email} varias veces hoy. Búscala en ese correo (también en spam o promociones).`)
  if (!clave) {
    clave = nuevaClave()
    await env.DB.prepare(
      `INSERT INTO licencias (id, clave, email, plan, monto, fundador, estado, autorizada, creada, acepto, terminos, modo)
       VALUES (?, ?, ?, 'cuenta', 0, 0, 'gratis', ?, ?, ?, ?, ?)`
    )
      .bind(crypto.randomUUID(), clave, email, acepto, acepto, acepto, terminos, modoActivo(env))
      .run()
  }
  const enviada = await correo(env, email, 'Tu cuenta de Sloth', [
    'Hola:',
    'Ya tienes tu cuenta de Sloth: con ella entras a la comunidad. Sloth es gratis y lo seguirá siendo.',
    `Tu clave es ${clave}. Escríbela en Sloth para entrar, y guárdala: con ella entras desde otra computadora (dos a la vez). También queda en Opciones de Sloth.`,
    'Sloth trabaja con la IA que ya tengas: Claude, ChatGPT, OpenCode (que tiene modelos gratis) y otros agentes. Con uno basta, y Sloth no te cobra aparte: lo conectas en Opciones, en Agentes. Si tienes dudas, responde a este correo.'
  ]).catch((e) => (console.error('Correo de la cuenta', e instanceof Error ? e.message : e), false))
  if (!enviada) throw new Rechazo(502, 'No pudimos mandarte el correo con tu clave. Prueba en un rato.')
  if (!porCorreo) throw new Rechazo(409, `Te mandamos tu clave a ${email}. Escríbela en Opciones de Sloth, en «Ya apoyo».`)
  return json({ enviada: true })
}

/**
 * Un correo con un apoyo activo (también un año pagado que no se acaba) o con un lugar gratis de por vida no se
 * suscribe ni se une otra vez. Con una cuenta gratis, sí apoya (`apoyar`), pero no abre otra cuenta.
 */
async function sinOtra(env: Env, email: string, apoyar: boolean) {
  const { results } = await env.DB.prepare(
    "SELECT plan, estado FROM licencias WHERE email = ? AND (estado IN ('authorized', 'gratis') OR (estado = 'pagado' AND julianday(pagado_hasta) > julianday('now')))"
  )
    .bind(email)
    .all<Pick<Fila, 'plan' | 'estado'>>()
  if (results.some((f) => f.plan === 'gratis'))
    throw new Rechazo(409, 'Ese correo ya tiene Sloth gratis de por vida. Usa su clave: está en Opciones de Sloth, en la computadora donde te uniste.')
  if (results.some((f) => f.estado === 'authorized' || f.estado === 'pagado'))
    throw new Rechazo(409, 'Ya hay un apoyo activo con ese correo. Usa su clave: te llegó a ese correo al apoyar, en «Tu clave de Sloth» (si no lo ves, revisa spam o promociones).')
  if (!apoyar && results.length) throw new Rechazo(409, 'Ese correo ya tiene una cuenta de Sloth. Su clave te llegó por correo, en «Tu cuenta de Sloth».')
}

/** Si la clave sigue activa en esta computadora, firmado. Lee la suscripción o los pagos de Stripe o Mercado Pago si hace rato que no. */
async function licencia(env: Env, c: Record<string, unknown>): Promise<Response> {
  const equipo = equipoDe(c)
  let fila = await porClave(env, c.clave)
  const ahora = Date.now()
  const revisada = fila.revisada ? Date.parse(fila.revisada) : 0
  // Si la pasarela no contesta, vale lo último que dijo.
  if ((fila.preapproval || fila.stripe || deUnaVez(fila)) && ahora - revisada > (fila.estado === 'pending' ? REVISAR_PENDIENTE : REVISAR))
    fila = await refrescar(env, fila).catch(() => fila)
  if (!(await recordarEquipo(env, fila.clave, equipo, ahora)))
    throw new Rechazo(409, `Esta clave ya se usa en ${EQUIPOS} computadoras. Quítala en una (Opciones → Apoyo → Quitar clave) o, si ya no tienes esa computadora, escríbenos y la liberamos.`)
  return firmada(env, fila, equipo, ahora)
}

/**
 * Quien quita su clave de una computadora (Opciones → Quitar clave) deja libre su lugar: sin esto, ocupaba uno de los
 * `EQUIPOS` hasta `VISTO` después. No cancela el apoyo.
 */
async function soltar(env: Env, c: Record<string, unknown>): Promise<Response> {
  const equipo = equipoDe(c)
  const fila = await porClave(env, c.clave)
  await env.DB.prepare('DELETE FROM equipos WHERE clave = ? AND equipo = ?').bind(fila.clave, equipo).run()
  return json({ ok: true })
}

/** Cancela la suscripción en Stripe o Mercado Pago. Lo ya pagado sigue valiendo hasta su fecha. */
async function cancelar(env: Env, c: Record<string, unknown>): Promise<Response> {
  const equipo = equipoDe(c)
  let fila = await porClave(env, c.clave)
  const ahora = Date.now()
  if (!(await recordarEquipo(env, fila.clave, equipo, ahora)))
    throw new Rechazo(409, `Esta clave ya se usa en ${EQUIPOS} computadoras. Quítala en una (Opciones → Apoyo → Quitar clave) o, si ya no tienes esa computadora, escríbenos y la liberamos.`)
  if (fila.stripe?.startsWith('sub_') && fila.estado !== 'cancelled') {
    // Ya cancelada del todo, Stripe contesta 400 o 404: basta con volver a leerla.
    const yaCancelada = (e: unknown) => {
      if (!(e instanceof Rechazo) || (e.status !== 400 && e.status !== 404)) throw e
      return undefined
    }
    const sub = await cancelarStripe(env, fila.stripe).catch(yaCancelada)
    // Con el cobro sin pasar, cancelar al final del periodo no detiene los reintentos de esa factura: se cancela ya.
    if (sub && SIN_COBRAR.has(sub.status)) await cancelarYaStripe(env, fila.stripe).catch(yaCancelada)
    fila = await refrescar(env, fila)
    if (fila.estado !== 'cancelled') throw new Rechazo(502, 'Stripe no pudo cancelar la suscripción. Intenta otra vez en un momento.')
  } else if (fila.preapproval && fila.estado !== 'cancelled') {
    // Un 400 de Mercado Pago es casi siempre que ya estaba cancelada: basta con volver a leerla.
    await mp(env, 'PUT', `/preapproval/${encodeURIComponent(fila.preapproval)}`, { status: 'cancelled' }).catch((e) => {
      if (!(e instanceof Rechazo) || e.status !== 400) throw e
    })
    fila = await refrescar(env, fila)
    if (fila.estado !== 'cancelled') throw new Rechazo(502, `${pasarela(fila)} no pudo cancelar la suscripción. Intenta otra vez en un momento.`)
  }
  // El comprobante de la cancelación (Profeco pide dar un folio), una sola vez.
  // Dos «Cancelar» a la vez: solo el que pone el folio manda el correo; el otro lee el folio que quedó.
  let pusoFolio = false
  if (fila.estado === 'cancelled' && !fila.folio) {
    const nuevo = { folio: `C-${letras(8)}`, cancelada: new Date().toISOString() }
    const r = await env.DB.prepare('UPDATE licencias SET folio = ?, cancelada = ? WHERE id = ? AND folio IS NULL').bind(nuevo.folio, nuevo.cancelada, fila.id).run()
    pusoFolio = r.meta.changes > 0
    fila = pusoFolio ? { ...fila, ...nuevo } : ((await env.DB.prepare('SELECT * FROM licencias WHERE id = ?').bind(fila.id).first<Fila>()) ?? fila)
  }
  if (pusoFolio && fila.folio) {
    const hasta = fila.pagado_hasta && Date.parse(fila.pagado_hasta) > Date.now() ? ` Sloth sigue abierta hasta el ${fecha(fila.pagado_hasta)}, lo que ya pagaste.` : ''
    // Con la escalera (`escalera.ts`), quien vuelve entra con el precio del día.
    const vuelve = pasoEn(env, fila.moneda) ? [siVuelves(fila, (await apoyoDeHoy(env))(fila.moneda))] : []
    await correo(env, fila.email, `Cancelaste tu suscripción a Sloth · folio ${fila.folio}`, [
      'Hola:',
      `Cancelamos tu suscripción a Sloth. Tu folio de cancelación es ${fila.folio}. ${pasarela(fila)} ya no te hará más cobros.${hasta}`,
      ...vuelve,
      'Si no fuiste tú, responde a este correo.'
    ]).catch((e) => console.error('Correo de cancelación', e instanceof Error ? e.message : e))
  }
  return firmada(env, fila, equipo, Date.now())
}

/**
 * Adónde se va a pagar desde Sloth: con un año pagado de una vez, el pago del año siguiente (con el de una vez, otro
 * mes). La tarjeta de la suscripción mensual se cambia en Stripe o Mercado Pago.
 */
async function pago(env: Env, c: Record<string, unknown>): Promise<Response> {
  const equipo = equipoDe(c)
  const fila = await porClave(env, c.clave)
  if (!deUnaVez(fila) || fila.estado !== 'pagado')
    throw new Rechazo(
      400,
      fila.stripe
        ? 'Esta suscripción se paga con tarjeta, en Stripe: si un cobro no pasa, Stripe te manda un correo con el enlace para poner otra.'
        : `Esta suscripción se paga con ${pasarela(fila)}: cambia tu tarjeta desde tu cuenta de ${pasarela(fila)}.`
    )
  if (!(await recordarEquipo(env, fila.clave, equipo, Date.now())))
    throw new Rechazo(409, `Esta clave ya se usa en ${EQUIPOS} computadoras. Quítala en una (Opciones → Apoyo → Quitar clave) o, si ya no tienes esa computadora, escríbenos y la liberamos.`)
  return json({ enlace: await renovar(env, fila) })
}

/**
 * Vuelve a leer la suscripción (de Stripe o de Mercado Pago) o los pagos del año pagado de una vez, y la guarda. `otros`:
 * lo que trajo un aviso, por si la búsqueda aún no lo ve.
 */
export async function refrescar(env: Env, fila: Fila, otros: Otros = {}): Promise<Fila> {
  if (deUnaVez(fila)) return guardarEstado(env, fila, leerPagos(await pagosDelAño(env, fila, otros), fila))
  if (fila.stripe) return refrescarStripe(env, fila)
  if (fila.preapproval) return guardarEstado(env, fila, leerMp(await mp<Preapproval>(env, 'GET', `/preapproval/${encodeURIComponent(fila.preapproval)}`)))
  return fila
}

/**
 * El mensual con tarjeta: mientras no se paga, su sesión de Checkout (`cs_…`); pagada, la suscripción que abrió, que
 * desde entonces queda en la fila (`sub_…`). Una sesión que venció sin pagarse (a las 24 horas) ya no se puede pagar.
 */
async function refrescarStripe(env: Env, fila: Fila): Promise<Fila> {
  if (fila.stripe!.startsWith('sub_')) return guardarEstado(env, fila, leerStripe(await suscripcionStripe(env, fila.stripe!)))
  const s = await sesion(env, fila.stripe!)
  if (!s.subscription) return guardarEstado(env, fila, { estado: s.status === 'expired' ? 'cancelled' : 'pending' })
  const sub = typeof s.subscription === 'string' ? await suscripcionStripe(env, s.subscription) : s.subscription
  await env.DB.prepare('UPDATE licencias SET stripe = ? WHERE id = ?').bind(sub.id, fila.id).run()
  return guardarEstado(env, { ...fila, stripe: sub.id }, leerStripe(sub))
}

/** Una suscripción de Mercado Pago, como la guarda el cobro. Cancelada, ya no dice hasta cuándo se pagó: vale la del último cobro que se vio. */
function leerMp(p: Preapproval): Lectura {
  return { estado: p.status as Estado, hasta: p.status === 'authorized' ? p.next_payment_date : undefined }
}

/**
 * Los pagos de un año pagado de una vez: los de Mercado Pago, los de cripto y los de tarjeta (Stripe).
 * De cripto y tarjeta se vuelven a leer los que aún esperan; los demás cambian solo con su aviso.
 */
async function pagosDelAño(env: Env, f: Fila, otros: Otros): Promise<Pick<PagoMp, 'status' | 'transaction_amount' | 'currency_id' | 'date_approved'>[]> {
  const deMp = f.preferencia ? await pagosMp(env, f, otros.mp) : []
  if (f.cripto) {
    const avisados = otros.cripto ?? []
    const { results: esperan } = await env.DB.prepare("SELECT pago FROM cripto_pagos WHERE licencia = ? AND estado = 'pending'").bind(f.id).all<{ pago: string }>()
    const leidos = await Promise.all(
      esperan.filter((e) => !avisados.some((p) => String(p.payment_id) === e.pago)).map((e) => nowpayments<PagoCripto>(env, 'GET', `/v1/payment/${encodeURIComponent(e.pago)}`))
    )
    for (const p of [...avisados, ...leidos]) await guardarPagoCripto(env, f, p)
  }
  // Con tarjeta, igual: las sesiones que aún esperan se vuelven a leer; las pagadas cambian solo con un reembolso o un contracargo.
  if (f.stripe) {
    const avisadas = otros.sesiones ?? []
    const { results: esperan } = await env.DB.prepare("SELECT pago FROM stripe_pagos WHERE licencia = ? AND estado = 'pending'").bind(f.id).all<{ pago: string }>()
    const leidas = await Promise.all(esperan.filter((e) => !avisadas.some((s) => s.id === e.pago)).map((e) => sesion(env, e.pago)))
    for (const s of [...avisadas, ...leidas]) if (s.client_reference_id === f.id) await guardarPagoStripe(env, f, pagoDeSesion(s))
  }
  const columnas = 'estado AS status, monto AS transaction_amount, moneda AS currency_id, aprobado AS date_approved'
  const { results } = await env.DB.prepare(
    `SELECT ${columnas} FROM cripto_pagos WHERE licencia = ?1 UNION ALL SELECT ${columnas} FROM stripe_pagos WHERE licencia = ?1`
  )
    .bind(f.id)
    .all<Pick<PagoMp, 'status' | 'transaction_amount' | 'currency_id' | 'date_approved'>>()
  return [...deMp, ...results]
}

/** Guarda cómo va un pago de cripto de la fila, con cuándo valió por primera vez. Uno de otra fila no se toca. */
async function guardarPagoCripto(env: Env, f: Fila, p: PagoCripto) {
  if (p.order_id !== f.id) return
  const estado = COBRO_CRIPTO[p.payment_status] ?? 'pending'
  await env.DB.prepare(
    'INSERT INTO cripto_pagos (pago, licencia, estado, monto, moneda, aprobado) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (pago) DO UPDATE SET estado = excluded.estado, aprobado = COALESCE(cripto_pagos.aprobado, excluded.aprobado)'
  )
    .bind(String(p.payment_id), f.id, estado, Number(p.price_amount), p.price_currency.toUpperCase(), VALEN.has(estado) ? (p.updated_at ?? new Date().toISOString()) : null)
    .run()
}

/**
 * Guarda cómo va una sesión de Stripe del año o del apoyo de una vez. Solo cambia la que aún esperaba: una ya pagada,
 * reembolsada o con contracargo la cambian sus avisos (`charge.*`), no la sesión, que sigue diciendo «pagada».
 */
async function guardarPagoStripe(env: Env, f: Pick<Fila, 'id'>, p: PagoStripe) {
  await env.DB.prepare(
    "INSERT INTO stripe_pagos (pago, licencia, intento, estado, monto, moneda, aprobado) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (pago) DO UPDATE SET intento = excluded.intento, estado = excluded.estado, monto = excluded.monto, moneda = excluded.moneda, aprobado = excluded.aprobado WHERE stripe_pagos.estado = 'pending'"
  )
    .bind(p.pago, f.id, p.intento, p.estado, p.monto, p.moneda, p.aprobado)
    .run()
}

/** Los pagos de un año pagado de una vez: los de su fila. La búsqueda tarda en ver uno recién hecho: el del aviso va aparte. */
async function pagosMp(env: Env, f: Fila, avisado?: PagoMp): Promise<PagoMp[]> {
  const { results } = await mp<{ results: PagoMp[] }>(env, 'GET', `/v1/payments/search?external_reference=${encodeURIComponent(f.id)}&limit=50`)
  return avisado && !results.some((p) => p.id === avisado.id) ? [...results, avisado] : results
}

/**
 * Un año pagado de una vez, como lo guarda el cobro: cada pago que vale, en su moneda y de su monto, suma sus meses
 * (`mesesDe`: 12, 6, o uno el apoyo de una vez y el mensual con cripto) desde que se aprobó, o desde que acaba lo ya pagado si se renovó antes. Sin ninguno que
 * valga: reembolsado o con contracargo, se acabó; si no, espera el pago.
 */
export function leerPagos(pagos: Pick<PagoMp, 'status' | 'transaction_amount' | 'currency_id' | 'date_approved'>[], f: Pick<Fila, 'monto' | 'moneda' | 'plan'>): Lectura {
  const aprobados = pagos
    .filter((p) => VALEN.has(p.status) && p.currency_id === f.moneda && p.transaction_amount >= f.monto && p.date_approved)
    .map((p) => Date.parse(p.date_approved!))
    .sort((a, b) => a - b)
  let fin = 0
  for (const aprobado of aprobados) {
    const d = new Date(Math.max(fin, aprobado))
    fin = d.setUTCMonth(d.getUTCMonth() + mesesDe(f.plan))
  }
  if (fin) return { estado: 'pagado', hasta: new Date(fin).toISOString() }
  return { estado: pagos.some((p) => p.status === 'refunded' || p.status === 'charged_back') ? 'cancelled' : 'pending' }
}

async function guardarEstado(env: Env, fila: Fila, l: Lectura): Promise<Fila> {
  const estado = l.estado
  const ahora = new Date().toISOString()
  const nueva: Fila = {
    ...fila,
    estado,
    pagado_hasta: hastaConExtra(fila, l),
    autorizada: fila.autorizada ?? (estado === 'authorized' || estado === 'pagado' ? ahora : null),
    revisada: ahora
  }
  // El primer pago: la clave por correo, una sola vez aunque el aviso y `/gracias` lleguen a la vez.
  if (!fila.autorizada && nueva.autorizada) {
    const r = await env.DB.prepare('UPDATE licencias SET autorizada = ? WHERE id = ? AND autorizada IS NULL').bind(ahora, fila.id).run()
    if (r.meta.changes && fila.fundador && !(await sigueDeFundador(env, fila))) {
      await env.DB.prepare('UPDATE licencias SET fundador = 0 WHERE id = ?').bind(fila.id).run()
      nueva.fundador = 0
    }
    // Si no sale, `clave_enviada` queda vacía y el cron lo reintenta.
    if (r.meta.changes) await mandarClave(env, nueva)
  }
  await env.DB.prepare('UPDATE licencias SET estado = ?, pagado_hasta = ?, autorizada = COALESCE(autorizada, ?), revisada = ? WHERE id = ?')
    .bind(estado, nueva.pagado_hasta, nueva.autorizada, ahora, fila.id)
    .run()
  // Con un mes recién pagado, el apoyo que baja cada mes queda cobrando el monto siguiente (`escalera.ts`).
  return bajarCadaMes(env, nueva)
}

/**
 * Hasta cuándo vale la fila con lo que se acaba de leer. Lo pagado de una vez sale entero de sus pagos (uno reembolsado
 * deja de contar), más los días que se le dieron al bajar el apoyo a $10 (`extra_dias`). Una suscripción vale hasta su
 * próximo cobro, o lo último que se vio si ya no lo dice (cancelada o en pausa), y nunca menos que `extra_hasta`.
 */
export function hastaConExtra(f: Pick<Fila, 'preferencia' | 'cripto' | 'stripe' | 'plan' | 'pagado_hasta' | 'extra_dias' | 'extra_hasta'>, l: Lectura): string | null {
  if (deUnaVez(f)) return l.hasta ? masDias(l.hasta, f.extra_dias ?? 0) : null
  const hasta = l.hasta ?? f.pagado_hasta
  return hasta && f.extra_hasta && Date.parse(hasta) < Date.parse(f.extra_hasta) ? f.extra_hasta : hasta
}

/**
 * Al primer pago de un apoyo de Fundador, si lo sigue siendo: con su enlace, si nadie pagó antes con el mismo (lo deja
 * usado: es de una sola persona); si no, si aún queda un lugar público sin contar este. Varios pudieron abrir el pago a
 * la vez con el mismo enlace o con el último lugar: el apoyo de los demás sigue, pero ya no es de Fundador.
 */
async function sigueDeFundador(env: Env, f: Fila): Promise<boolean> {
  if (f.enlace_fundador && (await env.DB.prepare('UPDATE enlaces_fundador SET usado = ? WHERE codigo = ? AND usado IS NULL').bind(f.id, f.enlace_fundador).run()).meta.changes) return true
  if (f.modo !== 'produccion') return true
  const otros = await env.DB.prepare(`SELECT COUNT(*) AS n FROM licencias WHERE plan IN (${DE_APOYO}) AND modo = 'produccion' AND id != ? AND ${esFundador('licencias')}`)
    .bind(f.id)
    .first<{ n: number }>()
  return (otros?.n ?? 0) < Number(env.FUNDADORES)
}

/** Manda la clave y, si Resend la aceptó, lo anota en `clave_enviada`. `false` si no salió: no lanza. */
async function mandarClave(env: Env, f: Fila): Promise<boolean> {
  const enviada = await bienvenida(env, f).catch((e) => (console.error('Correo con la clave', f.email, e instanceof Error ? e.message : e), false))
  if (enviada) await env.DB.prepare('UPDATE licencias SET clave_enviada = ? WHERE id = ?').bind(new Date().toISOString(), f.id).run()
  return enviada
}

/** Hasta cuándo se reintenta mandar una clave que no salió, desde que se confirmó el pago. */
const REINTENTAR_CLAVE = 3 * DIA
const MINUTO = 60_000
const HORA = 60 * MINUTO

/**
 * Cada 10 minutos: los apoyos ya confirmados cuya clave no salió (Resend falló o no respondió), otra vez, hasta
 * `REINTENTAR_CLAVE`. Si sigue sin salir pasada una hora, se avisa a soporte una vez para mandarla a mano.
 */
export async function reenviarClaves(env: Env, ahora = Date.now()) {
  // Las de los últimos 2 minutos no: su primer intento puede estar saliendo ahora mismo.
  const { results } = await env.DB.prepare("SELECT * FROM licencias WHERE clave_enviada IS NULL AND autorizada > ? AND autorizada < ? AND plan != 'cuenta'")
    .bind(new Date(ahora - REINTENTAR_CLAVE).toISOString(), new Date(ahora - 2 * MINUTO).toISOString())
    .all<Fila>()
  for (const f of results) {
    if (await mandarClave(env, f)) continue
    const hace = ahora - Date.parse(f.autorizada!)
    // Una sola vez: en la vuelta del cron que cae entre la hora y la hora y 10 minutos.
    if (hace >= HORA && hace < HORA + 10 * MINUTO)
      await correo(env, env.CORREO_RESPUESTA, `No salió la clave de ${f.email}`, [
        `Su pago se confirmó (${pasarela(f)}, ${f.monto} ${f.moneda}) y su correo con la clave lleva una hora sin salir. Se sigue intentando hasta 3 días.`,
        `Su clave: ${f.clave}. Mándasela a mano si te escribe.`
      ]).catch(() => false)
  }
}

/** La clave y cómo empezar, al confirmarse el primer pago. */
function bienvenida(env: Env, f: Fila) {
  // El apoyo que baja cada mes (`escalera.ts`): lo que se le cobra el siguiente. Y a todo el que apoya cada mes con
  // cobro automático, que su precio se queda con él mientras siga.
  const sigue = comoSigue(env, f)
  const seQueda = f.plan === 'mensual' && !deUnaVez(f) && !deAMano(f) && pasoEn(env, f.moneda) ? tuPrecioSeQueda(env, f) : undefined
  return correo(env, f.email, `Tu clave de Sloth: ${f.clave}`, [
    'Hola:',
    deAMano(f)
      ? `Recibimos tu apoyo: gracias por apoyar a Sloth. Eres Fundador hasta el ${fecha(f.pagado_hasta!)}. Guarda este correo, es donde queda tu clave.`
      : `${pasarela(f)} confirmó tu pago: gracias por apoyar a Sloth. Guarda este correo, es donde queda tu clave.`,
    `Tu clave: ${f.clave}`,
    ...(sigue ? [sigue] : []),
    ...(seQueda ? [seQueda] : []),
    `Pégala en Sloth, en Opciones, y deja de salirte el recordatorio. Si aún no la tienes, descárgala en ${env.ORIGEN}/descargar (Mac: ${env.ORIGEN}/descargar?so=mac; Linux: ${env.ORIGEN}/descargar?so=linux). La clave sirve en dos computadoras a la vez.`,
    'Sloth trabaja con la IA que ya tengas: Claude, ChatGPT, OpenCode (que tiene modelos gratis) y otros agentes. Con uno basta, y Sloth no te cobra aparte: lo conectas en Opciones, en Agentes. Si tienes dudas, responde a este correo.'
  ])
}

/**
 * Un mes pagado de una vez de menos de lo que hoy se apoya (`APOYO_MINIMO`, o `APOYO_MINIMO_MXN` en pesos): los de
 * «Lo que gustes», desde $1, que dejaron de ofrecerse el 28 de noviembre de 2026. Los de 6 y 12 meses van con su precio.
 */
export const menosDelMinimo = (env: Pick<Env, 'APOYO_MINIMO' | 'APOYO_MINIMO_MXN'>, f: Pick<Fila, 'plan' | 'monto' | 'moneda'>) =>
  !porMeses(f.plan) && f.monto < Number(f.moneda === 'MXN' ? env.APOYO_MINIMO_MXN : env.APOYO_MINIMO)

/** Un apoyo de Fundador que el creador dio a mano (una transferencia): ninguna pasarela lo lee ni lo cancela. */
export const deAMano = (f: Pick<Fila, 'plan' | 'preapproval' | 'preferencia' | 'cripto' | 'stripe'>) =>
  f.plan === 'unico' && !(f.preapproval || f.preferencia || f.cripto || f.stripe)

/** Hasta cuándo vale un apoyo a mano al sumarle `meses`: desde lo ya pagado, si aún no se acaba. */
export function hastaAMano(pagadoHasta: string | null, meses: number, ahora: number): string {
  const d = new Date(Math.max(ahora, pagadoHasta ? Date.parse(pagadoHasta) : 0))
  d.setUTCMonth(d.getUTCMonth() + meses)
  return d.toISOString()
}

/**
 * `POST /a-mano` (`npm run fundador -- dar`), solo del creador, con la llave de `PUBLICAR`: Fundador por `meses` a quien
 * apoyó sin pasarela (una transferencia). Si ese correo ya tiene uno a mano, se le suman a lo pagado y conserva su clave;
 * con `meses: 0`, solo se le vuelve a mandar. La clave le llega por correo.
 */
async function aMano(req: Request, env: Env): Promise<Response> {
  if (!delCreador(req, env)) throw new Rechazo(401, 'No autorizado.')
  const c = await cuerpo(req)
  const email = String(c.email ?? '').trim().toLowerCase()
  const meses = Number(c.meses ?? 1)
  if (!EMAIL.test(email)) throw new Rechazo(400, 'Escribe un correo válido.')
  if (!Number.isInteger(meses) || meses < 0 || meses > 24) throw new Rechazo(400, 'Los meses van de 0 a 24.')
  const ahora = new Date().toISOString()
  const { results } = await env.DB.prepare("SELECT * FROM licencias WHERE email = ? AND plan = 'unico' ORDER BY creada DESC").bind(email).all<Fila>()
  let fila = results.find(deAMano)
  if (!fila && !meses) throw new Rechazo(404, 'Ese correo no tiene un apoyo a mano.')
  if (fila) {
    fila = { ...fila, estado: 'pagado', pagado_hasta: hastaAMano(fila.pagado_hasta, meses, Date.now()) }
    await env.DB.prepare("UPDATE licencias SET estado = 'pagado', pagado_hasta = ?, revisada = ? WHERE id = ?").bind(fila.pagado_hasta, ahora, fila.id).run()
  } else {
    const nueva = { id: crypto.randomUUID(), clave: nuevaClave(), pagado_hasta: hastaAMano(null, meses, Date.now()) }
    await env.DB.prepare(
      "INSERT INTO licencias (id, clave, email, plan, monto, moneda, fundador, estado, pagado_hasta, autorizada, creada, revisada, acepto, modo) VALUES (?, ?, ?, 'unico', ?, ?, 1, 'pagado', ?, ?, ?, ?, ?, ?)"
    )
      .bind(nueva.id, nueva.clave, email, Number(env.PRECIO_MENSUAL), env.MONEDA, nueva.pagado_hasta, ahora, ahora, ahora, ahora, modoActivo(env))
      .run()
    fila = (await env.DB.prepare('SELECT * FROM licencias WHERE id = ?').bind(nueva.id).first<Fila>())!
  }
  const enviado = await mandarClave(env, fila)
  return json({ clave: fila.clave, hasta: fila.pagado_hasta, enviado })
}

/** Lo que guarda Sloth: `datos` tal cual se firmó (un JSON en texto) y su firma. */
async function firmada(env: Env, f: Fila, equipo: string, ahora: number): Promise<Response> {
  // La pausada al bajar el apoyo sigue activa y se reanuda sola: la app la enseña con su próximo cobro y su «Cancelar».
  const estado: Estado = f.estado === 'paused' && f.reanudar ? 'authorized' : f.estado
  const { activa, hasta } = vigencia({ estado, pagado_hasta: f.pagado_hasta }, ahora)
  // Fundador: un apoyo de su correo que entró entre los primeros y se llegó a pagar (`esFundador`), o su lugar gratis de por vida.
  const fundador = !!(await env.DB.prepare(`SELECT 1 FROM licencias l WHERE l.email = ? AND ${esFundador('l')} LIMIT 1`).bind(f.email).first())
  const datos = JSON.stringify({
    // Si su correo apoya hoy. Siempre va, también `false`: con eso la app cierra los estilos que instaló de la comunidad.
    apoya: await apoyaHoy(env, f.email),
    clave: f.clave,
    equipo,
    email: f.email,
    // La app de antes solo conoce el mensual, el anual y el de una vez: los 6 meses le llegan como el anual, que también
    // se paga de una vez y no se renueva solo, y `meses` dice cuántos son.
    plan: f.plan === 'semestral' ? 'anual' : f.plan,
    meses: porMeses(f.plan) ? mesesDe(f.plan) : undefined,
    monto: f.monto,
    estado,
    activa,
    pagadaHasta: f.pagado_hasta ?? undefined,
    hasta: new Date(hasta).toISOString(),
    emitido: new Date(ahora).toISOString(),
    enlace: f.estado === 'pending' ? (f.enlace ?? undefined) : undefined,
    folio: f.folio ?? undefined,
    fundador: fundador || undefined
  })
  const llave = await crypto.subtle.importKey('pkcs8', base64(env.FIRMA), { name: 'Ed25519' }, false, ['sign'])
  const firma = await crypto.subtle.sign({ name: 'Ed25519' }, llave, new TextEncoder().encode(datos))
  return json({ datos, firma: btoa(String.fromCharCode(...new Uint8Array(firma))) })
}

/**
 * El aviso de cada cobro que viene (LFPC art. 76 Bis VIII: al menos 5 días naturales antes de cada renovación) y, de un
 * año pagado de una vez, de que se acaba, con el enlace para pagar el siguiente. Antes de avisar se vuelve a leer: si se
 * canceló, cambió la fecha o ya se renovó, no se avisa de algo que no va a pasar.
 */
export async function avisarCobros(env: Env, ahora = Date.now()) {
  // El apoyo de una vez no tiene cobro ni año que se acabe: no se avisa.
  const { results } = await env.DB.prepare(
    "SELECT * FROM licencias WHERE estado IN ('authorized', 'pagado') AND plan != 'unico' AND pagado_hasta IS NOT NULL AND (avisado_para IS NULL OR avisado_para != pagado_hasta)"
  ).all<Fila>()
  // Lo que paga hoy quien entra (`escalera.ts`), para decirle a quien ya apoya que su precio se queda con él.
  let hoy: ((moneda: string) => number | undefined) | undefined
  for (const vieja of results) {
    if (!faltaAvisar(vieja, ahora)) continue
    const f = await refrescar(env, vieja).catch(() => null)
    if (!f || !faltaAvisar(f, ahora)) continue
    const cada = f.plan === 'anual' ? 'anual' : 'mensual'
    // Pagado de una vez: el año, los 6 meses (el semestre), o el mes con cripto.
    const lapso = f.plan === 'anual' ? 'año' : f.plan === 'semestral' ? 'semestre' : 'mes'
    const con = f.stripe ? 'tarjeta, en Stripe' : f.cripto ? 'cripto, con NOWPayments' : 'Mercado Pago'
    const seQueda = f.estado === 'authorized' && f.plan === 'mensual' && pasoEn(env, f.moneda) ? [tuPrecioSeQueda(env, f, (hoy ??= await apoyoDeHoy(env))(f.moneda))] : []
    const enviado = await (f.estado === 'pagado'
      ? correo(env, f.email, `Tu ${lapso} de Sloth se acaba el ${fecha(f.pagado_hasta!)}`, [
          'Hola:',
          `Tu ${lapso} de apoyo a Sloth se acaba el ${fecha(f.pagado_hasta!)}. No se renueva solo: no te vamos a cobrar nada.`,
          `Si quieres seguir apoyando, paga el ${lapso} siguiente (${f.monto.toLocaleString('es-MX')} ${f.moneda}, IVA incluido) con ${con}: ${env.ORIGEN}/renovar?s=${f.id}. Tu clave es la misma y el ${lapso} nuevo empieza cuando se acabe este.`,
          'También lo renuevas desde Sloth: Opciones, Apoyo, «Renovar». Si tienes dudas, responde a este correo.'
        ])
      : correo(env, f.email, `Tu próximo cobro de Sloth: ${fecha(f.pagado_hasta!)}`, [
          'Hola:',
          `El ${fecha(f.pagado_hasta!)} ${pasarela(f)} te cobrará ${f.monto.toLocaleString('es-MX')} ${f.moneda} (IVA incluido) por tu suscripción ${cada} a Sloth.`,
          ...seQueda,
          'Si no quieres que se renueve, cancélala antes de esa fecha en Sloth: Opciones, Suscripción, «Cancelar suscripción». También puedes responder a este correo o escribirnos por WhatsApp. Lo ya pagado sigue valiendo hasta su fecha.'
        ])
    ).catch((e) => (console.error('Aviso de cobro', e instanceof Error ? e.message : e), false))
    if (enviado) await env.DB.prepare('UPDATE licencias SET avisado_para = ? WHERE id = ?').bind(f.pagado_hasta, f.id).run()
  }
}

/** Si el próximo cobro de esta suscripción (o el fin del año pagado de una vez) ya está a `AVISO` o menos y aún no se le avisó. */
export function faltaAvisar(f: Pick<Fila, 'estado' | 'pagado_hasta' | 'avisado_para'>, ahora: number): boolean {
  if ((f.estado !== 'authorized' && f.estado !== 'pagado') || !f.pagado_hasta || f.avisado_para === f.pagado_hasta) return false
  const cobro = Date.parse(f.pagado_hasta)
  return cobro > ahora && cobro - ahora <= AVISO
}
