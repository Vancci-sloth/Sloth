import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { test, type TestContext } from 'node:test'
import { chromium, type Browser, type Locator, type Page } from 'playwright-core'
import type { TrabajoFlow } from '../shared/types.ts'
import { chromiumDelSistema } from './chromium.ts'
import type { CuentaFlow } from './flow/cuentas.ts'
import { type EnFlow, flow } from './flow/index.ts'
import { bajar, bajarLoHecho, botonModelos, elegirFormato, elegirModelo, esperar, mirarEnvios, ponerAportar, Rechazado, SinConexion, SinModelo } from './flow/pagina.ts'

// La resiliencia de red de Flow (#42) sin Google: la fila con una página de Flow de mentira y el reloj de mentira, la
// descarga con un CDP de mentira, y `mirarEnvios` con un Chromium de verdad y la red frenada por CDP.

/** Deja correr lo que quedó pendiente (promesas y E/S) sin mover el reloj de mentira. */
const vaciar = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
}

/** Donde empieza el reloj de mentira; los tiempos de las pruebas van desde aquí. */
const INICIO = Date.UTC(2026, 10, 23, 16)
/** Lo que lleva el reloj de mentira desde `INICIO`, en ms. */
const pasado = () => Date.now() - INICIO

/** Mueve el reloj de mentira de segundo en segundo, dejando correr lo que despierta en cada uno. */
async function avanzar(t: TestContext, ms: number) {
  for (let i = 0; i < ms; i += 1000) {
    t.mock.timers.tick(1000)
    await vaciar()
  }
}

/** Un pedido de lo que haría `generarEnFlow`. */
type Pedido = { prompt: string; cuenta: string; carpeta: string }

/** Flow con la cuenta de la voz y `otras`, y `generar` en lugar de la página de Flow. Empieza el reloj en `INICIO`. */
async function filaDeLaVoz(t: TestContext, generar: (p: Pedido) => Promise<void>, otras: string[] = []) {
  const app = await mkdtemp(join(tmpdir(), 'sloth-flow-red-'))
  t.after(() => rm(app, { recursive: true, force: true }))
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: INICIO })
  t.mock.method(Math, 'random', () => 0)
  const cuenta = (correo: string, deLaVoz: boolean): CuentaFlow => ({
    correo, deLaVoz, abrir: async () => {},
    // Cada cuenta pasa su correo como «navegador», para saber en cuál se generó.
    enEdge: (fn) => fn(correo as unknown as Browser)
  })
  const deFuera: Partial<EnFlow> = {
    paginaFlow: async (b) => ({ correo: b, screenshot: async () => {}, close: async () => {} }) as unknown as Page,
    ponerAportar: async () => {},
    leerSaldo: async () => null,
    cuentasFlow: (() => ({ lista: () => otras.map((c) => cuenta(c, false)), agregando: () => false, error: () => undefined })) as unknown as EnFlow['cuentasFlow'],
    generarEnFlow: async (b, _page, _proyecto, p, carpeta) => {
      await generar({ prompt: p.prompt, cuenta: b as unknown as string, carpeta })
      mkdirSync(carpeta, { recursive: true })
      const archivo = join(carpeta, 'hecha')
      // Un JPEG, o la cabecera de un MP4 si se pidió un video.
      writeFileSync(archivo, p.tipo === 'video' ? Buffer.from('\0\0\0\x18ftypmp42') : Buffer.from([0xff, 0xd8, 0xff, 0xe0]))
      return { creditos: 0, archivo }
    }
  }
  const voz = cuenta('voz@gmail.com', true)
  const servicio = flow(app, { cuenta: () => voz.correo, enEdge: voz.enEdge, abrirEnEdge: voz.abrir }, undefined, deFuera)
  const api = async (ruta: string, cuerpo?: object) => {
    const req = Object.assign(Readable.from(cuerpo ? [Buffer.from(JSON.stringify(cuerpo))] : []), { method: cuerpo ? 'POST' : 'GET', url: ruta })
    const partes: Buffer[] = []
    const res = Object.assign(new Writable({ write(trozo: Buffer, _e, listo) { partes.push(trozo); listo() } }), { writeHead() {} })
    await servicio.api(req as unknown as IncomingMessage, res as unknown as ServerResponse, ruta.split('?')[0])
    return JSON.parse(Buffer.concat(partes).toString())
  }
  const pedir = async (prompt: string): Promise<string> => (await api('/api/flow/generar', { tipo: 'imagen', prompt, salida: join(app, `${prompt}.jpg`) })).id
  const trabajo = (id: string): Promise<TrabajoFlow & { cargo?: string }> => api(`/api/flow/trabajos/${id}`)
  return { app, servicio, api, pedir, trabajo }
}

test('sin conexión, el pedido se reintenta solo a los 30, 60, 120 y 240 s, sin gastar, y tras el quinto se rinde', async (t) => {
  const llamadas: number[] = []
  const { pedir, trabajo, api, servicio } = await filaDeLaVoz(t, async () => {
    llamadas.push(pasado())
    throw new SinConexion('Flow no recibió la imagen (la conexión no dio). No se gastó nada.')
  })
  const id = await pedir('perezoso')
  await vaciar()
  let e = await trabajo(id)
  assert.equal(e.estado, 'en-fila')
  assert.match(e.aviso ?? '', /^Flow no recibió la imagen \(la conexión no dio\)\. No se gastó nada\. Sloth lo reintenta solo a las .* \(intento 2 de 5\), sin gastar créditos: no lo pidas otra vez\./)
  assert.equal(e.cuenta, undefined)
  // Que la red no diera no es culpa de la cuenta: no descansa.
  assert.equal((await api('/api/flow')).cuentas[0].descansa, undefined)
  await avanzar(t, 29_000)
  assert.deepEqual(llamadas, [0])
  await avanzar(t, 1000)
  assert.deepEqual(llamadas, [0, 30_000])
  assert.match((await trabajo(id)).aviso ?? '', /intento 3 de 5/)
  await avanzar(t, 450_000 - 30_000)
  assert.deepEqual(llamadas, [0, 30_000, 90_000, 210_000, 450_000])
  e = await trabajo(id)
  assert.equal(e.estado, 'error')
  assert.equal(e.aviso, undefined)
  assert.match(e.error ?? '', /No se gastó nada\. Lo intenté 5 veces y la conexión con Flow no dio\. Espera a que mejore y pídelo otra vez\./)
  // Y no queda nada colgado: no se vuelve a pedir y el servidor se puede reiniciar.
  await avanzar(t, 600_000)
  assert.equal(llamadas.length, 5)
  assert.equal(servicio.ocupado(), null)
})

test('el pedido que esperaba la red vuelve al frente de la fila, y al salir bien se le quita el aviso', async (t) => {
  const orden: string[] = []
  let fallos = 0
  const { pedir, trabajo } = await filaDeLaVoz(t, async ({ prompt }) => {
    orden.push(`${prompt}@${pasado() / 1000}`)
    if (prompt !== 'a' || fallos++) return
    // Tarda un segundo en fallar: «b» ya está en la fila, detrás.
    await new Promise((r) => setTimeout(r, 1000))
    throw new SinConexion('La conexión con Flow falló antes de pedirlo. No se gastó nada.')
  })
  const a = await pedir('a')
  const b = await pedir('b')
  await vaciar()
  // A los 35 s pueden los dos (la cuenta acabó su pausa y a «a» le toca reintentar): va primero el que esperaba.
  await avanzar(t, 120_000)
  assert.deepEqual(orden, ['a@0', 'a@35', 'b@65'])
  const hecho = await trabajo(a)
  assert.equal(hecho.estado, 'lista')
  assert.equal(hecho.aviso, undefined)
  assert.ok(hecho.archivo && existsSync(hecho.archivo))
  assert.equal((await trabajo(b)).estado, 'lista')
})

test('con dos fallos de red seguidos la fila va de uno en uno, y cuando uno sale bien vuelven a ir dos', async (t) => {
  const empiezan: string[] = []
  let enVuelo = 0
  let maximoEnCalma = 0
  let maximoDespues = 0
  let salioBien = false
  const { pedir } = await filaDeLaVoz(t, async ({ prompt, cuenta }) => {
    empiezan.push(`${prompt}@${cuenta.split('@')[0]}@${pasado() / 1000}`)
    if (empiezan.length <= 2) throw new SinConexion('La subida no entró. No se gastó nada.')
    enVuelo++
    if (salioBien) maximoDespues = Math.max(maximoDespues, enVuelo)
    else maximoEnCalma = Math.max(maximoEnCalma, enVuelo)
    await new Promise((r) => setTimeout(r, 40_000))
    enVuelo--
    salioBien = true
  }, ['otra@gmail.com'])
  await pedir('a')
  await vaciar()
  await pedir('b')
  await avanzar(t, 15_000)
  assert.deepEqual(empiezan, ['a@voz@0', 'b@otra@15'])
  await pedir('c')
  await pedir('d')
  await avanzar(t, 200_000)
  // «a» reintenta a los 30 s, solo y con el espacio de la calma (60 s); al salir bien (70 s), «b» y «c» van a la vez.
  assert.deepEqual(empiezan.slice(0, 5), ['a@voz@0', 'b@otra@15', 'a@voz@30', 'b@otra@90', 'c@voz@105'])
  assert.equal(maximoEnCalma, 1)
  assert.equal(maximoDespues, 2)
})

test('un video que Flow rechazó sin cobrar se pide solo una vez más; si lo rechaza otra vez, falla diciendo que no gastó', async (t) => {
  const llamadas: number[] = []
  let rechazos = 2
  const { api, trabajo, app } = await filaDeLaVoz(t, async () => {
    llamadas.push(pasado())
    if (rechazos-- > 0) throw new Rechazado('Flow no lo generó: No se ha podido generar el audio.', 'No se ha podido generar el audio.', 0)
  })
  const video = (nombre: string) => api('/api/flow/generar', { tipo: 'video', prompt: nombre, salida: join(app, `${nombre}.mp4`) })
  const { id } = await video('uno')
  await vaciar()
  let e = await trabajo(id)
  assert.equal(e.estado, 'en-fila')
  assert.match(e.aviso ?? '', /No gastó créditos: Sloth lo pide una vez más, no lo pidas tú\./)
  // No es culpa de la cuenta: no descansa, y lo toma ella misma tras su pausa.
  assert.equal((await api('/api/flow')).cuentas[0].descansa, undefined)
  await avanzar(t, 60_000)
  assert.equal(llamadas.length, 2)
  e = await trabajo(id)
  assert.equal(e.estado, 'error')
  assert.equal(e.aviso, undefined)
  assert.match(e.error ?? '', /Sloth ya lo pidió dos veces\. No gastó créditos/)
  assert.equal((e as { cargo?: string }).cargo, undefined)
  // El siguiente video rechazado una sola vez sale a la segunda.
  rechazos = 1
  const otro = await video('dos')
  await avanzar(t, 120_000)
  e = await trabajo(otro.id)
  assert.equal(e.estado, 'lista')
  assert.equal(e.aviso, undefined)
})

test('«actividad inusual» sin saldo confirmado conserva el cargo incierto y no reenvía el video', async (t) => {
  const cuentas: string[] = []
  const { api, trabajo, app } = await filaDeLaVoz(t, async ({ cuenta }) => {
    cuentas.push(cuenta)
    if (cuenta === 'voz@gmail.com') throw new Rechazado('Flow no lo generó: Notamos actividad inusual.', 'Notamos actividad inusual.', null)
  }, ['otra@gmail.com'])
  const { id } = await api('/api/flow/generar', { tipo: 'video', prompt: 'clip', salida: join(app, 'clip.mp4') })
  await avanzar(t, 180_000)
  assert.deepEqual(cuentas, ['voz@gmail.com'])
  const e = await trabajo(id)
  assert.equal(e.estado, 'error')
  assert.equal(e.cargo, 'incierto')
  assert.equal(e.cuenta, 'voz@gmail.com')
  // La que Google vio rara descansa como frenada; las demás van con calma 20 minutos, no una hora.
  const estado = await api('/api/flow')
  assert.equal(estado.cuentas[0].descansa.motivo, 'frenada')
  const ajustes = JSON.parse(readFileSync(join(app, 'data', 'flow', 'ajustes.json'), 'utf8')) as { calmaHasta: number }
  assert.ok(ajustes.calmaHasta >= INICIO + 20 * 60_000 && ajustes.calmaHasta < INICIO + 21 * 60_000)
})

test('«actividad inusual» con el saldo más bajo sí cobró: no pasa a otra cuenta', async (t) => {
  const cuentas: string[] = []
  const { api, trabajo, app } = await filaDeLaVoz(t, async ({ cuenta }) => {
    cuentas.push(cuenta)
    throw new Rechazado('Flow no lo generó: Notamos actividad inusual.', 'Notamos actividad inusual.', 10)
  }, ['otra@gmail.com'])
  const { id } = await api('/api/flow/generar', { tipo: 'video', prompt: 'clip', salida: join(app, 'clip.mp4') })
  await avanzar(t, 120_000)
  assert.deepEqual(cuentas, ['voz@gmail.com'])
  const e = (await trabajo(id)) as TrabajoFlow & { cargo?: string }
  assert.equal(e.estado, 'error')
  assert.equal(e.cargo, 'cobrado')
  assert.match(e.error ?? '', /Flow cobró 10 créditos/)
})

test('una cuenta que no tiene el modelo no descansa: el pedido pasa a otra, y si ninguna lo tiene, dice cuáles hay', async (t) => {
  const cuentas: string[] = []
  let conModelo = 'otra@gmail.com'
  const { api, trabajo, pedir } = await filaDeLaVoz(t, async ({ cuenta }) => {
    cuentas.push(cuenta)
    if (cuenta !== conModelo) throw new SinModelo('Flow ya no tiene Nano Banana 3. Hoy tiene: Nano Banana 2.1. No se generó nada.')
  }, ['otra@gmail.com'])
  const id = await pedir('a')
  await avanzar(t, 60_000)
  assert.deepEqual(cuentas, ['voz@gmail.com', 'otra@gmail.com'])
  assert.equal((await trabajo(id)).estado, 'lista')
  assert.equal((await api('/api/flow')).cuentas[0].descansa, undefined)
  conModelo = 'ninguna'
  const otro = await pedir('b')
  await avanzar(t, 180_000)
  const e = await trabajo(otro)
  assert.equal(e.estado, 'error')
  assert.match(e.error ?? '', /Flow ya no tiene Nano Banana 3\. Hoy tiene: Nano Banana 2\.1\..*Ninguna cuenta de Google puede generarlo ahora/)
})

/** Una página de mentira para `bajarLoHecho`: solo espera, con el reloj de mentira. */
function paginaQueEspera(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: INICIO })
  return { keyboard: { press: async () => {} }, waitForTimeout: async (ms: number) => void t.mock.timers.tick(ms) } as unknown as Page
}

test('un video ya pagado cuyo enlace tarda se sigue intentando con un minuto entre intentos, recargando, hasta que baja', async (t) => {
  const page = paginaQueEspera(t)
  const intentos: number[] = []
  let recargas = 0
  const archivo = await bajarLoHecho(page, 'video', async () => {
    intentos.push(pasado() / 1000)
    if (intentos.length < 5) throw new Error('Lo generado dejó de bajar (90 s sin llegar nada).')
    return 'clip.mp4'
  }, async () => void recargas++)
  assert.equal(archivo, 'clip.mp4')
  // El segundo, pronto (pudo ser el menú); los demás, a un minuto.
  assert.deepEqual(intentos, [0, 5, 65, 125, 185])
  assert.equal(recargas, 3)
})

test('un video cuyo enlace no llega en 12 minutos falla diciendo que ya se pagó; una imagen, al tercer intento', async (t) => {
  const page = paginaQueEspera(t)
  let intentos = 0
  const nunca = async () => {
    intentos++
    throw new Error('Lo generado dejó de bajar (90 s sin llegar nada).')
  }
  await assert.rejects(bajarLoHecho(page, 'video', nunca, async () => {}), /dejó de bajar.*Ya se hizo \(y se pagó\) en el proyecto de Flow de Sloth: no lo pidas otra vez/)
  // A los 0 y 5 s, y luego cada minuto hasta pasar los 12 desde el primer fallo.
  assert.equal(intentos, 14)
  assert.ok(pasado() >= 12 * 60_000 && pasado() < 13 * 60_000)
  intentos = 0
  await assert.rejects(bajarLoHecho(page, 'imagen', nunca, async () => {}), /Ya se hizo en el proyecto de Flow de Sloth/)
  assert.equal(intentos, 3)
})

test('sin red en el primer pedido de una cuenta, «Ayudar a mejorar Flow» falla con SinConexion, y lo demás no', async () => {
  const conError = (mensaje: string) => ({ goto: async () => { throw new Error(mensaje) } }) as unknown as Page
  await assert.rejects(ponerAportar(conError('page.goto: net::ERR_INTERNET_DISCONNECTED at https://flow.google.com/'), false), (e: Error) => e instanceof SinConexion && /No se gastó nada/.test(e.message))
  await assert.rejects(ponerAportar(conError('Flow cambió su menú'), false), (e: Error) => !(e instanceof SinConexion))
})

/**
 * Un proyecto de Flow de mentira para `esperar`: la primera tarjeta enseña `antes` (sin % ni imagen, como una que falló)
 * y, al recargar, `despues` (`lista`: con su imagen).
 */
function proyecto(t: TestContext, antes: string, despues: { texto: string; lista: boolean }) {
  t.mock.timers.enable({ apis: ['Date'], now: INICIO })
  let recargas = 0
  const page = {
    url: () => 'https://flow.google.com/project/p1',
    goto: async () => void recargas++,
    waitForLoadState: async () => {},
    waitForTimeout: async (ms: number) => void t.mock.timers.tick(ms),
    locator: () => ({ first: () => ({ waitFor: async () => { throw new Error('sin novedades') } }) })
  } as unknown as Page
  const ahora = () => (recargas ? despues : { texto: antes, lista: false })
  const tarjeta = {
    waitFor: async () => {},
    // Con argumento, lo que mira `esperar`; sin él, el texto (`textoDe`).
    evaluate: async (_fn: unknown, video?: boolean) => (video === undefined ? ahora().texto : { avanza: false, ...ahora() })
  } as unknown as Locator
  return { page, tarjeta, recargas: () => recargas }
}

test('una tarjeta fallida que al recargar ya no está no baja la del pedido anterior: se rechaza con lo que decía', async (t) => {
  const p = proyecto(t, 'Error No se ha podido generar esta imagen. No se te ha cobrado por esta generación.', { texto: 'Perezoso en taza', lista: true })
  await assert.rejects(esperar(p.page, p.tarjeta, 'imagen', 'Perezoso en taza'), (e: Error) => e instanceof Rechazado && /No se ha podido generar esta imagen/.test(e.message))
  assert.equal(p.recargas(), 1)
})

test('una tarjeta quieta que al recargar está hecha se da por lista', async (t) => {
  const p = proyecto(t, 'Perezoso nuevo', { texto: 'Perezoso nuevo', lista: true })
  await esperar(p.page, p.tarjeta, 'imagen', 'Perezoso en taza')
  assert.equal(p.recargas(), 1)
})

/**
 * Una descarga de mentira: la página trae el archivo (el CDP de la página avisa de cada trozo que llega) y luego lo da
 * como descarga de Playwright (`llegaArchivo`), como Flow desde diciembre de 2026.
 */
function descarga(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: INICIO })
  let soltado = false
  const cdp = Object.assign(new EventEmitter(), { send: async () => {}, detach: async () => { soltado = true } })
  const page = Object.assign(new EventEmitter(), {
    context: () => ({ newCDPSession: async () => cdp }),
    // La opción de bajar, siempre a la vista (`hallar` de `server/curar.ts` la busca así).
    getByRole: () => ({ filter: () => ({ first: () => ({ isVisible: async () => true, click: async () => {} }) }) }),
    locator: () => ({})
  }) as unknown as Page
  const tarjeta = { click: async () => {} } as unknown as Locator
  const carpeta = join(tmpdir(), `sloth-flow-bajada-${process.pid}`)
  t.after(() => rm(carpeta, { recursive: true, force: true }))
  let fin: { ok?: string; mal?: string } | undefined
  const empezar = async () => {
    void bajar(page, tarjeta, carpeta).then((ok) => void (fin = { ok }), (e: Error) => void (fin = { mal: e.message }))
    await vaciar()
  }
  const llega = () => cdp.emit('Network.dataReceived', { dataLength: 1000 })
  const llegaArchivo = async (fallo: string | null = null) => {
    ;(page as unknown as EventEmitter).emit('download', {
      suggestedFilename: () => 'Perezoso_en_taza_1a2b.mp4',
      saveAs: async (ruta: string) => void writeFileSync(ruta, 'mp4'),
      failure: async () => fallo
    })
    await vaciar()
  }
  return { empezar, llega, llegaArchivo, carpeta, fin: () => fin, soltado: () => soltado, oyentes: () => (page as unknown as EventEmitter).listenerCount('download') }
}

test('una descarga que la página trae lenta pero avanzando se espera aunque pase de 90 s, y suelta su CDP al acabar', async (t) => {
  const d = descarga(t)
  await d.empezar()
  for (let s = 1; s <= 10; s++) {
    await avanzar(t, 60_000)
    d.llega()
  }
  assert.equal(d.fin(), undefined)
  await d.llegaArchivo()
  assert.deepEqual(d.fin(), { ok: join(d.carpeta, 'Perezoso_en_taza_1a2b.mp4') })
  assert.equal(existsSync(join(d.carpeta, 'Perezoso_en_taza_1a2b.mp4')), true)
  assert.equal(d.soltado(), true)
  assert.equal(d.oyentes(), 0)
})

test('una descarga que deja de recibir bytes falla a los 90 s sin nada nuevo', async (t) => {
  const d = descarga(t)
  await d.empezar()
  await avanzar(t, 10_000)
  d.llega()
  await avanzar(t, 89_000)
  assert.equal(d.fin(), undefined)
  await avanzar(t, 1000)
  assert.match(d.fin()?.mal ?? '', /dejó de bajar \(90 s sin llegar nada\)/)
  assert.equal(d.soltado(), true)
  assert.equal(d.oyentes(), 0)
})

test('una descarga sin ningún byte falla a los 90 s', async (t) => {
  const d = descarga(t)
  await d.empezar()
  await avanzar(t, 89_000)
  assert.equal(d.fin(), undefined)
  await avanzar(t, 1000)
  assert.match(d.fin()?.mal ?? '', /dejó de bajar/)
})

test('una descarga que no acaba falla a los 15 minutos aunque sigan llegando bytes', async (t) => {
  const larga = descarga(t)
  await larga.empezar()
  for (let s = 1; !larga.fin() && s < 100; s++) {
    await avanzar(t, 30_000)
    larga.llega()
  }
  assert.match(larga.fin()?.mal ?? '', /no bajó en 15 minutos/)
})

test('una descarga que Edge no completa falla en el momento, con lo que dijo', async (t) => {
  const d = descarga(t)
  await d.empezar()
  await d.llegaArchivo('canceled')
  assert.match(d.fin()?.mal ?? '', /Edge no bajó lo generado \(canceled\)/)
})

const exe = chromiumDelSistema(false)
test('mirarEnvios: con la red frenada, un envío en vuelo no es quietud; sin red, sí; y lo que salió antes no lo ve', { skip: exe ? false : 'no hay Chromium en esta máquina', timeout: 60_000 }, async (t) => {
  // Google, de mentira: cada POST tarda en responder, y la red, además, va frenada por CDP.
  const servidor = createServer((req, res) => {
    if (req.method === 'GET') return res.end('<!doctype html><title>Flow</title>')
    req.resume()
    req.on('end', () => setTimeout(() => res.end('ok'), 1500))
  })
  await new Promise<void>((r) => servidor.listen(0, '127.0.0.1', r))
  t.after(() => servidor.close())
  const url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/`
  const b = await chromium.launch({ executablePath: exe, headless: true })
  t.after(() => b.close())
  const page = await b.newPage()
  await page.goto(url)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  // Unos 25 kB/s de subida y medio segundo de latencia: 60 kB tardan unos segundos en salir.
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 500, downloadThroughput: 25_000, uploadThroughput: 25_000 })
  const mandar = (kb: number) => page.evaluate((n) => void fetch('/subir', { method: 'POST', body: 'x'.repeat(n * 1000) }).catch(() => {}), kb)
  const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))

  const envios = mirarEnvios(page)
  t.after(() => envios.soltar())
  await espera(800)
  assert.ok(envios.quieta() >= 500, 'sin mandar nada, la página está quieta')
  await mandar(60)
  for (let i = 0; i < 4; i++) {
    await espera(500)
    assert.equal(envios.quieta(), 0, 'mientras la subida va, no está quieta')
  }
  // Un GET no es un envío.
  await page.evaluate(() => void fetch('/otra'))
  await page.waitForFunction(() => performance.getEntriesByType('resource').some((r) => r.name.endsWith('/subir')), null, { timeout: 30_000 })
  await espera(300)
  const tras = envios.quieta()
  await espera(1000)
  assert.ok(envios.quieta() >= tras + 800, 'al acabar la subida, la quietud crece')

  // Sin red, el envío falla en el momento: eso es una caída, y la quietud empieza a contar.
  await cdp.send('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
  await mandar(10)
  await espera(1200)
  assert.ok(envios.quieta() >= 800, 'sin red, nada queda en vuelo')

  // Un envío que salió antes de empezar a mirar no cuenta: por eso `subir` y `aparece` miran desde antes de mandar.
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 500, downloadThroughput: 25_000, uploadThroughput: 25_000 })
  await mandar(60)
  await espera(300)
  const tarde = mirarEnvios(page)
  t.after(() => tarde.soltar())
  await espera(1000)
  assert.equal(envios.quieta(), 0)
  assert.ok(tarde.quieta() >= 800, 'el que empezó a mirar tarde no lo ve en vuelo')
})

test('un modelo que Flow ya no tiene falla al momento diciendo cuáles hay, sin parecer la red', { skip: exe ? false : 'no hay Chromium en esta máquina', timeout: 60_000 }, async (t) => {
  const b = await chromium.launch({ executablePath: exe, headless: true })
  t.after(() => b.close())
  const page = await b.newPage()
  // El menú de modelos de video como lo enseñaba Flow el 3 de diciembre de 2026.
  const opcion = (nombre: string, aviso = '') => `<button role="menuitem" onclick="document.title='${nombre}'"><span>${nombre}</span>${aviso && `<div>${aviso}</div>`}</button>`
  const sale = 'Dejará de estar disponible el 5 dic'
  await page.setContent(`<div role="menu">${opcion('Omni 1.2 Flash')}${opcion('Omni 1.1 Flash', sale)}${opcion('Veo 3.1 - Lite')}${opcion('Veo 3.1 - Fast', sale)}</div>`)
  await elegirModelo(page, 'Omni 1.1 Flash')
  assert.equal(await page.title(), 'Omni 1.1 Flash', 'mientras esté, se elige aunque diga que se va')

  await page.setContent(`<div role="menu">${opcion('Omni 1.2 Flash')}${opcion('🍌 Nano Banana 3')}${opcion('Veo 3.1 - Lite')}</div>`)
  // Un `Error` y no el `TimeoutError` del clic: ese parecía la red y se reintentaba.
  await assert.rejects(elegirModelo(page, 'Veo 3.1 - Fast'), (e: Error) => e instanceof SinModelo && e.name === 'Error' && e.message === 'Flow ya no tiene Veo 3.1 - Fast. Hoy tiene: Omni 1.2 Flash, Nano Banana 3, Veo 3.1 - Lite. No se generó nada.')
})

test('la proporción de una imagen se elige en su menú, y la de un video en sus botones', { skip: exe ? false : 'no hay Chromium en esta máquina', timeout: 60_000 }, async (t) => {
  const b = await chromium.launch({ executablePath: exe, headless: true })
  t.after(() => b.close())
  const page = await b.newPage()
  const flecha = '<mat-icon>arrow_drop_down</mat-icon>'
  // El panel de Imagen como lo enseña Flow desde el 4 de diciembre de 2026: la proporción es un menú, antes del de modelos.
  const opcion = (f: string, nombre: string) => `<button role="menuitemradio" onclick="elegir('${f}')"><svg><title>icono</title></svg><span class="label">${f}</span><span class="caption"> ${nombre} </span></button>`
  const panel = (opciones: string) => `
    <flow-aspect-ratio-menu><button class="aspect-ratio-menu-trigger" onclick="abiertos++; menu.hidden = false"><span id="puesta">9:16</span>${flecha}</button></flow-aspect-ratio-menu>
    <button id="modelos" onclick="document.title = 'modelos'">🍌 Nano Banana 2.1 ${flecha}</button>
    <div role="menu" id="menu" hidden>${opciones}</div>
    <script>
      var abiertos = 0
      function elegir(f) { setTimeout(() => { puesta.textContent = f; menu.hidden = true }, 300) }
    </script>`
  const todas = opcion('21:9', 'Cine') + opcion('16:9', 'Pantalla panorámica') + opcion('1:8', 'Rascacielos') + opcion('9:16', 'Historias') + opcion('1:1', 'Perfil')
  const puesta = () => page.locator('#puesta').innerText()
  const abiertos = () => page.evaluate('abiertos')

  await page.setContent(panel(todas))
  await elegirFormato(page, 'imagen', '16:9')
  assert.equal(await puesta(), '16:9')
  await elegirFormato(page, 'imagen', '1:1')
  assert.equal(await puesta(), '1:1', '«1:1» no es «21:9» ni «1:8»')
  assert.equal(await abiertos(), 2)
  await elegirFormato(page, 'imagen', '1:1')
  assert.equal(await abiertos(), 2, 'la que ya está puesta no abre el menú')
  await botonModelos(page).click()
  assert.equal(await page.title(), 'modelos', 'el menú de modelos no es el de las proporciones, que va antes con la misma flecha')

  // Un `Error` y no el `TimeoutError` del clic, que parecía la red y se reintentaba varios minutos.
  await page.setContent(panel(opcion('16:9', 'Pantalla panorámica') + opcion('9:16', 'Historias')))
  await assert.rejects(elegirFormato(page, 'imagen', '4:3'), (e: Error) => e.name === 'Error' && e.message === 'Flow ya no hace imágenes en 4:3. Hoy tiene: 16:9, 9:16. No se generó nada.')

  // Un video, y una imagen en la cuenta que aún tenga el panel de antes: botones con su icono.
  const boton = (icono: string) => `<button role="radio" onclick="document.title = '${icono}'"><mat-icon>${icono}</mat-icon></button>`
  await page.setContent(`${boton('crop_16_9')}${boton('crop_9_16')}${boton('crop_square')}<button id="modelos" onclick="document.title = 'modelos'">Veo 3.1 - Lite ${flecha}</button>`)
  await elegirFormato(page, 'video', '16:9')
  assert.equal(await page.title(), 'crop_16_9')
  await elegirFormato(page, 'imagen', '1:1')
  assert.equal(await page.title(), 'crop_square')
  await botonModelos(page).click()
  assert.equal(await page.title(), 'modelos')
})

test('un video terminado se reconoce tanto con play_circle (15 dic 2026) como con play_arrow o su hotbar, y no se confunde con una imagen', { skip: exe ? false : 'no hay Chromium en esta máquina', timeout: 60_000 }, async (t) => {
  const b = await chromium.launch({ executablePath: exe, headless: true })
  t.after(() => b.close())
  const page = await b.newPage()
  const tarjeta = page.locator('flow-tile-container').first()

  // Tarjeta de video actual de Flow (`fluid`, 15 de diciembre de 2026): icono `play_circle`.
  await page.setContent('<flow-tile-container><flow-video-tile><mat-icon>play_circle</mat-icon><span>El perro que escuchaba</span></flow-video-tile></flow-tile-container>')
  await esperar(page, tarjeta, 'video', 'sloth-01.jpg')

  // Tarjeta de video anterior: icono `play_arrow`.
  await page.setContent('<flow-tile-container><mat-icon>play_arrow</mat-icon><span>El perro que escuchaba</span></flow-tile-container>')
  await esperar(page, tarjeta, 'video', 'sloth-01.jpg')

  // Aunque Flow vuelva a cambiar el icono del pie, `<flow-video-tile>` con su botón de descarga ya está listo.
  await page.setContent('<flow-tile-container><flow-video-tile><button class="download-button"><mat-icon>download</mat-icon></button><span>El perro que escuchaba</span></flow-video-tile></flow-tile-container>')
  await esperar(page, tarjeta, 'video', 'sloth-01.jpg')

  // Mientras enseña el % (aunque ya tenga su contenedor), sigue esperando hasta que acaba.
  await page.setContent('<flow-tile-container><flow-video-tile><span>42 %</span></flow-video-tile></flow-tile-container>')
  setTimeout(() => void page.setContent('<flow-tile-container><flow-video-tile><mat-icon>play_circle</mat-icon><span>Listo</span></flow-video-tile></flow-tile-container>').catch(() => {}), 300)
  await esperar(page, tarjeta, 'video', 'sloth-01.jpg')
  assert.match(await tarjeta.innerText(), /Listo/)

  // La que aún genera (15 dic 2026, de noche) trae `play_circle` dentro de `<flow-pending-tile>`, a veces sin su % todavía:
  // no está lista hasta que la cambia la terminada.
  await page.setContent('<flow-tile-container><flow-video-tile><flow-pending-tile><flow-soupy-overlay></flow-soupy-overlay></flow-pending-tile><mat-icon>play_circle</mat-icon><span>A sloth in a misty rainforest</span></flow-video-tile></flow-tile-container>')
  setTimeout(() => void page.setContent('<flow-tile-container><flow-video-tile><img><flow-video-hotbar><button class="download-button"><mat-icon>download</mat-icon></button></flow-video-hotbar><mat-icon>play_circle</mat-icon><span>Terminado</span></flow-video-tile></flow-tile-container>').catch(() => {}), 2500)
  await esperar(page, tarjeta, 'video', 'sloth-01.jpg')
  assert.match(await tarjeta.innerText(), /Terminado/)

  // Una imagen (`<flow-image-tile>`, aunque tenga `.download-button`) no pasa por video terminado.
  await page.setContent('<flow-tile-container><flow-image-tile><button class="download-button"><mat-icon>download</mat-icon></button><span>sloth-01.jpg</span></flow-image-tile></flow-tile-container>')
  const esVideo = await tarjeta.evaluate((d) => {
    const texto = (d as HTMLElement).innerText
    return /play_(?:arrow|circle)\w*/.test(texto) || !!d.querySelector('flow-video-tile .download-button, flow-video-tile video')
  })
  assert.equal(esVideo, false)
})
