import assert from 'node:assert/strict'
import { test } from 'node:test'
import { areaDeContorno, planDeFusion, REGLAS_EDICION_IMAGEN, type MarcaImagen } from './estilos-imagen.ts'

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

test('areaDeContorno de un trazo a mano que se cruza (un ocho) no da cero', () => {
  const ocho = [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }]
  assert.ok(areaDeContorno(ocho) >= 0.5)
})

const zona = (herramienta: MarcaImagen['herramienta'], x = 10): MarcaImagen => ({ x, y: 10, ancho: 20, alto: 20, herramienta, contorno: [{ x, y: 10 }, { x: x + 20, y: 12 }, { x: x + 8, y: 30 }] })

test('con zonas de cambiar o quitar, de la editada solo se toma su interior', () => {
  const plan = planDeFusion([zona('editar'), zona('quitar', 50), zona('conservar', 70)])!
  assert.equal(plan.modo, 'zonas')
  assert.equal(plan.zonas.length, 2)
  assert.deepEqual(plan.zonas[0], [[10, 10], [30, 12], [18, 30]])
  assert.equal(plan.conservar.length, 1)
  // Una marca antigua, sin contorno, es su rectángulo; añadir o reemplazar en la zona no cambia el resto.
  assert.deepEqual(planDeFusion([{ x: 5, y: 5, ancho: 10, alto: 20 }], ['objeto'])!.zonas[0], [[5, 5], [15, 5], [15, 25], [5, 25]])
})

test('un ajuste que cambia toda la imagen no se funde por zonas, pero lo conservado se respeta', () => {
  assert.equal(planDeFusion([zona('editar')], ['luz']), undefined)
  assert.equal(planDeFusion([zona('editar'), zona('conservar', 60)], ['estilo'])!.modo, 'resto')
  assert.equal(planDeFusion([zona('conservar')])!.modo, 'resto')
})

test('sin marcas, o si la imagen se mueve, no se funde', () => {
  assert.equal(planDeFusion(), undefined)
  assert.equal(planDeFusion([], ['color']), undefined)
  for (const mueve of ['reencuadre', 'perspectiva']) assert.equal(planDeFusion([zona('editar'), zona('conservar', 60)], [mueve]), undefined)
})

test('las reglas de edición piden no tocar el color ni el detalle de lo demás', () => {
  for (const pide of ['balance de blancos', 'nitidez', 'No apliques filtros', 'No dibujes marcas']) assert.ok(REGLAS_EDICION_IMAGEN.includes(pide), pide)
})
