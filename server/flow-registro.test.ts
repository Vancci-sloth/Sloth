import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { test, type TestContext } from 'node:test'
import type { Browser, Page } from 'playwright-core'
import type { RegistroFlow, TrabajoFlowPublico } from '../shared/flow.ts'
import type { CuentaFlow } from './flow/cuentas.ts'
import { type EnFlow, flow } from './flow/index.ts'
import { SinEmpezar } from './flow/pagina.ts'

// El registro de los pedidos a Flow (#33) sin Google: una página de Flow de mentira que avanza por sus fases y falla
// donde se le pide, y un reinicio que es otro servicio sobre la misma carpeta.

const vaciar = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
}
async function avanzar(t: TestContext, ms: number) {
  for (let i = 0; i < ms; i += 1000) {
    t.mock.timers.tick(1000)
    await vaciar()
  }
}

/** Lo que hace la página de mentira con un pedido: falla en una fase, se queda colgada tras pedirlo, o acaba. */
type Guion = { falla?: 'configurar' | 'enviado' | 'descargar'; error?: Error; colgar?: boolean }
const MP4 = Buffer.from([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d])
const TIEMPO_VENCIDO = Object.assign(new Error("locator.click: Timeout 15000ms exceeded.\nCall log:\n  - waiting for locator('flow-tile-container').first()"), { name: 'TimeoutError' })

async function servicio(t: TestContext, app: string, guion: (cuenta: string) => Guion, otras: string[] = []) {
  const hechos: string[] = []
  const cuenta = (correo: string, deLaVoz: boolean): CuentaFlow => ({ correo, deLaVoz, abrir: async () => {}, enEdge: (fn) => fn(correo as unknown as Browser) })
  const deFuera: Partial<EnFlow> = {
    paginaFlow: async (b) => ({
      correo: b,
      url: () => 'https://flow.google.com/project/p1',
      locator: () => ({}),
      screenshot: async ({ path }: { path: string }) => writeFileSync(path, 'png'),
      close: async () => {}
    }) as unknown as Page,
    ponerAportar: async () => {},
    leerSaldo: async () => null,
    cuentasFlow: (() => ({ lista: () => otras.map((c) => cuenta(c, false)), agregando: () => false, error: () => undefined })) as unknown as EnFlow['cuentasFlow'],
    diagnosticarEnFlow: async (page, _proyecto, p) => [{ paso: 'costo', ok: true, detalle: `${(page as unknown as { correo: string }).correo} ${p.modelo} ${p.cuadros?.length ? 'fotogramas' : 'texto'}` }],
    generarEnFlow: async (b, _page, _proyecto, _p, carpeta, _alEntrar, alAvanzar) => {
      const correo = b as unknown as string
      const g = guion(correo)
      hechos.push(correo)
      alAvanzar?.('configurar')
      if (g.falla === 'configurar') throw g.error ?? new Error('Flow ya no tiene Veo 3.1 - Lite. No se generó nada.')
      alAvanzar?.('generar')
      if (g.colgar) await new Promise(() => {})
      if (g.falla === 'enviado') throw g.error ?? TIEMPO_VENCIDO
      alAvanzar?.('descargar')
      if (g.falla === 'descargar') throw g.error ?? new Error('Lo generado dejó de bajar. Ya se hizo (y se pagó) en el proyecto de Flow de Sloth: no lo pidas otra vez.')
      mkdirSync(carpeta, { recursive: true })
      writeFileSync(join(carpeta, 'hecho'), MP4)
      return { creditos: 10, archivo: join(carpeta, 'hecho') }
    }
  }
  const voz = cuenta('voz@gmail.com', true)
  const s = flow(app, { cuenta: () => voz.correo, enEdge: voz.enEdge, abrirEnEdge: voz.abrir }, undefined, deFuera)
  const api = async (ruta: string, cuerpo?: object): Promise<{ status: number; datos: TrabajoFlowPublico & { error?: string } }> => {
    const req = Object.assign(Readable.from(cuerpo ? [Buffer.from(JSON.stringify(cuerpo))] : []), { method: cuerpo ? 'POST' : 'GET', url: ruta })
    const partes: Buffer[] = []
    let status = 0
    const res = Object.assign(new Writable({ write(trozo: Buffer, _e, listo) { partes.push(trozo); listo() } }), { writeHead(n: number) { status = n } })
    await s.api(req as unknown as IncomingMessage, res as unknown as ServerResponse, ruta.split('?')[0])
    return { status, datos: JSON.parse(Buffer.concat(partes).toString()) }
  }
  const video = async (extra: object = {}) => (await api('/api/flow/generar', { tipo: 'video', prompt: 'un perezoso baila', salida: join(app, 'clip.mp4'), ...extra })).datos
  const trabajo = async (id: string) => (await api(`/api/flow/trabajos/${id}`)).datos
  return { api, video, trabajo, hechos, autorizar: s.autorizar, actividad: s.actividad }
}

async function carpeta(t: TestContext) {
  const app = await mkdtemp(join(tmpdir(), 'sloth-flow-registro-'))
  t.after(() => rm(app, { recursive: true, force: true }))
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.UTC(2026, 11, 9, 16) })
  t.mock.method(Math, 'random', () => 0)
  return app
}
const registro = (app: string): RegistroFlow[] => JSON.parse(readFileSync(join(app, 'data', 'flow', 'trabajos.json'), 'utf8'))

test('un video que falla tras pedirlo queda con cobro incierto, su fase, lo que no se pudo pulsar y su captura, y no se repite sin permiso', async (t) => {
  const app = await carpeta(t)
  let falla = true
  const f = await servicio(t, app, () => (falla ? { falla: 'enviado' } : {}))
  const { id } = await f.video()
  await vaciar()
  const e = await f.trabajo(id)
  assert.equal(e.estado, 'error')
  assert.equal(e.cargo, 'incierto')
  assert.match(e.error ?? '', /No se pudo demostrar si Flow lo cobró: no lo pidas otra vez sin decírselo al usuario\./)
  assert.equal(e.fallo?.fase, 'enviado')
  assert.equal(e.fallo?.etiqueta, "locator('flow-tile-container').first()")
  assert.equal(e.fallo?.url, 'https://flow.google.com/project/p1')
  assert.ok(e.fallo?.captura && existsSync(e.fallo.captura))
  assert.deepEqual(registro(app).map((r) => [r.id, r.estado, r.cargo, r.fase]), [[id, 'error', 'incierto', 'enviado']])

  // El agente lo pide igual otra vez: no se manda a Flow.
  falla = false
  await avanzar(t, 60_000)
  const otra = await f.video()
  assert.equal(otra.estado, 'error')
  assert.equal(otra.cargo, 'incierto')
  assert.match(otra.error ?? '', new RegExp(`pedido ${id}, con voz@gmail\\.com.*repetir: true`))
  assert.equal(f.hechos.length, 1)

  // Con el permiso del usuario, sí.
  const repetido = await f.video({ repetir: true })
  await avanzar(t, 1000)
  assert.equal((await f.trabajo(repetido.id)).estado, 'lista')
  assert.equal(f.hechos.length, 2)
  // Ya hecho: el mismo pedido sale de su archivo, sin gastar ni bloquearse.
  assert.equal((await f.video()).estado, 'lista')
})

test('lo que falla antes de pedirlo no gasta: se puede pedir otra vez, y una descarga que no acaba queda cobrada', async (t) => {
  const app = await carpeta(t)
  let guion: Guion = { falla: 'configurar' }
  const f = await servicio(t, app, () => guion)
  const a = await f.video()
  await vaciar()
  const e = await f.trabajo(a.id)
  assert.equal(e.estado, 'error')
  assert.equal(e.cargo, undefined)
  assert.equal(e.fallo?.fase, 'configurar')

  guion = { falla: 'descargar' }
  await avanzar(t, 60_000)
  const b = await f.video()
  await avanzar(t, 1000)
  const cobrado = await f.trabajo(b.id)
  assert.equal(cobrado.cargo, 'cobrado')
  assert.equal(cobrado.fallo?.fase, 'descargar')
  assert.equal(f.hechos.length, 2)
  assert.equal((await f.video()).cargo, 'cobrado', 'cobrado sin archivo tampoco se repite solo')
  assert.equal(f.hechos.length, 2)
})

test('un video que Sloth no acabó por reiniciarse queda con cobro incierto tras el reinicio, y lo que no se pidió, sin gastar', async (t) => {
  const app = await carpeta(t)
  const antes = await servicio(t, app, () => ({ colgar: true }), ['otra@gmail.com'])
  const enviado = await antes.video()
  const sinPedir = await antes.api('/api/flow/generar', { tipo: 'video', prompt: 'otro', salida: join(app, 'otro.mp4') })
  await vaciar()
  assert.equal((await antes.trabajo(enviado.id)).fase, 'enviado')
  assert.equal((await antes.trabajo(sinPedir.datos.id)).estado, 'en-fila')

  // Se apaga y vuelve: otro servicio sobre la misma carpeta.
  const despues = await servicio(t, app, () => ({}), ['otra@gmail.com'])
  const e = await despues.trabajo(enviado.id)
  assert.equal(e.estado, 'error')
  assert.equal(e.cargo, 'incierto')
  assert.match(e.error ?? '', /^Sloth se reinició después de pedirlo a Flow con voz@gmail\.com: pudo cobrarse/)
  const n = await despues.trabajo(sinPedir.datos.id)
  assert.equal(n.estado, 'error')
  assert.equal(n.cargo, 'ninguno')
  assert.match(n.error ?? '', /antes de pedirlo a Flow: no se gastó nada/)
  // El incierto no se repite solo; el que no se pidió, sí.
  assert.equal((await despues.video()).cargo, 'incierto')
  assert.equal(despues.hechos.length, 0)
  await despues.api('/api/flow/generar', { tipo: 'video', prompt: 'otro', salida: join(app, 'otro.mp4') })
  await vaciar()
  assert.equal(despues.hechos.length, 1)
})

test('tras reiniciar, un pedido cuyo archivo ya bajó está listo', async (t) => {
  const app = await carpeta(t)
  const antes = await servicio(t, app, () => ({ colgar: true }))
  const { id } = await antes.video()
  await vaciar()
  const r = registro(app)[0]
  writeFileSync(r.salida, MP4)
  writeFileSync(`${r.salida}.huella`, r.huella)
  const despues = await servicio(t, app, () => ({}))
  const e = await despues.trabajo(id)
  assert.equal(e.estado, 'lista')
  assert.equal(e.archivo, r.salida)
})

test('el diagnóstico revisa cada cuenta libre sin generar, y salta la que está generando', async (t) => {
  const app = await carpeta(t)
  const f = await servicio(t, app, (c) => (c === 'voz@gmail.com' ? { colgar: true } : {}), ['otra@gmail.com'])
  await f.video()
  await vaciar()
  assert.deepEqual(f.hechos, ['voz@gmail.com'])
  const { datos } = await f.api('/api/flow/diagnostico', { fotogramas: true }) as unknown as { datos: { cuentas: { correo: string; pasos: { ok: boolean; detalle?: string }[] }[] } }
  assert.deepEqual(datos.cuentas.map((c) => [c.correo, c.pasos[0].ok, c.pasos[0].detalle]), [
    ['voz@gmail.com', false, 'Está generando: diagnostícala cuando acabe.'],
    ['otra@gmail.com', true, 'otra@gmail.com Veo 3.1 - Lite fotogramas']
  ])
  assert.deepEqual(f.hechos, ['voz@gmail.com'], 'el diagnóstico no genera')
})

test('con cuenta fija, el pedido va solo a esa cuenta y, si no lo empieza, no pasa a otra', async (t) => {
  const app = await carpeta(t)
  const f = await servicio(t, app, (c) => (c === 'otra@gmail.com' ? { falla: 'configurar', error: new SinEmpezar('Flow no empezó a generar: sin créditos.', 'sin créditos') } : {}), ['otra@gmail.com'])
  assert.equal((await f.api('/api/flow/generar', { tipo: 'video', prompt: 'x', salida: join(app, 'x.mp4'), cuenta: 'nadie@gmail.com' })).status, 400)
  const { id } = await f.video({ cuenta: 'otra@gmail.com' })
  await avanzar(t, 120_000)
  const e = await f.trabajo(id)
  assert.deepEqual(f.hechos, ['otra@gmail.com'])
  assert.equal(e.estado, 'error')
  assert.equal(e.cuentaFija, 'otra@gmail.com')
  assert.match(e.error ?? '', /Se pidió solo con otra@gmail\.com: no pasa a otra cuenta\. No se gastó nada\./)
})

test('el hilo autoriza una sola repetición, aunque el agente pida repetir y cambie la ruta', async (t) => {
  const app = await carpeta(t)
  const f = await servicio(t, app, () => ({ falla: 'enviado' }))
  const hilo = 'uno'
  const { id } = await f.video({ hilo })
  await avanzar(t, 60_000)
  const cambio = { hilo, salida: join(app, 'otro.mp4'), repetir: true }
  assert.equal((await f.video(cambio)).id, id)
  assert.equal(f.hechos.length, 1)
  assert.throws(() => f.autorizar('otro', id))
  f.autorizar(hilo, id)
  const enviado = await f.video(cambio)
  assert.notEqual(enviado.id, id)
  await avanzar(t, 60_000)
  assert.equal((await f.video(cambio)).id, enviado.id)
  assert.equal(f.hechos.length, 2)
})

test('un pedido aún sin enviar se retoma al abrir Sloth y su archivo se reutiliza en Medios', async (t) => {
  const app = await carpeta(t)
  const f = await servicio(t, app, () => ({ colgar: true }))
  await f.video({ hilo: 'h' })
  await vaciar()
  const diferente = { hilo: 'h', prompt: 'un jardín', salida: join(app, 'dos.mp4') }
  const segundo = await f.video(diferente)
  assert.equal(segundo.estado, 'en-fila')
  const g = await servicio(t, app, () => ({}))
  await avanzar(t, 60_000)
  assert.equal(g.hechos.length, 1)
  assert.equal((await g.trabajo(segundo.id)).estado, 'lista')
  const cache = await g.video(diferente)
  assert.equal(cache.creditos, 0)
  assert.equal(g.actividad().find((p) => p.id === cache.id)?.archivo, diferente.salida)
  assert.equal(g.hechos.length, 1)
})
