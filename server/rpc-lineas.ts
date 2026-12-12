import { spawn, spawnSync, type ChildProcessWithoutNullStreams } from 'node:child_process'

/**
 * Un agente que habla JSON-RPC 2.0, un mensaje por línea, por su entrada y su salida: los de ACP (Grok, Antigravity) y
 * Muse. Como `CodexRpc`, pero también contesta lo que el agente le pregunta a Sloth (`alPedir`).
 *
 * Las líneas se parten solo en `\n`: `readline` también parte en U+2028 y U+2029, que llegan dentro del texto del modelo
 * (T3 Code, `provider-pi/rpc.ts`). Lo que no es JSON (avisos del programa) va a `alTexto`.
 *
 * En Mac y Linux se lanza a la cabeza de su propio grupo de procesos (`detached`), para poder cerrar con él lo que
 * lanzó (`matarArbol`). En Windows eso lo hace `taskkill /T`.
 */
export class RpcLineas {
  readonly proc: ChildProcessWithoutNullStreams
  private siguiente = 0
  private pendientes = new Map<number, { ok(value: unknown): void; mal(error: Error): void; reloj?: ReturnType<typeof setTimeout> }>()
  private resto = ''
  /** El final de lo que escribió en stderr, para decir por qué se cerró. */
  private errores = ''
  terminado = false

  constructor(
    private nombre: string,
    command: string,
    args: string[],
    opciones: { cwd: string; env: NodeJS.ProcessEnv },
    private eventos: {
      alAvisar(method: string, params: any): void
      /** Lo que pide el agente: lo que devuelva es la respuesta; si falla, el error. */
      alPedir(method: string, params: any): unknown | Promise<unknown>
      alCerrar(error?: Error): void
      /** Una línea que no es del protocolo (Antigravity escribe ahí el enlace para iniciar sesión). */
      alTexto?(linea: string): void
    }
  ) {
    this.proc = spawn(command, args, { ...opciones, windowsHide: true, stdio: 'pipe', detached: process.platform !== 'win32' })
    enGrupo(this.proc)
    this.proc.stdout.setEncoding('utf8')
    this.proc.stdout.on('data', (d: string) => this.leer(d))
    // Lo último que escribió, si no acabó en salto de línea: sin esto se perdía su respuesta de justo antes de salir.
    this.proc.stdout.on('end', () => {
      const ultima = this.resto
      this.resto = ''
      this.linea(ultima)
    })
    this.proc.stderr.setEncoding('utf8')
    // Por líneas enteras: una que llega en dos trozos (el enlace de inicio de sesión, largo) se partía en dos.
    let restoErr = ''
    this.proc.stderr.on('data', (d: string) => {
      this.errores = (this.errores + d).slice(-4000)
      const lineas = (restoErr + d).split('\n')
      restoErr = lineas.pop()!.slice(-64 * 1024)
      for (const linea of lineas) if (linea.trim()) this.eventos.alTexto?.(linea.trim())
    })
    this.proc.stderr.on('end', () => restoErr.trim() && this.eventos.alTexto?.(restoErr.trim()))
    this.proc.on('error', (e) => this.finalizar(e))
    // Se cierra en 'close', no en 'exit': 'exit' puede llegar antes de leer todo stdout, y la respuesta que el agente
    // escribió justo antes de salir se perdía. Si un nieto hereda la salida y la deja abierta, 'close' no llega: se
    // cierra igual un momento después de 'exit'.
    const cerrado = (code: number | null) => this.finalizar(new Error(`${this.nombre} se cerró (código ${code})${this.ultimoError()}.`), false)
    this.proc.on('exit', (code) => setTimeout(() => cerrado(code), 2000).unref())
    this.proc.on('close', (code) => cerrado(code))
    // No poder escribirle (EPIPE) casi siempre es que ya murió: se espera un momento a saber cómo, que dice más que
    // «write EPIPE» (T3 Code).
    this.proc.stdin.on('error', (e) => {
      setTimeout(() => (this.proc.exitCode !== null || this.proc.signalCode !== null ? cerrado(this.proc.exitCode) : this.finalizar(e)), 250).unref()
    })
  }

  /** La última línea de stderr, para el mensaje de error. */
  private ultimoError() {
    const linea = this.errores.trim().split('\n').pop()?.trim()
    return linea ? `: ${linea.slice(0, 300)}` : ''
  }

  private leer(trozo: string) {
    // El salto se busca solo en lo nuevo: una línea larga que llega en muchos trozos no se recorre entera con cada uno.
    let desde = this.resto.length
    this.resto += trozo
    let inicio = 0
    let i
    while ((i = this.resto.indexOf('\n', desde)) >= 0) {
      this.linea(this.resto.slice(inicio, i))
      inicio = desde = i + 1
    }
    if (inicio) this.resto = this.resto.slice(inicio)
  }

  private linea(cruda: string) {
    const linea = cruda.replace(/\r$/, '')
    if (!linea.trim() || this.terminado) return
    let m: { id?: number | string; method?: string; params?: unknown; result?: unknown; error?: { code?: number; message: string; data?: unknown } }
    try {
      m = JSON.parse(linea)
    } catch {
      return void this.eventos.alTexto?.(linea.trim())
    }
    if (m.method && m.id !== undefined) void this.contestar(m.id, m.method, m.params)
    else if (m.method) this.eventos.alAvisar(m.method, m.params)
    else if (typeof m.id === 'number') {
      const p = this.pendientes.get(m.id)
      if (!p) return
      clearTimeout(p.reloj)
      this.pendientes.delete(m.id)
      if (m.error) p.mal(Object.assign(new Error(m.error.message + (typeof m.error.data === 'string' ? ` (${m.error.data})` : '')), { code: m.error.code }))
      else p.ok(m.result)
    }
  }

  private async contestar(id: number | string, method: string, params: unknown) {
    try {
      this.escribir({ jsonrpc: '2.0', id, result: (await this.eventos.alPedir(method, params)) ?? null })
    } catch (e) {
      this.escribir({ jsonrpc: '2.0', id, error: { code: -32601, message: e instanceof Error ? e.message : String(e) } })
    }
  }

  private escribir(m: unknown) {
    if (!this.terminado) this.proc.stdin.write(JSON.stringify(m) + '\n')
  }

  /** Sin `espera` (o con 0), espera lo que tarde: un turno puede durar horas. */
  request<T = any>(method: string, params: unknown = {}, espera = 60_000): Promise<T> {
    if (this.terminado) return Promise.reject(new Error(`${this.nombre} ya está cerrado.`))
    const id = ++this.siguiente
    return new Promise<T>((ok, mal) => {
      const reloj = espera
        ? setTimeout(() => {
            this.pendientes.delete(id)
            mal(new Error(`${this.nombre} no contestó a tiempo (${method}).`))
          }, espera)
        : undefined
      this.pendientes.set(id, { ok: (value) => ok(value as T), mal, reloj })
      this.escribir({ jsonrpc: '2.0', id, method, params })
    })
  }

  notify(method: string, params: unknown = {}) {
    this.escribir({ jsonrpc: '2.0', method, params })
  }

  /**
   * Cierra el agente y lo que lanzó (sus MCP, sus comandos). `esperar`, al salir Sloth: lo que se lanza sin esperar no
   * alcanza a terminar el árbol y deja vivos a sus hijos.
   */
  close(esperar = false) {
    this.finalizar(undefined, true, esperar)
  }
  private finalizar(error?: Error, matar = true, esperar = false) {
    if (this.terminado) return
    this.terminado = true
    for (const p of this.pendientes.values()) {
      clearTimeout(p.reloj)
      p.mal(error ?? new Error(`Se cerró ${this.nombre}.`))
    }
    this.pendientes.clear()
    if (matar) matarArbol(this.proc, esperar)
    this.eventos.alCerrar(error)
  }
}

/** Los agentes vivos que van a la cabeza de su propio grupo (Mac y Linux), por su pid. */
const grupos = new Set<number>()

/**
 * Apunta un proceso lanzado `detached` para cerrarlo al salir Sloth. Al quitar la app, la señal va al grupo del servidor
 * (`detener` en `electron/main.ts`) y un agente con grupo propio no la recibe: seguiría trabajando y gastando con la
 * app cerrada. Con la primera se ponen los avisos: al salir, o al llegar la señal, se termina cada grupo.
 */
export function enGrupo(proc: { pid?: number; once(evento: 'exit', f: () => void): unknown }) {
  if (process.platform === 'win32' || !proc.pid) return
  const pid = proc.pid
  if (!grupos.size && !avisado) {
    avisado = true
    process.once('exit', cerrarGrupos)
    // Sin esto la señal mata al servidor sin pasar por `exit`. El código es el de costumbre: 128 más el número de la señal.
    for (const [senal, numero] of [['SIGHUP', 1], ['SIGINT', 2], ['SIGTERM', 15]] as const) process.once(senal, () => process.exit(128 + numero))
  }
  grupos.add(pid)
  proc.once('exit', () => grupos.delete(pid))
}
let avisado = false

function cerrarGrupos() {
  for (const pid of grupos) {
    try {
      process.kill(-pid, 'SIGTERM')
    } catch {
      // Ya había salido.
    }
  }
}

/**
 * kill() deja vivos los MCP y los comandos hijos: se termina el árbol entero. En Windows, con `taskkill /T`. En Mac y
 * Linux la señal va al grupo del proceso, si es la cabeza de uno (los de `RpcLineas`, lanzados `detached`); si no lo es,
 * ese grupo no existe y va solo a él.
 */
export function matarArbol(proc: { pid?: number; exitCode: number | null; signalCode: NodeJS.Signals | null; kill(): boolean }, esperar = false) {
  if (proc.exitCode !== null || proc.signalCode !== null) return
  // Sin pid (no llegó a arrancar) no hay árbol que buscar: kill() basta y no hace daño.
  if (!proc.pid) return void proc.kill()
  if (process.platform !== 'win32') {
    try {
      process.kill(-proc.pid, 'SIGTERM')
    } catch {
      proc.kill()
    }
    return
  }
  const args = ['/PID', String(proc.pid), '/T', '/F']
  if (esperar) spawnSync('taskkill', args, { windowsHide: true, stdio: 'ignore', timeout: 5000 })
  else spawn('taskkill', args, { windowsHide: true, stdio: 'ignore' }).on('error', () => proc.kill())
}
