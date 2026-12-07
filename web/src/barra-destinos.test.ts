import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BARRA_INICIAL, dondeEsta, EN_BARRA, filasBarra, limpiarBarra, moverDestino, nuevoGrupo, OCULTO, quitarGrupo } from './barra-destinos'

test('sin tocar nada, todos los destinos salen sueltos', () => {
  const { sueltos, grupos } = filasBarra(BARRA_INICIAL)
  assert.equal(sueltos.length, 7)
  assert.deepEqual(grupos, [])
})

test('un destino está en un solo sitio: barra, grupo u oculto', () => {
  let a = nuevoGrupo(BARRA_INICIAL)
  const grupo = a.grupos[0].id
  a = moverDestino(a, 'modelos3d', grupo)
  a = moverDestino(a, 'imagenes', grupo)
  assert.deepEqual(filasBarra(a).grupos[0].destinos, ['imagenes', 'modelos3d'])
  a = moverDestino(a, 'modelos3d', OCULTO)
  assert.equal(dondeEsta(a, 'modelos3d'), OCULTO)
  assert.deepEqual(a.grupos[0].destinos, ['imagenes'])
  assert.ok(!filasBarra(a).sueltos.includes('modelos3d'))
  a = moverDestino(a, 'modelos3d', EN_BARRA)
  assert.ok(filasBarra(a).sueltos.includes('modelos3d'))
})

test('quitar un grupo devuelve lo suyo a la barra, y uno vacío no sale', () => {
  let a = nuevoGrupo(BARRA_INICIAL)
  assert.deepEqual(filasBarra(a).grupos, [])
  a = quitarGrupo(moverDestino(a, 'redes', a.grupos[0].id), a.grupos[0].id)
  assert.equal(dondeEsta(a, 'redes'), EN_BARRA)
})

test('lo guardado se limpia: sin destinos que no existen ni repetidos', () => {
  const a = limpiarBarra({ ocultos: ['redes', 'nada', 'redes'], grupos: [{ id: 'g1', nombre: 'X', destinos: ['redes', 'videos'] }, null] })
  assert.deepEqual(a, { grupos: [{ id: 'g1', nombre: 'X', destinos: ['redes', 'videos'] }], ocultos: [] })
  assert.deepEqual(limpiarBarra('roto'), BARRA_INICIAL)
})
