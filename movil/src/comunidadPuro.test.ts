import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ComentarioComunidad } from '../../shared/types'
import { conversaciones, tocaLeer } from './comunidadPuro.ts'

test('al volver al feed se lee otra vez solo si mandaste algo o si ya pasó un rato', () => {
  const l = { cuando: 1_000_000, envios: 3 }
  assert.equal(tocaLeer(l, 1_000_000, 3), false)
  assert.equal(tocaLeer(l, 1_000_000 + 60_000, 3), false)
  assert.equal(tocaLeer(l, 1_000_000 + 60_000, 4), true)
  assert.equal(tocaLeer(l, 1_000_000 + 121_000, 3), true)
  // La que falló queda en cero: la siguiente vez se intenta.
  assert.equal(tocaLeer({ cuando: 0, envios: 3 }, 1_000_000, 3), true)
})

test('cada comentario va con sus respuestas, en orden, aunque una respuesta llegue antes', () => {
  const x = (id: string, responde?: string) => ({ id, responde }) as ComentarioComunidad
  const r = conversaciones([x('b1', 'b'), x('a'), x('b'), x('a1', 'a'), x('b2', 'b'), x('huerfana', 'borrado')])
  assert.deepEqual(r.map((c) => [c.primero.id, c.respuestas.map((y) => y.id)]), [['a', ['a1']], ['b', ['b1', 'b2']]])
  assert.deepEqual(conversaciones([]), [])
})
