/**
 * Con cuántos videos trabajando a la vez Sloth deja de arrancar otro sin preguntar (ADR 0032). No es un tope: con 3 en una
 * computadora de 16 GB, una voz de 40 s llegó a tardar 22 min, pero los tres juntos acabaron antes que de dos en dos, y a
 * quien tiene más memoria no le estorban. Lo decide cada quien, cada vez.
 */
export const VIDEOS_SIN_AVISO = 2

/** El aviso antes de arrancar `nuevos` videos más, si se pasa de `VIDEOS_SIN_AVISO`. Sin pasarse, nada. */
export function avisoDeVideos(trabajando: number, nuevos = 1): string | undefined {
  const total = trabajando + nuevos
  if (total <= VIDEOS_SIN_AVISO) return
  const ya = trabajando === 1 ? 'Ya hay 1 video trabajando' : trabajando ? `Ya hay ${trabajando} videos trabajando` : `Son ${total} videos`
  return `${ya}${trabajando ? ` y con ${nuevos === 1 ? 'este' : 'estos'} serían ${total}` : ''}. Con más de ${VIDEOS_SIN_AVISO} a la vez, la computadora puede ir lenta y el audio puede tardar bastante más, sobre todo con poca memoria.`
}

/** Lo que Sloth hace ahora mismo y cómo está la computadora (`server/carga.ts`). */
export interface Carga {
  /** Lo que trabaja, ya contado y en palabras: «2 videos», «una imagen», «un audio transcribiéndose». */
  trabajando: string[]
  /** Cuántas cosas son en total. */
  cuantas: number
  /** Cuántas aguanta este equipo sin aviso (`cuantoAguanta`). */
  aguanta: number
  /** Memoria libre y total, en bytes. Sin `libre` donde esa cifra no dice nada (en Mac no cuenta la caché). */
  libre?: number
  memoria: number
  /** Cuánto del procesador se usó en el último medio minuto, de 0 a 1. */
  cpu: number
}

/**
 * Cuántas cosas a la vez (hilos de agentes, imágenes, modelos UGC, transcripciones, importaciones) lleva un equipo sin
 * aviso: una por cada 2 hilos del procesador y por cada 3 GB de memoria, y nunca menos de 2. En 16 GB y 12 hilos, 5;
 * en 8 GB y 4 hilos, 2. Como los topes del ADR 0011, es una estimación: por eso además se mira la carga real.
 */
export const cuantoAguanta = (hilos: number, memoria: number) => Math.max(2, Math.min(Math.floor(hilos / 2), Math.floor(memoria / 3e9)))

/** Con menos memoria libre que esto, lo siguiente que arranque va a disco: en la prueba del ADR 0011, ahí se atascó todo. */
export const MEMORIA_JUSTA = 1e9
/** Con el procesador por encima de esto medio minuto seguido, todo lo demás espera. */
export const CPU_AL_TOPE = 0.92

const enLista = (cosas: string[]) => (cosas.length > 1 ? `${cosas.slice(0, -1).join(', ')} y ${cosas.at(-1)}` : cosas.join(''))
const enGb = (bytes: number) => (bytes / 1e9).toFixed(1).replace('.', ',')

/**
 * El aviso de sobrecarga, para quien usa Sloth: antes de lanzar `nuevas` cosas más, o con `nuevas` en 0, si ya se pasó.
 * Sale por tres motivos, el primero que se cumpla: queda muy poca memoria, el procesador está al tope, o son más cosas a
 * la vez de las que aguanta el equipo. Sin motivo, nada. Como el de los videos, avisa y deja seguir: no es un tope.
 */
export function avisoDeCarga(c: Carga, nuevas = 0): string | undefined {
  // Con Sloth quieto, que la computadora esté llena por otros programas no es asunto de este aviso, salvo al lanzar algo.
  if (!nuevas && c.cuantas < 2) return
  const total = c.cuantas + nuevas
  const hace = c.cuantas ? `Sloth ya está haciendo ${c.cuantas === 1 ? 'una cosa' : `${c.cuantas} cosas a la vez`} (${enLista(c.trabajando)})` : ''
  let motivo: string | undefined
  let conLoQueHace = true
  if (c.libre !== undefined && c.libre < MEMORIA_JUSTA) motivo = `A tu computadora le queda muy poca memoria libre (${enGb(c.libre)} GB de ${Math.round(c.memoria / 1e9)})`
  else if (c.cpu >= CPU_AL_TOPE) motivo = `El procesador de tu computadora está casi al tope (${Math.round(c.cpu * 100)} %)`
  else if (total > c.aguanta) {
    conLoQueHace = false
    motivo = !nuevas ? hace : hace ? `${hace} y con ${nuevas === 1 ? 'esta' : 'estas'} serían ${total}` : `Son ${total} cosas a la vez`
  }
  if (!motivo) return
  // Con la memoria o el procesador como motivo, se dice también qué los está ocupando.
  const ademas = conLoQueHace && hace ? ` ${hace}.` : ''
  const consejo = nuevas
    ? 'Si sigues, tu PC puede saturarse: todo irá más lento y algo puede fallar. Puedes esperar a que termine algo o continuar de todos modos.'
    : 'Tu PC puede saturarse: todo irá más lento y algo puede fallar. Si lo notas, espera a que termine algo antes de lanzar otra cosa, o detén lo que menos te urja.'
  return `${motivo}.${ademas} ${consejo}`
}
