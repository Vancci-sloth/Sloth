import assert from 'node:assert/strict'
import { test } from 'node:test'
import { enCuanto, ritmoLimite as ritmo, textoRitmo } from './ritmo-limite.ts'

const AHORA = Date.parse('2026-12-11T12:00:00Z')
const en = (minutos: number) => new Date(AHORA + minutos * 60_000).toISOString()

test('el ritmo compara lo usado con lo que ya pasó de la ventana', () => {
  // Sesión de 5 horas, a la mitad: con 20 % usado sobra, con 50 % va justo, con 80 % no llega.
  assert.deepEqual(ritmo({ uso: 20, reinicia: en(150), dura: 300 }, AHORA), { paso: 'holgado', queda: 50 })
  assert.deepEqual(ritmo({ uso: 53, reinicia: en(150), dura: 300 }, AHORA), { paso: 'justo', queda: 50 })
  const rapido = ritmo({ uso: 80, reinicia: en(150), dura: 300 }, AHORA)!
  assert.equal(rapido.paso, 'rapido')
  // 80 % en 150 min: el 20 % que falta se va en 37,5 min, mucho antes de los 150 que quedan.
  assert.equal(Math.round(rapido.seAcabaEn! / 60_000), 38)
})

test('sin duración, sin fecha, vencida o llena no hay ritmo que decir', () => {
  assert.equal(ritmo({ uso: 40, reinicia: en(60) }, AHORA), undefined)
  assert.equal(ritmo({ uso: 40, dura: 300 }, AHORA), undefined)
  assert.equal(ritmo({ uso: 40, reinicia: 'mañana', dura: 300 }, AHORA), undefined)
  assert.equal(ritmo({ uso: 40, reinicia: en(-5), dura: 300 }, AHORA), undefined)
  assert.equal(ritmo({ uso: 100, reinicia: en(60), dura: 300 }, AHORA), undefined)
  assert.equal(ritmo({ uso: NaN, reinicia: en(60), dura: 300 }, AHORA), undefined)
})

test('recién empezada la ventana, un mensaje largo no es ir rápido', () => {
  assert.deepEqual(ritmo({ uso: 9, reinicia: en(295), dura: 300 }, AHORA), { paso: 'justo', queda: 98 })
  // Una fecha más lejana que la ventana (el reloj atrasado) cuenta como recién empezada.
  assert.deepEqual(ritmo({ uso: 30, reinicia: en(900), dura: 300 }, AHORA), { paso: 'justo', queda: 100 })
})

test('el ritmo se dice en una línea', () => {
  assert.equal(textoRitmo({ paso: 'holgado', queda: 40 }), 'Vas holgado: queda el 40 % de la ventana.')
  assert.equal(textoRitmo({ paso: 'justo', queda: 40 }), 'Vas al ritmo: queda el 40 % de la ventana.')
  assert.equal(textoRitmo({ paso: 'rapido', queda: 40, seAcabaEn: 80 * 60_000 }), 'Vas rápido: a este paso se acaba en 1 h 20 min, y queda el 40 % de la ventana.')
  assert.equal(enCuanto(3 * 86_400_000 + 2 * 3_600_000), '3 d 2 h')
  assert.equal(enCuanto(20_000), '1 min')
})
