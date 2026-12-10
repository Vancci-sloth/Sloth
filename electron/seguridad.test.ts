import assert from 'node:assert/strict'
import test from 'node:test'
import { deLaInterfaz, permitir, propiaDe, salirDeSloth } from './seguridad.ts'

const propia = propiaDe('http://localhost:4848')

test('la dirección de Sloth es la suya y nada que solo empiece igual', () => {
  assert.equal(propia('http://localhost:4848'), true)
  assert.equal(propia('http://localhost:4848/hilo/1'), true)
  assert.equal(propia('http://localhost:48480/'), false)
  assert.equal(propia('http://localhost:4848.evil.test/'), false)
  assert.equal(propia('http://localhost:4848@evil.test/'), false)
  assert.equal(propia('https://evil.test/?http://localhost:4848/'), false)
})

test('solo la interfaz, en el marco principal de la ventana de Sloth, habla con el proceso principal', () => {
  const ventana = {}
  const principal = { url: 'http://localhost:4848/', parent: null }
  assert.equal(deLaInterfaz({ sender: ventana, senderFrame: principal }, ventana, propia), true)
  // Otra ventana (una hija de `window.open`, que hereda el preload) o una página de fuera en la misma ventana: nada.
  assert.equal(deLaInterfaz({ sender: {}, senderFrame: principal }, ventana, propia), false)
  assert.equal(deLaInterfaz({ sender: ventana, senderFrame: { url: 'https://evil.test/', parent: null } }, ventana, propia), false)
  // Un marco dentro de la interfaz, o uno que ya no está.
  assert.equal(deLaInterfaz({ sender: ventana, senderFrame: { url: 'http://localhost:4848/x', parent: principal } }, ventana, propia), false)
  assert.equal(deLaInterfaz({ sender: ventana, senderFrame: null }, ventana, propia), false)
  // Sin ventana todavía (o ya cerrada).
  assert.equal(deLaInterfaz({ sender: undefined, senderFrame: principal }, undefined, propia), false)
})

test('la interfaz tiene sus permisos, pero nadie abre otros programas por un esquema', () => {
  assert.equal(permitir('media', 'http://localhost:4848/', propia), true)
  assert.equal(permitir('notifications', 'http://localhost:4848', propia), true)
  assert.equal(permitir('media', 'https://evil.test/', propia), false)
  // `ms-msdt:`, `search-ms:` y los demás piden `openExternal`: en Windows, una puerta a ejecutar programas.
  assert.equal(permitir('openExternal', 'http://localhost:4848/', propia), false)
})

test('una redirección fuera de Sloth en el marco principal sale de la ventana; la de un marco hijo, no', () => {
  assert.equal(salirDeSloth('https://evil.test/', true, propia), true)
  assert.equal(salirDeSloth('http://localhost:4848/otra', true, propia), false)
  assert.equal(salirDeSloth('https://www.youtube.com/embed/x', false, propia), false)
})
