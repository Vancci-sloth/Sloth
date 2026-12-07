import assert from 'node:assert/strict'
import test from 'node:test'
import { buildTimeline } from '../web/src/items.ts'
import { sinRetirados } from '../shared/retirados.ts'
import type { AgentEvent } from '../shared/types.ts'
import { reader } from './claude.ts'

/** Lo que manda Claude Code, como se grabó con él ante cortes de verdad: cierra los bloques cortados igual que los enteros. */
function hilo() {
  const eventos: AgentEvent[] = []
  const leer = reader({ onEvent: (e: AgentEvent) => eventos.push(e), onProviderSession() {} } as never, { idle: false, max: 1, measure() {}, tareas: [], detenido: false })
  const flujo = (event: object, parent?: string) => leer({ type: 'stream_event', event, parent_tool_use_id: parent ?? null } as never)
  const entero = (id: string, type: string, extra: object = {}, parent?: string) => leer({ type: 'assistant', parent_tool_use_id: parent ?? null, message: { id, model: 'm', content: [{ type, [type]: 'x' }] }, ...extra } as never)
  const m = {
    empieza: (id: string, parent?: string) => flujo({ type: 'message_start', message: { id, usage: { input_tokens: 1 } } }, parent),
    texto: (index: number, text: string, parent?: string) => flujo({ type: 'content_block_delta', index, delta: { type: 'text_delta', text } }, parent),
    piensa: (index: number, thinking: string) => flujo({ type: 'content_block_delta', index, delta: { type: 'thinking_delta', thinking } }),
    entero,
    /** Bien: cada bloque se da por entero y el mensaje dice por qué acabó. */
    acaba: (parent?: string) => (flujo({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }, parent), flujo({ type: 'message_stop' }, parent)),
    /** Cortado: Claude Code solo pone el final. */
    cortado: () => (flujo({ type: 'content_block_stop', index: 0 }), flujo({ type: 'message_stop' })),
    resultado: (ok = true) => leer({ type: 'result', subtype: ok ? 'success' : 'error_during_execution', is_error: !ok, result: '', total_cost_usd: 0, modelUsage: {} } as never)
  }
  const visto = () => buildTimeline([...eventos]).flatMap((i) => (i.kind === 'text' || i.kind === 'thinking' ? [i.text] : []))
  return { ...m, eventos, visto }
}

test('una respuesta cortada que se vuelve a pedir sale una sola vez', () => {
  const h = hilo()
  h.empieza('a'), h.piensa(0, 'a med'), h.cortado()
  h.empieza('b'), h.texto(0, 'HOLA-PAR'), h.cortado()
  assert.deepEqual(h.visto(), ['HOLA-PAR'])
  h.empieza('c'), h.texto(0, 'HOLA entera'), h.entero('c', 'text'), h.acaba(), h.resultado()
  assert.deepEqual(h.visto(), ['HOLA entera'])
  assert.deepEqual(sinRetirados(h.eventos).flatMap((e) => (e.t === 'text' ? [e.delta] : [])), ['HOLA entera'])
})

test('si Claude Code sigue desde lo entero, lo entero se queda y solo se va el pedazo cortado', () => {
  const h = hilo()
  h.empieza('a'), h.texto(0, 'PRIMERO.'), h.entero('a', 'text'), h.texto(1, 'SEGUN'), h.cortado()
  h.empieza('b'), h.texto(0, ' SEGUNDO.'), h.entero('b', 'text'), h.acaba()
  assert.deepEqual(h.visto(), ['PRIMERO.', ' SEGUNDO.'])
})

test('cuando la vuelve a pedir sin flujo, lo cortado también se va', () => {
  const h = hilo()
  h.empieza('a'), h.texto(0, 'HOLA-PAR'), h.cortado()
  h.entero('b', 'text'), h.resultado()
  assert.deepEqual(h.visto(), ['x'])
})

test('lo que llegó se queda si no hay otra respuesta: error final, «Detener» o el turno siguiente', () => {
  const h = hilo()
  h.empieza('a'), h.texto(0, 'A MEDIAS'), h.cortado()
  h.entero('z', 'text', { error: 'server_error' }), h.resultado(false)
  h.empieza('b'), h.texto(0, 'OTRO TURNO'), h.entero('b', 'text'), h.acaba(), h.resultado()
  assert.deepEqual(h.visto(), ['A MEDIAS', 'x', 'OTRO TURNO'])
})

test('un reintento que no llega a dar texto no borra el que había: error final o «Detener»', () => {
  const h = hilo()
  h.empieza('a'), h.texto(0, 'UTIL A MEDIAS'), h.cortado()
  h.empieza('b'), h.cortado()
  h.empieza('c'), h.piensa(0, 'otra vez'), h.resultado(false)
  assert.deepEqual(h.visto(), ['UTIL A MEDIAS', 'otra vez'])
})

test('varios reintentos vacíos y, cuando llega el texto, se va todo lo cortado, también el pensamiento entero', () => {
  const h = hilo()
  h.empieza('a'), h.piensa(0, 'pensado'), h.entero('a', 'thinking'), h.texto(1, 'A MED'), h.cortado()
  h.empieza('b'), h.cortado()
  h.empieza('c'), h.piensa(0, 'pensado'), h.entero('c', 'thinking'), h.texto(1, 'FINAL'), h.entero('c', 'text'), h.acaba()
  assert.deepEqual(h.visto(), ['pensado', 'FINAL'])
})

test('un retira no alcanza a lo que llega después, aunque repita el id', () => {
  const eventos: AgentEvent[] = [{ t: 'text', id: 'm:0', delta: 'cortado' }, { t: 'retira', ids: ['m:0'] }, { t: 'text', id: 'm:0', delta: 'bueno' }]
  assert.deepEqual(sinRetirados(eventos).flatMap((e) => (e.t === 'text' ? [e.delta] : [])), ['bueno'])
})

test('lo de un subagente y lo del hilo no se retiran entre sí', () => {
  const h = hilo()
  h.empieza('a'), h.texto(0, 'del hilo')
  h.empieza('s1', 'sub'), h.texto(0, 'sub a medias', 'sub')
  h.empieza('s2', 'sub'), h.texto(0, 'sub entero', 'sub'), h.entero('s2', 'text', {}, 'sub'), h.acaba('sub')
  assert.deepEqual(h.visto(), ['del hilo', 'sub entero'])
})
