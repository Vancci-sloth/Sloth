import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import type { AgentEvent } from '../shared/types.ts'
import { startOpenCode } from './opencode.ts'

/**
 * Como en T3 Code, el adaptador se prueba con lo que de verdad manda OpenCode: `opencode.grabacion.json` es un turno de
 * Big Pickle grabado de `opencode serve` 2.2.1 (crear un archivo con shell, leerlo y responder). El servidor es de
 * mentira: no baja OpenCode ni gasta nada.
 */
const GRABACION: { type: string; data: Record<string, any> }[] = JSON.parse(readFileSync(new URL('./opencode.grabacion.json', import.meta.url), 'utf8'))
const SESION = GRABACION[0].data.sessionID

function preparar(resume?: string, conCuenta = true, extra: { guardada?: Record<string, any>; catalogo?: Record<string, any>; interrupt?: (input: any) => unknown; model?: string; effort?: string } = {}) {
  const events: AgentEvent[] = []
  const pedidos: { metodo: string; input: any }[] = []
  const sesiones: string[] = []
  const salidas: unknown[] = []
  const oyentes = new Map<string, (e: any) => void>()
  const pedir = (metodo: string, respuesta: (input: any) => unknown = () => undefined) => async (input: any) => {
    pedidos.push({ metodo, input })
    return respuesta(input)
  }
  const client = {
    model: { list: pedir('model.list', () => ({ data: [{ providerID: 'opencode', id: 'big-pickle', limit: { context: 200000 }, ...extra.catalogo }] })) },
    session: {
      get: pedir('session.get', ({ sessionID }) => (sessionID === 'guardada' ? { id: 'guardada', ...extra.guardada } : Promise.reject(new Error('no existe')))),
      create: pedir('session.create', () => ({ id: SESION })),
      prompt: pedir('session.prompt'),
      interrupt: pedir('session.interrupt', extra.interrupt),
      switchModel: pedir('session.switchModel'),
      compact: pedir('session.compact'),
      instructions: { entry: { put: pedir('instructions.put') } },
      form: { cancel: pedir('form.cancel') }
    },
    mcp: { add: pedir('mcp.add'), remove: pedir('mcp.remove') },
    shell: { remove: pedir('shell.remove') },
    skill: { list: pedir('skill.list', () => ({ data: [{ id: 'video-explicativo' }] })) },
    permission: { reply: pedir('permission.reply') },
    credential: { list: pedir('credential.list', () => (conCuenta ? [{ id: 'cred-1', integrationID: 'opencode', label: 'yo@correo.com', active: true }] : [])) }
  }
  const servidor = { client, proc: { kill() {} }, oyentes, raiz: new Map(), usos: 1, cerrado: false } as any
  const run = startOpenCode(
    {
      cwd: process.cwd(), model: extra.model ?? 'opencode:opencode/big-pickle', effort: extra.effort ?? 'high', hilo: 'hilo-1', resume,
      onEvent: (e) => events.push(e), onProviderSession: (id) => sesiones.push(id), onExit: (c) => salidas.push(c)
    },
    async () => servidor
  )
  // Como `repartir`: lo de una sesión hija le llega al oyente del hilo.
  const oir = (e: { type: string; data: Record<string, any> }) => (oyentes.get(e.data.sessionID ?? e.data.form?.sessionID ?? SESION) ?? [...oyentes.values()][0])?.(e)
  return { run, events, pedidos, sesiones, salidas, oir, oyentes }
}

test('un turno grabado de OpenCode se ve como uno de Claude: herramientas, texto, tokens y fin', async () => {
  const h = preparar()
  h.run.send('Crea hola.txt', undefined, [])
  await setImmediate()
  await setImmediate()
  for (const e of GRABACION) h.oir(e)
  const herramientas = h.events.filter((e) => e.t === 'tool')
  assert.deepEqual(herramientas.map((e) => e.t === 'tool' && e.name), ['Bash', 'Read'])
  assert.equal((herramientas[0] as any).input.command, 'echo "hola desde opencode" > hola.txt')
  assert.equal((herramientas[1] as any).input.file_path, 'hola.txt')
  const salidas = h.events.filter((e) => e.t === 'tool_update' && e.done)
  assert.match((salidas[1] as any).output, /hola desde opencode/)
  const texto = h.events.filter((e) => e.t === 'text').map((e) => (e as any).delta).join('')
  assert.equal(texto, 'listo.')
  const fin = h.events.at(-1) as Extract<AgentEvent, { t: 'turn_end' }>
  assert.equal(fin.t, 'turn_end')
  assert.equal(fin.ok, true)
  // La suma de los tres pasos; el razonamiento cuenta como salida.
  assert.deepEqual(fin.tokens, { input: 7567 + 121 + 191, output: 48 + 44 + 39 + 4, cacheRead: 2688 + 10240 + 10240 })
  assert.equal(fin.costUsd, 0)
  assert.ok(h.events.some((e) => e.t === 'context' && e.max === 200000))
  // `turn_start` del mensaje lo da sessions.ts, no el adaptador.
  assert.equal(h.events.filter((e) => e.t === 'turn_start').length, 0)
})

test('el razonamiento que acaba con el texto ya empezado no repite el texto ni se mezcla con él', async () => {
  const h = preparar()
  h.run.send('Hola', undefined, [])
  await setImmediate()
  await setImmediate()
  const m = { sessionID: SESION, assistantMessageID: 'm1', ordinal: 0 }
  // El orden en que lo mandó OpenCode en un hilo de video: el texto empieza antes de que acabe el razonamiento.
  h.oir({ type: 'session.reasoning.delta', data: { ...m, delta: 'Pienso.' } })
  h.oir({ type: 'session.text.delta', data: { ...m, delta: 'Hola, ' } })
  h.oir({ type: 'session.reasoning.ended', data: { ...m, text: 'Pienso.' } })
  h.oir({ type: 'session.text.delta', data: { ...m, delta: 'listo.' } })
  h.oir({ type: 'session.text.ended', data: { ...m, text: 'Hola, listo.' } })
  const texto = h.events.filter((e) => e.t === 'text')
  assert.equal(texto.map((e) => (e as any).delta).join(''), 'Hola, listo.')
  const pensamiento = h.events.filter((e) => e.t === 'thinking')
  assert.equal(pensamiento.map((e) => (e as any).delta).join(''), 'Pienso.')
  assert.notEqual((texto[0] as any).id, (pensamiento[0] as any).id)
})

test('crea la sesión en la carpeta del hilo con su modelo, sus reglas y su navegador solo para él', async () => {
  const h = preparar()
  h.run.send('Hola', { name: 'video-explicativo' }, [])
  await setImmediate()
  await setImmediate()
  await setImmediate()
  const crear = h.pedidos.find((p) => p.metodo === 'session.create')!.input
  assert.deepEqual(crear.model, { providerID: 'opencode', id: 'big-pickle', variant: 'high' })
  assert.equal(crear.location.directory, process.cwd())
  assert.equal(crear.title, 'Sloth')
  // La última regla manda: las preguntas interactivas no, los MCP de otros hilos no, los suyos sí.
  assert.deepEqual(crear.permissions.slice(-3), [
    { action: 'question', resource: '*', effect: 'deny' },
    { action: 'sloth-*', resource: '*', effect: 'deny' },
    { action: 'sloth-hilo-1-*', resource: '*', effect: 'allow' }
  ])
  for (const add of h.pedidos.filter((p) => p.metodo === 'mcp.add')) assert.match(add.input.server, /^sloth-hilo-1-/)
  assert.deepEqual(h.sesiones, [SESION])
  const prompt = h.pedidos.find((p) => p.metodo === 'session.prompt')!.input
  assert.deepEqual(prompt.skills, [{ id: 'video-explicativo' }])
  assert.match(prompt.text, /^Usa la skill video-explicativo de Sloth, la de /)
  assert.equal(prompt.delivery, 'queue')
})

test('retoma la sesión guardada sin crear otra', async () => {
  const h = preparar('guardada')
  h.run.send('Sigue', undefined, [])
  await setImmediate()
  await setImmediate()
  assert.equal(h.pedidos.some((p) => p.metodo === 'session.create'), false)
  assert.deepEqual(h.sesiones, ['guardada'])
})

test('las herramientas del MCP del hilo se nombran como en Claude', async () => {
  const h = preparar()
  h.run.send('Abre la página', undefined, [])
  await setImmediate()
  await setImmediate()
  const base = { sessionID: SESION, assistantMessageID: 'm1' }
  h.oir({ type: 'session.tool.input.started', data: { ...base, id: 't1', name: 'sloth-hilo-1-playwright_browser_navigate' } })
  h.oir({ type: 'session.tool.called', data: { ...base, id: 't1', input: { url: 'https://example.com' } } })
  const tool = h.events.find((e) => e.t === 'tool') as any
  assert.equal(tool.name, 'mcp__playwright__browser_navigate')
})

test('detenerlo acaba el turno con «lo detuviste», y si se cae OpenCode el turno queda cortado', async () => {
  const h = preparar()
  h.run.send('Corre sleep 40', undefined, [])
  await setImmediate()
  await setImmediate()
  h.oir({ type: 'session.execution.started', data: { sessionID: SESION } })
  await h.run.interrupt()
  assert.ok(h.pedidos.some((p) => p.metodo === 'session.interrupt'))
  h.oir({ type: 'session.execution.interrupted', data: { sessionID: SESION, reason: 'user' } })
  assert.deepEqual((h.events.at(-1) as any).error, 'lo detuviste')

  h.run.send('Otra vez', undefined, [])
  await setImmediate()
  h.oir({ type: 'sloth.caida', data: { sessionID: SESION } })
  const fin = h.events.at(-1) as any
  assert.equal(fin.t, 'background')
  const corte = h.events.findLast((e) => e.t === 'turn_end') as any
  assert.equal(corte.caida, true)
  assert.deepEqual(h.salidas.at(-1), { error: 'Se cerró OpenCode.', turno: true })
})

test('un formulario que la interfaz no sabe contestar se cancela, y el turno sigue', async () => {
  const h = preparar()
  h.run.send('Busca en la web', undefined, [])
  await setImmediate()
  await setImmediate()
  h.oir({ type: 'form.created', data: { form: { id: 'f1', sessionID: SESION, title: 'Elige un buscador', fields: [] } } })
  await setImmediate()
  const cancelar = h.pedidos.find((p) => p.metodo === 'form.cancel')
  assert.equal(cancelar?.input.formID, 'f1')
})

test('un 429 del modelo gratis se dice como saturado, no como un error raro', async () => {
  const h = preparar()
  h.run.send('Hola', undefined, [])
  await setImmediate()
  await setImmediate()
  h.oir({ type: 'session.execution.failed', data: { sessionID: SESION, error: { type: 'api', status: 429, message: 'Too Many Requests' } } })
  assert.match((h.events.at(-1) as any).error, /modelo gratis llegó a su límite/)
})

test('si se acabó el uso gratis, lo dice así y no como un modelo saturado', async () => {
  const h = preparar()
  h.run.send('Hola', undefined, [])
  await setImmediate()
  await setImmediate()
  h.oir({ type: 'session.execution.failed', data: { sessionID: SESION, error: { type: 'api', status: 429, message: 'Free usage limit reached. Free models work in OpenCode (https://opencode.ai); subscribe to OpenCode Go to keep going: https://opencode.ai/go' } } })
  assert.match((h.events.at(-1) as any).error, /Se acabó tu uso gratis de OpenCode/)
})

test('sin cuenta de OpenCode no se manda nada: el turno acaba pidiendo conectarla', async () => {
  const h = preparar(undefined, false)
  h.run.send('Hola', undefined, [])
  for (let i = 0; i < 5; i++) await setImmediate()
  assert.equal(h.pedidos.some((p) => p.metodo === 'session.prompt'), false)
  const fin = h.events.at(-1) as Extract<AgentEvent, { t: 'turn_end' }>
  assert.equal(fin.t, 'turn_end')
  assert.match(fin.error ?? '', /^Conecta tu cuenta de OpenCode/)
})

const HIJA = 'ses_hija'
/** Un subagente de fondo, con la forma en que lo manda OpenCode 2 (transcripción `opencode2_background` de T3 Code). */
function lanzarSubagente(h: ReturnType<typeof preparar>) {
  const fila = { sessionID: SESION, assistantMessageID: 'm1', id: 'call-sub' }
  h.oir({ type: 'session.tool.input.started', data: { ...fila, name: 'subagent' } })
  h.oir({ type: 'session.tool.called', data: { ...fila, input: { agent: 'general', description: 'Buscar el material', prompt: 'Busca', background: true } } })
  h.oir({ type: 'session.created', data: { sessionID: HIJA, parentID: SESION, title: 'Buscar el material' } })
  h.oir({ type: 'session.tool.progress', data: { ...fila, metadata: { sessionID: HIJA, status: 'running' } } })
  h.oir({ type: 'session.tool.success', data: { ...fila, content: [{ type: 'text', text: 'The subagent is working in the background.' }], metadata: { sessionID: HIJA, status: 'running', truncated: false } } })
  return `${SESION}:call-sub`
}
const informe = (metadata: Record<string, unknown>, sessionID = SESION) =>
  ({ type: 'session.inbox.enqueued', data: { sessionID, inboxID: 'msg_informe', item: { type: 'synthetic', payload: { text: '<informe/>', metadata }, delivery: 'steer' } } })
const fondo = (h: ReturnType<typeof preparar>) => (h.events.findLast((e) => e.t === 'background') as any)?.tasks
const estados = (h: ReturnType<typeof preparar>) => h.events.filter((e) => e.t === 'subagent').map((e) => (e as any).status)

async function empezar(h: ReturnType<typeof preparar>) {
  h.run.send('Haz el video', undefined, [])
  await setImmediate()
  await setImmediate()
  h.oir({ type: 'session.execution.started', data: { sessionID: SESION } })
}

test('un subagente de fondo sigue trabajando tras el tool.success de su herramienta, y acaba con su informe', async () => {
  const h = preparar()
  await empezar(h)
  const fila = lanzarSubagente(h)
  // La herramienta volvió, pero el subagente sigue: no se da por terminado ni se suelta el segundo plano.
  assert.deepEqual(estados(h), ['running'])
  assert.deepEqual(fondo(h), ['Buscar el material'])
  h.oir({ type: 'session.execution.succeeded', data: { sessionID: SESION } })
  assert.equal(h.events.at(-1)?.t, 'turn_end')
  // Lo que hace el subagente con el turno ya cerrado sigue colgando de su fila, no mezclado con el agente principal.
  h.oir({ type: 'session.text.delta', data: { sessionID: HIJA, assistantMessageID: 'h1', ordinal: 0, delta: 'Encontré tres.' } })
  assert.equal((h.events.at(-1) as any).parent, fila)
  h.oir(informe({ source: 'subagent', childID: HIJA, state: 'completed' }))
  assert.deepEqual(estados(h), ['running', 'completed'])
  assert.deepEqual(fondo(h), [])
  // Con el informe, OpenCode abre él solo el turno que lo lee.
  h.oir({ type: 'session.execution.started', data: { sessionID: SESION } })
  assert.equal(h.events.at(-1)?.t, 'turn_start')
})

test('un subagente que no va de fondo acaba con su herramienta, y lo que mande después su sesión no se mezcla en el hilo', async () => {
  const h = preparar()
  await empezar(h)
  const fila = { sessionID: SESION, assistantMessageID: 'm1', id: 'call-sub' }
  h.oir({ type: 'session.tool.input.started', data: { ...fila, name: 'subagent' } })
  h.oir({ type: 'session.tool.called', data: { ...fila, input: { description: 'Revisar' } } })
  h.oir({ type: 'session.created', data: { sessionID: HIJA, parentID: SESION, title: 'Revisar' } })
  h.oir({ type: 'session.tool.success', data: { ...fila, content: [{ type: 'text', text: 'Listo' }], metadata: { sessionID: HIJA, truncated: false } } })
  assert.deepEqual(estados(h), ['running', 'completed'])
  const antes = h.events.length
  // Lo despierta el informe de algo que él dejó de fondo: ya entregó, y eso no es del agente principal.
  h.oir({ type: 'session.text.delta', data: { sessionID: HIJA, assistantMessageID: 'h2', ordinal: 0, delta: 'Ya acabó mi comando.' } })
  assert.equal(h.events.length, antes)
})

test('un comando de fondo queda en segundo plano hasta su informe, y uno que sale con error se marca fallido', async () => {
  const h = preparar()
  await empezar(h)
  const fila = { sessionID: SESION, assistantMessageID: 'm1', id: 'call-sh' }
  h.oir({ type: 'session.tool.input.started', data: { ...fila, name: 'shell' } })
  h.oir({ type: 'session.tool.called', data: { ...fila, input: { command: 'npm run render' } } })
  h.oir({ type: 'session.tool.progress', data: { ...fila, metadata: { shellID: 'sh_1' } } })
  h.oir({ type: 'session.tool.success', data: { ...fila, content: [{ type: 'text', text: 'Sigue de fondo' }], metadata: { shellID: 'sh_1', status: 'running' } } })
  assert.deepEqual(fondo(h), ['npm run render'])
  h.oir(informe({ source: 'shell', shellID: 'sh_1', state: 'completed' }))
  assert.deepEqual(fondo(h), [])

  const otra = { ...fila, id: 'call-mal' }
  h.oir({ type: 'session.tool.input.started', data: { ...otra, name: 'shell' } })
  h.oir({ type: 'session.tool.called', data: { ...otra, input: { command: 'npm test' } } })
  h.oir({ type: 'session.tool.success', data: { ...otra, content: [{ type: 'text', text: '1 failed' }], metadata: { status: 'completed', truncated: false, exit: 1 } } })
  const fin = h.events.findLast((e) => e.t === 'tool_update') as any
  assert.equal(fin.error, true)
  assert.equal(fin.output, '1 failed')
})

test('detener con el hilo quieto para lo de fondo, y el turno que abre su informe no se deja correr', async () => {
  const h = preparar()
  await empezar(h)
  lanzarSubagente(h)
  const fila = { sessionID: SESION, assistantMessageID: 'm1', id: 'call-sh' }
  h.oir({ type: 'session.tool.input.started', data: { ...fila, name: 'shell' } })
  h.oir({ type: 'session.tool.called', data: { ...fila, input: { command: 'sleep 600' } } })
  h.oir({ type: 'session.tool.success', data: { ...fila, content: [{ type: 'text', text: '' }], metadata: { shellID: 'sh_2' } } })
  h.oir({ type: 'session.execution.succeeded', data: { sessionID: SESION } })
  await h.run.interrupt()
  assert.deepEqual(h.pedidos.filter((p) => p.metodo === 'session.interrupt').map((p) => p.input.sessionID), [HIJA])
  assert.equal(h.pedidos.find((p) => p.metodo === 'shell.remove')?.input.id, 'sh_2')
  assert.deepEqual(estados(h), ['running', 'stopped'])
  assert.deepEqual(fondo(h), [])
  const antes = h.events.length
  // OpenCode informa de lo que se paró y despierta al agente: ese turno se corta sin enseñarse.
  h.oir(informe({ source: 'subagent', childID: HIJA, state: 'cancelled' }))
  h.oir({ type: 'session.execution.started', data: { sessionID: SESION } })
  h.oir({ type: 'session.text.delta', data: { sessionID: SESION, assistantMessageID: 'm9', ordinal: 0, delta: 'Veo que se canceló…' } })
  h.oir({ type: 'session.execution.interrupted', data: { sessionID: SESION, reason: 'user' } })
  assert.equal(h.events.length, antes)
  assert.deepEqual(h.pedidos.filter((p) => p.metodo === 'session.interrupt').map((p) => p.input.sessionID), [HIJA, SESION])
  // El siguiente turno ya se ve.
  h.oir({ type: 'session.execution.started', data: { sessionID: SESION } })
  assert.equal(h.events.at(-1)?.t, 'turn_start')
})

test('si OpenCode no contesta a «Detener», a los 10 s el turno se da por detenido y el hilo no se queda trabajando', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const h = preparar(undefined, true, { interrupt: () => new Promise(() => {}) })
  await empezar(h)
  const parado = h.run.interrupt()
  for (let i = 0; i < 5; i++) await setImmediate()
  assert.notEqual(h.events.at(-1)?.t, 'turn_end')
  t.mock.timers.tick(10_000)
  await parado
  const fin = h.events.at(-1) as Extract<AgentEvent, { t: 'turn_end' }>
  assert.equal(fin.t, 'turn_end')
  assert.equal(fin.error, 'lo detuviste')
})

test('al retomar un hilo con otro modelo u otro esfuerzo, se lo cambia a la sesión guardada', async () => {
  const otro = preparar('guardada', true, { guardada: { model: { providerID: 'opencode', id: 'otro-modelo', variant: 'high' } } })
  otro.run.send('Sigue', undefined, [])
  for (let i = 0; i < 4; i++) await setImmediate()
  assert.deepEqual(otro.pedidos.find((p) => p.metodo === 'session.switchModel')?.input, { sessionID: 'guardada', model: { providerID: 'opencode', id: 'big-pickle', variant: 'high' } })

  const igual = preparar('guardada', true, { guardada: { model: { providerID: 'opencode', id: 'big-pickle', variant: 'high' } } })
  igual.run.send('Sigue', undefined, [])
  for (let i = 0; i < 4; i++) await setImmediate()
  assert.equal(igual.pedidos.some((p) => p.metodo === 'session.switchModel'), false)
})

test('un esfuerzo que el modelo no lista no se manda: OpenCode rechazaría el turno', async () => {
  const h = preparar(undefined, true, { catalogo: { variants: [{ id: 'low' }] } })
  h.run.send('Hola', undefined, [])
  for (let i = 0; i < 3; i++) await setImmediate()
  assert.deepEqual(h.pedidos.find((p) => p.metodo === 'session.create')!.input.model, { providerID: 'opencode', id: 'big-pickle' })
})

test('los errores se leen por su tipo: sin saldo no es un modelo gratis saturado, y «<none>» se dice con palabras', async () => {
  const fallo = async (error: Record<string, unknown>, catalogo?: Record<string, any>) => {
    const h = preparar(undefined, true, { catalogo })
    h.run.send('Hola', undefined, [])
    for (let i = 0; i < 3; i++) await setImmediate()
    h.oir({ type: 'session.execution.failed', data: { sessionID: SESION, error } })
    return (h.events.at(-1) as any).error as string
  }
  const dePago = { cost: [{ input: 3, output: 15 }] }
  assert.match(await fallo({ type: 'provider.quota', status: 402, message: 'Insufficient balance' }, dePago), /no tiene saldo/)
  assert.match(await fallo({ type: 'provider.rate-limit', message: 'slow down' }, dePago), /^El modelo llegó a su límite/)
  assert.match(await fallo({ type: 'provider.rate-limit', message: 'slow down' }), /modelo gratis llegó a su límite/)
  assert.match(await fallo({ type: 'provider.free-limit', message: 'limit' }), /Se acabó tu uso gratis de OpenCode/)
  assert.equal(await fallo({ type: 'provider.unknown', status: 503, message: '<none>' }), 'El proveedor del modelo falló (HTTP 503).')
})

test('apply_patch se dibuja como una edición, con el archivo de la cabecera del parche', async () => {
  const h = preparar()
  await empezar(h)
  const fila = { sessionID: SESION, assistantMessageID: 'm1', id: 'call-parche' }
  h.oir({ type: 'session.tool.input.started', data: { ...fila, name: 'apply_patch' } })
  h.oir({ type: 'session.tool.called', data: { ...fila, input: { patchText: '*** Begin Patch\n*** Update File: src/escenas.tsx\n@@\n-a\n+b\n*** End Patch' } } })
  const tool = h.events.findLast((e) => e.t === 'tool') as any
  assert.equal(tool.name, 'Edit')
  assert.equal(tool.input.file_path, 'src/escenas.tsx')
})
