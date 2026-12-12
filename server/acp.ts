import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { extname } from 'node:path'
import type { AgentEvent, Tokens } from '../shared/types.ts'
import { conRutas, IMAGE_TYPES, tipoImagen, type AgentOptions, type AgentRun, type SkillRef } from './agent.ts'
import { esperaDespierta } from './silencio.ts'
import { conSkill, instrucciones, mcpSloth } from './instrucciones.ts'
import { RpcLineas } from './rpc-lineas.ts'

/**
 * Los agentes que hablan ACP (Agent Client Protocol) por stdio: Grok (`grok agent stdio`), Antigravity (el servidor ACP
 * de Google), Gemini CLI (`gemini --acp`) y omp (`omp acp`). Como lo hace T3 Code (`packages/provider-acp`), pero solo lo que usa Sloth:
 * sin permisos (se acepta cada herramienta, como con los demás agentes), sin terminal ni escritura de archivos del lado
 * de Sloth (el agente las hace él mismo) y un proceso por hilo, salvo los `compartido`: uno para todos sus hilos, cada
 * uno en su sesión.
 *
 * ACP no tiene instrucciones de sistema: las de Sloth van al principio del primer mensaje de cada proceso. El modelo y su
 * esfuerzo se eligen con las opciones de la sesión (`configOptions`), o con `session/set_model` si no las trae.
 */

export interface SaborAcp {
  /** «Grok», «Antigravity»: en los mensajes. */
  nombre: string
  /** El prefijo de sus modelos (`grok:`). */
  prefijo: string
  /** El programa con sus argumentos y su entorno, para la cuenta `cuenta` (la de `cuenta()`). Puede fallar (falta la cuenta). */
  lanzar(opts: AgentOptions, cuenta?: string): { command: string; args: string[]; env: NodeJS.ProcessEnv; alCerrar?(): void }
  /**
   * Con varias cuentas (Antigravity), con cuál trabaja un hilo: cada una tiene su proceso compartido, y el de una que se
   * quedó sin cuota sigue con los hilos que ya llevaba.
   */
  cuenta?(opts: AgentOptions): string
  /** Cómo se presenta Sloth: Antigravity solo ofrece los modelos que no son de Gemini a clientes que conoce (Zed). */
  clientInfo?: { name: string; version: string }
  /** Lee él mismo los archivos que le piden (Antigravity). */
  leeArchivos?: boolean
  /** Inicia sesión antes de abrirla, cada vez (Antigravity). */
  autenticar?: string
  /** Lo que contestó ese inicio de sesión, con la cuenta del proceso (Antigravity dice ahí el plan de Google). */
  alAutenticar?(resultado: any, cuenta?: string): void
  /** El modo que se elige al abrir la sesión, como opción o con `session/set_mode` (`yolo`: sin preguntar). */
  modo?: string
  /** No sabe compactar cuando se le pide (Gemini comprime solo). */
  sinCompactar?: boolean
  /** Lo que lleva `session/cancel` (Grok: `ctrl_c`, que no deja que las tareas de fondo lo despierten). */
  cancelarMeta?: Record<string, unknown>
  /** Un error que dice que falta iniciar sesión, en palabras de Sloth. */
  sinCuenta: string
  /** El error de un turno en palabras de Sloth, si lo reconoce. */
  traducir?(mensaje: string): string | undefined
  /** Los modelos que dio la sesión, para guardarlos (Antigravity no tiene otra forma de listarlos). */
  alVerModelos?(opciones: OpcionAcp[]): void
  /**
   * Un solo proceso para todos sus hilos, cada uno en su sesión (Antigravity: cada proceso desempaca cientos de MB y
   * tarda unos 40 s en arrancar). Sigue vivo `SIN_HILOS` después de que se cierra el último, para el que venga.
   */
  compartido?: boolean
  /** Lo que se espera sin novedades para dar por acabado un turno que abrió solo, en ms (60 s si no se dice). */
  silencio?: number
  /** Si tarda en arrancar: lo que se espera que tarde, en ms, para la barra del hilo, y lo que tardó. */
  arranque?: { dura(): number; medido(ms: number): void }
  /** Lo que se espera a que conteste `initialize`, en ms (3 min si no se dice). */
  esperaInicio?(): number
  /**
   * Una línea que no es del protocolo. `romper` da por perdida una sesión de ese proceso (Antigravity avisa ahí de que
   * su agente local se cayó y no volvió): su turno acaba con relevo, y los demás hilos del proceso siguen.
   */
  alTexto?(linea: string, romper: (sesion: string, error: string) => void): void
  /** Lo que lleva `_meta` al abrir o retomar una sesión (Antigravity: las herramientas que no se le dejan). */
  metaSesion?: Record<string, unknown>
  /** Antes de cada turno, por dónde va el registro que lleva él mismo de la sesión (Antigravity): `errorDe` lo recibe. */
  marcar?(sesion: string): unknown
  /**
   * Un error que llega como si fuera su respuesta (Antigravity: un texto y `end_turn`), con el modelo y la cuenta del
   * proceso, la sesión y su `marca` de antes del turno. `relevo`: esa sesión ya no sirve (o su cuenta, y sigue en otra).
   */
  errorDe?(texto: string, de: { modelo: string; cuenta?: string; sesion: string; marca?: unknown }): { error: string; relevo?: boolean } | undefined
  /** `inputTokens` no trae lo leído de caché (Antigravity 1.4.5); los demás lo incluyen y se les resta. */
  entradaSinCache?: boolean
  /** Cuánto se le aguanta callado en un turno, en ms, sin herramientas abiertas y con ellas. Sin esto, se le espera siempre. */
  mudo?: { sin: number; con: number }
  /** Ni compacta ni dice de verdad cuánto lleva (Antigravity): sin anillo, y `/compact` lo pasa a otra sesión con un resumen. */
  contextoOpaco?: boolean
}

export interface OpcionAcp {
  id: string
  category?: string
  type?: string
  currentValue?: string
  options?: ({ value: string; name?: string } | { group?: string; name?: string; options: { value: string; name?: string }[] })[]
}

/** Las opciones de un select de ACP, aunque vengan en grupos. */
export const valoresDe = (o?: OpcionAcp) => (o?.options ?? []).flatMap((x) => ('options' in x ? x.options : [x]))

const CERO: Tokens = { input: 0, output: 0, cacheRead: 0 }

/** El aviso, de Sloth a una sesión, de que su agente ya no la atiende (`SaborAcp.alTexto`). */
const ROTA = '_sloth/rota'

/** Cada cuánto se le vuelve a mandar un mensaje a un agente que dice estar ocupado (omp). */
const OCUPADO = 1000

/** Un turno que acabó sin terminar lo que hacía: lo que se le dice al usuario. Los demás finales no llevan mensaje. */
export function finCortado(fin: string | undefined, nombre: string): string | undefined {
  if (fin === 'refusal') return `${nombre} se negó a seguir.`
  if (fin === 'max_tokens') return `${nombre} se quedó sin espacio para contestar y cortó la respuesta. Escribe «sigue» para que continúe.`
  if (fin === 'max_turn_requests') return `${nombre} llegó a su tope de pasos en un turno y se detuvo. Escribe «sigue» para que continúe.`
  if (fin === 'rate_limit') return `Llegaste al límite de uso de ${nombre}. Espera o revisa tu plan.`
  if (fin === 'error') return `${nombre} falló.`
}

/** Los tipos de imagen que se conocen por sus primeros bytes: un `.png` que en realidad es JPEG se manda como JPEG. */
export function tipoDeImagen(datos: Uint8Array, ruta: string): string {
  return tipoImagen(datos) ?? IMAGE_TYPES[extname(ruta).toLowerCase()] ?? 'image/png'
}

/** Un proceso del agente con su `initialize` (y su inicio de sesión), y las sesiones que lo usan, por su id. */
export interface Conexion {
  rpc: RpcLineas
  ini: Promise<any>
  /** Cuándo se lanzó, y si ya acabó de arrancar. */
  desde: number
  lista?: boolean
  sesiones: Map<string, (method: string, params: any) => void>
  cierres: Set<(error?: Error) => void>
  usos: number
  reloj?: ReturnType<typeof setTimeout>
  /** Con qué cuenta (`SaborAcp.cuenta`), y su sitio en `compartidas`. */
  cuenta?: string
  clave: string
}

/** Las de los sabores `compartido`, por su prefijo (y su cuenta, `prefijo:cuenta`), mientras vivan. */
const compartidas = new Map<string, Conexion>()
const SIN_HILOS = 10 * 60_000
process.once('exit', () => compartidas.forEach((c) => c.rpc.close(true)))

/** Cierra el proceso compartido de una cuenta (o los de todas), con los hilos que lleve: al quitar la cuenta ya no vale. */
export function cerrarCompartida(sabor: SaborAcp, cuenta?: string) {
  for (const [clave, c] of [...compartidas]) {
    if (cuenta === undefined ? clave === sabor.prefijo || clave.startsWith(`${sabor.prefijo}:`) : clave === `${sabor.prefijo}:${cuenta}`) c.rpc.close()
  }
}

/** La conexión para un hilo: la compartida si la hay y sigue viva, o un proceso nuevo. `lanzar` puede fallar. */
export function conectar(sabor: SaborAcp, opts: AgentOptions, cuenta = sabor.cuenta?.(opts)): Conexion {
  const clave = cuenta === undefined ? sabor.prefijo : `${sabor.prefijo}:${cuenta}`
  const viva = sabor.compartido ? compartidas.get(clave) : undefined
  if (viva && !viva.rpc.terminado) {
    clearTimeout(viva.reloj)
    viva.usos++
    return viva
  }
  const l = sabor.lanzar(opts, cuenta)
  const c = { desde: Date.now(), sesiones: new Map(), cierres: new Set(), usos: 1, cuenta, clave } as unknown as Conexion
  // El compartido no es de la carpeta de ningún hilo: cada sesión lleva la suya.
  c.rpc = new RpcLineas(sabor.nombre, l.command, l.args, { cwd: sabor.compartido ? tmpdir() : opts.cwd, env: l.env }, {
    alAvisar: (method, params) => c.sesiones.get(params?.sessionId)?.(method, params),
    alPedir: (method, params) => pedir(sabor, method, params),
    alTexto: sabor.alTexto && ((linea) => sabor.alTexto!(linea, (sesion, error) => c.sesiones.get(sesion)?.(ROTA, { sessionId: sesion, error }))),
    alCerrar(error) {
      l.alCerrar?.()
      if (compartidas.get(clave) === c) compartidas.delete(clave)
      for (const f of [...c.cierres]) f(error)
    }
  })
  c.ini = (async () => {
    const ini = await c.rpc.request('initialize', {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: !!sabor.leeArchivos, writeTextFile: false }, terminal: false },
      clientInfo: sabor.clientInfo ?? { name: 'sloth', version: '1' }
    }, sabor.esperaInicio?.() ?? 180_000)
    if (sabor.autenticar) {
      const sesion = await c.rpc.request('authenticate', { methodId: sabor.autenticar }, 300_000)
      sabor.alAutenticar?.(sesion, cuenta)
    }
    c.lista = true
    return ini
  })()
  // Si no arranca (sin cuenta), el siguiente hilo prueba con otro proceso.
  c.ini.catch(() => compartidas.get(clave) === c && compartidas.delete(clave))
  if (sabor.compartido) compartidas.set(clave, c)
  return c
}

/** Un hilo deja la conexión: la suya se cierra; la compartida, un rato después del último. */
export function soltar(sabor: SaborAcp, c: Conexion) {
  if (--c.usos > 0) return
  // La que no arrancó ya no es la compartida: se cierra ya.
  if (!sabor.compartido || compartidas.get(c.clave) !== c) return c.rpc.close()
  c.reloj = setTimeout(() => c.rpc.close(), SIN_HILOS)
  c.reloj.unref()
}

/** Lo que el agente le pide a Sloth, de cualquier sesión. */
async function pedir(sabor: SaborAcp, method: string, params: any) {
  if (method === 'session/request_permission') {
    // Sin permisos, como con Claude y Codex: una vez (las de «siempre» se guardan en el proyecto).
    const ops: { optionId: string; kind: string }[] = params?.options ?? []
    const elegida = ops.find((o) => o.kind === 'allow_once') ?? ops.find((o) => o.kind === 'allow_always')
    return elegida ? { outcome: { outcome: 'selected', optionId: elegida.optionId } } : { outcome: { outcome: 'cancelled' } }
  }
  if (method === 'fs/read_text_file' && sabor.leeArchivos) {
    const lineas = readFileSync(params.path, 'utf8').split('\n')
    const desde = Math.max(0, (params.line ?? 1) - 1)
    return { content: lineas.slice(desde, params.limit ? desde + params.limit : undefined).join('\n') }
  }
  // Las preguntas con formulario: la interfaz no sabe contestarlas, y el turno se quedaría esperando.
  if (/ask_user_question|exit_plan_mode/.test(method)) return { outcome: 'cancelled' }
  throw new Error('Sloth no admite esta petición. Pregunta al usuario con un mensaje normal.')
}

/** El nombre y la entrada de una herramienta de ACP, como las de Claude que ya dibuja la interfaz. */
function herramienta(t: { kind?: string; title?: string; rawInput?: any; locations?: { path: string }[] }): { name: string; input: unknown } {
  const r = t.rawInput && typeof t.rawInput === 'object' ? t.rawInput : {}
  const ruta = t.locations?.[0]?.path ?? r.path ?? r.file_path ?? r.filePath ?? r.AbsolutePath ?? r.TargetFile
  const titulo = t.title ?? ''
  if (/^mcp__/.test(titulo)) return { name: titulo.split(/\s/)[0], input: r }
  switch (t.kind) {
    case 'execute':
      return { name: 'Bash', input: { command: r.command ?? r.CommandLine ?? r.cmd ?? titulo, description: titulo } }
    case 'edit':
    case 'delete':
    case 'move':
      return { name: 'Edit', input: { ...r, file_path: ruta ?? titulo } }
    case 'read':
      return { name: 'Read', input: { ...r, file_path: ruta ?? titulo } }
    case 'search':
      return { name: 'Grep', input: { pattern: r.pattern ?? r.query ?? titulo, path: ruta } }
    case 'fetch':
      return { name: 'WebFetch', input: { url: r.url ?? titulo, prompt: titulo } }
  }
  return { name: titulo || 'Herramienta', input: r }
}

/** El texto de lo que devolvió una herramienta de ACP. */
function salida(u: { content?: any[]; rawOutput?: unknown }): string {
  const partes = (u.content ?? []).map((c) => (c.type === 'content' && c.content?.type === 'text' ? c.content.text : c.type === 'diff' ? `${c.path}` : ''))
  const texto = partes.filter(Boolean).join('\n')
  if (texto) return texto
  if (typeof u.rawOutput === 'string') return u.rawOutput
  return u.rawOutput ? JSON.stringify(u.rawOutput, null, 2) : ''
}

export function startAcp(sabor: SaborAcp, opts: AgentOptions): AgentRun {
  const emit = (e: AgentEvent) => opts.onEvent(e)
  const modelo = opts.model.slice(sabor.prefijo.length + 1)
  let con: Conexion | undefined
  let sesion = ''
  let cerrado = false
  let busy = false
  /** Si hay un `session/prompt` sin contestar: el turno lo cierra su respuesta. */
  let pidiendo = false
  /** En un turno que abrió el agente solo: las herramientas sin acabar y el reloj del silencio (`vigilar`). */
  const abiertas = new Set<string>()
  let reloj: ReturnType<typeof setTimeout> | undefined
  /** Cuándo se lanzó el proceso, si aún no había arrancado: su primer mensaje enseña la barra (`arranque`). */
  let arrancando = 0
  /** Hasta que no llega la respuesta de `session/load`, lo que manda es el historial que repite: no se dibuja. */
  let cargando = false
  let detenido = false
  let primero = true
  let ventana = 0
  /** El número del mensaje del turno: cada herramienta abre otro, para que el texto de después no se pegue al de antes. */
  let parte = 0
  let turno = 0
  /**
   * Va delante de `turno` en los ids: cada proceso cuenta desde 0, y sin esto lo primero que escribe un hilo retomado
   * llevaba el id de lo primero del hilo y se pegaba a ese mensaje.
   */
  const vez = Date.now().toString(36)
  let pendiente: { text: string; images: string[] }[] = []
  let tokens = CERO
  let costo = 0
  /**
   * El costo que dice `usage_update` (omp) es el de toda la sesión: al turno va lo que creció (`costoSesion`). De una sesión
   * retomada no se sabe lo de antes hasta su primer aviso (`undefined`), y ese turno va sin costo antes que con el de toda la
   * sesión.
   */
  let gastado: number | undefined = 0
  let costoSesion = 0
  /** Lo que escribió desde su última herramienta: un error de `errorDe` es todo su último mensaje. */
  let ultimo = ''
  /** Cancela el plazo de `escuchar`. */
  let mudez: (() => void) | undefined
  /** Por dónde iba el registro del agente al empezar el turno (`SaborAcp.marcar`). */
  let marca: unknown
  /** Los comandos que la sesión dijo tener (`available_commands_update`), si lo dijo. */
  let comandos: Set<string> | undefined
  /** Por qué esta sesión ya no sirve (`ROTA`): cada mensaje acaba con relevo. */
  let rota = ''

  const terminar = (ok: boolean, error?: string, extra?: { caida?: boolean; relevo?: 'sigue' | 'espera' }) => {
    if (!busy) return
    busy = false
    mudez?.()
    const usd = costoSesion || costo
    emit({ t: 'turn_end', at: Date.now(), ok, error, tokens, ...(usd ? { costUsd: usd } : {}), ...extra })
    tokens = CERO
    costo = 0
    costoSesion = 0
  }

  /** Cierra el turno con lo que diga `errorDe`, si su último mensaje es un error. */
  function cerrarConError() {
    const malo = sabor.errorDe?.(ultimo, { modelo, cuenta: con?.cuenta, sesion, marca })
    if (!malo) return false
    pendiente = []
    terminar(false, malo.error, malo.relevo ? { caida: true, relevo: 'sigue' } : undefined)
    return true
  }

  // `session/prompt` no tiene plazo: con un turno largo no se sabe cuánto tardará. Pero Antigravity puede no contestar
  // nunca (dos hilos de un cliente, una hora y media cada uno), y solo una sesión nueva lo saca de ahí. El tiempo con la
  // computadora suspendida no cuenta (`esperaDespierta`).
  function escuchar() {
    mudez?.()
    if (!sabor.mudo) return
    mudez = esperaDespierta(abiertas.size ? sabor.mudo.con : sabor.mudo.sin, () => {
      if (!busy || !pidiendo) return
      pidiendo = false
      turno++
      pendiente = []
      con?.rpc.notify('session/cancel', { sessionId: sesion, ...(sabor.cancelarMeta ? { _meta: sabor.cancelarMeta } : {}) })
      terminar(false, `${sabor.nombre} dejó de contestar.`, { caida: true, relevo: 'sigue' })
    })
  }

  function oir(method: string, p: any) {
    if (method !== 'session/update') return oirVendedor(method, p)
    if (p?.sessionId !== sesion) return
    const u = p.update ?? {}
    if (u.sessionUpdate === 'available_commands_update') return void (comandos = new Set((u.availableCommands ?? []).map((c: { name?: string }) => String(c?.name ?? '').trim().toLowerCase().replace(/^\//, ''))))
    // Lo que repite de antes: Grok lo marca en el `_meta` del aviso, no en el de `update` (T3 Code).
    if (cargando || p._meta?.isReplay || u._meta?.isReplay) return
    // Lo que manda solo, sin un mensaje de Sloth (termina algo de fondo y sigue): es un turno suyo.
    if (!busy && ['agent_message_chunk', 'agent_thought_chunk', 'tool_call'].includes(u.sessionUpdate)) {
      busy = true
      turno++
      abiertas.clear()
      ultimo = ''
      marca = sabor.marcar?.(sesion)
      emit({ t: 'turn_start', at: Date.now() })
    }
    if (u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') {
      if (u.status === 'completed' || u.status === 'failed') abiertas.delete(u.toolCallId)
      else if (u.sessionUpdate === 'tool_call') abiertas.add(u.toolCallId)
    }
    if (busy && !pidiendo) vigilar()
    if (pidiendo) escuchar()
    // Grok dice cuánto lleva el contexto en el `_meta` del aviso, hermano de `update`.
    const total = p._meta?.totalTokens ?? u._meta?.totalTokens
    if (typeof total === 'number' && ventana && !sabor.contextoOpaco) emit({ t: 'context', used: total, max: ventana })
    switch (u.sessionUpdate) {
      case 'agent_message_chunk':
      case 'agent_thought_chunk': {
        const texto = u.content?.type === 'text' ? u.content.text : ''
        if (texto && u.sessionUpdate === 'agent_message_chunk') ultimo += texto
        if (texto) emit({ t: u.sessionUpdate === 'agent_message_chunk' ? 'text' : 'thinking', id: `${vez}:${turno}:${parte}${u.sessionUpdate === 'agent_thought_chunk' ? ':pensamiento' : ''}`, delta: texto })
        return
      }
      case 'tool_call': {
        parte++
        ultimo = ''
        const h = herramienta(u)
        emit({ t: 'tool', id: u.toolCallId, name: h.name, input: h.input })
        if (u.status === 'completed' || u.status === 'failed') emit({ t: 'tool_update', id: u.toolCallId, done: true, error: u.status === 'failed', output: salida(u) })
        return
      }
      case 'tool_call_update':
        if (u.status === 'completed' || u.status === 'failed') emit({ t: 'tool_update', id: u.toolCallId, done: true, error: u.status === 'failed', output: salida(u) })
        return
      case 'plan':
        // Como la lista de tareas de Claude (TodoWrite), que la interfaz ya dibuja.
        parte++
        emit({ t: 'tool', id: `plan:${vez}:${turno}:${parte}`, name: 'TodoWrite', input: { todos: (u.entries ?? []).map((e: any) => ({ content: e.content, status: e.status === 'in_progress' ? 'in_progress' : e.status })) } })
        emit({ t: 'tool_update', id: `plan:${vez}:${turno}:${parte}`, done: true, output: '' })
        return
      case 'usage_update':
        if (typeof u.used === 'number' && typeof u.size === 'number') {
          ventana = u.size
          if (!sabor.contextoOpaco) emit({ t: 'context', used: u.used, max: u.size })
        }
        if (u.cost?.currency === 'USD' && typeof u.cost.amount === 'number') {
          if (gastado !== undefined) costoSesion += Math.max(0, u.cost.amount - gastado)
          gastado = u.cost.amount
        }
        return
    }
  }

  /** Los tokens y el costo de un turno, como los dan Grok, Gemini (que cuenta aparte lo que piensa) y omp. */
  function contar(u: any) {
    if (!u) return
    const cache = sabor.entradaSinCache ? 0 : (u.cachedReadTokens ?? 0) + (u.cacheCreationTokens ?? 0)
    tokens = { input: tokens.input + Math.max(0, (u.inputTokens ?? 0) - cache) + (u.cacheCreationTokens ?? 0), output: tokens.output + (u.outputTokens ?? 0) + (u.thoughtTokens ?? 0), cacheRead: tokens.cacheRead + (u.cachedReadTokens ?? 0) }
    // Grok cuenta el costo en diezmilmillonésimas de dólar.
    if (typeof u.costUsdTicks === 'number') costo += u.costUsdTicks / 10_000_000_000
  }

  /** Cierra un turno que el agente abrió solo. Lo que escribiste mientras va después, como en `mandar`. */
  function cerrarSolo(fin?: string) {
    clearTimeout(reloj)
    if (cerrarConError()) return
    const siguiente = pendiente.shift()
    if (siguiente && !detenido) return void mandar(siguiente.text, siguiente.images)
    const cortado = finCortado(fin, sabor.nombre)
    terminar(!detenido && !cortado && fin !== 'cancelled', detenido || fin === 'cancelled' ? 'lo detuviste' : cortado)
  }

  // Un turno que el agente abrió solo (una tarea de fondo que terminó y lo despertó) no tiene `session/prompt` que conteste.
  // Grok lo cierra con este aviso. Antigravity no avisa, y un aviso que cambie no debe dejar el hilo trabajando para
  // siempre: sin novedades ni herramientas abiertas durante `silencio`, se da por acabado. Si sigue, abre otro turno.
  function oirVendedor(method: string, p: any) {
    if (method === ROTA) {
      // Como en `escuchar`: lo que conteste tarde ese `session/prompt` ya no es de ningún turno. Sin turno, falla el siguiente.
      rota = String(p.error)
      if (!busy) return
      pidiendo = false
      turno++
      pendiente = []
      return terminar(false, rota, { caida: true, relevo: 'sigue' })
    }
    const u = p?.update
    if (method !== '_x.ai/session_notification' || u?.sessionUpdate !== 'turn_completed' || p.sessionId !== sesion) return
    if (!busy || pidiendo || !String(u.prompt_id ?? '').startsWith('task-completed-')) return
    contar(u.usage)
    cerrarSolo(u.stop_reason)
  }

  function vigilar() {
    clearTimeout(reloj)
    reloj = setTimeout(() => busy && !pidiendo && !abiertas.size && cerrarSolo(), sabor.silencio ?? 60_000)
    reloj.unref()
  }

  /** Se cerró el proceso (también el compartido, con todos sus hilos) o este hilo lo dejó (`close`). */
  function alCerrar(error?: Error) {
    const habia = busy
    if (busy) {
      busy = false
      emit({ t: 'turn_end', at: Date.now(), ok: false, error: detenido ? 'lo detuviste' : (error?.message ?? `Se cerró ${sabor.nombre}.`), caida: !detenido })
    }
    opts.onExit?.(cerrado || !error ? undefined : { error: error.message, turno: habia })
  }

  const ready = (async () => {
    const c = conectar(sabor, opts)
    con = c
    if (sabor.arranque && !c.lista) arrancando = c.desde
    c.cierres.add(alCerrar)
    const r = c.rpc
    const ini = await c.ini
    // Los MCP de Sloth, como los pide ACP 1: `env` es una lista.
    const mcpServers = Object.entries(mcpSloth(opts.lote, opts.hilo)).map(([name, s]) => ({ name, command: s.command, args: s.args ?? [], env: Object.entries(s.env ?? {}).map(([n, value]) => ({ name: n, value })) }))
    let abierta: { sessionId?: string; configOptions?: OpcionAcp[]; modes?: { currentModeId?: string; availableModes?: { id: string }[] }; models?: { availableModels?: { modelId: string; _meta?: any }[] } } | undefined
    const meta = sabor.metaSesion ? { _meta: sabor.metaSesion } : {}
    if (opts.resume) {
      const cap = ini?.agentCapabilities ?? {}
      const metodo = cap.sessionCapabilities?.resume ? 'session/resume' : cap.loadSession ? 'session/load' : ''
      if (metodo) {
        cargando = true
        c.sesiones.set(opts.resume, oir)
        abierta = await r.request(metodo, { sessionId: opts.resume, cwd: opts.cwd, mcpServers, ...meta }, 120_000).then(
          (x) => ({ ...x, sessionId: opts.resume }),
          () => void c.sesiones.delete(opts.resume!)
        )
        cargando = false
        if (abierta) gastado = undefined
      }
    }
    if (!abierta) {
      try {
        abierta = await r.request('session/new', { cwd: opts.cwd, mcpServers, ...meta }, 120_000)
      } catch (e: any) {
        throw new Error(e?.code === -32000 ? sabor.sinCuenta : e.message)
      }
    }
    sesion = abierta!.sessionId!
    // Si el hilo se cerró mientras se abría, su sesión no escucha nada.
    if (cerrado) return void c.sesiones.delete(sesion)
    c.sesiones.set(sesion, oir)
    opts.onProviderSession(sesion)
    let config = abierta!.configOptions ?? []
    if (config.length) sabor.alVerModelos?.(config)
    const elegir = async (categoria: string, valor: string | undefined) => {
      const o = config.find((x) => x.category === categoria || x.id === categoria)
      if (!o || !valor || o.currentValue === valor || !valoresDe(o).some((v) => v.value === valor)) return !!o
      const res = await r.request('session/set_config_option', { sessionId: sesion, configId: o.id, value: valor })
      config = res?.configOptions ?? config
      return true
    }
    const modos = abierta!.modes
    if (sabor.modo && !(await elegir('mode', sabor.modo).catch(() => false)) && modos?.currentModeId !== sabor.modo && modos?.availableModes?.some((m) => m.id === sabor.modo)) {
      // Gemini lo confirma con un mensaje suyo (`[MODE_UPDATE] yolo`), que abriría un turno.
      cargando = true
      await r.request('session/set_mode', { sessionId: sesion, modeId: sabor.modo }).catch(() => {})
      cargando = false
    }
    // Un modelo que esta sesión no ofrece (otra cuenta de Antigravity, uno que ya quitaron) no se deja pasar: contestaría
    // el de por defecto sin avisar, y la cuota se apuntaría al grupo equivocado (T3 Code).
    const opcionModelo = config.find((x) => x.category === 'model' || x.id === 'model')
    const ofrecidos = opcionModelo ? valoresDe(opcionModelo).map((v) => v.value) : abierta!.models?.availableModels?.map((m) => m.modelId)
    if (modelo && modelo !== 'default' && modelo !== 'auto' && ofrecidos?.length && !ofrecidos.includes(modelo)) {
      throw new Error(`${sabor.nombre} no ofrece el modelo «${modelo}» en esta sesión. Elige otro modelo abajo y vuelve a mandar tu mensaje.`)
    }
    let rechazo: unknown
    if (!(await elegir('model', modelo).catch((e) => ((rechazo = e), false))) && modelo) {
      // Sin lista no se sabe si lo ofrece: si no acepta `session/set_model`, sigue con el suyo. Si lo ofrece y lo rechaza, se dice.
      await r.request('session/set_model', { sessionId: sesion, modelId: modelo }).catch((e) => {
        const porque = rechazo ?? e
        if (ofrecidos?.includes(modelo)) throw new Error(`${sabor.nombre} no pudo cambiar al modelo «${modelo}» (${porque instanceof Error ? porque.message : porque}). Vuelve a mandar tu mensaje o elige otro modelo.`)
      })
    }
    if (opts.effort) await elegir('thought_level', opts.effort).catch(() => {})
    ventana = abierta!.models?.availableModels?.find((m) => m.modelId === modelo)?._meta?.totalContextTokens ?? ventana
  })()
  void ready.catch(() => {})

  function bloques(text: string, images: string[]) {
    const texto = conRutas(primero ? `<sloth>\n${instrucciones()}\n</sloth>\n\n${text}` : text, images)
    primero = false
    return [
      { type: 'text', text: texto },
      ...images.map((p) => {
        const datos = readFileSync(p)
        return { type: 'image', mimeType: tipoDeImagen(datos, p), data: datos.toString('base64') }
      })
    ]
  }

  /** Un mensaje: abre su turno y lo cierra con lo que diga el agente. Lo que llegue mientras, va después (`pendiente`). */
  async function mandar(text: string, images: string[]) {
    const desde = arrancando
    arrancando = 0
    if (desde) emit({ t: 'arranque', nombre: sabor.nombre, desde, dura: sabor.arranque!.dura() })
    try {
      await ready
    } catch (e) {
      busy = true
      return terminar(false, e instanceof Error ? e.message : String(e))
    }
    if (cerrado) return
    if (desde) {
      sabor.arranque!.medido(Date.now() - desde)
      emit({ t: 'arranque', nombre: sabor.nombre, desde, dura: 0, listo: true })
    }
    busy = true
    if (rota) return terminar(false, rota, { caida: true, relevo: 'sigue' })
    const mio = ++turno
    parte = 0
    pidiendo = true
    abiertas.clear()
    ultimo = ''
    marca = sabor.marcar?.(sesion)
    escuchar()
    try {
      const prompt = bloques(text, images)
      let res: any
      // omp acaba un turno con trabajo de fondo aún corriendo, y hasta que termina rechaza los mensajes («Agent is already
      // processing…»): se le vuelve a mandar cada segundo en vez de fallar el turno (T3 Code). Desde su 19.4.1 los encola.
      for (;;) {
        try {
          res = await con!.rpc.request('session/prompt', { sessionId: sesion, prompt }, 0)
          break
        } catch (e) {
          if (turno !== mio || detenido || cerrado || !(e instanceof Error) || !e.message.startsWith('Agent is already processing')) throw e
          await new Promise((ok) => setTimeout(ok, OCUPADO))
          if (turno !== mio || detenido || cerrado) throw e
        }
      }
      // Uno que se dio por detenido sin que el agente cortara (`interrupt`, `escuchar`): lo de ahora ya es de otro turno,
      // y su `pidiendo` es del `session/prompt` de ese turno. Apagarlo aquí dejaba a `vigilar` cerrar el turno nuevo a medias.
      if (turno !== mio) return
      pidiendo = false
      contar(res?._meta?.usage ?? res?.usage)
      // Antes que lo pendiente: mandárselo a una sesión que acaba de fallar es lo que la deja colgada.
      if (cerrarConError()) return
      const siguiente = pendiente.shift()
      if (siguiente && !detenido) return void (await mandar(siguiente.text, siguiente.images))
      // Los que se cortaron (se negó, se quedó sin tokens o sin pasos) no salen como completos.
      const fin = res?.stopReason
      const cortado = finCortado(fin, sabor.nombre)
      terminar(fin !== 'cancelled' && !cortado, fin === 'cancelled' ? 'lo detuviste' : cortado)
    } catch (e: any) {
      if (turno !== mio) return
      pidiendo = false
      pendiente = []
      const mensaje = e instanceof Error ? e.message : String(e)
      terminar(false, detenido ? 'lo detuviste' : (sabor.traducir?.(mensaje) ?? (e?.code === -32000 ? sabor.sinCuenta : mensaje)))
    }
  }

  return {
    send(text, skill?: SkillRef, images = []) {
      detenido = false
      let texto: string
      try {
        texto = conSkill(text, skill)
      } catch (e) {
        busy = true
        return terminar(false, e instanceof Error ? e.message : String(e))
      }
      void mandar(texto, images)
    },
    // ACP no mete mensajes en un turno en curso: va en cuanto acabe, dentro del mismo turno de Sloth.
    steer(text, images = []) {
      if (busy) pendiente.push({ text, images })
      else void mandar(text, images)
    },
    compact: sabor.sinCompactar ? undefined : () => {
      // Si la sesión dijo qué comandos tiene y `compact` no está, `/compact` le llegaría al modelo como un mensaje cualquiera.
      if (!sabor.contextoOpaco && comandos && !comandos.has('compact')) throw new Error(`${sabor.nombre} no sabe resumir esta sesión cuando se le pide.`)
      if (!sabor.contextoOpaco) return void mandar('/compact', [])
      busy = true
      terminar(true, undefined, { relevo: 'espera' })
    },
    async interrupt() {
      detenido = true
      pendiente = []
      await ready.catch(() => {})
      if (!con || !sesion) return
      con.rpc.notify('session/cancel', { sessionId: sesion, ...(sabor.cancelarMeta ? { _meta: sabor.cancelarMeta } : {}) })
      // Si en 15 segundos no corta, se cierra su proceso y el siguiente mensaje retoma la sesión. El compartido no, que
      // cortaría a los demás hilos: el turno se da por detenido y esa sesión, colgada, se deja.
      const c = con
      const mio = turno
      setTimeout(() => {
        if (!busy || turno !== mio || cerrado) return
        if (!sabor.compartido) return c.rpc.close()
        // Como en `escuchar`: lo que conteste tarde ese `session/prompt` ya no es de ningún turno.
        turno++
        pidiendo = false
        terminar(false, 'lo detuviste', { relevo: 'espera' })
      }, 15_000).unref()
    },
    close() {
      if (cerrado) return
      cerrado = true
      const c = con
      if (!c) return
      if (busy && sesion) c.rpc.notify('session/cancel', { sessionId: sesion, ...(sabor.cancelarMeta ? { _meta: sabor.cancelarMeta } : {}) })
      c.sesiones.delete(sesion)
      c.cierres.delete(alCerrar)
      alCerrar()
      soltar(sabor, c)
    }
  }
}
