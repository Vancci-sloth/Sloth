import assert from 'node:assert/strict'
import { test } from 'node:test'
import { areaDeContorno } from './estilos-imagen.ts'

test('areaDeContorno mide igual en los dos sentidos de giro', () => {
  const cuadro = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]
  assert.equal(areaDeContorno(cuadro), 100)
  assert.equal(areaDeContorno([...cuadro].reverse()), 100)
  assert.equal(areaDeContorno([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 3 }]), 6)
})

test('areaDeContorno: una zona de menos de tres puntos o en línea no tiene área', () => {
  assert.equal(areaDeContorno([]), 0)
  assert.equal(areaDeContorno([{ x: 5, y: 5 }]), 0)
  assert.equal(areaDeContorno([{ x: 0, y: 0 }, { x: 9, y: 9 }]), 0)
  assert.equal(areaDeContorno([{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }]), 0)
})

test('areaDeContorno de un trazo a mano que se cruza (un ocho) no da cero', { todo: 'shared/estilos-imagen.ts:69 usa el área con signo (fórmula del cordón): en un ocho los dos lóbulos se restan y da 0, así que LienzoZonas.tsx:59 y server/flow/index.ts:186 descartan una zona que se ve grande' }, () => {
  const ocho = [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }]
  assert.ok(areaDeContorno(ocho) >= 0.5)
})
