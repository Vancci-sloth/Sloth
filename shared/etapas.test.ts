import assert from 'node:assert/strict'
import { test } from 'node:test'
import { enCurso, esDeEstudio } from './etapas.ts'
import type { Card, Etapa, Fase } from './types.ts'

const etapa = (nombre: string, hecha: boolean, fase?: Fase): Etapa & { hecha: boolean } => ({ nombre, listo: `${nombre}.md`, hecha, ...(fase ? { fase } : {}) })
const saltadas = (r: ReturnType<typeof enCurso>, n: number) => Array.from({ length: n }, (_, i) => i).filter(r.saltada)

test('enCurso: sin nada hecho va en la primera; con todo hecho, terminó (-1)', () => {
  const nada = [etapa('idea', false, 'idea'), etapa('render', false, 'video')]
  assert.equal(enCurso(nada).current, 0)
  assert.deepEqual(saltadas(enCurso(nada), 2), [])
  assert.equal(enCurso(nada.map((e) => ({ ...e, hecha: true }))).current, -1)
  assert.equal(enCurso([]).current, -1)
})

test('enCurso: una etapa sin hacer con otra posterior hecha se saltó', () => {
  const r = enCurso([etapa('idea', true, 'idea'), etapa('revision', false, 'guion'), etapa('voz', true, 'sonido'), etapa('render', false, 'video')])
  assert.equal(r.current, 3)
  assert.deepEqual(saltadas(r, 4), [1])
})

test('enCurso: la última de la fase Video no se salta aunque ya esté lo de después', () => {
  const etapas = [etapa('guion', true, 'guion'), etapa('escenas', false, 'video'), etapa('render', false, 'video'), etapa('subir', true, 'entrega')]
  const r = enCurso(etapas)
  // «escenas» se saltó (hay algo hecho después); «render», la última de Video, no: ahí va.
  assert.deepEqual(saltadas(r, 4), [1])
  assert.equal(r.current, 2)
})

test('enCurso: la última de todas nunca se salta, y sin fase Video no hay ninguna protegida', () => {
  const r = enCurso([etapa('a', true), etapa('b', false), etapa('c', false)])
  assert.equal(r.current, 1)
  assert.deepEqual(saltadas(r, 3), [])
  // Sin ninguna etapa de Video, una sin hacer antes de una hecha se salta, y el hilo puede haber terminado.
  const sinVideo = enCurso([etapa('a', false, 'idea'), etapa('b', true, 'entrega')])
  assert.equal(sinVideo.current, -1)
  assert.deepEqual(saltadas(sinVideo, 2), [0])
})

test('esDeEstudio: solo las cards con alguna etapa con fase', () => {
  const card = (etapas?: Etapa[]): Card => ({ id: 'x', title: 'X', description: '', icon: '', cwd: '', etapas })
  assert.equal(esDeEstudio(undefined), false)
  assert.equal(esDeEstudio(card()), false)
  assert.equal(esDeEstudio(card([{ nombre: 'a', listo: 'a.md' }])), false)
  assert.equal(esDeEstudio(card([{ nombre: 'a', listo: 'a.md' }, { nombre: 'b', listo: 'b.mp4', fase: 'video' }])), true)
})
