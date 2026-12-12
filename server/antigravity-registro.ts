import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/**
 * El registro que Antigravity lleva de cada sesión (`antigravity-acp/conversations/<sesión>.db`, SQLite, tabla `steps`),
 * como lo lee T3 Code (`AntigravityTurnOutcome.ts`). Un error de Google o del modelo (un 502, sin red, la cuota) lo
 * devuelve como si fuera su respuesta, con `end_turn`; en su registro, ese turno acaba en un paso de error que dice qué
 * pasó. Solo se lee, y solo lo que añadió el turno (`ultimoPaso` antes, `falloDelTurno` después).
 */

/** CORTEX_STEP_TYPE_ERROR_MESSAGE y CORTEX_STEP_TYPE_PLANNER_RESPONSE (el modelo contestó algo). */
const PASO_ERROR = 17
const PASO_RESPUESTA = 15
/** El texto del error va al principio del paso; después sigue la traza de Go. */
const LEER = 16_384
/** Los ids de sesión de Antigravity son UUID: nada más entra en el nombre del archivo. */
const SESION = /^[\w-]+$/

/** Un error de la API de Google como lo escribe su arnés: código HTTP, mensaje y estado. */
const API = /Error (\d{3}), Message: ((?:(?!, Status: |Error \d{3}, Message: ).)+), Status: ([A-Z_]+|\d{3}[^,\n]*)/s
const CUOTA = /\breason"?\s*:\s*"?QUOTA_EXHAUSTED\b/
/** Claude rechaza un bloque de pensamiento guardado sin firma válida: está en el historial, y cada mensaje a esa sesión falla igual. */
const FIRMA = /\bmessages\.\d+\.content\.\d+(?:\.thinking\.signature: Field required|: Invalid `signature` in `thinking` block)/
const VERIFICAR = /\bVALIDATION_REQUIRED\b/
const ENLACE = /validation_url"?\s*:\s*"?(https:\/\/[^\s"\],}]+)/
const DURACION = '((?:\\d+(?:\\.\\d+)?(?:ns|us|µs|μs|ms|h|m|s))+)'
const RENUEVA = [new RegExp(`\\bquotaResetDelay"?\\s*:\\s*"?${DURACION}`), new RegExp(`\\bResets in ${DURACION}`), new RegExp(`\\bretryDelay"?\\s*:\\s*"?${DURACION}`)]
const UNIDAD: Record<string, number> = { ns: 1e-6, us: 1e-3, µs: 1e-3, μs: 1e-3, ms: 1, s: 1000, m: 60_000, h: 3_600_000 }
/** Cortes de red, que llegan sin código HTTP. */
const SIN_RESPUESTA = /\brequest failed: stream idle timeout\b/
const RED = /There was a network issue connecting to the server, please try again\.|\b(?:stream reading error|request failed: (?:Post|Get) "https?:\/\/[^"\n]{1,512}"): [^\n]{0,256}(?:unexpected EOF|(?<![A-Za-z0-9_])EOF|connection reset by peer|broken pipe|network is unreachable|no such host|TLS handshake timeout|i\/o timeout|context deadline exceeded|connection refused|use of closed network connection)(?![A-Za-z_])/
const TAMANO = /token count exceeds|maximum context length|prompt is too long|input length/i

/** `145h4m31.9s`, como escribe Go las duraciones, en ms. */
export function duracionGo(texto: string): number {
  let ms = 0
  for (const [, n, u] of texto.matchAll(/(\d+(?:\.\d+)?)(ns|us|µs|μs|ms|h|m|s)/g)) ms += Number(n) * UNIDAD[u]
  return ms
}

export interface FalloAgy {
  /**
   * `cuota`: se acabó la del grupo de modelos. `tamano`: la conversación ya no cabe. `firma`: la sesión guardada quedó
   * inservible. En estas dos últimas solo sirve otra sesión. Lo demás (`limite`, `verificar`, `red`, `google`, `otro`)
   * se arregla reintentando o fuera de Sloth.
   */
  clase: 'cuota' | 'tamano' | 'firma' | 'limite' | 'verificar' | 'red' | 'google' | 'otro'
  /** En palabras de Sloth. La de `cuota` y la de `tamano` las pone `server/antigravity.ts`, que ya las tenía. */
  mensaje: string
  /** En cuánto se renueva la cuota, en ms, si lo dice. */
  renueva?: number
}

/** Qué pasó, por el texto de un paso de error. `contesto`: el modelo ya había contestado algo en ese turno. */
export function clasificar(texto: string, contesto = false): FalloAgy {
  const api = API.exec(texto)
  const renueva = RENUEVA.map((r) => duracionGo(r.exec(texto)?.[1] ?? '')).find((ms) => ms > 0)
  if (CUOTA.test(texto)) return { clase: 'cuota', mensaje: 'Se acabó tu cuota de este grupo de modelos.', renueva }
  if (FIRMA.test(texto)) return { clase: 'firma', mensaje: 'Antigravity ya no puede mandarle al modelo lo guardado de esta conversación.' }
  if (VERIFICAR.test(texto)) {
    const enlace = ENLACE.exec(texto)?.[1]
    return { clase: 'verificar', mensaje: `Google pide verificar tu cuenta antes de seguir${enlace ? `: ${enlace}` : '. Abre Antigravity o gemini.google.com con esa cuenta y sigue sus pasos'}. Después pulsa «Reintentar».` }
  }
  if (!api) {
    if (SIN_RESPUESTA.test(texto)) return { clase: 'red', mensaje: 'Google tardó demasiado en contestarle a Antigravity. Pulsa «Reintentar».' }
    if (RED.test(texto)) return { clase: 'red', mensaje: 'Antigravity perdió la conexión con Google. Revisa tu internet y pulsa «Reintentar».' }
    return { clase: 'otro', mensaje: 'Antigravity paró este turno por un error. Pulsa «Reintentar».' }
  }
  const [, codigo, dicho, estado] = api
  const detalle = dicho.trim().slice(0, 300)
  if (codigo === '400' && TAMANO.test(dicho)) return { clase: 'tamano', mensaje: 'La conversación se pasó del tamaño que aguanta el modelo.' }
  if (codigo === '429' || estado === 'RESOURCE_EXHAUSTED') return { clase: 'limite', mensaje: `Google está frenando las peticiones de Antigravity (${detalle}). Espera un poco y pulsa «Reintentar».`, renueva }
  if (Number(codigo) >= 500) return { clase: 'google', mensaje: `Google le contestó a Antigravity con un error ${codigo} (${detalle}). No es tu cuenta ni tu proyecto: pulsa «Reintentar».` }
  // Un 404 antes de que el modelo conteste es un modelo que no existe o que tu plan no trae; después, un tropiezo pasajero.
  if (codigo === '404' && !contesto) return { clase: 'google', mensaje: `Antigravity no encontró ese modelo en tu cuenta (${detalle}). Elige otro modelo abajo y pulsa «Reintentar».` }
  return { clase: 'google', mensaje: `Antigravity paró este turno por un error ${codigo} de Google (${detalle}). Pulsa «Reintentar».` }
}

const archivo = (casa: string, sesion: string) => join(casa, 'antigravity-acp', 'conversations', `${sesion}.db`)

/** Lee la tabla `steps` del registro de una sesión. `undefined` si no se puede (o esa versión no la lleva). */
function leer<T>(ruta: string, que: (base: DatabaseSync) => T): T | undefined {
  try {
    const base = new DatabaseSync(ruta, { readOnly: true })
    try {
      base.exec('PRAGMA busy_timeout = 100')
      if (!base.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'steps'").get()) return
      return que(base)
    } finally {
      base.close()
    }
  } catch {
    return
  }
}

/**
 * El último paso que lleva apuntado una sesión, antes de mandarle un mensaje: -1 si aún no tiene registro (una sesión
 * nueva), `undefined` si no se pudo leer (y entonces ese turno no se revisa).
 */
export function ultimoPaso(casa: string, sesion: string): number | undefined {
  if (!SESION.test(sesion)) return
  const ruta = archivo(casa, sesion)
  if (!existsSync(ruta)) return -1
  return leer(ruta, (base) => {
    const idx = base.prepare('SELECT max(idx) AS idx FROM steps').get()?.idx
    return typeof idx === 'number' ? idx : -1
  })
}

/** Si lo último que el turno añadió al registro (después de `desde`) es un paso de error, qué pasó. */
export function falloDelTurno(casa: string, sesion: string, desde: number): FalloAgy | undefined {
  if (!SESION.test(sesion)) return
  const ruta = archivo(casa, sesion)
  if (!existsSync(ruta)) return
  return leer(ruta, (base) => {
    const paso = base.prepare('SELECT step_type AS tipo, substr(step_payload, 1, ?) AS texto FROM steps WHERE idx > ? ORDER BY idx DESC LIMIT 1').get(LEER, desde)
    if (paso?.tipo !== PASO_ERROR) return
    const contesto = !!base.prepare('SELECT 1 FROM steps WHERE idx > ? AND step_type = ? LIMIT 1').get(desde, PASO_RESPUESTA)
    return clasificar(paso.texto instanceof Uint8Array ? new TextDecoder().decode(paso.texto) : String(paso.texto ?? ''), contesto)
  })
}
