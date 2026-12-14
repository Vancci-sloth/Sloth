import assert from 'node:assert/strict'
import test from 'node:test'
import { crearRelevo, type PaginaDelRelevo } from './relevo.ts'

/** Una página de mentira que apunta lo que le llega a su depurador. */
function probar(enviar?: PaginaDelRelevo['enviar']) {
  const enviados: { metodo: string; sesion?: string }[] = []
  const parametros: Record<string, unknown>[] = []
  const carpetas: (string | null)[] = []
  const salida: Record<string, unknown>[] = []
  const pagina: PaginaDelRelevo = {
    enviar: async (metodo, params, sesion, abandono) => {
      enviados.push({ metodo, sesion })
      parametros.push(params)
      return enviar ? enviar(metodo, params, sesion, abandono) : { ok: metodo }
    },
    id: async () => 'PAGINA',
    url: () => 'https://example.com/',
    titulo: () => 'Ejemplo',
    agente: () => 'Mozilla/5.0',
    descargas: (c) => void carpetas.push(c)
  }
  const relevo = crearRelevo(pagina, (t) => salida.push(JSON.parse(t)))
  const mandar = async (c: Record<string, unknown>) => {
    relevo.recibir(JSON.stringify(c))
    await new Promise((r) => setTimeout(r, 0))
  }
  return { relevo, enviados, parametros, carpetas, salida, mandar }
}

test('Playwright ve un navegador con una sola página: la anuncia después de contestar a setAutoAttach', async () => {
  const { salida, mandar } = probar()
  await mandar({ id: 1, method: 'Target.setAutoAttach', params: { autoAttach: true } })
  assert.deepEqual(salida[0], { id: 1, result: {} })
  assert.equal(salida[1].method, 'Target.attachedToTarget')
  const params = salida[1].params as { sessionId: string; targetInfo: { targetId: string; type: string; url: string } }
  assert.equal(params.targetInfo.targetId, 'PAGINA')
  assert.equal(params.targetInfo.type, 'page')
  // Una segunda vez no anuncia otra.
  await mandar({ id: 2, method: 'Target.setAutoAttach', params: { autoAttach: true } })
  assert.equal(salida.length, 3)
})

test('lo de la página va a su depurador; lo de sus marcos, con su sesión; lo del navegador no llega a la página', async () => {
  const { enviados, salida, mandar } = probar()
  await mandar({ id: 1, method: 'Target.setAutoAttach' })
  const pagina = (salida[1].params as { sessionId: string }).sessionId
  await mandar({ id: 2, method: 'Page.enable', sessionId: pagina })
  await mandar({ id: 3, method: 'Runtime.runIfWaitingForDebugger', sessionId: pagina })
  await mandar({ id: 4, method: 'Runtime.runIfWaitingForDebugger', sessionId: 'MARCO-1' })
  await mandar({ id: 5, method: 'Browser.getVersion' })
  // La página ya corre: su runIfWaitingForDebugger no se manda; el del marco sí, o se quedaría congelado.
  assert.deepEqual(enviados, [{ metodo: 'Page.enable', sesion: undefined }, { metodo: 'Runtime.runIfWaitingForDebugger', sesion: 'MARCO-1' }])
  assert.deepEqual(salida.find((m) => m.id === 2), { id: 2, result: { ok: 'Page.enable' }, sessionId: pagina })
  assert.equal((salida.find((m) => m.id === 5)!.result as { product: string }).product, 'Electron')
})

test('no se une a otra página ni abre pestañas: lo dice como error de CDP', async () => {
  const { salida, mandar } = probar()
  await mandar({ id: 1, method: 'Target.attachToTarget', params: { targetId: 'OTRA' } })
  await mandar({ id: 2, method: 'Target.createTarget', params: { url: 'about:blank' } })
  assert.match((salida[0].error as { message: string }).message, /solo tiene la página del hilo/)
  assert.match((salida[1].error as { message: string }).message, /Target.createTarget/)
})

test('los eventos de la página llegan a cada sesión de página, y no antes de que Playwright se una', async () => {
  const { relevo, salida, mandar } = probar()
  relevo.evento('Page.loadEventFired', {})
  assert.equal(salida.length, 0)
  await mandar({ id: 1, method: 'Target.setAutoAttach' })
  await mandar({ id: 2, method: 'Target.attachToTarget', params: { targetId: 'PAGINA' } })
  const otra = (salida.find((m) => m.id === 2)!.result as { sessionId: string }).sessionId
  salida.length = 0
  relevo.evento('Page.loadEventFired', {})
  relevo.evento('Runtime.consoleAPICalled', {}, 'MARCO-1')
  assert.deepEqual(
    salida.map((m) => [m.method, m.sessionId]),
    [
      ['Page.loadEventFired', 'sloth-pagina'],
      ['Page.loadEventFired', otra],
      ['Runtime.consoleAPICalled', 'MARCO-1']
    ]
  )
})

test('una sesión de más solo recibe la red y la consola si las pidió', async () => {
  const { relevo, salida, mandar } = probar()
  await mandar({ id: 1, method: 'Target.setAutoAttach' })
  await mandar({ id: 2, method: 'Target.attachToTarget', params: { targetId: 'PAGINA' } })
  const otra = (salida.find((m) => m.id === 2)!.result as { sessionId: string }).sessionId
  salida.length = 0
  relevo.evento('Network.requestWillBeSent', {})
  relevo.evento('Runtime.consoleAPICalled', {})
  assert.deepEqual(salida.map((m) => m.sessionId), ['sloth-pagina', 'sloth-pagina'])
  await mandar({ id: 3, method: 'Network.enable', sessionId: otra })
  salida.length = 0
  relevo.evento('Network.requestWillBeSent', {})
  relevo.evento('Runtime.consoleAPICalled', {})
  assert.deepEqual(salida.map((m) => [m.method, m.sessionId]), [['Network.requestWillBeSent', 'sloth-pagina'], ['Network.requestWillBeSent', otra], ['Runtime.consoleAPICalled', 'sloth-pagina']])
})

test('las descargas del agente no tocan la sesión de la interfaz: se piden a la página, y sus avisos llegan como del navegador', async () => {
  const { relevo, enviados, parametros, carpetas, salida, mandar } = probar()
  await mandar({ id: 1, method: 'Target.setAutoAttach' })
  salida.length = 0
  // Sin pedir los avisos, no llegan.
  relevo.evento('Page.downloadWillBegin', { guid: 'a' })
  assert.equal(salida.length, 0)
  await mandar({ id: 2, method: 'Browser.setDownloadBehavior', params: { behavior: 'allowAndName', browserContextId: 'sloth', downloadPath: 'C:\\tmp\\pw', eventsEnabled: true } })
  // `Browser.setDownloadBehavior` sin contexto cambiaría dónde baja la interfaz de Sloth.
  assert.deepEqual(enviados, [{ metodo: 'Page.setDownloadBehavior', sesion: undefined }])
  assert.deepEqual(parametros[0], { behavior: 'default' })
  assert.deepEqual(carpetas, ['C:\\tmp\\pw'])
  salida.length = 0
  relevo.evento('Page.downloadWillBegin', { guid: 'b' })
  relevo.evento('Page.downloadProgress', { guid: 'b', state: 'completed' })
  assert.deepEqual(salida, [{ method: 'Browser.downloadWillBegin', params: { guid: 'b' } }, { method: 'Browser.downloadProgress', params: { guid: 'b', state: 'completed' } }])
  await mandar({ id: 3, method: 'Browser.setDownloadBehavior', params: { behavior: 'deny' } })
  assert.deepEqual(parametros[1], { behavior: 'deny' })
  assert.deepEqual(carpetas, ['C:\\tmp\\pw', null])
})

test('cada conexión apaga Runtime una vez antes de encenderlo, y el mundo vacío de Playwright corre de inmediato', async () => {
  const { enviados, parametros, salida, mandar } = probar()
  await mandar({ id: 1, method: 'Target.setAutoAttach' })
  const sessionId = (salida[1].params as { sessionId: string }).sessionId
  await mandar({ id: 2, method: 'Runtime.enable', sessionId })
  await mandar({ id: 3, method: 'Runtime.enable', sessionId })
  // El de un marco va tal cual.
  await mandar({ id: 4, method: 'Runtime.enable', sessionId: 'MARCO-1' })
  assert.deepEqual(enviados.map((e) => e.metodo), ['Runtime.disable', 'Runtime.enable', 'Runtime.enable', 'Runtime.enable'])
  assert.deepEqual(salida.find((m) => m.id === 2), { id: 2, result: { ok: 'Runtime.enable' }, sessionId })
  await mandar({ id: 5, method: 'Page.addScriptToEvaluateOnNewDocument', params: { source: '', worldName: 'utilidad' }, sessionId })
  await mandar({ id: 6, method: 'Page.addScriptToEvaluateOnNewDocument', params: { source: 'window.x = 1' }, sessionId })
  assert.deepEqual(parametros.slice(-2), [{ source: '', worldName: 'utilidad', runImmediately: true }, { source: 'window.x = 1' }])
})

test('hasta contestar el árbol de marcos, lo demás de la página espera', async () => {
  let soltarArbol!: () => void
  const arbol = new Promise<void>((ok) => (soltarArbol = ok))
  const { enviados, salida, mandar } = probar(async (metodo) => {
    if (metodo === 'Page.getFrameTree') await arbol
    return { ok: metodo }
  })
  await mandar({ id: 1, method: 'Target.setAutoAttach' })
  const sessionId = (salida[1].params as { sessionId: string }).sessionId
  salida.length = 0
  await mandar({ id: 2, method: 'Page.enable', sessionId })
  await mandar({ id: 3, method: 'Page.getFrameTree', sessionId })
  await mandar({ id: 4, method: 'Runtime.enable', sessionId })
  // Con esto se entera Playwright de una página caída: no espera.
  await mandar({ id: 5, method: 'Inspector.enable', sessionId })
  assert.deepEqual(enviados.map((e) => e.metodo), ['Page.enable', 'Page.getFrameTree', 'Inspector.enable'])
  soltarArbol()
  await new Promise((r) => setTimeout(r, 0))
  assert.deepEqual(salida.map((m) => m.id), [2, 5, 3, 4])
  assert.deepEqual(enviados.map((e) => e.metodo).slice(3), ['Runtime.disable', 'Runtime.enable'])
})

test('lo mandado a un marco que se fue deja de esperarse, y al cerrarse la conexión, todo lo pendiente', async () => {
  const abandonos: Promise<unknown>[] = []
  const { relevo, salida, mandar } = probar((_metodo, _params, _sesion, abandono) => {
    abandonos.push(abandono!)
    // Chromium nunca contesta.
    return Promise.race([new Promise(() => {}), abandono!])
  })
  await mandar({ id: 1, method: 'Target.setAutoAttach' })
  const sessionId = (salida[1].params as { sessionId: string }).sessionId
  await mandar({ id: 2, method: 'Input.dispatchMouseEvent', sessionId: 'MARCO-1' })
  await mandar({ id: 3, method: 'Page.captureScreenshot', sessionId })
  assert.equal(salida.some((m) => m.id === 2 || m.id === 3), false)
  relevo.evento('Target.detachedFromTarget', { sessionId: 'MARCO-1' }, undefined)
  await new Promise((r) => setTimeout(r, 0))
  assert.match((salida.find((m) => m.id === 2)!.error as { message: string }).message, /ya no está/)
  assert.equal(salida.some((m) => m.id === 3), false)
  relevo.cerrar()
  await new Promise((r) => setTimeout(r, 0))
  assert.match((salida.find((m) => m.id === 3)!.error as { message: string }).message, /Se cerró la conexión/)
  await assert.rejects(abandonos[1])
})

test('las cookies del navegador van a las del perfil de la página: así funciona context.request de Playwright', async () => {
  const { enviados, salida, mandar } = probar()
  await mandar({ id: 1, method: 'Storage.getCookies', params: { browserContextId: undefined } })
  await mandar({ id: 2, method: 'Storage.setCookies', params: { cookies: [] } })
  await mandar({ id: 3, method: 'Storage.clearCookies' })
  assert.deepEqual(enviados, [{ metodo: 'Network.getAllCookies', sesion: undefined }, { metodo: 'Network.setCookies', sesion: undefined }, { metodo: 'Network.clearBrowserCookies', sesion: undefined }])
  assert.deepEqual(salida[0], { id: 1, result: { ok: 'Network.getAllCookies' } })
})

test('el agente no abre archivos de la computadora, páginas internas ni scripts; lo demás sí llega a la página', async () => {
  const { enviados, salida, mandar } = probar()
  await mandar({ id: 1, method: 'Target.setAutoAttach' })
  const sessionId = (salida[1].params as { sessionId: string }).sessionId
  for (const [id, url] of [[2, 'file:///C:/Users/ana/secreto.txt'], [3, ' JavaScript:alert(1)'], [4, 'chrome://settings'], [5, 'view-source:https://x.com'], [7, 'fi\tle:///C:/Windows/win.ini'], [8, 'java\nscript:alert(1)'], [9, '\u0000file:///etc/passwd']] as const) {
    await mandar({ id, method: 'Page.navigate', params: { url }, sessionId })
    const r = salida.find((m) => m.id === id) as { error?: { message: string } }
    assert.match(r.error?.message ?? '', /no abre/, url)
  }
  assert.equal(enviados.filter((e) => e.metodo === 'Page.navigate').length, 0)
  await mandar({ id: 6, method: 'Page.navigate', params: { url: 'https://example.com/file:x' }, sessionId })
  assert.equal(enviados.filter((e) => e.metodo === 'Page.navigate').length, 1)
})

test('si Page.setDownloadBehavior falla en Electron, el relevo anota igual la carpeta y no tumba connectOverCDP', async () => {
  const { carpetas, salida, mandar } = probar(async (metodo) => {
    if (metodo === 'Page.setDownloadBehavior') throw new Error('Browser context management is not supported.')
    return { ok: metodo }
  })
  await mandar({ id: 1, method: 'Browser.setDownloadBehavior', params: { behavior: 'allowAndName', downloadPath: '/tmp/voz', eventsEnabled: true } })
  assert.deepEqual(carpetas, ['/tmp/voz'])
  assert.deepEqual(salida[0], { id: 1, result: {} })
})
