/**
 * La app de escritorio de Sloth, con Electron. En la que se vende (`npm run compilar`) es Sloth.exe: levanta el servidor
 * con su propio Node (`node\node.exe app\scripts\start.mjs`) y lo enseña en su ventana; al cerrarla se cierra todo, sin
 * quedarse de fondo. También pone las versiones nuevas: electron-updater pregunta al cobro de Sloth y baja
 * el instalador completo en Windows y solo lo que cambió en Mac y Linux. En el repo, `npm start` levanta el servidor
 * y abre esta misma ventana con `SLOTH_VENTANA`, su dirección: entonces solo se pone la ventana.
 *
 * En Windows todo va junto a Sloth.exe, como hasta la 0.2: `app\` (el servidor, la interfaz, y tus videos y tus hilos en
 * `app\trabajo` y `app\data`) y `node\`. Al actualizar, el instalador cambia lo demás y deja eso (scripts/instalador.nsh).
 * En Mac y Linux la app no se puede escribir (un .app firmado, un AppImage): el servidor viaja en resources/sloth y pasa a
 * `DATOS` al estrenar cada versión, junto a tus videos y tus hilos (`prepararApp`); Node se queda en resources/node.
 * Lo de fuera (enlaces, el pago, autorizar cuentas) se abre en el navegador de cada quien; lo que abre el agente, en el de
 * cada hilo, dentro de esta ventana (navegador.ts). Lo compila scripts/electron.mjs.
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, createWriteStream, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, type WriteStream } from 'node:fs'
import { cp } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, net, powerSaveBlocker, screen, session, shell, type WebContents } from 'electron'
import { autoUpdater, CancellationToken } from 'electron-updater'
import { guardar } from '../server/disco.ts'
import { arrastrable } from './arrastre.ts'
import { anclada, anclar } from './barra.ts'
import { opcionesClicDerecho } from './clic-derecho.ts'
import { mantenerDespierta } from './despierta.ts'
import { archivos, huella, huellas, nombreCopia, quitarViejos, respaldar } from '../server/originales.ts'
import { guardarAnteriores } from '../server/anteriores.ts'
import { MODELOS_VIEJOS } from './modelos-viejos.ts'
import { destinoDe, donde, junto, libre, mudar, pesadas, porCopiar, porQueNo, recuperar } from './mudanza.ts'
import { iniciarNavegador, ventanaDelNavegador } from './navegador.ts'
import { deLaInterfaz, permitir, propiaDe, salirDeSloth, type Remitente } from './seguridad.ts'
import type { ActualizacionSloth } from '../shared/types.ts'

/** En el repo: la dirección del servidor que ya levantó `npm start`. */
const SOLO_VENTANA = process.env.SLOTH_VENTANA
/**
 * En la nube (ADR 0026, `.devcontainer/sloth-nube.sh`): la ventana está en una pantalla que nadie ve. Ningún aviso que
 * espere un clic: lo que diría queda en el registro, y si el servidor se cae, Sloth sale y la nube la vuelve a abrir.
 */
const NUBE = !!process.env.SLOTH_NUBE
const URL_SLOTH = SOLO_VENTANA ?? `http://localhost:${process.env.PORT ?? '4848'}`
const WINDOWS = process.platform === 'win32'
const MAC = process.platform === 'darwin'
/** La de macOS 12, con Electron 43 y Node 22 (scripts/compilar.mjs). */
declare const __MAC12__: boolean
/** El sistema ante el cobro (`?so=`): la de Mac con Apple Silicon y la de macOS 12 tienen su propia última versión. */
const SO = MAC ? (__MAC12__ ? 'mac12' : process.arch === 'arm64' ? 'mac-arm64' : 'mac') : WINDOWS ? 'windows' : 'linux'
/** Fuera de Windows, dónde viven Sloth y lo tuyo: la app no se puede escribir. */
const DATOS = MAC ? join(homedir(), 'Library', 'Application Support', 'Sloth') : join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'sloth')
/** La carpeta de Sloth.exe. */
const RAIZ = dirname(process.execPath)
const APP = SOLO_VENTANA ? (process.env.SLOTH_APP ?? process.cwd()) : WINDOWS ? join(RAIZ, 'app') : DATOS
/** El cobro de Sloth (`licencias/`): de ahí bajan el instalador y las actualizaciones. */
const COBRO = 'https://api.sloth.vancci.org'
/**
 * En Mac, electron-updater solo pone la versión nueva en una app firmada por Apple (scripts/compilar.mjs). Sin firma,
 * «Actualizar» abre en el navegador la descarga de la nueva, que se instala encima.
 */
declare const __MAC_FIRMADA__: boolean
const A_MANO = MAC && !__MAC_FIRMADA__
const REGISTRO = join(APP, 'data', 'sloth.log')
/** Dónde se dejó la ventana. */
const LUGAR = join(APP, 'data', 'ventana.json')
/** Existe si marcaste «No volver a mostrar» en el aviso al cerrar. */
const SIN_AVISO = join(APP, 'data', 'sin-aviso-al-cerrar.json')
/** --bg de web/src/styles.css: el fondo mientras carga y el de la barra de título. */
const FONDO = '#0f0e0c'
/** El fondo del tema de la interfaz (`web/src/temas.ts`) y si es claro: la ventana se abre ya de ese color. */
const PINTURA = join(APP, 'data', 'tema-ventana.json')
const COLOR = /^#[0-9a-f]{6}$/i
/** Cada cuánto se pregunta si hay versión nueva. */
const CADA = 6 * 3600_000
/**
 * Entre pregunta y pregunta, cada cuánto se mira solo cuál es la última (`/ultima` del cobro, en caché): si cambió, salió
 * una o se liberó para todos en un live, y se pregunta ya.
 */
const VISTAZO = 5 * 60_000
/** Cada cuánto se mira si cambió la clave de Sloth (se escribió la de un apoyo): el servidor la da sin salir a internet. */
const CLAVE_NUEVA = 60_000
/**
 * Si la descarga pasa este tiempo sin avanzar, está muerta: al irse el internet, la de Electron no siempre falla, se
 * queda esperando para siempre. Se corta y empieza otra.
 */
const ATORADA = 30_000
/** Tras un fallo, cuánto se espera para volver a intentar; sin internet, se espera a que vuelva. */
const REINTENTO = 5000
/** Fallos seguidos con internet y sin avanzar nada antes de decirlo y dejar el botón otra vez. */
const INTENTOS = 5

let ventana: BrowserWindow | undefined
let servidor: ChildProcess | undefined
let registro: WriteStream | undefined
/** El servidor ya dijo «Sloth en …»: la ventana puede cargar la interfaz. */
let listo = !!SOLO_VENTANA
let cerrando = false
/** Llevando lo pesado a otro disco (`llevar`): el servidor está parado y Sloth no se deja cerrar. */
let mudando = false
let actualizacion: ActualizacionSloth = { actual: app.getVersion(), ...(A_MANO && { aMano: true }) }
/** La descarga en curso: cancelarla la da por muerta. */
let bajada: CancellationToken | undefined
let avanzo = 0
let fallos = 0
/** La primera pregunta por la versión nueva: la interfaz la espera, o no la vería hasta su siguiente vuelta. */
let primera: Promise<unknown> = Promise.resolve()
/** Se cumple cuando el servidor ya escucha (`marcarListo`): antes no da la clave con que se pregunta por lo nuevo. */
let avisarListo = () => {}
const servidorListo = new Promise<void>((ok) => (avisarListo = ok))

// Su propio nombre ante Windows: la ventana se junta con el acceso anclado y los avisos salen a nombre de Sloth.
app.setAppUserModelId(SOLO_VENTANA ? 'Sloth.Dev' : 'Sloth.App')
app.setPath('userData', join(APP, 'data', 'ventana'))
nativeTheme.themeSource = pintura().claro ? 'light' : 'dark'

if (!app.requestSingleInstanceLock()) app.quit()
else {
  mudarPerfil()
  app.on('second-instance', () => abrir())
  // En Mac, `activate` puede llegar antes de `ready`: ahí aún no se puede crear la ventana.
  app.on('activate', () => app.isReady() && abrir())
  // Cerrar la ventana cierra Sloth entera, también en Mac: el servidor y lo que lanzó se detienen (`before-quit`).
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', (e) => {
    if (mudando) return e.preventDefault()
    cerrando = true
    detener()
  })
  // Solo la interfaz de Sloth (`deSloth`): una página de fuera que llegara a tener el preload no pide nada.
  ipcMain.on('traer', (e) => deSloth(e) && ventana && traer(ventana))
  ipcMain.on('pintar', (e, fondo: unknown, claro: unknown) => deSloth(e) && pintar(fondo, claro === true))
  ipcMain.on('arrastrar', (e, ruta: unknown) => deSloth(e) && arrastrar(e.sender, ruta))
  manejar('actualizacion', async () => {
    await primera
    return actualizacion
  })
  manejar('actualizar', () => actualizar())
  manejar('anclada', () => anclada())
  manejar('anclar', () => anclar())
  manejar('disco:donde', () => (SOLO_VENTANA ? null : donde(APP)))
  manejar('disco:llevar', () => llevar())
  void app.whenReady().then(iniciar)
}

/** Un `ipcMain.handle` que solo contesta a la interfaz de Sloth. */
function manejar(canal: string, hacer: () => unknown) {
  ipcMain.handle(canal, (e) => {
    if (!deSloth(e)) throw new Error('Solo la interfaz de Sloth.')
    return hacer()
  })
}

/**
 * Empieza a arrastrar un archivo fuera de Sloth (electron/arrastre.ts), con el icono que le pone el sistema; donde no
 * hay (un Linux sin tema de iconos), con el de Sloth. Si no se puede, no pasa nada: el botón sigue bajándolo.
 */
function arrastrar(wc: WebContents, pedida: unknown) {
  const file = arrastrable(pedida)
  if (!file) return
  try {
    // Empieza en el acto, con el botón aún pulsado: esperar al icono del sistema lo dejaba empezar ya soltado. El de su
    // tipo se pide aparte y sirve desde la siguiente vez; la primera va con el de Sloth.
    const tipo = extname(file).toLowerCase()
    const icon = iconosDeArrastre.get(tipo) ?? nativeImage.createFromPath(app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(APP, 'assets', 'icon.png'))
    if (!iconosDeArrastre.has(tipo)) void app.getFileIcon(file, { size: 'normal' }).then((i) => !i.isEmpty() && iconosDeArrastre.set(tipo, i), () => {})
    if (!wc.isDestroyed()) wc.startDrag({ file, icon })
  } catch (e) {
    anotar(`No se pudo arrastrar ${file}: ${e instanceof Error ? e.message : e}`)
  }
}

/** El icono que el sistema le pone a cada tipo de archivo, ya pedido (`arrastrar`). */
const iconosDeArrastre = new Map<string, Electron.NativeImage>()

/** Si algo trabaja ahora (lo que no deja reiniciar el servidor): para no dejar que la computadora se suspenda. */
const algoTrabaja = () =>
  net
    .fetch(`${URL_SLOTH}/api/ocupado`)
    .then((r) => r.json() as Promise<{ ocupado: string | null; espera?: boolean }>)
    // `espera`: un hilo que sigue solo cuando se reinicie su límite; dormida, la computadora no lo retomaría a su hora.
    .then((r) => !!r.ocupado || !!r.espera)

/** «Actualizar»: baja la versión nueva (o, en un Mac sin firma, abre su descarga). Lo pide la interfaz de la ventana o la web. */
function actualizar() {
  if (A_MANO) fuera(`${COBRO}/descargar?so=${SO}&visto`)
  else if (actualizacion.nueva && actualizacion.avance === undefined) {
    actualizacion = { ...actualizacion, avance: 0, error: undefined }
    fallos = 0
    bajar()
  }
  return actualizacion
}

async function iniciar() {
  permisos()
  Menu.setApplicationMenu(menu())
  iniciarNavegador(
    APP,
    {
      actualizacion: async () => (await primera, actualizacion),
      actualizar
    },
    deSloth
  )
  abrir()
  // En la nube no hay quien se duerma.
  if (!NUBE) mantenerDespierta(algoTrabaja, powerSaveBlocker)
  if (SOLO_VENTANA) return
  mkdirSync(join(APP, 'data'), { recursive: true })
  registro = createWriteStream(REGISTRO)
  process.on('uncaughtException', (e) => anotar(e.stack ?? e.message))
  try {
    recuperar(pesadas(APP))
    // Instalada en otro disco que el de tu usuario: la IA local y lo demás pesado nacen allí, junto a la app.
    if (WINDOWS) junto(APP, pesadas(APP))
  } catch (e) {
    anotar(`No se pudo poner lo pesado junto a Sloth: ${e instanceof Error ? e.message : e}`)
  }
  try {
    if (!WINDOWS) await prepararApp()
    await prepararSkills()
  } catch (e) {
    anotar(`No se pudo poner esta versión de Sloth: ${e instanceof Error ? e.message : e}`)
  }
  arrancar()
  actualizaciones()
}

/** La ventana, o al frente si ya está. Se enseña en cuanto se pide y carga la interfaz cuando el servidor contesta. */
function abrir() {
  if (ventana) return traer(ventana)
  const { maximizada, ...medidas } = lugar()
  const { fondo } = pintura()
  const v = new BrowserWindow({
    ...medidas,
    title: 'Sloth',
    show: false,
    backgroundColor: fondo,
    // En Windows 11, la barra de título y el borde del color de Sloth (Electron los vuelve a pintar al enfocarla). En
    // Windows 10 solo se oscurecen.
    accentColor: fondo,
    // La compilada lleva el logo en Sloth.exe y en Sloth.app; en el repo es electron.exe, con el suyo. Linux lo pide siempre.
    icon: MAC || (WINDOWS && app.isPackaged) ? undefined : app.isPackaged ? join(process.resourcesPath, 'icon.png') : join(APP, 'assets', WINDOWS ? 'icon.ico' : 'icon.png'),
    webPreferences: { preload: join(__dirname, 'preload.cjs'), sandbox: true, autoplayPolicy: 'no-user-gesture-required' }
  })
  ventana = v
  v.setMenuBarVisibility(false)
  enlaces(v.webContents)
  ventanaDelNavegador(v)
  v.webContents.on('context-menu', (_e, p) => {
    const opciones = opcionesClicDerecho(v.webContents, p)
    if (opciones.length) Menu.buildFromTemplate(opciones).popup({ window: v })
  })
  // Si la interfaz se cae, se recarga. Si se cae una y otra vez, recargarla sin parar solo calentaba la máquina: tras la
  // tercera en un minuto se avisa, y Ctrl+R la vuelve a cargar.
  let caidas: number[] = []
  v.webContents.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit') return
    caidas = [...caidas.filter((t) => Date.now() - t < 60_000), Date.now()]
    if (caidas.length <= 3) v.reload()
    else if (caidas.length === 4 && !NUBE) dialog.showErrorBox('Sloth', 'La ventana se cerró varias veces seguidas. Recárgala con Ctrl+R: los agentes y tus archivos siguen trabajando.')
  })
  v.on('close', (e) => {
    if (mudando) {
      e.preventDefault()
      return void dialog.showMessageBox(v, { type: 'info', title: 'Sloth', message: 'Espera a que Sloth acabe de mover tus cosas.', detail: 'Si se cierra a medias, tus videos quedarían partidos entre los dos discos.', noLink: true })
    }
    // Solo si el servidor es de esta ventana: si no (el repo, o Sloth ya abierta de otra forma), cerrarla no detiene nada.
    if (servidor && !cerrando && !existsSync(SIN_AVISO)) {
      e.preventDefault()
      void avisarAlCerrar(v)
    } else guardarLugar(v)
  })
  v.on('closed', () => (ventana = undefined))
  if (maximizada) v.maximize()
  v.show()
  if (listo) void v.loadURL(URL_SLOTH)
}

let avisando = false

/** Qué pasa al cerrar la ventana, hasta que marques «No volver a mostrar». */
async function avisarAlCerrar(v: BrowserWindow) {
  if (avisando) return
  avisando = true
  const { response, checkboxChecked } = await dialog.showMessageBox(v, {
    type: 'question',
    title: 'Sloth',
    message: '¿Cerrar Sloth?',
    detail: 'Se cierra por completo, sin quedarse de fondo: se detiene todo lo que esté haciendo, también los videos a medias.',
    buttons: ['Cerrar Sloth', 'Cancelar'],
    defaultId: 0,
    cancelId: 1,
    // Botones normales: si no, Windows los pinta como enlaces grandes con flecha.
    noLink: true,
    checkboxLabel: 'No volver a mostrar'
  })
  avisando = false
  if (response !== 0) return
  if (checkboxChecked) {
    try {
      guardar(SIN_AVISO, '{}')
    } catch {
      // Se vuelve a avisar la próxima vez.
    }
  }
  cerrando = true
  v.close()
}

/** Al frente, como estaba antes de minimizarla. */
function traer(v: BrowserWindow) {
  if (v.isMinimized()) v.restore()
  v.show()
  v.focus()
}

/** Dónde se dejó la ventana; la primera vez, o en una pantalla que ya no está, centrada. */
function lugar(): { x?: number; y?: number; width: number; height: number; maximizada?: boolean } {
  try {
    const l = JSON.parse(readFileSync(LUGAR, 'utf8'))
    const visible = screen.getAllDisplays().some(({ workArea: a }) => l.x < a.x + a.width && l.x + l.width > a.x && l.y < a.y + a.height && l.y + l.height > a.y)
    if (visible) return l
  } catch {
    // La primera vez.
  }
  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  return { width: Math.round((width * 4) / 5), height: Math.round((height * 5) / 6) }
}

function pintura(): { fondo: string; claro: boolean } {
  try {
    const p = JSON.parse(readFileSync(PINTURA, 'utf8'))
    if (COLOR.test(p.fondo)) return { fondo: p.fondo, claro: p.claro === true }
  } catch {
    // Con el tema de siempre.
  }
  return { fondo: FONDO, claro: false }
}

/** La interfaz cambió de tema: la barra de título, el borde y lo que se ve antes de cargar, de su color. */
function pintar(fondo: unknown, claro: boolean) {
  if (typeof fondo !== 'string' || !COLOR.test(fondo)) return
  nativeTheme.themeSource = claro ? 'light' : 'dark'
  if (ventana) {
    ventana.setBackgroundColor(fondo)
    if (WINDOWS) ventana.setAccentColor(fondo)
  }
  const antes = pintura()
  if (antes.fondo === fondo && antes.claro === claro) return
  try {
    guardar(PINTURA, JSON.stringify({ fondo, claro }))
  } catch {
    // La siguiente vez abre oscura un instante.
  }
}

function guardarLugar(v: BrowserWindow) {
  const { x, y, width, height } = v.getNormalBounds()
  try {
    guardar(LUGAR, JSON.stringify({ x, y, width, height, maximizada: v.isMaximized() }))
  } catch {
    // Se abrirá centrada.
  }
}

const propia = propiaDe(URL_SLOTH)
/** Si un mensaje IPC es de la interfaz, en la ventana de Sloth. */
const deSloth = (e: Remitente) => deLaInterfaz(e, ventana?.webContents, propia)

/** En el navegador predeterminado. Solo http y https: nada de rutas ni programas. */
function fuera(url: string) {
  try {
    const u = new URL(url)
    if (u.protocol === 'http:' || u.protocol === 'https:') void shell.openExternal(u.href)
  } catch {
    // No era una dirección.
  }
}

/**
 * Lo de fuera, al navegador: un enlace que abre otra pestaña, `window.open` o uno que cambiaría esta página. Lo que abre
 * una pestaña vacía en el clic y le pone la dirección después (el pago, autorizar Codex o YouTube) recibe una ventana
 * oculta que manda esa dirección al navegador y se cierra.
 */
function enlaces(wc: WebContents) {
  wc.setWindowOpenHandler(({ url }) => {
    if (url === 'about:blank') return { action: 'allow', overrideBrowserWindowOptions: { show: false } }
    fuera(url)
    return { action: 'deny' }
  })
  wc.on('did-create-window', (hija) => {
    hija.webContents.on('will-navigate', (e, url) => {
      e.preventDefault()
      fuera(url)
      hija.close()
    })
    setTimeout(() => hija.isDestroyed() || hija.close(), 10 * 60_000)
  })
  wc.on('will-navigate', (e, url) => {
    if (propia(url)) return
    e.preventDefault()
    fuera(url)
  })
  // Una redirección del servidor no pasa por `will-navigate`: tampoco deja una página de fuera en la ventana.
  wc.on('will-redirect', (e) => {
    if (!salirDeSloth(e.url, e.isMainFrame, propia)) return
    e.preventDefault()
    fuera(e.url)
  })
}

/**
 * Lo que pide la interfaz (avisos, portapapeles, micrófono) se da sin preguntar: es Sloth. A nadie más. Abrir otro
 * programa por un esquema (`ms-msdt:`, `search-ms:`…), ni a ella (`permitir`).
 */
function permisos() {
  session.defaultSession.setPermissionRequestHandler((_wc, permiso, responder, d) => responder(permitir(permiso, d.requestingUrl, propia)))
  session.defaultSession.setPermissionCheckHandler((_wc, permiso, origen) => permitir(permiso, origen, propia))
}

/**
 * Editar y Ver, con sus atajos (recargar, el zoom, las herramientas de desarrollo). En Windows no se ve; en Mac es la barra
 * de arriba, con el de la app y el de la ventana.
 */
function menu() {
  const mac = process.platform === 'darwin'
  return Menu.buildFromTemplate([...(mac ? [{ role: 'appMenu' as const }] : []), { role: 'editMenu' }, { role: 'viewMenu' }, ...(mac ? [{ role: 'windowMenu' as const }] : [])])
}

/**
 * Fuera de Windows, el servidor y la interfaz de esta versión (resources/sloth) pasan a `DATOS` al estrenarla: cada cosa
 * reemplaza a la de antes, y lo tuyo (data, trabajo, skills) se queda. Los enlaces de node_modules/.bin van tal cual:
 * resueltos, apuntarían dentro de la app, que en un AppImage cambia de sitio cada vez que se abre.
 */
async function prepararApp() {
  const marca = join(APP, 'data', 'skills.txt')
  if (existsSync(marca) && readFileSync(marca, 'utf8') === app.getVersion()) return
  const de = join(process.resourcesPath, 'sloth')
  for (const cosa of readdirSync(de)) {
    rmSync(join(APP, cosa), { recursive: true, force: true })
    await cp(join(de, cosa), join(APP, cosa), { recursive: true, verbatimSymlinks: true })
  }
  // La copia hereda la marca de «bajado de internet» del .dmg, y macOS revisaría uno a uno los programas de los paquetes
  // (Claude Code, Codex) al lanzarlos: ya se revisó Sloth al abrirla.
  if (MAC) spawnSync('xattr', ['-dr', 'com.apple.quarantine', join(APP, 'node_modules')])
}

/**
 * Las skills viajan en resources\skills y se ponen en app\skills al estrenar cada versión, como hacía el instalador de
 * antes: lo que cada skill guarda de los tuyos (las huellas, el banco de temas, la biblioteca 3D) se queda. Los modelos
 * 3D del dueño de Sloth que traían las versiones de antes (la moneda incluida) se van, menos los que cambiaste
 * (`MODELOS_VIEJOS`). Lo que cambiaste en las skills se pisa, pero antes se copia a `data/skills-tuyas`
 * (`respaldarCambios`). Lo que la versión de antes traía y esta ya no se va, si no lo cambiaste (`quitarViejos`). Un
 * estilo que esta versión cambia a fondo (`cambio` en su card) se guarda antes como estaba (`guardarAnteriores`).
 */
async function prepararSkills() {
  const marca = join(APP, 'data', 'skills.txt')
  if (existsSync(marca) && readFileSync(marca, 'utf8') === app.getVersion()) return
  const antes = originalesDeAntes()
  respaldarCambios(antes)
  // Lo que esta versión cambia a fondo (`cambio` en su card), antes de pisarlo: quien lo usaba puede quedarse con el de antes.
  try {
    guardarAnteriores({ cards: JSON.parse(readFileSync(join(APP, 'cards.json'), 'utf8')), skills: join(APP, 'skills'), nuevas: join(process.resourcesPath, 'skills'), datos: join(APP, 'data'), originales: antes })
  } catch (e) {
    anotar(`No se pudieron guardar los estilos de antes: ${e instanceof Error ? e.message : e}`)
  }
  await cp(join(process.resourcesPath, 'skills'), join(APP, 'skills'), { recursive: true })
  // Lo que la versión de antes traía y esta ya no, si sigue como llegó: si no, se quedaría para siempre.
  quitarViejos(antes, join(process.resourcesPath, 'skills'), join(APP, 'skills'))
  guardar(join(APP, 'data', 'skills-originales.json'), JSON.stringify(huellas(join(process.resourcesPath, 'skills'))))
  // Las skills de las versiones de antes llevaban una bitácora que ya no se usa.
  for (const s of readdirSync(join(APP, 'skills'))) rmSync(join(APP, 'skills', s, 'BITACORA.md'), { force: true })
  const modelos = join(APP, 'skills', 'modelos-3d', 'modelos')
  for (const [id, huellas] of Object.entries(MODELOS_VIEJOS)) {
    try {
      const fuente = readFileSync(join(modelos, id, `${id}.tsx`), 'utf8').replaceAll('\r\n', '\n')
      if (huellas.includes(createHash('sha256').update(fuente).digest('hex').slice(0, 16))) rmSync(join(modelos, id), { recursive: true, force: true })
    } catch {
      // No está: nunca llegó o ya se fue.
    }
  }
  writeFileSync(marca, app.getVersion())
}

/** Las huellas de las skills como las trajo la versión de antes (`data/skills-originales.json`); vacía si es de antes de la lista. */
function originalesDeAntes(): Record<string, string> {
  try {
    return JSON.parse(readFileSync(join(APP, 'data', 'skills-originales.json'), 'utf8'))
  } catch {
    return {}
  }
}

/**
 * Antes de poner las skills de esta versión, lo que cambiaste en las de antes y que esta pisaría se copia a
 * `data/skills-tuyas/<fecha> antes de la <versión>`. Es tuyo lo que no es como lo trajo su versión (`antes`); viniendo
 * de una sin esa lista, todo lo que esta pisaría con otra cosa, que puede ser tuyo. Si la copia falla, no se pisa nada
 * (`prepararSkills` lo vuelve a intentar al abrir otra vez).
 */
function respaldarCambios(antes: Record<string, string>) {
  const nuevas = join(process.resourcesPath, 'skills')
  const cambios = archivos(nuevas).flatMap((r) => {
    const f = join(APP, 'skills', r)
    if (!existsSync(f)) return []
    const h = huella(f)
    return h === huella(join(nuevas, r)) || h === antes[r] ? [] : [{ skill: r.split('/')[0], archivo: r.slice(r.indexOf('/') + 1) }]
  })
  respaldar(cambios, (s) => join(APP, 'skills', s), join(APP, 'data', 'skills-tuyas', nombreCopia(`antes de la ${app.getVersion()}`)))
}

/**
 * Hasta la 0.2.5 la ventana era WebView2, con su perfil en este mismo sitio: lo que guardó la interfaz (los borradores, lo
 * que elegiste) pasa al de Electron. Antes de abrirlo, que después ya no se puede.
 */
function mudarPerfil() {
  const perfil = app.getPath('userData')
  const viejo = join(perfil, 'EBWebView')
  if (!existsSync(viejo)) return
  const guardado = join(viejo, 'Default', 'Local Storage')
  try {
    if (existsSync(guardado) && !existsSync(join(perfil, 'Local Storage'))) cpSync(guardado, join(perfil, 'Local Storage'), { recursive: true })
    rmSync(viejo, { recursive: true, force: true })
    rmSync(join(APP, 'data', 'ventana.txt'), { force: true })
  } catch {
    // Es comodidad: sin ella, la interfaz empieza de cero.
  }
}

/** El servidor, sin consola. Lo que dice queda en app\data\sloth.log. */
function arrancar() {
  const node = WINDOWS ? join(RAIZ, 'node', 'node.exe') : join(process.resourcesPath, 'node', 'bin', 'node')
  // La ventana la pone este proceso, no start.mjs. Fuera de Windows, en su propio grupo, para cerrarlo con lo que lanzó.
  // Con las skills como las trae esta versión, para «Volver a la original» (server/originales.ts).
  const env = { ...process.env, SLOTH_SKILLS_ORIGINALES: join(process.resourcesPath, 'skills') }
  const s = spawn(node, ['scripts/start.mjs', '--no-open'], { cwd: APP, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' })
  servidor = s
  s.stdout!.on('data', escribir)
  s.stderr!.on('data', escribir)
  s.on('error', (e) => {
    if (NUBE) anotar(`No se pudo abrir Sloth: ${e.message}`)
    else dialog.showErrorBox('Sloth', `No se pudo abrir Sloth: ${e.message}`)
    salir()
  })
  // Solo el que sigue siendo el de Sloth: el que se paró para mudarse ya no cuenta.
  s.on('exit', (codigo) => s === servidor && termino(codigo))
}

function escribir(d: Buffer) {
  registro?.write(d)
  // Lo que escribe el servidor al quedar escuchando (server/index.ts).
  if (!listo && String(d).includes('Sloth en ')) marcarListo()
}

function marcarListo() {
  listo = true
  avisarListo()
  void ventana?.loadURL(URL_SLOTH)
}

/**
 * start.mjs terminó solo. Con 0, Sloth ya corría (abierta de otra forma): queda su ventana, y al cerrarla se sale. Si no,
 * el servidor se cayó tres veces seguidas.
 */
function termino(codigo: number | null) {
  servidor = undefined
  if (cerrando) return
  if (codigo === 0) {
    marcarListo()
    if (!ventana) app.quit()
    return
  }
  if (NUBE) return (anotar('El servidor se cayó: Sloth sale y la nube la vuelve a abrir'), app.exit(1))
  dialog.showMessageBoxSync({ type: 'warning', title: 'Sloth', message: 'Sloth se cerró.', detail: `Lo que pasó está en el registro:\n${REGISTRO}` })
  salir()
}

/** El servidor y lo que lanzó (start.mjs, los agentes, el radar…). */
function detener() {
  const proc = servidor
  const pid = proc?.pid
  servidor = undefined
  if (!pid) return
  if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true })
  else {
    try {
      process.kill(-pid, 'SIGTERM')
    } catch {
      // Ya había salido.
      return
    }
    const remate = setTimeout(() => {
      if (proc.exitCode !== null || proc.signalCode !== null) return
      try {
        process.kill(-pid, 'SIGKILL')
      } catch {
        // Ya salió.
      }
    }, 3000)
    remate.unref()
    proc.once('exit', () => clearTimeout(remate))
  }
}

function salir() {
  cerrando = true
  detener()
  app.quit()
}

/**
 * Baja la versión nueva. Si se cae (sin internet, o atorada y cortada), vuelve a empezar sola en cuanto hay internet: no
 * hace falta pulsar otra vez «Actualizar». Solo tras varios fallos seguidos con internet lo dice y deja el botón.
 */
function bajar() {
  const t = (bajada = new CancellationToken())
  avanzo = Date.now()
  autoUpdater.downloadUpdate(t).catch((e: Error) => {
    if (bajada !== t) return
    // Bajó entera y su firma no pasa: volver a bajarla daría lo mismo. Se pone a mano, encima, sin perder nada.
    if (/not signed by the application owner/.test(e.message)) {
      bajada = undefined
      actualizacion = { ...actualizacion, avance: undefined, sinRed: undefined, error: 'Esta versión no se puede poner sola. Bájala de sloth.vancci.org e instálala encima de la que tienes: tus cosas se quedan.' }
      return
    }
    const enLinea = net.isOnline()
    if (enLinea && !t.cancelled && ++fallos >= INTENTOS) {
      bajada = undefined
      actualizacion = { ...actualizacion, avance: undefined, sinRed: undefined, error: `No se pudo bajar la versión nueva: ${e.message}. Intenta otra vez.` }
      return
    }
    actualizacion = { ...actualizacion, avance: 0, sinRed: !enLinea || undefined }
    const otra = () => (net.isOnline() ? bajar() : setTimeout(otra, REINTENTO))
    setTimeout(otra, REINTENTO)
  })
}

/**
 * El instalador de la versión puesta (installer.exe, que deja ahí el instalador) es de donde salen los pedazos que no
 * cambian. Hay limpiadores de Windows (el Sensor de almacenamiento, los antivirus) que lo borran, y sin él se baja el
 * instalador entero: cientos de MB en vez de unos pocos. Se guarda un enlace duro en app\data, que no ocupa más disco,
 * y desde ahí se repone. En Mac y Linux los pedazos salen de la app misma, que nadie limpia.
 */
function guardarInstalador(cache: string) {
  const puesto = join(cache, 'installer.exe')
  const datos = join(APP, 'data')
  const copia = `instalador-${app.getVersion()}.exe`
  const mismo = (a: string, b: string) => statSync(a, { bigint: true }).ino === statSync(b, { bigint: true }).ino
  try {
    if (existsSync(puesto)) {
      if (!existsSync(join(datos, copia)) || !mismo(puesto, join(datos, copia))) {
        rmSync(join(datos, copia), { force: true })
        linkSync(puesto, join(datos, copia))
      }
    } else if (existsSync(join(datos, copia))) {
      linkSync(join(datos, copia), puesto)
      anotar('El instalador de esta versión no estaba: se repuso')
    }
    for (const f of readdirSync(datos)) if (/^instalador-.+\.exe$/.test(f) && f !== copia) rmSync(join(datos, f), { force: true })
  } catch (e) {
    anotar(`No se pudo guardar el instalador de esta versión: ${e instanceof Error ? e.message : e}`)
  }
}

const gb = (b: number) => `${(b / 1e9).toFixed(1).replace('.', ',')} GB`

/**
 * Opciones → Espacio en disco, «Cambiar de disco…»: eliges dónde, Sloth para el servidor, lleva lo pesado allí
 * (electron/mudanza.ts) enseñando cuánto va, y vuelve a arrancar. Solo si nada trabaja. Devuelve por qué no, o nada.
 */
async function llevar(): Promise<{ error?: string }> {
  const v = ventana
  if (SOLO_VENTANA || !v || mudando) return { error: 'Solo se puede en la app instalada.' }
  const ocupado = await net
    .fetch(`${URL_SLOTH}/api/ocupado`)
    .then((r) => r.json() as Promise<{ ocupado: string | null }>)
    .then((r) => r.ocupado, () => null)
  if (ocupado) return { error: ocupado }
  const { canceled, filePaths } = await dialog.showOpenDialog(v, {
    title: '¿En qué disco o carpeta pongo tus videos y la IA local?',
    buttonLabel: 'Elegir',
    properties: ['openDirectory', 'createDirectory']
  })
  if (canceled || !filePaths[0]) return {}
  const lista = pesadas(APP)
  const prohibidas = [RAIZ, APP, process.resourcesPath]
  // Si la carpeta «Sloth» de ahí es la instalación (instalada en D:\Sloth y eliges D:\), va al lado.
  const opciones = [destinoDe(filePaths[0]), join(filePaths[0], 'Sloth datos')]
  const destino = opciones.find((d) => !porQueNo(d, lista, prohibidas))
  if (!destino) return { error: porQueNo(opciones[0], lista, prohibidas) ?? undefined }
  const total = await porCopiar(destino, lista)
  if (total + 1e9 > libre(destino)) return { error: `En ese disco no cabe: hacen falta ${gb(total + 1e9)} y quedan ${gb(libre(destino))} libres.` }
  const { response } = await dialog.showMessageBox(v, {
    type: 'question',
    title: 'Sloth',
    message: total ? `¿Llevar ${gb(total)} a ${destino}?` : `¿Poner tus videos y la IA local en ${destino}?`,
    detail:
      'Van tus videos, la IA local (el Python de Sloth y sus modelos), los agentes y las dependencias de los videos; tus hilos se quedan. ' +
      'Sloth se detiene mientras tanto y vuelve sola al acabar. No apagues la computadora ni desconectes el disco.',
    buttons: ['Llevar', 'Cancelar'],
    defaultId: 0,
    cancelId: 1,
    noLink: true
  })
  if (response !== 0) return {}
  mudando = true
  listo = false
  detener()
  let hechos = 0
  let visto = 0
  const decir = (texto: string) => void v.webContents.executeJavaScript(`document.getElementById('t').textContent = ${JSON.stringify(texto)}`).catch(() => {})
  await v.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(paginaMudanza(destino))}`).catch(() => {})
  let error: string | undefined
  try {
    await mudar(destino, lista, (bytes) => {
      hechos += bytes
      if (!total || Date.now() - visto < 500) return
      visto = Date.now()
      v.setProgressBar(Math.min(1, hechos / total))
      decir(`${gb(hechos)} de ${gb(total)}`)
    })
    anotar(`Lo pesado pasó a ${destino}`)
  } catch (e) {
    error = e instanceof Error ? e.message : String(e)
    anotar(`No se pudo llevar a ${destino}: ${error}`)
  } finally {
    mudando = false
    v.setProgressBar(-1)
  }
  decir('Volviendo a abrir Sloth…')
  arrancar()
  if (error) void dialog.showMessageBox(v, { type: 'warning', title: 'Sloth', message: 'No se pudo mover todo.', detail: `${error}\n\nLo que ya se movió funciona igual y lo demás sigue donde estaba: puedes volver a intentarlo.`, noLink: true })
  return {}
}

/** Lo que se ve mientras se mueve: el servidor está parado y la interfaz no carga. */
function paginaMudanza(destino: string) {
  const esc = (t: string) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
  return `<!doctype html><meta charset="utf-8"><title>Sloth</title><style>
body{margin:0;height:100vh;display:grid;place-content:center;gap:8px;text-align:center;background:${FONDO};color:#ede6d6;font:15px system-ui,sans-serif}
p{margin:0}.m{color:#9a907f;font-size:13px}</style>
<p>Llevando tus videos y la IA local a ${esc(destino)}</p><p class="m" id="t">Empezando…</p>
<p class="m">No cierres Sloth ni apagues la computadora.</p>`
}

function anotar(texto: unknown) {
  registro?.write(`[sloth] ${texto}\n`)
}

/**
 * Las versiones nuevas, del cobro de Sloth (`/actualizaciones`, lo que sube `npm run publicar`). Al abrir y cada 6 horas
 * pregunta, y antes si el vistazo de cada 5 minutos ve que cambió la última (la que el creador libera en un live llega
 * así); «Actualizar» (web/src/Actualizar.tsx) la baja, entera en Windows y por diferencias en Mac y Linux.
 * Luego cierra Sloth, el instalador la pone y la vuelve a abrir.
 */
function actualizaciones() {
  // La versión que se bajó la última vez ya está puesta: su instalador sobra. El de esta versión se queda aparte
  // (installer.exe), que es de donde salen los pedazos que no cambian.
  const cache = WINDOWS && process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'sloth-updater') : undefined
  try {
    if (cache) rmSync(join(cache, 'pending'), { recursive: true, force: true })
  } catch {
    // Aún lo usa el instalador, que acaba de abrir esta versión: se quita la próxima vez.
  }
  if (cache) guardarInstalador(cache)
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  // El ZIP de Windows evita Nsis7z (scripts/instalador-config.ts) y no lleva mapa de bloques.
  autoUpdater.disableDifferentialDownload = WINDOWS
  autoUpdater.logger = { info: anotar, warn: anotar, error: anotar }
  autoUpdater.on('update-available', (i) => {
    // Lo que trae, en un renglón (novedad.txt al compilarla).
    const notas = typeof i.releaseNotes === 'string' ? i.releaseNotes : i.releaseNotes?.[0]?.note
    actualizacion = { ...actualizacion, nueva: i.version, novedad: notas?.split('\n')[0].trim() || undefined }
  })
  autoUpdater.on('download-progress', (p) => {
    avanzo = Date.now()
    fallos = 0
    actualizacion = { ...actualizacion, avance: Math.min(0.99, p.percent / 100), sinRed: undefined }
  })
  autoUpdater.on('update-downloaded', () => {
    bajada = undefined
    actualizacion = { ...actualizacion, avance: 1 }
    cerrando = true
    detener()
    autoUpdater.quitAndInstall(false, true)
  })
  // Sin internet al preguntar: se vuelve a preguntar en la próxima vuelta. Al bajar, los fallos los ve bajar().
  autoUpdater.on('error', (e) => bajada && anotar(`La descarga falló: ${e.message}`))
  setInterval(() => {
    if (!bajada || bajada.cancelled || Date.now() - avanzo < ATORADA) return
    anotar('La descarga no avanza: se empieza otra')
    bajada.cancel()
  }, REINTENTO)
  const credencial = () =>
    fetch(`${URL_SLOTH}/api/licencia/credencial`)
      .then((r) => r.json() as Promise<{ clave?: string; equipo?: string }>)
      .catch(() => ({}) as { clave?: string; equipo?: string })
  /** La clave con que se preguntó la última vez. */
  let conClave: string | undefined
  const revisar = async () => {
    // Quien apoya recibe lo nuevo antes: el cobro lo reconoce por su clave y esta computadora, que da el servidor. Al
    // abrir Sloth, se espera a que arranque: sin la clave, la versión de quien apoya le llegaba 6 horas después. Si no
    // arranca en 2 minutos, se pregunta igual: una versión nueva puede ser el arreglo.
    await Promise.race([servidorListo, new Promise((ok) => setTimeout(ok, 120_000))])
    const c = await credencial()
    conClave = c.clave
    autoUpdater.requestHeaders = c.clave && c.equipo ? { 'x-sloth-clave': c.clave, 'x-sloth-equipo': c.equipo } : null
    await autoUpdater.checkForUpdates().catch(() => {})
  }
  primera = revisar()
  setInterval(revisar, CADA)
  // Quien escribe la clave de su apoyo con Sloth abierta ve la versión nueva en un minuto: sin esto se preguntaba con la
  // clave de antes (o sin ninguna) hasta la siguiente vuelta, y parecía que apoyar no la daba.
  setInterval(async () => {
    await primera
    const c = await credencial()
    if (c.clave && c.clave !== conClave && !bajada) void revisar()
  }, CLAVE_NUEVA)
  // La primera vez solo se anota cómo está: la pregunta de al abrir ya la ve.
  let vista: string | undefined
  const vistazo = async () => {
    const ahora = await fetch(`${COBRO}/ultima?so=${SO}`)
      .then((r) => (r.ok ? r.text() : undefined))
      .catch(() => undefined)
    if (!ahora) return
    if (vista !== undefined && ahora !== vista && !bajada) void revisar()
    vista = ahora
  }
  void vistazo()
  setInterval(vistazo, VISTAZO)
}
