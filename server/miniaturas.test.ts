import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { limpiarMiniaturas } from './miniaturas.ts'

test('la limpieza borra las viejas y lo que quedó a medias, no lo que FFmpeg está escribiendo', async () => {
  const d = mkdtempSync(join(tmpdir(), 'miniaturas-'))
  try {
    const hace = { 'nueva.webp': 60_000, 'vieja.webp': 31 * 24 * 3600_000, '_escribiendo.webp': 5_000, '_a-medias.webp': 3600_000 }
    for (const [f, ms] of Object.entries(hace)) {
      writeFileSync(join(d, f), 'x')
      utimesSync(join(d, f), new Date(Date.now() - ms), new Date(Date.now() - ms))
    }
    await limpiarMiniaturas(d)
    assert.deepEqual(readdirSync(d).sort(), ['_escribiendo.webp', 'nueva.webp'])
    await limpiarMiniaturas(join(d, 'no-existe'))
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})
