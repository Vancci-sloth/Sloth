/**
 * Audio Studio, dentro de Modelos UGC: un audio tuyo se transcribe aquí con sus pausas, lo corriges y lo guardas con
 * nombre. Lo guardado no es el audio para el video (Google Flow no recibe audio): es **cómo se dice**, en texto, para
 * el prompt de quien hace la voz desde el texto. A un modelo se le adjunta (`TrabajoUgc.audio`, una copia de
 * `promptAudioUgc`) y va detrás del guion al generar, sin escribirse en él. El servidor está en `server/ugc-audios.ts` y la pantalla en
 * `web/src/AudioStudio.tsx`.
 *
 * Google Flow solo hace clips de unos 8 s: lo dicho en un audio más largo se reparte al final de este archivo
 * (`tramosAudioUgc`) en tramos que caben cada uno en un clip, y el estudio los genera encadenados.
 *
 * El texto lleva cada pausa donde ocurre, entre corchetes y en segundos: «Hola, mira [1,2 s] esto.». Es lo que se
 * edita a mano: cambiar una palabra, alargar una pausa, quitarla o poner otra.
 */

/** Una palabra del audio con su tiempo, en segundos. */
export interface PalabraUgc { text: string; start: number; end: number }

/** El silencio más corto que cuenta como pausa: menos es el aire normal entre dos palabras. */
export const PAUSA_UGC = 0.4

/** A qué paso se dice. Sale medido del audio y se puede cambiar. */
export const RITMOS_UGC = [
  { id: 'despacio', nombre: 'Despacio', frase: 'despacio, sin prisa' },
  { id: 'normal', nombre: 'Normal', frase: 'a ritmo de conversación' },
  { id: 'rapido', nombre: 'Rápido', frase: 'rápido, con energía' }
] as const
export type RitmoUgc = (typeof RITMOS_UGC)[number]['id']

export const MAX_NOMBRE_AUDIO = 80
export const MAX_TEXTO_AUDIO = 3000
export const MAX_TONO_AUDIO = 160
export const HUELLA_AUDIO = /^[0-9a-f]{8}$/

/** Un audio guardado en el Audio Studio. */
export interface AudioUgc {
  id: string
  creado: number
  nombre: string
  /** Lo que se dice, con sus pausas entre corchetes. Lo edita el usuario. */
  texto: string
  ritmo: RitmoUgc
  /** La entonación, con palabras del usuario («cercano, sonriendo»): el transcriptor no la mide. */
  tono: string
  /** Lo que dura el audio hasta la última palabra, en segundos. */
  segundos: number
  /** Las palabras como salieron del audio, con su tiempo: para seguirlo al reproducir. No cambian al editar. */
  palabras: PalabraUgc[]
  /**
   * El color de su orbe, sacado de su sonido mientras se grababa (volumen y frecuencias, en 8 cifras hexadecimales):
   * el que viste al terminar se queda. Un audio subido no la trae y su color sale de su id y sus tiempos.
   */
  huella?: string
  /**
   * Solo mientras se transcribe, y solo en lo que el servidor sirve (no se guarda): qué está haciendo («Cargando el
   * transcriptor…», «Transcribiendo: faltan unos 5 s») y, cuando se sabe, cuánto lleva, de 0 a 1.
   */
  aviso?: string
  avance?: number
  /**
   * Solo mientras no está listo: `transcribiendo` (el servidor sigue aunque salgas de la página) o `error` (no se pudo
   * transcribir, o se cerró Sloth a medias; el motivo va en `error`). Sin estado, está listo para corregir y usar.
   */
  estado?: 'transcribiendo' | 'error'
  error?: string
}

const coma = (n: number) => String(n).replace('.', ',')

/** Las palabras como texto, con cada pausa donde ocurre. */
export function textoConPausas(palabras: PalabraUgc[]): string {
  const trozos: string[] = []
  let fin: number | undefined
  for (const p of palabras) {
    const texto = p.text.trim()
    if (!texto) continue
    const silencio = fin === undefined ? 0 : Math.round((p.start - fin) * 10) / 10
    if (silencio >= PAUSA_UGC) trozos.push(`[${coma(silencio)} s]`)
    trozos.push(texto)
    fin = p.end
  }
  return trozos.join(' ')
}

/** El paso medido: palabras por segundo, sin contar las pausas. */
export function ritmoMedido(palabras: PalabraUgc[]): RitmoUgc {
  const dichas = palabras.filter((p) => p.text.trim())
  if (dichas.length < 2) return 'normal'
  let callado = 0
  for (let i = 1; i < dichas.length; i++) {
    const silencio = dichas[i].start - dichas[i - 1].end
    if (silencio >= PAUSA_UGC) callado += silencio
  }
  const porSegundo = dichas.length / Math.max(0.5, dichas.at(-1)!.end - dichas[0].start - callado)
  return porSegundo < 2 ? 'despacio' : porSegundo > 3.3 ? 'rapido' : 'normal'
}

/** Una pausa escrita: «[1,2 s]», y lo que se le parezca al editar a mano («[1.2]», «[ 2 s ]»). */
const PAUSA_ESCRITA = /\[\s*(\d+(?:[.,]\d+)?)\s*s?\s*\]/gi

/** El texto en sus partes, en orden: lo que se dice de corrido y cada pausa con sus segundos. */
export function partesAudio(texto: string): ({ dicho: string } | { pausa: number })[] {
  const partes: ({ dicho: string } | { pausa: number })[] = []
  let desde = 0
  const dicho = (t: string) => {
    const limpio = t.replace(/\s+/g, ' ').trim()
    if (limpio) partes.push({ dicho: limpio })
  }
  for (const m of texto.matchAll(PAUSA_ESCRITA)) {
    dicho(texto.slice(desde, m.index))
    const segundos = Math.min(10, Number(m[1].replace(',', '.')))
    if (segundos > 0) partes.push({ pausa: Math.round(segundos * 10) / 10 })
    desde = m.index + m[0].length
  }
  dicho(texto.slice(desde))
  return partes
}

/**
 * El audio como prompt: cada tramo entre comillas, cada pausa donde va con lo que dura, el paso y el tono. Los tiempos
 * van en palabras y no como «0:03», que un generador de video dibuja en pantalla. Vacío si no hay nada dicho.
 */
export function promptAudioUgc(a: Pick<AudioUgc, 'texto' | 'ritmo' | 'tono'>): string {
  const partes = partesAudio(a.texto)
  if (!partes.some((p) => 'dicho' in p)) return ''
  const tramos = partes.map((p) => ('dicho' in p ? `«${p.dicho.replace(/[«»]/g, '')}»` : `(pausa de ${coma(p.pausa)} s${p.pausa >= 0.8 ? ', respira' : ''})`))
  const paso = RITMOS_UGC.find((r) => r.id === a.ritmo)?.frase ?? RITMOS_UGC[1].frase
  const tono = a.tono.trim().replace(/[.\s]+$/, '')
  const pausas = partes.some((p) => 'pausa' in p)
  return `Habla a cámara y dice esto ${paso}${tono ? `, con tono ${tono}` : ''}${pausas ? ', respetando cada pausa donde va' : ''}: ${tramos.join(' ')}`
}

// ─── En tramos de un clip ────────────────────────────────────────────────────
//
// Google Flow (Veo) hace clips de unos 8 s. Un audio más largo se reparte en tramos que caben cada uno en un clip, y
// los clips se encadenan (`server/ugc-estudio.ts`): el último fotograma de uno es donde empieza el siguiente.

/** Lo que cabe dicho en un clip de Veo (7,9 s): tarda en arrancar y deja de 1 a 2 s muertos al final. */
export const TOPE_TRAMO_UGC = 6.5
/** Lo que un tramo puede pasarse del tope si con eso se ahorra un clip. */
const HOLGURA_TRAMO = 0.5
/** Letras por segundo cuando no hay medida fiable, por paso. */
const LETRAS_POR_RITMO: Record<RitmoUgc, number> = { despacio: 9, normal: 12.5, rapido: 15 }
/** Entre qué pasos habla Veo de verdad: más rápido no lo dice aunque el audio lo fuera. */
const LETRAS_MIN = 8
const LETRAS_MAX = 15.5

/** Lo que pesa al hablar: letras, y cada cifra como una palabra corta («20» es «veinte»). */
const letras = (t: string) => (t.match(/\p{L}/gu)?.length ?? 0) + (t.match(/\d/g)?.length ?? 0) * 3

/** A cuántas letras por segundo se dice: lo medido en el audio si el paso sigue siendo el suyo; si no, el del paso. */
export function pasoAudioUgc(a: Pick<AudioUgc, 'ritmo' | 'palabras'>): number {
  const dichas = a.palabras.filter((p) => p.text.trim())
  let medida: number | undefined
  if (dichas.length >= 5 && ritmoMedido(a.palabras) === a.ritmo) {
    let callado = 0
    for (let i = 1; i < dichas.length; i++) {
      const s = dichas[i].start - dichas[i - 1].end
      if (s >= PAUSA_UGC) callado += s
    }
    const habla = dichas.at(-1)!.end - dichas[0].start - callado
    if (habla > 0.5) medida = dichas.reduce((n, p) => n + letras(p.text), 0) / habla
  }
  return Math.min(LETRAS_MAX, Math.max(LETRAS_MIN, medida ?? LETRAS_POR_RITMO[a.ritmo] ?? LETRAS_POR_RITMO.normal))
}

/** Un trozo que no se parte, la pausa que lleva delante y cómo es la junta con el anterior. */
interface Atomo { texto: string; letras: number; pausa: number; junta: 'inicio' | 'frase' | 'coma' | 'seguido' | 'palabra' }

const FIN_FRASE = /[.!?…]["”')\]]*$/
const FIN_COMA = /[,;:—–]$/

function atomos(texto: string, caben: number): Atomo[] {
  const lista: Atomo[] = []
  let pausa = 0
  let actual = ''
  const soltar = () => {
    const t = actual.trim()
    actual = ''
    if (!t) return
    const anterior = lista.at(-1)?.texto
    const junta: Atomo['junta'] = !anterior ? 'inicio' : FIN_FRASE.test(anterior) ? 'frase' : FIN_COMA.test(anterior) ? 'coma' : 'seguido'
    // Lo que ni solo cabe se parte en trozos iguales, por palabras: no hay otro sitio.
    const n = Math.ceil(letras(t) / caben)
    const palabras = t.split(' ')
    const cada = Math.ceil(palabras.length / n)
    for (let i = 0; i < palabras.length; i += cada) {
      const parte = palabras.slice(i, i + cada).join(' ')
      lista.push({ texto: parte, letras: letras(parte), pausa: i ? 0 : pausa, junta: i ? 'palabra' : junta })
    }
    pausa = 0
  }
  for (const p of partesAudio(texto)) {
    if ('pausa' in p) {
      pausa += p.pausa
      continue
    }
    // Cada frase, y dentro de ella cada coma, es un sitio donde se puede cortar.
    for (const palabra of p.dicho.replace(/[«»]/g, '').split(' ')) {
      actual += `${palabra} `
      if (FIN_FRASE.test(palabra) || FIN_COMA.test(palabra)) soltar()
    }
    soltar()
  }
  return lista
}

/** Lo que cuesta cortar en una junta: nada tras una frase con pausa (y menos cuanto más larga), mucho a media frase. */
function costoJunta(a: Atomo): number {
  const premio = Math.min(a.pausa, 2) * 10
  if (a.junta === 'frase') return (a.pausa ? 0 : 25) - premio
  if (a.junta === 'coma') return (a.pausa ? 45 : 75) - premio
  if (a.junta === 'seguido') return 60 - premio
  return 150
}

export interface TramoUgc {
  /** El prompt de ese tramo, con la forma de `promptAudioUgc`. */
  dice: string
  /** Lo que se calcula que dura dicho, con sus pausas de dentro. */
  segundos: number
  /** La pausa que había entre este tramo y el anterior (0 en el primero): al unir, es el aire entre los dos clips. */
  pausaAntes: number
  /** Dónde cayó su corte: `frase` es limpio; `pausa` y `coma` son a media frase; `palabra`, que una frase sola no cabía. */
  empieza: 'frase' | 'pausa' | 'coma' | 'palabra'
}

/** Lo dicho, en tramos que caben cada uno en un clip. Con el texto de ahora (corregido o no), no con los tiempos crudos. */
export function tramosAudioUgc(a: Pick<AudioUgc, 'texto' | 'ritmo' | 'tono' | 'palabras' | 'segundos'>, tope = TOPE_TRAMO_UGC): TramoUgc[] {
  const paso = pasoAudioUgc(a)
  const ats = atomos(a.texto, Math.max(10, Math.floor(tope * paso)))
  const n = ats.length
  if (!n) return []
  // Los átomos i..j-1 dichos de corrido, con las pausas de dentro. La pausa de la junta i no cuenta: ahí va el corte.
  const dura = (i: number, j: number) => {
    let s = 0
    for (let k = i; k < j; k++) s += ats[k].letras / paso + (k > i ? ats[k].pausa : 0)
    return s
  }
  // El mejor reparto de los j primeros átomos: primero menos clips (cada uno se paga), luego los cortes más limpios.
  const mejor = [{ clips: 0, costo: 0, desde: -1 }]
  for (let j = 1; j <= n; j++) {
    let m = { clips: Infinity, costo: Infinity, desde: j - 1 }
    for (let i = j - 1; i >= 0; i--) {
      const d = dura(i, j)
      if (d > tope + HOLGURA_TRAMO && i < j - 1) break
      // Pasarse un poco del tope sale caro, pero menos que un clip más por una frase suelta; y uno corto deja al clip
      // segundos vacíos que Veo rellena a su aire.
      const costo = mejor[i].costo + 100 + (i ? costoJunta(ats[i]) : 0) + Math.max(0, d - tope) * 400 + Math.max(0, 4 - d) * 20
      const clips = mejor[i].clips + 1
      if (clips < m.clips || (clips === m.clips && costo < m.costo)) m = { clips, costo, desde: i }
    }
    mejor.push(m)
  }
  const cortes: number[] = []
  for (let j = n; j > 0; j = mejor[j].desde) cortes.unshift(mejor[j].desde)
  return cortes.map((i, c) => {
    const j = cortes[c + 1] ?? n
    // De vuelta a texto con sus pausas, y de ahí al mismo prompt de siempre.
    const texto = ats.slice(i, j).map((x, k) => (k && x.pausa ? `[${coma(Math.round(x.pausa * 10) / 10)} s] ` : '') + x.texto).join(' ')
    const { junta, pausa } = ats[i]
    return {
      dice: promptAudioUgc({ texto, ritmo: a.ritmo, tono: a.tono }),
      segundos: Math.round(dura(i, j) * 10) / 10,
      pausaAntes: c ? Math.round(pausa * 10) / 10 : 0,
      empieza: junta === 'inicio' || junta === 'frase' ? 'frase' : junta === 'palabra' ? 'palabra' : pausa ? 'pausa' : junta === 'coma' ? 'coma' : 'palabra'
    }
  })
}
