import assert from 'node:assert/strict'
import { test } from 'node:test'
import { claveDe, leerPrefijo, MARGEN_LECTURA, type MensajeCrudo, mensajesNuevos, ordenDeFechas } from './vigia-whatsapp.ts'

// Las horas son de esta computadora, como las enseña WhatsApp Web: se arman igual para que valga en cualquier zona.
const hora = (a: number, m: number, d: number, h: number, min: number) => new Date(a, m - 1, d, h, min).getTime()
const AHORA = hora(2026, 12, 17, 12, 0)

test('lee la hora y el autor del prefijo en español, de 24 horas', () => {
  assert.deepEqual(leerPrefijo('[10:32, 17/12/2026] Ana López: '), { autor: 'Ana López', cuando: hora(2026, 12, 17, 10, 32) })
  assert.deepEqual(leerPrefijo('[22:05, 1/12/2026] Beto: ', { orden: 'dm' }), { autor: 'Beto', cuando: hora(2026, 12, 1, 22, 5) })
})

test('entiende la hora de 12 con «a. m.» y «p. m.», con los espacios finos de WhatsApp', () => {
  assert.equal(leerPrefijo('[10:32 p. m., 17/12/2026] Beto: ')?.cuando, hora(2026, 12, 17, 22, 32))
  assert.equal(leerPrefijo('[12:05 a. m., 17/12/2026] Beto: ')?.cuando, hora(2026, 12, 17, 0, 5))
  assert.equal(leerPrefijo('[12:40 p.m., 17/12/2026] Beto: ')?.cuando, hora(2026, 12, 17, 12, 40))
  assert.equal(leerPrefijo('[3:07 PM, 12/17/2026] John Smith: ')?.cuando, hora(2026, 12, 17, 15, 7))
  assert.equal(leerPrefijo('[9:15 AM, 12/17/26] John: ')?.cuando, hora(2026, 12, 17, 9, 15))
})

test('la fecha va día/mes o mes/día según la cuenta, y también año-mes-día o con puntos', () => {
  assert.equal(leerPrefijo('[09:00, 5/12/2026] X: ', { orden: 'dm' })?.cuando, hora(2026, 12, 5, 9, 0))
  assert.equal(leerPrefijo('[09:00, 5/12/2026] X: ', { orden: 'md' })?.cuando, hora(2026, 5, 12, 9, 0))
  assert.equal(leerPrefijo('[10:32, 2026-12-17] X: ')?.cuando, hora(2026, 12, 17, 10, 32))
  assert.equal(leerPrefijo('[10:32, 17.12.26] X: ')?.cuando, hora(2026, 12, 17, 10, 32))
})

test('sin saber el orden, una fecha que se lee de las dos maneras es la más cercana a ahora, nunca de mañana', () => {
  // 5 de diciembre (hace 12 días) o 12 de mayo (hace 7 meses).
  assert.equal(leerPrefijo('[09:00, 5/12/2026] X: ', { ahora: AHORA })?.cuando, hora(2026, 12, 5, 9, 0))
  // 12 de diciembre (hace 5 días) o 12 de diciembre otra vez: no importa.
  assert.equal(leerPrefijo('[09:00, 12/12/2026] X: ', { ahora: AHORA })?.cuando, hora(2026, 12, 12, 9, 0))
  // El 2 de octubre, «5/10» sería el 5 de octubre (en tres días, no puede ser) o el 10 de mayo: es el 10 de mayo.
  assert.equal(leerPrefijo('[09:00, 5/10/2026] X: ', { ahora: hora(2026, 10, 2, 12, 0) })?.cuando, hora(2026, 5, 10, 9, 0))
})

test('el autor puede ser un teléfono o llevar dos puntos, y se quitan las marcas de dirección', () => {
  assert.equal(leerPrefijo('[10:32, 17/12/2026] +52 1 55 1234 5678: ')?.autor, '+52 1 55 1234 5678')
  assert.equal(leerPrefijo('[10:32, 17/12/2026] Juan: el bueno: ')?.autor, 'Juan: el bueno')
  assert.equal(leerPrefijo('‎[10:32, 17/12/2026] ‎Ana‎: ')?.autor, 'Ana')
})

test('lo que no es un prefijo de WhatsApp da null', () => {
  for (const malo of ['hola', '', '[10:32, 17/12/2026]', '[25:00, 17/12/2026] Ana: ', '[10:32, 31/31/2026] Ana: ', '[10:32, 30/2/2026] Ana: ', '[13:10 p. m., 17/12/2026] Ana: ', '[ayer] Ana: '])
    assert.equal(leerPrefijo(malo), null, malo)
})

test('el orden de las fechas sale del primer mensaje que no se lee de las dos maneras', () => {
  assert.equal(ordenDeFechas(['[10:00, 5/12/2026] A: ', '[10:00, 17/12/2026] B: ']), 'dm')
  assert.equal(ordenDeFechas(['[10:00 AM, 12/5/2026] A: ', '[10:00 AM, 12/17/2026] B: ']), 'md')
  assert.equal(ordenDeFechas(['[10:00, 5/12/2026] A: ', '[10:00, 2026-12-17] B: ']), null)
  assert.equal(ordenDeFechas([]), null)
})

const crudo = (id: string, pre: string, texto: string, propio = false): MensajeCrudo => ({ id, pre, texto, propio })

test('da los mensajes nuevos de otros, el más viejo primero, sin los vacíos ni los ya vistos', () => {
  const crudos = [
    crudo('a', '[09:00, 17/12/2026] Ana: ', 'buenos días'),
    crudo('b', '[11:00, 17/12/2026] Beto: ', 'no me baja el video de Flow'),
    crudo('c', '[11:05, 17/12/2026] Yo: ', 'ya lo veo', true),
    crudo('d', '[11:06, 17/12/2026] Caro: ', '   '),
    crudo('e', '[11:10, 17/12/2026] Dani: ', 'a mí tampoco'),
    crudo('b', '[11:00, 17/12/2026] Beto: ', 'no me baja el video de Flow')
  ]
  const nuevos = mensajesNuevos(crudos, hora(2026, 12, 17, 10, 30), { margen: 0, ahora: AHORA, vistos: ['e'] })
  assert.deepEqual(nuevos, [{ id: 'b', autor: 'Beto', texto: 'no me baja el video de Flow', cuando: hora(2026, 12, 17, 11, 0) }])
})

test('mira también la hora antes de `desde`: WhatsApp no da segundos y lo que llegó tarde trae su hora de envío', () => {
  const desde = hora(2026, 12, 17, 11, 0) + 40_000
  const crudos = [crudo('a', '[11:00, 17/12/2026] Ana: ', 'la voz ya no sale'), crudo('v', '[09:30, 17/12/2026] Vale: ', 'viejo')]
  assert.deepEqual(mensajesNuevos(crudos, desde, { ahora: AHORA }).map((m) => m.id), ['a'])
  assert.equal(MARGEN_LECTURA, 60 * 60_000)
  assert.deepEqual(mensajesNuevos(crudos, desde, { ahora: AHORA, margen: 2 * 60 * 60_000 }).map((m) => m.id), ['v', 'a'])
})

test('con muchos, se queda con los más nuevos; los del mismo minuto, en el orden de la página', () => {
  const crudos = Array.from({ length: 100 }, (_, i) => crudo(`m${i}`, `[11:${String(Math.floor(i / 2)).padStart(2, '0')}, 17/12/2026] Ana: `, `mensaje ${i}`))
  const nuevos = mensajesNuevos(crudos, 0, { ahora: AHORA, max: 80 })
  assert.equal(nuevos.length, 80)
  assert.equal(nuevos[0].id, 'm20')
  assert.equal(nuevos.at(-1)?.id, 'm99')
  assert.deepEqual(nuevos.slice(0, 2).map((m) => m.texto), ['mensaje 20', 'mensaje 21'])
})

test('el orden de la fecha sale de todo el grupo: un 5/12 junto a un 17/12 es 5 de diciembre', () => {
  const crudos = [crudo('a', '[10:00, 5/12/2026] Ana: ', 'uno'), crudo('b', '[10:00, 17/12/2026] Beto: ', 'dos')]
  // Lejos de diciembre, sin el otro mensaje se leería 12 de mayo.
  const lejos = hora(2026, 5, 20, 0, 0)
  assert.equal(mensajesNuevos(crudos, 0, { ahora: lejos })[0].cuando, hora(2026, 12, 5, 10, 0))
})

test('sin `data-id`, un mensaje se reconoce por su prefijo y su texto', () => {
  assert.equal(claveDe({ pre: '‎[10:32, 17/12/2026] Ana: ', texto: ' hola ' }), claveDe({ pre: '[10:32, 17/12/2026] Ana: ', texto: 'hola' }))
  assert.equal(claveDe({ id: 'false_123', pre: 'x', texto: 'y' }), 'false_123')
  const sinId = [{ pre: '[11:00, 17/12/2026] Ana: ', texto: 'hola' }, { pre: '[11:00, 17/12/2026] Ana: ', texto: 'hola' }]
  assert.equal(mensajesNuevos(sinId, 0, { ahora: AHORA }).length, 1)
})
