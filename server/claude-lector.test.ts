import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type { AgentEvent } from '../shared/types.ts'
import { entornoClaude, imageBlock, pulso, reader } from './claude.ts'

const m = (x: Record<string, unknown>) => ({ uuid: 'u', session_id: 's', ...x }) as unknown as SDKMessage
const estado = () => ({ idle: false, max: 200_000, measure: () => {}, tareas: [] as string[], detenido: false, corte: undefined as string | undefined })
const uso = (usd: number, entrada: number) => ({ total_cost_usd: usd, modelUsage: { opus: { inputTokens: entrada, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 } } })

function lector(resume?: string, state = estado()) {
  const eventos: AgentEvent[] = []
  const leer = reader({ cwd: '.', model: 'opus', resume, onEvent: (e) => eventos.push(e), onProviderSession: () => {} }, state)
  return { eventos, leer, state, fin: () => eventos.findLast((e) => e.t === 'turn_end') as Extract<AgentEvent, { t: 'turn_end' }> }
}

test('Claude: una sesión que ya no existe al retomar releva el hilo en vez de fallar en cada mensaje', () => {
  const perdida = { type: 'result', subtype: 'error_during_execution', is_error: true, total_cost_usd: 0, modelUsage: {}, errors: ['No conversation found with session ID: 1234'] }
  const h = lector('1234')
  h.leer(m(perdida))
  assert.deepEqual([h.fin().ok, h.fin().relevo, h.fin().caida], [false, 'sigue', true])
  assert.match(h.fin().error!, /ya no tiene guardada esta conversación/)

  // Lo mismo si Claude Code lo dice con su motivo de arranque.
  const porMotivo = lector('1234')
  porMotivo.leer(m({ ...perdida, errors: [], startup_failure_reason: 'resume_target_not_found' }))
  assert.equal(porMotivo.fin().relevo, 'sigue')

  // Otro error al retomar, o el mismo texto en una sesión nueva, no releva nada.
  const otro = lector('1234')
  otro.leer(m({ ...perdida, errors: ['Otra cosa'] }))
  assert.deepEqual([otro.fin().relevo, otro.fin().error], [undefined, 'error_during_execution'])
  const nueva = lector()
  nueva.leer(m(perdida))
  assert.equal(nueva.fin().relevo, undefined)
})

test('Claude: lo que cortó Sloth acaba con su motivo, y «Detener» sigue diciendo que lo detuviste', () => {
  const corte = lector(undefined, { ...estado(), corte: 'Claude Code no recibió respuesta en 12 minutos.' })
  corte.leer(m({ type: 'result', subtype: 'error_during_execution', is_error: true, total_cost_usd: 0, modelUsage: {}, errors: [] }))
  assert.equal(corte.fin().error, 'Claude Code no recibió respuesta en 12 minutos.')
  assert.equal(corte.state.corte, undefined)

  const detenido = lector(undefined, { ...estado(), detenido: true, corte: 'lo detuviste' })
  detenido.leer(m({ type: 'result', subtype: 'error_during_execution', is_error: true, total_cost_usd: 0, modelUsage: {}, errors: [] }))
  assert.equal(detenido.fin().error, 'lo detuviste')
})

test('Claude: un mensaje sin uso, o con el uso a medias, no tumba el turno', () => {
  const h = lector()
  h.leer(m({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_start', message: { id: 'a' } } }))
  h.leer(m({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_delta', usage: null } }))
  h.leer(m({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_delta', usage: { cache_read_input_tokens: 40 } } }))
  assert.deepEqual(h.eventos, [{ t: 'context', used: 40, max: 200_000 }])
})

test('Claude: el primer turno de una sesión retomada cuenta solo lo suyo', () => {
  const inicio = (sesion: string, version = '2.1.341') => m({ type: 'system', subtype: 'init', session_id: sesion, claude_code_version: version })
  const resultado = (usd: number, entrada: number) => m({ type: 'result', subtype: 'success', is_error: false, result: '', ...uso(usd, entrada) })

  const primera = lector()
  primera.leer(inicio('sesion-costo'))
  primera.leer(resultado(1, 1000))
  assert.deepEqual([primera.fin().costUsd, primera.fin().tokens?.input], [1, 1000])

  // Otro proceso retoma la sesión: Claude Code sigue la cuenta donde iba, y se resta lo que llevaba.
  const retomada = lector('sesion-costo')
  retomada.leer(inicio('sesion-costo'))
  retomada.leer(resultado(1.5, 1400))
  assert.deepEqual([retomada.fin().costUsd, retomada.fin().tokens?.input], [0.5, 400])

  // Una sesión de la que no se sabe cuánto llevaba (Sloth se reinició): sin cifra, como antes.
  const ajena = lector('sesion-ajena')
  ajena.leer(inicio('sesion-ajena'))
  ajena.leer(resultado(3, 5000))
  assert.equal(ajena.fin().costUsd, undefined)

  // Un Claude Code de antes empieza de cero en cada proceso: el turno sale completo.
  const vieja = lector('sesion-vieja')
  vieja.leer(inicio('sesion-vieja', '2.1.200'))
  vieja.leer(resultado(0.25, 300))
  assert.deepEqual([vieja.fin().costUsd, vieja.fin().tokens?.input], [0.25, 300])
})

test('Claude: /clear vuelve a medir el contexto', () => {
  let medidas = 0
  const h = lector(undefined, { ...estado(), measure: () => medidas++ })
  h.leer(m({ type: 'conversation_reset', new_conversation_id: 'n', trigger: 'clear' }))
  assert.equal(medidas, 1)
  assert.deepEqual(h.eventos, [])
})

test('Claude: qué mensajes abren, renuevan y cierran la espera de una petición sin respuesta', () => {
  assert.equal(pulso(m({ type: 'system', subtype: 'init' })), 'pide')
  assert.equal(pulso(m({ type: 'system', subtype: 'status', status: 'requesting' })), 'pide')
  assert.equal(pulso(m({ type: 'system', subtype: 'status', status: 'compacting' })), 'llega')
  assert.equal(pulso(m({ type: 'system', subtype: 'api_retry', attempt: 1 })), 'sigue')
  assert.equal(pulso(m({ type: 'stream_event', parent_tool_use_id: null, event: {} })), 'llega')
  assert.equal(pulso(m({ type: 'result', subtype: 'success' })), 'llega')
  // Lo de un subagente renueva la espera; lo de segundo plano de turnos anteriores no dice nada.
  assert.equal(pulso(m({ type: 'assistant', parent_tool_use_id: 'toolu_1', message: {} })), 'sigue')
  assert.equal(pulso(m({ type: 'system', subtype: 'task_notification', task_id: 'a' })), undefined)
  assert.equal(pulso(m({ type: 'system', subtype: 'background_tasks_changed', tasks: [] })), undefined)
})

test('Claude: al retomar espera a sus MCP, y no hereda la sesión de un Claude Code que lanzó a Sloth', () => {
  const propio = { PATH: 'x', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'de-fuera', CLAUDE_EFFORT: 'low' }
  // Sin nada que cambiar, vale el entorno de siempre (o el de la otra API), tal cual.
  assert.equal(entornoClaude(undefined, false, { PATH: 'x' }), undefined)
  const otra = { ANTHROPIC_BASE_URL: 'http://otra' }
  assert.equal(entornoClaude(otra, false, propio), otra)
  assert.deepEqual(entornoClaude(undefined, true, { PATH: 'x' }), { PATH: 'x', MCP_CONNECTION_NONBLOCKING: '0' })
  // Lo que el usuario ya puso, manda.
  assert.equal(entornoClaude(undefined, true, { PATH: 'x', MCP_CONNECTION_NONBLOCKING: '1' }), undefined)
  assert.deepEqual(entornoClaude(undefined, false, propio), { PATH: 'x' })
  assert.deepEqual(entornoClaude({ ...propio, ANTHROPIC_BASE_URL: 'http://otra' }, true, propio), { PATH: 'x', ANTHROPIC_BASE_URL: 'http://otra', MCP_CONNECTION_NONBLOCKING: '0' })
})

test('Claude: una imagen va con el tipo de sus bytes, no con el de su extensión', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-imagen-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const jpeg = join(dir, 'captura.png')
  writeFileSync(jpeg, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]))
  assert.equal(imageBlock(jpeg).source.media_type, 'image/jpeg')
  const webp = join(dir, 'foto.jpg')
  writeFileSync(webp, Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]))
  assert.equal(imageBlock(webp).source.media_type, 'image/webp')
  // Lo que no se reconoce va con el de su nombre.
  const raro = join(dir, 'raro.gif')
  writeFileSync(raro, Buffer.from('no es una imagen'))
  assert.equal(imageBlock(raro).source.media_type, 'image/gif')
})
