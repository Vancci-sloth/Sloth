import assert from 'node:assert/strict'
import { test } from 'node:test'
import { enlaceDe } from '../../server/celular.ts'
import { conectaSinPreguntar, conLlave, leerEnlace, lugaresDe, normalizarDireccion, wsDe } from './enlace.ts'

test('lee el QR que hace la computadora, con todas sus direcciones', () => {
  const qr = enlaceDe(['192.168.1.20', '100.64.0.7'], 4849, 'a+b/c')
  assert.deepEqual(leerEnlace(qr), { direcciones: ['http://192.168.1.20:4849', 'http://100.64.0.7:4849'], llave: 'a+b/c' })
})

test('un QR que no es de Sloth, o sin llave, no conecta', () => {
  assert.equal(leerEnlace('https://sloth.vancci.org'), null)
  assert.equal(leerEnlace('slothmovil://conectar?d=192.168.1.2:4849'), null)
  assert.equal(leerEnlace('slothmovil://conectar?llave=x'), null)
})

test('una dirección escrita a mano lleva el puerto del celular si no dice otro', () => {
  assert.equal(normalizarDireccion('192.168.1.5'), 'http://192.168.1.5:4849')
  assert.equal(normalizarDireccion(' http://192.168.1.5:5000/ '), 'http://192.168.1.5:5000')
  assert.equal(normalizarDireccion(''), '')
  assert.equal(normalizarDireccion('host:80'), 'http://host:80')
  assert.equal(normalizarDireccion('https://host:443/'), 'https://host:443')
})

test('los videos y el WebSocket llevan la llave en la dirección', () => {
  assert.equal(conLlave('http://h:1', 'k y', '/api/x?ruta=a'), 'http://h:1/api/x?ruta=a&llave=k%20y')
  assert.equal(conLlave('http://h:1', 'k', '/api/previas/a.jpg'), 'http://h:1/api/previas/a.jpg?llave=k')
  assert.equal(conLlave('http://h:1', 'k', 'http://h:1/api/x'), 'http://h:1/api/x?llave=k')
  assert.equal(conLlave('http://h:1', 'k', 'https://otro.ejemplo/video.mp4'), 'https://otro.ejemplo/video.mp4')
  assert.equal(wsDe('http://h:1', 'k'), 'ws://h:1/ws?llave=k')
})

test('un enlace de fuera solo conecta sin preguntar a la computadora con la que ya estás', () => {
  const ajeno = leerEnlace('slothmovil://conectar?d=203.0.113.9:8080&llave=de-otro')!
  // Cualquier página puede abrir este enlace: sin preguntar, cambiaba tu computadora por la de otro.
  assert.equal(conectaSinPreguntar(ajeno, { llave: 'mia' }), false)
  assert.equal(conectaSinPreguntar(ajeno, null), false)
  assert.equal(conectaSinPreguntar(ajeno, undefined), false)
  // El mismo QR de tu computadora, escaneado otra vez (quizá con otra dirección): sigue sin preguntar.
  assert.equal(conectaSinPreguntar(leerEnlace('slothmovil://conectar?d=192.168.1.9:4849&llave=mia')!, { llave: 'mia' }), true)
  assert.equal(lugaresDe(ajeno), '203.0.113.9:8080')
})
