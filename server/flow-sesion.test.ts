import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import type { Page } from 'playwright-core'
import type { Descanso } from '../shared/flow.ts'
import type { TrabajoFlow } from '../shared/types.ts'
import { flow } from './flow/index.ts'
import { Atascado, atascado, ir, SinEmpezar, URL_FLOW } from './flow/pagina.ts'

/**
 * El servidor de Flow en una carpeta de quitar y poner, con las cuentas descansando como se diga y sin navegador: si
 * algo intentara abrir Flow, la prueba falla. La primera cuenta es la de la voz; las demás, de `cuentas.json`.
 */
async function pedirVideo(t: { after(fn: () => void): void }, descansos: Record<string, Descanso | undefined>): Promise<TrabajoFlow> {
  const app = mkdtempSync(join(tmpdir(), 'sloth-flow-'))
  t.after(() => rmSync(app, { recursive: true, force: true, maxRetries: 3 }))
  const [voz, ...otras] = Object.keys(descansos)
  mkdirSync(join(app, 'data', 'flow'), { recursive: true })
  writeFileSync(join(app, 'data', 'flow', 'ajustes.json'), JSON.stringify({ descansos }))
  writeFileSync(join(app, 'data', 'flow', 'cuentas.json'), JSON.stringify(otras.map((correo, i) => ({ id: `c${i}`, correo }))))
  const servicio = flow(app, {
    cuenta: () => voz ?? null,
    enEdge: async () => assert.fail('No debe abrir Google Flow'),
    abrirEnEdge: async () => assert.fail('No debe abrir Google Flow')
  })
  const ruta = '/api/flow/generar'
  if (Object.values(descansos).every((d) => d?.motivo === 'frenada')) {
    await assert.rejects(servicio.comprobarCuentaVideo(), /Google mantiene la pausa hasta las/)
  }
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ tipo: 'video', prompt: 'Una persona saluda.', salida: join(app, 'clip.mp4') }))]), { method: 'POST', url: ruta })
  const partes: Buffer[] = []
  let status = 0
  const res = Object.assign(new Writable({ write(trozo: Buffer, _c, hecho) { partes.push(trozo); hecho() } }), { writeHead(codigo: number) { status = codigo; return res } })
  assert.equal(await servicio.api(req as unknown as IncomingMessage, res as unknown as ServerResponse, ruta), true)
  assert.equal(status, 200, Buffer.concat(partes).toString())
  assert.equal(servicio.ocupado(), null, 'Lo que ninguna cuenta puede hacer no se queda en fila.')
  return JSON.parse(Buffer.concat(partes).toString())
}

test('si solo lo impide una pausa de Google, el pedido dice a qué hora acaba, para pedirlo otra vez', async (t) => {
  const hasta = Date.now() + 30 * 60_000
  const una = await pedirVideo(t, { 'una@prueba.test': { hasta, motivo: 'frenada', veces: 1 } })
  assert.equal(una.estado, 'error')
  assert.equal(una.vuelve, hasta)
  // El texto entero, sin nada delante: con todas en pausa, lo último que dijo la tarjeta de Flow no se antepone.
  assert.match(una.error!, /^Ninguna cuenta de Google puede generarlo ahora: una@prueba\.test \(Google la pausó un rato por «actividad inusual»\)\. Desde las \d{1,2}:\d{2}\s[ap]\.\s?m\. vuelven a probar\. No se gastó nada\. Para tener más, el usuario puede agregar cuentas en Opciones → Google Flow\.$/)
  assert.ok(!una.error!.includes('pedir mucho'), 'Puede ser el primer pedido del día: no se le dice que pidió mucho.')
  // Con varias pausadas, la hora es la de la primera que vuelve.
  const dos = await pedirVideo(t, { 'una@prueba.test': { hasta: hasta + 60 * 60_000, motivo: 'frenada', veces: 2 }, 'otra@prueba.test': { hasta, motivo: 'frenada', veces: 1 } })
  assert.deepEqual([dos.estado, dos.vuelve], ['error', hasta])
  assert.match(dos.error!, /^Ninguna cuenta de Google puede generarlo ahora: una@prueba\.test \(Google la pausó un rato por «actividad inusual»\), otra@prueba\.test \(Google la pausó un rato por «actividad inusual»\)\. Desde las \d{1,2}:\d{2}\s[ap]\.\s?m\. vuelven a probar\. No se gastó nada\./)
})

test('sin créditos o sin sesión no es una pausa: el pedido falla sin hora a la que volver', async (t) => {
  const hasta = Date.now() + 30 * 60_000
  const sinCreditos = await pedirVideo(t, { 'una@prueba.test': { hasta, motivo: 'creditos' } })
  assert.equal(sinCreditos.estado, 'error')
  assert.match(sinCreditos.error!, /una@prueba\.test \(sin créditos de video\)/)
  assert.ok(!('vuelve' in sinCreditos), 'Esperar no le da créditos.')
  const sinSesion = await pedirVideo(t, { 'una@prueba.test': { hasta, motivo: 'sesion' } })
  assert.match(sinSesion.error!, /una@prueba\.test \(perdió la sesión\)/)
  assert.ok(!('vuelve' in sinSesion), 'La sesión no vuelve sola: hay que entrar otra vez.')
  // Una pausada y otra sin créditos: al acabar la pausa seguiría faltando la otra, y eso lo tiene que ver el usuario.
  const mezcla = await pedirVideo(t, { 'una@prueba.test': { hasta, motivo: 'frenada', veces: 1 }, 'otra@prueba.test': { hasta: hasta + 60_000, motivo: 'creditos' } })
  assert.equal(mezcla.estado, 'error')
  assert.ok(!('vuelve' in mezcla))
})

/** Sin el aviso de novedades de Flow encima. */
const sinNovedades = { locator: () => ({ first: () => ({ waitFor: async () => { throw new Error('no está') } }) }) }

test('si Google solo renueva la sesión, Flow espera a que vuelva y no la da por perdida', async () => {
  let url = 'https://accounts.google.com/ServiceLogin'
  let esperas = 0
  const page = {
    ...sinNovedades, goto: async () => {}, waitForLoadState: async () => {}, url: () => url,
    waitForURL: async () => { esperas++; url = URL_FLOW }
  } as unknown as Page
  await ir(page, URL_FLOW)
  assert.equal(esperas, 1)
})

test('si Google se queda en su página de cuentas, Flow dice que la sesión se perdió', async () => {
  const page = {
    ...sinNovedades, goto: async () => {}, waitForLoadState: async () => {},
    url: () => 'https://accounts.google.com/ServiceLogin',
    waitForURL: async () => { throw new Error('timeout') }
  } as unknown as Page
  await assert.rejects(ir(page, URL_FLOW), (e: unknown) => e instanceof SinEmpezar && e.sesion && e.message.includes('vuelve a conectarla'))
})

test('un clic que Flow no atiende sale dicho en claro, con el detalle aparte; lo demás pasa igual', () => {
  const agotado = Object.assign(new Error('locator.click: Timeout 10000ms exceeded.'), { name: 'TimeoutError' })
  assert.throws(() => atascado('mandar el pedido')(agotado), (e: unknown) =>
    e instanceof Atascado && /no respondió al mandar el pedido/.test(e.message) && /No se generó ni se gastó nada/.test(e.message)
    && !/locator/.test(e.message) && e.detalle.includes('locator.click'))
  assert.throws(() => atascado('bajar lo generado', 'Flow sí lo generó.')(agotado), (e: unknown) => e instanceof Atascado && e.message.endsWith('Flow sí lo generó.'))
  const otro = new Error('Cuesta 100 créditos y el tope es 10.')
  assert.throws(() => atascado('mandar el pedido')(otro), (e: unknown) => e === otro)
})
