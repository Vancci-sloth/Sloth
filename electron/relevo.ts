/**
 * El relevo CDP del navegador integrado (`navegador.ts`): a Playwright, que se conecta como a un Chrome con
 * `connectOverCDP`, le enseña un navegador con una sola página, la del hilo, y lo de esa página se lo pasa a su depurador.
 * Electron deja un solo cliente de depuración por página: todas las conexiones comparten el de `navegador.ts`.
 * Sale del de T3 Code (`apps/desktop/src/preview/CdpRelay.ts`, MIT).
 */

/** La página del hilo, vista desde el relevo. */
export interface PaginaDelRelevo {
  /**
   * Un comando a su depurador; con `sesion`, a uno de sus marcos o workers. `abandono` falla cuando ya nadie espera la
   * respuesta (el marco se fue, la conexión se cerró): Chromium no contesta lo que mandó a un marco que ya no está.
   */
  enviar(metodo: string, params: Record<string, unknown>, sesion?: string, abandono?: Promise<never>): Promise<unknown>
  /** Su id en CDP: Playwright lo usa para su marco principal. */
  id(): Promise<string>
  url(): string
  titulo(): string
  agente(): string
  /** Dónde guardar lo que baje el agente (`null`: que no baje nada). */
  descargas(carpeta: string | null): void
}

export interface Relevo {
  /** Un mensaje de Playwright. */
  recibir(texto: string): void
  /** Un evento del depurador de la página. */
  evento(metodo: string, params: unknown, sesion?: string): void
  /** Se cerró la conexión: lo que aún esperaba respuesta se suelta. */
  cerrar(): void
}

interface Comando {
  id: number
  method: string
  params?: Record<string, unknown>
  sessionId?: string
}

const esComando = (v: unknown): v is Comando =>
  typeof v === 'object' && v !== null && typeof (v as Comando).id === 'number' && typeof (v as Comando).method === 'string'

const CONTEXTO = 'sloth'
const SESION_PAGINA = 'sloth-pagina'
/** Lo que se contesta con un `{}`: en un navegador de una sola página no hay nada que hacer. */
const SIN_EFECTO = new Set(['Target.setDiscoverTargets', 'Browser.grantPermissions', 'Browser.resetPermissions', 'Browser.cancelDownload'])
/**
 * Lo que el agente no abre con `Page.navigate`: archivos de la computadora, páginas internas de Chromium y scripts. Las
 * páginas de las redes y la voz las abre Sloth por su lado (`navegador:ir`), no por aquí.
 */
const ESQUEMAS_BLOQUEADOS = /^(file|chrome|chrome-extension|chrome-untrusted|devtools|view-source|javascript):/i
/** Lo que una sesión de más (las de `newCDPSession`) solo recibe si lo pidió: la red y la consola, que son muchos. */
const DE_RED = new Set(['Network.requestWillBeSent', 'Network.responseReceived', 'Network.requestWillBeSentExtraInfo', 'Network.responseReceivedExtraInfo', 'Network.dataReceived', 'Network.loadingFinished', 'Network.loadingFailed'])
const DE_CONSOLA = new Set(['Runtime.consoleAPICalled'])
/** Lo que se contesta y además anuncia la página (`Target.attachedToTarget`), después de la respuesta. */
const ANUNCIO = Symbol('anuncio')

export function crearRelevo(pagina: PaginaDelRelevo, escribir: (texto: string) => void): Relevo {
  const mandar = (m: Record<string, unknown>) => escribir(JSON.stringify(m))
  // Playwright pone sus oyentes de la página al recibir su árbol de marcos (`Page.getFrameTree`), y pide lo demás
  // (`Runtime.enable`, unirse a los marcos…) en el mismo golpe. En una página a media carga, lo que eso anuncia puede
  // adelantarse al árbol, y Playwright lo pierde para siempre: esperas, clics y snapshots colgados. Hasta contestar el
  // árbol, lo demás de la página espera.
  let arranque: Promise<void> | undefined
  let arrancada = false
  let cerrado = false
  let soltarArranque = () => {}
  const acabarArranque = () => {
    arrancada = true
    soltarArranque()
  }
  let unida = false
  /** Si Playwright pidió los eventos de las descargas (`eventsEnabled`). */
  let avisarDescargas = false
  /** Las sesiones de más que pidieron la red o la consola. */
  const conRed = new Set<string>()
  const conConsola = new Set<string>()
  /** Lo que espera respuesta, con cómo soltarlo. */
  const pendientes = new Set<{ sesion?: string; soltar(e: Error): void }>()
  /** El depurador se comparte y sigue con `Runtime` puesto de una conexión anterior: se apaga una vez por conexión. */
  let runtimeApagado: Promise<unknown> | undefined
  // Las sesiones que inventa el relevo. Las de página (las de `newCDPSession` también) van todas a la única sesión real,
  // y cada una recibe sus eventos; cualquier otro id es de la página misma: un iframe o un worker.
  const sesiones = new Map<string, 'navegador' | 'pagina'>([[SESION_PAGINA, 'pagina']])
  let n = 0
  const nueva = (tipo: 'navegador' | 'pagina') => {
    const id = `sloth-${tipo}-${++n}`
    sesiones.set(id, tipo)
    return id
  }
  const info = async () => ({
    targetId: await pagina.id(),
    type: 'page',
    title: pagina.titulo(),
    url: pagina.url(),
    attached: true,
    canAccessOpener: false,
    browserContextId: CONTEXTO
  })

  async function delNavegador(c: Comando): Promise<unknown> {
    if (SIN_EFECTO.has(c.method)) return {}
    switch (c.method) {
      case 'Browser.setDownloadBehavior': {
        const carpeta = c.params?.downloadPath
        const negar = c.params?.behavior === 'deny'
        // El de `Browser` sin contexto cae en la sesión de la interfaz de Sloth: su «Descargar» se iba a la carpeta del
        // agente. El de `Page` es de esta página, y dónde queda cada archivo lo decide `will-download`.
        // La carpeta se anota antes: la voz (`server/voz`) cuenta con ella aunque el comando falle, y si Electron rechaza
        // `Page.setDownloadBehavior` («Browser context management is not supported.») no se tumba `connectOverCDP`.
        pagina.descargas(!negar && typeof carpeta === 'string' ? carpeta : null)
        avisarDescargas = c.params?.eventsEnabled === true
        return pagina.enviar('Page.setDownloadBehavior', { behavior: negar ? 'deny' : 'default' }).catch(() => ({}))
      }
      case 'Browser.getVersion':
        return { protocolVersion: '1.3', product: 'Electron', revision: '', userAgent: pagina.agente(), jsVersion: '' }
      // Las cookies del navegador son las del perfil de la página: `context.request` de Playwright las lee y las guarda así.
      case 'Storage.getCookies':
        return pagina.enviar('Network.getAllCookies', {})
      case 'Storage.setCookies':
        return pagina.enviar('Network.setCookies', { cookies: c.params?.cookies ?? [] })
      case 'Storage.clearCookies':
        return pagina.enviar('Network.clearBrowserCookies', {})
      case 'Target.getTargetInfo':
        return { targetInfo: { targetId: 'navegador', type: 'browser', title: '', url: '', attached: true, canAccessOpener: false } }
      case 'Target.getBrowserContexts':
        return { browserContextIds: [] }
      case 'Target.getTargets':
        return { targetInfos: [await info()] }
      case 'Target.attachToBrowserTarget':
        return { sessionId: nueva('navegador') }
      case 'Target.attachToTarget':
        if (c.params?.targetId !== (await pagina.id())) throw new Error('Este navegador solo tiene la página del hilo.')
        return { sessionId: nueva('pagina') }
      case 'Target.detachFromTarget': {
        const id = c.params?.sessionId
        if (typeof id === 'string' && id !== SESION_PAGINA) {
          sesiones.delete(id)
          conRed.delete(id)
          conConsola.delete(id)
        }
        return {}
      }
      case 'Target.setAutoAttach':
        if (unida) return {}
        unida = true
        return { [ANUNCIO]: { method: 'Target.attachedToTarget', params: { sessionId: SESION_PAGINA, targetInfo: await info(), waitingForDebugger: false } } }
      default:
        throw new Error(`El navegador del hilo no tiene ${c.method}: solo es una página.`)
    }
  }

  /** Un comando a la página o a un marco suyo, que deja de esperarse si el marco se va o la conexión se cierra. */
  function enviar(metodo: string, params: Record<string, unknown>, hija?: string): Promise<unknown> {
    let soltar!: (e: Error) => void
    const abandono = new Promise<never>((_, mal) => (soltar = mal))
    abandono.catch(() => {})
    const pendiente = { sesion: hija, soltar }
    pendientes.add(pendiente)
    return pagina.enviar(metodo, params, hija, abandono).finally(() => pendientes.delete(pendiente))
  }

  function deLaPagina(c: Comando): Promise<unknown> {
    const hija = sesiones.get(c.sessionId!) === 'pagina' ? undefined : c.sessionId
    const demas = hija === undefined && c.sessionId !== SESION_PAGINA ? c.sessionId : undefined
    if (demas && c.method === 'Network.enable') conRed.add(demas)
    if (demas && c.method === 'Runtime.enable') conConsola.add(demas)
    // Chromium quita los tabuladores y saltos de línea de una dirección y los espacios de sus orillas: `fi\tle:///` es
    // `file:///`. Se miran sin ellos.
    if (c.method === 'Page.navigate' && ESQUEMAS_BLOQUEADOS.test(String(c.params?.url ?? '').replace(/[\u0000- ]/g, ''))) {
      return Promise.reject(new Error(`El navegador de Sloth no abre ${String(c.params?.url).split(':')[0]}: (archivos de la computadora, páginas internas ni scripts).`))
    }
    // La página ya corre; sus marcos hijos no: Playwright se une a ellos con `waitForDebuggerOnStart`, y Chromium los
    // detiene hasta que esto les llega. Tragárselo dejaba congelados los captchas y los inicios de sesión de otro sitio.
    if (c.method === 'Runtime.runIfWaitingForDebugger' && hija === undefined) return Promise.resolve({})
    // El script vacío con que Playwright crea su mundo: un marco puede cargar entre su árbol y esta respuesta, y sin
    // `runImmediately` se quedaría sin mundo.
    if (c.sessionId === SESION_PAGINA && c.method === 'Page.addScriptToEvaluateOnNewDocument' && c.params?.source === '' && typeof c.params.worldName === 'string') {
      return enviar(c.method, { ...c.params, runImmediately: true })
    }
    // Un `Runtime.enable` repetido no vuelve a anunciar los contextos que ya hay, y Playwright los espera sin fin.
    if (c.method === 'Runtime.enable' && hija === undefined) {
      runtimeApagado ??= enviar('Runtime.disable', {}).catch(() => undefined)
      return runtimeApagado.then(() => enviar(c.method, c.params ?? {}))
    }
    return enviar(c.method, c.params ?? {}, hija)
  }

  return {
    recibir(texto) {
      let c: unknown
      try {
        c = JSON.parse(texto)
      } catch {
        return
      }
      if (!esComando(c)) return
      const ruta = c.sessionId === undefined ? {} : { sessionId: c.sessionId }
      const arranca = !arrancada && !arranque && c.sessionId === SESION_PAGINA && c.method === 'Page.getFrameTree'
      if (arranca) arranque = new Promise<void>((ok) => (soltarArranque = ok))
      const correr = () => (c.sessionId === undefined || sesiones.get(c.sessionId) === 'navegador' ? delNavegador(c) : deLaPagina(c))
      // `Inspector.enable` no espera: es con lo que Playwright se entera de que la página se cayó.
      const espera = arranque && !arrancada && !arranca && c.sessionId === SESION_PAGINA && c.method !== 'Inspector.enable' ? arranque : undefined
      const resultado = espera ? espera.then(() => (cerrado ? Promise.reject(new Error('Se cerró la conexión con el navegador del hilo.')) : correr())) : correr()
      // Cada respuesta sale cuando su comando acaba, como en Chromium: una captura lenta no detiene a las de detrás.
      resultado.then(
        (valor) => {
          const anuncio = typeof valor === 'object' && valor !== null && ANUNCIO in valor ? (valor as { [ANUNCIO]: Record<string, unknown> })[ANUNCIO] : undefined
          mandar({ id: c.id, result: anuncio ? {} : (valor ?? {}), ...ruta })
          if (arranca) acabarArranque()
          if (anuncio) mandar(anuncio)
        },
        (error: unknown) => {
          mandar({ id: c.id, error: { code: -32000, message: error instanceof Error ? error.message : String(error) }, ...ruta })
          if (arranca) acabarArranque()
        }
      )
    },
    evento(metodo, params, sesion) {
      // Un marco que se fue no contesta lo que tenía pendiente.
      if (metodo === 'Target.detachedFromTarget') {
        const ida = (params as { sessionId?: unknown } | undefined)?.sessionId
        for (const p of [...pendientes]) if (p.sesion !== undefined && p.sesion === ida) p.soltar(new Error('Ese marco de la página ya no está.'))
      }
      if (!unida) return
      // Las descargas son del navegador: Playwright las escucha en su sesión raíz. La página las anuncia como suyas.
      if (metodo.startsWith('Page.download')) metodo = metodo.replace('Page.', 'Browser.')
      if (metodo.startsWith('Browser.download')) return void (avisarDescargas && mandar({ method: metodo, params }))
      // Electron da los eventos de la página misma con la sesión vacía.
      if (sesion) return mandar({ method: metodo, params, sessionId: sesion })
      for (const [id, tipo] of sesiones) {
        if (tipo !== 'pagina') continue
        if (id !== SESION_PAGINA && ((DE_RED.has(metodo) && !conRed.has(id)) || (DE_CONSOLA.has(metodo) && !conConsola.has(id)))) continue
        mandar({ method: metodo, params, sessionId: id })
      }
    },
    cerrar() {
      cerrado = true
      for (const p of [...pendientes]) p.soltar(new Error('Se cerró la conexión con el navegador del hilo.'))
      acabarArranque()
    }
  }
}
