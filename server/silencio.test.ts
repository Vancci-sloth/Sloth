import assert from 'node:assert/strict'
import test from 'node:test'
import { aTiempo, esperaDespierta } from './silencio.ts'

/**
 * Un reloj de pared y unos temporizadores que se mueven por separado, como en una suspensión: `pasar` avanza los dos de
 * segundo en segundo (la computadora despierta) y `dormir` solo el reloj de pared.
 */
function reloj(t: test.TestContext) {
  let ahora = 1_000_000
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(Date, 'now', () => ahora)
  return {
    pasar(ms: number) {
      for (let i = 0; i < ms; i += 1000) {
        ahora += 1000
        t.mock.timers.tick(1000)
      }
    },
    dormir: (ms: number) => void (ahora += ms)
  }
}

test('la espera vence tras su plazo, y soltarla la cancela', (t) => {
  const r = reloj(t)
  let vencio = 0
  esperaDespierta(180_000, () => vencio++)
  r.pasar(179_000)
  assert.equal(vencio, 0)
  r.pasar(1000)
  assert.equal(vencio, 1)

  const soltar = esperaDespierta(180_000, () => vencio++)
  r.pasar(120_000)
  soltar()
  r.pasar(600_000)
  assert.equal(vencio, 1)
})

test('suspender la computadora no cuenta como silencio: la espera empieza otra vez al abrirla', (t) => {
  const r = reloj(t)
  let vencio = 0
  esperaDespierta(180_000, () => vencio++)
  r.pasar(150_000)
  // La laptop se cierra una hora: el reloj de pared avanza y los temporizadores no.
  r.dormir(3_600_000)
  r.pasar(30_000)
  assert.equal(vencio, 0, 'con un solo temporizador habría vencido al abrirla')
  r.pasar(179_000)
  assert.equal(vencio, 0)
  r.pasar(1000)
  assert.equal(vencio, 1)
})

test('aTiempo dice si la promesa acabó antes del tope, también si falló', async (t) => {
  assert.equal(await aTiempo(Promise.resolve(), 1000), true)
  assert.equal(await aTiempo(Promise.reject(new Error('mal')), 1000), true)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const tarde = aTiempo(new Promise(() => {}), 10_000)
  t.mock.timers.tick(10_000)
  assert.equal(await tarde, false)
})
