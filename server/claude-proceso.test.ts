import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import type { Options, query, SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import type { AgentEvent } from '../shared/types.ts'
import { startClaude } from './claude.ts'

const m = (x: Record<string, unknown>) => ({ uuid: 'u', session_id: 's', ...x }) as unknown as SDKMessage
const cortado = m({ type: 'result', subtype: 'error_during_execution', is_error: true, total_cost_usd: 0, modelUsage: {}, errors: [] })

/** Un Claude Code de mentira: sus mensajes se ponen a mano, y se cuenta lo que Sloth le pide. Sin proceso ni cuenta. */
function preparar(resume?: string) {
  const cola: (SDKMessage | Error)[] = []
  let avisar: (() => void) | undefined
  let cerrado = false
  let opciones!: Options
  const h = {
    eventos: [] as AgentEvent[],
    salidas: [] as unknown[],
    interrupciones: 0,
    cierres: 0,
    /** Lo que hace Claude Code cuando se le pide cortar: por defecto lo acusa y cierra el turno. */
    alCortar: async () => h.poner(cortado),
    poner(x: SDKMessage | Error) {
      cola.push(x)
      avisar?.()
    },
    stderr: (texto: string) => opciones.stderr?.(texto),
    /** Deja que Sloth lea lo que hay en la cola. */
    async leer() {
      for (let i = 0; i < 5; i++) await setImmediate()
    },
    fin: () => h.eventos.findLast((e) => e.t === 'turn_end') as Extract<AgentEvent, { t: 'turn_end' }> | undefined
  }
  const consultar = ((p: { options: Options }) => {
    opciones = p.options
    return {
      async *[Symbol.asyncIterator]() {
        for (;;) {
          while (!cola.length && !cerrado) await new Promise<void>((listo) => (avisar = listo))
          const x = cola.shift()
          if (!x) return
          if (x instanceof Error) throw x
          yield x
        }
      },
      interrupt: () => (h.interrupciones++, h.alCortar()),
      close() {
        h.cierres++
        cerrado = true
        avisar?.()
      },
      stopTask: async () => {},
      mcpServerStatus: async () => [],
      toggleMcpServer: async () => {},
      getContextUsage: async () => ({ totalTokens: 0, rawMaxTokens: 200_000 })
    }
  }) as unknown as typeof query
  const run = startClaude({ cwd: process.cwd(), model: 'claude-opus-5-5', resume, onEvent: (e) => h.eventos.push(e), onProviderSession: () => {}, onExit: (caida) => h.salidas.push(caida) }, consultar)
  return { ...h, run, h }
}

/** El reloj de pared y los temporizadores, que avanzan juntos de segundo en segundo. */
function reloj(t: test.TestContext) {
  let ahora = 1_000_000
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(Date, 'now', () => ahora)
  return (ms: number) => {
    for (let i = 0; i < ms; i += 1000) {
      ahora += 1000
      t.mock.timers.tick(1000)
    }
  }
}

test('Claude: «Detener» sin acuse cierra el proceso a los 10 s, y el turno acaba como detenido, no como caída', async (t) => {
  const { h, run } = preparar()
  h.alCortar = () => new Promise(() => {})
  run.send('Trabaja')
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const detener = run.interrupt()
  await h.leer()
  assert.equal(h.fin(), undefined)
  t.mock.timers.tick(10_000)
  await detener
  await h.leer()
  assert.deepEqual([h.fin()?.ok, h.fin()?.error, h.fin()?.caida], [false, 'lo detuviste', undefined])
  assert.deepEqual([h.interrupciones, h.cierres], [1, 1])
  // No es una caída que haya que retomar sola.
  assert.deepEqual(h.salidas, [undefined])
})

test('Claude: con acuse, «Detener» deja vivo el proceso', async () => {
  const { h, run } = preparar()
  run.send('Trabaja')
  await run.interrupt()
  await h.leer()
  assert.deepEqual([h.fin()?.error, h.cierres, h.salidas.length], ['lo detuviste', 0, 0])
  run.close()
})

test('Claude: una petición que nadie contesta corta el turno a los 12 minutos', async (t) => {
  const { h, run } = preparar()
  const pasar = reloj(t)
  run.send('Trabaja')
  h.poner(m({ type: 'system', subtype: 'init', session_id: 's', claude_code_version: '2.1.341' }))
  await h.leer()
  pasar(12 * 60_000 - 1000)
  assert.equal(h.interrupciones, 0)
  pasar(1000)
  await h.leer()
  assert.equal(h.interrupciones, 1)
  assert.match(h.fin()!.error!, /no recibió respuesta en 12 minutos/)
  assert.equal(h.fin()!.caida, undefined)
  run.close()
})

test('Claude: si contesta, reintenta o un subagente avanza, la espera no corta nada', async (t) => {
  const { h, run } = preparar()
  const pasar = reloj(t)
  run.send('Trabaja')
  h.poner(m({ type: 'system', subtype: 'init', session_id: 's', claude_code_version: '2.1.341' }))
  await h.leer()
  // Claude Code reintenta: se dice una vez, y la espera se renueva.
  pasar(8 * 60_000)
  h.poner(m({ type: 'system', subtype: 'api_retry', attempt: 1, max_retries: 10, retry_delay_ms: 1000, error_status: 529 }))
  h.poner(m({ type: 'system', subtype: 'api_retry', attempt: 2, max_retries: 10, retry_delay_ms: 2000, error_status: 529 }))
  await h.leer()
  assert.deepEqual(h.eventos.filter((e) => e.t === 'info').map((e) => e.text), ['La API no contestó (error 529): Claude Code lo reintenta solo.'])
  pasar(8 * 60_000)
  assert.equal(h.interrupciones, 0)
  // Contesta: ya no hay espera, tarde lo que tarde lo siguiente (un render).
  h.poner(m({ type: 'assistant', parent_tool_use_id: null, message: { id: 'a', content: [] } }))
  await h.leer()
  pasar(60 * 60_000)
  assert.equal(h.interrupciones, 0)
  assert.equal(h.fin(), undefined)
  run.close()
})

test('Claude: si el proceso muere al retomar porque la sesión ya no existe, el hilo sigue en otra', async () => {
  const { h, run } = preparar('vieja')
  run.send('Sigue')
  h.stderr('Error: No conversation found with session ID: vieja\n')
  h.poner(new Error('Claude Code process exited with code 1'))
  await h.leer()
  assert.deepEqual([h.fin()?.ok, h.fin()?.relevo, h.fin()?.caida], [false, 'sigue', true])
  assert.match(h.fin()!.error!, /ya no tiene guardada esta conversación/)
  assert.deepEqual(h.salidas, [undefined])

  // Cualquier otra muerte del proceso sigue siendo una caída, que se retoma.
  const otra = preparar('vieja')
  otra.run.send('Sigue')
  otra.h.poner(new Error('Claude Code process exited with code 1'))
  await otra.h.leer()
  assert.deepEqual([otra.h.fin()?.relevo, otra.h.fin()?.caida], [undefined, true])
  assert.deepEqual(otra.h.salidas, [{ error: 'Claude Code process exited with code 1', turno: true }])
})

test('Claude: una sesión retomada lleva MCP_CONNECTION_NONBLOCKING=0 y una nueva, su título', () => {
  let opciones!: Options
  const consultar = ((p: { options: Options }) => {
    opciones = p.options
    return { async *[Symbol.asyncIterator]() {}, close() {} }
  }) as unknown as typeof query
  const base = { cwd: process.cwd(), model: 'claude-opus-5-5', titulo: 'Video del tamal', onEvent: () => {}, onProviderSession: () => {} }
  startClaude(base, consultar)
  assert.equal(opciones.title, 'Video del tamal')
  assert.equal(opciones.env?.MCP_CONNECTION_NONBLOCKING, process.env.MCP_CONNECTION_NONBLOCKING)
  startClaude({ ...base, resume: 'guardada' }, consultar)
  assert.equal(opciones.title, undefined)
  assert.equal(opciones.env?.MCP_CONNECTION_NONBLOCKING, process.env.MCP_CONNECTION_NONBLOCKING ?? '0')
})
