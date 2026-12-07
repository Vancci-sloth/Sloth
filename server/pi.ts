import { entornoAgente, llavesPrestables, llavesPrestadas, prestarLlaves } from './acceso.ts'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AgentEvent, Model, Tokens } from '../shared/types.ts'
import { conRutas, IMAGE_TYPES, tipoImagen, type AgentOptions, type AgentRun, type SkillRef } from './agent.ts'
import { comandoAgente } from './agentes.ts'
import { cuentaConVentana } from './cuenta-ventana.ts'
import { guardar } from './disco.ts'
import { conSkill, instrucciones, mcpSloth } from './instrucciones.ts'
import { enGrupo, matarArbol } from './rpc-lineas.ts'

/**
 * Pi (`@earendil-works/pi-coding-agent`), en modo RPC (`pi --mode rpc`), como en T3 Code: un proceso por hilo que habla
 * JSON por líneas. Pi trabaja con el proveedor que cada quien conecte en él (`/login`: Claude, ChatGPT, Gemini, Copilot…,
 * o una llave de API como la de DeepSeek), y guarda las cuentas en `~/.pi/agent`, el mismo Pi de la terminal. Las llaves que
 * guardaste en Sloth las usa solo si se lo eliges en Opciones (`entornoAgente`).
 *
 * Los MCP de Sloth (el navegador y la voz) y sus instrucciones entran con una extensión que Sloth escribe en
 * `data/pi` (`pi.registerMcpServer`): Pi conecta solo sus MCP, como los de `mcp.json`.
 */

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const EXTENSION = join(APP, 'data', 'pi', 'sloth-extension.ts')
const LOGIN = join(APP, 'data', 'pi', 'sloth-login.ts')
/** Pi solo para iniciar sesión: sin sesión ni lo que carga para trabajar. */
const ARGS_LOGIN = ['--no-session', '--no-skills', '--no-context-files', '--no-prompt-templates', '--no-extensions', '--extension']

/** La extensión: registra los MCP del hilo, que le llegan en `SLOTH_MCP`, con sus herramientas a la vista del modelo. */
const FUENTE = `// La escribe Sloth (server/pi.ts) cada vez que abre Pi: no la edites.
export default function (pi: any) {
  const servidores = JSON.parse(process.env.SLOTH_MCP || '{}')
  for (const [nombre, s] of Object.entries(servidores)) pi.registerMcpServer(nombre, { ...(s as object), exposure: 'direct' })
}
`

/**
 * La de iniciar sesión: Pi no tiene un `pi login` y `/login` solo se atiende escrito en su editor, así que lo escribe y le
 * da Enter, y cierra la ventana en cuanto se guarda una cuenta. El Enter usa `focusedComponent`, que no es API pública:
 * si un Pi nuevo lo cambia, queda `/login` escrito y basta con pulsar Enter.
 */
const FUENTE_LOGIN = `// La escribe Sloth (server/pi.ts) cada vez que abre Pi para conectar una cuenta: no la edites.
import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const CUENTAS = join(process.env.PI_CODING_AGENT_DIR || join(homedir(), '.pi', 'agent'), 'auth.json')
const fecha = () => statSync(CUENTAS, { throwIfNoEntry: false })?.mtimeMs

export default function (pi: any) {
  pi.on('session_start', (_e: unknown, ctx: any) => {
    const antes = fecha()
    let tui: any
    ctx.ui.setWidget('sloth', (t: any) => ((tui = t), { render: () => [], invalidate() {} }))
    ctx.ui.setWidget('sloth', undefined)
    ctx.ui.setEditorText('/login')
    // Mientras Pi arranca, el Enter deja el texto donde está: se repite hasta que lo toma.
    const enter = setInterval(() => {
      if (ctx.ui.getEditorText() !== '/login') clearInterval(enter)
      else tui?.focusedComponent?.handleInput('\\r')
    }, 300)
    const guardada = setInterval(() => {
      if (fecha() === antes) return
      clearInterval(guardada)
      setTimeout(() => process.exit(0), 1500)
    }, 500)
  })
}
`

function extension(archivo = EXTENSION, fuente = FUENTE) {
  mkdirSync(dirname(archivo), { recursive: true })
  let actual = ''
  try {
    actual = readFileSync(archivo, 'utf8')
  } catch {}
  if (actual !== fuente) writeFileSync(archivo, fuente)
  return archivo
}

/**
 * `pi:deepseek/deepseek-flash` → el proveedor y el modelo de Pi. Los dos pueden llevar `/`: con más de una, dónde
 * acaba el proveedor solo lo dice el catálogo de Pi (`conocidos`, de `get_available_models`; T3 Code). Sin él, la primera.
 */
export function modeloDe(model: string, conocidos?: { provider: string; id: string }[]) {
  const slug = model.replace(/^pi:/, '')
  const c = Array.isArray(conocidos) ? conocidos.find((m) => `${m.provider}/${m.id}` === slug) : undefined
  if (c) return { provider: c.provider, modelId: c.id }
  const [provider, ...resto] = slug.split('/')
  return { provider, modelId: resto.join('/') }
}

/**
 * El fallo con que cerraría el turno, después de un evento de Pi. Un mensaje del modelo que acaba en error lo pone; lo
 * quitan el reintento que salió bien (`auto_retry_end`), el mensaje siguiente que acaba bien y la compactación que
 * reintenta sola (se llenó la ventana). Sin esto, un 503 del que Pi se recuperó dejaba el turno como fallido.
 */
export function falloTras(fallo: string | undefined, e: any): string | undefined {
  if (e.type === 'message_end' && e.message?.role === 'assistant') return e.message.stopReason === 'error' ? (e.message.errorMessage ?? 'Pi no pudo hablar con el modelo.') : undefined
  if (e.type === 'auto_retry_end') return e.success ? undefined : (e.finalError ?? fallo)
  if (e.type === 'compaction_end' && e.willRetry) return undefined
  return fallo
}

/**
 * Si Pi puede retomar ese archivo de sesión: existe y lo primero que trae es la cabecera de una sesión suya. Si falta o
 * está vacío, Pi abre en su lugar una sesión nueva sin decir nada; si trae otra cosa, se cierra antes de contestar.
 */
export function sesionSirve(archivo: string): boolean {
  let fd: number | undefined
  try {
    fd = openSync(archivo, 'r')
    const b = Buffer.alloc(1024 * 1024)
    const lineas = b.subarray(0, readSync(fd, b, 0, b.length, 0)).toString('utf8').split('\n')
    // Como Pi: salta las líneas que no son JSON, y la primera que lo es tiene que ser la cabecera.
    for (const linea of lineas) {
      let c: any
      try {
        c = JSON.parse(linea)
      } catch {
        continue
      }
      return c?.type === 'session' && typeof c.id === 'string'
    }
    return false
  } catch {
    return false
  } finally {
    if (fd !== undefined) closeSync(fd)
  }
}

/**
 * Lo nuevo de la salida de un comando que sigue corriendo. Pi repite en cada aviso el final entero de la salida
 * (`cola`) y dice cuánto lleva en total (`total`, en bytes): de ahí sale solo lo que no se había mandado (`antes`).
 */
export function salidaNueva(cola: string, total: number | undefined, antes: number): { texto: string; total: number } {
  const b = Buffer.from(cola, 'utf8')
  const ahora = total ?? b.length
  if (ahora <= antes) return { texto: '', total: antes }
  let i = Math.max(0, b.length - (ahora - antes))
  // No empezar a media letra.
  while (i < b.length && (b[i] & 0xc0) === 0x80) i++
  return { texto: b.subarray(i).toString('utf8'), total: ahora }
}

/** Los nombres de herramientas de Pi, como los de Claude que ya dibuja la interfaz. */
function herramienta(nombre: string, a: Record<string, any>): { name: string; input: unknown } {
  switch (nombre) {
    case 'bash':
    case 'powershell':
      return { name: 'Bash', input: { command: a.command, description: a.description } }
    case 'read':
      return { name: 'Read', input: { ...a, file_path: a.path } }
    case 'write':
      return { name: 'Write', input: { ...a, file_path: a.path, content: a.content } }
    case 'edit':
      return { name: 'Edit', input: { ...a, file_path: a.path } }
    case 'grep':
      return { name: 'Grep', input: a }
    case 'find':
    case 'ls':
      return { name: 'Glob', input: { pattern: a.pattern ?? a.path, path: a.path } }
  }
  return { name: nombre, input: a }
}

const textoDe = (r?: { content?: { type: string; text?: string }[] }) => (r?.content ?? []).map((c) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n')

const CERO: Tokens = { input: 0, output: 0, cacheRead: 0 }

/** Un Pi en modo RPC: manda órdenes y reparte sus eventos. Las respuestas llevan el id de la orden. */
class Rpc {
  readonly proc: ChildProcessWithoutNullStreams
  private n = 0
  private esperas = new Map<string, (r: { success: boolean; data?: any; error?: string }) => void>()
  private resto = ''
  /** Ya salió: nadie contesta. */
  terminado = false
  errores = ''

  constructor(args: string[], cwd: string, env: NodeJS.ProcessEnv, oir: (e: any) => void, alCerrar: (code: number | null) => void) {
    const c = comandoAgente('pi')
    if (!c) throw new Error('Pi aún no está descargado.')
    // En Mac y Linux va en su propio grupo: al cerrar se termina el grupo entero (`close`).
    this.proc = spawn(c.command, [...c.args, '--mode', 'rpc', ...args], { cwd, env, windowsHide: true, stdio: 'pipe', detached: process.platform !== 'win32' })
    enGrupo(this.proc)
    this.proc.stdout.setEncoding('utf8')
    // Solo en `\n`: readline también parte en U+2028 y U+2029, que llegan dentro del texto (T3 Code).
    this.proc.stdout.on('data', (d: string) => {
      this.resto += d
      let i
      while ((i = this.resto.indexOf('\n')) >= 0) {
        const linea = this.resto.slice(0, i).replace(/\r$/, '')
        this.resto = this.resto.slice(i + 1)
        let m: any
        try {
          m = JSON.parse(linea)
        } catch {
          continue
        }
        if (m.type === 'response' && m.id && this.esperas.has(m.id)) {
          this.esperas.get(m.id)!(m)
          this.esperas.delete(m.id)
        } else oir(m)
      }
    })
    this.proc.stderr.setEncoding('utf8')
    this.proc.stderr.on('data', (d: string) => (this.errores = (this.errores + d).slice(-2000)))
    this.proc.on('exit', (code) => {
      this.terminado = true
      for (const ok of this.esperas.values()) ok({ success: false, error: 'Se cerró Pi.' })
      this.esperas.clear()
      alCerrar(code)
    })
    this.proc.on('error', () => {})
    this.proc.stdin.on('error', () => {})
  }

  orden(type: string, datos: Record<string, unknown> = {}, espera = 60_000): Promise<any> {
    // Con Pi ya cerrado nadie contestaría, y una orden sin plazo (`prompt`) dejaba el hilo trabajando para siempre.
    if (this.terminado) return Promise.reject(new Error('Se cerró Pi.'))
    const id = `sloth-${++this.n}`
    return new Promise((ok, mal) => {
      const reloj = espera ? setTimeout(() => (this.esperas.delete(id), mal(new Error(`Pi no contestó a tiempo (${type}).`))), espera) : undefined
      this.esperas.set(id, (r) => {
        clearTimeout(reloj)
        if (r.success) ok(r.data)
        else mal(new Error(r.error ?? `Pi no pudo (${type}).`))
      })
      this.proc.stdin.write(JSON.stringify({ id, type, ...datos }) + '\n')
    })
  }

  responder(m: Record<string, unknown>) {
    this.proc.stdin.write(JSON.stringify(m) + '\n')
  }

  /** Cierra Pi y lo que lanzó (sus MCP, sus comandos). En Mac y Linux `kill()` solo alcanzaba a Pi: se termina su grupo. */
  close() {
    matarArbol(this.proc)
  }
}

export function startPi(opts: AgentOptions): AgentRun {
  const emit = (e: AgentEvent) => opts.onEvent(e)
  let rpc: Rpc | undefined
  let busy = false
  let cerrado = false
  let detenido = false
  let compactando = false
  /** Pi resume el chat (él solo o por «Compactar»): hasta `compaction_end` rechaza todo mensaje, que espera en `retenidos`. */
  let resumiendo = false
  let retenidos: { text: string; images: string[]; abre: boolean }[] = []
  let errorTurno: string | undefined
  let tokens = CERO
  let costo = 0
  let ventana = 0
  let turno = 0
  /** Delante de `turno` en los ids: cada proceso cuenta desde 0, y lo de un hilo retomado se pegaba a lo primero del hilo. */
  const vez = Date.now().toString(36)
  let mensaje = 0
  let usado = 0
  /** Los bloques de texto del mensaje que ya escribieron algo, con las veces que el modelo los empezó de nuevo. */
  const bloques = new Map<string, number>()
  /** Los bytes de salida ya mandados de cada comando que corre. */
  const salidas = new Map<string, number>()

  const terminar = (ok: boolean, error?: string, extra?: { caida: true; relevo: 'sigue' }) => {
    if (!busy) return
    busy = false
    emit({ t: 'turn_end', at: Date.now(), ok, error, tokens, ...(costo ? { costUsd: costo } : {}), ...extra })
    tokens = CERO
    costo = 0
    errorTurno = undefined
  }

  function oir(e: any) {
    switch (e.type) {
      case 'agent_start':
        // Uno que abre Pi solo (sigue tras compactar, o algo de fondo): es un turno suyo.
        if (!busy) {
          busy = true
          emit({ t: 'turn_start', at: Date.now() })
        }
        return
      case 'message_start':
        if (e.message?.role === 'assistant') {
          mensaje++
          bloques.clear()
        }
        return
      case 'message_update': {
        const a = e.assistantMessageEvent
        const bloque = `${a?.contentIndex ?? 0}${/^thinking/.test(a?.type ?? '') ? ':pensamiento' : ''}`
        // Un proveedor que reconecta a medio bloque lo empieza otra vez: lo nuevo va en su bloque, no pegado a lo que dejó (T3 Code).
        if ((a?.type === 'text_start' || a?.type === 'thinking_start') && bloques.has(bloque)) bloques.set(bloque, bloques.get(bloque)! + 1)
        if (a?.delta && (a.type === 'text_delta' || a.type === 'thinking_delta')) {
          if (!bloques.has(bloque)) bloques.set(bloque, 0)
          const otra = bloques.get(bloque)!
          emit({ t: a.type === 'text_delta' ? 'text' : 'thinking', id: `${vez}:${turno}:${mensaje}:${bloque}${otra ? `:${otra}` : ''}`, delta: a.delta })
        }
        const total = e.usage?.totalTokens
        // Solo cuando cambia: cada trozo de texto lo repite.
        if (typeof total === 'number' && ventana && total !== usado) emit({ t: 'context', used: (usado = total), max: ventana })
        return
      }
      case 'message_end': {
        const m = e.message
        if (m?.role !== 'assistant') return
        const u = m.usage
        if (u) {
          tokens = { input: tokens.input + (u.input ?? 0) + (u.cacheWrite ?? 0), output: tokens.output + (u.output ?? 0), cacheRead: tokens.cacheRead + (u.cacheRead ?? 0) }
          costo += u.cost?.total ?? 0
        }
        errorTurno = falloTras(errorTurno, e)
        return
      }
      case 'tool_execution_start': {
        const h = herramienta(e.toolName, e.args ?? {})
        emit({ t: 'tool', id: e.toolCallId, name: h.name, input: h.input })
        return
      }
      case 'tool_execution_update': {
        // La salida de un comando largo, mientras corre. De otras herramientas no: cada una avisa a su manera.
        if (e.toolName !== 'bash' && e.toolName !== 'powershell') return
        const s = salidaNueva(textoDe(e.partialResult), e.partialResult?.details?.truncation?.totalBytes, salidas.get(e.toolCallId) ?? 0)
        salidas.set(e.toolCallId, s.total)
        if (s.texto) emit({ t: 'tool_update', id: e.toolCallId, delta: s.texto })
        return
      }
      case 'tool_execution_end':
        salidas.delete(e.toolCallId)
        emit({ t: 'tool_update', id: e.toolCallId, done: true, error: !!e.isError, output: textoDe(e.result) })
        return
      case 'auto_retry_end':
        errorTurno = falloTras(errorTurno, e)
        return
      case 'compaction_start':
        resumiendo = true
        return
      case 'auto_retry_start':
        emit({ t: 'info', text: `${/\b503\b|high demand|overloaded/i.test(e.errorMessage ?? '') ? 'El modelo está saturado' : /\b429\b|rate.?limit|quota/i.test(e.errorMessage ?? '') ? 'El modelo llegó a su límite por ahora' : 'Pi no pudo hablar con el modelo'}; lo intenta otra vez (${e.attempt} de ${e.maxAttempts}).` })
        return
      case 'compaction_end': {
        resumiendo = false
        errorTurno = falloTras(errorTurno, e)
        if (compactando) {
          compactando = false
          terminar(!e.aborted && !e.errorMessage, e.errorMessage)
        } else if (!e.aborted && !e.errorMessage) emit({ t: 'info', text: 'Pi resumió lo antiguo del chat para seguir.' })
        // Lo que llegó mientras resumía, ya lo acepta. Si «Compactar» cerró el turno, abre el suyo.
        const espera = retenidos
        retenidos = []
        for (const r of detenido || cerrado ? [] : espera) {
          // El que abrió su turno al llegar lo sigue abriendo: si Pi no lo acepta, ese turno falla y no se queda trabajando.
          const nuevo = !busy
          if (nuevo) {
            busy = true
            emit({ t: 'turn_start', at: Date.now() })
          }
          void mandar(r.text, r.images, r.abre || nuevo)
        }
        return
      }
      case 'agent_settled':
        if (!compactando) terminar(!errorTurno && !e.aborted && !detenido, detenido || e.aborted ? 'lo detuviste' : errorTurno)
        return
      case 'extension_ui_request':
        // Las extensiones que piden confirmar algo: sí, como los permisos de los demás agentes. Lo que pide elegir o
        // escribir, no se sabe contestar: se cancela.
        if (e.method === 'notify') emit({ t: 'info', text: String(e.message ?? e.title ?? '') })
        else rpc!.responder({ type: 'extension_ui_response', id: e.id, ...(e.method === 'confirm' ? { confirmed: true } : { cancelled: true }) })
        return
    }
  }

  const env = { ...entornoAgente('pi'), SLOTH_MCP: JSON.stringify(mcpSloth(opts.lote, opts.hilo)) }
  /**
   * Pi retoma por un archivo. Si ya no sirve (`sesionSirve`), Pi no se abre: retomarlo daba una sesión vacía sin avisar o
   * el mismo fallo en cada mensaje (T3 Code). El hilo sigue en una sesión nueva con el resumen de lo hablado (`relevo`,
   * que atiende `relevar` en sessions.ts).
   */
  const perdida = !!opts.resume && !sesionSirve(opts.resume)
  const args = ['--extension', extension(), '--append-system-prompt', instrucciones(), ...(opts.resume ? ['--session', opts.resume] : [])]
  if (!perdida)
    rpc = new Rpc(args, opts.cwd, env, oir, (code) => {
      const habia = busy
      if (busy) {
        busy = false
        emit({ t: 'turn_end', at: Date.now(), ok: false, error: detenido ? 'lo detuviste' : `Pi se cerró (código ${code}).`, caida: !detenido })
      }
      opts.onExit?.(cerrado ? undefined : { error: `Pi se cerró (código ${code}).${rpc!.errores ? ` ${rpc!.errores.trim().split('\n').pop()}` : ''}`, turno: habia })
    })

  const ready = (async () => {
    if (!rpc) throw new Error('Pi ya no tiene la conversación anterior de este hilo.')
    let { provider, modelId } = modeloDe(opts.model)
    // Con otra `/` en el modelo, el proveedor podría ser más largo: lo dice el catálogo.
    if (modelId.includes('/')) ({ provider, modelId } = modeloDe(opts.model, (await rpc.orden('get_available_models', {}, 30_000).catch(() => null))?.models))
    if (provider && modelId) {
      const m = await rpc.orden('set_model', { provider, modelId })
      ventana = m?.contextWindow ?? 0
    }
    if (opts.effort) await rpc.orden('set_thinking_level', { level: opts.effort }).catch(() => {})
    const s = await rpc.orden('get_state')
    ventana ||= s?.model?.contextWindow ?? 0
    // Pi retoma por la ruta del archivo de la sesión, no por su id.
    if (s?.sessionFile) opts.onProviderSession(s.sessionFile)
  })()
  void ready.catch(() => {})

  /** `abre`: el mensaje abre su turno; si Pi no lo acepta, el turno falla. Uno que entra en un turno en curso, no. */
  async function mandar(text: string, images: string[], abre = !busy) {
    try {
      await ready
      if (cerrado) return
      busy = true
      // Mientras resume, Pi rechaza todo mensaje: espera a `compaction_end` (T3 Code).
      if (resumiendo) return void retenidos.push({ text, images, abre })
      turno++
      mensaje = 0
      // `steer`: si ya trabaja, lo mete antes de su siguiente llamada al modelo; si no, empieza.
      const r = await rpc!.orden(
        'prompt',
        {
          message: conRutas(text, images),
          images: images.map((p) => {
            const datos = readFileSync(p)
            return { type: 'image', mimeType: tipoImagen(datos) ?? IMAGE_TYPES[extname(p).toLowerCase()] ?? 'image/png', data: datos.toString('base64') }
          }),
          streamingBehavior: 'steer'
        },
        0
      )
      // Lo consumió un comando de Pi (`/algo`): no hay turno que esperar.
      if (r?.disposition === 'handled') terminar(true)
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e)
      busy = true
      if (perdida) return terminar(false, 'Pi no pudo abrir la conversación anterior de este hilo.', { caida: true, relevo: 'sigue' })
      // Empezó a resumir antes de que llegara el aviso: el mensaje espera igual.
      if (/compaction is in progress/i.test(error) && !rpc?.terminado) {
        resumiendo = true
        return void retenidos.push({ text, images, abre })
      }
      // Uno que no entró en un turno que sigue: Pi sigue trabajando, no se da por terminado.
      if (!abre && !rpc?.terminado) return emit({ t: 'info', text: `Pi no aceptó el mensaje: ${error}` })
      terminar(false, error)
    }
  }

  return {
    send(text, skill?: SkillRef, images = []) {
      detenido = false
      try {
        void mandar(conSkill(text, skill), images)
      } catch (e) {
        busy = true
        terminar(false, e instanceof Error ? e.message : String(e))
      }
    },
    steer(text, images = []) {
      void mandar(text, images)
    },
    compact() {
      busy = true
      compactando = true
      void ready
        .then(() => rpc!.orden('compact', {}, 0))
        .catch((e) => {
          compactando = false
          terminar(false, e instanceof Error ? e.message : String(e))
        })
    },
    async interrupt() {
      detenido = true
      // Un mensaje que esperaba a que Pi acabara de resumir y había abierto su turno: al quitarlo, ese turno acaba aquí.
      const abria = retenidos.some((r) => r.abre)
      retenidos = []
      const pi = rpc
      if (abria && !compactando) terminar(false, 'lo detuviste')
      if (!pi) return
      // Compactando, `abort` no lo corta: se cierra Pi, y el siguiente mensaje retoma la sesión (T3 Code).
      if (compactando) return pi.close()
      // `abort` deja lo encolado, y Pi lo empieza en cuanto corta: primero se vacía su cola (T3 Code). Un Pi viejo
      // no conoce la orden: se sigue igual.
      const cola = await pi.orden('clear_queue', {}, 2000).catch(() => null)
      const quitados = [...(cola?.steering ?? []), ...(cola?.followUp ?? [])].length
      if (quitados) emit({ t: 'info', text: quitados === 1 ? 'Al detener se quitó un mensaje que Pi aún no leía.' : `Al detener se quitaron ${quitados} mensajes que Pi aún no leía.` })
      await pi.orden('abort').catch(() => pi.close())
    },
    close() {
      cerrado = true
      rpc?.close()
    }
  }
}

/**
 * Un Pi de un momento, sin sesión ni extensiones, para preguntarle algo. `--offline`: al arrancar, Pi renueva las
 * sesiones caducadas de sus cuentas, y este se cierra en cuanto contesta; cortado a media renovación perdía la llave
 * nueva y la cuenta (Claude, ChatGPT) pedía `/login` otra vez (T3 Code).
 */
export const ARGS_CONSULTA = ['--no-session', '--no-extensions', '--offline']
async function consultar<T>(fn: (rpc: Rpc) => Promise<T>): Promise<T> {
  let rpc: Rpc | undefined
  try {
    rpc = new Rpc(ARGS_CONSULTA, APP, entornoAgente('pi'), () => {}, () => {})
    return await fn(rpc)
  } finally {
    rpc?.close()
  }
}

interface ModeloPi {
  id: string
  name?: string
  provider: string
  reasoning?: boolean
  thinkingLevelMap?: Record<string, string | null>
  cost?: { input?: number; output?: number }
}

/**
 * Lo que cuesta un modelo de Pi, en dólares por millón de tokens; sin nada, es gratis. Un 0 en su catálogo no basta: también
 * lo llevan los planes de pago (Qwen, Xiaomi), los enrutadores y lo que no tiene precio publicado (NVIDIA). Es gratis solo
 * si lo dice su nombre o si es de quien cobra por token (Google, OpenCode Zen).
 */
export function precioPi(m: ModeloPi) {
  const { input = 0, output = 0 } = m.cost ?? {}
  if (input || output) return `$${input} / $${output}`
  return /free/i.test(m.id) || m.provider === 'google' || m.provider === 'opencode' ? undefined : 'precio desconocido'
}

/** Los niveles de pensamiento de un modelo de Pi: los que su mapa no anula (`xhigh` y `max`, solo si los mapea). */
const NIVELES = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
const niveles = (m: ModeloPi) => (m.reasoning ? NIVELES.filter((n) => (n === 'xhigh' || n === 'max' ? !!m.thinkingLevelMap?.[n] : m.thinkingLevelMap?.[n] !== null)) : [])

/** Los modelos de los proveedores que conectaste en Pi. Vacío si Pi no se ha bajado o no tiene ninguno. */
export async function modelosPi(): Promise<Model[]> {
  return (await catalogo()).map((m) => ({ id: `pi:${m.provider}/${m.id}`, label: `Pi · ${m.name ?? m.id} (${m.provider})`, efforts: niveles(m), defaultEffort: niveles(m).includes('high') ? 'high' : undefined, precio: precioPi(m) }))
}

async function catalogo(): Promise<ModeloPi[]> {
  if (!comandoAgente('pi')) return []
  try {
    return ((await consultar((r) => r.orden('get_available_models', {}, 30_000))) as { models: ModeloPi[] }).models
  } catch {
    return []
  }
}

/**
 * La cuenta: Pi tiene una si tiene al menos un modelo que usar. Conectar abre Pi en su ventana, ya en su `/login`, donde se
 * elige el proveedor (`FUENTE_LOGIN`).
 */
export const cuentaPi = cuentaConVentana('pi', {
  comando: () => {
    const c = comandoAgente('pi')!
    return { command: [c.command, ...c.args, ...ARGS_LOGIN, extension(LOGIN, FUENTE_LOGIN)], env: llavesPrestadas('pi') }
  },
  async estado() {
    // Quién: los proveedores que tiene conectados («deepseek, anthropic»).
    const proveedores = [...new Set((await catalogo()).map((m) => m.provider))]
    return { conectada: proveedores.length > 0, quien: proveedores.join(', ') || undefined, llavesSloth: llavesPrestables('pi') }
  }
})

/** Darle a Pi las llaves de Sloth, o dejar de dárselas: cambia los modelos que tiene. Los hilos abiertos siguen como estaban. */
export function llavesPi(usar: boolean) {
  prestarLlaves('pi', usar)
  return cuentaPi.cuenta(true)
}

/**
 * Cierra todas las cuentas de Pi, como su `/logout` con cada proveedor: vacía `auth.json`, donde las guarda, y deja de
 * darle las llaves de Sloth. Las llaves de API de tus variables las sigue usando: con ellas, sigue conectado.
 */
export function salirPi() {
  const cuentas = join(process.env.PI_CODING_AGENT_DIR || join(homedir(), '.pi', 'agent'), 'auth.json')
  if (existsSync(cuentas)) guardar(cuentas, '{}\n')
  prestarLlaves('pi', false)
  return cuentaPi.cuenta(true)
}
