import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { AgentEvent } from '../shared/types.ts'
import type { AgentOptions } from './agent.ts'
import { CABEN, Sessions } from './sessions.ts'

function preparar(t: test.TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const dir = mkdtempSync(join(tmpdir(), 'sloth-reintentar-'))
  const emitir = new Map<string, AgentOptions['onEvent']>()
  const recibido: string[] = []
  const sessions = new Sessions(dir, () => {}, () => {}, () => {}, () => {}, (opts) => {
    emitir.set(opts.hilo!, opts.onEvent)
    return { send: (texto: string) => void recibido.push(texto), steer: (texto: string) => void recibido.push(texto), compact() {}, async interrupt() {}, close() {} }
  })
  t.after(() => {
    sessions.closeAll()
    rmSync(dir, { recursive: true, force: true })
  })
  const meta = sessions.create({ cardId: 'video', cwd: dir, title: 'Prueba', model: 'codex:gpt-prueba' })
  sessions.send(meta.id, 'haz el video')
  const acaba = (error?: string) => emitir.get(meta.id)!({ t: 'turn_end', at: Date.now(), ok: !error, ...(error ? { error } : {}) } as AgentEvent)
  return { sessions, meta, recibido, acaba, dir, emitir }
}

test('un error pasajero del proveedor se reintenta solo, dos veces como mucho', (t) => {
  const h = preparar(t)
  h.acaba('API Error: 529 Overloaded')
  t.mock.timers.tick(29_000)
  assert.deepEqual(h.recibido, ['haz el video'])
  t.mock.timers.tick(2_000)
  assert.deepEqual(h.recibido, ['haz el video', 'Sigue donde te quedaste.'])

  h.acaba('API Error: 500 internal server error')
  t.mock.timers.tick(61_000)
  assert.equal(h.recibido.length, 3)

  h.acaba('API Error: 500 internal server error')
  t.mock.timers.tick(200_000)
  assert.equal(h.recibido.length, 3)
})

test('un límite de uso no se reintenta', (t) => {
  const h = preparar(t)
  h.acaba('You have exceeded your current quota (429)')
  t.mock.timers.tick(200_000)
  assert.deepEqual(h.recibido, ['haz el video'])
})

const LIMITE_PLAN = "You've hit your 5-hour limit · resets 6:50pm"
/** Deja que Sloth lea cuándo vuelve el límite (una promesa), sin mover el reloj. */
const leido = () => new Promise((listo) => setImmediate(listo))

test('al llegar al límite del plan, Sloth lo dice en el hilo y sigue sola cuando se reinicia', async (t) => {
  const h = preparar(t)
  h.sessions.vuelveLimite = async () => Date.now() + 3_600_000
  h.acaba(LIMITE_PLAN)
  await leido()
  const espera = h.sessions.meta(h.meta.id)?.sigueA
  assert.ok(espera && espera.a > Date.now() + 3_600_000, 'queda anotado, con su margen tras la hora del proveedor')
  assert.match(h.sessions.get(h.meta.id)!.events.findLast((e) => e.t === 'info')!.text, /^Sloth sigue sola a las \d\d:\d\d, cuando se reinicia el límite\. .*«No seguir»/)

  t.mock.timers.tick(3_600_000)
  assert.deepEqual(h.recibido, ['haz el video'], 'antes de la hora no sigue')
  t.mock.timers.tick(200_000)
  assert.deepEqual(h.recibido, ['haz el video', 'Sigue donde te quedaste.'])
  assert.equal(h.sessions.meta(h.meta.id)?.sigueA, undefined)
})

test('con «No seguir», o si le escribes, ya no sigue sola al volver el límite', async (t) => {
  const h = preparar(t)
  h.sessions.vuelveLimite = async () => Date.now() + 3_600_000
  h.acaba(LIMITE_PLAN)
  await leido()
  h.sessions.noSeguir(h.meta.id)
  assert.equal(h.sessions.meta(h.meta.id)?.sigueA, undefined)
  t.mock.timers.tick(4_000_000)
  assert.deepEqual(h.recibido, ['haz el video'])

  h.sessions.send(h.meta.id, 'sigue con Codex')
  h.acaba(LIMITE_PLAN)
  await leido()
  assert.ok(h.sessions.meta(h.meta.id)?.sigueA)
  h.sessions.send(h.meta.id, 'mejor mañana')
  assert.equal(h.sessions.meta(h.meta.id)?.sigueA, undefined)
  t.mock.timers.tick(4_000_000)
  assert.deepEqual(h.recibido, ['haz el video', 'sigue con Codex', 'mejor mañana'])
})

test('no sigue sola si el límite tarda más de seis horas, si la cuenta no dice cuándo o si es saldo y no plan', async (t) => {
  const h = preparar(t)
  h.sessions.vuelveLimite = async () => Date.now() + 5 * 24 * 3_600_000
  h.acaba("You've hit your weekly limit · resets Oct 14, 11pm")
  await leido()
  assert.equal(h.sessions.meta(h.meta.id)?.sigueA, undefined)

  h.sessions.vuelveLimite = async () => undefined
  h.sessions.send(h.meta.id, 'otra vez')
  h.acaba(LIMITE_PLAN)
  await leido()
  assert.equal(h.sessions.meta(h.meta.id)?.sigueA, undefined)

  let preguntas = 0
  h.sessions.vuelveLimite = async () => (preguntas++, Date.now() + 3_600_000)
  h.sessions.send(h.meta.id, 'y otra')
  h.acaba('Your credit balance is too low (402)')
  await leido()
  assert.equal(preguntas, 0, 'por un saldo agotado ni se pregunta')
  t.mock.timers.tick(4_000_000)
  assert.deepEqual(h.recibido, ['haz el video', 'otra vez', 'y otra'])
})

test('el lote que paró por el límite lo dice en su pausa y sigue con el hilo; con «No seguir», se queda en pausa', async (t) => {
  const h = preparar(t)
  h.sessions.vuelveLimite = async () => Date.now() + 3_600_000
  const lote = h.sessions.crearLote({ cardId: 'video', model: 'codex:gpt-prueba', cwd: h.dir }, Array.from({ length: CABEN + 2 }, (_, i) => ({ title: `Video ${i + 1}`, text: `video ${i + 1}`, carpeta: h.dir })))
  const primero = lote[0]
  const ultimo = lote.at(-1)!
  // Con poco disco libre el lote ya nace en pausa, por otro motivo: aquí no hay nada que probar.
  if (h.sessions.meta(ultimo.id)?.lote?.pausa || !h.emitir.has(primero.id)) return t.skip('esta máquina no deja arrancar el lote')
  const falla = () => h.emitir.get(primero.id)!({ t: 'turn_end', at: Date.now(), ok: false, error: LIMITE_PLAN } as AgentEvent)
  const pausa = () => h.sessions.meta(ultimo.id)?.lote?.pausa

  falla()
  assert.match(pausa() ?? '', /hit your 5-hour limit · resets 6:50pm$/)
  await leido()
  assert.match(pausa() ?? '', /Sloth sigue sola a las \d\d:\d\d, cuando se reinicia el límite\.$/)
  h.sessions.noSeguir(primero.id)
  assert.match(pausa() ?? '', /resets 6:50pm$/, 'la pausa se queda, sin la hora')
  t.mock.timers.tick(4_000_000)
  assert.ok(pausa())

  h.sessions.send(primero.id, 'sigue')
  falla()
  await leido()
  assert.ok(pausa())
  t.mock.timers.tick(4_000_000)
  assert.equal(pausa(), undefined, 'al volver el límite, el lote sale de su pausa')
  assert.equal(h.recibido.at(-1), 'Sigue donde te quedaste.')
})

test('lo que esperaba al límite sigue esperando tras reiniciar Sloth, y no sigue solo si la hora pasó con ella cerrada', async (t) => {
  const h = preparar(t)
  h.sessions.vuelveLimite = async () => Date.now() + 3_600_000
  h.acaba(LIMITE_PLAN)
  await leido()
  h.sessions.closeAll()
  const abrir = () => {
    const recibido: string[] = []
    const otra = new Sessions(h.dir, () => {}, () => {}, () => {}, () => {}, () => ({ send: (texto: string) => void recibido.push(texto), steer() {}, compact() {}, async interrupt() {}, close() {} }))
    t.after(() => otra.closeAll())
    return { otra, recibido }
  }
  const a = abrir()
  assert.ok(a.otra.meta(h.meta.id)?.sigueA)
  a.otra.closeAll()

  const real = Date.now
  t.after(() => (Date.now = real))
  Date.now = () => real() + 2 * 3_600_000
  const b = abrir()
  assert.equal(b.otra.meta(h.meta.id)?.sigueA, undefined)
  t.mock.timers.tick(4_000_000)
  assert.deepEqual(b.recibido, [])
})

test('si le escribes mientras espera, no se reintenta encima', (t) => {
  const h = preparar(t)
  h.acaba('Overloaded')
  h.sessions.send(h.meta.id, 'mejor cambia el título')
  t.mock.timers.tick(31_000)
  assert.deepEqual(h.recibido, ['haz el video', 'mejor cambia el título'])
})
