import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { avisoDeSenal, encargoDeArreglo, esDeLaPagina, limpiarParaCobro, NOMBRE_SERVICIO, ramaDeArreglo, type SenalDeClientes, type SenalVigia, servicioDeQueja, type ServicioVigia } from '../shared/vigia.ts'
import { guardar } from './disco.ts'
import { json } from './http.ts'

/**
 * La vigía de Google Flow y AI Studio (ADR 0037). Google cambia esas páginas sin avisar y Sloth deja de poder generar o
 * bajar; antes eso se sabía cuando alguien se quejaba, y se arreglaba a mano. La vigía junta las señales de que algo se
 * rompió y abre sola, en T3 Code del creador, el hilo que lo arregla:
 *
 * - **Señales**: los pedidos de esta computadora que fallan porque la página cambió (`avisarVigia`, desde `flow/` y
 *   `voz/`; lo de la cuota, la sesión, la red o un rechazo de Google no cuenta: `esDeLaPagina`), lo que la auto-curación
 *   salvó (`curar.ts`), el canario, las Sloth de los clientes (por el cobro, sin nada suyo), y lo que dice la gente en
 *   la comunidad y en el grupo de WhatsApp (`vigia-whatsapp.ts`).
 * - **El canario**: cada `CADA_CANARIO`, el diagnóstico de Flow y el de AI Studio, que no gastan; una vez al día, una
 *   imagen de Nano Banana (0 créditos) y una frase de voz de punta a punta. Lo que dice la gente o los clientes no abre
 *   un hilo solo: hace correr el canario enseguida, y si el canario falla, el hilo lleva sus quejas.
 * - **El hilo**: `t3 thread start` en el repo, en un worktree nuevo desde `main`, con el expediente (capturas, árbol de
 *   la página, errores enteros) en `trabajo/vigia/<rama>/`. Uno por servicio a la vez: lo que llega mientras trabaja se
 *   le manda al mismo (`t3 thread send`), juntado cada `JUNTAR`.
 *
 * Solo en la computadora del creador (`creador`). En la de un cliente, lo suyo se manda al cobro (`POST /vigia/senal`):
 * el servicio, el paso, el selector y el mensaje del error sin correos ni rutas, y la versión. La Sloth instalada y la del
 * repo comparten su estado (`compartido`, junto a la llave del creador): así no abren dos hilos ni corren dos canarios.
 */

const CADA_CANARIO = 3 * 3_600_000
const CANARIO_ENTERO = 24 * 3_600_000
/** Lo que espera tras arrancar para el primer canario: Sloth recién abierto tiene otras cosas que hacer. */
const PRIMER_CANARIO = 10 * 60_000
/** Tras una queja, el canario corre ya, salvo que haya corrido hace menos de esto. */
const CANARIO_RECIENTE = 20 * 60_000
/** Cada cuánto se miran los clientes, la comunidad y WhatsApp. */
const CADA_LECTURA = 15 * 60_000
const CADA_WHATSAPP = 30 * 60_000
/** Lo que vive el hilo de un servicio: después, una señal nueva abre otro. */
const VIDA_HILO = 24 * 3_600_000
/** Lo que se juntan las señales que llegan con el hilo abierto antes de mandárselas. */
const JUNTAR = 20 * 60_000
/** Quejas de gente distinta que abren hilo aunque el canario pase (algo que el canario no revisa). */
const QUEJAS_BASTAN = 2
/** Computadoras de clientes con el mismo fallo: con 2 corre el canario; con 3, hilo aunque pase. */
const CLIENTES_CANARIO = 2
const CLIENTES_BASTAN = 3
/** Lo que se le vuelve a mandar al cobro del mismo fallo, en un cliente. */
const OTRA_AL_COBRO = 6 * 3_600_000

interface HiloVigia {
  id: string
  link?: string
  rama: string
  expediente: string
  desde: number
  senales: number
}

interface Compartido {
  /** El repo donde se abre el hilo: el checkout principal de la copia de desarrollo. */
  repo?: string
  hilos: Partial<Record<ServicioVigia, HiloVigia>>
  canario?: { cuando: number; entero?: number; ok: boolean; pasos: PasoCanario[] }
  leido: { clientes?: number; comunidad?: number; whatsapp?: number }
  /** Lo que dijo la gente las últimas 24 h, para juntarlo. */
  quejas: SenalVigia[]
  error?: string
}

export interface PasoCanario {
  servicio: ServicioVigia
  paso: string
  ok: boolean
  detalle?: string
}

// ── El buzón: Flow y la voz avisan aquí aunque la vigía aún no arranque ─────────────────────────────────────────────

let receptor: ((s: SenalVigia) => void) | undefined
const enEspera: SenalVigia[] = []

/** Una señal de que algo se rompió. Si la vigía aún no arranca, espera (las primeras 20). */
export function avisarVigia(s: SenalVigia) {
  if (receptor) receptor(s)
  else if (enEspera.length < 20) enEspera.push(s)
}

// ── T3 Code ──────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Cómo se llama al CLI de T3 Code. En Windows, `t3.cmd` corre su Electron como Node: se lee de ahí y se lanza directo,
 * sin `cmd.exe` (que rompe las comillas del título). `SLOTH_T3` lo cambia.
 */
export function cliT3(casa = homedir(), env = process.env): { programa: string; antes: string[]; entorno: Record<string, string> } | null {
  if (env.SLOTH_T3) return { programa: env.SLOTH_T3, antes: [], entorno: {} }
  const bin = join(env.T3CODE_HOME ?? join(casa, '.t3'), 'bin')
  if (process.platform !== 'win32') return existsSync(join(bin, 't3')) ? { programa: join(bin, 't3'), antes: [], entorno: {} } : null
  try {
    const cmd = join(bin, 't3.cmd')
    const m = readFileSync(cmd, 'utf8').match(/^"([^"]+\.exe)"\s+"([^"]+\.mjs)"\s+%\*/m)
    if (!m || !existsSync(m[1])) return null
    return { programa: m[1], antes: [m[2]], entorno: { ELECTRON_RUN_AS_NODE: '1', T3CODE_DESKTOP_CLI_LAUNCHER: '1', T3CODE_CLI_PATH: cmd, T3CODE_HOME: env.T3CODE_HOME ?? join(casa, '.t3') } }
  } catch {
    return null
  }
}

/** Corre `t3 <args>` con `entrada` por stdin; da lo que imprimió o falla con lo que dijo. */
export function correrT3(args: string[], entrada = ''): Promise<string> {
  const cli = cliT3()
  if (!cli) return Promise.reject(new Error('No encuentro T3 Code en esta computadora (~/.t3/bin).'))
  return new Promise((ok, mal) => {
    const p = spawn(cli.programa, [...cli.antes, ...args], { env: { ...process.env, ...cli.entorno }, windowsHide: true })
    let salida = ''
    let errores = ''
    p.stdout.on('data', (d) => (salida += d))
    p.stderr.on('data', (d) => (errores += d))
    const reloj = setTimeout(() => p.kill(), 120_000)
    p.on('error', mal)
    p.on('close', (codigo) => {
      clearTimeout(reloj)
      if (codigo === 0) ok(salida)
      else mal(new Error((errores || salida).trim().split('\n').slice(-3).join(' ') || `t3 salió con ${codigo}`))
    })
    p.stdin.end(entrada)
  })
}

/** El id y el enlace del hilo que imprimió `t3 thread start --json`. */
export function hiloDeSalida(salida: string): { id: string; link?: string } | null {
  try {
    const j = JSON.parse(salida) as { threadId?: string; id?: string; link?: string; thread?: { threadId?: string; link?: string } }
    const id = j.threadId ?? j.thread?.threadId ?? j.id
    if (id) return { id, link: j.link ?? j.thread?.link }
  } catch {
    // Texto: se busca el id.
  }
  const id = salida.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)?.[0]
  return id ? { id } : null
}

/** El checkout principal de `app` si es un repo (también desde un worktree, por su `.git`). */
export function repoDe(app: string): string | undefined {
  const git = join(app, '.git')
  try {
    if (statSync(git).isDirectory()) return app
    const m = readFileSync(git, 'utf8').match(/^gitdir:\s*(.+?)[\\/]\.git[\\/]worktrees[\\/]/m)
    return m?.[1].trim()
  } catch {
    return undefined
  }
}

// ── La vigía ─────────────────────────────────────────────────────────────────────────────────────────────────────

export interface OpcionesVigia {
  /** La carpeta de esta Sloth (su repo, en desarrollo). */
  app: string
  version: string
  /** Si esta es la computadora del creador. */
  creador: () => boolean
  /** El estado que comparten la Sloth instalada y la del repo. */
  compartido: string
  /** Donde van los expedientes: `trabajo/vigia`. */
  expedientes: string
  /** Una petición al cobro con quién eres (`comunidad().nube`). */
  nube?: (ruta: string, init?: { metodo?: string; cuerpo?: string }) => Promise<Response>
  /** La API de esta Sloth, para el canario: `http://127.0.0.1:<PORT>`. */
  local: string
  whatsapp?: { estado(): { conectado: boolean; grupos: unknown[] }; leer(desde: number): Promise<{ autor: string; texto: string; cuando: number }[]>; api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> }
  /** Para los tests. */
  t3?: typeof correrT3
  ahora?: () => number
  /** Sin relojes (los tests llaman a `canario` y `leer` a mano). */
  sinRelojes?: boolean
  /** `false`: el canario nunca va de punta a punta (los tests). */
  entero?: false
  /**
   * Solo el canario a mano (`/api/vigia/canario`): sin relojes, sin abrir hilos, sin cobro ni lecturas. Lo pide
   * `SLOTH_SOLO_CANARIO=1`, en la Sloth de prueba de un hilo que arregla (`docs/agents/vigia.md`).
   */
  soloCanario?: boolean
}

export function vigia(o: OpcionesVigia) {
  const ahora = o.ahora ?? Date.now
  const t3 = o.t3 ?? correrT3
  const repo = repoDe(o.app)

  const leerCompartido = (): Compartido => {
    try {
      return { hilos: {}, leido: {}, quejas: [], ...JSON.parse(readFileSync(o.compartido, 'utf8')) }
    } catch {
      return { hilos: {}, leido: {}, quejas: [] }
    }
  }
  /** Cambia el estado compartido: se lee justo antes, porque la otra Sloth también escribe. */
  const cambiar = (fn: (c: Compartido) => void): Compartido => {
    const c = leerCompartido()
    fn(c)
    mkdirSync(dirname(o.compartido), { recursive: true })
    guardar(o.compartido, JSON.stringify(c, null, 1))
    return c
  }
  if (repo && o.creador()) cambiar((c) => (c.repo = repo))

  /** Las señales que esperan a juntarse antes de ir al hilo abierto, por servicio. */
  const porMandar: Partial<Record<ServicioVigia, SenalVigia[]>> = {}
  const relojes: NodeJS.Timeout[] = []
  let canarioEnCurso: Promise<PasoCanario[]> | null = null
  /** Lo ya mandado al cobro (en un cliente), por fallo. */
  const alCobro = new Map<string, number>()

  // ── Recibir ──

  function senal(s: SenalVigia) {
    if (o.soloCanario) return
    if (!o.creador()) return void mandarAlCobro(s)
    if (s.fuente === 'comunidad' || s.fuente === 'whatsapp') return void queja(s)
    if (s.fuente === 'clientes') return void deClientes(s)
    void abrir(s.servicio, [s]).catch(() => {})
  }

  /** En la computadora de un cliente: al cobro, sin nada suyo. Solo lo que falló o se curó aquí. */
  async function mandarAlCobro(s: SenalVigia) {
    if (!o.nube || (s.fuente !== 'local' && s.fuente !== 'curada')) return
    const llave = `${s.servicio}|${s.paso}|${s.etiqueta ?? ''}`
    if (ahora() - (alCobro.get(llave) ?? 0) < OTRA_AL_COBRO) return
    alCobro.set(llave, ahora())
    const cuerpo = { servicio: s.servicio, paso: s.paso.slice(0, 80), etiqueta: s.etiqueta && limpiarParaCobro(s.etiqueta, 200), mensaje: limpiarParaCobro(`${s.fuente === 'curada' ? '[curada] ' : ''}${s.mensaje}`), version: o.version, so: process.platform }
    await o.nube('/vigia/senal', { metodo: 'POST', cuerpo: JSON.stringify(cuerpo) }).catch(() => {})
  }

  /** Lo que dice la gente: se apunta y corre el canario; con quejas de varios, hilo aunque el canario pase. */
  async function queja(s: SenalVigia) {
    const c = cambiar((c) => {
      c.quejas = [...c.quejas.filter((q) => ahora() - q.cuando < 24 * 3_600_000), s].slice(-40)
    })
    const pasos = await canario().catch(() => [])
    const fallo = pasos.some((p) => !p.ok && p.servicio === s.servicio)
    const quienes = new Set(c.quejas.filter((q) => q.servicio === s.servicio && ahora() - q.cuando < 6 * 3_600_000).map((q) => `${q.fuente}:${q.quien}`))
    // Si el canario falló, ya abrió (o avisó a) su hilo: la queja va con él.
    if (fallo || quienes.size >= QUEJAS_BASTAN) await abrir(s.servicio, [s])
  }

  async function deClientes(s: SenalVigia) {
    const equipos = s.equipos ?? 1
    if (equipos < CLIENTES_CANARIO) return
    const pasos = await canario().catch(() => [])
    const fallo = pasos.some((p) => !p.ok && p.servicio === s.servicio)
    if (fallo || equipos >= CLIENTES_BASTAN) await abrir(s.servicio, [s])
  }

  // ── El hilo ──

  /**
   * Abre el hilo de `servicio` con estas señales, o se las junta al que ya está abierto. De una en una por servicio: dos
   * pedidos que fallan a la vez no abren dos hilos.
   */
  const enFila: Partial<Record<ServicioVigia, Promise<void>>> = {}
  function abrir(servicio: ServicioVigia, senales: SenalVigia[]): Promise<void> {
    const r = (enFila[servicio] ?? Promise.resolve()).then(() => abrirYa(servicio, senales))
    enFila[servicio] = r.catch(() => {})
    return r
  }

  async function abrirYa(servicio: ServicioVigia, senales: SenalVigia[]) {
    if (o.soloCanario) return
    const c = leerCompartido()
    const abierto = c.hilos[servicio]
    if (abierto && ahora() - abierto.desde < VIDA_HILO && (await sigueAbierto(abierto.id))) {
      guardarEnExpediente(abierto.expediente, senales)
      const cola = (porMandar[servicio] ??= [])
      cola.push(...senales)
      if (cola.length === senales.length) relojes.push(setTimeout(() => void mandarJuntas(servicio), o.sinRelojes ? 0 : JUNTAR).unref())
      return
    }
    const cuando = ahora()
    const rama = ramaDeArreglo(servicio, cuando)
    const expediente = join(o.expedientes, rama.replace(/^t3\//, ''))
    const todas = [...senales, ...c.quejas.filter((q) => q.servicio === servicio && cuando - q.cuando < 6 * 3_600_000 && !senales.includes(q))]
    guardarEnExpediente(expediente, todas)
    if (!c.repo) return void cambiar((c) => (c.error = 'No sé dónde está el repo de Sloth: abre una vez la copia de desarrollo.'))
    const paso = senales.find((s) => s.fuente !== 'comunidad' && s.fuente !== 'whatsapp')?.paso
    try {
      const salida = await t3(['thread', 'start', c.repo, '-', '--worktree', 'main', '--branch', rama, '--title', `Arreglar ${NOMBRE_SERVICIO[servicio]}${paso ? `: ${paso}` : ''}`, '--json'], encargoDeArreglo(servicio, todas, expediente))
      const hilo = hiloDeSalida(salida)
      if (!hilo) throw new Error(`T3 no dio el id del hilo: ${salida.slice(0, 200)}`)
      cambiar((c) => {
        c.hilos[servicio] = { ...hilo, rama, expediente, desde: cuando, senales: todas.length }
        c.error = undefined
      })
    } catch (e) {
      cambiar((c) => (c.error = `No pude abrir el hilo en T3 Code: ${e instanceof Error ? e.message : e}`))
    }
  }

  /** Si el hilo sigue sin cerrarse en T3 (no `settled`). Si no se puede saber, se da por abierto. */
  async function sigueAbierto(id: string): Promise<boolean> {
    try {
      const j = JSON.parse(await t3(['thread', 'show', id, '--json'])) as { settled?: boolean; archived?: boolean; thread?: { settled?: boolean; archived?: boolean } }
      const h = j.thread ?? j
      return !h.settled && !h.archived
    } catch (e) {
      return !/not found|no existe|unknown thread/i.test(String(e))
    }
  }

  async function mandarJuntas(servicio: ServicioVigia) {
    const senales = porMandar[servicio]?.splice(0) ?? []
    const hilo = leerCompartido().hilos[servicio]
    if (!senales.length || !hilo) return
    await t3(['thread', 'send', hilo.id, '-'], avisoDeSenal(senales)).catch(() => {})
    cambiar((c) => {
      const h = c.hilos[servicio]
      if (h) h.senales += senales.length
    })
  }

  /** Copia al expediente lo de cada señal (captura y árbol) y apunta todas en `senales.json`. */
  function guardarEnExpediente(carpeta: string, senales: SenalVigia[]) {
    mkdirSync(carpeta, { recursive: true })
    const archivo = join(carpeta, 'senales.json')
    let antes: SenalVigia[] = []
    try {
      antes = JSON.parse(readFileSync(archivo, 'utf8'))
    } catch {
      // La primera.
    }
    const nuevas = senales.map((s, i) => {
      const n = `${antes.length + i + 1}`.padStart(2, '0')
      const copia: SenalVigia = { ...s }
      if (s.captura && existsSync(s.captura)) {
        const destino = join(carpeta, `${n}-${s.servicio}-${basename(s.captura)}`)
        try {
          copyFileSync(s.captura, destino)
          copia.captura = destino
        } catch {
          // Sin su captura.
        }
      }
      if (s.arbol) {
        const destino = join(carpeta, `${n}-${s.servicio}-arbol.txt`)
        guardar(destino, s.arbol)
        copia.arbol = destino
      }
      return copia
    })
    guardar(archivo, JSON.stringify([...antes, ...nuevas], null, 1))
  }

  // ── El canario ──

  /**
   * Revisa Flow y AI Studio sin gastar (y una vez al día, de punta a punta). Lo que falla de la página va como señal.
   * Si ya corre uno (aquí o en la otra Sloth hace poco), da ese.
   */
  function canario(forzar = false): Promise<PasoCanario[]> {
    const c = leerCompartido()
    if (!forzar && c.canario && ahora() - c.canario.cuando < CANARIO_RECIENTE) return Promise.resolve(c.canario.pasos)
    canarioEnCurso ??= correrCanario(o.entero !== false && (!c.canario?.entero || ahora() - c.canario.entero > CANARIO_ENTERO)).finally(() => (canarioEnCurso = null))
    return canarioEnCurso
  }

  async function correrCanario(entero: boolean): Promise<PasoCanario[]> {
    cambiar((c) => (c.canario = { ...(c.canario ?? { ok: true, pasos: [] }), cuando: ahora() }))
    const pasos = [...(await canarioFlow(entero)), ...(await canarioVoz(entero))]
    cambiar((c) => (c.canario = { cuando: ahora(), entero: entero ? ahora() : c.canario?.entero, ok: pasos.every((p) => p.ok), pasos }))
    for (const servicio of ['flow', 'aistudio'] as const) {
      const malos = pasos.filter((p) => p.servicio === servicio && !p.ok && esDeLaPagina(p.detalle ?? ''))
      if (malos.length) await abrir(servicio, malos.map((p) => ({ fuente: 'canario', servicio, paso: p.paso, mensaje: p.detalle ?? 'falló', cuando: ahora() }))).catch(() => {})
    }
    return pasos
  }

  const pedir = async <T>(ruta: string, datos?: unknown): Promise<T> => {
    const r = await fetch(`${o.local}${ruta}`, datos ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(datos) } : {})
    const j = (await r.json().catch(() => ({}))) as T & { error?: string }
    if (!r.ok) throw new Error(j.error ?? `Sloth respondió ${r.status}`)
    return j
  }

  /**
   * Dónde va lo que genera el canario de punta a punta. Se borra antes: con el archivo y su `.huella` de ayer, Flow y la
   * voz lo darían por hecho sin pedir nada.
   */
  function salidaNueva(nombre: string) {
    const salida = join(o.expedientes, 'canario', nombre)
    mkdirSync(dirname(salida), { recursive: true })
    for (const r of [salida, `${salida}.huella`]) rmSync(r, { force: true })
    return salida
  }

  /** Espera un trabajo de Flow o de la voz hasta que acabe (o 8 minutos). */
  async function esperar(ruta: string, t: { id: string; estado: string; error?: string }) {
    const fin = ahora() + 8 * 60_000
    while ((t.estado === 'en-fila' || t.estado === 'generando') && ahora() < fin) t = await pedir(`${ruta}/${t.id}?esperar=50000`)
    return t
  }

  async function canarioFlow(entero: boolean): Promise<PasoCanario[]> {
    const pasos: PasoCanario[] = []
    const estado = await pedir<{ cuentas: { correo: string; descansa?: unknown }[] }>('/api/flow').catch(() => null)
    const cuenta = estado?.cuentas.find((c) => !c.descansa) ?? estado?.cuentas[0]
    if (!cuenta) return pasos
    for (const pedido of [{ tipo: 'video' }, { tipo: 'video', fotogramas: true }, { tipo: 'imagen' }]) {
      const r = await pedir<{ cuentas: { pasos: { paso: string; ok: boolean; detalle?: string }[] }[] }>('/api/flow/diagnostico', { ...pedido, correo: cuenta.correo }).catch((e: Error) => ({ cuentas: [{ pasos: [{ paso: 'diagnóstico', ok: false, detalle: e.message }] }] }))
      for (const p of r.cuentas[0]?.pasos ?? []) {
        // Ocupada o sin sesión no es de la página: no cuenta como fallo del canario.
        const ajeno = p.paso === 'libre' || (!p.ok && !esDeLaPagina(p.detalle ?? ''))
        pasos.push({ servicio: 'flow', paso: `diagnóstico de ${pedido.tipo}${pedido.fotogramas ? ' con fotogramas' : ''}: ${p.paso}`, ok: p.ok || ajeno, detalle: p.detalle })
      }
    }
    if (entero) {
      const salida = salidaNueva('flow.jpg')
      const t = await pedir<{ id: string; estado: string; error?: string }>('/api/flow/generar', { tipo: 'imagen', prompt: 'Una manzana roja sobre una mesa de madera, foto de estudio.', formato: '1:1', salida, cuenta: cuenta.correo })
        .then((t) => esperar('/api/flow/trabajos', t))
        .catch((e: Error) => ({ id: '', estado: 'error', error: e.message }))
      pasos.push({ servicio: 'flow', paso: 'imagen de punta a punta', ok: t.estado === 'lista' || !esDeLaPagina(t.error ?? ''), detalle: t.estado === 'lista' ? 'bajó' : (t.error ?? t.estado) })
    }
    return pasos
  }

  async function canarioVoz(entero: boolean): Promise<PasoCanario[]> {
    const estado = await pedir<{ cuenta: string | null; voces: { nombre: string }[] }>('/api/voz').catch(() => null)
    if (!estado?.cuenta) return []
    const r = await pedir<{ pasos: { paso: string; ok: boolean; detalle?: string }[] }>('/api/voz/diagnostico', {}).catch((e: Error) => ({ pasos: [{ paso: 'diagnóstico', ok: false, detalle: e.message }] }))
    const pasos: PasoCanario[] = r.pasos.map((p) => ({ servicio: 'aistudio', paso: `diagnóstico: ${p.paso}`, ok: p.ok || !esDeLaPagina(p.detalle ?? ''), detalle: p.detalle }))
    if (entero && pasos.every((p) => p.ok)) {
      const salida = salidaNueva('voz.wav')
      const t = await pedir<{ id: string; estado: string; error?: string }>('/api/voz/generar', { voz: estado.voces[0]?.nombre ?? 'Kore', texto: 'Hola, esto es una prueba de Sloth.', salida })
        .then((t) => esperar('/api/voz/trabajos', t))
        .catch((e: Error) => ({ id: '', estado: 'error', error: e.message }))
      pasos.push({ servicio: 'aistudio', paso: 'voz de punta a punta', ok: t.estado === 'lista' || !esDeLaPagina(t.error ?? ''), detalle: t.estado === 'lista' ? 'bajó' : (t.error ?? t.estado) })
    }
    return pasos
  }

  // ── Lo que dicen los demás ──

  /** Lee los clientes, la comunidad y WhatsApp, desde lo último leído. */
  async function leer() {
    if (!o.creador()) return
    const c = leerCompartido()
    const marca = ahora()
    if (o.nube) {
      const desde = c.leido.clientes ?? marca - 3_600_000
      const r = await o.nube(`/vigia/senales?desde=${desde}`).then((r) => (r.ok ? (r.json() as Promise<{ senales: SenalDeClientes[] }>) : null)).catch(() => null)
      if (r) {
        cambiar((c) => (c.leido.clientes = marca))
        for (const s of r.senales) deClientes({ fuente: 'clientes', servicio: s.servicio, paso: s.paso, mensaje: s.mensaje, etiqueta: s.etiqueta, version: s.version, equipos: s.equipos, veces: s.veces, cuando: s.ultima })
      }
      const desdeComunidad = c.leido.comunidad ?? marca - 3_600_000
      const feed = await o.nube('/comunidad?orden=recientes').then((r) => (r.ok ? (r.json() as Promise<{ publicaciones: { id: string; titulo: string; texto: string; creada: string; autor: { nombre: string } }[] }>) : null)).catch(() => null)
      if (feed) {
        cambiar((c) => (c.leido.comunidad = marca))
        for (const p of feed.publicaciones) {
          const cuando = Date.parse(p.creada)
          const servicio = cuando > desdeComunidad ? servicioDeQueja(`${p.titulo}\n${p.texto}`) : null
          if (servicio) senal({ fuente: 'comunidad', servicio, paso: 'reporte', mensaje: `${p.titulo}: ${p.texto}`.slice(0, 400), quien: p.autor.nombre, enlace: `comunidad/p/${p.id}`, cuando })
        }
      }
    }
    // WhatsApp abre su Edge y tarda medio minuto: cada `CADA_WHATSAPP`, no en cada vuelta.
    if (o.whatsapp?.estado().conectado && o.whatsapp.estado().grupos.length && marca - (c.leido.whatsapp ?? 0) >= CADA_WHATSAPP) {
      const desde = c.leido.whatsapp ?? marca - 3_600_000
      const mensajes = await o.whatsapp.leer(desde).catch(() => [])
      cambiar((c) => (c.leido.whatsapp = Math.max(marca, ...mensajes.map((m) => m.cuando))))
      for (const m of mensajes) {
        const servicio = servicioDeQueja(m.texto)
        if (servicio) senal({ fuente: 'whatsapp', servicio, paso: 'reporte', mensaje: m.texto.slice(0, 400), quien: m.autor, cuando: m.cuando })
      }
    }
  }

  // ── Arranque ──

  receptor = senal
  for (const s of enEspera.splice(0)) senal(s)
  if (!o.sinRelojes && !o.soloCanario) {
    relojes.push(
      setTimeout(() => {
        if (o.creador()) void canario().catch(() => {})
        relojes.push(setInterval(() => o.creador() && void canario().catch(() => {}), CADA_CANARIO).unref())
      }, PRIMER_CANARIO).unref(),
      setInterval(() => void leer().catch(() => {}), CADA_LECTURA).unref()
    )
  }

  function estado() {
    const c = leerCompartido()
    return { creador: o.creador(), canario: c.canario, hilos: c.hilos, quejas: c.quejas.slice(-10), error: c.error, whatsapp: o.whatsapp?.estado(), revisando: !!canarioEnCurso }
  }

  /** `GET /api/vigia` y `POST /api/vigia/canario` (solo el creador); `/api/vigia/whatsapp*` va a WhatsApp. */
  async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    if (!url.pathname.startsWith('/api/vigia')) return false
    if (url.pathname.startsWith('/api/vigia/whatsapp')) return o.creador() && o.whatsapp ? o.whatsapp.api(req, res, url) : (json(res, 404, { error: 'Solo en la computadora del creador.' }), true)
    if (url.pathname === '/api/vigia' && req.method === 'GET') return json(res, 200, estado()), true
    if (url.pathname === '/api/vigia/canario' && req.method === 'POST') {
      if (!o.creador()) return json(res, 403, { error: 'El canario es de la computadora del creador.' }), true
      const pasos = await canario(true)
      return json(res, 200, { ok: pasos.every((p) => p.ok), pasos, ...estado() }), true
    }
    return false
  }

  function detener() {
    for (const r of relojes) clearTimeout(r)
    if (receptor === senal) receptor = undefined
  }

  return { senal, canario, leer, estado, api, detener }
}
