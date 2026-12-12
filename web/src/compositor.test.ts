import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lineasDe, nombreMarcada, puntaDeFlecha } from './anotaciones.ts'
import { recordar, trasSubir } from './compositor.ts'

test('un mensaje mandado con adjuntos subiendo espera, sale al acabar y se suelta si una subida falla', () => {
  assert.equal(trasSubir(2, false), 'esperar')
  assert.equal(trasSubir(0, false), 'mandar')
  // Aunque queden otras subiendo: lo que falló ya no va a llegar, y el mensaje no se manda a medias.
  assert.equal(trasSubir(1, true), 'soltar')
  assert.equal(trasSubir(0, true), 'soltar')
})

test('↑ trae lo último que mandaste y sigue hacia atrás; ↓ vuelve hasta el campo vacío', () => {
  const enviados = ['haz el video', 'sigue', 'sigue', '  ', 'cambia el título']
  assert.deepEqual(recordar(enviados, null, 'ArrowUp'), { indice: 0, texto: 'cambia el título' })
  // El «sigue» repetido cuenta una vez, y el vacío no cuenta.
  assert.deepEqual(recordar(enviados, 0, 'ArrowUp'), { indice: 1, texto: 'sigue' })
  assert.deepEqual(recordar(enviados, 1, 'ArrowUp'), { indice: 2, texto: 'haz el video' })
  // En el más viejo, ↑ ya no lleva a ningún lado: la tecla mueve el cursor.
  assert.equal(recordar(enviados, 2, 'ArrowUp'), undefined)
  assert.deepEqual(recordar(enviados, 2, 'ArrowDown'), { indice: 1, texto: 'sigue' })
  assert.deepEqual(recordar(enviados, 1, 'ArrowDown'), { indice: 0, texto: 'cambia el título' })
  assert.deepEqual(recordar(enviados, 0, 'ArrowDown'), { indice: null, texto: '' })
  // Sin recordar nada, ↓ es la tecla de siempre; y en un hilo sin mensajes, ↑ también.
  assert.equal(recordar(enviados, null, 'ArrowDown'), undefined)
  assert.equal(recordar([], null, 'ArrowUp'), undefined)
})

test('la punta de una flecha se abre igual a lo ancho que a lo alto, y no pasa de su asta', () => {
  // Hacia la derecha en una imagen de 1000 × 500 que se ve entera: la punta mide 18 px.
  const [arriba, vertice, abajo] = puntaDeFlecha({ x: 10, y: 50 }, { x: 60, y: 50 }, 1000, 500)
  assert.deepEqual(vertice, { x: 60, y: 50 })
  const px = (p: { x: number; y: number }) => [(p.x * 1000) / 100, (p.y * 500) / 100]
  const largo = (p: { x: number; y: number }) => Math.hypot(px(p)[0] - 600, px(p)[1] - 250)
  assert.ok(Math.abs(largo(arriba) - 18) < 1e-6 && Math.abs(largo(abajo) - 18) < 1e-6)
  // Simétrica respecto del asta, y por detrás del vértice.
  assert.ok(Math.abs(arriba.y + abajo.y - 100) < 1e-6 && arriba.x < 60 && abajo.x < 60)
  // Una flecha de 10 px lleva una punta de 6, no de 18.
  const corta = puntaDeFlecha({ x: 10, y: 50 }, { x: 11, y: 50 }, 1000, 500)
  assert.ok(Math.abs(Math.hypot(px(corta[0])[0] - 110, px(corta[0])[1] - 250) - 6) < 1e-6)
  // Un toque sin arrastre, o una imagen que aún no se midió, no dibuja punta.
  assert.deepEqual(puntaDeFlecha({ x: 5, y: 5 }, { x: 5, y: 5 }, 1000, 500), [])
  assert.deepEqual(puntaDeFlecha({ x: 5, y: 5 }, { x: 50, y: 5 }, 0, 0), [])
})

test('una marca son sus líneas: el trazo tal cual, y la flecha recta de su primer punto al último', () => {
  const puntos = [{ x: 10, y: 10 }, { x: 30, y: 40 }, { x: 80, y: 20 }]
  assert.deepEqual(lineasDe({ tipo: 'trazo', puntos }, 800, 600), [puntos])
  const [asta, punta] = lineasDe({ tipo: 'flecha', puntos }, 800, 600)
  assert.deepEqual(asta, [puntos[0], puntos[2]])
  assert.equal(punta.length, 3)
})

test('la imagen marcada se sube con su nombre y «-marcada», sin apilar la coletilla al marcarla otra vez', () => {
  assert.equal(nombreMarcada('C:\\datos\\attachments\\captura 1.png', 'image/png'), 'captura 1-marcada.png')
  assert.equal(nombreMarcada('/datos/foto.jpeg', 'image/jpeg'), 'foto-marcada.jpg')
  assert.equal(nombreMarcada('/datos/captura-marcada.png', 'image/png'), 'captura-marcada.png')
  assert.equal(nombreMarcada('', 'image/png'), 'imagen-marcada.png')
})
