import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import type { SenalVigia } from '../shared/vigia.ts'
import { hiloDeSalida, repoDe, vigia } from './vigia.ts'

/** Lo que responde la Sloth de mentira al canario: `diagnostico` son los pasos de Flow. */
const local = { diagnostico: [{ paso: 'sesión y saldo', ok: true }] as { paso: string; ok: boolean; detalle?: string }[] }
const servidor: Server = createServer((req, res) => {
  const responder = (j: unknown) => (res.setHeader('content-type', 'application/json'), res.end(JSON.stringify(j)))
  if (req.url === '/api/flow') return responder({ cuentas: [{ correo: 'a@b.c' }] })
  if (req.url === '/api/flow/diagnostico') return responder({ cuentas: [{ correo: 'a@b.c', pasos: local.diagnostico }] })
  if (req.url === '/api/voz') return responder({ cuenta: null, voces: [] })
  res.statusCode = 404
  res.end('{}')
})
await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok))
after(() => servidor.close())
const URL_LOCAL = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`

/** Una vigía con su carpeta, su repo y un T3 de mentira que apunta lo que se le pide. */
function armar(o: { creador?: boolean; hiloCerrado?: boolean; nube?: (ruta: string, init?: { metodo?: string; cuerpo?: string }) => Promise<Response> } = {}) {
  const base = mkdtempSync(join(tmpdir(), 'vigia-'))
  const app = join(base, 'sloth')
  mkdirSync(join(app, '.git'), { recursive: true })
  const llamadas: { args: string[]; entrada: string }[] = []
  let n = 0
  const v = vigia({
    app,
    version: '0.5.14',
    creador: () => o.creador ?? true,
    compartido: join(base, 'compartido', 'vigia.json'),
    expedientes: join(base, 'trabajo', 'vigia'),
    nube: o.nube,
    local: URL_LOCAL,
    sinRelojes: true,
    entero: false,
    t3: async (args, entrada = '') => {
      llamadas.push({ args, entrada })
      if (args[1] === 'start') return JSON.stringify({ threadId: `hilo-${++n}`, link: `https://app.t3.codes/threads/x/hilo-${n}` })
      if (args[1] === 'show') return JSON.stringify({ settled: !!o.hiloCerrado })
      return ''
    }
  })
  after(() => v.detener())
  return { v, base, app, llamadas, compartido: () => JSON.parse(readFileSync(join(base, 'compartido', 'vigia.json'), 'utf8')) }
}

const espera = () => new Promise((r) => setTimeout(r, 30))
/** Espera a que se cumpla `cond` (con la máquina cargada, el hilo de mentira tarda más). */
async function hasta(cond: () => boolean, ms = 3000) {
  for (const fin = Date.now() + ms; !cond() && Date.now() < fin; ) await espera()
}
const cuantos = (llamadas: { args: string[] }[], que: string) => llamadas.filter((l) => l.args[1] === que).length
const fallo = (o: Partial<SenalVigia> = {}): SenalVigia => ({ fuente: 'local', servicio: 'flow', paso: 'descargar', mensaje: 'Edge no bajó lo generado (canceled).', etiqueta: 'menuitem con el icono download', cuando: Date.now(), ...o })

test('un fallo de la página abre un hilo en T3 con su expediente', async () => {
  const { v, base, app, llamadas, compartido } = armar()
  const captura = join(base, 'error.png')
  writeFileSync(captura, 'png')
  v.senal(fallo({ captura, arbol: 'URL: https://flow.google.com/\n0. <button> texto «Descargar»' }))
  await hasta(() => existsSync(join(base, 'compartido', 'vigia.json')) && !!compartido().hilos.flow)
  const [start] = llamadas
  assert.deepEqual(start.args.slice(0, 7), ['thread', 'start', app, '-', '--worktree', 'main', '--branch'])
  assert.match(start.args[7], /^t3\/arreglar-flow-/)
  assert.deepEqual(start.args.slice(8), ['--title', 'Arreglar Google Flow: descargar', '--json'])
  assert.match(start.entrada, /Google Flow cambió y Sloth falla al descargar/)
  const hilo = compartido().hilos.flow
  assert.equal(hilo.id, 'hilo-1')
  const senales = JSON.parse(readFileSync(join(hilo.expediente, 'senales.json'), 'utf8')) as SenalVigia[]
  assert.ok(existsSync(senales[0].captura!) && senales[0].captura !== captura)
  assert.equal(readFileSync(senales[0].arbol!, 'utf8').split('\n')[0], 'URL: https://flow.google.com/')
})

test('lo que llega con el hilo abierto se le manda junto al mismo hilo', async () => {
  const { v, llamadas } = armar()
  v.senal(fallo())
  await espera()
  v.senal(fallo({ paso: 'esperar lo generado', mensaje: 'Flow no acabó en 10 minutos.' }))
  v.senal(fallo({ fuente: 'curada', mensaje: '«x» ya no está; sirvió «y».' }))
  await hasta(() => cuantos(llamadas, 'send') > 0)
  assert.equal(llamadas.filter((l) => l.args[1] === 'start').length, 1)
  const enviados = llamadas.filter((l) => l.args[1] === 'send')
  assert.equal(enviados.length, 1)
  assert.deepEqual(enviados[0].args, ['thread', 'send', 'hilo-1', '-'])
  assert.match(enviados[0].entrada, /Flow no acabó en 10 minutos[\s\S]*la auto-curación/)
})

test('si el hilo ya se cerró en T3, la siguiente señal abre otro', async () => {
  const { v, llamadas } = armar({ hiloCerrado: true })
  v.senal(fallo())
  await hasta(() => cuantos(llamadas, 'start') === 1)
  v.senal(fallo())
  await hasta(() => cuantos(llamadas, 'start') === 2)
  assert.equal(cuantos(llamadas, 'start'), 2)
})

test('en la computadora de un cliente va al cobro, limpia y una vez por fallo', async () => {
  const pedidos: { ruta: string; cuerpo?: string }[] = []
  const { v, llamadas } = armar({ creador: false, nube: async (ruta, init) => (pedidos.push({ ruta, cuerpo: init?.cuerpo }), new Response('{}')) })
  v.senal(fallo({ mensaje: 'Falló con ana@gmail.com en C:\\Users\\ana\\x.mp4' }))
  v.senal(fallo())
  v.senal(fallo({ fuente: 'comunidad' }))
  await espera()
  assert.equal(llamadas.length, 0)
  assert.equal(pedidos.length, 1)
  assert.equal(pedidos[0].ruta, '/vigia/senal')
  const cuerpo = JSON.parse(pedidos[0].cuerpo!)
  assert.deepEqual(Object.keys(cuerpo).sort(), ['etiqueta', 'mensaje', 'paso', 'servicio', 'so', 'version'])
  assert.equal(cuerpo.mensaje, 'Falló con <correo> en <ruta>')
  assert.equal(cuerpo.version, '0.5.14')
})

test('una queja corre el canario: si pasa, una sola persona no abre hilo; dos sí', async () => {
  local.diagnostico = [{ paso: 'sesión y saldo', ok: true }]
  const { v, llamadas } = armar()
  v.senal({ fuente: 'whatsapp', servicio: 'flow', paso: 'reporte', mensaje: 'no me baja el video de flow', quien: 'Ana', cuando: Date.now() })
  await new Promise((r) => setTimeout(r, 300))
  assert.equal(llamadas.filter((l) => l.args[1] === 'start').length, 0)
  v.senal({ fuente: 'comunidad', servicio: 'flow', paso: 'reporte', mensaje: 'Flow ya no descarga', quien: 'Beto', cuando: Date.now() })
  await new Promise((r) => setTimeout(r, 300))
  const [start] = llamadas.filter((l) => l.args[1] === 'start')
  assert.ok(start)
  assert.match(start.entrada, /el grupo de WhatsApp \(Ana\)[\s\S]*|la comunidad \(Beto\)/)
})

test('el canario abre el hilo si falla la página, y no si es la sesión', async () => {
  local.diagnostico = [{ paso: 'sesión y saldo', ok: false, detalle: 'Flow ya no tiene la sesión de esta cuenta de Google.' }]
  const a = armar()
  const pasos = await a.v.canario(true)
  assert.ok(pasos.every((p) => p.ok))
  assert.equal(a.llamadas.length, 0)

  local.diagnostico = [{ paso: 'sesión y saldo', ok: true }, { paso: 'botón de generar (sin pulsarlo)', ok: false, detalle: 'locator.waitFor: Timeout 10000ms exceeded.' }]
  const b = armar()
  const malos = (await b.v.canario(true)).filter((p) => !p.ok)
  assert.equal(malos.length, 3) // video, fotogramas e imagen
  const [start] = b.llamadas.filter((l) => l.args[1] === 'start')
  assert.match(start.entrada, /el canario · diagnóstico de video: botón de generar/)
  assert.equal(b.compartido().canario.ok, false)
})

test('hiloDeSalida y repoDe', () => {
  assert.deepEqual(hiloDeSalida('{"threadId":"abc","link":"https://x"}'), { id: 'abc', link: 'https://x' })
  assert.deepEqual(hiloDeSalida('Started thread 0c0c7efd-0a8b-4a78-bf04-5eca56a8840f'), { id: '0c0c7efd-0a8b-4a78-bf04-5eca56a8840f' })
  assert.equal(hiloDeSalida('nada'), null)
  const base = mkdtempSync(join(tmpdir(), 'repo-'))
  mkdirSync(join(base, 'principal', '.git'), { recursive: true })
  mkdirSync(join(base, 'arbol'), { recursive: true })
  writeFileSync(join(base, 'arbol', '.git'), `gitdir: ${join(base, 'principal', '.git', 'worktrees', 'x')}\n`)
  assert.equal(repoDe(join(base, 'principal')), join(base, 'principal'))
  assert.equal(repoDe(join(base, 'arbol')), join(base, 'principal'))
  assert.equal(repoDe(join(base, 'nada')), undefined)
})

test('dos fallos a la vez abren un solo hilo', async () => {
  const { v, llamadas } = armar()
  v.senal(fallo())
  v.senal(fallo({ paso: 'esperar lo generado' }))
  await hasta(() => cuantos(llamadas, 'send') > 0)
  assert.equal(llamadas.filter((l) => l.args[1] === 'start').length, 1)
  assert.equal(llamadas.filter((l) => l.args[1] === 'send').length, 1)
})
