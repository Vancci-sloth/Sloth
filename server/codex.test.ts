import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AgentEvent } from '../shared/types.ts'
import { enElChat, IMAGENES_CHATGPT, startCodex } from './codex.ts'
import { bloquesDeMarkdown } from '../web/src/markdown.ts'
import { buildTimeline } from '../web/src/items.ts'

/** Prueba el protocolo y las carreras entre turnos, sin gastar el plan ni tocar las credenciales del usuario. */
function preparar(resume?: string, precio: Parameters<typeof startCodex>[2] = () => undefined, cuenta = 'chatgpt', alPedir?: (method: string, params: Record<string, unknown>) => unknown, cwd = process.cwd()) {
  const events: AgentEvent[] = []
  const pedidos: { method: string; params: Record<string, unknown> }[] = []
  const sesiones: string[] = []
  let notify!: (method: string, params: unknown) => void
  let exit!: (error?: Error) => void
  let turno = 0
  let fallo: string | undefined
  const llaves: unknown[] = []
  const salidas: unknown[] = []
  const run = startCodex({
    cwd, model: 'codex:gpt-prueba', effort: 'high', resume, conLlave: false,
    onEvent: (e) => events.push(e), onProviderSession: (id) => sesiones.push(id), onExit: (caida) => salidas.push(caida)
  }, (n, e, _config, llave) => {
    notify = n
    exit = e
    llaves.push(llave)
    return {
      ready: Promise.resolve(),
      async request<T>(method: string, params: unknown = {}): Promise<T> {
        const p = params as Record<string, unknown>
        pedidos.push({ method, params: p })
        if (fallo === method) throw new Error('Falló la petición')
        // Lo que la prueba quiera contestar a su manera (o no contestar); `undefined`: lo de siempre.
        const suyo = await alPedir?.(method, p)
        if (suyo !== undefined) return suyo as T
        let result: unknown = {}
        if (method === 'account/read') result = { account: cuenta ? { type: cuenta } : null }
        if (method === 'thread/start' || method === 'thread/resume') result = { thread: { id: 'hilo' } }
        if (method === 'turn/start') {
          const turn = { id: `turno-${++turno}`, status: 'inProgress' }
          notify('turn/started', { threadId: 'hilo', turn })
          result = { turn }
        }
        if (method === 'turn/interrupt') notify('turn/completed', { threadId: 'hilo', turn: { id: `turno-${turno}`, status: 'interrupted' } })
        return result as T
      },
      close() { exit() }
    }
  }, precio)
  return { run, events, pedidos, sesiones, llaves, salidas, notify: (method: string, params: unknown) => notify(method, params), caer: () => exit(new Error('Se cayó Codex')), fallar: (method: string) => { fallo = method } }
}

test('retoma el id de Codex y envía modelo, esfuerzo e imágenes al proveedor correcto', async () => {
  const h = preparar('guardado')
  h.run.send('Mira esta imagen', undefined, ['C:/imagen.png'])
  await setImmediate()
  const resume = h.pedidos.find((p) => p.method === 'thread/resume')!
  assert.equal(resume.params.threadId, 'guardado')
  assert.equal(resume.params.model, 'gpt-prueba')
  assert.equal(resume.params.modelProvider, 'openai')
  assert.deepEqual(h.sesiones, ['hilo'])
  const turn = h.pedidos.find((p) => p.method === 'turn/start')!
  assert.equal(turn.params.effort, 'high')
  assert.deepEqual((turn.params.input as unknown[])[0], { type: 'localImage', path: 'C:/imagen.png' })
  h.run.close()
})

test('un hilo que empezó con la cuenta de ChatGPT no se retoma con la llave de API', async () => {
  // Codex le reenvía su razonamiento cifrado por el servidor de ChatGPT, que la API no puede leer.
  const h = preparar('guardado', undefined, '')
  h.run.send('Sigue')
  await setImmediate()
  await setImmediate()
  assert.deepEqual(h.llaves, [null])
  assert.ok(!h.pedidos.some((p) => p.method === 'thread/resume'))
  const fin = h.events.find((e) => e.t === 'turn_end')
  assert.match(JSON.stringify(fin), /empezó con tu cuenta de ChatGPT/)
  h.run.close()
})

test('texto por trozos y mensaje completo no duplican la respuesta; cada turno tiene ids propios', async () => {
  const h = preparar()
  h.run.send('Hola')
  await setImmediate()
  h.notify('item/agentMessage/delta', { threadId: 'hilo', turnId: 'turno-1', itemId: 'a', delta: 'Ho' })
  h.notify('item/completed', { threadId: 'hilo', item: { id: 'a', type: 'agentMessage', text: 'Hola' } })
  h.notify('turn/completed', { threadId: 'hilo', turn: { id: 'turno-1', status: 'completed' } })
  assert.equal(h.events.filter((e) => e.t === 'text').map((e) => e.delta).join(''), 'Hola')
  h.run.send('Otra')
  await setImmediate()
  h.notify('item/completed', { threadId: 'hilo', item: { id: 'a', type: 'agentMessage', text: 'Segunda' } })
  const textos = h.events.filter((e) => e.t === 'text')
  assert.notEqual(textos[0].id, textos.at(-1)!.id)
  h.run.close()
})

test('un mensaje en curso usa steer; si el turno acabó abre otro y avisa a Sloth', async () => {
  const h = preparar()
  h.run.send('Primero')
  h.run.steer('Cambio durante el arranque')
  await setImmediate()
  assert.equal(h.pedidos.filter((p) => p.method === 'turn/start').length, 1)
  const steer = h.pedidos.find((p) => p.method === 'turn/steer')!
  assert.equal(steer.params.expectedTurnId, 'turno-1')
  h.notify('turn/completed', { threadId: 'hilo', turn: { id: 'turno-1', status: 'completed' } })
  h.run.steer('Mensaje que llegó al terminar')
  await setImmediate()
  assert.equal(h.pedidos.filter((p) => p.method === 'turn/start').length, 2)
  assert.equal(h.events.filter((e) => e.t === 'turn_start').length, 1)
  h.run.close()
})

test('Detener termina una sola vez y los errores de la API cierran el turno', async () => {
  const h = preparar()
  h.run.send('Trabaja')
  await setImmediate()
  await h.run.interrupt()
  assert.deepEqual(h.events.filter((e) => e.t === 'turn_end').map((e) => [e.ok, e.error]), [[false, 'lo detuviste']])
  h.fallar('turn/start')
  h.run.send('Otra')
  await setImmediate()
  assert.equal(h.events.filter((e) => e.t === 'turn_end').at(-1)!.error, 'Falló la petición')
  h.run.close()
})

test('rechazar un mensaje durante el turno no marca como detenido al agente que sigue vivo', async () => {
  const h = preparar()
  h.run.send('Trabaja')
  await setImmediate()
  h.fallar('turn/steer')
  h.run.steer('Un cambio')
  await setImmediate()
  assert.equal(h.events.filter((e) => e.t === 'turn_end').length, 0)
  assert.ok(h.events.some((e) => e.t === 'info' && e.text.includes('sigue trabajando')))
  h.notify('turn/completed', { threadId: 'hilo', turn: { id: 'turno-1', status: 'completed' } })
  assert.equal(h.events.filter((e) => e.t === 'turn_end')[0].ok, true)
  h.run.close()
})

test('la salida de comandos se acumula y el uso de tokens cuenta solo el turno', async () => {
  const h = preparar()
  const uso = (inputTokens: number, outputTokens: number, cachedInputTokens: number) => ({ inputTokens, outputTokens, cachedInputTokens, totalTokens: inputTokens + outputTokens })
  const medir = (total: ReturnType<typeof uso>) => h.notify('thread/tokenUsage/updated', { threadId: 'hilo', tokenUsage: { total, last: total, modelContextWindow: 1000 } })
  h.run.send('Prueba')
  await setImmediate()
  h.notify('item/started', { threadId: 'hilo', item: { id: 'c', type: 'commandExecution', command: 'dir' } })
  h.notify('item/commandExecution/outputDelta', { threadId: 'hilo', itemId: 'c', delta: 'uno\n' })
  h.notify('item/commandExecution/outputDelta', { threadId: 'hilo', itemId: 'c', delta: 'dos\n' })
  const salida = buildTimeline(h.events).find((i) => i.kind === 'tool')
  assert.equal(salida?.kind === 'tool' && salida.output, 'uno\ndos\n')
  assert.deepEqual(h.events.filter((e) => e.t === 'tool_update').map((e) => e.delta), ['uno\n', 'dos\n'])
  h.notify('item/completed', { threadId: 'hilo', item: { id: 'c', type: 'commandExecution' } })
  assert.equal(h.events.filter((e) => e.t === 'tool_update').at(-1)!.output, 'uno\ndos\n')
  medir(uso(100, 20, 40))
  h.notify('turn/completed', { threadId: 'hilo', turn: { id: 'turno-1', status: 'completed' } })
  h.run.send('Más')
  await setImmediate()
  medir(uso(150, 30, 50))
  h.notify('turn/completed', { threadId: 'hilo', turn: { id: 'turno-2', status: 'completed' } })
  assert.deepEqual(h.events.filter((e) => e.t === 'turn_end').at(-1)!.tokens, { input: 40, output: 10, cacheRead: 10 })
  h.run.close()
})

test('el costo del turno suma cada petición a precio de la API, con la tarifa de lo que leyó', async () => {
  const pedidas: [string, number, number][] = []
  // Un dólar por token, o diez si la petición leyó más de 1000: así cada cifra dice de dónde salió.
  const h = preparar(undefined, (modelo, uso, leidos = 0) => {
    pedidas.push([modelo, uso.input + uso.cacheRead + uso.output, leidos])
    return (uso.input + uso.cacheRead + uso.output) * (leidos > 1000 ? 10 : 1)
  })
  const medir = (inputTokens: number, outputTokens: number, ultima: number) => h.notify('thread/tokenUsage/updated', { threadId: 'hilo', tokenUsage: { total: { inputTokens, outputTokens, cachedInputTokens: 0, totalTokens: 0 }, last: { inputTokens: ultima, outputTokens: 0, cachedInputTokens: 0, totalTokens: 0 }, modelContextWindow: null } })
  h.run.send('Prueba')
  await setImmediate()
  medir(100, 10, 100)
  medir(1500, 20, 1400)
  h.notify('turn/completed', { threadId: 'hilo', turn: { id: 'turno-1', status: 'completed' } })
  assert.deepEqual(pedidas, [['gpt-prueba', 110, 100], ['gpt-prueba', 1410, 1400]])
  assert.equal(h.events.filter((e) => e.t === 'turn_end').at(-1)!.costUsd, 110 + 14100)
  h.run.close()
})

test('sin precio del modelo, o sin saber desde dónde contó, el turno va sin costo', async () => {
  const medir = (h: ReturnType<typeof preparar>, inputTokens: number) => h.notify('thread/tokenUsage/updated', { threadId: 'hilo', tokenUsage: { total: { inputTokens, outputTokens: 0, cachedInputTokens: 0, totalTokens: 0 }, last: { inputTokens, outputTokens: 0, cachedInputTokens: 0, totalTokens: 0 }, modelContextWindow: null } })
  const sinPrecio = preparar()
  sinPrecio.run.send('Prueba')
  await setImmediate()
  medir(sinPrecio, 100)
  sinPrecio.notify('turn/completed', { threadId: 'hilo', turn: { id: 'turno-1', status: 'completed' } })
  assert.equal(sinPrecio.events.find((e) => e.t === 'turn_end')!.costUsd, undefined)
  sinPrecio.run.close()
  const retomado = preparar('guardado', () => 1)
  retomado.run.send('Prueba')
  await setImmediate()
  medir(retomado, 100)
  retomado.notify('turn/completed', { threadId: 'hilo', turn: { id: 'turno-1', status: 'completed' } })
  assert.equal(retomado.events.find((e) => e.t === 'turn_end')!.costUsd, undefined)
  retomado.run.close()
})

test('una caída no deja el hilo trabajando ni cierra dos veces el turno', async () => {
  const h = preparar()
  h.run.send('Prueba')
  await setImmediate()
  h.caer()
  h.caer()
  assert.equal(h.events.filter((e) => e.t === 'turn_end').length, 1)
  assert.equal(h.events.filter((e) => e.t === 'turn_end')[0].caida, true)
})

test('compactar usa el comando nativo, espera su fin y muestra el contexto medido por Codex', async () => {
  const h = preparar('guardado')
  h.run.compact!()
  await setImmediate()
  assert.deepEqual(h.pedidos.find((p) => p.method === 'thread/compact/start')?.params, { threadId: 'hilo' })
  assert.equal(h.pedidos.some((p) => p.method === 'turn/start' || p.method === 'turn/steer'), false)
  assert.equal(h.events.some((e) => e.t === 'turn_end'), false)
  h.notify('turn/started', { threadId: 'hilo', turn: { id: 'compactar-1', status: 'inProgress' } })
  h.notify('item/completed', { threadId: 'hilo', item: { id: 'c', type: 'contextCompaction' } })
  const uso = { inputTokens: 100, outputTokens: 10, cachedInputTokens: 0, totalTokens: 110 }
  h.notify('thread/tokenUsage/updated', { threadId: 'hilo', tokenUsage: { total: uso, last: uso, modelContextWindow: 1000 } })
  h.notify('turn/completed', { threadId: 'hilo', turn: { id: 'compactar-1', status: 'completed' } })
  assert.deepEqual(h.events.find((e) => e.t === 'context'), { t: 'context', used: 110, max: 1000 })
  assert.equal(h.events.filter((e) => e.t === 'turn_end').length, 1)
  assert.equal(h.events.find((e) => e.t === 'turn_end')!.ok, true)
  h.run.send('Seguimos')
  await setImmediate()
  assert.equal(h.pedidos.filter((p) => p.method === 'turn/start').length, 1)
  h.run.close()
})

test('un fallo al compactar cierra la operación sin afirmar que se resumió', async () => {
  const h = preparar('guardado')
  h.fallar('thread/compact/start')
  h.run.compact!()
  await setImmediate()
  assert.equal(h.events.find((e) => e.t === 'turn_end')!.ok, false)
  assert.equal(h.events.some((e) => e.t === 'info' && e.text.includes('resumió')), false)
  h.run.close()
})

test('la fila de los subagentes sabe cuándo empezaron y cómo acabó el último que lanzó su herramienta', async () => {
  const h = preparar()
  h.run.send('Prueba')
  await setImmediate()
  const lanza = { id: 'a', type: 'collabAgentToolCall', tool: 'spawnAgent', prompt: 'Revisar material', agentsStates: { uno: { status: 'running' }, dos: { status: 'pendingInit' } } }
  h.notify('item/started', { threadId: 'hilo', item: lanza })
  h.notify('item/completed', { threadId: 'hilo', item: lanza })
  const avisos = () => h.events.filter((e) => e.t === 'subagent').map((e) => [e.id, e.status])
  assert.deepEqual(avisos(), [['turno-1:a', 'running']])
  h.notify('turn/completed', { threadId: 'uno', turn: { id: 'uno-1', status: 'completed' } })
  assert.equal(avisos().length, 1)
  h.notify('item/completed', { threadId: 'hilo', item: { id: 'w', type: 'collabAgentToolCall', tool: 'wait', agentsStates: { dos: { status: 'shutdown' } } } })
  assert.deepEqual(avisos(), [['turno-1:a', 'running'], ['turno-1:a', 'stopped']])
  // La espera no es otro subagente: su herramienta se ve como siempre.
  const items = buildTimeline(h.events)
  assert.deepEqual(items.flatMap((i) => (i.kind === 'tool' ? [[i.id, i.subagente?.estado]] : [])), [['turno-1:a', 'stopped'], ['turno-1:w', undefined]])
  h.run.close()
})

test('un subagente mantiene ocupado el hilo hasta terminar, y Detener limpia el segundo plano', async () => {
  const h = preparar()
  h.run.send('Prueba')
  await setImmediate()
  h.notify('item/completed', { threadId: 'hilo', item: { id: 'a', type: 'collabAgentToolCall', prompt: 'Revisar material', agentsStates: { hijo: { status: 'running' } } } })
  h.notify('turn/completed', { threadId: 'hilo', turn: { id: 'turno-1', status: 'completed' } })
  assert.deepEqual(h.events.filter((e) => e.t === 'background').at(-1)!.tasks, ['Revisar material'])
  h.notify('turn/completed', { threadId: 'hijo', turn: { id: 'hijo-1', status: 'completed' } })
  assert.deepEqual(h.events.filter((e) => e.t === 'background').at(-1)!.tasks, [])
  h.notify('item/completed', { threadId: 'hilo', item: { id: 'b', type: 'collabAgentToolCall', agentsStates: { otro: { status: 'running' } } } })
  await h.run.interrupt()
  assert.deepEqual(h.events.filter((e) => e.t === 'background').at(-1)!.tasks, [])
})

test('el informe que un subagente le entrega al que lo lanzó no deja a nadie en segundo plano', async () => {
  const h = preparar()
  const actividad = (enHilo: string, id: string, agentThreadId: string, agentPath: string, kind: string) => {
    const item = { id, type: 'subAgentActivity', kind, model: null, reasoningEffort: null, agentThreadId, agentPath }
    h.notify('item/started', { threadId: enHilo, item })
    h.notify('item/completed', { threadId: enHilo, item })
  }
  h.run.send('Prueba')
  await setImmediate()
  actividad('hilo', 'a', 'hijo', '/root/material', 'started')
  actividad('hijo', 'b', 'nieto', '/root/material/fotos', 'started')
  // Cada uno le entrega a quien lo lanzó: el aviso va en su hilo y nombra hacia arriba (el principal es «root»).
  actividad('nieto', 'c', 'hijo', '/root/material', 'interacted')
  h.notify('turn/completed', { threadId: 'nieto', turn: { id: 'n1', status: 'completed' } })
  actividad('hijo', 'd', 'hilo', '/root', 'interacted')
  h.notify('turn/completed', { threadId: 'hijo', turn: { id: 'h1', status: 'completed' } })
  h.notify('turn/completed', { threadId: 'hilo', turn: { id: 'turno-1', status: 'completed' } })
  assert.deepEqual(h.events.filter((e) => e.t === 'background').map((e) => e.tasks), [['material'], ['material', 'fotos'], ['material'], []])
  assert.deepEqual(h.events.flatMap((e) => (e.t === 'tool' && e.name === 'Agent' ? [(e.input as { description: string }).description] : [])), ['material', 'fotos'])
  h.run.close()
})

test('con el protocolo de ahora, cada subagente es una fila con su trabajo, su estado y su gasto', async () => {
  const pedidas: string[] = []
  const h = preparar(undefined, (modelo, uso) => (pedidas.push(modelo), uso.input + uso.cacheRead + uso.output))
  const actividad = (id: string, kind: string, model: string | null = null) => {
    const item = { id, type: 'subAgentActivity', kind, model, reasoningEffort: model && 'high', agentThreadId: 'hijo', agentPath: '/root/capturas' }
    h.notify('item/started', { threadId: 'hilo', item })
    h.notify('item/completed', { threadId: 'hilo', item })
  }
  const uso = (threadId: string, inputTokens: number) => h.notify('thread/tokenUsage/updated', { threadId, tokenUsage: { total: { inputTokens, outputTokens: 0, cachedInputTokens: 0, totalTokens: 0 }, last: { inputTokens, outputTokens: 0, cachedInputTokens: 0, totalTokens: 0 }, modelContextWindow: 1000 } })
  h.run.send('Prueba')
  await setImmediate()
  actividad('a', 'started', 'gpt-hijo')
  h.notify('item/agentMessage/delta', { threadId: 'hijo', turnId: 'otro', itemId: 'm', delta: 'Listas ' })
  h.notify('item/completed', { threadId: 'hijo', turnId: 'otro', item: { id: 'm', type: 'agentMessage', text: 'Listas las capturas' } })
  h.notify('item/started', { threadId: 'hijo', turnId: 'otro', item: { id: 'c', type: 'commandExecution', command: 'dir' } })
  uso('hijo', 30)
  uso('hilo', 100)
  actividad('b', 'completed')
  h.notify('turn/completed', { threadId: 'hijo', turn: { id: 'otro', status: 'completed' } })
  // Le vuelve a escribir: trabaja otra vez, en la misma fila.
  actividad('c', 'interacted')
  assert.deepEqual(h.events.filter((e) => e.t === 'background').map((e) => e.tasks), [['capturas'], [], ['capturas']])
  h.notify('turn/completed', { threadId: 'hilo', turn: { id: 'turno-1', status: 'completed' } })
  assert.equal(h.events.filter((e) => e.t === 'tool' && e.name === 'Agent').length, 1)
  assert.deepEqual(h.events.filter((e) => e.t === 'subagent').map((e) => e.status), ['running', 'completed', 'running'])
  const fila = buildTimeline(h.events).find((i) => i.kind === 'tool')
  assert.ok(fila?.kind === 'tool' && fila.subagente)
  assert.deepEqual([fila.subagente.titulo, fila.subagente.modelo, fila.subagente.esfuerzo, fila.subagente.estado], ['capturas', 'gpt-hijo', 'high', 'running'])
  assert.deepEqual(fila.subagente.items.map((i) => i.kind === 'text' ? i.text : i.kind), ['Listas las capturas', 'tool'])
  // El gasto del subagente, con su modelo, va en el turno; su contexto no es el del hilo.
  assert.deepEqual(pedidas, ['gpt-hijo', 'gpt-prueba'])
  const fin = h.events.find((e) => e.t === 'turn_end')!
  assert.deepEqual([fin.costUsd, fin.tokens?.input], [130, 130])
  assert.equal(h.events.filter((e) => e.t === 'context').length, 1)
  h.run.close()
})

test('Detener acaba aunque Codex no cierre el turno: a los 10 s se cierra aquí, sin retomarlo solo', async (t) => {
  // Codex acusa el corte pero nunca manda `turn/completed`.
  const h = preparar(undefined, undefined, 'chatgpt', (method) => (method === 'turn/interrupt' ? {} : undefined))
  h.run.send('Trabaja')
  await setImmediate()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const detener = h.run.interrupt()
  await setImmediate()
  assert.equal(h.events.filter((e) => e.t === 'turn_end').length, 0)
  t.mock.timers.tick(10_000)
  await detener
  assert.deepEqual(h.events.filter((e) => e.t === 'turn_end').map((e) => [e.ok, e.error, e.caida]), [[false, 'lo detuviste', undefined]])
  // El proceso se cerró, y no como una caída que haya que retomar.
  assert.deepEqual(h.salidas, [undefined])
})

test('un hilo archivado desde Codex se desarchiva y se retoma, sin pedir su historial', async () => {
  let intentos = 0
  const h = preparar('guardado', undefined, 'chatgpt', (method) => {
    if (method === 'thread/resume' && !intentos++) throw new Error('session guardado is archived. Run `codex unarchive guardado` to unarchive it first.')
  })
  h.run.send('Sigue')
  await setImmediate()
  await setImmediate()
  assert.deepEqual(h.pedidos.map((p) => p.method), ['account/read', 'thread/resume', 'thread/unarchive', 'thread/resume', 'turn/start'])
  assert.deepEqual(h.pedidos[2].params, { threadId: 'guardado' })
  assert.equal(h.pedidos[3].params.excludeTurns, true)
  assert.equal(h.events.filter((e) => e.t === 'turn_end').length, 0)
  h.run.close()
})

test('un hilo que Codex ya no tiene, o que la cuenta de ahora no puede leer, sigue en otro con el resumen', async () => {
  const h = preparar('guardado', undefined, 'chatgpt', (method) => {
    if (method === 'thread/resume') throw new Error('no rollout found for thread id guardado')
  })
  h.run.send('Sigue')
  await setImmediate()
  await setImmediate()
  const fin = h.events.find((e) => e.t === 'turn_end')!
  assert.deepEqual([fin.ok, fin.relevo, fin.caida], [false, 'sigue', true])
  assert.match(fin.error!, /ya no tiene guardada esta conversación/)

  const otra = preparar('guardado')
  otra.run.send('Sigue')
  await setImmediate()
  otra.notify('turn/completed', { threadId: 'hilo', turn: { id: 'turno-1', status: 'failed', error: { message: '{"error":{"code":"invalid_encrypted_content","message":"The encrypted content could not be verified."}}' } } })
  const fin2 = otra.events.find((e) => e.t === 'turn_end')!
  assert.deepEqual([fin2.relevo, fin2.caida], ['sigue', true])
  assert.match(fin2.error!, /con la cuenta de ahora/)
  otra.run.close()
})

test('un servidor MCP de Codex que no arranca se dice una vez', async () => {
  const h = preparar()
  h.run.send('Prueba')
  h.notify('mcpServer/startupStatus/updated', { threadId: 'hilo', name: 'voz', status: 'starting', error: null })
  h.notify('mcpServer/startupStatus/updated', { threadId: 'hilo', name: 'voz', status: 'failed', error: 'spawn node ENOENT' })
  h.notify('mcpServer/startupStatus/updated', { threadId: 'hilo', name: 'voz', status: 'failed', error: 'spawn node ENOENT' })
  h.notify('mcpServer/startupStatus/updated', { threadId: 'hilo', name: 'flow', status: 'ready', error: null })
  await setImmediate()
  assert.deepEqual(h.events.filter((e) => e.t === 'info').map((e) => e.text), ['Codex no pudo arrancar el servidor MCP «voz»: spawn node ENOENT. Sus herramientas no están en este hilo.'])
  h.run.close()
})

test('un reintento del que Codex no vuelve cierra el turno a los 10 minutos; si vuelve a escribir, no', async (t) => {
  let ahora = 1_000_000
  const pasar = (ms: number) => {
    for (let i = 0; i < ms; i += 1000) {
      ahora += 1000
      t.mock.timers.tick(1000)
    }
  }
  const reintento = { threadId: 'hilo', willRetry: true, error: { message: 'stream disconnected before completion' } }

  const vuelve = preparar()
  vuelve.run.send('Trabaja')
  await setImmediate()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(Date, 'now', () => ahora)
  vuelve.notify('error', reintento)
  vuelve.notify('error', reintento)
  assert.deepEqual(vuelve.events.filter((e) => e.t === 'info').map((e) => e.text), ['Codex no recibió respuesta (stream disconnected before completion): lo reintenta solo.'])
  pasar(5 * 60_000)
  vuelve.notify('item/started', { threadId: 'hilo', item: { id: 'm', type: 'agentMessage' } })
  pasar(20 * 60_000)
  assert.equal(vuelve.events.filter((e) => e.t === 'turn_end').length, 0)
  vuelve.run.close()

  const atascado = preparar()
  atascado.run.send('Trabaja')
  t.mock.timers.reset()
  await setImmediate()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  atascado.notify('error', reintento)
  pasar(10 * 60_000 - 1000)
  assert.equal(atascado.events.filter((e) => e.t === 'turn_end').length, 0)
  pasar(1000)
  const fin = atascado.events.find((e) => e.t === 'turn_end')!
  assert.equal(fin.ok, false)
  assert.match(fin.error!, /no recibió respuesta en 10 minutos.*stream disconnected/)
  assert.deepEqual(atascado.salidas, [undefined])
})

test('medio emoji en el mensaje no llega a Codex, que no contestaría', async () => {
  const h = preparar()
  h.run.send(`Recorte ${'😀'.slice(0, 1)}`)
  await setImmediate()
  const texto = (h.pedidos.find((p) => p.method === 'turn/start')!.params.input as { text: string }[])[0].text
  assert.equal(texto, 'Recorte \uFFFD')
  h.run.close()
})

test('la imagen que dibuja ChatGPT sale en el chat, copiada a la carpeta del hilo, sin sus bytes en el historial', async (t) => {
  const base = mkdtempSync(join(tmpdir(), 'sloth-codex-imagen-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const cwd = join(base, 'Mi video (1)')
  mkdirSync(cwd)
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
  const guardada = join(base, 'ig_abc 1.png')
  writeFileSync(guardada, png)
  const h = preparar(undefined, undefined, 'chatgpt', undefined, cwd)
  h.run.send('Dibuja un perro')
  await setImmediate()
  const bytes = 'aW1hZ2VuLWVudGVyYQ=='
  h.notify('item/started', { threadId: 'hilo', item: { id: 'img', type: 'imageGeneration', status: 'inProgress', result: '' } })
  h.notify('item/completed', { threadId: 'hilo', item: { id: 'img', type: 'imageGeneration', status: 'completed', result: bytes, revisedPrompt: 'Un perro', savedPath: guardada } })
  // Una que falló, y una cuyo archivo no es una imagen: su fila sale en rojo y no se enseña nada.
  h.notify('item/completed', { threadId: 'hilo', item: { id: 'mal', type: 'imageGeneration', status: 'failed', result: '', savedPath: guardada } })
  writeFileSync(join(base, 'no.png'), 'texto')
  h.notify('item/completed', { threadId: 'hilo', item: { id: 'falsa', type: 'imageGeneration', status: 'completed', result: '', savedPath: join(base, 'no.png') } })

  const copia = join(cwd, IMAGENES_CHATGPT, 'ig_abc-1.png')
  assert.deepEqual(readFileSync(copia), png)
  assert.ok(!JSON.stringify(h.events).includes(bytes), 'los bytes de la imagen no pasan al hilo')
  const filas = buildTimeline(h.events).filter((i) => i.kind === 'tool')
  assert.deepEqual(filas.map((f) => [f.name, f.done, !!f.error]), [['Imagen', true, false], ['Imagen', true, true], ['Imagen', true, true]])
  const textos = h.events.filter((e) => e.t === 'text')
  assert.equal(textos.length, 1)
  assert.equal(textos[0].delta, enElChat(copia))
  // El Markdown del chat la pide al servidor por su ruta, con sus espacios y paréntesis.
  const [html] = bloquesDeMarkdown(textos[0].delta.trim(), (ruta) => `ruta=${ruta}`)
  assert.ok(html.includes(`ruta=${copia.replaceAll('\\', '/')}"`), html)
  assert.ok(!existsSync(join(cwd, IMAGENES_CHATGPT, 'no.png')))
  h.run.close()
})
