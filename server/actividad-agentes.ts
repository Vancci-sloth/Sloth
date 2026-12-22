/**
 * La actividad de cada agente en Opciones (`web/src/ActividadAgente.tsx`, `GET /api/actividad-agentes?agente=`): por día y
 * por modelo, los turnos (los que fallaron aparte) y los tokens que dijo el agente, de los últimos 91 días. Sale del
 * historial de cada hilo (`data/sessions/<id>.jsonl`), leyendo solo sus cierres de turno y los traspasos a otro agente:
 * un hilo que pasó de Claude a ChatGPT cuenta lo de antes para Claude. El modelo va en cada `turn_end` desde que Sloth lo
 * apunta (`Sessions.emit`); lo de antes cuenta para el agente, sin modelo. Se mira de nuevo cada 30 segundos como mucho, y
 * solo se vuelven a leer los hilos que cambiaron.
 */
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { DIAS_ACTIVIDAD, fechaActividad, type ActividadDiaria } from '../shared/actividad-agentes.ts'
import { NOMBRE_AGENTE, PROVEEDORES, proveedorDe, type Proveedor } from '../shared/providers.ts'
import type { AgentEvent, SessionMeta } from '../shared/types.ts'
import { porTandas } from './historial.ts'

const traspasos = new Map(PROVEEDORES.map(p => [NOMBRE_AGENTE[p], p]))

function sumar(dias: Dias, uso: ActividadDiaria) {
  const clave = `${uso.fecha}/${uso.modelo ?? ''}`
  const previo = dias.get(clave)
  if (!previo) {
    // Copiado: lo del hilo se guarda y se suma otra vez en la siguiente consulta.
    dias.set(clave, { ...uso })
    return
  }
  previo.turnos += uso.turnos
  previo.turnosFallidos += uso.turnosFallidos
  previo.turnosConTokens += uso.turnosConTokens
  previo.input += uso.input
  previo.output += uso.output
  previo.cacheRead += uso.cacheRead
}

type Dias = Map<string, ActividadDiaria>
/** Lo de un hilo, de todos sus días: lo de cada agente, y lo que es del que tiene ahora. */
interface DelHilo {
  size: number
  mtime: number
  porAgente: Map<Proveedor, Dias>
  delActual: Dias
}

const CIERRE = Buffer.from('{"t":"turn_end"')
const TRASPASO = Buffer.from('{"t":"info","text":"El hilo pasa de ')
const empieza = (linea: Buffer, con: Buffer) => linea.length >= con.length && !linea.compare(con, 0, con.length, 0, con.length)

/** Lee solo los cierres y los traspasos. En el historial antiguo se puede recuperar el agente, pero no el modelo. */
async function leerHilo(file: string): Promise<Pick<DelHilo, 'porAgente' | 'delActual'>> {
  const porAgente = new Map<Proveedor, Dias>()
  const suyos = (p: Proveedor) => porAgente.get(p) ?? porAgente.set(p, new Map()).get(p)!
  const delActual: Dias = new Map()
  await porTandas(file, (linea) => {
    if (!empieza(linea, CIERRE) && !empieza(linea, TRASPASO)) return
    let evento: AgentEvent
    try { evento = JSON.parse(linea.toString()) } catch { return }
    if (evento.t === 'info') {
      const nombre = /^El hilo pasa de (.+?) a .+: tu próximo mensaje/.exec(evento.text)?.[1]
      const p = nombre && traspasos.get(nombre)
      if (!p) return
      for (const uso of delActual.values()) sumar(suyos(p), uso)
      return delActual.clear()
    }
    if (evento.t !== 'turn_end' || !Number.isFinite(evento.at)) return
    const { model, agente, tokens } = evento
    const p = model ? proveedorDe(model) : agente
    sumar(p && PROVEEDORES.includes(p) ? suyos(p) : delActual, {
      fecha: fechaActividad(new Date(evento.at)), modelo: model,
      turnos: 1, turnosFallidos: evento.ok ? 0 : 1, turnosConTokens: tokens ? 1 : 0,
      input: tokens?.input ?? 0, output: tokens?.output ?? 0, cacheRead: tokens?.cacheRead ?? 0
    })
  }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  return { porAgente, delActual }
}

export function actividadAgentes(dir: string, hilos: () => SessionMeta[]) {
  let guardado: { hasta: number; resultado: Promise<Map<Proveedor, Dias>> } | undefined
  // Lo ya leído de cada hilo: solo se vuelve a leer el que cambió, y no los cientos de megas de los 91 días.
  let leidos = new Map<string, DelHilo>()

  async function leer(desde: number) {
    const total = new Map(PROVEEDORES.map(p => [p, new Map() as Dias]))
    const primera = fechaActividad(new Date(desde))
    const ahora = new Map<string, DelHilo>()
    for (const hilo of hilos()) {
      if (hilo.updatedAt < desde) continue
      const file = join(dir, `${hilo.id}.jsonl`)
      const st = await stat(file).catch(() => undefined)
      let suyo = leidos.get(hilo.id)
      if (!suyo || suyo.size !== st?.size || suyo.mtime !== st.mtimeMs) suyo = { size: st?.size ?? -1, mtime: st?.mtimeMs ?? 0, ...(await leerHilo(file)) }
      ahora.set(hilo.id, suyo)
      const partes = [...suyo.porAgente, [proveedorDe(hilo.model), suyo.delActual] as const]
      for (const [p, dias] of partes) for (const uso of dias.values()) if (uso.fecha >= primera) sumar(total.get(p)!, uso)
    }
    leidos = ahora
    return total
  }

  return async (p: Proveedor) => {
    if (!guardado || guardado.hasta <= Date.now()) {
      const desde = new Date()
      desde.setHours(0, 0, 0, 0)
      desde.setDate(desde.getDate() - DIAS_ACTIVIDAD + 1)
      const entrada = { hasta: Infinity, resultado: leer(desde.getTime()) }
      guardado = entrada
      void entrada.resultado.then(() => { entrada.hasta = Date.now() + 30_000 }, () => { guardado = undefined })
    }
    return [...((await guardado.resultado).get(p)?.values() ?? [])]
  }
}
