import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TrabajoMeta } from '../shared/meta.ts'
import { podarTrabajos } from './meta/index.ts'

test('podar los pedidos de Meta no olvida los que siguen en fila o generando', () => {
  const trabajos = new Map<string, Pick<TrabajoMeta, 'estado'>>()
  // Un lote grande: los primeros siguen esperando su turno.
  for (let i = 0; i < 5; i++) trabajos.set(`fila${i}`, { estado: 'en-fila' })
  trabajos.set('generando', { estado: 'generando' })
  for (let i = 0; i < 6; i++) trabajos.set(`lista${i}`, { estado: i % 2 ? 'lista' : 'error' })
  podarTrabajos(trabajos, 8)
  assert.equal(trabajos.size, 8)
  for (let i = 0; i < 5; i++) assert.ok(trabajos.has(`fila${i}`))
  assert.ok(trabajos.has('generando'))
  // Se van los terminados más viejos.
  assert.deepEqual([...trabajos.keys()].filter((k) => k.startsWith('lista')), ['lista4', 'lista5'])
})

test('si todos siguen en curso, no se olvida ninguno', () => {
  const trabajos = new Map<string, Pick<TrabajoMeta, 'estado'>>()
  for (let i = 0; i < 4; i++) trabajos.set(String(i), { estado: 'en-fila' })
  podarTrabajos(trabajos, 2)
  assert.equal(trabajos.size, 4)
})
