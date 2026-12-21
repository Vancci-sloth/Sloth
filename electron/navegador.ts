/**
 * El navegador integrado, como el de T3 Code: una página por hilo dentro de la ventana de Sloth, que la interfaz pone a
 * la derecha del chat (o en el centro del estudio) con el botón del globo (`web/src/Navegador.tsx`). La usan tú y el
 * agente a la vez: Playwright MCP (`server/navegador-agente.ts`) se conecta a la del hilo por el relevo CDP de aquí
 * (`relevo.ts`), y lo que abre se ve sin otra ventana. Las pestañas de más son tuyas: páginas como cualquier otra, con
 * `hilo` `<hilo>~<n>`, a las que el agente no entra.
 *
 * Una página puede tener un tamaño fijo (`PantallaNavegador`): la emula Chromium y se dibuja encogida a su caja. Como T3
 * Code, pero T3 usa `<webview>` y lo encoge con CSS; aquí la vista es nativa y lo hace `enableDeviceEmulation`.
 *
 * Las páginas son de este proceso, no de la interfaz: siguen vivas si la interfaz se recarga o miras otro hilo, y el
 * agente las usa aunque no se vean. Escondida, Chromium la frena como a una pestaña de fondo (de un tercio de núcleo a casi
 * nada con una que corre timers), aunque el agente siga conectado: solo se despierta mientras una operación suya está en
 * curso, y unos segundos después (`actividad-navegador.ts`). Las de las redes y la voz nunca: trabajan escondidas. Una que
 * nadie ve ni usa en `OCIOSA` se cierra; al volver a verla, o si vuelve el agente, se abre en su última dirección. Todas comparten un perfil aparte del de la interfaz (`persist:navegador`): lo que inicies en una lo
 * tiene el agente en todas. La de las redes (`NAVEGADOR_REDES`), donde Sloth publica en TikTok, va con el suyo
 * (`persist:redes`): la sesión con la que publicas no la tiene ningún agente. Cada cuenta más de TikTok tiene su página
 * (`redes-<id>`, `paginaRedes`) con su propio perfil (`persist:redes-<id>`): las sesiones de dos cuentas no se mezclan. La de la voz (`NAVEGADOR_VOZ`), donde Sloth
 * genera las voces en AI Studio con tu cuenta de Google (`server/voz/`), también (`persist:voz`).
 *
 * A los sitios se presentan como el Chrome que llevan dentro (`identidad-navegador.ts`). Lo que baja el agente va a la
 * carpeta que pidió su Playwright, solo mientras está conectado; lo tuyo, donde elijas (con él conectado va a esa carpeta y
 * además a tus Descargas).
 *
 * El relevo escucha en 127.0.0.1, con un secreto en la ruta, y anota dónde en `data/navegador-integrado.json` (con el
 * pid de este proceso, para que el servidor sepa si sigue vivo). La próxima vez repite puerto y secreto: el agente de un
 * hilo que siguió abierto vuelve a encontrarlo.
 *
 * Desde la web (ADR 0025) no hay vista nativa: el mismo servidor del relevo da por HTTP (`remoto`) cómo van las páginas,
 * una captura de la de un hilo y lo que se le hace (ir, atrás, un clic, la rueda, el teclado), y el servidor de Sloth lo
 * pasa a la web (`server/navegador-remoto.ts`).
 */
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { copyFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join } from 'node:path'
import { app, ipcMain, Menu, session, shell, WebContentsView, type BrowserWindow, type Session, type WebContents } from 'electron'
import { WebSocketServer, type WebSocket } from 'ws'
import { guardar } from '../server/disco.ts'
import type { Remitente } from './seguridad.ts'
import { crearRelevo, type Relevo } from './relevo.ts'
import { actividadNavegador } from './actividad-navegador.ts'
import { audioNavegador } from './audio-navegador.ts'
import { agenteChrome, cabecerasConMarcas, marcasChrome } from './identidad-navegador.ts'
import { type EnGoogle, vigilarGoogle } from './google.ts'
import { type AccionNavegador, type EntradaNavegador, type EstadoNavegador, NAVEGADOR_REDES, NAVEGADOR_VOZ, type PantallaNavegador } from '../shared/types.ts'
import { entradaCdp } from '../shared/entrada-cdp.ts'

const PARTICION = 'persist:navegador'
const PARTICION_REDES = 'persist:redes'
const PARTICION_VOZ = 'persist:voz'
/** Las páginas con su propio perfil: el de las demás lo comparten los agentes. */
const PERFILES = new Map<string, string>([
  [NAVEGADOR_REDES, PARTICION_REDES],
  [NAVEGADOR_VOZ, PARTICION_VOZ]
])
/** El perfil propio de una página, si lo tiene: también el de cada cuenta más de las redes (`redes-<id>`). */
const perfilPropio = (hilo: string) => PERFILES.get(hilo) ?? (/^redes-[a-z0-9]{1,24}$/.test(hilo) ? `persist:${hilo}` : undefined)
const conPerfil = (hilo: string) => !!perfilPropio(hilo)
/** Si Chromium puede frenar una página cuando no se ve y nadie la usa. */
const frenable = (hilo: string) => !conPerfil(hilo)
/** Lo que espera una página que nadie ve ni usa antes de cerrarse. */
const OCIOSA = 20 * 60_000
/** --bg de web/src/styles.css: lo que se ve mientras la página pinta. */
const FONDO = '#0f0e0c'
/** Lo más que una conexión del agente espera a que una página a media carga tenga documento. */
const TOPE_CARGA = 5000
/** Lo más que se espera a que una página conteste antes de darla por colgada (`soltarColgada`). */
const SONDA = 3000
/** Una captura del agente sin contestar: cada cuánto se empuja a la página a pintar, de menos a más. */
const EMPUJE = [250, 2000]
/** Después de algo que hizo el agente en la página, lo que baje en este rato es suyo y no tuyo. */
const RATO_DEL_AGENTE = 5000
/** Lo que hace el agente en la página (no lo que Playwright manda por su cuenta). */
const DEL_AGENTE = /^(?:Input\.|Page\.navigate$|Runtime\.(?:evaluate|callFunctionOn)$)/
/** Los escalones del zoom de una página. */
const ZOOMS = [0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 2]

type Caja = { x: number; y: number; width: number; height: number }

interface Hoja {
  hilo: string
  vista: WebContentsView
  /** Las conexiones del agente, cada una con su relevo. */
  conexiones: Map<WebSocket, Relevo>
  actividad: ReturnType<typeof actividadNavegador>
  /** Solo suena la que se ve; `silenciar` es la preferencia de quien la mira. */
  audio: ReturnType<typeof audioNavegador>
  /** La última vez que se vio o se usó. */
  usada: number
  /** El navegador donde estás entrando con Google (`google.ts`), mientras tanto. */
  google?: string
  /** Por qué no abrió la última dirección, y cuál fue. */
  error?: string
  fallida?: string
  /** El icono de su sitio. */
  icono?: string
  /** Su zoom, que Chromium olvida al cambiar de sitio. */
  zoom: number
  /** Lo que se encoge: los clics del agente llegan en píxeles de la página. */
  escala: number
  /** La pantalla que tiene puesta, para no repetirla. */
  emulada: string
  /** Cuándo se cayó su proceso, para volver a abrirla sin insistir de más. */
  caidas: number[]
  /** Lo que baja el agente: dónde, y el nombre que le puso Chromium a la descarga en curso. */
  descargas: string | null
  guid: string | null
  /** La última vez que el agente hizo algo en ella. */
  agenteEn: number
  /** Se tumbó su proceso a propósito, para salir de una página colgada: no se vuelve a abrir sola. */
  tumbada?: boolean
  /** La carga que se le pidió ya arrancó (`llevar`). */
  llevada: Promise<unknown>
  /** Su id en CDP: no cambia mientras viva. */
  id?: Promise<string>
  /** Ya cargó su primera página: antes, Chromium no tiene en qué depurarla. */
  lista: Promise<unknown>
}

const hojas = new Map<string, Hoja>()
/** La última dirección de cada hilo, para volver a ella si su página se cerró por ociosa. */
const ultimas = new Map<string, string>()
let ventana: BrowserWindow | undefined
/** El hilo que se ve, dónde y con qué tamaño fijo, si tiene. */
let vista: { hilo: string; caja: Caja; pantalla: PantallaNavegador | null } | null = null
/**
 * El tamaño de una página que no se ve: el del panel la última vez, en píxeles de la ventana. Sin tamaño mediría 0×0, y
 * el agente no podría pulsar nada en ella.
 */
let medida = { width: 1280, height: 800 }
/** Donde va lo de Sloth (`data/`). */
let carpeta = ''
/** Las ventanas que abrió una página (las de OAuth), por su contenido. */
const ventanasDeGoogle = new WeakMap<WebContents, BrowserWindow>()

/**
 * Mientras entras con Google en Edge, la página del hilo se esconde y la interfaz lo explica; la ventana de un «Entrar
 * con Google» (OAuth), también. Al entrar, vuelven a la dirección de Google que pedían.
 */
const enGoogle: EnGoogle = {
  esperar(wc, navegador) {
    const h = [...hojas.values()].find((x) => x.vista.webContents === wc)
    if (!h) return ventanasDeGoogle.get(wc)?.hide()
    h.google = navegador
    avisar(h)
  },
  listo(wc, url, error) {
    const h = [...hojas.values()].find((x) => x.vista.webContents === wc)
    if (!h) {
      if (error) return wc.close()
      ventanasDeGoogle.get(wc)?.show()
      return void wc.loadURL(url).catch(() => {})
    }
    h.google = undefined
    if (error) {
      h.error = `${error} · ${url}`
      h.fallida = url
      return avisar(h)
    }
    llevar(h, url)
  }
}

/**
 * Lo de la ventana que la web también pide por el relevo (`/<secreto>/ventana/…`, `server/navegador-remoto.ts`): la
 * versión nueva de Sloth y ponerla. En la nube (ADR 0026) nadie ve la ventana, y es lo único que la sabe.
 */
export interface DeLaVentana {
  actualizacion: () => Promise<unknown>
  actualizar: () => unknown
}
let deLaVentana: DeLaVentana | undefined

/**
 * Pone el navegador: lo que pide la interfaz, el perfil de las páginas y el relevo para el agente. `deSloth` dice si un
 * mensaje IPC es de la interfaz de Sloth (`seguridad.ts`): lo de cualquier otra página se ignora.
 */
export function iniciarNavegador(appDir: string, ventana?: DeLaVentana, deSloth: (e: Remitente) => boolean = () => true) {
  carpeta = appDir
  deLaVentana = ventana
  // Los workers de una página leen el User-Agent de toda la app, no el de su sesión: si no coincide con el de la página,
  // Cloudflare Turnstile falla (600010). Va en el de la app, y la interfaz de Sloth se queda con el suyo de siempre.
  const nativo = app.userAgentFallback
  const chrome = agenteChrome(nativo, process.versions.chrome ?? '')
  if (chrome !== nativo) {
    session.defaultSession.setUserAgent(nativo)
    app.userAgentFallback = chrome
  }
  for (const p of [PARTICION, PARTICION_REDES, PARTICION_VOZ]) prepararPerfil(session.fromPartition(p), chrome)

  ipcMain.on('navegador:ver', (e, hilo: string | null, caja?: Caja, pantalla?: PantallaNavegador | null) => deSloth(e) && ver(hilo, caja, pantalla))
  ipcMain.on('navegador:ir', (e, hilo: string, url: string) => {
    if (!deSloth(e) || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return
    llevar(hojas.get(hilo) ?? abrir(hilo), url)
  })
  ipcMain.on('navegador:hacer', (e, hilo: string, accion: AccionNavegador) => deSloth(e) && hacer(hilo, accion))
  ipcMain.on('navegador:buscar', (e, hilo: string, texto: string, adelante?: boolean, seguir?: boolean) => deSloth(e) && buscar(hilo, texto, adelante !== false, seguir === true))
  ipcMain.handle('navegador:estados', (e) => (deSloth(e) ? [...hojas.values()].map(estado) : []))
  setInterval(() => {
    for (const h of hojas.values()) if (vista?.hilo !== h.hilo && !h.conexiones.size && !h.actividad.ocupada() && Date.now() - h.usada > OCIOSA) cerrar(h)
  }, 60_000).unref()

  mkdirSync(join(appDir, 'data'), { recursive: true })
  relevar(join(appDir, 'data', 'navegador-integrado.json'))
}

/** Un perfil de las páginas: cómo se presenta a los sitios, qué permisos da y dónde van las descargas. */
function prepararPerfil(perfil: Session, agente: string) {
  // Sin «Electron» ni el nombre de la app: algunos sitios no dejan entrar a un navegador que no conocen.
  perfil.setUserAgent(agente)
  // Al abrir una página o un marco, las mismas marcas que el motor ya manda en sus `fetch` (`identidad-navegador.ts`).
  const marcas = marcasChrome(process.versions.chrome ?? '', process.platform)
  perfil.webRequest.onBeforeSendHeaders({ urls: ['http://*/*', 'https://*/*'] }, (d, seguir) => {
    const cabeceras = cabecerasConMarcas(d, marcas)
    seguir(cabeceras ? { requestHeaders: cabeceras } : {})
  })
  // Ningún permiso que pida una página (cámara, ubicación, avisos), salvo copiar, la pantalla completa, atrapar el ratón
  // (visores 3D, juegos) y esta computadora (`loopback-network`: ya se podía, pero hay páginas que antes preguntan).
  const permitidos = new Set(['clipboard-sanitized-write', 'fullscreen', 'pointerLock', 'loopback-network'])
  perfil.setPermissionRequestHandler((_wc, permiso, responder) => responder(permitidos.has(permiso)))
  perfil.setPermissionCheckHandler((_wc, permiso) => permitidos.has(permiso))
  // Lo que pidió bajar el agente va a la carpeta que dijo, con el nombre que espera Playwright (el `guid` de CDP); lo
  // tuyo, donde elijas. Lo que baja un marco de otro proceso (el WAV de AI Studio, de un `blob:null`) no avisa por CDP:
  // va con su nombre.
  perfil.on('will-download', (_e, item, wc) => {
    const h = [...hojas.values()].find((x) => x.vista.webContents === wc)
    if (h?.descargas) item.setSavePath(join(h.descargas, h.guid ?? `${Date.now()}-${item.getFilename().replace(/[^\w.-]+/g, '-')}`))
    // Con el agente conectado todo va a su carpeta, también lo que bajas tú en la página que ves: eso además se copia a
    // tus Descargas, o no lo encontrarías.
    if (h?.descargas && frenable(h.hilo) && vista?.hilo === h.hilo && Date.now() - h.agenteEn > RATO_DEL_AGENTE) {
      item.once('done', (_d, como) => como === 'completed' && void copiarADescargas(item.getSavePath(), item.getFilename()))
    }
    if (h) h.guid = null
    if (h) {
      const terminada = new Promise<void>((ok) => item.once('done', () => ok()))
      void h.actividad.usar(() => terminada)
    }
  })
}

/** Copia a Descargas, con su nombre (o `nombre (2).ext` si ya hay uno), lo que bajaste con el agente conectado. */
async function copiarADescargas(archivo: string, nombre: string) {
  const limpio = nombre.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-') || 'descarga'
  const ext = extname(limpio)
  const base = limpio.slice(0, limpio.length - ext.length)
  let destino = join(app.getPath('downloads'), limpio)
  for (let n = 2; existsSync(destino) && n < 100; n++) destino = join(app.getPath('downloads'), `${base} (${n})${ext}`)
  await copyFile(archivo, destino).catch((e) => console.error('No se pudo copiar la descarga a Descargas:', e instanceof Error ? e.message : e))
}

/** La ventana de Sloth, cada vez que se abre: las páginas van dentro de ella. */
export function ventanaDelNavegador(v: BrowserWindow) {
  ventana = v
  for (const h of hojas.values()) v.contentView.addChildView(h.vista)
  // Si la interfaz se recarga, vuelve a decir qué hilo se ve; mientras tanto, nada tapa su arranque.
  v.webContents.on('did-start-navigation', (d) => d.isMainFrame && !d.isSameDocument && ver(null))
  const recolocar = () => {
    for (const h of hojas.values()) colocar(h)
  }
  v.on('show', recolocar)
  v.on('hide', recolocar)
  v.on('minimize', recolocar)
  v.on('restore', recolocar)
  v.on('closed', () => {
    if (ventana === v) ventana = undefined
    vista = null
    for (const h of hojas.values()) h.audio.ver(false)
  })
}

/** Una página nueva para un hilo, en blanco y escondida. */
function abrir(hilo: string): Hoja {
  const partition = perfilPropio(hilo) ?? PARTICION
  const v = new WebContentsView({ webPreferences: { partition, sandbox: true, backgroundThrottling: frenable(hilo) } })
  v.setBackgroundColor(FONDO)
  v.setVisible(false)
  v.setBounds({ x: 0, y: 0, ...medida })
  const wc = v.webContents
  const actividad = actividadNavegador(async (ahorro) => {
    if (wc.isDestroyed()) return
    wc.setBackgroundThrottling(frenable(hilo) && ahorro)
    if (wc.debugger.isAttached()) await wc.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: !ahorro })
  })
  // Solo suena la página que se ve: una escondida (otro hilo, el panel cerrado, Sloth minimizada) se calla y, al volver,
  // respeta el silencio que le pusiste. La de las redes publica escondida y la de la voz genera: esas nunca suenan.
  const audio = audioNavegador((si) => { if (!wc.isDestroyed()) wc.setAudioMuted(si) }, conPerfil(hilo))
  // Google no deja entrar dentro de la app: se entra en Edge (`google.ts`). Las redes y la voz lo hacen a su manera.
  if (!conPerfil(hilo)) {
    vigilarGoogle(wc.session, carpeta, wc, enGoogle)
    wc.on('did-create-window', (w) => {
      ventanasDeGoogle.set(w.webContents, w)
      vigilarGoogle(wc.session, carpeta, w.webContents, enGoogle)
    })
  }
  // Lista en cuanto navega por primera vez (ya tiene proceso), aunque lo que carga tarde.
  const lista = new Promise<void>((r) => {
    wc.once('did-navigate', () => r())
    wc.once('did-stop-loading', () => r())
  })
  const h: Hoja = { hilo, vista: v, conexiones: new Map(), actividad, audio, usada: Date.now(), zoom: 1, escala: 1, emulada: '', caidas: [], descargas: null, guid: null, agenteEn: 0, llevada: lista, lista }
  hojas.set(hilo, h)
  void wc.loadURL('about:blank')
  wc.setWindowOpenHandler(({ url, disposition, postBody }) => {
    // Una ventana en blanco se niega sin navegar: quien la pide (MSAL) tiene otro camino, y sobre la misma página lo perdería.
    if (!/^https?:\/\//i.test(url)) return { action: 'deny' }
    // Lo que usan las redes, la voz y el agente es una sola página: lo que abriría otra se abre en ella, o el agente lo
    // perdería, y una pestaña ya no tendría el perfil de esa página.
    if (!conPerfil(hilo) && !h.conexiones.size) {
      // Los inicios de sesión con ventana (OAuth) necesitan que esta siga viva y conectada a la suya.
      if (disposition === 'new-window')
        return { action: 'allow', overrideBrowserWindowOptions: { parent: ventana, width: 520, height: 680, autoHideMenuBar: true, backgroundColor: FONDO } }
      if (!postBody && (disposition === 'foreground-tab' || disposition === 'background-tab')) {
        ventana?.webContents.send('navegador:pestana', hilo, url)
        return { action: 'deny' }
      }
    }
    // Un formulario con `target=_blank` (un pago, 3DS, una exportación) llega con su cuerpo: sin él abriría un error.
    llevar(h, url, postBody ? { postData: postBody.data, extraHeaders: `content-type: ${postBody.contentType}${postBody.boundary ? `; boundary=${postBody.boundary}` : ''}` } : undefined)
    return { action: 'deny' }
  })
  // El «¿Salir del sitio?» de una página: la ventana no lo enseña, y sin esto cancelaría cada navegación (la del agente,
  // la de las redes y la tuya). Se sale sin preguntar.
  wc.on('will-prevent-unload', (e) => e.preventDefault())
  // Con el foco en la página, Ctrl+R (Cmd+R en Mac) es suyo: el menú de Sloth recargaría la interfaz. Ctrl+L lleva a su
  // barra de direcciones y Ctrl+F busca en ella (`web/src/Navegador.tsx`). En Mac, Ctrl+tecla es de la página.
  wc.on('before-input-event', (e, t) => {
    const atajo = teclaDelPanel(t, process.platform)
    if (!atajo) return
    e.preventDefault()
    if (atajo === 'recargar') return void soltarColgada(h).then(() => wc.isDestroyed() || wc.reload())
    if (atajo === 'recargarTodo') return void soltarColgada(h).then(() => wc.isDestroyed() || wc.reloadIgnoringCache())
    if (!ventana || ventana.isDestroyed()) return
    ventana.webContents.focus()
    ventana.webContents.send('navegador:tecla', hilo, atajo)
  })
  // Cuántas veces está lo buscado, para la fila de buscar.
  wc.on('found-in-page', (_e, r) => r.finalUpdate && ventana && !ventana.isDestroyed() && ventana.webContents.send('navegador:hallados', hilo, r.activeMatchOrdinal, r.matches))
  wc.on('did-start-navigation', (d) => {
    if (!d.isMainFrame || d.isSameDocument) return
    h.error = h.fallida = undefined
    avisar(h)
  })
  wc.on('did-fail-load', (_e, codigo, descripcion, url, principal) => {
    // -3 es una carga que otra cortó: no es un error.
    if (!principal || codigo === -3) return
    h.error = `${descripcion || `Error ${codigo}`} · ${url}`
    h.fallida = url
    avisar(h)
  })
  wc.on('did-stop-loading', () => avisar(h))
  wc.on('did-navigate', () => {
    // Cambiar de sitio estrena proceso: sin esto perdería su tamaño y su zoom.
    h.emulada = ''
    h.tumbada = false
    h.actividad.refrescar()
    if (h.zoom !== 1) wc.setZoomFactor(h.zoom)
    h.icono = undefined
    avisar(h)
  })
  wc.on('did-navigate-in-page', () => avisar(h))
  wc.on('page-title-updated', () => avisar(h))
  wc.on('page-favicon-updated', (_e, iconos) => {
    h.icono = iconos[0]
    avisar(h)
  })
  // Se cayó su proceso: se vuelve a abrir, cada vez más despacio. Si cae una y otra vez, se avisa y no se insiste.
  wc.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit') return
    if (h.tumbada) return void (h.tumbada = false)
    h.caidas = [...h.caidas.filter((t) => Date.now() - t < 30_000), Date.now()]
    h.emulada = ''
    if (h.caidas.length <= 3) setTimeout(() => wc.isDestroyed() || wc.reload(), 250 * 2 ** h.caidas.length)
    else {
      h.error = `La página se cerró varias veces seguidas · ${wc.getURL()}`
      h.fallida = wc.getURL()
      avisar(h)
    }
  })
  wc.debugger.on('message', (_e, metodo, params, sesion) => {
    if (metodo === 'Page.downloadWillBegin' || metodo === 'Browser.downloadWillBegin') h.guid = typeof params?.guid === 'string' ? params.guid : null
    for (const relevo of h.conexiones.values()) relevo.evento(metodo, params, sesion || undefined)
  })
  // Se soltó el depurador (se cerró la página o se cayó): el agente se entera al cortarse su conexión.
  wc.debugger.on('detach', () => {
    for (const ws of h.conexiones.keys()) ws.close()
  })
  // Si aun así se cerró, la siguiente vez que se pida nace otra.
  wc.once('destroyed', () => {
    actividad.cerrar()
    if (hojas.get(hilo) !== h) return
    hojas.delete(hilo)
    for (const ws of h.conexiones.keys()) ws.close()
    ventana?.contentView.removeChildView(v)
  })
  ventana?.contentView.addChildView(v)
  return h
}

/**
 * Lleva una página a una dirección. Espera a que esté lista: en una recién nacida, su `about:blank` ganaba a esta carga y
 * la página se quedaba en blanco. El error llega por did-fail-load.
 */
function llevar(h: Hoja, url: string, opciones?: Electron.LoadURLOptions) {
  const wc = h.vista.webContents
  h.llevada = h.lista
    .then(() => soltarColgada(h))
    .then(
      () =>
        new Promise<void>((arranco) => {
          if (wc.isDestroyed()) return arranco()
          void h.actividad
            .usar(() => {
              const carga = wc.loadURL(url, opciones)
              arranco()
              return carga
            })
            .catch(() => {})
            .finally(arranco)
        })
    )
    .catch(() => {})
}

/**
 * Antes de sacar una página de donde está (ir a otra, atrás, recargar): si un script suyo no cede, la navegación al
 * mismo sitio reusa su proceso y nunca llega, ni con la barra ni recargando. Se tumba el proceso y la navegación
 * estrena otro. Solo en las páginas de los hilos y sin el agente: él sale por su lado, y con él un diálogo de la página
 * tampoco contesta.
 */
async function soltarColgada(h: Hoja) {
  const wc = h.vista.webContents
  if (wc.isDestroyed() || h.conexiones.size || !frenable(h.hilo) || wc.isCrashed() || wc.isLoadingMainFrame() || !/^https?:/i.test(wc.getURL())) return
  let reloj: ReturnType<typeof setTimeout> | undefined
  const contesto = await Promise.race([
    wc.executeJavaScript('0').then(() => true, () => true),
    new Promise<false>((r) => (reloj = setTimeout(() => r(false), SONDA)))
  ])
  clearTimeout(reloj)
  if (contesto || wc.isDestroyed() || wc.isCrashed()) return
  h.tumbada = true
  wc.forcefullyCrashRenderer()
}

/** Espera, sin pasar de `TOPE_CARGA`, a que la página que está cargando tenga documento. */
async function asentada(h: Hoja) {
  await h.lista
  await h.llevada
  const wc = h.vista.webContents
  if (wc.isDestroyed() || !wc.isLoadingMainFrame()) return
  await new Promise<void>((ok) => {
    const fin = () => {
      clearTimeout(reloj)
      wc.off('dom-ready', fin)
      wc.off('did-stop-loading', fin)
      wc.off('destroyed', fin)
      ok()
    }
    const reloj = setTimeout(fin, TOPE_CARGA)
    wc.once('dom-ready', fin)
    wc.once('did-stop-loading', fin)
    wc.once('destroyed', fin)
  })
}

/** El atajo del panel que es esa tecla con el foco en la página, si lo es. En Mac manda Cmd: Ctrl+tecla es de la página. */
export function teclaDelPanel(t: { type: string; key: string; control: boolean; meta: boolean; alt: boolean; shift: boolean }, sistema: NodeJS.Platform): 'recargar' | 'recargarTodo' | 'direccion' | 'buscar' | null {
  if (t.type !== 'keyDown' || t.alt || !(sistema === 'darwin' ? t.meta && !t.control : t.control && !t.meta)) return null
  const tecla = t.key.toLowerCase()
  if (tecla === 'r') return t.shift ? 'recargarTodo' : 'recargar'
  if (t.shift) return null
  return tecla === 'l' ? 'direccion' : tecla === 'f' ? 'buscar' : null
}

/** Cierra la página de un hilo, que vuelve a su última dirección la próxima vez que se vea. */
function cerrar(h: Hoja) {
  h.actividad.cerrar()
  hojas.delete(h.hilo)
  for (const ws of h.conexiones.keys()) ws.close()
  ventana?.contentView.removeChildView(h.vista)
  h.vista.webContents.close()
}

function estado(h: Hoja): EstadoNavegador {
  const wc = h.vista.webContents
  const url = wc.getURL()
  return {
    hilo: h.hilo,
    url: url === 'about:blank' ? '' : url,
    titulo: url === 'about:blank' ? '' : wc.getTitle(),
    cargando: wc.isLoading(),
    atras: wc.navigationHistory.canGoBack(),
    adelante: wc.navigationHistory.canGoForward(),
    agente: h.conexiones.size > 0,
    zoom: h.zoom,
    silenciado: h.audio.silenciado,
    ...(h.icono ? { icono: h.icono } : {}),
    ...(h.google ? { google: h.google } : {}),
    ...(h.error ? { error: h.error } : {})
  }
}

const mandar = (e: EstadoNavegador) => ventana && !ventana.isDestroyed() && ventana.webContents.send('navegador:estado', e)

/** Le dice a la interfaz cómo va la página, y la enseña o la esconde. */
function avisar(h: Hoja) {
  if (h.vista.webContents.isDestroyed()) return
  const e = estado(h)
  if (e.url) ultimas.set(h.hilo, e.url)
  mandar(e)
  colocar(h)
}

/**
 * Lo que pide la interfaz: la página del hilo, en la caja del panel. Sin hilo (o con algo encima del panel, un modal),
 * ninguna. Si la página del hilo se cerró por ociosa, vuelve a abrirse en su última dirección.
 */
function ver(hilo: string | null, caja?: Caja, pantalla?: PantallaNavegador | null) {
  const antes = vista?.hilo
  vista = hilo && caja && caja.width > 0 && caja.height > 0 ? { hilo, caja, pantalla: pantalla ?? null } : null
  if (antes && antes !== vista?.hilo) {
    const h = hojas.get(antes)
    if (h) colocar(h)
  }
  if (!vista) return
  const h = hojas.get(vista.hilo) ?? (ultimas.has(vista.hilo) ? reabrir(vista.hilo) : undefined)
  if (h) colocar(h)
}

/** La página de un hilo que se cerró por ociosa, en su última dirección. */
function reabrir(hilo: string): Hoja {
  const h = abrir(hilo)
  const ultima = ultimas.get(hilo)
  if (ultima) llevar(h, ultima)
  return h
}

/** Se ve si es la del hilo que se ve y tiene algo que enseñar; si no, la interfaz enseña su aviso o su error. */
function colocar(h: Hoja) {
  const v = h.vista
  const e = estado(h)
  const visible = !!ventana && vista?.hilo === h.hilo && !!e.url && !e.error && !e.google
  // Con Sloth minimizada o escondida tampoco la ve nadie: la vista sigue puesta, pero la página puede descansar y callarse.
  const laVen = visible && ventana!.isVisible() && !ventana!.isMinimized()
  h.actividad.ver(laVen)
  h.audio.ver(laVen)
  if (!visible || !ventana || !vista) return v.setVisible(false)
  // La caja llega en píxeles de la interfaz: con zoom, no son los de la ventana.
  const z = ventana.webContents.getZoomFactor()
  const { x, y, width, height } = vista.caja
  medida = { width: Math.round(width * z), height: Math.round(height * z) }
  v.setBounds({ x: Math.round(x * z), y: Math.round(y * z), ...medida })
  emular(h, vista.pantalla)
  // Encima de las demás páginas.
  ventana.contentView.addChildView(v)
  v.setVisible(true)
  h.usada = Date.now()
}

/** Le pone a la página su tamaño fijo, encogido a la medida de su caja; sin él, mide lo que su caja. */
function emular(h: Hoja, pantalla: PantallaNavegador | null) {
  const clave = pantalla ? `${pantalla.ancho}×${pantalla.alto}@${medida.width}` : ''
  if (clave === h.emulada) return
  h.emulada = clave
  const wc = h.vista.webContents
  if (!pantalla) {
    h.escala = 1
    return wc.disableDeviceEmulation()
  }
  h.escala = Math.min(1, medida.width / pantalla.ancho)
  const tamano = { width: pantalla.ancho, height: pantalla.alto }
  wc.enableDeviceEmulation({ screenPosition: 'desktop', screenSize: tamano, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 0, viewSize: tamano, scale: h.escala })
}

/** Busca `texto` en la página (`seguir`: la siguiente o la anterior de lo ya buscado); vacío, deja de buscar. */
function buscar(hilo: string, texto: string, adelante: boolean, seguir: boolean) {
  const wc = hojas.get(hilo)?.vista.webContents
  if (!wc || wc.isDestroyed() || typeof texto !== 'string') return
  if (!texto) return wc.stopFindInPage('clearSelection')
  // `findNext` es «empieza otra búsqueda», al revés de lo que dice su nombre.
  wc.findInPage(texto.slice(0, 500), { forward: adelante, findNext: !seguir })
}

function hacer(hilo: string, accion: AccionNavegador) {
  const h = hojas.get(hilo)
  if (!h) return
  const wc = h.vista.webContents
  if (accion === 'silenciar') {
    h.audio.alternar()
    mandar(estado(h))
  }
  if (accion === 'atras' || accion === 'adelante' || accion === 'recargar') {
    void soltarColgada(h).then(() => {
      if (wc.isDestroyed()) return
      if (accion === 'atras') wc.navigationHistory.goBack()
      else if (accion === 'adelante') wc.navigationHistory.goForward()
      else void (h.fallida ? wc.loadURL(h.fallida).catch(() => {}) : wc.reload())
    })
  }
  if (accion === 'parar') wc.stop()
  if (accion === 'fuera' && /^https?:\/\//i.test(wc.getURL())) void shell.openExternal(wc.getURL())
  if (accion === 'acercar' || accion === 'alejar' || accion === 'zoomNormal') {
    const paso = accion === 'acercar' ? ZOOMS.find((z) => z > h.zoom) : ZOOMS.findLast((z) => z < h.zoom)
    h.zoom = accion === 'zoomNormal' ? 1 : (paso ?? h.zoom)
    wc.setZoomFactor(h.zoom)
    avisar(h)
  }
  // Un menú de la ventana, no de la interfaz: la página va encima de todo y taparía uno de HTML.
  if (accion === 'menu')
    Menu.buildFromTemplate([
      { label: 'Recargar sin caché', click: () => void soltarColgada(h).then(() => wc.isDestroyed() || wc.reloadIgnoringCache()) },
      { label: 'Herramientas de desarrollo', click: () => wc.openDevTools({ mode: 'detach' }) }
    ]).popup(ventana ? { window: ventana } : {})
  // La primera pestaña es la del hilo y no se cierra.
  if (accion === 'cerrar' && hilo.includes('~')) {
    ultimas.delete(hilo)
    cerrar(h)
  }
}

/**
 * El relevo para el agente: `ws://127.0.0.1:<puerto>/<secreto>/<hilo>` es un navegador con una sola página, la del hilo
 * (que se abre si no estaba). Lo que llega de una página web (con `Origin`) o sin el secreto se cierra.
 */
function relevar(archivo: string) {
  let antes: { puerto?: number; secreto?: string } = {}
  try {
    antes = JSON.parse(readFileSync(archivo, 'utf8'))
  } catch {
    // La primera vez.
  }
  const secreto = typeof antes.secreto === 'string' && antes.secreto ? antes.secreto : randomBytes(18).toString('hex')
  const http = createServer((req, res) =>
    void remoto(req, res, secreto).catch((e) => {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: e instanceof Error ? e.message : String(e) }))
    })
  )
  // El WebSocketServer repite los errores de `http`; sin este oyente tumbaban la app (los atiende `http.on('error')`).
  new WebSocketServer({ server: http, maxPayload: 64 * 1024 * 1024 }).on('error', () => {}).on('connection', (ws, req) => {
    const [, s, ruta] = new URL(req.url ?? '/', 'http://x').pathname.split('/')
    // Un `%` suelto en la ruta hacía tronar `decodeURIComponent` aquí, fuera de toda promesa: un error del proceso principal.
    const hilo = s === secreto && ruta && !req.headers.origin ? decodificar(ruta) : null
    if (!hilo) return ws.close(1008)
    void conectar(ws, hilo)
  })
  let puerto = typeof antes.puerto === 'number' ? antes.puerto : 0
  http.on('error', (e: NodeJS.ErrnoException) => {
    // Su puerto de la otra vez ya es de otro o Windows lo reservó (rangos excluidos de Hyper-V/WinNAT, EACCES): cualquiera libre.
    if ((e.code === 'EADDRINUSE' || e.code === 'EACCES') && puerto) http.listen((puerto = 0), '127.0.0.1')
    else console.error('El navegador integrado no puede escuchar al agente:', e.message)
  })
  http.listen(puerto, '127.0.0.1', () => {
    // `redes` y `voz`: tiene esas páginas, cada una con su perfil y sus cookies (una ventana de antes no).
    guardar(archivo, JSON.stringify({ puerto: (http.address() as AddressInfo).port, secreto, pid: process.pid, redes: true, voz: true }))
  })
}

/**
 * Un agente se conecta a la página de un hilo: comparte su depurador, que se suelta cuando se va el último. Lo que mande
 * mientras la página nace espera a que esté lista.
 */
async function conectar(ws: WebSocket, hilo: string) {
  const antes: string[] = []
  const guardarlo = (d: unknown) => antes.push(String(d))
  ws.on('message', guardarlo)
  const h = hojas.get(hilo) ?? reabrir(hilo)
  const wc = h.vista.webContents
  // A media carga (la página que vuelve a su última dirección, o tú navegando), Playwright se uniría a un documento que
  // se va: sus snapshots y clics se quedaban colgados.
  await asentada(h)
  ws.off('message', guardarlo)
  if (ws.readyState !== ws.OPEN || wc.isDestroyed()) return ws.close()
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
  } catch (e) {
    console.error('El agente no pudo tomar el navegador del hilo:', e instanceof Error ? e.message : e)
    return ws.close(1011)
  }
  h.id ??= wc.debugger.sendCommand('Target.getTargetInfo').then((r: { targetInfo: { targetId: string } }) => r.targetInfo.targetId)
  h.actividad.refrescar()
  const relevo = crearRelevo(
    {
      // Cerrar la página la deja en blanco: es la del hilo, y el panel la sigue enseñando.
      enviar: (metodo, params, sesion, abandono) => h.actividad.usar(async () => {
        h.usada = Date.now()
        if (DEL_AGENTE.test(metodo)) h.agenteEn = Date.now()
        if (metodo === 'Page.close' && !sesion) return wc.loadURL('about:blank').then(() => ({}), () => ({}))
        // Con la página encogida, Chromium toma los clics en píxeles de la caja; el agente los manda en los de la página.
        const clic = metodo === 'Input.dispatchMouseEvent' && h.escala !== 1
        const respuesta = wc.debugger.sendCommand(metodo, clic ? { ...params, x: Number(params.x) * h.escala, y: Number(params.y) * h.escala } : params, sesion)
        // Chromium contesta una captura cuando la página pinta un cuadro, y una que no se ve (Sloth minimizada, tapada,
        // otro hilo) puede no pintar ninguno: se la empuja hasta que conteste.
        const empuje = metodo === 'Page.captureScreenshot' && !sesion ? empujarPintura(wc) : undefined
        // Lo que ya nadie espera (`abandono`) deja de contar como uso: la página no se quedaría despierta para siempre.
        return Promise.race(abandono ? [respuesta, abandono] : [respuesta]).finally(empuje)
      }),
      id: () => h.id!,
      url: () => wc.getURL(),
      titulo: () => wc.getTitle(),
      agente: () => wc.getUserAgent(),
      descargas: (carpeta) => void (h.descargas = carpeta)
    },
    (texto) => ws.readyState === ws.OPEN && ws.send(texto)
  )
  h.conexiones.set(ws, relevo)
  for (const d of antes) relevo.recibir(d)
  ws.on('message', (d) => relevo.recibir(String(d)))
  ws.on('close', () => {
    relevo.cerrar()
    h.conexiones.delete(ws)
    h.usada = Date.now()
    // Sin agente, lo que bajes va donde elijas: su carpeta era de la conexión.
    if (!h.conexiones.size) h.descargas = h.guid = null
    if (h.conexiones.size || wc.isDestroyed()) return
    try {
      wc.debugger.detach()
    } catch {
      // Ya se había soltado.
    }
    h.id = undefined
    avisar(h)
  })
  avisar(h)
}

/** Empuja a la página a pintar mientras una captura espera, cada vez más espaciado. Devuelve con qué parar. */
function empujarPintura(wc: WebContents): () => void {
  let espera = EMPUJE[0]
  let enCurso = 0
  let reloj: ReturnType<typeof setTimeout>
  const empujar = () => {
    if (wc.isDestroyed()) return
    // `capturePage` no tiene tope y en una página fría puede tardar: nunca más de dos a la vez.
    if (enCurso < 2) {
      enCurso++
      const fin = () => void enCurso--
      wc.capturePage().then(fin, fin)
    }
    espera = Math.min(espera * 2, EMPUJE[1])
    reloj = setTimeout(empujar, espera)
  }
  reloj = setTimeout(empujar, espera)
  return () => clearTimeout(reloj)
}

/** Un pedazo de la ruta, o `null` si no se deja decodificar. */
function decodificar(pedazo: string): string | null {
  try {
    return decodeURIComponent(pedazo)
  } catch {
    return null
  }
}

/** Lo más que se espera una captura para la web. */
const CAPTURA_TOPE = 8000
/** El depurador de la página, el mismo que comparte con el agente (`conectar`). */
function depurador(wc: WebContents) {
  if (!wc.debugger.isAttached()) wc.debugger.attach('1.3')
  return wc.debugger
}

function leerCuerpo(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((ok) => {
    let t = ''
    req.on('data', (d) => (t += d))
    req.on('end', () => {
      try {
        ok(JSON.parse(t || '{}'))
      } catch {
        ok({})
      }
    })
  })
}

/**
 * La página de cada hilo, desde la web (por `server/navegador-remoto.ts`), en `/<secreto>/remoto/…`:
 * - `GET estados`: cómo van todas, como `navegador:estados`.
 * - `GET <hilo>/captura`: una captura en JPEG, con su medida en píxeles CSS (`x-ancho`, `x-alto`). 204 si no hay
 *   página.
 * - `POST <hilo>/ir {url}`, `POST <hilo>/hacer {accion}` y `POST <hilo>/entrada` (`EntradaNavegador`).
 * Solo el servidor de esta computadora: con el secreto y sin `Origin`. También `GET ventana/actualizacion` y
 * `POST ventana/actualizar` (`DeLaVentana`).
 */
async function remoto(req: IncomingMessage, res: ServerResponse, secreto: string) {
  const u = new URL(req.url ?? '/', 'http://x')
  const [, s, que, uno, accion] = u.pathname.split('/')
  const responder = (status: number, datos?: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(datos === undefined ? '' : JSON.stringify(datos))
  }
  if (s !== secreto || req.headers.origin || !uno) return responder(404)
  if (que === 'ventana') {
    if (!deLaVentana) return responder(404)
    if (uno === 'actualizacion' && req.method === 'GET') return responder(200, await deLaVentana.actualizacion())
    if (uno === 'actualizar' && req.method === 'POST') return responder(200, await deLaVentana.actualizar())
    return responder(404)
  }
  if (que !== 'remoto') return responder(404)
  if (uno === 'estados' && req.method === 'GET') return responder(200, [...hojas.values()].map(estado))
  const hilo = decodificar(uno)
  if (!hilo || !/^[\w~-]+$/.test(hilo)) return responder(400)

  if (accion === 'captura' && req.method === 'GET') {
    const h = hojas.get(hilo) ?? (ultimas.has(hilo) ? reabrir(hilo) : undefined)
    if (!h) return responder(204)
    await h.lista
    const wc = h.vista.webContents
    if (wc.isDestroyed() || !estado(h).url) return responder(204)
    // Mide lo mismo que para el agente: la web la encoge a su caja, como el tamaño fijo del panel.
    h.usada = Date.now()
    // `capturePage` la pinta aunque esté escondida; `Page.captureScreenshot` de CDP se quedaba esperando un cuadro que
    // una página escondida no dibuja.
    const foto = await h.actividad.usar(() =>
      Promise.race([
        (async () => {
          const m = (await depurador(wc).sendCommand('Page.getLayoutMetrics')) as { cssVisualViewport: { clientWidth: number; clientHeight: number } }
          const imagen = await wc.capturePage()
          return { datos: imagen.isEmpty() ? null : imagen.toJPEG(60), ancho: Math.round(m.cssVisualViewport.clientWidth), alto: Math.round(m.cssVisualViewport.clientHeight) }
        })(),
        new Promise<null>((r) => setTimeout(() => r(null), CAPTURA_TOPE))
      ])
    )
    if (!foto?.datos) return responder(503, { error: 'La página no se dejó ver. Se vuelve a intentar.' })
    res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store', 'x-ancho': String(foto.ancho), 'x-alto': String(foto.alto) })
    return void res.end(foto.datos)
  }

  if (req.method !== 'POST') return responder(404)
  const c = await leerCuerpo(req)
  if (accion === 'ir') {
    if (typeof c.url !== 'string' || !/^https?:\/\//i.test(c.url)) return responder(400)
    llevar(hojas.get(hilo) ?? abrir(hilo), c.url)
    return responder(200, { ok: true })
  }
  if (accion === 'hacer') {
    // El menú y «abrir fuera» son de la ventana: en la web los hace su propia página.
    const permitidas: AccionNavegador[] = ['atras', 'adelante', 'recargar', 'parar', 'acercar', 'alejar', 'zoomNormal', 'cerrar']
    if (permitidas.includes(c.accion as AccionNavegador)) hacer(hilo, c.accion as AccionNavegador)
    return responder(200, { ok: true })
  }
  if (accion === 'entrada') {
    const h = hojas.get(hilo)
    if (!h || h.vista.webContents.isDestroyed()) return responder(404)
    const e = c as unknown as EntradaNavegador
    const wc = h.vista.webContents
    h.usada = Date.now()
    // Con la página encogida, Chromium toma los clics en píxeles de la caja, como los del agente (`conectar`).
    await h.actividad.usar(() => entradaCdp((metodo, params) => depurador(wc).sendCommand(metodo, params), e, h.escala))
    return responder(200, { ok: true })
  }
  responder(404)
}
