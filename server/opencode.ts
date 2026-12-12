import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { OpenCode, type OpenCodeClient, type OpenCodeEvent } from '@opencode/client'
import type { Model, Tokens } from '../shared/types.ts'
import type { AgentOptions, AgentRun, SkillRef } from './agent.ts'
import { asegurarAgente, rutaAgente } from './agentes.ts'
import { instrucciones } from './instrucciones.ts'
import { matarArbol } from './rpc-lineas.ts'
import { aTiempo } from './silencio.ts'
import { navegadorAgente } from './navegador-agente.ts'
import { mcpVoz } from './voz/index.ts'
import { mcpFlow } from './flow/index.ts'
import { mcpMeta } from './meta/index.ts'
import { rutaSkill, SKILLS } from './skills.ts'

/**
 * OpenCode 2 (`opencode serve`), la versión gratis de Sloth: trabaja con la cuenta de OpenCode de cada quien, que se crea
 * gratis (`server/cuenta-opencode.ts`); sus modelos gratis no cobran nada y los de pago, del saldo de la cuenta. Como lo
 * hace T3 Code (`packages/provider-opencode/src/server/v2`): un solo servidor para todos los hilos, cada hilo una sesión
 * en su carpeta (`location`), y lo de cada hilo va en su sesión: las instrucciones de Sloth
 * (`session.instructions.entry.put`) y su navegador, un MCP con su nombre (`mcp.add`) que las reglas de la sesión dejan
 * usar solo a ese hilo. Un servidor por hilo chocaría en la base SQLite que comparten.
 *
 * Lo de OpenCode (sus sesiones, su caché) vive en `data/opencode`, no en el OpenCode que tenga instalado el usuario: así
 * no se toca su configuración ni su base, que OpenCode 2 convierte a su formato al abrirla.
 * `conexion` toma una reserva, que se devuelve con `soltarConexion`: un minuto sin reservas cierra el servidor.
 * Las sesiones y las autorizaciones pendientes conservan la suya hasta terminar o cancelarse.
 */

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DATOS = join(APP, 'data', 'opencode')
/**
 * Los modelos de Zen y, si la cuenta tiene Go, los de Go: los de otros proveedores salen si el entorno trae su llave (la
 * de Google, por ejemplo), y no se cobrarían en la cuenta de OpenCode.
 */
const ZEN = ['opencode', 'opencode-go']
/** La integración de la cuenta de OpenCode (su consola): la que se conecta en el navegador. */
export const CONSOLA = 'opencode'

/**
 * Sloth no pide permisos (como Claude con `bypassPermissions` y Codex con `approvalPolicy: never`). La pregunta interactiva
 * se niega: dejaría el turno esperando una respuesta que la interfaz no sabe dar. La última regla que coincide manda.
 */
const REGLAS = [
  { action: '*', resource: '*', effect: 'allow' as const },
  { action: 'question', resource: '*', effect: 'deny' as const }
]

/**
 * La configuración del servidor: sin formateadores ni LSP que toquen o bajen nada, y sin copias de la carpeta del video.
 * Sin búsqueda web: sin cuenta, OpenCode no tiene buscador («Web search provider is required»), y el modelo perdía turnos
 * en ella; lee la web con WebFetch y el navegador. Sin automatizaciones (OpenCode 2.4 las trae encendidas: tareas que
 * corren solas en un servidor que nadie mira) ni compactación de fondo (2.3.1: gasta uso aunque el hilo esté quieto).
 */
const CONFIG = {
  permissions: REGLAS, skills: [SKILLS], share: 'disabled', snapshots: false, lsp: false, formatter: false, websearch: false,
  automations: false, compaction: { background: false }
}

interface Servidor {
  client: OpenCodeClient
  proc: ChildProcess
  /** Lo que escucha cada sesión de Sloth, por su id. */
  oyentes: Map<string, (e: Evento) => void>
  /** La sesión de Sloth de cada subagente (sesión hija), hasta la del agente principal. */
  raiz: Map<string, string>
  usos: number
  reloj?: ReturnType<typeof setTimeout>
  cerrado: boolean
  fin: Promise<void>
}

let servidor: Promise<Servidor> | null = null
const SIN_HILOS = 60_000
/** OpenCode manda un latido cada 10 a 15 s por el flujo de eventos: tres vistazos seguidos sin nada es un flujo atascado. */
const VISTAZO = 15_000
const VISTAZOS = 3
/** Lo más que se espera a que OpenCode conteste a «Detener» o al cerrar un hilo (lo mismo que T3 Code). */
const TOPE_DETENER = 10_000
/** Lo más que se espera a que retire los MCP de un hilo que se cierra. */
const TOPE_RETIRO = 90_000

/** `pedir` con un tope: si OpenCode no contesta en `ms`, se corta la petición y falla. */
function conTope<T>(ms: number, pedir: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const corte = new AbortController()
  let reloj: ReturnType<typeof setTimeout> | undefined
  const tope = new Promise<never>((_, mal) => {
    reloj = setTimeout(() => {
      corte.abort()
      mal(new Error('OpenCode no contestó.'))
    }, ms)
  })
  return Promise.race([pedir(corte.signal), tope]).finally(() => clearTimeout(reloj))
}
/** Un hilo que se retoma espera a que su proceso anterior retire sus MCP, que llevan el mismo nombre. */
const cierres = new Map<string, Promise<void>>()

/** Toma el servidor compartido. Cada uso debe terminar en `soltarConexion`, también si falla. */
export async function conexion(): Promise<Servidor> {
  if (!servidor) {
    const abriendo = abrir()
    servidor = abriendo
    const olvidar = () => { if (servidor === abriendo) servidor = null }
    void abriendo.then((s) => s.cerrado ? olvidar() : s.proc.once('exit', olvidar), olvidar)
  }
  const actual = servidor
  const s = await actual
  if (s.cerrado) {
    await s.fin
    if (servidor === actual) servidor = null
    return conexion()
  }
  clearTimeout(s.reloj)
  s.usos++
  return s
}

/** Sin hilos ni consultas pendientes, termina el servidor y sus MCP al cabo de un minuto. */
export function soltarConexion(s: Servidor) {
  if (--s.usos || s.cerrado) return
  s.reloj = setTimeout(() => {
    s.cerrado = true
    // El árbol entero: en Windows, kill() dejaba vivos sus MCP y los comandos que lanzó.
    matarArbol(s.proc)
  }, SIN_HILOS)
  s.reloj.unref()
}

async function abrir(): Promise<Servidor> {
  const exe = await asegurarAgente('opencode')
  const password = randomBytes(24).toString('base64url')
  const xdg = Object.fromEntries(['DATA', 'CONFIG', 'CACHE', 'STATE'].map((k) => [`XDG_${k}_HOME`, join(DATOS, k.toLowerCase())]))
  for (const dir of Object.values(xdg)) mkdirSync(dir, { recursive: true })
  // OPENCODE_PASSWORD manda sobre la de 1.x, que no se hereda (T3 Code, `serverEnvironment`).
  const { OPENCODE_SERVER_PASSWORD: _, OPENCODE_CONFIG_CONTENT: __, ...env } = process.env
  const proc = spawn(exe, ['serve', '--hostname=127.0.0.1', '--port=0'], {
    env: { ...env, ...xdg, OPENCODE_PASSWORD: password, OPENCODE_CONFIG_CONTENT: JSON.stringify(CONFIG) },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  })
  // `exit` y no `close`: un MCP que sobrevive con su tubo abierto no debe dejar esperando a todos los hilos.
  const fin = new Promise<void>((ok) => {
    proc.once('exit', () => ok())
    proc.once('error', () => ok())
  })
  try {
    const url = await new Promise<string>((ok, mal) => {
      let salida: string | null = ''
      const reloj = setTimeout(() => mal(new Error('OpenCode tardó demasiado en arrancar.')), 60_000)
      const leer = (d: Buffer) => {
        // Solo hasta saber la dirección: luego se drena sin guardar, para que no se llenen los tubos.
        if (salida === null) return
        salida = (salida + d).slice(-64 * 1024)
        // Con su salto de línea: un trozo puede acabar a mitad del puerto (T3 Code, `parseServerUrlFromOutput`).
        const m = /listening on\s+(https?:\/\/\S+)\r?\n/i.exec(salida)
        if (m) {
          clearTimeout(reloj)
          salida = null
          ok(m[1])
        }
      }
      proc.stdout!.on('data', leer)
      proc.stderr!.on('data', leer)
      proc.once('error', (e) => (clearTimeout(reloj), mal(e)))
      proc.once('exit', (code) => (clearTimeout(reloj), mal(new Error(`OpenCode se cerró al arrancar (código ${code}): ${salida?.trim().slice(-600) ?? ''}`))))
    })
    const client = OpenCode.make({ baseUrl: url, headers: { authorization: `Basic ${Buffer.from(`opencode:${password}`, 'utf8').toString('base64')}` } })
    await client.server.info()
    const s: Servidor = { client, proc, oyentes: new Map(), raiz: new Map(), usos: 0, cerrado: false, fin }
    const corte = new AbortController()
    // Un flujo atascado dejaba los hilos «trabajando» para siempre: sin latido ni eventos, se cierra el servidor y
    // `exit` avisa a las sesiones, que lo retoman. Por vistazos y no por reloj: al abrir la laptop cuenta uno solo.
    let quietos = 0
    const vigia = setInterval(() => { if (++quietos >= VISTAZOS) matarArbol(proc) }, VISTAZO)
    vigia.unref()
    // Al salir Sloth se espera a `taskkill`: lanzado sin esperar no alcanza a terminar el árbol.
    const cerrar = () => matarArbol(proc, true)
    process.once('exit', cerrar)
    proc.once('exit', () => {
      s.cerrado = true
      clearTimeout(s.reloj)
      clearInterval(vigia)
      process.off('exit', cerrar)
      corte.abort()
      for (const oye of s.oyentes.values()) oye({ type: 'sloth.caida', data: {} } as never)
      s.oyentes.clear()
    })
    void (async () => {
      try {
        for await (const e of client.event.subscribe({ signal: corte.signal, onActivity: () => { quietos = 0 } })) {
          quietos = 0
          repartir(s, e)
        }
      } catch {
        // Se cerró el servidor o se cortó la conexión: `exit` avisa a las sesiones.
      }
      matarArbol(proc)
    })()
    return s
  } catch (error) {
    matarArbol(proc)
    await fin
    throw error
  }
}

/** Cada evento a su sesión de Sloth: el de un subagente, a la del agente que lo lanzó. */
function repartir(s: Servidor, e: OpenCodeEvent) {
  const d = (e as { data?: { sessionID?: string; parentID?: string; form?: { sessionID?: string } } }).data
  // El de un formulario va dentro de él.
  const id = d?.sessionID ?? d?.form?.sessionID
  if (!d || !id) return
  if (e.type === 'session.created' && d.parentID) {
    const raiz = s.oyentes.has(d.parentID) ? d.parentID : s.raiz.get(d.parentID)
    if (raiz) s.raiz.set(id, raiz)
  }
  const raiz = s.oyentes.has(id) ? id : s.raiz.get(id)
  if (raiz) s.oyentes.get(raiz)?.(e as Evento)
}

type Evento = OpenCodeEvent & { data: Record<string, any> }

/** `opencode:opencode/big-pickle` → el proveedor y el modelo de OpenCode. */
function modeloDe(model: string) {
  const [providerID, ...resto] = model.replace(/^opencode:/, '').split('/')
  return { providerID, id: resto.join('/') }
}

type ModeloRef = { providerID: string; id: string; variant?: string }
/** Una sesión creada sin esfuerzo dice que el suyo es `default` (T3 Code, `sameModel`). */
const mismoModelo = (a: ModeloRef, b: ModeloRef | undefined) =>
  a.providerID === b?.providerID && a.id === b?.id && (a.variant ?? 'default') === (b?.variant ?? 'default')

/** Los nombres de herramientas de OpenCode, como los de Claude que ya dibuja la interfaz, y sus entradas igual. */
function herramienta(nombre: string, input: Record<string, any>, mcp: string): { name: string; input: unknown } {
  const ruta = input.filePath ?? input.file_path ?? input.path
  switch (nombre) {
    case 'shell':
    case 'bash':
      return { name: 'Bash', input: { command: input.command, description: input.description } }
    case 'read':
      return { name: 'Read', input: { ...input, file_path: ruta } }
    case 'write':
      return { name: 'Write', input: { ...input, file_path: ruta } }
    case 'edit':
    case 'patch':
    case 'multiedit':
      return { name: 'Edit', input: { ...input, file_path: ruta } }
    case 'apply_patch':
      // La de los GPT: solo trae el texto del parche, con el archivo en su cabecera.
      return { name: 'Edit', input: { ...input, file_path: ruta ?? /^\*\*\* (?:Add|Update|Delete) File: (.+)$/m.exec(String(input.patchText ?? ''))?.[1]?.trim() } }
    case 'grep':
      return { name: 'Grep', input }
    case 'glob':
      return { name: 'Glob', input }
    case 'webfetch':
      return { name: 'WebFetch', input }
    case 'websearch':
      return { name: 'WebSearch', input }
    case 'todowrite':
      return { name: 'TodoWrite', input }
    case 'skill':
      return { name: 'Skill', input: { ...input, skill: input.name ?? input.id } }
    case 'subagent':
    case 'task':
      return { name: 'Agent', input: { ...input, description: input.description ?? input.title } }
  }
  // Las de un MCP del hilo: `<servidor>_<herramienta>`, como `mcp__<servidor>__<herramienta>` en Claude.
  const m = new RegExp(`^${mcp}-([^_]+)_(.+)$`).exec(nombre)
  return { name: m ? `mcp__${m[1]}__${m[2]}` : nombre, input }
}

/** El texto de lo que devolvió una herramienta. */
const textoDe = (content?: { type: string; text?: string }[]) => (content ?? []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n')

export function startOpenCode(opts: AgentOptions, conectar: () => Promise<Servidor> = conexion): AgentRun {
  let sesion = ''
  let busy = false
  let cerrado = false
  let serie = Promise.resolve()
  let servidorDe: Servidor | undefined
  let liberacion: Promise<void> | undefined
  /** Lo que gastó el turno, paso a paso, también lo de sus subagentes. */
  let tokens: Tokens = CERO
  let costo = 0
  let errorTurno: string | undefined
  let detenido = false
  /** Compactando a pedido (`compact`): el turno acaba con la compactación. */
  let compactando = false
  const { providerID, id: modelo } = modeloDe(opts.model)
  let ventana = 0
  /** Si el modelo cobra del saldo de la cuenta: su límite no es el del uso gratis. */
  let dePago = false
  // El nombre de los MCP del hilo: `sloth-<hilo>-<nombre>`. OpenCode esconde los nombres de más de 64 letras.
  const mcp = `sloth-${(opts.hilo ?? randomBytes(4).toString('hex')).replace(/[^a-zA-Z0-9-]/g, '-').slice(0, 24)}`
  // El navegador y la voz: las herramientas de Ideas corren dentro del servidor de Sloth (como con Codex, no llegan).
  const servidoresMcp = { ...navegadorAgente(opts.lote, opts.hilo), ...mcpVoz(), ...mcpFlow(), ...mcpMeta() }
  const reglas = [...REGLAS, { action: 'sloth-*', resource: '*', effect: 'deny' as const }, { action: `${mcp}-*`, resource: '*', effect: 'allow' as const }]
  const emit = opts.onEvent
  // Lo que va llegando a trozos, por id; las herramientas, con su nombre hasta que llega su entrada.
  const textos = new Map<string, string>()
  const nombres = new Map<string, string>()
  const herramientas = new Set<string>()
  /** Los subagentes que trabajan: la herramienta que lo lanzó (su fila), por su sesión, y su título. */
  const subagentes = new Map<string, { fila: string; titulo: string }>()
  /** Las filas de subagente que aún no tienen sesión, por la sesión que las lanzó. */
  const sinSesion = new Map<string, string[]>()
  /** Las filas que lanzan un subagente, mientras corren. */
  const filasAgente = new Set<string>()
  /** Los comandos que siguen de fondo, por su `shellID`, con lo que corren. */
  const comandos = new Map<string, string>()
  /** De cada herramienta que corre: su comando o su descripción y, la de shell, su `shellID`. */
  const titulos = new Map<string, string>()
  const shells = new Map<string, string>()
  /** Lo de fondo que paró «Detener». Su informe despierta a OpenCode (`despiertaParado`), y ese turno se corta sin enseñarlo (`callado`). */
  const parados = new Set<string>()
  let despiertaParado = false
  let callado = false

  const segundoPlano = () => emit({ t: 'background', tasks: [...[...subagentes.values()].map((s) => s.titulo), ...comandos.values()] })
  const terminar = (ok: boolean, error?: string, caida?: boolean) => {
    if (!busy) return
    busy = false
    emit({ t: 'turn_end', at: Date.now(), ok, error, caida, tokens, costUsd: costo })
    tokens = CERO
    costo = 0
  }

  /** Un subagente con su sesión: cuelga de la herramienta que lo lanzó. */
  function adjuntar(fila: string, hija: string, titulo?: string) {
    if (subagentes.has(hija)) return
    for (const filas of sinSesion.values()) if (filas.includes(fila)) filas.splice(filas.indexOf(fila), 1)
    servidorDe?.raiz.set(hija, sesion)
    subagentes.set(hija, { fila, titulo: titulo ?? titulos.get(fila) ?? 'Subagente de OpenCode' })
    emit({ t: 'subagent', id: fila, status: 'running', at: Date.now() })
    segundoPlano()
  }

  /**
   * Lo que se lanzó de fondo no termina con el `tool.success` de su herramienta, que llega al lanzarlo, sino con un
   * informe que OpenCode deja en el buzón de quien lo lanzó (un mensaje `synthetic`); con él, OpenCode abre solo un turno
   * para leerlo. Desde OpenCode 2.3 todos los subagentes van así. `propio`: el informe es para el agente principal.
   */
  function informe(item: { type?: string; payload?: { metadata?: Record<string, unknown> } } | undefined, propio: boolean) {
    if (item?.type !== 'synthetic') return
    const m = item.payload?.metadata ?? {}
    const id = m.source === 'subagent' ? m.childID : m.source === 'shell' ? m.shellID : undefined
    if (typeof id !== 'string') return
    const parado = parados.delete(id)
    if (propio && !busy) despiertaParado = parado
    const sub = subagentes.get(id)
    if (sub) {
      subagentes.delete(id)
      emit({ t: 'subagent', id: sub.fila, status: parado || m.state === 'cancelled' ? 'stopped' : m.state === 'error' ? 'failed' : 'completed', at: Date.now() })
    }
    if (comandos.delete(id) || sub) segundoPlano()
  }

  /** Para lo que sigue de fondo, uno por uno: lo que OpenCode no deja parar sigue en la lista. */
  async function pararFondo(c: OpenCodeClient, signal: AbortSignal) {
    const location = { directory: opts.cwd }
    await Promise.all([
      ...[...subagentes].map(async ([hija, sub]) => {
        await c.session.interrupt({ sessionID: hija }, { signal })
        parados.add(hija)
        if (subagentes.delete(hija)) emit({ t: 'subagent', id: sub.fila, status: 'stopped', at: Date.now() })
      }),
      ...[...comandos.keys()].map(async (id) => {
        await c.shell.remove({ id, location }, { signal })
        parados.add(id)
        comandos.delete(id)
      })
    ].map((p) => p.catch(() => {})))
    segundoPlano()
  }

  function oir(e: Evento) {
    const d = e.data
    if (e.type === ('sloth.caida' as string)) {
      const turno = busy
      terminar(false, 'Se cerró OpenCode.', true)
      opts.onExit?.(cerrado ? undefined : { error: 'Se cerró OpenCode.', turno })
      subagentes.clear()
      comandos.clear()
      parados.clear()
      despiertaParado = callado = false
      segundoPlano()
      return
    }
    const propio = d.sessionID === sesion || d.form?.sessionID === sesion
    const hijo = propio ? undefined : subagentes.get(d.sessionID ?? d.form?.sessionID)
    if (!propio && e.type === 'session.created' && d.parentID) {
      // Un subagente nuevo: cuelga de la herramienta que lo lanzó en su sesión madre.
      const fila = sinSesion.get(d.parentID)?.shift()
      if (fila) adjuntar(fila, d.sessionID, d.title)
      return
    }
    if (e.type === 'session.inbox.enqueued') return informe(d.item, propio)
    if (callado && propio) {
      // El turno que abrió el informe de algo que paraste: ya se le pidió que pare, y no se enseña.
      if (e.type.startsWith('session.execution.') && e.type !== 'session.execution.started') callado = false
      return
    }
    // Lo de una sesión que no es la del hilo ni la de un subagente suyo a la vista (uno que ya entregó, al que despierta el
    // informe de algo que él dejó de fondo) no se dibuja: salía mezclado con lo del agente principal. Su gasto sí cuenta.
    if (!propio && !hijo && /^session\.(text|reasoning|tool)\./.test(e.type)) return
    const suyo = hijo ? { parent: hijo.fila } : {}
    const clave = (x: string) => `${d.sessionID}:${x}`
    // El texto y el razonamiento de un mensaje se numeran aparte, los dos desde 0, y se cruzan (el razonamiento puede
    // acabar con el texto ya empezado): cada uno va con su id, como el `:pensamiento` de Codex.
    const delMensaje = () => clave(`${d.assistantMessageID}:${d.ordinal}${e.type.startsWith('session.reasoning.') ? ':pensamiento' : ''}`)
    switch (e.type) {
      case 'session.text.delta':
      case 'session.reasoning.delta': {
        const id = delMensaje()
        textos.set(id, (textos.get(id) ?? '') + d.delta)
        if (d.delta) emit({ t: e.type === 'session.text.delta' ? 'text' : 'thinking', id, delta: d.delta, ...suyo })
        return
      }
      case 'session.text.ended':
      case 'session.reasoning.ended': {
        // El texto entero: lo que no llegó a trozos (si llegó alguno) se completa.
        const id = delMensaje()
        const previo = textos.get(id) ?? ''
        const falta = typeof d.text === 'string' && d.text.startsWith(previo) ? d.text.slice(previo.length) : ''
        if (falta) emit({ t: e.type === 'session.text.ended' ? 'text' : 'thinking', id, delta: falta, ...suyo })
        textos.delete(id)
        return
      }
      case 'session.tool.input.started':
        nombres.set(clave(d.id), d.name)
        return
      case 'session.tool.called': {
        const id = clave(d.id)
        if (herramientas.has(id)) return
        herramientas.add(id)
        const nombre = nombres.get(id) ?? 'herramienta'
        const h = herramienta(nombre, d.input ?? {}, mcp)
        emit({ t: 'tool', id, name: h.name, input: h.input, ...suyo })
        if (h.name === 'Agent') {
          sinSesion.set(d.sessionID, [...(sinSesion.get(d.sessionID) ?? []), id])
          filasAgente.add(id)
        }
        const titulo = h.name === 'Agent' ? (d.input?.description ?? d.input?.title) : h.name === 'Bash' ? d.input?.command : undefined
        if (typeof titulo === 'string' && titulo) titulos.set(id, titulo)
        return
      }
      case 'session.tool.progress': {
        // Lo que la herramienta dice mientras corre: el `shellID` de su comando o la sesión de su subagente.
        const id = clave(d.id)
        if (typeof d.metadata?.shellID === 'string') shells.set(id, d.metadata.shellID)
        if (typeof d.metadata?.sessionID === 'string' && filasAgente.has(id)) adjuntar(id, d.metadata.sessionID)
        return
      }
      case 'session.tool.success':
      case 'session.tool.failed': {
        const id = clave(d.id)
        const meta: Record<string, unknown> = d.metadata ?? {}
        if (typeof meta.sessionID === 'string' && filasAgente.has(id)) adjuntar(id, meta.sessionID)
        // Un comando que sale con otro código que 0 llega como `success`: es un fallo, como con Claude.
        const error = e.type === 'session.tool.failed' || (typeof meta.exit === 'number' && meta.exit !== 0)
        // Lanzado de fondo: la herramienta vuelve enseguida y lo suyo sigue, hasta su informe (`informe`). Un comando de
        // fondo trae su `shellID` y ningún desenlace (T3 Code, `session.tool.success`).
        const sigue = e.type === 'session.tool.success' && (meta.status === 'running' || (typeof meta.shellID === 'string' && meta.exit === undefined && meta.signal === undefined && meta.timeout !== true))
        const shell = typeof meta.shellID === 'string' ? meta.shellID : shells.get(id)
        emit({ t: 'tool_update', id, done: true, output: textoDe(d.content) || (error ? d.error?.message : '') || '', error })
        herramientas.delete(id)
        nombres.delete(id)
        shells.delete(id)
        const agente = filasAgente.delete(id)
        const titulo = titulos.get(id)
        titulos.delete(id)
        if (sigue) {
          if (!agente && shell) {
            comandos.set(shell, titulo ?? 'Un comando de fondo')
            segundoPlano()
          }
          return
        }
        // Si era la de un subagente, ese subagente acabó.
        for (const [s, sub] of subagentes) {
          if (sub.fila !== id) continue
          subagentes.delete(s)
          emit({ t: 'subagent', id, status: error ? 'failed' : 'completed', at: Date.now() })
          segundoPlano()
        }
        return
      }
      case 'session.step.ended':
      case 'session.step.failed': {
        const t = d.tokens
        if (t) {
          tokens = suma(tokens, { input: t.input, output: t.output + t.reasoning, cacheRead: t.cache.read })
          if (propio && ventana) emit({ t: 'context', used: t.input + t.cache.read + t.cache.write + t.output, max: ventana })
        }
        costo += d.cost ?? 0
        if (e.type === 'session.step.failed' && propio) errorTurno = mensajeDe(d.error)
        return
      }
      case 'session.retry.scheduled':
        if (propio) emit({ t: 'info', text: `${sinUsoGratis(d.error) ? 'Se acabó tu uso gratis de OpenCode' : sinSaldo(d.error) ? 'Tu cuenta de OpenCode no tiene saldo para este modelo' : limite(d.error) ? (dePago ? 'El modelo llegó a su límite' : 'El modelo gratis está saturado') : 'OpenCode no pudo hablar con el modelo'}; vuelve a intentarlo ${new Date(d.at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}.` })
        return
      case 'session.compaction.ended':
      case 'session.compaction.failed':
        if (!propio) return
        if (compactando) {
          compactando = false
          terminar(e.type === 'session.compaction.ended', e.type === 'session.compaction.failed' ? 'OpenCode no pudo resumir el chat.' : undefined)
        } else if (e.type === 'session.compaction.ended') emit({ t: 'info', text: 'OpenCode resumió lo antiguo del chat para seguir.' })
        return
      case 'form.created':
        // Un formulario que pide elegir algo (un buscador, una respuesta): la interfaz no sabe contestarlo y el turno se
        // quedaría esperando. Se cancela y el agente sigue sin eso.
        void servidorDe?.client.session.form.cancel({ sessionID: d.form.sessionID, formID: d.form.id, message: 'Sloth no puede contestar formularios. Sigue sin esto, o pregúntaselo al usuario en un mensaje normal.' }).catch(() => {})
        return
      case 'permission.asked':
        // Con las reglas no debería pedir nada; si lo pide (una regla de OpenCode que va antes), se acepta como Codex.
        void servidorDe?.client.permission.reply({ sessionID: d.sessionID, requestID: d.id, decision: 'once' }).catch(() => {})
        return
      case 'session.execution.started':
        if (!propio || busy) return
        if (despiertaParado) {
          // OpenCode despierta para leer el informe de lo que paraste: «Detener» también vale para ese turno.
          despiertaParado = false
          callado = true
          void conTope(TOPE_DETENER, (signal) => servidorDe!.client.session.interrupt({ sessionID: sesion }, { signal })).catch(() => {})
          return
        }
        busy = true
        emit({ t: 'turn_start', at: Date.now() })
        return
      case 'session.execution.succeeded':
        if (propio) terminar(true)
        return
      case 'session.execution.failed':
        if (propio) terminar(false, errorDe(d.error, errorTurno, dePago))
        return
      case 'session.execution.interrupted':
        if (propio) terminar(false, detenido || d.reason === 'user' ? 'lo detuviste' : `OpenCode cortó el turno (${d.reason}).`)
        return
    }
  }

  const ready = (async () => {
    await cierres.get(mcp)
    const s = await conectar()
    servidorDe = s
    if (cerrado) return
    const c = s.client
    const location = { directory: opts.cwd }
    const lista = await c.model.list({ location }).catch(() => undefined)
    if (cerrado) return
    const catalogo = lista?.data.find((m) => m.providerID === providerID && m.id === modelo)
    ventana = catalogo?.limit.context ?? 0
    dePago = !!catalogo?.cost?.some((x) => x.input > 0 || x.output > 0)
    // Un esfuerzo que el modelo no lista hace que OpenCode rechace el turno (T3 Code, `modelRef`): va sin él.
    const variant = opts.effort && (!catalogo?.variants || catalogo.variants.some((v) => v.id === opts.effort)) ? opts.effort : undefined
    const pedido = { providerID, id: modelo, ...(variant ? { variant } : {}) }
    const guardada = opts.resume ? await c.session.get({ sessionID: opts.resume }).catch(() => undefined) : undefined
    let viva = guardada?.id ?? ''
    if (!viva) {
      // Con título: si no, OpenCode gasta una llamada al modelo en ponerle uno.
      const nueva = await c.session.create({ location, title: 'Sloth', model: pedido, permissions: reglas })
      viva = nueva.id
    } else if (!mismoModelo(pedido, guardada?.model)) {
      // Cambiaste de modelo o de esfuerzo en el hilo: la sesión guardada seguía con el de antes (`session.prompt` no lo lleva).
      await c.session.switchModel({ sessionID: viva, model: pedido }).catch((error) => {
        throw new Error(`OpenCode no pudo cambiar este hilo a ${modelo}: ${error instanceof Error ? error.message : String(error)}`)
      })
    }
    sesion = viva
    if (cerrado) return
    s.oyentes.set(sesion, oir)
    await c.session.instructions.entry.put({ sessionID: sesion, key: 'sloth', value: instrucciones() })
    // Si el navegador no arranca, el hilo sigue sin él.
    await Promise.all(
      Object.entries(servidoresMcp).map(([nombre, srv]) =>
        c.mcp
          .add({ server: `${mcp}-${nombre}`, location, config: { type: 'local', command: [srv.command, ...(srv.args ?? [])], ...(srv.env ? { environment: srv.env as Record<string, string> } : {}), codemode: false } })
          .catch(() => {})
      )
    )
    if (!cerrado) opts.onProviderSession(sesion)
  })()
  void ready.catch(async () => {
    await liberar()
    opts.onExit?.()
  })

  function liberar(): Promise<void> {
    if (liberacion) return liberacion
    const s = servidorDe
    if (!s) return Promise.resolve()
    liberacion = (async () => {
      s.oyentes.delete(sesion)
      for (const [hijo, raiz] of s.raiz) if (raiz === sesion) s.raiz.delete(hijo)
      try {
        // Con tope: un OpenCode que no contesta dejaba el hilo sin poder retomarse (`cierres`) y el servidor sin soltar.
        // Largo: retirar un MCP que no llegó a arrancar tarda lo que su arranque (37 s medidos con OpenCode 2.5.1), y si
        // se corta antes, el retiro tardío borraría los MCP del hilo ya retomado.
        await conTope(TOPE_RETIRO, (signal) => Promise.all(Object.keys(servidoresMcp).map((nombre) => s.client.mcp.remove({ server: `${mcp}-${nombre}`, location: { directory: opts.cwd } }, { signal }).catch(() => {})))).catch(() => {})
        if (busy && sesion) await conTope(TOPE_DETENER, (signal) => s.client.session.interrupt({ sessionID: sesion }, { signal })).catch(() => {})
      } finally {
        soltarConexion(s)
      }
    })()
    return liberacion
  }

  const enOrden = (fn: () => Promise<void>, cerrarTurno = true) => {
    serie = serie.then(fn).catch((error) => {
      const mensaje = error instanceof Error ? error.message : String(error)
      if (cerrarTurno || !busy) terminar(false, mensaje)
      else emit({ t: 'info', text: `OpenCode no pudo recibir el mensaje: ${mensaje}. El turno sigue trabajando; vuelve a intentarlo.` })
    })
  }

  /**
   * La skill va por su ruta, como con Codex, y además por su id si OpenCode la encontró en `SKILLS`: así no usa otra
   * copia con ese nombre.
   */
  async function mandar(text: string, images: string[], skill?: SkillRef, steer = false) {
    await ready
    if (cerrado) return
    const c = servidorDe!.client
    if (!steer && !(await conCuenta(c))) throw new Error(SIN_CUENTA)
    const path = skill && rutaSkill(skill)
    if (path && !existsSync(path)) throw new Error(`No se encontró la skill ${skill!.name}.`)
    const conocidas = skill ? await c.skill.list({ location: { directory: opts.cwd } }).then((l) => l.data.map((x) => x.id), () => [] as string[]) : []
    const texto = skill ? `Usa la skill ${skill.name} de Sloth, la de ${path} (no otra copia con ese nombre).\n\n${text}` : text
    if (!steer) busy = true
    await c.session.prompt({
      sessionID: sesion,
      text: texto,
      files: images.filter((p) => existsSync(p)).map((p) => ({ uri: pathToFileURL(p).href })),
      ...(skill && conocidas.includes(skill.name) ? { skills: [{ id: skill.name }] } : {}),
      delivery: steer ? 'steer' : 'queue'
    })
  }

  return {
    // El `turn_start` de lo que manda el usuario lo da sessions.ts; aquí, solo el de un turno que empieza OpenCode.
    send(text, skill, images = []) {
      busy = true
      detenido = false
      despiertaParado = callado = false
      errorTurno = undefined
      enOrden(() => mandar(text, images, skill))
    },
    steer(text, images = []) {
      enOrden(() => mandar(text, images, undefined, true), false)
    },
    compact() {
      if (busy || subagentes.size || comandos.size) throw new Error('Espera a que OpenCode termine antes de compactar.')
      busy = true
      compactando = true
      enOrden(async () => {
        await ready
        if (!cerrado) await servidorDe!.client.session.compact({ sessionID: sesion })
      })
    },
    // Como con Claude: con un turno en curso se corta el turno; con el hilo quieto solo queda lo de fondo, y se para eso.
    async interrupt() {
      detenido = true
      enOrden(async () => {
        await ready
        if (!sesion || cerrado) return
        const c = servidorDe!.client
        const deFondo = !busy && (subagentes.size > 0 || comandos.size > 0)
        try {
          await conTope<unknown>(TOPE_DETENER, (signal) => (deFondo ? pararFondo(c, signal) : c.session.interrupt({ sessionID: sesion }, { signal })))
        } catch {
          // OpenCode no contestó (o no pudo): el hilo no se queda «trabajando» ni los mensajes siguientes en cola.
          if (!busy) return
          emit({ t: 'info', text: 'OpenCode no contestó a «Detener»: Sloth da el turno por detenido.' })
          terminar(false, 'lo detuviste')
        }
      }, false)
      if ((await aTiempo(serie, TOPE_DETENER * 2)) || !busy) return
      emit({ t: 'info', text: 'OpenCode no contestó a «Detener»: Sloth da el turno por detenido.' })
      terminar(false, 'lo detuviste')
    },
    close() {
      if (cerrado) return
      cerrado = true
      const cierre = ready.then(liberar, liberar)
      cierres.set(mcp, cierre)
      const olvidar = () => { if (cierres.get(mcp) === cierre) cierres.delete(mcp) }
      void cierre.then(olvidar, olvidar)
    }
  }
}

/** El error de OpenCode: `type` dice qué pasó (`provider.rate-limit`, `provider.quota`…); los de antes solo traían el texto. */
type ErrorOpenCode = { status?: number; type?: string; message?: string }

/** Los `type` de un límite que se repone solo (T3 Code, `LIMIT_TYPES`). */
const LIMITES = new Set(['provider.rate-limit', 'provider.go-limit', 'provider.chatgpt-limit', 'provider.chatgpt-workspace-limit', 'provider.budget-limit', 'provider.model-budget-limit', 'provider.quota'])
/** Un 429: el modelo no da más por ahora. */
const limite = (error?: ErrorOpenCode) => LIMITES.has(error?.type ?? '') || error?.status === 429 || /rate.?limit|too many requests|quota/i.test(error?.message ?? '')

/** Un 402: la cuenta no tiene saldo para un modelo de pago. OpenCode lo llama `provider.quota` también, pero no se repone solo. */
const sinSaldo = (error?: ErrorOpenCode) => error?.status === 402
const SIN_SALDO = 'Tu cuenta de OpenCode no tiene saldo para este modelo. Ponle saldo en opencode.ai o elige un modelo gratis.'

/**
 * «Free usage limit reached»: no es un modelo saturado, se acabó el uso gratis de esta computadora en todos los modelos.
 * OpenCode no publica de cuánto es ni cuándo vuelve (suele ser en horas, a veces al día siguiente).
 */
const sinUsoGratis = (error?: ErrorOpenCode) => error?.type === 'provider.free-limit' || /free usage/i.test(error?.message ?? '')
const SIN_USO_GRATIS = 'Se acabó tu uso gratis de OpenCode por ahora (OpenCode no dice cuándo vuelve).'

/** Un proveedor que falla sin decir por qué manda `<none>` de mensaje. */
const mensajeDe = (error?: ErrorOpenCode) =>
  error && /^\s*<none>\s*$/i.test(error.message ?? '') ?`El proveedor del modelo falló${error.status ? ` (HTTP ${error.status})` : ' y no dijo por qué'}.` : error?.message

/** El error de un turno o de una respuesta suelta, en palabras de Sloth. `dePago`: el modelo cobra del saldo de la cuenta. */
const errorDe = (error: ErrorOpenCode | undefined, otro: string | undefined, dePago = false) =>
  sinUsoGratis(error)
    ? SIN_USO_GRATIS
    : sinSaldo(error)
      ? SIN_SALDO
      : limite(error)
        ? dePago
          ? 'El modelo llegó a su límite por ahora. Espera unos minutos o elige otro modelo.'
          : 'El modelo gratis llegó a su límite por ahora. Espera unos minutos o elige otro modelo gratis.'
        : (mensajeDe(error) ?? otro)

const CERO: Tokens = { input: 0, output: 0, cacheRead: 0 }
const suma = (a: Tokens, b: Tokens): Tokens => ({ input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead })

/**
 * Los modelos de OpenCode Zen, con sus esfuerzos (`variants`): primero los gratis y luego los de pago, con su precio. El
 * catálogo lo da OpenCode y cambia solo (los gratis lo son «por tiempo limitado»). Vacío si OpenCode no se ha bajado (el
 * catálogo no lo baja) o si no hay cuenta conectada. Si la consulta falla o no lista nada con la cuenta puesta (un
 * arranque en frío), valen los de la última vez (`ultimosModelos`): una lista vacía los quita del menú.
 */
let ultimosModelos: Model[] = []
/** El 503 de un OpenCode que aún activa sus plugins («Location plugins did not finish activating»). */
const activando = (error: Error & { _tag?: string; status?: number; cause?: unknown }) =>
  error._tag === 'ServiceUnavailableError' || error.status === 503 || (error.cause as { status?: number } | undefined)?.status === 503 || /did not finish activating|\b503\b/i.test(error.message)
/**
 * Recién abierto, OpenCode contesta 503 hasta que activa sus plugins (hasta un minuto, T3 Code `a877d40b74`): se espera
 * en vez de dar la lista por vacía.
 */
async function alActivar<T>(pedir: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await pedir()
    } catch (error) {
      if (i >= 20 || !(error instanceof Error) || !activando(error)) throw error
      await new Promise((ok) => setTimeout(ok, 3_000))
    }
  }
}

export async function opencodeModels(): Promise<Model[]> {
  if (!rutaAgente('opencode')) return []
  let s: Servidor | undefined
  try {
    s = await conexion()
    const { client } = s
    // Que no haya cuenta quita sus modelos; que OpenCode no conteste, no.
    const credenciales = await alActivar(() => client.credential.list())
    if (!credenciales.some((c) => c.integrationID === CONSOLA && c.active)) return (ultimosModelos = [])
    const lista = await alActivar(() => client.model.list({ location: { directory: APP } }))
    const usables = lista.data.filter((m) => ZEN.includes(m.providerID) && m.enabled && m.status !== 'deprecated' && m.capabilities.tools !== false)
    const gratis = (m: (typeof usables)[number]) => m.cost.every((c) => c.input === 0 && c.output === 0)
    const modelo = (m: (typeof usables)[number]): Model => ({
      id: `opencode:${m.providerID}/${m.id}`,
      label: `${m.providerID === ZEN[0] ? 'OpenCode' : 'OpenCode Go'} · ${m.name}`,
      efforts: m.variants.map((v) => v.id),
      ...(gratis(m) ? {} : { precio: `$${m.cost[0].input} / $${m.cost[0].output}` })
    })
    // Los gratis primero, en el orden del catálogo; los de pago, por nombre.
    const modelos = [...usables.filter(gratis).map(modelo), ...usables.filter((m) => !gratis(m)).map(modelo).sort((a, b) => a.label.localeCompare(b.label))]
    if (modelos.length) ultimosModelos = modelos
    return ultimosModelos
  } catch {
    return ultimosModelos
  } finally {
    if (s) soltarConexion(s)
  }
}

/** Si hay una cuenta de OpenCode activa: sin ella, Sloth no trabaja con OpenCode (`server/cuenta-opencode.ts`). */
export const conCuenta = (client: OpenCodeClient) =>
  client.credential.list().then((l) => l.some((c) => c.integrationID === CONSOLA && c.active), () => false)

export const SIN_CUENTA = 'Conecta tu cuenta de OpenCode en Opciones: es gratis.'

/**
 * Una respuesta de un solo turno, sin herramientas ni sesión que quede: lo que en Claude es un `query` con `tools: []`
 * («Pedir una mejora», el redactor de YouTube). Sin `model`, el primer modelo gratis del catálogo.
 */
export async function redactarOpenCode(model: string | undefined, cwd: string, prompt: string, imagenes: string[], instruccion: string): Promise<string> {
  const s = await conexion()
  try {
    const c = s.client
    if (!(await conCuenta(c))) throw new Error(SIN_CUENTA)
    const elegido = model ?? (await opencodeModels())[0]?.id
    if (!elegido) throw new Error('OpenCode no tiene modelos gratis ahora. Intenta más tarde.')
    const { providerID, id } = modeloDe(elegido)
    const textos = new Map<string, string>()
    // Los 3 minutos cubren todo, también crear la sesión y mandar el mensaje: una petición atascada dejaba «Pedir una
    // mejora» girando y el servidor sin soltar (T3 Code, `9facfc5923`).
    const corte = new AbortController()
    let vencido = false
    const reloj = setTimeout(() => {
      vencido = true
      corte.abort()
    }, 180_000)
    const tarde = new Promise<never>((_, mal) => corte.signal.addEventListener('abort', () => mal(new Error('OpenCode tardó demasiado en responder. Intenta otra vez.')), { once: true }))
    void tarde.catch(() => {})
    let sesion: string | undefined
    try {
      return await Promise.race([
        tarde,
        (async () => {
          const pedir = { signal: corte.signal }
          sesion = (await c.session.create({ location: { directory: cwd }, title: 'Sloth', model: { providerID, id }, permissions: [{ action: '*', resource: '*', effect: 'deny' }] }, pedir)).id
          const listo = new Promise<string>((ok, mal) => {
            s.oyentes.set(sesion!, (e) => {
              const d = e.data
              if (e.type === 'session.text.ended') textos.set(`${d.assistantMessageID}:${d.ordinal}`, d.text)
              if (e.type === 'session.execution.succeeded') ok([...textos.values()].join('\n').trim())
              if (e.type === 'session.execution.failed' || e.type === 'session.execution.interrupted' || e.type === ('sloth.caida' as string)) {
                mal(new Error(errorDe(d.error, 'OpenCode no pudo responder. Intenta otra vez.')))
              }
            })
          })
          void listo.catch(() => {})
          await c.session.instructions.entry.put({ sessionID: sesion, key: 'sloth', value: instruccion }, pedir)
          await c.session.prompt({ sessionID: sesion, text: prompt, files: imagenes.filter((p) => existsSync(p)).map((p) => ({ uri: pathToFileURL(p).href })) }, pedir)
          return await listo
        })()
      ])
    } finally {
      clearTimeout(reloj)
      if (sesion) {
        s.oyentes.delete(sesion)
        const id = sesion
        // Al vencer, el modelo puede seguir contestando: se le corta antes de borrar la sesión.
        if (vencido) await conTope(TOPE_DETENER, (signal) => c.session.interrupt({ sessionID: id }, { signal })).catch(() => {})
        await conTope(TOPE_DETENER, (signal) => c.session.remove({ sessionID: id }, { signal })).catch(() => {})
      }
    }
  } finally {
    soltarConexion(s)
  }
}
