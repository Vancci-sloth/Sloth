import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PROVEEDORES_UGC } from '../shared/ugc.ts'
import { PROBADOS } from './ugc.ts'

test('toda prueba de llave es de un proveedor que existe', () => {
  const ids = new Set(PROVEEDORES_UGC.map((p) => p.id))
  for (const id of PROBADOS()) assert.ok(ids.has(id), `Hay una prueba para «${id}», que ya no está en PROVEEDORES_UGC.`)
})

test('todos los proveedores saben probar su llave', () => {
  const probados = new Set(PROBADOS())
  const sin = PROVEEDORES_UGC.filter((p) => !probados.has(p.id)).map((p) => p.id)
  // Si alguno se queda sin prueba, Opciones lo dice al usuario; esto solo lo deja por escrito.
  assert.deepEqual(sin, [], `Sin prueba contra su API: ${sin.join(', ')}.`)
})
