import assert from 'node:assert/strict'
import fs, { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { aLaPapelera, guardar } from './disco.ts'

// Solo en Mac, donde los videos no se borraban: va de verdad a la Papelera, y sin el respaldo de `~/.Trash` (que avisa
// por `console.error`), para saber que macOS aceptó moverlo. Los nombres llevan lo que rompe un comando mal armado.
test('en Mac, un video va a la Papelera sin pedir permiso para el Finder', { skip: process.platform !== 'darwin' }, async (t) => {
  const carpeta = mkdtempSync(join(tmpdir(), 'sloth-papelera-'))
  t.after(() => rmSync(carpeta, { recursive: true, force: true }))
  const avisos = t.mock.method(console, 'error', () => {})
  const videos = ['1. TÍTULO.mp4', "el 'bueno' (final).mp4"].map((n) => join(carpeta, n))
  for (const v of videos) writeFileSync(v, 'video')

  assert.deepEqual(await aLaPapelera(videos), [])
  assert.ok(videos.every((v) => !existsSync(v)))
  assert.deepEqual(avisos.mock.calls.map((c) => c.arguments), [])

  // Uno que ya no está no rompe nada ni deja otro sin mover.
  const otro = join(carpeta, 'otro.mp4')
  writeFileSync(otro, 'video')
  assert.deepEqual(await aLaPapelera([videos[0], otro]), [])
  assert.ok(!existsSync(otro))
})

/**
 * En Windows, el antivirus abre lo recién escrito y por un momento no deja reemplazarlo (EPERM). `guardar` lo reintenta
 * en vez de escribir directo sobre el bueno, que con un corte a la mitad dejaba el JSON a medias.
 */
test('guardar reintenta el cambio del temporal si Windows lo tiene ocupado un momento', (t) => {
  const carpeta = mkdtempSync(join(tmpdir(), 'sloth-guardar-'))
  t.after(() => rmSync(carpeta, { recursive: true, force: true }))
  const plataforma = Object.getOwnPropertyDescriptor(process, 'platform')!
  Object.defineProperty(process, 'platform', { value: 'win32' })
  t.after(() => Object.defineProperty(process, 'platform', plataforma))
  const archivo = join(carpeta, 'hilo.json')
  writeFileSync(archivo, '{"antes":true}')
  const original = fs.renameSync
  let fallos = 2
  const cambio = t.mock.method(fs, 'renameSync', (de: string, a: string) => {
    if (fallos-- > 0) throw Object.assign(new Error('EPERM: operation not permitted, rename'), { code: 'EPERM' })
    return original(de, a)
  })
  syncBuiltinESMExports()
  const directo = t.mock.method(fs, 'writeFileSync')
  syncBuiltinESMExports()
  t.after(() => (cambio.mock.restore(), directo.mock.restore(), syncBuiltinESMExports()))

  guardar(archivo, '{"despues":true}')
  assert.equal(readFileSync(archivo, 'utf8'), '{"despues":true}')
  assert.equal(cambio.mock.callCount(), 3)
  // Solo se escribió el temporal: nunca encima del bueno.
  assert.deepEqual(directo.mock.calls.map((c) => c.arguments[0]), [`${archivo}.tmp`])
  assert.equal(existsSync(`${archivo}.tmp`), false)
})

test('si no se puede ni reemplazar ni escribir, guardar falla sin dejar el temporal', (t) => {
  const carpeta = mkdtempSync(join(tmpdir(), 'sloth-guardar-'))
  t.after(() => rmSync(carpeta, { recursive: true, force: true }))
  const archivo = join(carpeta, 'hilo.json')
  writeFileSync(archivo, 'antes')
  const original = fs.writeFileSync
  const ocupado = () => { throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }) }
  const cambio = t.mock.method(fs, 'renameSync', ocupado)
  const escribe = t.mock.method(fs, 'writeFileSync', (ruta: string, datos: string) => (ruta === archivo ? ocupado() : original(ruta, datos)))
  syncBuiltinESMExports()
  t.after(() => (cambio.mock.restore(), escribe.mock.restore(), syncBuiltinESMExports()))

  assert.throws(() => guardar(archivo, 'después'), /EBUSY/)
  assert.equal(existsSync(`${archivo}.tmp`), false)
})

test('lo leído de cada video se recuerda de un arranque a otro, y no vale si el video cambió', async () => {
  const d = mkdtempSync(join(tmpdir(), 'leidos-'))
  // Cada import con otra consulta es un arranque: la memoria empieza vacía.
  const arranque = async (n: number) => {
    const m = (await import(`./disco.ts?arranque=${n}`)) as typeof import('./disco.ts')
    m.recordarLeidos(join(d, 'leidos.json'))
    return m
  }
  try {
    const [v, otro] = [join(d, 'v.mp4'), join(d, 'otro.mp4')]
    writeFileSync(v, 'uno')
    writeFileSync(otro, 'dos')
    const uno = await arranque(1)
    const real = uno.huella(v)
    uno.huella(otro)
    await uno.guardarLeidos()
    // Con otra huella en el archivo se nota que sale de ahí, sin leer el video.
    const guardado = JSON.parse(readFileSync(join(d, 'leidos.json'), 'utf8'))
    assert.equal(guardado[v].huella, real)
    guardado[v].huella = 'f'.repeat(64)
    writeFileSync(join(d, 'leidos.json'), JSON.stringify(guardado))
    rmSync(otro)
    const dos = await arranque(2)
    assert.equal(dos.huella(v), 'f'.repeat(64))
    assert.equal(dos.huella(otro), '')
    await dos.guardarLeidos()
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(d, 'leidos.json'), 'utf8'))), [v])
    // El mismo tamaño con otra fecha es otra versión.
    utimesSync(v, new Date(1e12), new Date(1e12))
    assert.equal(dos.huella(v), real)
    writeFileSync(join(d, 'leidos.json'), '{"a')
    assert.equal((await arranque(3)).huella(v), real)
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})
