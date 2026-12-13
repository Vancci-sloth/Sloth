import assert from 'node:assert/strict'
import fs, { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { join, resolve } from 'node:path'
import test from 'node:test'
import type { AgentOptions } from './agent.ts'
import { guardar } from './disco.ts'
import { Sessions } from './sessions.ts'

test('el registro abierto escribe cada evento en el disco al momento, y el hilo se borra con él abierto', (t) => {
  const base = resolve('data')
  mkdirSync(base, { recursive: true })
  const dir = mkdtempSync(join(base, 'prueba-sesiones-registro-'))
  let emitir!: AgentOptions['onEvent']
  const crear = () => new Sessions(dir, () => {}, () => {}, () => {}, () => {}, (opts) => {
    emitir = opts.onEvent
    return { send() {}, steer() {}, async interrupt() {}, close() {} }
  })
  const a = crear()
  t.after(() => {
    a.closeAll()
    rmSync(dir, { recursive: true, force: true })
  })
  const meta = a.create({ cardId: 'prueba', title: 'Prueba', model: 'codex:prueba', cwd: dir })
  const registro = join(dir, `${meta.id}.jsonl`)
  const lineas = () => readFileSync(registro, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))
  a.send(meta.id, 'Hola')
  emitir({ t: 'text', id: 'x', delta: 'Uno' })
  // Sin cerrar nada: lo de cada evento ya está en el disco.
  assert.deepEqual(lineas().map((e) => e.t), ['user', 'turn_start', 'text'])
  emitir({ t: 'text', id: 'x', delta: ' dos' })
  assert.equal(lineas().at(-1).delta, ' dos')
  // Cerrado por quieto, el siguiente evento lo vuelve a abrir y sigue al final.
  a.cerrarRegistros(true)
  emitir({ t: 'turn_end', at: Date.now(), ok: true })
  assert.deepEqual(lineas().map((e) => e.t), ['user', 'turn_start', 'text', 'text', 'turn_end'])
  // Lo lee igual otro Sloth (tras un reinicio).
  a.closeAll()
  assert.equal(crear().get(meta.id)!.events.length, 5)
  // Borrar el hilo con su registro abierto (en Windows, un archivo abierto no siempre se deja borrar).
  emitir({ t: 'info', text: 'algo' })
  a.remove(meta.id)
  assert.equal(existsSync(registro), false)
})

test('una línea que quedó a medias (el disco lleno) no se come el evento siguiente', (t) => {
  const base = resolve('data')
  mkdirSync(base, { recursive: true })
  const dir = mkdtempSync(join(base, 'prueba-sesiones-registro-'))
  let emitir!: AgentOptions['onEvent']
  const crear = () => new Sessions(dir, () => {}, () => {}, () => {}, () => {}, (opts) => {
    emitir = opts.onEvent
    return { send() {}, steer() {}, async interrupt() {}, close() {} }
  })
  const a = crear()
  t.after(() => {
    a.closeAll()
    rmSync(dir, { recursive: true, force: true })
  })
  const meta = a.create({ cardId: 'prueba', title: 'Prueba', model: 'codex:prueba', cwd: dir })
  a.send(meta.id, 'Hola')
  // La escritura se cortó a la mitad de una línea, y el registro se cerró (como tras el error).
  a.cerrarRegistros(true)
  appendFileSync(join(dir, `${meta.id}.jsonl`), '{"t":"text","id":"x","del')
  emitir({ t: 'turn_end', at: Date.now(), ok: true })
  a.closeAll()
  const otra = crear()
  assert.deepEqual(otra.get(meta.id)!.events.map((e) => e.t), ['user', 'turn_start', 'turn_end'])
  otra.closeAll()
})

test('un hilo cuyo historial no se deja leer al abrir no impide abrir Sloth ni los demás hilos', (t) => {
  const base = resolve('data')
  mkdirSync(base, { recursive: true })
  const dir = mkdtempSync(join(base, 'prueba-sesiones-registro-'))
  const crear = () => new Sessions(dir, () => {}, () => {}, () => {}, () => {}, () => ({ send() {}, steer() {}, async interrupt() {}, close() {} }))
  const a = crear()
  const roto = a.create({ cardId: 'prueba', title: 'Roto', model: 'codex:prueba', cwd: dir })
  const sano = a.create({ cardId: 'prueba', title: 'Sano', model: 'codex:prueba', cwd: dir })
  a.closeAll()
  guardar(join(dir, `${sano.id}.jsonl`), JSON.stringify({ t: 'user', text: 'Hola', at: 1 }) + '\n')
  // Trabajaba cuando se apagó la computadora: al abrir se lee su historial, que no se puede (aquí, una carpeta).
  const meta = JSON.parse(readFileSync(join(dir, `${roto.id}.json`), 'utf8'))
  guardar(join(dir, `${roto.id}.json`), JSON.stringify({ ...meta, running: true }))
  rmSync(join(dir, `${roto.id}.jsonl`), { force: true })
  mkdirSync(join(dir, `${roto.id}.jsonl`))
  const errores = t.mock.method(console, 'error', () => {})
  const b = crear()
  t.after(() => {
    b.closeAll()
    rmSync(dir, { recursive: true, force: true })
  })
  assert.ok(b.meta(roto.id), 'sigue en la lista')
  assert.equal(b.get(sano.id)!.events[0].t, 'user')
  assert.ok(errores.mock.calls.some((c) => String(c.arguments[0]).includes(`historial del hilo ${roto.id}`)), 'avisa en el registro')
})

test('si Windows no deja borrar el archivo del hilo, el hilo se queda entero', (t) => {
  const base = resolve('data')
  mkdirSync(base, { recursive: true })
  const dir = mkdtempSync(join(base, 'prueba-sesiones-registro-'))
  const quitados: string[] = []
  const a = new Sessions(dir, () => {}, () => {}, (id) => quitados.push(id), () => {}, () => ({ send() {}, steer() {}, async interrupt() {}, close() {} }))
  t.after(() => {
    a.closeAll()
    rmSync(dir, { recursive: true, force: true })
  })
  const meta = a.create({ cardId: 'prueba', title: 'Prueba', model: 'codex:prueba', cwd: dir })
  const original = fs.rmSync
  const borra = t.mock.method(fs, 'rmSync', (ruta: string, opciones?: fs.RmOptions) => {
    if (ruta === join(dir, `${meta.id}.json`)) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' })
    return original(ruta, opciones)
  })
  syncBuiltinESMExports()
  t.after(() => (borra.mock.restore(), syncBuiltinESMExports()))
  assert.throws(() => a.remove(meta.id), /EBUSY/)
  assert.ok(a.meta(meta.id), 'sigue en la lista')
  assert.ok(existsSync(join(dir, `${meta.id}.json`)))
  assert.deepEqual(quitados, [])
})
