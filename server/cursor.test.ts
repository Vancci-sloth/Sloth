import assert from 'node:assert/strict'
import test from 'node:test'
import { contestoYFallo, herramientaFallo, seleccion, tokensDe } from './cursor.ts'

test('Cursor: una orden que sale con error o un MCP que contesta con error no salen en verde', () => {
  assert.equal(herramientaFallo({ type: 'shell', result: { status: 'success', value: { exitCode: 0, stdout: 'ok' } } }), false)
  assert.equal(herramientaFallo({ type: 'shell', result: { status: 'success', value: { exitCode: 1, stderr: 'no' } } }), true)
  assert.equal(herramientaFallo({ type: 'mcp', result: { status: 'success', value: { isError: true } } }), true)
  assert.equal(herramientaFallo({ type: 'mcp', result: { status: 'success', value: { isError: false } } }), false)
  assert.equal(herramientaFallo({ type: 'read', result: { status: 'error', error: 'no está' } }), true)
  // Sin código de salida (se cortó) o sin resultado no se sabe: no se marca.
  assert.equal(herramientaFallo({ type: 'shell', result: { status: 'success', value: {} } }), false)
  assert.equal(herramientaFallo({ type: 'shell' }), false)
  assert.equal(herramientaFallo(undefined), false)
})

test('Cursor: la entrada no cuenta dos veces lo que pasó por la caché', () => {
  // `inputTokens` ya trae lo leído (900) y lo escrito (50) en caché.
  assert.deepEqual(tokensDe({ inputTokens: 1000, outputTokens: 200, cacheReadTokens: 900 }), { input: 100, output: 200, cacheRead: 900 })
  assert.deepEqual(tokensDe(undefined), { input: 0, output: 0, cacheRead: 0 })
  assert.deepEqual(tokensDe({ inputTokens: 10, outputTokens: 1, cacheReadTokens: 50 }), { input: 0, output: 1, cacheRead: 50 })
})

test('Cursor: un turno que ya contestó no falla porque la reconexión de después se rinda', () => {
  assert.equal(contestoYFallo(true, 'Connection failed repeatedly'), true)
  assert.equal(contestoYFallo(true, 'Agent turn stopped after repeated resume attempts made no progress'), true)
  // Sin el fin del turno, la respuesta no llegó entera.
  assert.equal(contestoYFallo(false, 'Connection failed repeatedly'), false)
  assert.equal(contestoYFallo(true, 'plan_required'), false)
  assert.equal(contestoYFallo(true), false)
})

test('Cursor: el modelo va con los parámetros por defecto de su catálogo, y el esfuerzo con su nombre', () => {
  const catalogo = [
    {
      id: 'gpt-6.1',
      parameters: [
        { id: 'reasoning', values: [{ value: 'low' }, { value: 'high' }] },
        { id: 'context', values: [{ value: '272k' }, { value: '1m' }] },
        { id: 'fast', values: [{ value: 'false' }, { value: 'true' }] }
      ],
      variants: [{ isDefault: true, params: [{ id: 'reasoning', value: 'low' }, { id: 'context', value: '272k' }, { id: 'fast', value: 'true' }] }]
    },
    { id: 'composer-3' }
  ]
  // Sin catálogo (aún no se pidió), como siempre: solo el esfuerzo.
  assert.deepEqual(seleccion('cursor:gpt-6.1', 'high'), { id: 'gpt-6.1', params: [{ id: 'effort', value: 'high' }] })
  assert.deepEqual(seleccion('cursor:gpt-6.1'), { id: 'gpt-6.1' })
  // El esfuerzo elegido con el nombre de ese modelo; lo demás, su valor por defecto; el modo rápido, apagado.
  assert.deepEqual(seleccion('cursor:gpt-6.1', 'high', catalogo), {
    id: 'gpt-6.1',
    params: [
      { id: 'reasoning', value: 'high' },
      { id: 'context', value: '272k' },
      { id: 'fast', value: 'false' }
    ]
  })
  // Sin esfuerzo elegido, el del catálogo.
  assert.deepEqual(seleccion('cursor:gpt-6.1', undefined, catalogo).params?.[0], { id: 'reasoning', value: 'low' })
  assert.deepEqual(seleccion('cursor:composer-3', undefined, catalogo), { id: 'composer-3' })
  assert.deepEqual(seleccion('cursor:otro', 'high', catalogo), { id: 'otro', params: [{ id: 'effort', value: 'high' }] })
})
