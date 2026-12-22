import assert from 'node:assert/strict'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { cadaLinea, leerHistorial, primerUsuario } from './historial.ts'
import { guardar } from './disco.ts'
import { buildTimeline } from '../web/src/items.ts'

test('la vista compacta sobrevive al reinicio, se invalida al escribir y conserva salidas y estados', async (t) => {
  const base = resolve('data')
  mkdirSync(base, { recursive: true })
  const dir = mkdtempSync(join(base, 'prueba-historial-'))
  t.after(() => {
    assert.ok(dir.startsWith(base + '\\') || dir.startsWith(base + '/'))
    rmSync(dir, { recursive: true, force: true })
  })
  const file = join(dir, 'hilo.jsonl'), vista = join(dir, 'vistas/hilo.json')
  guardar(file, [
    { t: 'tool', id: 'a', name: 'Bash', input: { command: 'prueba' } },
    { t: 'tool_update', id: 'a', output: 'viejo '.repeat(50), error: true },
    { t: 'tool_update', id: 'a', output: 'actual' },
    { t: 'tool_update', id: 'a', delta: ' y final', done: true },
  ].map((e) => JSON.stringify(e)).join('\n') + '\n')
  const [a, b] = await Promise.all([leerHistorial(file, vista), leerHistorial(file, vista)])
  assert.equal(a, b, 'dos ventanas comparten una lectura')
  assert.equal(a.length, 4)
  assert.equal(a[1].t === 'tool_update' && a[1].output, undefined)
  assert.equal(a[1].t === 'tool_update' && a[1].error, true)
  assert.deepEqual(await leerHistorial(file, vista), a)
  assert.equal(JSON.parse(readFileSync(vista, 'utf8')).version, 1)
  appendFileSync(file, JSON.stringify({ t: 'tool_update', id: 'a', output: 'nuevo', done: true }) + '\n')
  const nueva = await leerHistorial(file, vista)
  assert.equal(nueva.length, 5)
  const item = buildTimeline(nueva)[0]
  assert.equal(item.kind === 'tool' && item.output, 'nuevo')
  assert.equal(item.kind === 'tool' && item.error, true)
  guardar(vista, '{roto')
  assert.deepEqual(await leerHistorial(file, vista), nueva, 'una caché dañada se reconstruye')
})

test('sin salidas repetidas no se guarda una copia entera del registro, y se lee por tandas sin perder líneas', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'prueba-historial-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'hilo.jsonl'), vista = join(dir, 'vistas', 'hilo.json')
  // Una línea de varias tandas, un separador de línea de Unicode dentro de un texto y saltos de Windows.
  const eventos = [
    { t: 'user', text: 'hola\u2028otra', at: 1 },
    ...Array.from({ length: 4000 }, (_, i) => ({ t: 'text', id: `m${i}`, delta: `${i} áéí 🦥 `.repeat(20) })),
    { t: 'text', id: 'larga', delta: '漢🦥'.repeat(300_000) },
    { t: 'turn_end' }
  ]
  writeFileSync(file, eventos.map((e, i) => JSON.stringify(e) + (i % 2 ? '\r\n' : '\n')).join('') + '\n{línea dañada')
  mkdirSync(join(dir, 'vistas'))
  writeFileSync(vista, JSON.stringify({ version: 1, bytes: 1, mtime: 1, terminado: true, events: [] }))
  assert.deepEqual(await leerHistorial(file, vista), eventos)
  assert.ok(!existsSync(vista), 'la vista de antes, que ya no vale, se quita')
  assert.deepEqual(readdirSync(join(dir, 'vistas')), [])
  assert.deepEqual(await leerHistorial(join(dir, 'no-existe.jsonl'), vista), [])
})

test('la vista dice si el registro acaba a medias, para cerrar esa línea antes de seguir', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'prueba-historial-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'hilo.jsonl'), vista = join(dir, 'vistas', 'hilo.json')
  const lineas = ['uno', 'dos', 'tres'].map((o) => JSON.stringify({ t: 'tool_update', id: 'a', output: o.repeat(500) })).join('\n')
  for (const [fin, terminado] of [['\n', true], ['', false]] as const) {
    writeFileSync(file, lineas + fin)
    const leido = await leerHistorial(file, vista)
    const guardada = JSON.parse(readFileSync(vista, 'utf8'))
    assert.equal(guardada.terminado, terminado)
    assert.deepEqual(guardada.events, leido)
    assert.deepEqual(leido.map((e) => e.t === 'tool_update' && e.output?.length), [undefined, undefined, 2000])
  }
})

test('el primer mensaje se lee del principio, aunque el registro sea enorme o tenga líneas dañadas', (t) => {
  const base = resolve('data')
  mkdirSync(base, { recursive: true })
  const dir = mkdtempSync(join(base, 'prueba-primer-usuario-'))
  t.after(() => {
    assert.ok(dir.startsWith(base + '\\') || dir.startsWith(base + '/'))
    rmSync(dir, { recursive: true, force: true })
  })
  const file = join(dir, 'hilo.jsonl')
  // Más largo que un trozo de lectura, con letras de varios bytes partidas entre dos trozos.
  const usuario = { t: 'user', text: 'á漢🦥'.repeat(20000) + '\nIdea: canal/idea', at: 1 }
  guardar(file, '{línea dañada}\n' + JSON.stringify({ t: 'info', text: 'Inicio' }) + '\n' + JSON.stringify(usuario) + '\n')
  // Lo de después no se lee: leer 64 MB de más tardaría segundos.
  truncateSync(file, 64 * 1024 * 1024)
  const antes = performance.now()
  assert.deepEqual(primerUsuario(file), usuario)
  assert.ok(performance.now() - antes < 500)
  guardar(file, JSON.stringify({ t: 'info', text: 'Aún sin mensaje' }))
  assert.equal(primerUsuario(file), undefined)
  appendFileSync(file, '\n' + JSON.stringify(usuario))
  assert.deepEqual(primerUsuario(file), usuario, 'la última línea, sin salto al final, también cuenta')
  assert.equal(primerUsuario(join(dir, 'no-existe.jsonl')), undefined)
})

test('el registro se lee por líneas, sin juntarlo en una sola cadena, aunque una línea ocupe varios trozos', (t) => {
  const base = resolve('data')
  mkdirSync(base, { recursive: true })
  const dir = mkdtempSync(join(base, 'prueba-cada-linea-'))
  t.after(() => {
    assert.ok(dir.startsWith(base + '\\') || dir.startsWith(base + '/'))
    rmSync(dir, { recursive: true, force: true })
  })
  const file = join(dir, 'hilo.jsonl')
  const larga = '漢🦥'.repeat(50000) // 350 KB: varios trozos, con letras partidas entre ellos
  const leer = () => {
    const lineas: string[] = []
    const aMedias = cadaLinea(file, (l) => void lineas.push(l.toString()))
    return { lineas, aMedias }
  }
  guardar(file, `uno\n\n${larga}\ndos\n`)
  assert.deepEqual(leer(), { lineas: ['uno', '', larga, 'dos'], aMedias: false })
  appendFileSync(file, `tres${larga}`)
  assert.deepEqual(leer(), { lineas: ['uno', '', larga, 'dos', `tres${larga}`], aMedias: true }, 'la última, sin su salto, también llega')
  const vistas: string[] = []
  cadaLinea(file, (l) => (vistas.push(l.toString()), vistas.length === 3))
  assert.deepEqual(vistas, ['uno', '', larga], 'deja de leer cuando se le pide')
  guardar(file, '')
  assert.deepEqual(leer(), { lineas: [], aMedias: false })
})
