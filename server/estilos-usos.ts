import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { Card } from '../shared/types.ts'
import { guardar, huella } from './disco.ts'

/**
 * Lo que se mide de los estilos de la comunidad para su tienda y el fondo (`licencias/src/tienda.ts`): cada video
 * terminado con un estilo que vino de la sección Estilos (el `origen.publicacion` de su card) se le avisa a la comunidad
 * una vez, con cuál estilo, la huella del archivo y su portada de prueba (su primer cuadro, en chico), que solo ve el
 * creador de Sloth antes de pagar. Lo ya avisado se apunta en `data/estilos-usos.json`.
 * Un video rehecho (exportado otra vez en la misma carpeta, con la misma portada) no se avisa: ya contó (`mismaPortada`).
 * Se revisa al arrancar y al acabar cada turno de un hilo de esos estilos; sin cuenta o sin internet, la siguiente vez.
 * La descarga la avisa la instalación misma (`server/comunidad.ts`).
 */
export interface UsoEstilo {
  publicacion: string
  tipo: 'video' | 'descarga'
  huella?: string
  /** La llave de su portada en la comunidad. */
  prueba?: string
}

interface Opciones {
  cards(): Card[]
  /** Los videos terminados de un estilo (`videosDe` de `server/etapas.ts`). */
  videos(card: Card): { ruta: string; archivo: string }[]
  /** Sube la portada de un video y da su llave; sin portada, nada. */
  prueba(ruta: string): Promise<string | undefined>
  /** La portada de un video en chico (`portadaChica`), para reconocer uno rehecho; si no se pudo, nada. */
  portada(ruta: string): Promise<Buffer | undefined>
  /** Se lo manda al Worker y da cuántos contó; si falla, lanza. */
  enviar(usos: UsoEstilo[]): Promise<number>
}

/** Un video por avisar: con qué llave se apunta, dónde está y de qué estilo y carpeta es (`grupo`). */
type Pendiente = UsoEstilo & { llave: string; ruta: string; grupo: string }

/** Los videos que se avisan en cada petición: cada uno sube su portada, y la comunidad topa lo que se sube al día. */
const POR_ENVIO = 10

/** Los videos de estilos de la comunidad que aún no se avisan, con la llave con que se apuntan. */
export function pendientes(cards: Card[], videos: Opciones['videos'], enviados: Set<string>, huellaDe = huella): Pendiente[] {
  const lista: Pendiente[] = []
  for (const card of cards) {
    const publicacion = card.origen?.publicacion
    if (!publicacion || !card.etapas?.length) continue
    for (const v of videos(card)) {
      const h = huellaDe(v.ruta)
      const llave = `${publicacion}:${h}`
      if (!h || enviados.has(llave)) continue
      enviados.add(llave)
      const carpeta = createHash('sha1').update(v.ruta.slice(0, -v.archivo.length)).digest('hex').slice(0, 12)
      lista.push({ publicacion, tipo: 'video', huella: h, llave, ruta: v.ruta, grupo: `${publicacion}:${carpeta}` })
    }
  }
  return lista
}

/** El lado de la portada en chico, en gris: un byte por punto. */
const LADO = 32
/**
 * Hasta cuánto cambia la portada de un video rehecho, de media por punto (de 0 a 255). Medido el 29 de diciembre de 2026
 * con las 550 portadas del primer reparto: el mismo video exportado otra vez no pasó de 3; «Parte 1» y «Parte 2» con el
 * mismo dibujo dan 5 o más.
 */
const PARECIDA = 3.5
/** Una portada casi de un solo color (un video que abre en negro) no dice de qué video es. */
const LISA = 6

/** La portada de un video (`imagen`) en chico. */
export async function portadaChica(imagen: string): Promise<Buffer | undefined> {
  const { stdout } = await promisify(execFile)('ffmpeg', ['-nostdin', '-v', 'error', '-threads', '1', '-i', imagen, '-vf', `scale=${LADO}:${LADO}:flags=area,format=gray`, '-frames:v', '1', '-f', 'rawvideo', '-'], {
    encoding: 'buffer',
    timeout: 60_000
  })
  return stdout.length === LADO * LADO ? stdout : undefined
}

/** Si dos portadas en chico son del mismo video. En la duda, no: es mejor contar uno de más que quitarle uno a su autor. */
export function mismaPortada(a: Buffer, b: Buffer): boolean {
  if (!a.length || a.length !== b.length) return false
  const media = a.reduce((s, x) => s + x, 0) / a.length
  if (Math.sqrt(a.reduce((s, x) => s + (x - media) ** 2, 0) / a.length) < LISA) return false
  return a.reduce((s, x, i) => s + Math.abs(x - b[i]), 0) / a.length <= PARECIDA
}

export function usosDeEstilos(app: string, o: Opciones) {
  const archivo = join(app, 'data', 'estilos-usos.json')
  let andando: Promise<void> | undefined
  let otraVez = false

  /** Lo avisado y, por estilo y carpeta, las portadas en chico (base64) de los videos que contaron. */
  function leer(): { enviados: Set<string>; portadas: Record<string, string[]> } {
    try {
      const { enviados, portadas } = JSON.parse(readFileSync(archivo, 'utf8')) as { enviados?: string[]; portadas?: Record<string, string[]> }
      return { enviados: new Set(enviados ?? []), portadas: portadas ?? {} }
    } catch {
      return { enviados: new Set(), portadas: {} }
    }
  }

  async function revisarYa() {
    const { enviados, portadas } = leer()
    const nuevos = pendientes(o.cards(), o.videos, new Set(enviados))
    for (let i = 0; i < nuevos.length; i += POR_ENVIO) {
      const parte: (Pendiente & { portada?: Buffer })[] = []
      const rehechos: Pendiente[] = []
      // Uno por uno: cada video se compara también con los de antes de esta misma tanda.
      for (const u of nuevos.slice(i, i + POR_ENVIO)) {
        const portada = await o.portada(u.ruta).catch(() => undefined)
        const antes = [...(portadas[u.grupo] ?? []).map((p) => Buffer.from(p, 'base64')), ...parte.flatMap((x) => (x.grupo === u.grupo && x.portada ? [x.portada] : []))]
        if (portada && antes.some((a) => mismaPortada(portada, a))) {
          rehechos.push(u)
          continue
        }
        // Sin portada (el video se borró o no se pudo leer) se queda para la siguiente vez.
        const prueba = await o.prueba(u.ruta).catch(() => undefined)
        if (prueba) parte.push({ ...u, prueba, portada })
      }
      if (!parte.length && !rehechos.length) continue
      const contados = parte.length ? await o.enviar(parte.map(({ publicacion, tipo, huella, prueba }) => ({ publicacion, tipo, huella, prueba }))) : 0
      for (const u of [...parte, ...rehechos]) enviados.add(u.llave)
      // Si alguno no contó (la cuenta tiene menos de una semana), sus portadas no se apuntan: rehecho, aún puede contar.
      if (contados === parte.length) for (const u of parte) if (u.portada) (portadas[u.grupo] ??= []).push(u.portada.toString('base64'))
      guardar(archivo, JSON.stringify({ enviados: [...enviados], portadas }))
    }
  }

  /** Avisa lo pendiente. Si ya está avisando, vuelve a mirar al acabar. Nunca lanza: lo que falle se intenta la siguiente vez. */
  function revisar(): Promise<void> {
    if (andando) return ((otraVez = true), andando)
    andando = revisarYa()
      .catch(() => {})
      .finally(() => {
        andando = undefined
        if (otraVez) (otraVez = false), void revisar()
      })
    return andando
  }

  /** Si la card del hilo es de un estilo de la comunidad. */
  const deLaComunidad = (cardId: string | undefined) => !!cardId && !!o.cards().find((c) => c.id === cardId)?.origen?.publicacion

  return { revisar, deLaComunidad }
}
