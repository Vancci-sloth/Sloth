import { statSync } from 'node:fs'
import { basename, join } from 'node:path'
import { clipsUgc, ESTILOS_UGC, FORMATOS_UGC, type CapacidadesUgc, type ClaseUgc, type EstiloUgc, type FormatoUgc, type ResolucionUgc, type TrabajoUgc } from '../shared/ugc-estudio.ts'
import { FORMATOS_VIDEO, OPCIONES_CLIPS } from '../shared/flow.ts'

/**
 * Cómo se le pide un video a cada proveedor UGC. Uno por proveedor, y nada más: el estudio
 * (`server/ugc-estudio.ts`) no sabe de ninguna marca, solo llama a estos pasos y lee lo que cada uno declara que admite
 * (`CapacidadesUgc`: formatos, detalle, piezas, estilos, si usa el guion).
 *
 * Solo entra un proveedor cuyo camino entero esté documentado: subir los archivos, crear el trabajo, preguntar por él
 * y bajar el resultado. Hoy son cuatro, de tres clases:
 * - Hedra (`habla`): la foto y una voz. Es el UGC de siempre.
 * - Runway Act-Two y Replicate con Kling Motion Control (`movimiento`): la foto y el video guía, que sí se sube.
 * - Google Flow (`referencia`): solo la foto y el texto, por el servidor local de Flow. Va con el estilo «flow» y con
 *   ningún otro, y ese estilo no va con nadie más.
 *
 * Los que se quedan fuera, por motivos que conviene no olvidar:
 * - fal.ai tiene el modelo que copia el movimiento (Wan 2.2 Animate), pero **no documenta ninguna forma de subir un
 *   archivo por HTTP**: su almacenamiento solo está en sus SDK, y las entradas tienen que ser URLs públicas, que las de
 *   esta computadora no son. Además fal avisa de que ese modelo se retira el 4 de enero de 2027.
 * - Los demás generan de sobra, pero su documentación de subida o de estado no se comprobó: cuando se compruebe, se
 *   añaden aquí y aparecen solos en la página.
 */

/** Un archivo del trabajo que el proveedor necesita. */
export interface PiezaSubida {
  ruta: string
  tipo: string
}

export interface PedidoUgc {
  foto: PiezaSubida
  /** La voz. Los de `movimiento` no la mandan: la sacan del video guía ellos, o se la devuelve Sloth al final. */
  voz?: PiezaSubida
  /** El video del que se copia el movimiento. Solo los de `movimiento`. */
  guia?: PiezaSubida
  /** La carpeta del trabajo: ahí deja el video el proveedor que lo guarda él mismo (Flow). */
  carpeta?: string
  /** Cómo se llama el video dentro de `carpeta`, cuando un trabajo pide varios (clips encadenados): cada uno, el suyo. */
  salida?: string
  /** El fotograma donde tiene que empezar el video: el último del clip anterior, cuando se encadenan. Va en vez de la foto. */
  desde?: PiezaSubida
  conFoto?: boolean
  guion: string
  formato: FormatoUgc
  resolucion: ResolucionUgc
  /** Lo que dura la voz, para los que piden la duración aparte. */
  segundos?: number
  /**
   * Se llama entre subir los archivos y crear el trabajo, que es el último momento en que cancelar no cuesta nada: si
   * lo cancelaron mientras subía, lanza y el trabajo no se crea.
   */
  seguir?: () => void
}

/** Lo que responde `mirar`. */
export interface AvanceUgc {
  listo: boolean
  /** Una URL de donde bajarlo, o el archivo que ya está en esta computadora. Solo cuando terminó. */
  video?: string
  archivo?: string
  /** El proveedor lo dio por perdido: es definitivo, no se vuelve a preguntar. */
  error?: string
  aviso?: string
  /** Sigue esperando su turno en el proveedor: todavía no empezó a generarse (ni a gastar). */
  enFila?: boolean
  /** Un estado que el adaptador no conoce. Si se repite, el estudio deja de esperar en vez de quedarse hasta el tope. */
  raro?: string
  /** Lo que costó, si el proveedor lo dice al terminar. */
  costo?: string
  /**
   * Con `error`: no lo hizo porque está en pausa (Google pausa una cuenta un rato por «actividad inusual»), no gastó
   * nada y desde esa hora se puede mandar otra vez. El estudio espera y lo reintenta él, en vez de fallar.
   */
  vuelveA?: number
}

export interface Adaptador extends CapacidadesUgc {
  /** El id del proveedor en `shared/ugc.ts`. */
  id: string
  /** Qué le hace a la foto: moverle la boca con una voz, copiarle el movimiento de un video o usarla de modelo. */
  clase: ClaseUgc
  /** Lo que hace con la foto y la voz, en una línea, para la página. */
  que: string
  /** Lo que su video guía tiene que durar, cuando el proveedor lo limita. */
  limites?: { minSegundos?: number; maxSegundos?: number; mbGuia?: number }
  /** No pide llave: va con una cuenta que ya está conectada en otra parte de Sloth (Flow). */
  sinLlave?: true
  /**
   * Tiene fila propia y no deja cancelar; lo que ya hizo y nadie recogió se recoge sin gastar volviendo a mandar lo
   * mismo (Flow, por su huella). Lo que no llegó a hacer antes de un reinicio se pierde: pedirlo otra vez sí gasta.
   */
  repideGratis?: true
  /** Lo que gasta, en una frase, para avisar antes de generar. */
  cobra?: string
  /** Lo que costará ese pedido, cuando se sabe sin preguntarle a nadie. */
  antes?(p: Pick<PedidoUgc, 'formato' | 'resolucion' | 'segundos'> & Pick<TrabajoUgc, 'audio' | 'clips'>): string | undefined
  /** Lo que costaría, preguntado al proveedor. No gasta, pero sube los archivos: solo cuando el usuario lo pide. */
  estimar?(llave: string, p: PedidoUgc): Promise<string | undefined>
  /** Manda el trabajo y devuelve con qué volver a preguntar por él, y lo que dijo que costaría. */
  empezar(llave: string, p: PedidoUgc): Promise<{ trabajo: string; costo?: string }>
  /**
   * Por dónde va. Lanza `ErrorProveedor` si no pudo preguntar; lo que el proveedor da por perdido llega en `error`.
   * `yaMismo` pide la respuesta sin quedarse esperando a que avance (para antes de borrar o de cambiar el pedido).
   */
  mirar(llave: string, trabajo: string, como?: { yaMismo?: boolean }): Promise<AvanceUgc>
  /** Lo que hay que mandar para bajar el video, si el suyo no es público. */
  bajadaCon?(llave: string): Record<string, string>
  /** El nombre para la página, si no está en `PROVEEDORES_UGC`. */
  nombre?: string
}

/**
 * Lo que falla al hablar con un proveedor, con el estado HTTP (0 si ni siquiera hubo respuesta). El estudio lo usa
 * para saber si vale la pena volver a preguntar: un corte de red o un 502 pasan; un 404 no.
 */
export class ErrorProveedor extends Error {
  readonly estado: number
  constructor(mensaje: string, estado: number) {
    super(mensaje)
    this.estado = estado
  }
}

/** Si un fallo al preguntar es de los que pasan solos: sin red, sin tiempo, saturado o caído un momento. */
export const pasajero = (e: unknown) => !(e instanceof ErrorProveedor) || e.estado === 0 || e.estado === 408 || e.estado === 425 || e.estado === 429 || e.estado >= 500
/** Si lo que falló fue la llave: puede haber caducado a media espera, y con otra recién pedida vale. */
export const deLlave = (e: unknown) => e instanceof ErrorProveedor && (e.estado === 401 || e.estado === 403)

const ESPERA = 60_000
/** Lo más que se espera una subida, pese lo que pese. */
const ESPERA_SUBIDA_MAXIMA = 30 * 60_000

/**
 * Lo que se espera la subida de un archivo: el minuto de siempre más lo que tarda en irse por una conexión lenta
 * (1 Mbit/s). Un video guía de 100 MB no cabe en un minuto, y cortarlo ahí lo hacía imposible.
 */
export const esperaDeSubida = (bytes: number) => Math.min(ESPERA_SUBIDA_MAXIMA, ESPERA + Math.ceil((bytes / 125_000) * 1000))
const esperaDe = (pieza: PiezaSubida) => {
  try {
    return esperaDeSubida(statSync(pieza.ruta).size)
  } catch {
    return ESPERA
  }
}

const causa = (e: unknown) => {
  const de = e instanceof Error ? ((e as { cause?: { code?: string; message?: string } }).cause?.code ?? (e as { cause?: { message?: string } }).cause?.message) : undefined
  return `${e instanceof Error ? e.message : String(e)}${de ? ` (${de})` : ''}`
}
const lento = (e: unknown) => e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError')
const tardo = (quien: string, espera: number) =>
  `${quien} tardó más de ${espera >= 120_000 ? `${Math.round(espera / 60_000)} min` : `${Math.round(espera / 1000)} s`} en responder. Si estabas subiendo un archivo grande, recórtalo o revisa tu conexión.`

/** El motivo que da el proveedor, venga como venga: texto, objeto, lista de validación o una página que no es JSON. */
export function motivoDe(cuerpo: any, texto: string, estado: number): string {
  const e = cuerpo?.error
  const crudo = typeof e === 'string' ? e : (e?.message ?? cuerpo?.message ?? cuerpo?.detail ?? cuerpo?.title ?? cuerpo?.errors)
  if (typeof crudo === 'string' && crudo.trim()) return crudo.trim().slice(0, 300)
  if (crudo) return JSON.stringify(crudo).slice(0, 300)
  const plano = texto.trim()
  // Una página de error (un 502 del proxy) no le dice nada a nadie.
  return plano && !plano.startsWith('<') ? plano.slice(0, 200) : `respondió ${estado}`
}

async function pedir(url: string, init: RequestInit, quien: string, espera = ESPERA): Promise<any> {
  let res: Response
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(espera) })
  } catch (e) {
    throw new ErrorProveedor(lento(e) ? tardo(quien, espera) : `No se pudo hablar con ${quien}: ${causa(e)}`, 0)
  }
  const texto = await res.text().catch(() => '')
  let cuerpo: any = null
  try {
    cuerpo = texto ? JSON.parse(texto) : null
  } catch {
    // No era JSON: el motivo, si lo hay, sale del texto.
  }
  if (!res.ok) {
    const porque = motivoDe(cuerpo, texto, res.status)
    if (res.status === 401 || res.status === 403) throw new ErrorProveedor(`${quien} no aceptó tu llave para generar (${porque}).`, res.status)
    if (res.status === 402) throw new ErrorProveedor(`Tu monedero de ${quien} no tiene saldo. Ponle fondos y vuelve a intentarlo.`, res.status)
    if (res.status === 413) throw new ErrorProveedor(`El archivo pesa demasiado para ${quien}: recórtalo o comprímelo.`, res.status)
    if (res.status === 429) throw new ErrorProveedor(`${quien} está saturado o llegaste a tu límite: espera un minuto y reintenta.`, res.status)
    throw new ErrorProveedor(`${quien}: ${porque}`, res.status)
  }
  return cuerpo
}

/** Todos los estilos van con todos: con qué se genera lo dice el modo (Premium o Flow), no el estilo. */
const ESTILOS_TRADICIONALES: readonly EstiloUgc[] = ESTILOS_UGC.map((e) => e.id)

// ─── Hedra · Character-3 ─────────────────────────────────────────────────────

const HEDRA = 'https://api.hedra.com/v3'
/**
 * Su llave es `id:secreto` y va así; un token de OAuth vale igual en esta misma cabecera. La usa también la prueba de
 * Opciones (`server/ugc.ts`), para que lo que allí se da por bueno sea lo mismo que aquí se manda.
 */
export const cabeceraHedra = (llave: string) => ({ Authorization: llave.includes(':') ? `Key ${llave}` : `Bearer ${llave}` })

/** Sube un archivo y devuelve la URL firmada con la que Hedra lo lee. Caduca en una hora: se usa enseguida. */
async function subirHedra(llave: string, pieza: PiezaSubida): Promise<string> {
  const { readFile } = await import('node:fs/promises')
  const forma = new FormData()
  forma.append('file', new Blob([await readFile(pieza.ruta)], { type: pieza.tipo }), basename(pieza.ruta))
  const r = await pedir(`${HEDRA}/files`, { method: 'POST', headers: cabeceraHedra(llave), body: forma }, 'Hedra', esperaDe(pieza))
  if (!r?.url) throw new Error('Hedra no devolvió dónde quedó el archivo.')
  return r.url as string
}

/** El cuerpo del trabajo, igual para estimar y para generar. */
const cuerpoHedra = (p: PedidoUgc, foto: string, voz: string) => ({
  input: {
    prompt: p.guion,
    aspect_ratio: p.formato,
    resolution: p.resolucion,
    start_image: { source: 'url', url: foto },
    audio: { source: 'url', url: voz }
  }
})

/** Los estados en que Hedra sigue con el trabajo. Cualquier otro que no sea final se cuenta como `raro`. */
const VIVOS_HEDRA = ['QUEUED', 'IN_QUEUE', 'PENDING', 'PROCESSING', 'IN_PROGRESS', 'RUNNING', 'FINALIZING', 'STARTING']

const hedra: Adaptador = {
  id: 'hedra',
  clase: 'habla',
  que: 'La persona de la foto habla con esa voz, con sus gestos y su boca. No copia el cuerpo.',
  cobra: 'Gasta saldo de tu monedero de Hedra.',
  formatos: FORMATOS_UGC,
  resoluciones: [{ valor: '540p' }, { valor: '720p' }, { valor: '1080p' }],
  usaGuion: true,
  usaEstilo: true,
  piezas: ['foto', 'guia', 'voz'],
  estilos: ESTILOS_TRADICIONALES,
  async estimar(llave, p) {
    if (!p.voz) return undefined
    const [foto, voz] = await Promise.all([subirHedra(llave, p.foto), subirHedra(llave, p.voz)])
    const r = await pedir(`${HEDRA}/models/hedra-character-3/estimate`, {
      method: 'POST',
      headers: { ...cabeceraHedra(llave), 'content-type': 'application/json' },
      body: JSON.stringify(cuerpoHedra(p, foto, voz))
    }, 'Hedra').catch(() => null)
    const cuanto = r?.cost ?? r?.price ?? r?.amount
    return typeof cuanto === 'number' ? `${cuanto.toFixed(2)} ${r.currency ?? 'USD'}` : undefined
  },
  async empezar(llave, p) {
    if (!p.voz) throw new Error('Hedra necesita la voz.')
    // Las URLs de la subida caducan en una hora, así que se suben aquí mismo, justo antes de mandar el trabajo.
    const [foto, voz] = await Promise.all([subirHedra(llave, p.foto), subirHedra(llave, p.voz)])
    p.seguir?.()
    const r = await pedir(`${HEDRA}/models/hedra-character-3`, {
      method: 'POST',
      headers: { ...cabeceraHedra(llave), 'content-type': 'application/json' },
      body: JSON.stringify(cuerpoHedra(p, foto, voz))
    }, 'Hedra')
    if (!r?.job_id) throw new Error('Hedra no devolvió el número del trabajo.')
    return { trabajo: String(r.job_id) }
  },
  async mirar(llave, trabajo) {
    const r = await pedir(`${HEDRA}/jobs/${encodeURIComponent(trabajo)}`, { headers: cabeceraHedra(llave) }, 'Hedra')
    const estado = String(r?.status ?? '').toUpperCase()
    const porque = typeof r?.error === 'string' ? r.error : r?.error?.message
    if (estado === 'FAILED' || estado === 'ERROR') return { listo: false, error: porque || 'Hedra no pudo generarlo.' }
    if (estado === 'CANCELED' || estado === 'CANCELLED') return { listo: false, error: 'El trabajo se canceló en Hedra.' }
    if (estado !== 'COMPLETED' && estado !== 'COMPLETE') {
      const en = estado === 'IN_QUEUE' || estado === 'QUEUED' || estado === 'PENDING' ? 'En la cola de Hedra' : 'Hedra lo está generando'
      return VIVOS_HEDRA.includes(estado) ? { listo: false, aviso: en } : { listo: false, aviso: en, raro: estado || 'sin estado' }
    }
    const salida = (r?.outputs as any[] | undefined)?.find((o) => o?.url)
    if (!salida?.url) return { listo: false, error: 'Hedra lo dio por terminado pero no dejó el video.' }
    return { listo: true, video: String(salida.url) }
  }
}

// ─── Runway · Act-Two ────────────────────────────────────────────────────────

const RUNWAY = 'https://api.dev.runwayml.com'
/** Su API va por versiones y hoy solo acepta esta; es obligatoria en cada petición. */
const VERSION_RUNWAY = '2024-11-06'
const cabeceraRunway = (llave: string) => ({ Authorization: `Bearer ${llave}`, 'X-Runway-Version': VERSION_RUNWAY })

/** Nuestros formatos en los seis tamaños que Act-Two sabe sacar. La resolución la manda el formato: no hay 1080p. */
export const TAMANOS_RUNWAY: Record<FormatoUgc, string> = { '9:16': '720:1280', '16:9': '1280:720', '1:1': '960:960', '4:3': '1104:832', '3:4': '832:1104' }

/**
 * Sube un archivo en tres pasos, que es como lo pide Runway: se pide sitio, se manda el archivo a donde diga y se
 * usa el `runway://` que devolvió. Aguanta 200 MB y vale 24 h, de sobra para generar enseguida.
 */
async function subirRunway(llave: string, pieza: PiezaSubida): Promise<string> {
  const { readFile } = await import('node:fs/promises')
  const sitio = await pedir(`${RUNWAY}/v1/uploads`, {
    method: 'POST',
    headers: { ...cabeceraRunway(llave), 'content-type': 'application/json' },
    body: JSON.stringify({ filename: basename(pieza.ruta), type: 'ephemeral' })
  }, 'Runway')
  if (!sitio?.uploadUrl || !sitio?.runwayUri) throw new Error('Runway no dijo dónde subir el archivo.')
  const forma = new FormData()
  // Los campos que manda van antes del archivo: es una subida firmada y el orden importa.
  for (const [k, v] of Object.entries(sitio.fields ?? {})) forma.append(k, String(v))
  forma.append('file', new Blob([await readFile(pieza.ruta)], { type: pieza.tipo }), basename(pieza.ruta))
  const espera = esperaDe(pieza)
  const res = await fetch(sitio.uploadUrl, { method: 'POST', body: forma, signal: AbortSignal.timeout(espera) }).catch((e) => {
    throw new ErrorProveedor(lento(e) ? tardo('Runway', espera) : `No se pudo subir el archivo a Runway: ${causa(e)}`, 0)
  })
  if (!res.ok) throw new ErrorProveedor(`Runway rechazó el archivo (${res.status}). Si pesa mucho, recórtalo.`, res.status)
  return String(sitio.runwayUri)
}

const runway: Adaptador = {
  id: 'runway',
  clase: 'movimiento',
  que: 'Act-Two: la persona de la foto hace lo del video guía, con su cuerpo, su cara y sus gestos. Copia el video tal cual: no lee el guion ni el estilo.',
  cobra: 'Gasta créditos de tu cuenta de Runway.',
  // Su video guía tiene que durar de 3 a 30 segundos; lo dice su propia documentación.
  limites: { minSegundos: 3, maxSegundos: 30 },
  formatos: FORMATOS_UGC,
  // El tamaño lo pone el formato (`TAMANOS_RUNWAY`): no hay más que uno.
  resoluciones: [{ valor: '720p', nota: 'Act-Two saca un solo tamaño por formato' }],
  // Act-Two no tiene dónde poner un texto: su cuerpo es la foto, el video y el tamaño.
  usaGuion: false,
  usaEstilo: false,
  piezas: ['foto', 'guia'],
  estilos: ESTILOS_TRADICIONALES,
  async empezar(llave, p) {
    if (!p.guia) throw new Error('Act-Two necesita el video guía.')
    const ratio = TAMANOS_RUNWAY[p.formato]
    if (!ratio) throw new Error(`Act-Two no saca el formato ${p.formato}. Hay: ${Object.keys(TAMANOS_RUNWAY).join(', ')}.`)
    const [personaje, referencia] = await Promise.all([subirRunway(llave, p.foto), subirRunway(llave, p.guia)])
    p.seguir?.()
    const r = await pedir(`${RUNWAY}/v1/character_performance`, {
      method: 'POST',
      headers: { ...cabeceraRunway(llave), 'content-type': 'application/json' },
      body: JSON.stringify({
        model: 'act_two',
        character: { type: 'image', uri: personaje },
        reference: { type: 'video', uri: referencia },
        ratio,
        // Con esto copia también el cuerpo y los gestos, no solo la cara, que es de lo que se trata.
        bodyControl: true,
        expressionIntensity: 3
      })
    }, 'Runway')
    if (!r?.id) throw new Error('Runway no devolvió el número de la tarea.')
    const creditos = r?.estimatedCost?.credits
    return { trabajo: String(r.id), costo: typeof creditos === 'number' ? `${creditos} créditos · unos ${(creditos / 100).toFixed(2)} USD` : undefined }
  },
  async mirar(llave, trabajo) {
    const r = await pedir(`${RUNWAY}/v1/tasks/${encodeURIComponent(trabajo)}`, { headers: cabeceraRunway(llave) }, 'Runway')
    const estado = String(r?.status ?? '').toUpperCase()
    if (estado === 'FAILED') return { listo: false, error: `Runway no pudo generarlo: ${r?.failure ?? r?.failureCode ?? 'sin motivo'}` }
    if (estado === 'CANCELLED' || estado === 'CANCELED') return { listo: false, error: 'La tarea se canceló en Runway.' }
    if (estado !== 'SUCCEEDED') {
      const avance = typeof r?.progress === 'number' ? ` (${Math.round(r.progress * 100)} %)` : ''
      const cola = estado === 'PENDING' || estado === 'THROTTLED'
      const aviso = `${cola ? 'En la cola de Runway' : 'Runway lo está generando'}${avance}`
      return cola || estado === 'RUNNING' ? { listo: false, aviso } : { listo: false, aviso, raro: estado || 'sin estado' }
    }
    const video = (r?.output as string[] | undefined)?.[0]
    if (!video) return { listo: false, error: 'Runway lo dio por terminado pero no dejó el video.' }
    return { listo: true, video }
  }
}

// ─── Replicate · Kling 3.0 Motion Control ────────────────────────────────────

const REPLICATE = 'https://api.replicate.com/v1'
/** Es de los «oficiales» de Replicate: va por su ruta de modelo y no lleva número de versión. */
const MODELO_REPLICATE = 'kwaivgi/kling-v3-motion-control'
const cabeceraReplicate = (llave: string) => ({ Authorization: `Bearer ${llave}` })

/** Sube un archivo a Replicate y devuelve su URL. Dura una hora, de sobra para mandarlo enseguida. */
async function subirReplicate(llave: string, pieza: PiezaSubida): Promise<string> {
  const { readFile } = await import('node:fs/promises')
  const forma = new FormData()
  forma.append('content', new Blob([await readFile(pieza.ruta)], { type: pieza.tipo }), basename(pieza.ruta))
  const r = await pedir(`${REPLICATE}/files`, { method: 'POST', headers: cabeceraReplicate(llave), body: forma }, 'Replicate', esperaDe(pieza))
  const url = r?.urls?.get
  if (!url) throw new Error('Replicate no devolvió dónde quedó el archivo.')
  return String(url)
}

const replicate: Adaptador = {
  id: 'replicate',
  clase: 'movimiento',
  que: 'Kling 3.0 Motion Control: la persona de la foto hace lo del video guía, y conserva su audio. El video sale con la forma del guía.',
  cobra: 'Gasta saldo de tu cuenta de Replicate.',
  // Su video guía va de 3 a 30 s y pesa como mucho 100 MB; lo dice la ficha del modelo.
  limites: { minSegundos: 3, maxSegundos: 30, mbGuia: 100 },
  // No se le manda formato: el video sale con la forma del guía.
  formatos: [],
  // Sus dos modos. Por debajo de 1080p va siempre el estándar: 540p no existe aquí.
  resoluciones: [{ valor: '720p', nota: 'modo estándar' }, { valor: '1080p', nota: 'modo pro, más caro' }],
  usaGuion: true,
  usaEstilo: true,
  piezas: ['foto', 'guia'],
  estilos: ESTILOS_TRADICIONALES,
  async empezar(llave, p) {
    if (!p.guia) throw new Error('Kling Motion Control necesita el video guía.')
    const [imagen, video] = await Promise.all([subirReplicate(llave, p.foto), subirReplicate(llave, p.guia)])
    p.seguir?.()
    const r = await pedir(`${REPLICATE}/models/${MODELO_REPLICATE}/predictions`, {
      method: 'POST',
      headers: { ...cabeceraReplicate(llave), 'content-type': 'application/json' },
      body: JSON.stringify({
        input: {
          image: imagen,
          video,
          // 1080p es su modo caro; con menos detalle va el barato.
          mode: p.resolucion === '1080p' ? 'pro' : 'std',
          // Con «image» solo admite 10 s de guía; con «video», los 30.
          character_orientation: 'video',
          keep_original_sound: true,
          ...(p.guion ? { prompt: p.guion } : {})
        }
      })
    }, 'Replicate')
    if (!r?.id) throw new Error('Replicate no devolvió el número de la predicción.')
    return { trabajo: String(r.id) }
  },
  async mirar(llave, trabajo) {
    const r = await pedir(`${REPLICATE}/predictions/${encodeURIComponent(trabajo)}`, { headers: cabeceraReplicate(llave) }, 'Replicate')
    const estado = String(r?.status ?? '').toLowerCase()
    if (estado === 'failed') return { listo: false, error: `Replicate no pudo generarlo: ${typeof r?.error === 'string' ? r.error : r?.error ? JSON.stringify(r.error).slice(0, 300) : 'sin motivo'}` }
    if (estado === 'canceled' || estado === 'cancelled' || estado === 'aborted') return { listo: false, error: 'La predicción se canceló en Replicate.' }
    if (estado !== 'succeeded') {
      const aviso = estado === 'starting' ? 'Replicate está arrancando el modelo' : 'Replicate lo está generando'
      return estado === 'starting' || estado === 'processing' ? { listo: false, aviso } : { listo: false, aviso, raro: estado || 'sin estado' }
    }
    // Su salida es una sola URL, pero hay modelos que devuelven lista: se admiten las dos.
    const video = typeof r.output === 'string' ? r.output : Array.isArray(r.output) ? r.output.find((x: unknown) => typeof x === 'string') : undefined
    if (!video) return { listo: false, error: 'Replicate lo dio por terminado pero no dejó el video.' }
    const tardo = r?.metrics?.predict_time
    return { listo: true, video: String(video), ...(typeof tardo === 'number' ? { costo: `${Math.round(tardo)} s de cómputo en Replicate` } : {}) }
  },
  // Sus archivos piden la llave para bajarlos.
  bajadaCon: (llave) => cabeceraReplicate(llave)
}

// ─── Google Flow · Veo, con la foto como modelo ──────────────────────────────
// Va por el mismo servidor local que la página de Flow (`server/flow/index.ts`): con la cuenta de Google que conectaste,
// su cola, sus créditos y su tope. No pide llave aparte.
//
// Lo que hay que saber de su contrato:
// - Un pedido no se puede cancelar: una vez en su fila, se hace (y gasta) aunque aquí se deje de esperar.
// - Lo ya hecho no se repite: junto a la `salida` deja su `.huella`, y un pedido igual a esa ruta la recoge sin gastar.
//   Por eso se le pide a `flow.mp4` y no a `resultado.mp4`: el estudio mueve ese archivo al recogerlo, con lo que
//   «Generar otra vez» genera de verdad y un `resultado.mp4` de otro proveedor nunca pasa por uno de Flow.
// - Sus pedidos viven en memoria: tras un reinicio responde 404. Solo se vuelve a pedir solo si lo hecho ya está en la
//   carpeta (la huella lo recoge sin gastar); si no, pedirlo otra vez gasta y lo decide el usuario.
// - Sus mensajes van dirigidos al agente («que el usuario…»): aquí se reescriben para quien usa la pantalla.

const LOCAL = () => process.env.SLOTH_URL ?? `http://127.0.0.1:${process.env.PORT ?? 4848}`

/** El modelo con que se pide: el más barato de Veo. */
export const MODELO_FLOW = 'Veo 3.1 - Lite'
/** Lo que gasta cada video con ese modelo. */
const CREDITOS_FLOW = OPCIONES_CLIPS[MODELO_FLOW]?.creditos ?? 10
/** El archivo que Flow deja en la carpeta del trabajo, con su `.huella` al lado. */
export const SALIDA_FLOW = 'flow.mp4'

async function pedirLocal(ruta: string, datos?: unknown): Promise<any> {
  let res: Response
  try {
    res = await fetch(`${LOCAL()}${ruta}`, {
      ...(datos ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(datos) } : {}),
      signal: AbortSignal.timeout(ESPERA)
    })
  } catch (e) {
    throw new ErrorProveedor(`No se pudo hablar con Google Flow dentro de Sloth: ${causa(e)}. Pulsa Reintentar.`, 0)
  }
  const cuerpo = await res.json().catch(() => null)
  if (!res.ok) throw new ErrorProveedor(paraQuienMira(typeof cuerpo?.error === 'string' ? cuerpo.error : `Google Flow respondió ${res.status}.`), res.status)
  return cuerpo
}

/** Los mensajes de Flow están escritos para el agente. Esto los deja para quien mira la pantalla, con dónde se arregla. */
export function paraQuienMira(texto: string): string {
  if (/derechos/i.test(texto) && /Opciones/.test(texto)) return 'Confirma en Opciones → Google Flow que tienes los derechos de la foto y pulsa Reintentar. No se gastó nada.'
  if (/No hay cuenta de Google/i.test(texto)) return 'Conecta tu cuenta de Google en Opciones → Google Flow y pulsa Reintentar. No se gastó nada.'
  // Google rechaza lo que usa contenido de otros, y lo dice en su jerga («intereses de proveedores de contenido de
  // terceros»): se explica qué suele ser y qué cambiar. Lo que gastó se dice tal cual vino, sin suponerlo.
  if (/terceros|third[- ]part|proveedores de contenido/i.test(texto)) {
    const cobro = /Flow cobró (\d+) créditos/.exec(texto)
    const gasto = /No gastó créditos/.test(texto) ? 'No gastó créditos.'
      : cobro ? `Flow cobró ${cobro[1]} créditos aunque no lo hizo: antes de reintentar, mira en Opciones → Google Flow cuántos te quedan.`
      : 'No se pudo comprobar si gastó créditos: míralo en Opciones → Google Flow antes de reintentar.'
    return `Google no quiso generar este video porque la foto o el texto usan contenido de otros: suele ser una persona famosa o reconocible, un personaje, o el nombre de una marca. ${gasto} Usa una foto tuya (o de alguien que te dio permiso), quita los nombres de marcas del texto y pulsa Reintentar.`
  }
  return texto
    // El nombre del icono de la tarjeta de Flow, que se cuela delante de su aviso.
    .replace(/:\s*warning\s+/i, ': ')
    .replace('Para tener más, el usuario puede agregar cuentas en Opciones → Google Flow.', 'Para tener más, agrega otra cuenta de Google en Opciones → Google Flow.')
    .replace('se puede pedir otra vez cambiando lo que Flow no aceptó', 'cambia lo que Flow no aceptó (el texto o la foto) y pulsa Reintentar')
    .replace(/No lo pidas otra vez sin decírselo al usuario\./g, 'Antes de reintentar, mira en Opciones → Google Flow cuántos créditos te quedan.')
    .replace(/\s*o elige ChatGPT\./, '.')
    .replace('(¿se fue la sesión?)', '(¿se fue la sesión de Google? Mírala en Opciones → Google Flow)')
}

/** Un formato escrito en el texto («9:16», «16 x 9»), con sus paréntesis si los lleva. */
const FORMA_ESCRITA = new RegExp(`\\s*\\(?\\b(?:${FORMATOS_UGC.map((f) => f.replace(':', '\\s?[:x×/]\\s?')).join('|')})\\b\\)?`, 'g')
/** Lo que se le añade a todo pedido: Veo, sin esto, pone subtítulos y rótulos con lo que lee. */
const CIERRE_FLOW = 'Lo que va entre comillas lo dice en voz alta y no se escribe. La imagen llena todo el cuadro, limpia: sin texto, subtítulos, rótulos ni marcas de agua.'

/**
 * El texto que recibe Veo. El formato ya va aparte (`formato`), y escrito en el texto Veo lo dibuja: un «9:16» le
 * parece la hora de un móvil y pone arriba una franja negra con ella. Se quita de todo menos de lo que va entre
 * comillas, que es lo que la persona dice.
 */
export function promptFlow(guion: string): string {
  const limpio = guion
    .split(/(«[^»]*»|“[^”]*”|"[^"]*")/)
    .map((parte, i) => (i % 2 ? parte : parte.replace(FORMA_ESCRITA, '')))
    .join('')
    .replace(/[ \t]+([.,;:])/g, '$1')
    .trim()
  return `${limpio}\n\n${CIERRE_FLOW}`
}

const flow: Adaptador = {
  id: 'flow',
  nombre: 'Google Flow',
  clase: 'referencia',
  que: `Usa tu foto como modelo y genera con Veo un clip de 8 s en 720p, con su propio audio, con tu cuenta de Google. Sin video ni voz: solo la foto y el texto, que puede llevar lo dicho en un audio del Audio Studio; si ese audio no cabe en un clip, sale en varios encadenados y unidos en un solo video.`,
  cobra: `Gasta ${CREDITOS_FLOW} créditos de tu cuenta de Google por video.`,
  sinLlave: true,
  repideGratis: true,
  // Los que Veo sabe sacar (`FORMATOS_VIDEO`), en el orden de la página.
  formatos: FORMATOS_UGC.filter((f) => FORMATOS_VIDEO[f]),
  resoluciones: [{ valor: '720p', nota: 'Veo sale siempre en 720p y 8 s' }],
  usaGuion: true,
  usaEstilo: true,
  piezas: ['foto'],
  // Todos los estilos: cada uno se arma con la foto y el texto (`enFlow` de `ESTILOS_UGC`), en clips encadenados.
  estilos: ESTILOS_TRADICIONALES,
  // Lo dicho en un audio largo se reparte en varios clips encadenados, y cada uno gasta lo suyo.
  antes: (t) => {
    const n = clipsUgc(t, 'referencia').length
    if (!n) return `${CREDITOS_FLOW} créditos de tu cuenta de Google (un clip de 8 s)`
    // Tras un corte o un fallo a medias, los clips ya hechos no se vuelven a pagar: solo cuentan los que faltan.
    const hechos = (t.clips ?? []).slice(0, n).filter((c) => c.listo).length
    const faltan = n - hechos
    if (!hechos) return `${CREDITOS_FLOW * n} créditos de tu cuenta de Google (${n} clips de 8 s, encadenados)`
    return faltan
      ? `${CREDITOS_FLOW * faltan} créditos de tu cuenta de Google (${faltan} de ${n} clips de 8 s; los otros ${hechos} ya están hechos y pagados)`
      : `0 créditos: los ${n} clips ya están hechos, solo falta unirlos`
  },
  async empezar(_llave, p) {
    if (!p.carpeta) throw new Error('Falta la carpeta del trabajo.')
    // Sin `resolucion`: Veo no la deja elegir, y mandarle otra que 720p es un rechazo.
    const r = await pedirLocal('/api/flow/generar', {
      tipo: 'video', hilo: 'ugc-' + basename(p.carpeta), prompt: promptFlow(p.guion), formato: p.formato, modelo: MODELO_FLOW,
      salida: join(p.carpeta, p.salida ?? SALIDA_FLOW),
      // La foto original va primero y el cuadro de corte guía el gesto. Solo los reintentos antiguos usan fotogramas.
      ...(p.desde && !p.conFoto ? { primerCuadro: p.desde.ruta } : { referencias: p.desde ? [p.foto.ruta, p.desde.ruta] : [p.foto.ruta] })
    })
    if (!r?.id) throw new Error('Google Flow no devolvió el número del pedido.')
    return { trabajo: String(r.id) }
  },
  async mirar(_llave, trabajo, como) {
    // Su servidor retiene la respuesta mientras el pedido no avance: poco, para que cancelar aquí no tarde en notarse.
    const r = await pedirLocal(`/api/flow/trabajos/${encodeURIComponent(trabajo)}${como?.yaMismo ? '' : '?esperar=3'}`)
    if (r?.estado === 'lista') {
      if (!r.archivo) return { listo: false, error: 'Google Flow terminó pero no dejó el video.' }
      const costo = r.creditos === 0
        ? 'Nada: Google Flow ya lo tenía hecho'
        : typeof r.creditos === 'number'
          ? `${r.creditos} créditos de Google Flow${r.cuenta ? ` (${r.cuenta})` : ''}${typeof r.quedan === 'number' ? `, quedan ${r.quedan}` : ''}`
          : undefined
      return { listo: true, archivo: String(r.archivo), costo }
    }
    if (r?.estado === 'error') return { listo: false, error: paraQuienMira(typeof r.error === 'string' && r.error ? r.error : 'Google Flow no pudo generarlo.'), ...(typeof r.vuelve === 'number' ? { vuelveA: r.vuelve } : {}) }
    if (r?.estado === 'en-fila') return { listo: false, enFila: true, aviso: 'En fila en Google Flow' }
    if (r?.estado === 'generando') return { listo: false, aviso: `Google Flow lo está generando${r.cuenta ? ` con ${r.cuenta}` : ''}` }
    return { listo: false, aviso: 'Google Flow lo está generando', raro: String(r?.estado ?? 'sin estado') }
  }
}

/** Los proveedores con los que el estudio sabe generar hoy: los de video de referencia, y Flow, con la foto como modelo. */
export const ADAPTADORES: Adaptador[] = [hedra, runway, replicate, flow]

export const adaptadorDe = (id: string) => ADAPTADORES.find((a) => a.id === id)

/**
 * Añade (o cambia) un adaptador y devuelve cómo quitarlo. Es para las pruebas: con uno de mentira se prueba la cola,
 * la recuperación y los reintentos sin red y sin gastar.
 */
export function registrarAdaptadorUgc(a: Adaptador): () => void {
  const antes = ADAPTADORES.findIndex((x) => x.id === a.id)
  const viejo = antes >= 0 ? ADAPTADORES[antes] : undefined
  if (antes >= 0) ADAPTADORES[antes] = a
  else ADAPTADORES.push(a)
  return () => {
    const i = ADAPTADORES.indexOf(a)
    if (i < 0) return
    if (viejo) ADAPTADORES[i] = viejo
    else ADAPTADORES.splice(i, 1)
  }
}
