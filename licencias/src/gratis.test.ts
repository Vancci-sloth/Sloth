// Con `TODO_GRATIS` en "1" (licencias/wrangler.jsonc), nada es solo de quien apoya: docs/MONETIZACION.md.
import assert from 'node:assert/strict'
import test from 'node:test'
import { apoya, apoyaHoy, gratis } from './base.ts'
import { apoya as apoyaEnLaComunidad } from './comunidad.ts'

// Sin base de datos: si llegara a preguntarle, fallaría.
const sinBase = { DB: { prepare: () => { throw new Error('no debía preguntar') } } } as never

test('gratis para todos: cualquiera apoya, sin clave, sin cuenta pagada y sin preguntar a la base', async () => {
  const env = { ...(sinBase as object), TODO_GRATIS: '1' } as never
  assert.equal(gratis(env), true)
  assert.equal(await apoya(new Request('https://cobro.x/'), env), true)
  assert.equal(await apoyaHoy(env, 'quien@x.com'), true)
  assert.equal(apoyaEnLaComunidad({ id: 'm', clave: 'SLOTH-AAAA-AAAA-AAAA-AAAA' } as never, env), true)
})

test('con TODO_GRATIS apagado, vuelve a cobrar: sin clave no se apoya', async () => {
  const env = { ...(sinBase as object), TODO_GRATIS: '0' } as never
  assert.equal(gratis(env), false)
  assert.equal(await apoya(new Request('https://cobro.x/'), env), false)
  assert.equal(apoyaEnLaComunidad({ id: 'm', clave: 'SLOTH-AAAA-AAAA-AAAA-AAAA' } as never, env), false)
})
