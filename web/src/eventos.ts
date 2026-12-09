import { useCallback, useSyncExternalStore } from 'react'
import type { AgentEvent, FileDraft } from '../../shared/types'
import { HERRAMIENTA_FLOW, hechoDeFlow, MODELOS_IMAGEN } from '../../shared/flow'
import { historialLigero, rellenar } from '../../shared/historial'
import { api } from './api'

/**
 * Los eventos de cada hilo, fuera del estado de React. Mientras el agente escribe llegan por el WebSocket hasta veinte
 * veces por segundo, y solo los pintan el chat y el estudio del hilo abierto (`useEventos`): la barra lateral, el
 * compositor y el resto de la app no se vuelven a dibujar con cada trozo. Guarda el abierto y los cuatro últimos que se
 * miraron, ya sin salidas repetidas: volver a uno no descarga su registro otra vez. Lo de un hilo que trabajó sin
 * mirarlo se tira y se pide al abrirlo.
 */

/** Un trozo del historial de un hilo, desde el evento `from`, como llega por el WebSocket. */
type Trozo = { from: number; events: AgentEvent[] }

const RECIENTES = 4
const listas = new Map<string, AgentEvent[]>()
/** Los hilos cuyo historial se está pidiendo, con lo que llega mientras tanto, para juntarlo con la respuesta. */
const cargando = new Map<string, Trozo[]>()
/** Por qué no se pudo abrir un hilo (no existe, o el servidor falló): si no, se quedaba en «Cargando…» para siempre. */
const fallos = new Map<string, string>()
/**
 * Lo que se ve de un hilo mientras se vuelve a pedir tras reconectar: va atrasado, pero vaciar el chat hasta que llegue lo
 * nuevo lo hacía parpadear cada vez que el servidor se reiniciaba. Lo que llega mientras tanto espera a lo nuevo.
 */
const viejas = new Set<string>()
/** Panel de etapas: el último borrador de cada `Write` del hilo abierto, de los diez más recientes. */
const escritos = new Map<string, FileDraft[]>()
const oyentes = new Map<string, Set<() => void>>()
let abierto: string | null = null
let conectado = false

function avisar(id: string) {
  oyentes.get(id)?.forEach((f) => f())
}

/**
 * Añade un trozo a la lista de un hilo sin repetir lo que ya tenía. Si falta algo entre los dos, `undefined`: la lista se
 * vuelve a pedir entera. Un hueco no se arregla esperando, y sin esto el hilo abierto dejaba de moverse.
 */
function conTrozo(list: AgentEvent[], { from, events }: Trozo): AgentEvent[] | undefined {
  if (from > list.length) return undefined
  const nuevos = events.slice(list.length - from)
  return nuevos.length ? [...list, ...nuevos] : list
}

/** Pide el historial del hilo abierto si no lo tiene. Lo que llega por el WebSocket mientras tanto se junta después. */
function cargar(id: string) {
  if (!conectado || (listas.has(id) && !viejas.has(id)) || cargando.has(id)) return
  const llegados: Trozo[] = []
  cargando.set(id, llegados)
  const vigente = () => cargando.get(id) === llegados && (cargando.delete(id), true)
  api<{ events: (AgentEvent | null)[] }>(`/api/sessions/${id}/historial`)
    .catch((e) => {
      // Un servidor de antes, aún sin reiniciar, no conoce esta función: se pide como antes.
      if (e instanceof Error && e.message.includes('aún no conoce esta función')) return api(`/api/sessions/${id}`).then((s) => ({ ...s, events: historialLigero(s.events) }))
      throw e
    })
    .then(
      (s) => {
        if (!vigente()) return
        // Los huecos son lo que no cambia nada: viajan como `null` (`paraMandar`).
        let list: AgentEvent[] | undefined = rellenar(s.events)
        for (const t of llegados) list = list && conTrozo(list, t)
        viejas.delete(id)
        if (list) listas.set(id, list)
        else listas.delete(id)
        fallos.delete(id)
        avisar(id)
        if (!list) cargar(id)
      },
      (e) => {
        if (!vigente()) return
        fallos.set(id, e instanceof Error ? e.message : String(e))
        avisar(id)
      }
    )
}

/** Los que se guardan además del abierto: los últimos que se miraron. */
function recortar() {
  for (const id of listas.keys()) {
    if (listas.size <= RECIENTES + 1) break
    if (id !== abierto) listas.delete(id)
  }
  // Los borradores son archivos enteros: solo se quedan los de los hilos que se guardan.
  for (const id of escritos.keys()) if (id !== abierto && !listas.has(id)) escritos.delete(id)
}

export const eventos = {
  /** Lo que hay guardado de un hilo. */
  lista: (id: string) => listas.get(id),

  /**
   * Cambia el hilo abierto. El que se deja se guarda para volver, salvo si trabaja: sus eventos ya no llegarán aquí, y lo
   * guardado se quedaría atrás.
   */
  abrir(id: string | null, trabaja: (id: string) => boolean) {
    const antes = abierto
    abierto = id
    if (antes && antes !== id && (trabaja(antes) || viejas.has(antes))) listas.delete(antes), viejas.delete(antes)
    if (id) {
      // El más reciente al final: los primeros son los que se sueltan.
      const list = listas.get(id)
      if (list) listas.delete(id), listas.set(id, list)
    }
    recortar()
    for (const otro of cargando.keys()) if (otro !== id) cargando.delete(otro)
    if (id) cargar(id)
  },

  /** Lo que llega por el WebSocket. Solo llegan los del hilo abierto; uno de otro hilo deja lo guardado de ese sin valer. */
  llegan(id: string, trozo: Trozo) {
    cargando.get(id)?.push(trozo)
    const list = listas.get(id)
    if (!list || viejas.has(id)) return
    const nueva = id === abierto ? conTrozo(list, trozo) : undefined
    if (nueva === list) return
    if (nueva) listas.set(id, nueva)
    else listas.delete(id)
    avisar(id)
    if (!nueva && id === abierto) cargar(id)
  },

  /** Un hilo que no se mira cambió (empezó o acabó un turno): lo guardado ya no vale. */
  cambio(id: string) {
    if (id !== abierto && listas.delete(id)) viejas.delete(id), avisar(id)
  },

  quitar(id: string) {
    listas.delete(id)
    viejas.delete(id)
    escritos.delete(id)
    avisar(id)
    // Si estaba abierto (borrado desde otra ventana), se vuelve a pedir y dice que ya no existe.
    if (id === abierto) cargar(id)
  },

  /**
   * Con el WebSocket cerrado no llega nada: al volver, todo lo guardado puede ir atrasado y se vuelve a pedir. El abierto
   * se sigue viendo como estaba hasta que llega (`viejas`). `true` se dice cuando ya se leyó el estado de La Fábrica.
   */
  conexion(si: boolean) {
    conectado = si
    if (!si) return
    const actual = abierto ? listas.get(abierto) : undefined
    const ids = [...listas.keys(), ...cargando.keys(), ...fallos.keys()]
    listas.clear()
    cargando.clear()
    fallos.clear()
    viejas.clear()
    if (abierto && actual) listas.set(abierto, actual), viejas.add(abierto)
    for (const id of new Set(ids)) if (id !== abierto || !actual) avisar(id)
    if (abierto) cargar(abierto)
  },

  /** Panel de etapas: lo que va escribiendo un `Write`. Solo del hilo abierto, que es el único que lo pinta. */
  escrito(id: string, draft: FileDraft) {
    if (id !== abierto) return
    escritos.set(id, [...(escritos.get(id) ?? []).filter((d) => d.id !== draft.id).slice(-9), draft])
    avisar(id)
  }
}

function oir(id: string, f: () => void) {
  let set = oyentes.get(id)
  if (!set) oyentes.set(id, (set = new Set()))
  set.add(f)
  return () => {
    set.delete(f)
    if (!set.size) oyentes.delete(id)
  }
}

/** Los eventos de un hilo; `undefined` mientras se piden. */
export function useEventos(id: string): AgentEvent[] | undefined {
  const suscribir = useCallback((f: () => void) => oir(id, f), [id])
  return useSyncExternalStore(suscribir, () => listas.get(id))
}

/** Si no se pudo abrir el hilo, por qué. */
export function useFallo(id: string): string | undefined {
  const suscribir = useCallback((f: () => void) => oir(id, f), [id])
  return useSyncExternalStore(suscribir, () => fallos.get(id))
}

const SIN_ESCRITOS: FileDraft[] = []
export function useEscritos(id: string): FileDraft[] {
  const suscribir = useCallback((f: () => void) => oir(id, f), [id])
  return useSyncExternalStore(suscribir, () => escritos.get(id) ?? SIN_ESCRITOS)
}

/**
 * Lo único de los eventos que mira el estudio de video (`Estudio.tsx`, `Etapas.tsx`, `Editor.tsx`): mensajes del usuario,
 * herramientas que fallaron y la última herramienta. Se calcula de forma incremental para no volver a pintar el estudio
 * con cada trozo de texto o pensamiento del agente.
 */
export type EventosEstudio = {
  usuarios: Extract<AgentEvent, { t: 'user' }>[]
  fallidas: ReadonlySet<string>
  ultimaHerramienta?: { key: string; input: unknown }
}

const ESTUDIO_VACIO: EventosEstudio = { usuarios: [], fallidas: new Set() }
const estudios = new WeakMap<AgentEvent, { n: number; ultimo: AgentEvent; r: EventosEstudio }>()

export function eventosEstudioDe(events?: AgentEvent[]): EventosEstudio {
  if (!events?.length) return ESTUDIO_VACIO
  let s = estudios.get(events[0])
  if (!s || s.n > events.length || events[s.n - 1] !== s.ultimo) {
    s = { n: 0, ultimo: events[0], r: ESTUDIO_VACIO }
    estudios.set(events[0], s)
  }
  if (s.n === events.length) return s.r
  let usuarios = s.r.usuarios
  let fallidas = s.r.fallidas
  let ultima = s.r.ultimaHerramienta
  let cambio = false
  for (let i = s.n; i < events.length; i++) {
    const e = events[i]
    if (e.t === 'user') {
      if (usuarios === s.r.usuarios) usuarios = [...usuarios]
      usuarios.push(e)
      cambio = true
    } else if (e.t === 'tool' && !e.parent) {
      const key = `tool:${e.name === 'subAgentActivity' ? `subagente:${(e.input as { agentThreadId?: string } | null)?.agentThreadId}` : e.id}`
      ultima = { key, input: e.input }
      cambio = true
    } else if (e.t === 'tool_update' && e.error && !fallidas.has(e.id)) {
      if (fallidas === s.r.fallidas) fallidas = new Set(fallidas)
      ;(fallidas as Set<string>).add(e.id)
      cambio = true
    }
  }
  s.n = events.length
  s.ultimo = events[events.length - 1]
  if (cambio) s.r = { usuarios, fallidas, ultimaHerramienta: ultima }
  return s.r
}

/** Lo que necesita el estudio del hilo: solo cambia cuando hay un mensaje del usuario o una herramienta nueva/fallida. */
export function useEventosEstudio(id: string): EventosEstudio {
  const suscribir = useCallback((f: () => void) => oir(id, f), [id])
  return useSyncExternalStore(suscribir, () => eventosEstudioDe(listas.get(id)))
}

/**
 * Lo que dice la cabecera de un hilo: lo que costó, lo que leyó y escribió, cuánto ocupa su contexto y los videos que
 * hizo en Google Flow (`flowVideos`, que gastaron `flowCreditos`), leídos de lo que respondió su MCP.
 */
export type Resumen = {
  cost: number
  /** Lo leído: `nuevos` (se cobra entero) más `cache` (lo que ya había leído, mucho más barato). */
  read: number
  nuevos: number
  cache: number
  out: number
  /** Los turnos acabados, y el último: sus tokens (leídos y escritos) y lo que costó, si se supo. */
  turnos: number
  ultimo?: { tokens: number; usd?: number }
  /** El tiempo que el agente pasó trabajando: la suma de cada turno, no lo que lleva abierta la sesión. */
  ms: number
  /** Los turnos sin costo (se cortaron antes de saberlo, fueron el primero tras retomar el hilo o Codex sin precio). */
  sinCosto: number
  flowVideos: number
  flowCreditos: number
  context?: { used: number; max: number }
}

/** Por el primer evento de cada hilo: lo sumado hasta ahora. Solo se suma lo nuevo, y si nada cambia va el mismo objeto. */
const sumas = new WeakMap<AgentEvent, { n: number; ultimo: AgentEvent; turnStart: number; r: Resumen; deFlow: Set<string>; pedidos: Set<string> }>()
const VACIO: Resumen = { cost: 0, read: 0, nuevos: 0, cache: 0, out: 0, turnos: 0, ms: 0, sinCosto: 0, flowVideos: 0, flowCreditos: 0 }

export function resumenDe(events?: AgentEvent[]): Resumen {
  if (!events?.length) return VACIO
  let s = sumas.get(events[0])
  if (!s || s.n > events.length || events[s.n - 1] !== s.ultimo) {
    s = { n: 0, ultimo: events[0], turnStart: 0, r: VACIO, deFlow: new Set(), pedidos: new Set() }
    sumas.set(events[0], s)
  }
  if (s.n === events.length) return s.r
  const r = { ...s.r }
  for (let i = s.n; i < events.length; i++) {
    const e = events[i]
    if (e.t === 'context') r.context = e
    if (e.t === 'turn_start') s.turnStart = e.at
    if (e.t === 'tool' && HERRAMIENTA_FLOW.test(e.name)) s.deFlow.add(e.id)
    if (e.t === 'tool_update' && e.output && s.deFlow.has(e.id)) {
      // Un video ya hecho que se vuelve a pedir sale con 0 créditos: no es otro video. Las imágenes no gastan.
      const h = hechoDeFlow(e.output)
      if (h && h.creditos > 0 && !MODELOS_IMAGEN.includes(h.modelo) && !s.pedidos.has(h.pedido ?? e.id)) {
        s.pedidos.add(h.pedido ?? e.id)
        r.flowVideos++
        r.flowCreditos += h.creditos
      }
    }
    if (e.t !== 'turn_end') continue
    r.cost += e.costUsd ?? 0
    if (e.costUsd === undefined) r.sinCosto++
    const t = e.tokens
    r.nuevos += t?.input ?? 0
    r.cache += t?.cacheRead ?? 0
    r.read = r.nuevos + r.cache
    r.out += t?.output ?? 0
    r.turnos++
    if (t) r.ultimo = { tokens: t.input + t.cacheRead + t.output, usd: e.costUsd }
    if (s.turnStart) r.ms += e.at - s.turnStart
    s.turnStart = 0
  }
  s.n = events.length
  s.ultimo = events[events.length - 1]
  const igual = (Object.keys(r) as (keyof Resumen)[]).every((k) => r[k] === s.r[k])
  if (!igual) s.r = r
  return s.r
}

/** El resumen del hilo, que solo vuelve a dibujar a quien lo usa cuando cambia (al acabar un turno, al medir el contexto). */
export function useResumen(id: string): Resumen {
  const suscribir = useCallback((f: () => void) => oir(id, f), [id])
  return useSyncExternalStore(suscribir, () => resumenDe(listas.get(id)))
}
