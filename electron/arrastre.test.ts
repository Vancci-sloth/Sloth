import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { arrastrable } from './arrastre.ts'

test('solo se saca arrastrando un archivo que existe, con su ruta entera y de un tipo que Sloth entrega', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'sloth-arrastre-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const video = join(base, 'Video Final.MP4')
  const datos = join(base, 'llaves.json')
  writeFileSync(video, 'x')
  writeFileSync(datos, '{}')

  assert.equal(arrastrable(video), video)
  assert.equal(arrastrable(datos), null) // los datos de Sloth no salen así
  assert.equal(arrastrable(join(base, 'no-esta.mp4')), null)
  assert.equal(arrastrable(base), null) // una carpeta
  assert.equal(arrastrable('Video Final.MP4'), null) // relativa: no se sabe de dónde
  assert.equal(arrastrable(undefined), null)
  assert.equal(arrastrable({ ruta: video }), null)
  assert.equal(arrastrable(`${video}\0.mp4`), null)
})
