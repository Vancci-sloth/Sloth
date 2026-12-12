import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { ARGS_CONSULTA, falloTras, modeloDe, precioPi, salidaNueva, sesionSirve } from './pi.ts'

test('Pi: un modelo solo es gratis si consta; el 0 de un plan de pago no cuenta', () => {
  const m = (provider: string, id: string, input = 0, output = 0) => precioPi({ provider, id, cost: { input, output } })
  assert.equal(m('google', 'gemma-4-26b-a4b-it'), undefined)
  assert.equal(m('opencode', 'big-pickle'), undefined)
  assert.equal(m('openrouter', 'poolside/laguna-s-2.1:free'), undefined)
  assert.equal(m('google', 'gemini-3.1-flash-lite', 0.25, 1.5), '$0.25 / $1.5')
  assert.equal(m('qwen-token-plan', 'qwen3.8-max'), 'precio desconocido')
  assert.equal(m('nvidia', 'z-ai/glm-5.3'), 'precio desconocido')
  assert.equal(m('openrouter', 'openrouter/auto'), 'precio desconocido')
})

test('Pi: las consultas cortas van sin red, para no cortar la renovación de una cuenta', () => {
  assert.ok(ARGS_CONSULTA.includes('--offline'))
})

test('Pi: el proveedor con `/` en su id sale del catálogo; sin catálogo, parte en la primera', () => {
  const catalogo = [
    { provider: 'openrouter', id: 'poolside/laguna-s-2.1:free' },
    { provider: 'cloudflare/workers-ai', id: 'llama-4' }
  ]
  assert.deepEqual(modeloDe('pi:deepseek/deepseek-flash'), { provider: 'deepseek', modelId: 'deepseek-flash' })
  assert.deepEqual(modeloDe('pi:openrouter/poolside/laguna-s-2.1:free', catalogo), { provider: 'openrouter', modelId: 'poolside/laguna-s-2.1:free' })
  assert.deepEqual(modeloDe('pi:cloudflare/workers-ai/llama-4', catalogo), { provider: 'cloudflare/workers-ai', modelId: 'llama-4' })
  // Uno que el catálogo no trae (o un catálogo que no llegó) se parte como siempre.
  assert.deepEqual(modeloDe('pi:cloudflare/workers-ai/llama-4'), { provider: 'cloudflare', modelId: 'workers-ai/llama-4' })
  assert.deepEqual(modeloDe('pi:nvidia/z-ai/glm-5.3', catalogo), { provider: 'nvidia', modelId: 'z-ai/glm-5.3' })
})

test('Pi: un reintento que sale bien no deja el turno como fallido', () => {
  const error = { type: 'message_end', message: { role: 'assistant', stopReason: 'error', errorMessage: '503 overloaded' } }
  const bien = { type: 'message_end', message: { role: 'assistant', stopReason: 'stop' } }
  let fallo = falloTras(undefined, error)
  assert.equal(fallo, '503 overloaded')
  // Lo de en medio (el aviso del reintento, el mensaje del usuario) no lo quita.
  fallo = falloTras(fallo, { type: 'auto_retry_start', attempt: 1, maxAttempts: 3 })
  fallo = falloTras(fallo, { type: 'message_end', message: { role: 'user' } })
  assert.equal(fallo, '503 overloaded')
  assert.equal(falloTras(fallo, { type: 'auto_retry_end', success: true, attempt: 2 }), undefined)
  assert.equal(falloTras(fallo, bien), undefined)
  // Se llenó la ventana, Pi resumió y reintenta solo.
  assert.equal(falloTras('prompt is too long', { type: 'compaction_end', willRetry: true }), undefined)
  assert.equal(falloTras('otro fallo', { type: 'compaction_end', willRetry: false }), 'otro fallo')
  // Se acabaron los reintentos: queda el fallo final.
  assert.equal(falloTras(fallo, { type: 'auto_retry_end', success: false, finalError: '503 tras 3 intentos' }), '503 tras 3 intentos')
  // Un error sin mensaje sigue siendo un error.
  assert.ok(falloTras(undefined, { type: 'message_end', message: { role: 'assistant', stopReason: 'error' } }))
})

test('Pi: de la salida de un comando que corre solo se manda lo nuevo', () => {
  // Sin total: la cola es toda la salida hasta ahora.
  let s = salidaNueva('uno\n', undefined, 0)
  assert.deepEqual(s, { texto: 'uno\n', total: 4 })
  s = salidaNueva('uno\ndos\n', undefined, s.total)
  assert.deepEqual(s, { texto: 'dos\n', total: 8 })
  // El mismo aviso otra vez no repite nada.
  assert.deepEqual(salidaNueva('uno\ndos\n', undefined, 8), { texto: '', total: 8 })
  // Con la salida ya recortada, Pi manda solo el final y dice el total: lo nuevo son los últimos bytes.
  assert.deepEqual(salidaNueva('…final\nmás\n', 1000, 995), { texto: 'más\n', total: 1000 })
  // No parte una letra de varios bytes.
  assert.equal(salidaNueva('añó', 105, 103).texto, 'ó')
  assert.equal(salidaNueva('añó', 105, 102).texto, 'ó')
})

test('Pi: una sesión solo se retoma si su archivo trae la cabecera de una sesión', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-pi-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const archivo = (nombre: string, texto: string) => {
    writeFileSync(join(dir, nombre), texto)
    return join(dir, nombre)
  }
  assert.equal(sesionSirve(join(dir, 'no-esta.jsonl')), false)
  // Vacío: Pi escribiría ahí una sesión nueva, sin lo hablado.
  assert.equal(sesionSirve(archivo('vacio.jsonl', '')), false)
  assert.equal(sesionSirve(archivo('otro.jsonl', '{"type":"message","id":"a"}\n')), false)
  assert.equal(sesionSirve(archivo('roto.jsonl', 'esto no es una sesión\n')), false)
  assert.equal(sesionSirve(archivo('buena.jsonl', '{"type":"session","id":"0193","cwd":"C:/x"}\n{"type":"message","id":"a"}\n')), true)
  // Como Pi, salta lo que no es JSON antes de la cabecera.
  assert.equal(sesionSirve(archivo('basura.jsonl', '\n\u0000\n{"type":"session","id":"0193"}\n')), true)
})
