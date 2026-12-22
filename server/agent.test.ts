import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentEvent } from '../shared/types.ts'
import { type AgentOptions, conTrozosJuntos } from './agent.ts'

test('los trozos seguidos del mismo bloque salen juntos, en su orden y antes de cualquier otra cosa', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const salio: (AgentEvent | string)[] = []
  const o = conTrozosJuntos({ onEvent: (e: AgentEvent) => salio.push(e), onExit: (c?: { error: string }) => salio.push(`cierre: ${c?.error}`) } as unknown as AgentOptions)
  const texto = (id: string, delta: string, parent?: string) => ({ t: 'text' as const, id, delta, ...(parent ? { parent } : {}) })
  const primero = texto('a', 'ho')
  o.onEvent(primero)
  o.onEvent(texto('a', 'la'))
  assert.deepEqual(salio, [])
  t.mock.timers.tick(100)
  assert.deepEqual(salio.splice(0), [texto('a', 'hola')])
  assert.equal(primero.delta, 'ho', 'el evento del agente no se toca')

  // Otro bloque, el pensamiento del mismo o lo de un subagente no se mezclan.
  o.onEvent(texto('a', '1'))
  o.onEvent({ t: 'thinking', id: 'a', delta: '2' })
  o.onEvent(texto('b', '3'))
  o.onEvent(texto('b', '4', 'hijo'))
  o.onEvent({ t: 'turn_end', at: 1, ok: true })
  assert.deepEqual(salio.splice(0), [texto('a', '1'), { t: 'thinking', id: 'a', delta: '2' }, texto('b', '3'), texto('b', '4', 'hijo'), { t: 'turn_end', at: 1, ok: true }])

  // Al cerrarse el agente, lo último que dijo va antes del aviso, y no sale otra vez después.
  o.onEvent(texto('c', 'fin'))
  o.onExit?.({ error: 'se cayó', turno: true })
  t.mock.timers.tick(1000)
  assert.deepEqual(salio, [texto('c', 'fin'), 'cierre: se cayó'])
})
