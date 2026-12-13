import { closeSync, createReadStream, mkdirSync, openSync, readSync } from 'node:fs'
import { dirname } from 'node:path'
import { readFile, stat } from 'node:fs/promises'
import { createInterface } from 'node:readline'
import type { AgentEvent } from '../shared/types.ts'
import { guardar } from './disco.ts'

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
  try {
    const guardada = JSON.parse(await readFile(vista, 'utf8'))
    if (guardada.version === 1 && guardada.bytes === fuente.size && guardada.mtime === fuente.mtimeMs && Array.isArray(guardada.events)) return guardada.events
  } catch { /* Sin vista válida se reconstruye del registro original. */ }
  const events: AgentEvent[] = []
  const salidas = new Map<string, number[]>()
  const input = createReadStream(file)
  let terminado = false
  input.on('data', (chunk: Buffer) => { terminado = chunk[chunk.length - 1] === 10 })
  const lines = createInterface({ input, crlfDelay: Infinity })
  for await (const line of lines) {
    if (!line) continue
    let e: AgentEvent
    try { e = JSON.parse(line) }
    catch { continue } // Una línea incompleta no impide leer el resto.
    if (e.t === 'tool_update' && (e.output !== undefined || e.delta !== undefined)) {
      const anteriores = salidas.get(e.id) ?? []
      if (e.output !== undefined) {
        for (const i of anteriores) {
          const previo = events[i] as Extract<AgentEvent, { t: 'tool_update' }>
          const { output: _, delta: __, ...resto } = previo
          events[i] = resto
        }
        salidas.set(e.id, [events.length])
      } else { anteriores.push(events.length); salidas.set(e.id, anteriores) }
    }
    events.push(e)
  }
  const despues = await stat(file).catch(() => undefined)
  if (despues?.size === fuente.size && despues.mtimeMs === fuente.mtimeMs) {
    try {
      mkdirSync(dirname(vista), { recursive: true })
      guardar(vista, JSON.stringify({ version: 1, bytes: fuente.size, mtime: fuente.mtimeMs, terminado, events }))
    }
    catch { /* El historial sigue disponible aunque no se pueda guardar su caché. */ }
  }
  return events
}
