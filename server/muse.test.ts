import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

// `agentes.ts` lee sus piezas al importarse: que no mire las de esta computadora.
process.env.APPDATA = mkdtempSync(join(tmpdir(), 'sloth-muse-'))
const { sesionMuse } = await import('./muse.ts')

test('Muse Code está conectada solo si su auth.json tiene la credencial, y dice el correo', () => {
  // Así lo deja `muse logout` (y así estaba cuando Opciones decía «Cuenta conectada» por la lista de modelos).
  assert.deepEqual(sesionMuse({ schema_version: 1, providers: {} }, false), { conectada: false })
  assert.deepEqual(sesionMuse(null, false), { conectada: false })
  assert.deepEqual(sesionMuse({ schema_version: 1, providers: { meta: { api_key: 'x', user_email: 'yo@ejemplo.com', user_full_name: 'Yo' } } }, false), {
    conectada: true,
    quien: 'yo@ejemplo.com'
  })
  assert.deepEqual(sesionMuse({ providers: { meta: { api_key: 'x', user_full_name: 'Yo' } } }, false), { conectada: true, quien: 'Yo' })
})

test('Un META_API_KEY en las variables cuenta como conectada aunque no haya cuenta', () => {
  assert.deepEqual(sesionMuse({ providers: {} }, true), { conectada: true, quien: 'META_API_KEY de tus variables' })
})
