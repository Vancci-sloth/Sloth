import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statfsSync, statSync, writeSync } from 'node:fs'
import { cpus, freemem, totalmem } from 'node:os'
import { join } from 'node:path'
import { sinRetirados } from '../shared/retirados.ts'
import { historialLigero } from '../shared/historial.ts'
import { decodificarTitulo, tituloGenerado, tituloInicial } from './titulos.ts'
import { cadaLinea, leerHistorial, primerUsuario } from './historial.ts'
import type { AgentEvent, FileDraft, SessionMeta } from '../shared/types.ts'
import { NOMBRE_AGENTE, programaDe, proveedorDe } from '../shared/providers.ts'
import { llaveEnUso } from './acceso.ts'
import { ORIGINAL, perfilesAgente } from './perfiles-agentes.ts'
import { limitesClaude, perfilClaudeAutorizando } from './cuenta.ts'
import { limitesCodex, perfilCodexAutorizando } from './cuenta-codex.ts'
import { conRutas, conTrozosJuntos, sinArrancar, type AgentRun, type SkillRef } from './agent.ts'
import { conAgente } from './agentes.ts'
import { startClaude } from './claude.ts'
import { startCodex } from './codex.ts'
import { startOpenCode } from './opencode.ts'
import { OTROS } from './proveedores.ts'
import { guardar } from './disco.ts'
import { resumenDelHilo } from './relevo.ts'
import { VIDEOS_SIN_AVISO } from '../shared/limites.ts'

/**
 * Cuántos agentes trabajan a la vez mientras un lote espera: uno por cada 3 hilos de CPU (un render ya abre un Chrome por
 * cada 3) y por cada 4 GB de memoria. Y uno más no arranca con menos de 2 GB libres, que piden los renders; pero si no
 * trabaja ninguno, arranca igual: si no, un lote se quedaría esperando para siempre en una máquina con poca memoria.
 */
export const CABEN = Math.max(1, Math.min(Math.floor(cpus().length / 3), Math.floor(totalmem() / 4e9)))
const LIBRE = 2e9
/** Cuánto espera el hilo, con el segundo plano recién vacío, antes de decir que ya no queda nada (`avisarFondo`). */
const CALMA = 4000
/**
 * Cuántas veces seguidas, sin que escribas, Sloth le pide a un agente que siga: uno de Codex u OpenCode que acabó su turno
 * con algo en segundo plano (`avisarFondo`) o cualquiera que lo cerró con el video a medias (`sinAcabar`).
 */
const DESPERTARES = 3
/** Las herramientas con que el agente le pregunta algo al usuario: el turno que acaba con una espera su respuesta. */
const PREGUNTAS = /AskUserQuestion|request_user_input/i
/**
 * Un video del lote no arranca con menos de esto libre en el disco de su carpeta. Un render deja varios GB de temporales,
 * y con el disco lleno se cae todo: los renders, los agentes y este servidor, que ya no puede guardar los hilos.
 */
const DISCO = 15e9
/** Cuántas caídas seguidas se retoman solas. Más es que algo se rompe cada vez, y lo decide el usuario. */
const RETOMAS = 2
/**
 * Un error pasajero del proveedor: saturado, un 500, se tardó en contestar. Lo mismo que `errorLlano` (web/src/items.ts)
 * llama «no respondió». Un límite de uso no lo es: reintentarlo no sirve hasta que se renueve.
 */
const PASAJERO = /no recibió respuesta|overload|API Error:? 5\d\d|\b(500|502|503|504|529)\b|ETIMEDOUT|timed? ?out|service unavailable|internal server error|internal error|bad gateway/i
const LIMITE = /hit your .*limit|usage limit|rate.?limit|out of usage|spend limit|credit balance|quota|\b429\b|\b402\b/i
/** Lo que espera Sloth antes de cada reintento de un error pasajero: 30 s el primero, 60 s el segundo. */
const ESPERA_REINTENTO = 30_000
/** Lo que se le manda al agente al retomar, igual que «Reintentar» (`REINTENTAR` de web/src/items.ts). */
const SIGUE = 'Sigue donde te quedaste.'
/**
 * El límite del plan (la sesión de 5 horas de Claude, la de ChatGPT), que vuelve solo a su hora. No el saldo de una
 * llave, una cuota ni un 429: esos no dicen cuándo.
 */
const DEL_PLAN = /hit your .*limit|usage limit|out of usage/i
/** Hasta cuánto espera Sloth sola a que vuelva el límite: el de la semana se queda en manos del usuario. */
const ESPERA_LIMITE = 6 * 3_600_000
/** Lo que deja pasar tras la hora que da el proveedor, por si su reloj y el de esta máquina no coinciden. */
const MARGEN_LIMITE = 120_000
const avisoLimite = (a: number) => `Sloth sigue sola a las ${new Date(a).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}, cuando se reinicia el límite.`

/**
 * Cuándo vuelve el límite del plan con que trabaja el hilo, leído de su cuenta (lo de «Uso»): la hora en que se reinicia
 * la última de sus ventanas agotadas. Nada si va con llave, si no hay ninguna agotada o si el proveedor no lo dice.
 */
export async function vuelveLimite(meta: SessionMeta): Promise<number | undefined> {
  const p = proveedorDe(meta.model)
  if (p !== 'claude' && p !== 'codex') return
  // Los de ChatGPT se leen de la cuenta activa: un hilo de otra cuenta no se adivina.
  if (p === 'codex' && (meta.perfilCodex ?? ORIGINAL) !== perfilesAgente('codex').leer().activa) return
  const { ventanas } = p === 'claude' ? await limitesClaude(meta.perfilClaude ?? ORIGINAL) : await limitesCodex()
  const horas = ventanas.filter((v) => v.uso >= 99).map((v) => Date.parse(v.reinicia ?? ''))
  return horas.length && !horas.some(Number.isNaN) ? Math.max(...horas) : undefined
}
/**
 * Cuánto espera el proceso de un video del lote, tras un turno que acabó bien, antes de cerrarse (cada uno ocupa cientos
 * de MB). Con margen: al acabar el turno, Claude Code aún puede abrir otro él solo, por una tarea en segundo plano que
 * terminó mientras tanto. El siguiente mensaje lo retoma.
 */
const OCIOSO = 30_000
/** Un chat conserva el proceso para volver pronto; tras media hora quieto, el siguiente mensaje retoma la sesión. */
export const AGENTE_OCIOSO = 30 * 60_000
/**
 * Cuántos historiales de hilos quietos se quedan en memoria, los últimos que se leyeron. Los de los hilos que trabajan o
 * esperan se quedan siempre. Sin límite, mirar los videos de un estilo dejaba en memoria los de todos sus hilos.
 */
const EN_MEMORIA = 8
/** Cuánto se deja abierto el registro de un hilo sin eventos (`Sessions.anotar`). */
const QUIETO_REGISTRO = 60_000

/** Los bytes libres en el disco de `ruta`, o null si no se pueden saber. */
function libreEn(ruta: string): number | null {
  try {
    const s = statfsSync(ruta)
    return s.bavail * s.bsize
  } catch {
    return null
  }
}

/**
 * Un hilo de antes, sin lo que ya no se usa: el campo antiguo de proveedor, la cola de mensajes y el sufijo `[1m]`
 * del modelo (`claude-opus-5-5[1m]`), que pedía la ventana de un millón de tokens que el modelo ya trae sin él. La skill
 * de un video del lote que esperaba iba en `pendiente`. Se guarda así la próxima vez que cambie.
 */
function alDia(meta: SessionMeta & { provider?: string; queue?: unknown; pendiente?: { skill?: { name: string } } }): SessionMeta {
  const { provider: _, queue: __, ...resto } = meta
  if (resto.pendiente?.skill) {
    resto.skill ??= resto.pendiente.skill.name
    delete resto.pendiente.skill
  }
  return { ...resto, model: resto.model.replace('[1m]', '') }
}

type Mensaje = Extract<AgentEvent, { t: 'user' }>

/**
 * Si el mensaje acaba preguntándole algo al usuario: con «?» o con el bloque `<opciones>` de sus botones, que las
 * instrucciones de Sloth (`OPCIONES`, claude.ts) ponen al final de toda pregunta cerrada, en todos los agentes.
 */
function preguntaAlFinal(texto: string): boolean {
  return /<opciones>[\s\S]*<\/opciones>\s*$/.test(texto) || /\?[\s*_`)"»]*$/.test(texto)
}
/** El último mensaje del agente en estos eventos (no el de un subagente), entero. */
export function ultimoTexto(todos: AgentEvent[]): string {
  const events = sinRetirados(todos)
  const ultimo = events.findLast((e) => e.t === 'text' && !e.parent)
  if (ultimo?.t !== 'text') return ''
  return events.map((e) => (e.t === 'text' && e.id === ultimo.id ? e.delta : '')).join('')
}

/** Los mensajes del final del hilo que el agente no llegó a leer: después de ellos no hay nada suyo. */
function sinLeer(events: AgentEvent[]): Mensaje[] {
  const mensajes: Mensaje[] = []
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]
    if (e.t === 'user') mensajes.unshift(e)
    else if (e.t === 'text' || e.t === 'thinking' || e.t === 'tool' || e.t === 'tool_update') break
  }
  return mensajes
}

/**
 * Las sesiones viven en `data/sessions`: `<id>.json` con lo que es y `<id>.jsonl` con lo que pasó, un evento por
 * línea. Lo que está en disco es la verdad; el agente vivo se vuelve a abrir (retomando) cuando hace falta.
 */
export class Sessions {
  private metas = new Map<string, SessionMeta>()
  private events = new Map<string, AgentEvent[]>()
  private runs = new Map<string, AgentRun>()
  private compactarPendiente = new Set<string>()
  private compactando = new Set<string>()
  /** Si el hilo hace un video: lo decide su card, que este módulo no conoce. */
  esVideo: (meta: SessionMeta) => boolean = () => false
  /** Lo que su card no le ofrece al agente (`Card.sinHerramientas`). */
  sinHerramientas: (meta: SessionMeta) => string[] | undefined = () => undefined
  /** Si el hilo lee algo ajeno y su agente solo puede leer (`AgentOptions.soloLeer`). */
  soloLeer: (meta: SessionMeta) => boolean = () => false
  /** Cuándo vuelve el límite del plan del hilo (`vuelveLimite`, que abre al agente para leerlo). Sin él, nada sigue solo. */
  vuelveLimite: (meta: SessionMeta) => Promise<number | undefined> = async () => undefined

  mediosDelHilo: (id: string) => string = () => ''

  constructor(
    private dir: string,
    private push: (sessionId: string, from: number, events: AgentEvent[]) => void,
    private pushMeta: (meta: SessionMeta) => void,
    private pushRemoved: (id: string) => void,
    private pushDraft: (sessionId: string, draft: FileDraft) => void,
    private crearAgente: (opts: Parameters<typeof startCodex>[0]) => AgentRun = (opts) => {
      const p = proveedorDe(opts.model)
      const start = OTROS[p]?.start ?? (p === 'codex' ? startCodex : p === 'opencode' ? startOpenCode : startClaude)
      // Solo Claude Code trabaja sin poder escribir ni ejecutar: a otro agente no se le da a leer algo ajeno.
      if (opts.soloLeer && start !== startClaude) return sinArrancar(opts, 'Esto solo lo lee Claude: aquí es el único que trabaja sin poder escribir ni ejecutar nada. Elige un modelo de Claude.')
      return conAgente(p, opts, (o) => start(start === startClaude ? o : conTrozosJuntos(o)))
    },
    /** Lo que le falta al video del hilo, leído de su carpeta (`queFalta`, etapas.ts); nada si no es de un estilo. */
    private faltaDe: (meta: SessionMeta) => string[] = () => []
  ) {
    mkdirSync(dir, { recursive: true })
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
      let meta: SessionMeta
      try {
        meta = alDia(JSON.parse(readFileSync(join(dir, file), 'utf8')))
      } catch (error) {
        // Un hilo que no se puede leer no impide abrir los demás. Su archivo se queda donde está, para recuperarlo.
        console.error(`No se pudo leer el hilo ${file}, y se salta: ${error instanceof Error ? error.message : error}`)
        continue
      }
      this.metas.set(meta.id, meta)
      try {
        this.abrir(meta)
      } catch (error) {
        // Tampoco su historial: si no se deja leer, el hilo sale en la lista y los demás abren.
        console.error(`No se pudo abrir el historial del hilo ${meta.id}: ${error instanceof Error ? error.message : error}`)
      }
    }
    // Lo que esperaba a que volviera su límite sigue esperando. Si la hora pasó con Sloth cerrada, ya no sigue solo.
    for (const meta of this.metas.values()) {
      if (meta.sigueA && meta.sigueA.a > Date.now() && !meta.pendiente) this.armarLimite(meta)
      else this.soltarLimite(meta)
    }
    // La memoria se libera sin que nada lo avise: cada tanto se mira si ya cabe el siguiente video.
    setTimeout(() => this.repartir())
    setInterval(() => (this.repartir(), this.cerrarRegistros()), 20_000).unref()
  }

  /** Lo que un hilo hace al abrir Sloth: lo de antes se pone al día, y lo que el cierre cortó se cierra y se retoma. */
  private abrir(meta: SessionMeta) {
    // Los hilos de antes se llamaban como la ruta de su primer adjunto: se les pone su primer mensaje, limpio.
    if (/^["']?[A-Za-z]:[\\/]/.test(meta.title)) {
      const primero = this.load(meta.id).find((e) => e.t === 'user')
      if (primero?.t === 'user' && meta.title === primero.text.split('\n')[0].slice(0, 80)) {
        meta.title = tituloInicial(primero.text, meta.title)
        this.save(meta)
      }
    }
    const cortado = meta.running
    // Los hilos de antes de guardar cómo acabó su último turno lo leen una vez de su historial.
    if (!cortado && meta.acaboBien === undefined) {
      const cierre = this.load(meta.id).findLast((e) => e.t === 'turn_end')
      if (cierre?.t === 'turn_end') (meta.acaboBien = cierre.ok), this.save(meta)
    }
    const tareas = meta.background ?? []
    const mensajes = cortado ? sinLeer(this.load(meta.id)) : []
    // Un turno que seguía abierto cuando el servidor se cayó ya no va a terminar: se cierra a la vista.
    if (cortado) this.emit(meta.id, { t: 'turn_end', at: Date.now(), ok: false, error: 'el servidor se cerró a mitad del turno.', caida: true })
    // Lo que corría en segundo plano murió con el servidor.
    if (tareas.length) this.emit(meta.id, { t: 'background', tasks: [] })
    // El chat de una imagen del estudio no tiene agente que retomar: lo escribe el estudio (`hilo-imagen.ts`).
    if (!meta.imagenEstudio) this.retomar(meta, mensajes, cortado, tareas)
  }

  list(): SessionMeta[] {
    return [...this.metas.values()].sort((a, b) => b.updatedAt - a.updatedAt)
  }

  get(id: string): { meta: SessionMeta; events: AgentEvent[] } | null {
    const meta = this.metas.get(id)
    return meta ? { meta, events: this.load(id) } : null
  }

  /** Lectura para la pantalla: el disco se lee sin bloquear otros hilos y las salidas repetidas no viajan. */
  async historial(id: string): Promise<{ meta: SessionMeta; events: AgentEvent[] } | null> {
    const meta = this.metas.get(id)
    if (!meta) return null
    let events = this.events.get(id)
    if (!events) {
      const file = join(this.dir, `${id}.jsonl`)
      const leidos = await leerHistorial(file, join(this.dir, 'vistas', `${id}.json`))
      // Si empezó a trabajar durante la lectura, el registro vivo ya incluye los nuevos eventos.
      events = this.events.get(id) ?? leidos
      if (!this.metas.has(id)) return null
      this.events.set(id, events)
      this.soltar(id)
    }
    return { meta, events: historialLigero(events) }
  }

  /** Lo que es un hilo, sin leer su historial. */
  meta(id: string): SessionMeta | undefined {
    return this.metas.get(id)
  }

  /** Su primer mensaje, sin cargar el historial si no estaba ya: Ideas y Mejoras unen los hilos por él. */
  primerUsuario(id: string): Extract<AgentEvent, { t: 'user' }> | undefined {
    if (!this.metas.has(id)) return undefined
    const vivos = this.events.get(id)
    if (vivos) return vivos.find((e): e is Extract<AgentEvent, { t: 'user' }> => e.t === 'user')
    return primerUsuario(join(this.dir, `${id}.jsonl`))
  }

  /**
   * Panel de etapas: la carpeta del hilo, que el usuario cambia por otra (`server/etapas.ts`). Con `nueva`, la creó Sloth
   * para este hilo y queda en `carpetasGeneradas`: al eliminar el hilo con sus archivos, son las que se borran.
   */
  setCarpeta(id: string, carpeta: string, nueva = false) {
    const meta = this.metas.get(id)
    if (!meta) return
    const carpetaAnterior = meta.carpeta
    meta.carpeta = carpeta
    if (nueva) {
      // Un hilo de antes no las anotaba: la suya era la de la línea `Carpeta:` de su primer mensaje.
      if (!meta.carpetasGeneradas) {
        const original = this.primerUsuario(id)?.text.match(/(?:^|\n)Carpeta: ([\p{L}\p{N}_-]+)\s*$/u)?.[1]
        meta.carpetasGeneradas = original && original === carpetaAnterior ? [original] : []
      }
      meta.carpetasGeneradas.push(carpeta)
    }
    this.save(meta)
  }

  /** Si hay un agente trabajando, en su turno o en segundo plano. Reiniciar el servidor lo cortaría. */
  anyRunning(): boolean {
    return [...this.metas.values()].some((m) => m.running || m.background?.length)
  }

  /**
   * Un hilo que llega de otra computadora (`server/respaldo.ts`), con su historial: entra quieto, sin agente ni sesión
   * que retomar. `false` si aquí ya hay uno con ese id, que no se toca.
   */
  traer(meta: SessionMeta, registro: string): boolean {
    if (this.metas.has(meta.id)) return false
    guardar(join(this.dir, `${meta.id}.jsonl`), registro)
    this.metas.set(meta.id, meta)
    this.save(meta)
    return true
  }

  /** Con `carpeta`, el hilo nace sabiendo dónde trabaja: la de su video, nuevo o que ya existe. */
  /** Con `generarTitulo`, su agente le pone un título corto en su primer turno (`server/titulos.ts`). */
  create(input: { cardId: string; title: string; model: string; effort?: string; cwd: string; carpeta?: string; carpetasGeneradas?: string[]; generarTitulo?: boolean; imagenEstudio?: string; modelo3d?: SessionMeta['modelo3d'] }): SessionMeta {
    const now = Date.now()
    const { generarTitulo, ...campos } = input
    const meta: SessionMeta = { id: now.toString(36) + Math.random().toString(36).slice(2, 6), ...campos, ...(generarTitulo ? { tituloPendiente: input.title } : {}), createdAt: now, updatedAt: now, running: false }
    this.metas.set(meta.id, meta)
    this.events.set(meta.id, [])
    this.save(meta)
    return meta
  }

  /** Un chat de «Modelos 3D» pasa a editar otro modelo (una variante del que hizo): su editor es el de ese. */
  editarModelo3D(id: string, modelo: string) {
    const meta = this.metas.get(id)
    if (!meta?.modelo3d) throw new Error('No existe el chat del modelo 3D.')
    meta.modelo3d.editando = modelo
    delete meta.archived
    this.save(meta)
  }

  /** Lo que pasó en el chat de una imagen del estudio (`hilo-imagen.ts`), sin mandarle nada a un agente. */
  registrarImagen(id: string, ...events: AgentEvent[]) {
    if (!this.metas.get(id)?.imagenEstudio) return
    for (const event of events) this.emit(id, event)
  }

  /** `visible`: lo que se ve del mensaje en el chat, si no es todo lo que va al agente (el pedido de un modelo 3D). */
  send(id: string, text: string, skill?: SkillRef, images: string[] = [], visible = text): void {
    if (text.trim() === '/compact' && !images.length) return this.compactar(id)
    if (this.compactando.has(id)) throw new Error('Espera a que termine la compactación.')
    const meta = this.metas.get(id)
    if (!meta) throw new Error('No existe esa sesión')
    if (meta.imagenEstudio) throw new Error('Este chat es de una imagen: pide el cambio desde su editor, en Imágenes.')
    // Escribirle a un video que esperaba lo arranca ya, y lo que escribiste le llega en ese primer turno.
    if (meta.pendiente) {
      this.empezar(meta)
      return this.steer(id, text, images)
    }
    this.emit(id, { t: 'user', text: visible, at: Date.now(), ...(images.length ? { images } : {}) })
    this.turno(meta, text, skill, images)
  }

  /** Cuántos videos tienen un agente trabajando, en su turno o en segundo plano. */
  videosTrabajando(): number {
    return [...this.metas.values()].filter((m) => (m.running || m.background?.length) && this.esVideo(m)).length
  }

  /** Si mandarle algo a este hilo pone a trabajar un video más: el que ya trabaja no suma, ni lo que no es video. */
  sumaVideo(meta: SessionMeta): boolean {
    return !meta.running && !meta.background?.length && this.esVideo(meta)
  }

  /**
   * Abre un turno. La skill del primer mensaje se recuerda en el hilo: mientras el agente no haya respondido no hay sesión
   * que retomar, y lo que se le vuelva a mandar (tras una caída, o un video del lote que empieza) la tiene que pedir.
   */
  private turno(meta: SessionMeta, text: string, skill?: SkillRef, images: string[] = []) {
    if (skill) meta.skill = skill.name
    const pide = skill ?? (!meta.providerSessionId && meta.skill ? { name: meta.skill } : undefined)
    // Antigravity ejecuta los `/comandos` que encuentre citados en el historial: se le pasan sin que lo parezcan.
    const traspaso = { ...(meta.vieneDe ? { de: NOMBRE_AGENTE[meta.vieneDe], historial: join(this.dir, `${meta.id}.jsonl`) } : {}), citar: proveedorDe(meta.model) === 'antigravity' }
    const antes = meta.resumir ? `${resumenDelHilo(this.load(meta.id), meta.carpeta ?? meta.lote?.carpeta, traspaso)}${this.mediosDelHilo(meta.id)}\n\n` : ''
    if (antes) this.conResumen.add(meta.id)
    this.emit(meta.id, { t: 'turn_start', at: Date.now() })
    // Mientras el hilo tenga su nombre de partida, su agente le pone uno corto como parte del mismo trabajo.
    const titulo = meta.tituloPendiente === meta.title
      ? `\n\nPara Sloth: como parte de este mismo trabajo, al principio, escribe en ${JSON.stringify(this.archivoTitulo(meta))} un título de 2 a 7 palabras en español para esta conversación (solo el título, 80 letras como mucho). Que diga qué se hace y para qué, sin rutas, nombres de archivos ni la voz elegida. Luego sigue con lo que se te pide.`
      : ''
    this.runFor(meta).send(antes + conRutas(text, images) + titulo, pide, images)
  }

  /**
   * Un lote: un hilo por video, todos esperando, con su primer mensaje ya a la vista. `repartir` los arranca en orden
   * mientras quepan en la máquina.
   */
  crearLote(input: { cardId: string; model: string; effort?: string; cwd: string }, videos: { title: string; text: string; carpeta: string }[], skill?: SkillRef, images: string[] = []): SessionMeta[] {
    const lote = Date.now().toString(36)
    const metas = videos.map((v, i) => {
      const meta = this.create({ ...input, title: v.title, carpetasGeneradas: [v.carpeta] })
      meta.lote = { id: lote, n: i + 1, de: videos.length, carpeta: v.carpeta }
      if (skill) meta.skill = skill.name
      meta.pendiente = { text: v.text, ...(images.length ? { images } : {}) }
      this.emit(meta.id, { t: 'user', text: v.text, at: Date.now(), ...(images.length ? { images } : {}) })
      return meta
    })
    this.repartir()
    return metas
  }

  /**
   * Un video suelto a la cola, en vez de arrancarlo con otros dos trabajando (el aviso de `AvisoVideos.tsx`): su primer
   * mensaje ya a la vista, y `repartir` lo arranca cuando trabajen menos de `VIDEOS_SIN_AVISO`.
   */
  encolar(id: string, text: string, skill?: SkillRef, images: string[] = []) {
    const meta = this.metas.get(id)
    if (!meta) return
    if (skill) meta.skill = skill.name
    meta.enCola = true
    meta.pendiente = { text, ...(images.length ? { images } : {}) }
    this.emit(id, { t: 'user', text, at: Date.now(), ...(images.length ? { images } : {}) })
    this.save(meta)
    this.repartir()
  }

  /** «Empezar ya»: el video no espera su turno. */
  empezarYa(id: string) {
    const meta = this.metas.get(id)
    if (meta?.pendiente) this.empezar(meta)
  }

  /** Quita la pausa del lote: los que esperan vuelven a arrancar cuando quepan. */
  seguirLote(lote: string) {
    for (const meta of this.metas.values()) {
      if (meta.lote?.id !== lote || !meta.lote.pausa) continue
      delete meta.lote.pausa
      this.save(meta)
    }
    this.repartir()
  }

  private empezar(meta: SessionMeta) {
    const p = meta.pendiente
    if (!p) return
    delete meta.pendiente
    delete meta.enCola
    if (meta.lote) delete meta.lote.pausa
    this.turno(meta, p.text, undefined, p.images)
  }

  /**
   * Arranca los videos que esperan, del lote más viejo al más nuevo y en su orden, mientras quepan en la memoria y en el
   * disco. Cuenta todo agente que trabaja, de un lote o suelto, pero a un hilo suelto nunca lo frena.
   */
  private repartir() {
    const todos = [...this.metas.values()]
    let trabajan = todos.filter((m) => m.running || m.background?.length).length
    const esperan = todos.filter((m) => m.pendiente && !m.lote?.pausa).sort((a, b) => a.createdAt - b.createdAt || (a.lote?.n ?? 0) - (b.lote?.n ?? 0))
    // Los sueltos arrancan siempre, y cuentan: un lote no arranca si con ellos ya no cabe. Los que se pusieron en la cola,
    // uno a uno, mientras trabajen menos videos de los que van sin aviso.
    for (const meta of esperan.filter((m) => !m.lote && !m.enCola)) {
      trabajan++
      this.empezar(meta)
    }
    let videos = this.videosTrabajando()
    for (const meta of esperan.filter((m) => m.enCola)) {
      if (videos >= VIDEOS_SIN_AVISO) break
      videos++
      trabajan++
      this.empezar(meta)
    }
    for (const meta of esperan.filter((m) => m.lote)) {
      if (trabajan >= CABEN || (trabajan > 0 && freemem() < LIBRE)) return
      const libre = libreEn(meta.cwd)
      if (libre !== null && libre < DISCO) {
        return this.pausar(meta.lote!.id, `Quedan ${(libre / 1e9).toFixed(1)} GB libres en el disco de los videos, y un render llena varios: libera espacio y dale «Seguir».`)
      }
      trabajan++
      this.empezar(meta)
    }
  }

  /**
   * Lo que una caída (del servidor o del proceso del agente) dejó a medias. Lo que le escribiste y el agente no llegó a
   * leer se le vuelve a mandar. Un turno cortado sigue solo donde se quedó, en un lote o en un hilo suelto: perder dos
   * horas de trabajo por una caída y tener que pedirle que siga era la queja de la comunidad. Lo de un lote también sigue
   * si solo se cortó lo de segundo plano. Espera su turno como cualquier video del lote; un hilo suelto arranca ya.
   */
  private retomar(meta: SessionMeta, mensajes: Mensaje[], cortado: boolean, tareas: string[]) {
    if ((meta.retomas ?? 0) >= RETOMAS) return
    let text = ''
    if (mensajes.length) {
      const varios = mensajes.length > 1
      text = `(Sloth se cerró antes de que leyeras ${varios ? 'estos mensajes' : 'este mensaje'}. Te ${varios ? 'los' : 'lo'} vuelvo a mandar.)\n\n${mensajes.map((m) => m.text).join('\n\n')}`
    } else if (cortado || (meta.lote && tareas.length)) {
      const muerto = tareas.length ? `, y se cortó lo que corría en segundo plano (${tareas.join('; ')})` : ''
      text = `(Sloth se cerró a mitad de tu trabajo${muerto}.) Continúa donde te quedaste. Antes, mira en tu carpeta qué quedó a medias: un render o un subagente cortado no terminó.`
    }
    if (!text) return
    const images = mensajes.flatMap((m) => m.images ?? [])
    meta.retomas = (meta.retomas ?? 0) + 1
    meta.pendiente = { text, ...(images.length ? { images } : {}) }
    this.save(meta)
    setTimeout(() => this.repartir())
  }

  /**
   * Tras un error pasajero del proveedor, Sloth le pide que siga, como «Reintentar», tras un rato que crece con cada
   * intento. No si mientras tanto le escribiste o ya volvió a trabajar: ya siguió con eso.
   */
  private reintentar(meta: SessionMeta, cierre: number) {
    const n = (meta.retomas ?? 0) + 1
    const espera = ESPERA_REINTENTO * n
    meta.retomas = n
    this.save(meta)
    this.emit(meta.id, { t: 'info', text: `Suele ser pasajero: Sloth lo reintenta sola en ${espera / 1000} segundos (intento ${n} de ${RETOMAS}).` })
    clearTimeout(this.reintentos.get(meta.id))
    const reloj = setTimeout(() => {
      this.reintentos.delete(meta.id)
      const m = this.metas.get(meta.id)
      if (!m || m.running || m.pendiente) return
      const ultimo = this.load(m.id).findLast((e) => e.t === 'user' || e.t === 'turn_end')
      if (ultimo?.t !== 'turn_end' || ultimo.at !== cierre) return
      m.pendiente = { text: SIGUE }
      this.save(m)
      this.repartir()
    }, espera)
    reloj.unref?.()
    this.reintentos.set(meta.id, reloj)
  }

  /**
   * Tras parar por el límite del plan, Sloth sigue sola cuando se reinicia (T3 Code), si es en las próximas horas y la
   * cuenta dice cuándo. Lo deja dicho en el hilo, con «No seguir» (`noSeguir`): nada gasta sin que se sepa. Con él siguen
   * los videos de su lote que ese límite dejó en pausa.
   */
  private async esperarLimite(meta: SessionMeta, cierre: number, pausa?: string) {
    const a = await this.vuelveLimite(meta).catch(() => undefined)
    const m = this.metas.get(meta.id)
    if (!a || !m || m.running || m.pendiente || a <= Date.now() || a - Date.now() > ESPERA_LIMITE) return
    const ultimo = this.load(m.id).findLast((e) => e.t === 'user' || e.t === 'turn_end')
    if (ultimo?.t !== 'turn_end' || ultimo.at !== cierre) return
    m.sigueA = { a: a + MARGEN_LIMITE, cierre, ...(pausa ? { pausa } : {}) }
    // Los que esperan en su lote lo leen en su pausa.
    this.pausaDelLimite(m, pausa, `${pausa} ${avisoLimite(m.sigueA.a)}`)
    this.save(m)
    this.emit(m.id, { t: 'info', text: `${avisoLimite(m.sigueA.a)} Si prefieres que no, pulsa «No seguir», abajo.` })
    this.armarLimite(m)
  }

  private armarLimite(meta: SessionMeta) {
    clearTimeout(this.reintentos.get(meta.id))
    const reloj = setTimeout(() => {
      const m = this.metas.get(meta.id)
      const espera = m?.sigueA
      if (!m || !espera) return
      const ultimo = this.load(m.id).findLast((e) => e.t === 'user' || e.t === 'turn_end')
      const sigue = !m.running && !m.pendiente && ultimo?.t === 'turn_end' && ultimo.at === espera.cierre
      this.soltarLimite(m, sigue)
      if (!sigue) return
      m.retomas = (m.retomas ?? 0) + 1
      m.pendiente = { text: SIGUE }
      this.save(m)
      this.repartir()
    }, Math.max(0, meta.sigueA!.a - Date.now()))
    reloj.unref?.()
    this.reintentos.set(meta.id, reloj)
  }

  /** Cambia, en los que esperan en el lote del hilo, la pausa que les puso este límite: una de después (el disco lleno) se queda. */
  private pausaDelLimite(meta: SessionMeta, de: string | undefined, a: string | undefined) {
    if (!de || !meta.lote) return
    for (const otro of this.metas.values()) {
      if (otro.lote?.id !== meta.lote.id || otro.lote.pausa !== de) continue
      if (a) otro.lote.pausa = a
      else delete otro.lote.pausa
      this.save(otro)
    }
  }

  /**
   * Deja de esperar al límite, sin decir nada: ya siguió, le escribiste o pasó la hora. Si sigue, su lote sale de la
   * pausa; si no, se queda en ella, sin la hora.
   */
  private soltarLimite(meta: SessionMeta, sigue = false) {
    const espera = meta.sigueA
    if (!espera) return
    delete meta.sigueA
    clearTimeout(this.reintentos.get(meta.id))
    this.reintentos.delete(meta.id)
    this.pausaDelLimite(meta, espera.pausa && `${espera.pausa} ${avisoLimite(espera.a)}`, sigue ? undefined : espera.pausa)
    this.save(meta)
  }

  /** «No seguir»: el hilo ya no sigue solo cuando vuelva el límite. Su lote se queda en pausa hasta «Seguir con el lote». */
  noSeguir(id: string) {
    const meta = this.metas.get(id)
    if (!meta?.sigueA) return
    this.soltarLimite(meta)
    this.emit(id, { t: 'info', text: 'Ya no sigue sola. Cuando quieras, pulsa «Reintentar».' })
  }

  /**
   * Una sesión del agente que ya no sirve: se pasó del tamaño del modelo o se colgó, y retomarla no la arregla. El hilo
   * sigue en otra, que empieza con el resumen de lo hablado. Si el fallo cortó el trabajo (`seguir`), arranca sola.
   */
  private relevar(meta: SessionMeta, seguir: boolean) {
    this.cerrar(meta.id)
    delete meta.providerSessionId
    meta.resumir = true
    const sola = seguir && (meta.retomas ?? 0) < RETOMAS
    if (sola) {
      meta.retomas = (meta.retomas ?? 0) + 1
      meta.pendiente = { text: 'Sigue con lo que estabas haciendo, sin preguntar si no hace falta.' }
    }
    this.save(meta)
    this.emit(meta.id, { t: 'info', text: sola ? 'Sloth abrió una sesión nueva con un resumen de lo hablado, y sigue desde ahí.' : 'Tu próximo mensaje abre una sesión nueva con un resumen de lo hablado.' })
    if (sola) setTimeout(() => this.repartir())
  }

  /**
   * Un video que acaba con error (se cortó, el proveedor falló, llegaste al límite) para el lote: los que esperan no
   * arrancan hasta que digas «Seguir». Así un límite de uso no quema la cola entera en errores.
   */
  private pausar(lote: string, motivo: string) {
    for (const meta of this.metas.values()) {
      if (!meta.pendiente || meta.lote?.id !== lote || meta.lote.pausa) continue
      meta.lote.pausa = motivo
      this.save(meta)
    }
  }

  /** Le habla al agente sin esperar a que acabe el turno: lo lee entre una herramienta y la siguiente. Sin turno en curso, abre uno. */
  steer(id: string, text: string, images: string[] = []) {
    if (text.trim() === '/compact' && !images.length) return this.compactar(id)
    if (this.compactando.has(id)) throw new Error('Espera a que termine la compactación.')
    const meta = this.metas.get(id)
    if (!meta) throw new Error('No existe esa sesión')
    if (meta.imagenEstudio) throw new Error('Este chat es de una imagen: pide el cambio desde su editor, en Imágenes.')
    if (!meta.running) return this.send(id, text, undefined, images)
    this.emit(id, { t: 'user', text, at: Date.now(), ...(images.length ? { images } : {}) })
    this.runFor(meta).steer(conRutas(text, images), images)
  }

  async interrupt(id: string) {
    this.compactarPendiente.delete(id)
    await this.runs.get(id)?.interrupt()
    // Con el hilo quieto, «Detener» para lo de fondo (OpenCode): que al vaciarse no se despierte al agente para «seguir».
    if (!this.metas.get(id)?.running) this.despertados.set(id, DESPERTARES)
  }

  /** /compact es una operación del proveedor. Si está trabajando, se ejecuta al quedar libre. */
  compactar(id: string) {
    const meta = this.metas.get(id)
    if (!meta) throw new Error('No existe esa sesión')
    if (meta.imagenEstudio) throw new Error('Este chat guarda el historial de una imagen.')
    if (this.compactando.has(id) || this.compactarPendiente.has(id)) return
    if (meta.running || meta.background?.length) {
      this.compactarPendiente.add(id)
      this.emit(id, { t: 'info', text: 'Se resumirá lo antiguo del chat cuando termine el trabajo en curso.' })
      return
    }
    const run = this.runFor(meta)
    if (!run.compact) throw new Error('Este agente no admite compactación manual.')
    this.compactando.add(id)
    this.emit(id, { t: 'info', text: `${proveedorDe(meta.model) === 'codex' ? 'Codex' : NOMBRE_AGENTE[proveedorDe(meta.model)]} está resumiendo lo antiguo del chat…` })
    this.emit(id, { t: 'turn_start', at: Date.now() })
    try { run.compact() }
    catch (error) {
      this.emit(id, { t: 'turn_end', at: Date.now(), ok: false, error: error instanceof Error ? error.message : String(error) })
    }
  }

  /**
   * Cambia el modelo de las siguientes respuestas. Se cierra el agente y el siguiente mensaje lo retoma con el nuevo.
   * Con otro proveedor (Claude llegó a su límite y sigue ChatGPT), su conversación no le sirve al nuevo: el hilo pasa a
   * una sesión nueva que empieza con el resumen de lo hablado y vuelve a pedir la skill del hilo, como el traspaso de
   * T3 Code.
   */
  setModel(id: string, model: string, effort?: string) {
    const meta = this.metas.get(id)
    // Cerrar el agente mataría lo que corre en segundo plano.
    if (!meta || meta.running || meta.background?.length) return
    const antes = proveedorDe(meta.model)
    const ahora = proveedorDe(model)
    meta.model = model
    meta.effort = effort
    this.cerrar(id)
    // Un hilo que ya habló, aunque el agente no llegara a abrir su sesión (el límite le llegó en el primer mensaje).
    if (antes !== ahora && this.load(id).some((e) => e.t === 'user')) {
      // Dos cambios seguidos sin mensaje en medio: el resumen sigue nombrando a quien llevó el hilo.
      if ((meta.providerSessionId && !meta.resumir) || !meta.vieneDe) meta.vieneDe = antes
      if (meta.vieneDe === ahora) delete meta.vieneDe
      delete meta.providerSessionId
      delete meta.conLlave
      meta.resumir = true
      this.emit(id, { t: 'info', text: `El hilo pasa de ${NOMBRE_AGENTE[antes]} a ${NOMBRE_AGENTE[ahora]}: tu próximo mensaje le lleva lo hablado, la carpeta y la skill.` })
    }
    this.save(meta)
  }

  /** Lo mete en una carpeta de «Proyectos» de la barra lateral; sin nombre, lo saca. No cambia su fecha. */
  aProyecto(id: string, proyecto: string) {
    const meta = this.metas.get(id)
    if (!meta) return
    meta.proyecto = proyecto || undefined
    this.save(meta)
  }

  /** Un hilo archivado no espera respuesta: si está quieto, su proceso se cierra. */
  archive(id: string, archived: boolean) {
    const meta = this.metas.get(id)
    if (!meta) return
    meta.archived = archived || undefined
    if (archived) this.cerrarQuieto(id)
    this.save(meta)
  }

  /**
   * Cierra los procesos quietos de un agente: tras cambiar de cuenta, el siguiente mensaje abre uno con la nueva. Con
   * `perfil`, solo los hilos de esa cuenta (los de las demás siguen con la suya).
   */
  soltarQuietos(proveedor: string, perfil?: string) {
    for (const [id] of this.runs) {
      const meta = this.metas.get(id)
      if (!meta || proveedorDe(meta.model) !== proveedor) continue
      const suya = proveedor === 'claude' ? meta.perfilClaude : meta.perfilCodex
      if (!perfil || (suya ?? ORIGINAL) === perfil) this.cerrarQuieto(id)
    }
  }

  /** Si algún hilo trabaja con esa cuenta: cerrarle la sesión o volver a autorizarla lo cortaría. */
  cuentaOcupada(proveedor: 'claude' | 'codex', perfil: string) {
    return [...this.metas.values()].some((m) => proveedorDe(m.model) === proveedor && ((proveedor === 'claude' ? m.perfilClaude : m.perfilCodex) ?? ORIGINAL) === perfil && (m.running || !!m.background?.length))
  }

  /**
   * «Seguir con otra cuenta de Claude» (el aviso del límite, `LimiteClaude.tsx`): el hilo pasa a esa cuenta con el resumen
   * de lo hablado, como un relevo: su sesión de antes vive en la carpeta de la otra.
   */
  cambiarCuentaClaude(id: string, perfil: string) {
    const meta = this.metas.get(id)
    if (!meta || proveedorDe(meta.model) !== 'claude') throw new Error('Este hilo no es de Claude.')
    if (meta.running || meta.background?.length) throw new Error('Espera a que termine lo que hace Claude.')
    if ((meta.perfilClaude ?? ORIGINAL) === perfil) return
    if (perfilClaudeAutorizando(perfil) || !perfilesAgente('claude').autorizada(perfil)) throw new Error('Autoriza primero esa cuenta de Claude, en Opciones → Agentes.')
    meta.perfilClaude = perfil
    this.relevar(meta, false)
  }

  /** Le pone otro nombre. Sin tocar `updatedAt`: renombrarlo no lo sube en la lista ni lo marca como terminado. */
  rename(id: string, title: string) {
    const meta = this.metas.get(id)
    if (!meta) return
    meta.title = title
    delete meta.tituloPendiente
    this.save(meta)
  }

  /** Donde el agente deja el título corto del hilo (`turno`). */
  private archivoTitulo(meta: SessionMeta) {
    return join(meta.cwd, `.sloth-titulo-${meta.id}.txt`)
  }

  /** Al acabar un turno, el título que dejó el agente; si alguien ya lo renombró, se queda el suyo. */
  private tomarTitulo(meta: SessionMeta) {
    const archivo = this.archivoTitulo(meta)
    if (!existsSync(archivo)) return
    try {
      const nuevo = statSync(archivo).size <= 512 ? tituloGenerado(decodificarTitulo(readFileSync(archivo))) : undefined
      if (nuevo && meta.tituloPendiente === meta.title) {
        meta.title = nuevo
        delete meta.tituloPendiente
        this.save(meta)
      }
      rmSync(archivo, { force: true })
    } catch {
      // Si el archivo sigue ocupado, se queda el título que tiene.
    }
  }

  /** Borra la sesión del disco. Con el agente trabajando no: se cortaría a medias. */
  /**
   * `borrarArchivos` aparta los archivos del hilo (`server/borrar-hilo.ts`) después de cerrar su agente y antes de borrar
   * el hilo: si falla, el hilo se queda.
   */
  remove(id: string, borrarArchivos?: () => void) {
    const meta = this.metas.get(id)
    if (!meta) return
    if (meta.running || meta.background?.length) throw new Error('El agente sigue trabajando en este hilo. Detenlo antes de eliminarlo.')
    this.cerrar(id)
    this.cerrarRegistro(id)
    borrarArchivos?.()
    // Primero lo que lo hace existir, con reintentos (en Windows, el antivirus lo abre un momento). Si no se deja, el hilo
    // se queda entero y el error llega a quien lo borraba, que devuelve sus carpetas. Antes se quitaba de la memoria sin
    // avisar a la pantalla, y volvía al reiniciar.
    rmSync(join(this.dir, `${id}.json`), { force: true, recursive: true, maxRetries: 3 })
    this.metas.delete(id)
    this.events.delete(id)
    for (const resto of [`${id}.jsonl`, join('vistas', `${id}.json`)]) {
      try {
        rmSync(join(this.dir, resto), { force: true, recursive: true, maxRetries: 3 })
      } catch (error) {
        console.error(`No se pudo borrar ${resto} del hilo eliminado: ${error instanceof Error ? error.message : error}`)
      }
    }
    this.pushRemoved(id)
  }

  /** Cierra el proceso del agente de un hilo. El siguiente mensaje abre otro que retoma la sesión (`providerSessionId`). */
  private cerrar(id: string) {
    clearTimeout(this.relojes.get(id))
    this.relojes.delete(id)
    this.despertadores.delete(id)
    const run = this.runs.get(id)
    this.runs.delete(id)
    run?.close()
  }

  /** Cierra el proceso de un hilo quieto: sin turno en curso ni nada en segundo plano, que se cortaría. */
  private cerrarQuieto(id: string) {
    const meta = this.metas.get(id)
    if (meta && !meta.running && !meta.background?.length) this.cerrar(id)
  }

  /** El reloj de un proceso quieto: corto en un lote, largo en un chat. */
  private relojes = new Map<string, ReturnType<typeof setTimeout>>()
  /** Los que dejaron un despertador (ScheduleWakeup, CronCreate): vive dentro del proceso, y cerrarlo lo perdería. */
  private despertadores = new Set<string>()
  /** Los hilos cuyo último mensaje llevó el resumen de lo hablado y aún no tiene respuesta (`SessionMeta.resumir`). */
  private conResumen = new Set<string>()
  /** Los reintentos solos que esperan su rato, por hilo (`reintentar`). */
  private reintentos = new Map<string, ReturnType<typeof setTimeout>>()

  /**
   * Cuando lo de segundo plano (subagentes, comandos, un Monitor) termina con el turno ya acabado, el hilo lo dice: el
   * agente suele cerrar su turno con «todo listo» mientras algo sigue, y sin esto había que preguntarle si ya acabó. Espera
   * `CALMA`: al terminar una tarea, Claude Code abre él solo un turno para leerla, y eso no es quedarse quieto. Solo con el
   * proceso del agente vivo: si se cerró o se reinició Sloth, lo de fondo se cortó, no terminó.
   *
   * Codex no abre ese turno, y OpenCode solo al llegar el informe de lo de fondo: un video de Codex cerraba el suyo con sus subagentes trabajando y se quedaba
   * parado cuando acababan (29 de octubre). A ellos se les despierta para que sigan (`DESPERTARES`).
   */
  private avisarFondo(id: string, meta: SessionMeta, event: AgentEvent, habia: number) {
    if (event.t === 'user') this.despertados.delete(id)
    if (event.t === 'turn_start' || (event.t === 'background' && event.tasks.length)) {
      clearTimeout(this.fondoVacio.get(id))
      this.fondoVacio.delete(id)
    }
    if (event.t !== 'background' || event.tasks.length || !habia || meta.running || !this.runs.has(id)) return
    clearTimeout(this.fondoVacio.get(id))
    const reloj = setTimeout(() => {
      this.fondoVacio.delete(id)
      if (meta.running || meta.background?.length || !this.metas.has(id)) return
      // Solo si su último turno acabó bien: uno que detuviste, o que falló, no se retoma solo.
      const veces = this.despertados.get(id) ?? 0
      if (programaDe(proveedorDe(meta.model)) !== 'claude' && meta.acaboBien && veces < DESPERTARES && this.runs.has(id)) {
        this.despertados.set(id, veces + 1)
        this.emit(id, { t: 'info', text: 'Terminó lo que seguía en segundo plano: Sloth le pide al agente que siga.' })
        return this.turno(meta, 'Terminó lo que tenías en segundo plano (tus subagentes o comandos). Si lo que pidió el usuario aún no está acabado, sigue con lo que falta sin preguntar; si ya lo está, no hagas nada más.')
      }
      this.emit(id, { t: 'info', text: 'Terminó lo que seguía en segundo plano: ya no queda nada trabajando en este hilo.' })
    }, CALMA)
    reloj.unref()
    this.fondoVacio.set(id, reloj)
  }
  private fondoVacio = new Map<string, ReturnType<typeof setTimeout>>()
  /** Cuántas veces seguidas se despertó a cada hilo sin que le escribiera el usuario. */
  private despertados = new Map<string, number>()

  /**
   * Un agente que cierra su turno con el video a medias se queda parado hasta que le escribes: un video de Codex, con el
   * borrador sin pasar la comprobación de movimiento, dijo «el video aún no está terminado» y acabó (29 de octubre).
   * Pasados `CALMA`, si el turno acabó bien, trabajó (usó alguna herramienta), no acaba preguntándote algo, no deja nada
   * en segundo plano (de eso se ocupa `avisarFondo`) y a la carpeta le falta algo que no tienes que dar tú (`faltaDe`),
   * Sloth le pide que siga. Vale para todos los estilos, también los tuyos: lo que falta sale de las etapas de su card.
   */
  private sinAcabar(id: string, meta: SessionMeta, event: AgentEvent) {
    if (event.t === 'turn_start' || event.t === 'user') {
      clearTimeout(this.aMedias.get(id))
      this.aMedias.delete(id)
    }
    if (event.t !== 'turn_end' || !event.ok || meta.background?.length || !this.runs.has(id)) return
    const list = this.load(id)
    const turno = list.slice(list.findLastIndex((e) => e.t === 'turn_start') + 1)
    const suyas = turno.filter((e) => e.t === 'tool' && !e.parent)
    if (!suyas.length || suyas.some((e) => e.t === 'tool' && PREGUNTAS.test(e.name)) || preguntaAlFinal(ultimoTexto(turno))) return
    clearTimeout(this.aMedias.get(id))
    const reloj = setTimeout(() => {
      this.aMedias.delete(id)
      if (meta.running || meta.background?.length || !meta.acaboBien || !this.metas.has(id) || !this.runs.has(id)) return
      let falta: string[]
      try {
        falta = this.faltaDe(meta)
      } catch (error) {
        return console.error(`No se pudo leer qué le falta a ${id}: ${error instanceof Error ? error.message : error}`)
      }
      if (!falta.length) return
      const veces = this.despertados.get(id) ?? 0
      if (veces >= DESPERTARES) {
        return this.emit(id, { t: 'info', text: `El video sigue sin acabar (falta: ${falta.join(', ')}) y Sloth ya le pidió ${veces} veces seguidas que siguiera. Dile tú cómo seguir.` })
      }
      this.despertados.set(id, veces + 1)
      this.emit(id, { t: 'info', text: `El agente cerró su turno con el video sin acabar (falta: ${falta.join(', ')}): Sloth le pide que siga.` })
      this.turno(
        meta,
        `Cerraste tu turno, pero el video aún no está terminado: en su carpeta falta ${falta.join(', ')}. Sigue sin preguntar hasta terminarlo. Si una comprobación falla, arregla lo que dice y vuelve a probar; no cierres el turno con un borrador. Para solo si necesitas algo que únicamente puede darte el usuario, y entonces pídeselo con una pregunta.`
      )
    }, CALMA)
    reloj.unref()
    this.aMedias.set(id, reloj)
  }
  private aMedias = new Map<string, ReturnType<typeof setTimeout>>()

  /**
   * Conserva calientes los chats recientes y libera los quietos. Una tarea de fondo o un despertador impiden cerrarlo:
   * Claude Code puede abrir un turno él solo cuando termina una tarea. Los avisos tardíos renuevan el reposo. Un chat
   * solo se libera si retomarlo está comprobado: sin sesión guardada, o con un agente que abre una nueva si no sabe
   * retomar (ACP), perdería lo hablado.
   */
  private ocioso(id: string, meta: SessionMeta, event: AgentEvent) {
    clearTimeout(this.relojes.get(id))
    this.relojes.delete(id)
    if (event.t === 'turn_start' && meta.lote) this.despertadores.delete(id)
    if (event.t === 'tool' && (event.name === 'ScheduleWakeup' || event.name === 'CronCreate') && !(event.input as { stop?: boolean } | null)?.stop) {
      this.despertadores.add(id)
    }
    if (meta.running || meta.background?.length || meta.pendiente || (meta.lote && !meta.acaboBien) || this.despertadores.has(id) || !this.runs.has(id)) return
    const programa = programaDe(proveedorDe(meta.model))
    if (!meta.lote && (!meta.providerSessionId || (programa !== 'claude' && programa !== 'codex' && programa !== 'opencode'))) return
    const reloj = setTimeout(() => {
      this.relojes.delete(id)
      this.cerrarQuieto(id)
    }, meta.lote ? OCIOSO : AGENTE_OCIOSO)
    reloj.unref()
    this.relojes.set(id, reloj)
  }

  closeAll() {
    for (const reloj of this.relojes.values()) clearTimeout(reloj)
    this.relojes.clear()
    this.despertadores.clear()
    this.cerrarRegistros(true)
    for (const id of [...this.runs.keys()]) this.cerrar(id)
    // Si Sloth no se reinicia después (una actualización que falló), el siguiente mensaje retoma la sesión.
    this.runs.clear()
  }

  private runFor(meta: SessionMeta): AgentRun {
    const live = this.runs.get(meta.id)
    if (live) return live
    // Un hilo de Codex sigue con la llave o con la cuenta con que empezó; los de antes de las llaves, con la cuenta.
    const conLlave = proveedorDe(meta.model) === 'codex' ? (meta.providerSessionId ? !!meta.conLlave : !!llaveEnUso('codex')) : undefined
    const { perfilClaude, perfilCodex, espera } = this.cuentaDe(meta, conLlave)
    const opciones: Parameters<typeof this.crearAgente>[0] = {
      cwd: meta.cwd,
      model: meta.model,
      effort: meta.effort,
      resume: meta.providerSessionId,
      titulo: meta.title,
      configClaude: perfilClaude ? perfilesAgente('claude').configuracion(perfilClaude) : undefined,
      configCodex: perfilCodex ? perfilesAgente('codex').configuracion(perfilCodex) : undefined,
      lote: !!meta.lote,
      hilo: meta.id,
      conLlave,
      sinHerramientas: this.sinHerramientas(meta),
      soloLeer: this.soloLeer(meta),
      onEvent: (event) => this.emit(meta.id, event),
      onDraft: (draft) => this.pushDraft(meta.id, draft),
      // Un proceso muerto no recibe nada: se olvida, y el siguiente mensaje abre otro que retoma la sesión. Si se cayó,
      // lo que no leyó o lo que cortó sigue como tras una caída del servidor.
      onExit: (caida) => {
        if (this.runs.get(meta.id) === run) {
          clearTimeout(this.relojes.get(meta.id))
          this.relojes.delete(meta.id)
          this.despertadores.delete(meta.id)
          this.runs.delete(meta.id)
        }
        if (caida && this.metas.has(meta.id)) this.retomar(meta, caida.turno ? sinLeer(this.load(meta.id)) : [], caida.turno, meta.background ?? [])
      },
      onProviderSession: (providerId) => {
        meta.providerSessionId = providerId
        meta.conLlave = conLlave || undefined
        // Su sesión vive en la carpeta de esa cuenta: el hilo se queda con ella.
        meta.perfilClaude = perfilClaude
        meta.perfilCodex = perfilCodex
        this.save(meta)
      }
    }
    const run = espera ? sinArrancar(opciones, espera) : this.crearAgente(opciones)
    this.runs.set(meta.id, run)
    return run
  }

  /**
   * Con qué cuenta de Claude o de ChatGPT trabaja el hilo (`server/perfiles-agentes.ts`): la suya, si ya tiene; uno de
   * antes de que hubiera varias, o con la llave de API, la original; uno nuevo, la que usan los hilos nuevos. Si la suya
   * se quitó, sigue en la activa con el resumen de lo hablado. Mientras se autoriza, espera (`espera`).
   */
  private cuentaDe(meta: SessionMeta, conLlave?: boolean): { perfilClaude?: string; perfilCodex?: string; espera?: string } {
    const p = proveedorDe(meta.model)
    if (p !== 'claude' && p !== 'codex') return {}
    if (p === 'codex' && conLlave) return {}
    const cuentas = perfilesAgente(p)
    const guardada = p === 'claude' ? meta.perfilClaude : meta.perfilCodex
    let perfil = guardada ?? (meta.providerSessionId || (p === 'claude' && llaveEnUso('claude')) ? ORIGINAL : cuentas.leer().activa)
    if (!cuentas.autorizada(perfil) && !(p === 'claude' ? perfilClaudeAutorizando(perfil) : perfilCodexAutorizando(perfil))) {
      // La suya ya no está (se quitó, o entró otro correo): sigue en la activa, con el resumen.
      perfil = cuentas.autorizada(cuentas.leer().activa) ? cuentas.leer().activa : ORIGINAL
      if (guardada) {
        delete meta.providerSessionId
        meta.resumir = true
      }
    }
    const espera = (p === 'claude' ? perfilClaudeAutorizando(perfil) : perfilCodexAutorizando(perfil)) ? `Termina de autorizar esta cuenta de ${NOMBRE_AGENTE[p]} en Opciones → Agentes.` : undefined
    return p === 'claude' ? { perfilClaude: perfil, espera } : { perfilCodex: perfil, espera }
  }

  private emit(id: string, event: AgentEvent) {
    // Un hilo borrado con su agente vivo: al cerrarse, el agente aún avisa de que se cerró, y ya no hay a quién.
    const meta = this.metas.get(id)
    if (!meta) return
    const habia = meta.background?.length ?? 0
    if (event.t === 'background') {
      if (event.tasks.join('\n') === (meta.background ?? []).join('\n')) return
      meta.background = event.tasks
      this.save(meta)
    }
    if (event.t === 'thinking') event.at ??= Date.now() // panel de etapas
    // El agente ya contestó a lo que llevaba el resumen: lo siguiente va sin él. No al llegar el id de su sesión: Codex lo
    // da antes de recibir el mensaje, y si ese primer turno fallaba, el reintento iba sin resumen a un hilo vacío.
    if (this.conResumen.has(id) && (event.t === 'text' || event.t === 'thinking' || event.t === 'tool' || (event.t === 'turn_end' && event.ok))) {
      this.conResumen.delete(id)
      delete meta.resumir
      delete meta.vieneDe
      this.save(meta)
    }
    // El error nombra el plan de quien falló, aunque el hilo pase luego a otro agente.
    if (event.t === 'turn_end' && !event.ok) event.agente ??= proveedorDe(meta.model)
    // Con qué modelo fue el turno, para la actividad de cada agente en Opciones (`server/actividad-agentes.ts`).
    if (event.t === 'turn_end') event.model ??= meta.model
    const list = this.load(id)
    list.push(event)
    this.anotar(id, JSON.stringify(event) + '\n')
    this.push(id, list.length - 1, [event])
    // Le escribiste o ya volvió a trabajar: lo que esperaba al límite ya no sigue solo encima.
    if (event.t === 'user' || event.t === 'turn_start') this.soltarLimite(meta)
    const running = event.t === 'turn_end' ? false : event.t === 'turn_start' ? true : meta.running
    if (event.t === 'turn_end' && event.ok) delete meta.retomas
    if (event.t === 'turn_end') {
      meta.acaboBien = event.ok
      if (meta.tituloPendiente) this.tomarTitulo(meta)
    }
    if (running !== meta.running || event.t === 'user') {
      meta.running = running
      meta.updatedAt = Date.now()
      this.save(meta)
    }
    if (event.t === 'turn_end') this.compactando.delete(id)
    if ((event.t === 'turn_end' || event.t === 'background') && !meta.running && !meta.background?.length && this.compactarPendiente.delete(id)) {
      setTimeout(() => {
        try { this.compactar(id) }
        catch (error) { this.emit(id, { t: 'info', text: `No se pudo compactar: ${error instanceof Error ? error.message : String(error)}` }) }
      })
    }
    // Una caída es de este hilo y se retoma sola, y un error pasajero se reintenta solo; otro error del proveedor (un
    // límite de uso) le pasaría a todos los del lote.
    if (event.t === 'turn_end' && !event.ok && !event.caida) {
      const error = event.error ?? ''
      if (PASAJERO.test(error) && !LIMITE.test(error) && (meta.retomas ?? 0) < RETOMAS) this.reintentar(meta, event.at)
      else {
        const pausa = meta.lote ? `«${meta.title}»: ${error || 'se detuvo'}` : undefined
        if (pausa) this.pausar(meta.lote!.id, pausa)
        if (DEL_PLAN.test(error) && (meta.retomas ?? 0) < RETOMAS) void this.esperarLimite(meta, event.at, pausa)
      }
    }
    // Los lotes liberan pronto su proceso; un chat lo conserva para volver y se cierra tras un reposo más largo.
    this.ocioso(id, meta, event)
    this.avisarFondo(id, meta, event, habia)
    this.sinAcabar(id, meta, event)
    if (event.t === 'turn_end' && event.relevo) this.relevar(meta, event.relevo === 'sigue')
    // Un agente que deja de trabajar libera sitio.
    if (event.t === 'turn_end' || event.t === 'background') setTimeout(() => this.repartir())
  }

  /**
   * El historial de un hilo, del disco la primera vez. Quien lo quiera lo pide aquí cada vez, sin guardárselo: los de los
   * hilos quietos se sueltan (`soltar`), y una lista soltada ya no recibe lo nuevo.
   */
  private load(id: string): AgentEvent[] {
    let list = this.events.get(id)
    if (list) {
      // El más reciente al final: los primeros son los que se sueltan.
      this.events.delete(id)
      this.events.set(id, list)
    } else {
      const file = join(this.dir, `${id}.jsonl`)
      try {
        const fuente = statSync(file)
        const vista = JSON.parse(readFileSync(join(this.dir, 'vistas', `${id}.json`), 'utf8'))
        if (vista.version === 1 && vista.bytes === fuente.size && vista.mtime === fuente.mtimeMs && Array.isArray(vista.events)) {
          if (vista.terminado === false) escribir(() => appendFileSync(file, '\n'))
          list = vista.events as AgentEvent[]
          this.events.set(id, list)
          this.soltar(id)
          return list
        }
      } catch { /* La vista es regenerable; el registro original sigue siendo la fuente de verdad. */ }
      const leidos: AgentEvent[] = []
      // Por líneas: un registro de más de 512 MB no cabe en una cadena, y leído entero tiraba el servidor al abrir. Una
      // línea a medias (se cortó al escribirla) se salta, en vez de perder el hilo entero. Si es la última, se cierra para
      // que lo siguiente no se pegue a ella.
      const aMedias = existsSync(file) && cadaLinea(file, (linea) => {
        if (!linea.length) return
        try {
          leidos.push(JSON.parse(linea.toString()))
        } catch {
          console.error(`El hilo ${id} tiene una línea dañada, y se salta.`)
        }
      })
      if (aMedias) escribir(() => appendFileSync(file, '\n'))
      list = leidos
      this.events.set(id, list)
      this.soltar(id)
    }
    return list
  }

  /**
   * Suelta los historiales que llevan más tiempo sin leerse, hasta dejar `EN_MEMORIA`, salvo el que se acaba de leer. Los
   * de los hilos que trabajan o esperan no: les llegan eventos a cada rato. Lo que se suelta ya está en el disco, y se
   * vuelve a leer de ahí.
   */
  private soltar(leido: string) {
    let sobran = this.events.size - EN_MEMORIA
    for (const id of this.events.keys()) {
      if (sobran <= 0) return
      const meta = this.metas.get(id)
      if (id === leido || (meta && (meta.running || meta.background?.length || meta.pendiente))) continue
      this.events.delete(id)
      sobran--
    }
  }

  /**
   * Los registros (`<id>.jsonl`) que se están escribiendo, abiertos: abrir y cerrar el archivo con cada evento costaba 60
   * veces más, y mientras el agente escribe llegan decenas por segundo. Se cierran tras `QUIETO_REGISTRO` sin eventos, y
   * antes de borrar el hilo. Lo escrito llega al disco igual que antes: con cada evento, sin esperar a cerrarlo.
   */
  private registros = new Map<string, { fd: number; ultimo: number }>()

  private anotar(id: string, linea: string) {
    escribir(() => {
      let r = this.registros.get(id)
      if (!r) {
        const file = join(this.dir, `${id}.jsonl`)
        // Si lo último que se escribió quedó a medias (el disco se llenó a la mitad de una línea), se cierra antes: pegada a
        // ella, la línea nueva también se perdía al leer el hilo.
        const cortado = sinSaltoFinal(file)
        this.registros.set(id, (r = { fd: openSync(file, 'a'), ultimo: 0 }))
        if (cortado) linea = '\n' + linea
      }
      r.ultimo = Date.now()
      try {
        // `writeSync` puede escribir menos de lo pedido (el disco lleno) sin fallar: se sigue hasta acabar la línea.
        const datos = Buffer.from(linea)
        for (let hecho = 0; hecho < datos.length; ) hecho += writeSync(r.fd, datos, hecho)
      } catch (error) {
        // Un descriptor que dejó de valer no se reintenta: el siguiente evento abre otro.
        this.cerrarRegistro(id)
        throw error
      }
    })
  }

  private cerrarRegistro(id: string) {
    const r = this.registros.get(id)
    if (!r) return
    this.registros.delete(id)
    try {
      closeSync(r.fd)
    } catch {
      // Ya estaba cerrado.
    }
  }

  /** Los registros que llevan un rato sin eventos se cierran. Con `todos`, todos (al cerrar Sloth). */
  cerrarRegistros(todos = false) {
    const antes = Date.now() - QUIETO_REGISTRO
    for (const [id, r] of this.registros) if (todos || r.ultimo < antes) this.cerrarRegistro(id)
  }

  private save(meta: SessionMeta) {
    escribir(() => guardar(join(this.dir, `${meta.id}.json`), JSON.stringify(meta, null, 2)))
    this.pushMeta(meta)
  }
}

/** Si el archivo existe, no está vacío y su último byte no es un salto de línea. */
function sinSaltoFinal(file: string): boolean {
  let fd: number
  try {
    fd = openSync(file, 'r')
  } catch {
    return false
  }
  try {
    const { size } = fstatSync(fd)
    const ultimo = Buffer.alloc(1)
    return size > 0 && readSync(fd, ultimo, 0, 1, size - 1) === 1 && ultimo[0] !== 10
  } finally {
    closeSync(fd)
  }
}

/**
 * Guarda en disco sin dejar que un error lo tumbe todo. Con el disco lleno, una escritura que falla cortaba el mensaje a
 * la mitad: se veía, pero nunca llegaba al agente. Así el hilo sigue en memoria y el agente lo recibe.
 */
function escribir(guardar: () => void) {
  try {
    guardar()
  } catch (error) {
    console.error(`No se pudo guardar el hilo: ${error instanceof Error ? error.message : error}`)
  }
}
