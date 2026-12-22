import { closeSync, createReadStream, mkdirSync, openSync, readSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { readFile, rm, stat, writeFile } from 'node:fs/promises'
import type { AgentEvent } from '../shared/types.ts'
import { renombrar } from './disco.ts'

type Usuario = Extract<AgentEvent, { t: 'user' }>

/**
 * Cada línea de un archivo, leída por trozos y sin el salto: un registro de más de 512 MB no cabe en una sola cadena de
 * Node (`ERR_STRING_TOO_LONG`), y leerlo de golpe tiraba el servidor cada vez que abría. La línea es del búfer de lectura:
 * `cada` la usa al momento, y devuelve `true` para dejar de leer. Dice si el archivo acaba con una línea a medias.
 */
export function cadaLinea(file: string, cada: (linea: Buffer) => boolean | void): boolean {
  const fd = openSync(file, 'r')
  try {
    // Pequeño: `primerUsuario` lee así el principio de cada hilo, y su primera línea casi siempre cabe en uno.
    const trozo = Buffer.alloc(64 * 1024)
    // Lo que quedó sin su salto al final de cada trozo, copiado: el siguiente trozo se lee en el mismo búfer.
    let partes: Buffer[] = []
    for (let n; (n = readSync(fd, trozo)); ) {
      const leido = trozo.subarray(0, n)
      let inicio = 0
      for (let fin; (fin = leido.indexOf(10, inicio)) !== -1; inicio = fin + 1) {
        const linea = partes.length ? Buffer.concat([...partes, leido.subarray(inicio, fin)]) : leido.subarray(inicio, fin)
        partes = []
        if (cada(linea)) return false
      }
      if (inicio < n) partes.push(Buffer.from(leido.subarray(inicio)))
    }
    if (!partes.length) return false
    cada(Buffer.concat(partes))
    return true
  } finally {
    closeSync(fd)
  }
}

/**
 * El primer mensaje del usuario de un registro, leído desde el principio hasta dar con él (casi siempre es la primera
 * línea). Ideas y Mejoras unen los hilos por ese mensaje: cargar entero el historial de cada uno, unos 400 MB, congelaba
 * el servidor medio segundo al abrirlas.
 */
export function primerUsuario(file: string): Usuario | undefined {
  let usuario: Usuario | undefined
  try {
    cadaLinea(file, (linea) => {
      try {
        const e = JSON.parse(linea.toString()) as AgentEvent
        if (e.t === 'user') usuario = e
      } catch { /* una línea dañada no tapa las siguientes */ }
      return !!usuario
    })
  } catch { /* sin registro, no hay mensaje */ }
  return usuario
}

/** Lo que se lee, se convierte o se escribe antes de dejar que el servidor atienda lo demás. */
const TANDA = 512 * 1024
const respiro = () => new Promise((r) => setImmediate(r))
/** La vista se guarda si ahorra al menos esta parte del registro: si no, es una copia casi entera que no acelera nada. */
const AHORRO = 0.25
/** Y si cabe de sobra en una cadena de Node (512 MB), que es como se vuelve a leer. */
const MAX_VISTA = 256 * 1024 * 1024

/** Como `cadaLinea`, sin detener al servidor: entre una tanda y otra atiende lo demás. Dice si acaba con su salto. */
export async function porTandas(file: string, cada: (linea: Buffer) => void): Promise<boolean> {
  let terminado = false
  // Lo que quedó de una línea al final de cada tanda.
  let partes: Buffer[] = []
  for await (const leido of createReadStream(file, { highWaterMark: TANDA }) as AsyncIterable<Buffer>) {
    terminado = leido[leido.length - 1] === 10
    let inicio = 0
    for (let fin; (fin = leido.indexOf(10, inicio)) !== -1; inicio = fin + 1) {
      const trozo = leido.subarray(inicio, fin)
      cada(partes.length ? Buffer.concat([...partes, trozo]) : trozo)
      partes = []
    }
    if (inicio < leido.length) partes.push(leido.subarray(inicio))
    await respiro()
  }
  if (partes.length) cada(Buffer.concat(partes))
  return terminado
}

/** Vista regenerable del JSONL: solo la última salida de cada herramienta, con los mismos índices que el original. */
const lecturas = new Map<string, Promise<AgentEvent[]>>()
export function leerHistorial(file: string, vista: string): Promise<AgentEvent[]> {
  const previa = lecturas.get(file)
  if (previa) return previa
  const lectura = construir(file, vista).finally(() => lecturas.delete(file))
  lecturas.set(file, lectura)
  return lectura
}

async function construir(file: string, vista: string): Promise<AgentEvent[]> {
  const fuente = await stat(file).catch((e) => { if (e.code === 'ENOENT') return undefined; throw e })
  if (!fuente) return []
  let vieja = true
  try {
    const guardada = JSON.parse(await readFile(vista, 'utf8'))
    if (guardada.version === 1 && guardada.bytes === fuente.size && guardada.mtime === fuente.mtimeMs && Array.isArray(guardada.events)) return guardada.events
  } catch (e) {
    // Sin vista válida se reconstruye del registro original.
    vieja = (e as NodeJS.ErrnoException).code !== 'ENOENT'
  }
  const events: AgentEvent[] = []
  const salidas = new Map<string, number[]>()
  let sobra = 0 // Lo que ocupan las salidas repetidas que se quitan.
  const poner = (linea: Buffer) => {
    if (!linea.length) return
    let e: AgentEvent
    try { e = JSON.parse(linea.toString()) }
    catch { return } // Una línea incompleta no impide leer el resto.
    if (e.t === 'tool_update' && (e.output !== undefined || e.delta !== undefined)) {
      const anteriores = salidas.get(e.id) ?? []
      if (e.output !== undefined) {
        for (const i of anteriores) {
          const previo = events[i] as Extract<AgentEvent, { t: 'tool_update' }>
          const { output, delta, ...resto } = previo
          sobra += (output?.length ?? 0) + (delta?.length ?? 0)
          events[i] = resto
        }
        salidas.set(e.id, [events.length])
      } else { anteriores.push(events.length); salidas.set(e.id, anteriores) }
    }
    events.push(e)
  }
  const terminado = await porTandas(file, poner)
  try {
    if (sobra >= fuente.size * AHORRO) await guardarVista(file, vista, { version: 1, bytes: fuente.size, mtime: fuente.mtimeMs, terminado }, events)
    else if (vieja) await rm(vista, { force: true })
  } catch { /* El historial sigue disponible aunque no se pueda guardar su caché. */ }
  return events
}

/** Escribe la vista por tandas, y la deja en su sitio solo si el registro sigue siendo el que se leyó. */
async function guardarVista(file: string, vista: string, datos: { version: 1; bytes: number; mtime: number; terminado: boolean }, events: AgentEvent[]) {
  const partes = [JSON.stringify(datos).slice(0, -1), ',"events":[']
  let tanda = 0
  let total = 0
  for (let i = 0; i < events.length; i++) {
    const texto = JSON.stringify(events[i])
    partes.push(i ? ',' : '', texto)
    total += texto.length + 1
    if (total > MAX_VISTA) return
    if ((tanda += texto.length) < TANDA) continue
    tanda = 0
    await respiro()
  }
  partes.push(']}')
  mkdirSync(dirname(vista), { recursive: true })
  const tmp = `${vista}.tmp`
  await writeFile(tmp, partes.join(''))
  // Justo antes de ponerla: el hilo pudo seguir, o borrarse, mientras se escribía.
  const ahora = statSync(file, { throwIfNoEntry: false })
  if (ahora?.size === datos.bytes && ahora.mtimeMs === datos.mtime) renombrar(tmp, vista)
  else await rm(tmp, { force: true })
}
