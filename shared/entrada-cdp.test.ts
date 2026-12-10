import assert from 'node:assert/strict'
import { test } from 'node:test'
import { entradaCdp } from './entrada-cdp.ts'
import type { EntradaNavegador } from './types.ts'

/** Lo que se mandaría por CDP, en orden. */
async function mandado(e: EntradaNavegador | Record<string, unknown>, escala?: number) {
  const llamadas: [string, Record<string, unknown>][] = []
  await entradaCdp(async (metodo, params) => void llamadas.push([metodo, params]), e as EntradaNavegador, escala)
  return llamadas
}

test('un clic se mueve, aprieta y suelta, escalado a la caja', async () => {
  const l = await mandado({ tipo: 'clic', x: 10, y: 20 }, 0.5)
  assert.deepEqual(l.map(([, p]) => p.type), ['mouseMoved', 'mousePressed', 'mouseReleased'])
  assert.ok(l.every(([m, p]) => m === 'Input.dispatchMouseEvent' && p.x === 5 && p.y === 10))
  assert.equal(l[1][1].button, 'left')
})

test('un clic o una rueda sin coordenadas válidas no manda nada', async () => {
  assert.deepEqual(await mandado({ tipo: 'clic', x: Number.NaN, y: 1 }), [])
  assert.deepEqual(await mandado({ tipo: 'clic', y: 1 }), [])
  assert.deepEqual(await mandado({ tipo: 'rueda', x: 1, y: Number.POSITIVE_INFINITY, dx: 0, dy: 3 }), [])
})

test('la rueda manda su desplazamiento y un delta que no es número cuenta como 0', async () => {
  assert.deepEqual(await mandado({ tipo: 'rueda', x: 4, y: 6, dx: 'mucho', dy: -120 }, 2), [
    ['Input.dispatchMouseEvent', { type: 'mouseWheel', x: 8, y: 12, deltaX: 0, deltaY: -120 }]
  ])
})

test('el texto se inserta entero hasta 5000 caracteres; vacío o no texto, nada', async () => {
  assert.deepEqual(await mandado({ tipo: 'texto', texto: 'hola ñ' }), [['Input.insertText', { text: 'hola ñ' }]])
  const largo = await mandado({ tipo: 'texto', texto: 'x'.repeat(6000) })
  assert.equal((largo[0][1].text as string).length, 5000)
  assert.deepEqual(await mandado({ tipo: 'texto', texto: '' }), [])
  assert.deepEqual(await mandado({ tipo: 'texto', texto: 42 }), [])
})

test('Enter baja con su \\r; las demás teclas, como rawKeyDown sin texto; las que no son de la lista, nada', async () => {
  const enter = await mandado({ tipo: 'tecla', tecla: 'Enter' })
  assert.deepEqual(enter, [
    ['Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13, text: '\r' }],
    ['Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }]
  ])
  const borrar = await mandado({ tipo: 'tecla', tecla: 'Backspace' })
  assert.deepEqual(borrar.map(([, p]) => [p.type, p.windowsVirtualKeyCode, 'text' in p]), [['rawKeyDown', 8, false], ['keyUp', 8, false]])
  assert.equal((await mandado({ tipo: 'tecla', tecla: 'ArrowDown' }))[0][1].windowsVirtualKeyCode, 40)
  assert.deepEqual(await mandado({ tipo: 'tecla', tecla: 'F5' }), [])
  // Un nombre heredado del objeto no es una tecla.
  assert.deepEqual(await mandado({ tipo: 'tecla', tecla: 'toString' }), [])
})

test('un tipo desconocido no manda nada', async () => {
  assert.deepEqual(await mandado({ tipo: 'arrastrar', x: 1, y: 1 }), [])
})
