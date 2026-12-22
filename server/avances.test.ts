import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Card, ServerPush, SessionMeta } from '../shared/types.ts'
import { avances } from './avances.ts'
import type { Sessions } from './sessions.ts'

const quieto = () => new Promise((r) => setTimeout(r, 60))

test('al cambiar las cards solo se vuelven a mirar los hilos de la que cambió de etapas', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'avances-'))
  try {
    for (const c of ['uno', 'dos']) {
      mkdirSync(join(cwd, c))
      writeFileSync(join(cwd, c, 'guion.md'), 'x')
    }
    const guion = { nombre: 'Guion', listo: 'guion.md', fase: 'guion' as const }
    const card = (id: string, etapas: Card['etapas'], title = id) => ({ id, title, cwd, etapas }) as Card
    const hilos = ['uno', 'dos'].map((id) => ({ id, cardId: id, cwd, carpeta: id }) as unknown as SessionMeta)
    let cards = [card('uno', [guion]), card('dos', [guion])]
    const mirados: string[] = []
    const sessions = { list: () => [...hilos], meta: (id: string) => (mirados.push(id), hilos.find((h) => h.id === id)) } as unknown as Sessions
    const avisos: ServerPush[] = []
    const a = avances(sessions, () => cards, (m) => avisos.push(m))
    await quieto()
    assert.deepEqual(mirados.splice(0), ['uno', 'dos'])
    assert.equal(avisos.length, 2)

    cards = [card('uno', [guion], 'Otro título'), card('dos', [guion])]
    a.oir({ type: 'cards', cards })
    await quieto()
    assert.deepEqual(mirados.splice(0), [])

    cards = [card('uno', [guion]), card('dos', [guion, { nombre: 'Video', listo: 'out/final.mp4' }])]
    a.oir({ type: 'cards', cards })
    await quieto()
    assert.deepEqual(mirados.splice(0), ['dos'])
    assert.equal(avisos.length, 3)

    // Una card que se quita: el avance de sus hilos se olvida.
    cards = [cards[0]]
    a.oir({ type: 'cards', cards })
    await quieto()
    assert.deepEqual(Object.keys(a.todos()), ['uno'])
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})
