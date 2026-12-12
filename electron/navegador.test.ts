import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { registerHooks } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import { WebSocket } from 'ws'

/** Electron simulado: ninguna página real se abre. */
class Pagina extends EventEmitter {
  url = ''
  destruida = false
  limitada = false
  navigationHistory = { canGoBack: () => false, canGoForward: () => false }
  debugger = Object.assign(new EventEmitter(), { isAttached: () => false, attach() {}, detach() {}, sendCommand: async () => ({ targetInfo: { targetId: 'PAGINA' } }) })
  /** Con qué se pidió la última carga, y lo que el panel le pone. */
  opciones: unknown
  abrirVentana: (d: Record<string, unknown>) => unknown = () => undefined
  colgada = false
  tumbada = 0
  async loadURL(url: string, opciones?: unknown) { this.url = url; this.opciones = opciones; await setImmediate(); this.emit('did-navigate'); this.emit('did-stop-loading') }
  isLoadingMainFrame() { return false }
  isCrashed() { return false }
  executeJavaScript() { return this.colgada ? new Promise(() => {}) : Promise.resolve(0) }
  forcefullyCrashRenderer() { this.tumbada++; this.colgada = false; this.emit('render-process-gone', {}, { reason: 'crashed' }) }
  reload() { this.recargas++ }
  recargas = 0
  isDestroyed() { return this.destruida }
  isLoading() { return false }
  getURL() { return this.url }
  getTitle() { return 'Prueba' }
  getUserAgent() { return 'Prueba' }
  setWindowOpenHandler(f: (d: Record<string, unknown>) => unknown) { this.abrirVentana = f }
  setAudioMuted() {}
  setZoomFactor() {}
  disableDeviceEmulation() {}
  setBackgroundThrottling(si: boolean) { this.limitada = si }
  close() { this.destruida = true; this.emit('destroyed') }
}
const paginas: Pagina[] = []
class Vista {
  webContents = new Pagina()
  constructor() { paginas.push(this.webContents) }
  setBackgroundColor() {}
  setVisible() {}
  setBounds() {}
}
const ipcMain = Object.assign(new EventEmitter(), { handle() {} })
const NATIVO = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) sloth-2/0.5.4 Chrome/156.0.8078.129 Electron/45.7.0 Safari/537.36'
const perfil = Object.assign(new EventEmitter(), {
  agente: '', permisos: (() => false) as (wc: unknown, permiso: string) => boolean, cabeceras: undefined as unknown,
  getUserAgent() { return this.agente }, setUserAgent(a: string) { this.agente = a }, setPermissionRequestHandler() {},
  setPermissionCheckHandler(f: (wc: unknown, permiso: string) => boolean) { this.permisos = f },
  webRequest: { onBeforeSendHeaders(_filtro: unknown, f: unknown) { perfil.cabeceras = f } }
})
const porDefecto = { agente: '', setUserAgent(a: string) { this.agente = a } }
/** Las Descargas de la persona, en cada prueba. */
let misDescargas = tmpdir()
const app = { getName: () => 'Sloth', userAgentFallback: NATIVO, getPath: () => misDescargas }
const servidores: Server[] = []
;(globalThis as any).__slothNavegadorPrueba = {
  app, ipcMain, Menu: {}, shell: {}, session: { fromPartition: () => perfil, defaultSession: porDefecto }, WebContentsView: Vista,
  createServer: (...args: Parameters<typeof createServer>) => { const s = createServer(...args); servidores.push(s); return s }
}
registerHooks({ resolve(specifier, context, next) {
  if (/\/navegador\.ts$/.test(context.parentURL ?? '')) {
    if (specifier === 'electron') return { url: 'data:text/javascript,export const {app,ipcMain,Menu,session,shell,WebContentsView}=globalThis.__slothNavegadorPrueba', shortCircuit: true }
    if (specifier === 'node:http') return { url: 'data:text/javascript,export const createServer=(...args)=>globalThis.__slothNavegadorPrueba.createServer(...args)', shortCircuit: true }
  }
  return next(specifier, context)
} })
const { iniciarNavegador, ventanaDelNavegador, teclaDelPanel } = await import('./navegador.ts')
const avanzar = async () => { for (let i = 0; i < 4; i++) await setImmediate() }

test('la página a la vista descansa con Sloth minimizada o escondida y despierta al volver', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const dir = mkdtempSync(join(tmpdir(), 'sloth-navegador-'))
  const ventana = Object.assign(new EventEmitter(), {
    visible: true, minimizada: false, isDestroyed: () => false,
    isVisible() { return this.visible }, isMinimized() { return this.minimizada },
    contentView: { addChildView() {}, removeChildView() {} },
    webContents: Object.assign(new EventEmitter(), { send() {}, getZoomFactor: () => 1 })
  })
  t.after(async () => {
    paginas.forEach((p) => p.close())
    await Promise.all(servidores.map((s) => new Promise<void>((ok) => s.close(() => ok()))))
    rmSync(dir, { recursive: true, force: true })
  })
  iniciarNavegador(dir)
  ventanaDelNavegador(ventana as any)
  await once(servidores[0], 'listening')
  ipcMain.emit('navegador:ir', {}, 'hilo', 'https://ejemplo.test/formulario')
  await avanzar()
  const pagina = paginas[0]
  const ver = async () => { t.mock.timers.tick(5000); await avanzar(); return pagina.limitada }
  ipcMain.emit('navegador:ver', {}, 'hilo', { x: 0, y: 0, width: 800, height: 600 })
  assert.equal(await ver(), false)

  ventana.minimizada = true
  ventana.emit('minimize')
  assert.equal(await ver(), true)
  ventana.minimizada = false
  ventana.emit('restore')
  assert.equal(await ver(), false)

  ventana.visible = false
  ventana.emit('hide')
  assert.equal(await ver(), true)
  ventana.visible = true
  ventana.emit('show')
  assert.equal(await ver(), false)

  assert.equal(pagina.url, 'https://ejemplo.test/formulario')
  assert.equal(pagina.destruida, false)
  assert.equal(paginas.length, 1)
})

test('lo que no manda la interfaz de Sloth no mueve el navegador, y un relevo con la ruta rota se cierra sin tronar', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-navegador-'))
  const antes = servidores.length
  const ya = paginas.length
  t.after(async () => {
    paginas.forEach((p) => p.close())
    await Promise.all(servidores.slice(antes).map((s) => new Promise<void>((ok) => s.close(() => ok()))))
    rmSync(dir, { recursive: true, force: true })
  })
  ipcMain.removeAllListeners()
  iniciarNavegador(dir, undefined, (e) => (e as { deSloth?: boolean }).deSloth === true)
  await once(servidores[antes], 'listening')
  ipcMain.emit('navegador:ir', { deSloth: false }, 'ajeno', 'https://ejemplo.test/')
  await avanzar()
  assert.equal(paginas.length, ya)
  ipcMain.emit('navegador:ir', { deSloth: true }, 'propio', 'https://ejemplo.test/')
  await avanzar()
  assert.equal(paginas.length, ya + 1)

  const { puerto, secreto } = JSON.parse(readFileSync(join(dir, 'data', 'navegador-integrado.json'), 'utf8'))
  const truena = (e: unknown) => assert.fail(`tronó el proceso principal: ${e}`)
  process.on('uncaughtException', truena)
  t.after(() => void process.off('uncaughtException', truena))
  const ws = new WebSocket(`ws://127.0.0.1:${puerto}/${secreto}/%E0%A4%A`)
  const [codigo] = await once(ws, 'close')
  assert.equal(codigo, 1008)
})

test('las páginas se presentan como Chrome, también en sus workers, y la interfaz de Sloth sigue con su User-Agent', () => {
  // El de toda la app es el que leen los workers: si no coincide con el de la página, Turnstile falla.
  assert.equal(app.userAgentFallback, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/NaN.0.0.0 Safari/537.36'.replace('NaN', String(Number.parseInt(process.versions.chrome ?? '', 10))))
  assert.equal(perfil.agente, app.userAgentFallback)
  assert.equal(porDefecto.agente, NATIVO)
  assert.equal(typeof perfil.cabeceras, 'function')
  assert.equal(perfil.permisos(null, 'pointerLock'), true)
  assert.equal(perfil.permisos(null, 'media'), false)
})

test('con el foco en la página, recargar, la barra de direcciones y buscar son del panel; en Mac, con Cmd', () => {
  const tecla = (key: string, mods: Partial<{ control: boolean; meta: boolean; alt: boolean; shift: boolean }> = {}, type = 'keyDown') => ({ type, key, control: false, meta: false, alt: false, shift: false, ...mods })
  assert.equal(teclaDelPanel(tecla('r', { control: true }), 'win32'), 'recargar')
  assert.equal(teclaDelPanel(tecla('R', { control: true, shift: true }), 'linux'), 'recargarTodo')
  assert.equal(teclaDelPanel(tecla('l', { control: true }), 'win32'), 'direccion')
  assert.equal(teclaDelPanel(tecla('f', { control: true }), 'win32'), 'buscar')
  assert.equal(teclaDelPanel(tecla('f', { meta: true }), 'darwin'), 'buscar')
  // En Mac, Ctrl+R es de la página (en una terminal web busca en el historial).
  assert.equal(teclaDelPanel(tecla('r', { control: true }), 'darwin'), null)
  assert.equal(teclaDelPanel(tecla('f', { control: true, alt: true }), 'win32'), null)
  assert.equal(teclaDelPanel(tecla('f', { control: true }, 'keyUp'), 'win32'), null)
  assert.equal(teclaDelPanel(tecla('f'), 'win32'), null)
})

test('un formulario que abre pestaña llega con sus datos, y de una página colgada se sale tumbando su proceso', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const dir = mkdtempSync(join(tmpdir(), 'sloth-navegador-'))
  const antes = servidores.length
  const ya = paginas.length
  t.after(async () => {
    paginas.forEach((p) => p.close())
    await Promise.all(servidores.slice(antes).map((s) => new Promise<void>((ok) => s.close(() => ok()))))
    rmSync(dir, { recursive: true, force: true })
  })
  ipcMain.removeAllListeners()
  iniciarNavegador(dir)
  await once(servidores[antes], 'listening')
  ipcMain.emit('navegador:ir', {}, 'pago', 'https://tienda.test/carrito')
  await avanzar()
  const pagina = paginas[ya]
  assert.equal(pagina.url, 'https://tienda.test/carrito')
  const datos = [{ type: 'rawData', bytes: Buffer.from('a=1') }]
  assert.deepEqual(pagina.abrirVentana({ url: 'https://banco.test/3ds', disposition: 'foreground-tab', postBody: { data: datos, contentType: 'application/x-www-form-urlencoded' } }), { action: 'deny' })
  await avanzar()
  assert.equal(pagina.url, 'https://banco.test/3ds')
  assert.deepEqual(pagina.opciones, { postData: datos, extraHeaders: 'content-type: application/x-www-form-urlencoded' })

  // Su script no cede: ir a otra dirección no llegaría nunca.
  pagina.colgada = true
  ipcMain.emit('navegador:ir', {}, 'pago', 'https://tienda.test/gracias')
  await avanzar()
  assert.equal(pagina.url, 'https://banco.test/3ds')
  t.mock.timers.tick(3000)
  await avanzar()
  assert.equal(pagina.tumbada, 1)
  assert.equal(pagina.url, 'https://tienda.test/gracias')
  // Se tumbó a propósito: no se recarga sola como una que se cayó.
  t.mock.timers.tick(5000)
  assert.equal(pagina.recargas, 0)
})

test('lo que baja el agente va a su carpeta solo mientras está conectado, y lo que bajas tú entonces llega además a tus Descargas', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-navegador-'))
  const antes = servidores.length
  const ya = paginas.length
  t.after(async () => {
    paginas.forEach((p) => p.close())
    await Promise.all(servidores.slice(antes).map((s) => new Promise<void>((ok) => s.close(() => ok()))))
    rmSync(dir, { recursive: true, force: true })
  })
  const delAgente = join(dir, 'playwright')
  misDescargas = join(dir, 'Descargas')
  mkdirSync(delAgente)
  mkdirSync(misDescargas)
  ipcMain.removeAllListeners()
  iniciarNavegador(dir)
  // Aquí los tres perfiles son el mismo objeto: se deja un solo oyente, como tiene cada perfil de verdad.
  const oyente = perfil.listeners('will-download').at(-1) as (...a: unknown[]) => void
  perfil.removeAllListeners('will-download')
  perfil.on('will-download', oyente)
  await once(servidores[antes], 'listening')
  ipcMain.emit('navegador:ir', {}, 'bajar', 'https://ejemplo.test/informe')
  await avanzar()
  ipcMain.emit('navegador:ver', {}, 'bajar', { x: 0, y: 0, width: 800, height: 600 })
  const pagina = paginas[ya]
  /** Una descarga de la página: dónde la mandó Sloth, o `null` si la dejó a tu elección. */
  const bajar = (nombre: string) => {
    const item = Object.assign(new EventEmitter(), { ruta: null as string | null, setSavePath(r: string) { this.ruta = r }, getSavePath() { return this.ruta ?? '' }, getFilename: () => nombre })
    perfil.emit('will-download', {}, item, pagina)
    return item
  }
  assert.equal(bajar('antes.pdf').ruta, null)

  const { puerto, secreto } = JSON.parse(readFileSync(join(dir, 'data', 'navegador-integrado.json'), 'utf8'))
  const ws = new WebSocket(`ws://127.0.0.1:${puerto}/${secreto}/bajar`)
  await once(ws, 'open')
  ws.send(JSON.stringify({ id: 1, method: 'Browser.setDownloadBehavior', params: { behavior: 'allowAndName', downloadPath: delAgente, eventsEnabled: true } }))
  await once(ws, 'message')
  // La página anuncia la descarga con el nombre que espera Playwright.
  pagina.debugger.emit('message', {}, 'Page.downloadWillBegin', { guid: 'GUID-1' }, '')
  const tuya = bajar('informe: final.pdf')
  assert.equal(tuya.ruta, join(delAgente, 'GUID-1'))
  writeFileSync(tuya.ruta!, 'pdf')
  tuya.emit('done', {}, 'completed')
  for (let i = 0; i < 20 && !readdirSync(misDescargas).length; i++) await setImmediate()
  assert.deepEqual(readdirSync(misDescargas), ['informe- final.pdf'])

  ws.close()
  await once(ws, 'close')
  for (let i = 0; i < 20 && bajar('despues.pdf').ruta; i++) await setImmediate()
  assert.equal(bajar('despues.pdf').ruta, null)
})
