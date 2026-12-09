import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { Card } from '../shared/types.ts'
import { deLaComunidad, faltan, quitarDeLaComunidad } from './estilos-apoyo.ts'

/** Una Fábrica con un estilo de la tienda (y su copia de antes), uno tuyo, uno de La Fábrica y sus enlaces de Claude. */
function sloth(t: test.TestContext) {
  const raiz = mkdtempSync(join(tmpdir(), 'sloth-apoyo-'))
  t.after(() => rmSync(raiz, { recursive: true, force: true }))
  const app = join(raiz, 'app')
  const enlaces = join(raiz, 'enlaces')
  mkdirSync(enlaces)
  for (const s of ['de-tienda', 'mio', 'video-base', 'video-explicativo']) {
    mkdirSync(join(app, 'skills', s), { recursive: true })
    writeFileSync(join(app, 'skills', s, 'SKILL.md'), `# ${s}`)
    symlinkSync(join(app, 'skills', s), join(enlaces, s), 'junction')
  }
  for (const c of ['2026-11-01 10.00 antes de actualizar de-tienda', '2026-11-02 10.00 estilo borrado mio']) {
    mkdirSync(join(app, 'data', 'skills-tuyas', c, c.split(' ').at(-1)!), { recursive: true })
  }
  const card = (id: string, mas: Partial<Card> = {}): Card => ({ id, title: id, description: '', skill: id, cwd: '', ...mas })
  const cards = [
    card('video-explicativo'),
    card('de-tienda', { tuya: true, origen: { publicacion: 'abc', llave: 'x.estilo', sloth: '0.4.1' } }),
    // La duplicada de uno de la tienda sigue siéndolo.
    card('de-tienda-2', { skill: 'de-tienda', tuya: true, origen: { publicacion: 'abc', llave: 'x.estilo', sloth: '0.4.1' } }),
    card('mio', { tuya: true, origen: { sloth: '0.4.1' } })
  ]
  return { app, enlaces, cards }
}

test('sin apoyo, la skill de un estilo de la comunidad se borra sin copia; los tuyos y los de La Fábrica se quedan', (t) => {
  const { app, enlaces, cards } = sloth(t)
  assert.deepEqual(cards.map(deLaComunidad), [false, true, true, false])
  assert.deepEqual(faltan(app, cards), [])

  assert.deepEqual(quitarDeLaComunidad({ app, cards, enUso: () => false, enlaces: [enlaces] }), ['de-tienda'])
  assert.deepEqual(readdirSync(join(app, 'skills')).sort(), ['mio', 'video-base', 'video-explicativo'])
  assert.deepEqual(readdirSync(enlaces).sort(), ['mio', 'video-base', 'video-explicativo'])
  assert.deepEqual(readdirSync(join(app, 'data', 'skills-tuyas')), ['2026-11-02 10.00 estilo borrado mio'])

  // Al volver a apoyar, se baja otra vez: una vez por skill, aunque la usen dos cards.
  assert.deepEqual(faltan(app, cards).map((c) => c.id), ['de-tienda'])
  // Otra vuelta no tiene nada que borrar.
  assert.deepEqual(quitarDeLaComunidad({ app, cards, enUso: () => false, enlaces: [enlaces] }), [])
})

test('la de un estilo con un hilo trabajando espera, y la que usa también otra card no se toca', (t) => {
  const { app, enlaces, cards } = sloth(t)
  assert.deepEqual(quitarDeLaComunidad({ app, cards, enUso: (id) => id === 'de-tienda-2', enlaces: [enlaces] }), [])
  assert.ok(existsSync(join(app, 'skills', 'de-tienda', 'SKILL.md')))

  const conOtra = [...cards, { id: 'otra', title: 'Otra', description: '', skill: 'de-tienda', cwd: '', tuya: true } as Card]
  assert.deepEqual(quitarDeLaComunidad({ app, cards: conOtra, enUso: () => false, enlaces: [enlaces] }), [])
  assert.ok(existsSync(join(app, 'skills', 'de-tienda', 'SKILL.md')))
})
