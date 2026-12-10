import assert from 'node:assert/strict'
import { test } from 'node:test'
import { conOpenCode, conPrimero, elegirModelos, gruposModelos, lineaSubagentes, subagentes, textoPorMinuto, valido } from './modelos.ts'
import type { Model, ModelosConf } from './types.ts'

const opus: Model = { id: 'claude-opus-5-5', label: 'Opus', efforts: ['low', 'medium', 'high'], defaultEffort: 'high' }
const sonnet: Model = { id: 'claude-sonnet-5', label: 'Sonnet', efforts: ['low', 'high'], defaultEffort: 'low' }
const terra: Model = { id: 'codex:gpt-6.1-terra', label: 'Terra', efforts: ['medium'], defaultEffort: 'medium' }
const catalogo = [sonnet, opus, terra]

test('valido acepta el id viejo con [1m] y cambia un esfuerzo que el modelo no admite por el suyo', () => {
  assert.deepEqual(valido(catalogo, { model: 'claude-opus-5-5[1m]', effort: 'low' }), { model: 'claude-opus-5-5', effort: 'low' })
  assert.deepEqual(valido(catalogo, { model: 'claude-opus-5-5', effort: 'xhigh' }), { model: 'claude-opus-5-5', effort: 'high' })
  assert.deepEqual(valido(catalogo, { model: 'claude-opus-5-5' }), { model: 'claude-opus-5-5', effort: 'high' })
  assert.equal(valido(catalogo, { model: 'claude-viejo' }), undefined)
  // Un modelo sin esfuerzos ni uno de siempre queda sin esfuerzo, no con uno inventado.
  assert.deepEqual(valido([{ id: 'x', label: 'X', efforts: [] }], { model: 'x', effort: 'high' }), { model: 'x', effort: undefined })
})

test('elegirModelos: lo medido manda; sin medir, lo último elegido; si no, Opus alto', () => {
  const medido: ModelosConf = { principal: { model: 'claude-sonnet-5', effort: 'high' } }
  assert.deepEqual(elegirModelos(medido, catalogo, undefined, { model: 'claude-opus-5-5', effort: 'low' }).choice, { model: 'claude-sonnet-5', effort: 'high' })
  // Lo medido ya no está en el catálogo: va lo último que elegiste.
  const fuera: ModelosConf = { principal: { model: 'claude-retirado', effort: 'high' } }
  assert.deepEqual(elegirModelos(fuera, catalogo, undefined, { model: 'claude-opus-5-5', effort: 'low' }).choice, { model: 'claude-opus-5-5', effort: 'low' })
  assert.deepEqual(elegirModelos(undefined, catalogo, undefined).choice, { model: 'claude-opus-5-5', effort: 'high' })
})

test('elegirModelos sin Opus en el catálogo toma el primero, y sin catálogo no elige nada', () => {
  assert.deepEqual(elegirModelos(undefined, [terra, sonnet], undefined).choice, { model: 'codex:gpt-6.1-terra', effort: 'medium' })
  const vacio = elegirModelos({ principal: { model: 'claude-opus-5-5', effort: 'high' } }, [], { principal: { model: 'claude-opus-5-5' }, tareas: {} })
  assert.equal(vacio.choice, undefined)
  assert.deepEqual(vacio.tareas, [])
})

test('elegirModelos: «Avanzado» gana a lo medido, salvo que su modelo ya no exista', () => {
  const medido: ModelosConf = { principal: { model: 'claude-sonnet-5', effort: 'high' } }
  assert.deepEqual(elegirModelos(medido, catalogo, { principal: { model: 'codex:gpt-6.1-terra', effort: 'low' }, tareas: {} }).choice, { model: 'codex:gpt-6.1-terra', effort: 'medium' })
  assert.deepEqual(elegirModelos(medido, catalogo, { principal: { model: 'codex:gpt-viejo' }, tareas: {} }).choice, { model: 'claude-sonnet-5', effort: 'high' })
})

test('elegirModelos da los subagentes en el alias y el esfuerzo del hilo, y ninguno fuera de Claude', () => {
  assert.deepEqual(elegirModelos(undefined, catalogo, undefined).tareas, [{ nombre: 'todos', para: 'Captura, escenas, revisión y los demás', model: 'opus', effort: 'high' }])
  assert.deepEqual(elegirModelos(undefined, [terra], undefined).tareas, [])
})

test('subagentes solo nombra el alias de un modelo de Claude', () => {
  assert.equal(subagentes({ model: 'claude-opus-5-5[1m]', effort: 'low' })[0].model, 'opus')
  assert.equal(subagentes({ model: 'claude-fable-1' })[0].effort, '')
  assert.deepEqual(subagentes(undefined), [])
  assert.deepEqual(subagentes({ model: 'codex:gpt-6.1-terra' }), [])
  // DeepSeek corre en Claude Code, pero su modelo no es de Anthropic: no hay alias que pedir.
  assert.deepEqual(subagentes({ model: 'deepseek:claude-opus-imitacion' }), [])
  // Un id de Claude sin familia conocida no inventa alias.
  assert.deepEqual(subagentes({ model: 'claude-desconocido' }), [])
})

test('lineaSubagentes escribe la línea que lee la skill, sin esfuerzo vacío', () => {
  assert.equal(lineaSubagentes([]), '')
  assert.equal(lineaSubagentes([{ nombre: 'todos', para: '', model: 'haiku', effort: 'high' }]), 'Subagentes: todos = haiku high.')
  assert.equal(
    lineaSubagentes([
      { nombre: 'captura', para: '', model: 'haiku', effort: '' },
      { nombre: 'revision', para: '', model: 'opus', effort: 'low' }
    ]),
    'Subagentes: captura = haiku; revision = opus low.'
  )
})

test('textoPorMinuto: lo medido con ese esfuerzo; sin esfuerzo, el de siempre o el más barato, nombrado', () => {
  const conf: ModelosConf = {
    porMinuto: [
      { model: 'claude-opus-5-5', effort: 'high', usd: 0.454, minutos: 3.6, medido: '' },
      { model: 'claude-opus-5-5', effort: 'low', usd: 0.2, minutos: 0.2, medido: '' },
      { model: 'claude-sonnet-5', effort: 'high', usd: 0.1, minutos: 1, medido: '' }
    ]
  }
  assert.equal(textoPorMinuto(conf, 'claude-opus-5-5', 'high'), '$0.45 · 4 min')
  // Un id viejo con [1m] es el mismo modelo.
  assert.equal(textoPorMinuto(conf, 'claude-opus-5-5[1m]', 'high'), '$0.45 · 4 min')
  // Menos de un minuto se lee «1 min», nunca «0 min».
  assert.equal(textoPorMinuto(conf, 'claude-opus-5-5', 'low'), '$0.20 · 1 min')
  // Con un esfuerzo que no se midió, nada: no se enseña lo de otro esfuerzo como si fuera ese.
  assert.equal(textoPorMinuto(conf, 'claude-opus-5-5', 'medium'), undefined)
  assert.equal(textoPorMinuto(conf, 'claude-opus-5-5', undefined, 'high'), '$0.45 · 4 min')
  assert.equal(textoPorMinuto(conf, 'claude-opus-5-5', undefined, 'medium'), 'low · $0.20 · 1 min')
  assert.equal(textoPorMinuto(conf, 'codex:gpt-6.1-terra'), undefined)
  assert.equal(textoPorMinuto(undefined, 'claude-opus-5-5', 'high'), undefined)
  // No reordena lo guardado.
  assert.deepEqual(conf.porMinuto!.map((p) => p.effort), ['high', 'low', 'high'])
})

test('conOpenCode prefiere big-pickle entre los gratis y no elige uno de pago', () => {
  const gratis: Model = { id: 'opencode:opencode/otro', label: 'Otro', efforts: [] }
  const pickle: Model = { id: 'opencode:opencode/big-pickle', label: 'Big Pickle', efforts: [] }
  const pago: Model = { id: 'opencode:opencode/caro', label: 'Caro', efforts: [], precio: '$3' }
  assert.deepEqual(conOpenCode([pago, gratis, pickle]), { principal: { model: pickle.id }, tareas: {} })
  assert.deepEqual(conOpenCode([pago, gratis]), { principal: { model: gratis.id }, tareas: {} })
  assert.equal(conOpenCode([pago, opus]), undefined)
})

test('conPrimero toma el primer modelo de ese agente con su esfuerzo de siempre', () => {
  const grok: Model = { id: 'grok:grok-5', label: 'Grok 5', efforts: ['low', 'high'], defaultEffort: 'low' }
  assert.deepEqual(conPrimero([opus, grok], 'grok'), { principal: { model: 'grok:grok-5', effort: 'low' }, tareas: {} })
  assert.equal(conPrimero([opus], 'cursor'), undefined)
})

test('gruposModelos separa gratis y de pago, y quita los grupos vacíos', () => {
  const modelos: Model[] = [
    opus,
    terra,
    { id: 'opencode:opencode/big-pickle', label: 'Big Pickle', efforts: [] },
    { id: 'opencode:opencode/caro', label: 'Caro', efforts: [], precio: '$3 / $15' },
    { id: 'pi:modelo', label: 'Pi de pago', efforts: [], precio: '$1' }
  ]
  const grupos = gruposModelos(modelos)
  assert.deepEqual(grupos.map((g) => g.label), ['Anthropic', 'OpenAI', 'OpenCode · gratis', 'OpenCode · de pago (de tu saldo, por millón de tokens)', 'Pi · beta · de pago (por millón de tokens)'])
  assert.deepEqual(grupos[3].options, [{ value: 'opencode:opencode/caro', label: 'Caro · $3 / $15' }])
  assert.equal(grupos[4].proveedor, 'pi')
  // Cada modelo sale una sola vez.
  assert.equal(grupos.flatMap((g) => g.options).length, modelos.length)
})
