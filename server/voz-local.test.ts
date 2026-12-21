import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { segundosWav, wavDePcm } from '../shared/voz.ts'
import { conRespaldo, noSePuede, vozLocal } from './voz/local.ts'

// La voz clonada en tu computadora (`server/voz/local.ts`) sin el modelo: un proceso de mentira hace de
// `voz_local.py servir`, con el mismo protocolo (renglones `@@sloth {…}` entre lo que escriben las bibliotecas).

const FALSO = `
import { writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
console.log('Loading weights… (esto lo escribe una biblioteca, no Sloth)')
console.log('@@sloth ' + JSON.stringify({ listo: true, dispositivo: 'cpu' }))
for await (const renglon of createInterface({ input: process.stdin })) {
  const p = JSON.parse(renglon)
  const texto = p.trozos.join(' ')
  if (texto.includes('MUERE')) process.exit(3)
  if (texto.includes('FALLA')) { console.log('@@sloth ' + JSON.stringify({ id: p.id, error: 'RuntimeError: sin memoria' })); continue }
  const datos = Buffer.alloc(24000 * 2)
  const cabeza = Buffer.alloc(44)
  cabeza.write('RIFF', 0); cabeza.writeUInt32LE(36 + datos.length, 4); cabeza.write('WAVE', 8); cabeza.write('fmt ', 12)
  cabeza.writeUInt32LE(16, 16); cabeza.writeUInt16LE(1, 20); cabeza.writeUInt16LE(1, 22); cabeza.writeUInt32LE(24000, 24)
  cabeza.writeUInt32LE(48000, 28); cabeza.writeUInt16LE(2, 32); cabeza.writeUInt16LE(16, 34); cabeza.write('data', 36); cabeza.writeUInt32LE(datos.length, 40)
  writeFileSync(p.salida, Buffer.concat([cabeza, datos]))
  console.log('@@sloth ' + JSON.stringify({ id: p.id, avance: 1, de: p.trozos.length }))
  console.log('@@sloth ' + JSON.stringify({ id: p.id, ok: true, segundos: 1, referencia: p.referencia }))
}
`

/** Una carpeta con lo que deja una instalación (el Python del entorno, su `pyvenv.cfg` y la marca) y el proceso falso. */
function preparar(t: { after(fn: () => void): void }, instalado = true) {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-voz-local-'))
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }))
  const raiz = join(dir, 'raiz')
  const python = process.platform === 'win32' ? join(raiz, 'python', 'Scripts', 'python.exe') : join(raiz, 'python', 'bin', 'python3')
  if (instalado) {
    mkdirSync(join(python, '..'), { recursive: true })
    writeFileSync(python, '')
    writeFileSync(join(raiz, 'python', 'pyvenv.cfg'), `home = ${dir}\n`)
    writeFileSync(join(raiz, 'listo.json'), '{}')
  }
  const falso = join(dir, 'falso.mjs')
  writeFileSync(falso, FALSO)
  const lanzados: string[] = []
  const local = vozLocal(join(dir, 'data'), dir, {
    raiz,
    ocioso: 60_000,
    lanzar: (py, _procesos, env) => (lanzados.push(py), spawn(process.execPath, [falso], { env, stdio: ['pipe', 'pipe', 'pipe'] }))
  })
  t.after(() => local.cerrar())
  return { dir, raiz, local, lanzados }
}

/** Unos segundos de un WAV de 24 kHz, mono, con un tono (lo que sube el usuario). */
const grabacion = (segundos: number) => {
  const pcm = new Uint8Array(24000 * 2 * segundos)
  const v = new DataView(pcm.buffer)
  for (let i = 0; i < pcm.length / 2; i++) v.setInt16(i * 2, Math.round(Math.sin(i / 10) * 8000), true)
  return wavDePcm([pcm], 24000)
}

test('dónde se puede: Windows x64, Mac con Apple Silicon y Linux; en Mac con Intel y Windows con ARM, no, y lo dice', () => {
  assert.equal(noSePuede('win32', 'x64'), null)
  assert.equal(noSePuede('darwin', 'arm64'), null)
  assert.equal(noSePuede('linux', 'x64'), null)
  assert.equal(noSePuede('linux', 'arm64'), null)
  assert.match(noSePuede('darwin', 'x64') ?? '', /Mac con Intel/)
  assert.match(noSePuede('win32', 'arm64') ?? '', /ARM/)
})

test('sin Chatterbox la voz cae a su respaldo y lo dice; sin respaldo, el agente sabe que debe pedirla', () => {
  const puede = (v: string) => v === 'Fola'
  assert.deepEqual(conRespaldo('local:mi-voz', true, 'Fola', puede), { voz: 'local:mi-voz' })
  const cae = conRespaldo('local:mi-voz', false, 'Fola', puede)
  assert.ok('voz' in cae && cae.voz === 'Fola')
  assert.match(cae.aviso ?? '', /no está instalada.*salió con la que tenías antes, Fola/)
  const falla = conRespaldo('local:mi-voz', true, 'Fola', puede, 'RuntimeError: sin memoria')
  assert.ok('voz' in falla && falla.voz === 'Fola' && /falló \(RuntimeError: sin memoria\)/.test(falla.aviso ?? ''))
  // Un respaldo que tampoco se puede usar (sin la cuenta de Google) no sirve: error para el agente.
  const sinNada = conRespaldo('local:mi-voz', false, 'Riko', puede)
  assert.ok('error' in sinNada && /pídele la voz/.test(sinNada.error))
  assert.ok('error' in conRespaldo('local:mi-voz', false, undefined, puede))
})

test('guarda tu voz de una grabación, con su respaldo, y la quita con su grabación', async (t) => {
  const { dir, local } = preparar(t)
  const id = await local.clonar('Mi Voz Ñandú', grabacion(5), 'Fola')
  assert.match(id, /^mi-voz-nandu-[a-z0-9]+$/)
  const archivo = join(dir, 'data', 'locales', `${id}.wav`)
  assert.ok(existsSync(archivo), 'la grabación se queda en data/voz/locales')
  assert.ok((segundosWav(readFileSync(archivo)) ?? 0) >= 4.9)
  assert.deepEqual(local.estado().voces, [{ id, nombre: 'Mi Voz Ñandú', descripcion: 'Tu voz, en esta computadora', propia: true, respaldo: 'Fola' }])
  local.ponerRespaldo(id, 'local:otra') // una local no es respaldo de otra
  assert.equal(local.respaldo(id), 'Fola')
  local.ponerRespaldo(id, 'fish:abc')
  assert.equal(local.respaldo(id), 'fish:abc')
  // Se lee igual al volver a abrir Sloth.
  const otra = vozLocal(join(dir, 'data'), dir, { raiz: join(dir, 'raiz') })
  assert.equal(otra.nombre(id), 'Mi Voz Ñandú')
  local.borrar(id)
  assert.equal(existsSync(archivo), false)
  assert.deepEqual(local.estado().voces, [])
  await assert.rejects(local.clonar('Corta', grabacion(2)), /menos de 3 segundos/)
})

test('genera con el modelo cargado una vez, sobrevive a un pedido que falla y vuelve a abrirlo si se cae', async (t) => {
  const { local, lanzados } = preparar(t)
  assert.equal(local.estado().instalado, true)
  const id = await local.clonar('Mi voz', grabacion(4))
  const a = await local.generar(id, 'Hola, esta es mi voz.')
  assert.equal(a.segundos, 1)
  assert.equal(segundosWav(a.wav), 1)
  await local.generar(id, 'Otra frase.')
  assert.equal(lanzados.length, 1, 'el modelo se carga una sola vez')
  await assert.rejects(local.generar(id, 'FALLA aquí'), /sin memoria/)
  await local.generar(id, 'Sigue cargado.')
  assert.equal(lanzados.length, 1)
  await assert.rejects(local.generar(id, 'MUERE'), /se cerró \(código 3\)/)
  await local.generar(id, 'Se vuelve a abrir.')
  assert.equal(lanzados.length, 2)
  assert.equal(local.ocupado(), null)
  await assert.rejects(local.generar('no-existe', 'Hola'), /ya no está la grabación/)
})

test('sin instalar no genera (el servidor cae al respaldo), y quitarlo borra el modelo pero no tus voces', async (t) => {
  const sin = preparar(t, false)
  assert.equal(sin.local.estado().instalado, false)
  assert.ok(sin.local.estado().descarga >= 3.6, 'dice cuánto baja')
  const id = await sin.local.clonar('Mi voz', grabacion(4), 'Fola')
  await assert.rejects(sin.local.generar(id, 'Hola'), /no está instalada/)
  assert.equal(sin.lanzados.length, 0)

  const con = preparar(t)
  const mia = await con.local.clonar('Mi voz', grabacion(4))
  con.local.desinstalar()
  assert.equal(existsSync(con.raiz), false)
  assert.equal(con.local.estado().instalado, false)
  assert.equal(con.local.estado().voces[0]?.id, mia)
})
