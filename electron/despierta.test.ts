import assert from 'node:assert/strict'
import test from 'node:test'
import { mantenerDespierta } from './despierta.ts'

test('la computadora no se suspende mientras algo trabaja, y se suelta al acabar', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const pasos: string[] = []
  const bloqueo = { start: () => (pasos.push('empieza'), 7), stop: (id: number) => void pasos.push(`suelta ${id}`) }
  let trabaja: boolean | Error = false
  const pregunta = async () => {
    if (trabaja instanceof Error) throw trabaja
    return trabaja
  }
  const vuelta = async () => {
    t.mock.timers.tick(1000)
    await new Promise((ok) => setImmediate(ok))
  }
  const dejar = mantenerDespierta(pregunta, bloqueo, 1000)
  await vuelta()
  assert.deepEqual(pasos, [])

  trabaja = true
  await vuelta()
  await vuelta() // sigue trabajando: no se pide dos veces
  assert.deepEqual(pasos, ['empieza'])

  trabaja = false
  await vuelta()
  assert.deepEqual(pasos, ['empieza', 'suelta 7'])

  // Si el servidor no contesta (se reinicia, se cayó), no se queda despierta para siempre.
  trabaja = true
  await vuelta()
  trabaja = new Error('sin servidor')
  await vuelta()
  assert.deepEqual(pasos, ['empieza', 'suelta 7', 'empieza', 'suelta 7'])

  trabaja = true
  await vuelta()
  dejar()
  await vuelta()
  assert.deepEqual(pasos, ['empieza', 'suelta 7', 'empieza', 'suelta 7', 'empieza', 'suelta 7'])
})
