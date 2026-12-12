import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import type { AgentEvent } from '../shared/types.ts'
import { DatabaseSync } from 'node:sqlite'
import { finCortado, startAcp, tipoDeImagen, type SaborAcp } from './acp.ts'
import { esperaDespierta as plazoDespierto } from './silencio.ts'
import { elegirCuenta, enPalabras, errorAntigravity, grupoDe, planDe, renuevaEn, sesionCaida } from './antigravity.ts'
import { clasificar, duracionGo, falloDelTurno, ultimoPaso } from './antigravity-registro.ts'
import { errorGemini } from './gemini.ts'

/**
 * El cliente ACP (Grok, Antigravity, Gemini) contra un agente de mentira que contesta como Grok 1.0.70 (el `initialize`, las
 * opciones de la sesión y el uso de `_meta.usage`, vistos en vivo y en las grabaciones de T3 Code). Sin red ni cuenta.
 */
const AGENTE = `
let resto = ''
const decir = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n')
const pedidos = []
let turno
process.stdin.on('data', (d) => {
  resto += d
  let i
  while ((i = resto.indexOf('\\n')) >= 0) {
    const m = JSON.parse(resto.slice(0, i))
    resto = resto.slice(i + 1)
    // La respuesta de Sloth al permiso: con ella acaba el turno.
    if (m.id === 900 && !m.method) {
      pedidos.push('permiso ' + m.result.outcome.optionId)
      const u = (update) => decir({ method: 'session/update', params: { sessionId: 's1', update } })
      u({ sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed', content: [{ type: 'content', content: { type: 'text', text: 'hola' } }] })
      u({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: ' listo: ' + pedidos.join(',') } })
      decir({ id: turno, result: { stopReason: 'end_turn', _meta: { usage: { inputTokens: 1000, cachedReadTokens: 600, cacheCreationTokens: 100, outputTokens: 50, costUsdTicks: 25000000 } } } })
      // Acaba una tarea de fondo y Grok se despierta solo.
      if (process.env.DE_FONDO) setTimeout(() => {
        u({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'ya acabó' } })
        if (process.env.DE_FONDO !== 'mudo') decir({ method: '_x.ai/session_notification', params: { sessionId: 's1', update: { sessionUpdate: 'turn_completed', prompt_id: 'task-completed-1', stop_reason: 'end_turn', usage: { inputTokens: 10, outputTokens: 5, costUsdTicks: 10000000 } } } })
      }, 30)
      continue
    }
    pedidos.push(m.method)
    if (m.method === 'initialize') decir({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true }, authMethods: [{ id: 'grok.com' }] } })
    if (m.method === 'session/new') {
      if (process.env.SIN_CUENTA) decir({ id: m.id, error: { code: -32000, message: 'Authentication required' } })
      else decir({ id: m.id, result: { sessionId: 's1', models: { availableModels: [{ modelId: 'grok-4.6', _meta: { totalContextTokens: 500000 } }] }, configOptions: [
        { id: 'model', category: 'model', type: 'select', currentValue: 'grok-4.5', options: [{ value: 'grok-4.6' }, { value: 'grok-4.5' }] },
        { id: 'reasoning_effort', category: 'thought_level', type: 'select', currentValue: 'high', options: [{ value: 'high' }, { value: 'low' }] }
      ] } })
    }
    if (m.method === 'session/set_config_option') decir({ id: m.id, result: {} })
    if (m.method === 'session/prompt') {
      turno = m.id
      const texto = m.params.prompt[0].text
      const u = (update) => decir({ method: 'session/update', params: { sessionId: 's1', update } })
      u({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'pienso' } })
      u({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: texto.includes('<sloth>') ? 'con instrucciones' : 'sin instrucciones' } })
      u({ sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Run echo', kind: 'execute', status: 'pending', rawInput: { command: 'echo hola' } })
      decir({ id: 900, method: 'session/request_permission', params: { sessionId: 's1', options: [{ optionId: 'always-allow', kind: 'allow_always' }, { optionId: 'allow-once', kind: 'allow_once' }] } })
    }
  }
})
`

const SCRIPT = join(mkdtempSync(join(tmpdir(), 'sloth-acp-')), 'agente.mjs')
writeFileSync(SCRIPT, AGENTE)

function correr(env: Record<string, string> = {}) {
  const events: AgentEvent[] = []
  const sesiones: string[] = []
  const sabor: SaborAcp = {
    nombre: 'Grok',
    prefijo: 'grok',
    lanzar: () => ({ command: process.execPath, args: [SCRIPT], env: { ...process.env, ...env } }),
    sinCuenta: 'Conecta tu cuenta de Grok en Opciones.',
    silencio: 150
  }
  let fin!: () => void
  const listo = new Promise<void>((ok) => (fin = ok))
  const run = startAcp(sabor, {
    cwd: tmpdir(),
    model: 'grok:grok-4.6',
    effort: 'low',
    onEvent(e) {
      events.push(e)
      if (e.t === 'turn_end') fin()
    },
    onProviderSession: (id) => sesiones.push(id)
  })
  return { run, events, listo, sesiones }
}

test('ACP: un turno elige el modelo y el esfuerzo, acepta el permiso una vez y cuenta tokens y dólares', async () => {
  const { run, events, listo, sesiones } = correr()
  run.send('hola')
  await listo
  run.close()
  const texto = events.flatMap((e) => (e.t === 'text' ? [e.delta] : [])).join('')
  assert.match(texto, /^con instrucciones listo: /)
  // El modelo y el esfuerzo, por las opciones de la sesión, antes del mensaje; el permiso, una vez (`allow-once`): el de
  // «siempre» lo guardaría Grok en el proyecto.
  assert.match(texto, /initialize,session\/new,session\/set_config_option,session\/set_config_option,session\/prompt,permiso allow-once$/)
  assert.deepEqual(sesiones, ['s1'])
  assert.ok(events.some((e) => e.t === 'thinking' && e.delta === 'pienso'))
  assert.deepEqual(
    events.filter((e) => e.t === 'tool' || e.t === 'tool_update'),
    [
      { t: 'tool', id: 't1', name: 'Bash', input: { command: 'echo hola', description: 'Run echo' } },
      { t: 'tool_update', id: 't1', done: true, error: false, output: 'hola' }
    ]
  )
  const fin = events.find((e) => e.t === 'turn_end')
  assert.deepEqual(fin && fin.t === 'turn_end' && { ok: fin.ok, tokens: fin.tokens, costUsd: fin.costUsd }, { ok: true, tokens: { input: 400, output: 50, cacheRead: 600 }, costUsd: 0.0025 })
})

test('ACP: lo que escribe un proceso nuevo del mismo hilo (al retomarlo) no lleva el id de lo de antes', async () => {
  const ids: string[] = []
  for (let i = 0; i < 2; i++) {
    const { run, events, listo } = correr()
    run.send('hola')
    await listo
    run.close()
    const primero = events.find((e) => e.t === 'text')
    if (primero?.t === 'text') ids.push(primero.id)
  }
  // Si se repitiera, la interfaz pegaría el texto del segundo al primer mensaje del hilo.
  assert.equal(ids.length, 2)
  assert.notEqual(ids[0], ids[1])
})

test('ACP: el turno que Grok abre solo al acabar una tarea de fondo se cierra, con su costo', async () => {
  const { run, events, listo } = correr({ DE_FONDO: '1' })
  run.send('hola')
  await listo
  while (events.filter((e) => e.t === 'turn_end').length < 2) await new Promise((ok) => setTimeout(ok, 10))
  run.close()
  const fin = events.filter((e) => e.t === 'turn_end').at(-1)
  assert.deepEqual(fin && fin.t === 'turn_end' && { ok: fin.ok, tokens: fin.tokens, costUsd: fin.costUsd }, { ok: true, tokens: { input: 10, output: 5, cacheRead: 0 }, costUsd: 0.001 })
  assert.equal(events.filter((e) => e.t === 'turn_start').length, 1)
})

test('ACP: un turno que el agente abrió solo y nadie cierra acaba tras el silencio', async () => {
  const { run, events, listo } = correr({ DE_FONDO: 'mudo' })
  run.send('hola')
  await listo
  while (events.filter((e) => e.t === 'turn_end').length < 2) await new Promise((ok) => setTimeout(ok, 10))
  run.close()
  const fin = events.filter((e) => e.t === 'turn_end').at(-1)
  assert.deepEqual(fin && fin.t === 'turn_end' && { ok: fin.ok, error: fin.error }, { ok: true, error: undefined })
})

/** Uno que lleva varias sesiones a la vez y dice en cada respuesta su proceso, cuántas veces arrancó y de qué sesión es. */
const VARIAS = `
let resto = '', inicios = 0, sesiones = 0
const decir = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n')
process.stdin.on('data', (d) => {
  resto += d
  let i
  while ((i = resto.indexOf('\\n')) >= 0) {
    const m = JSON.parse(resto.slice(0, i))
    resto = resto.slice(i + 1)
    if (m.method === 'initialize') (inicios++, decir({ id: m.id, result: { protocolVersion: 1 } }))
    else if (m.method === 'session/new') decir({ id: m.id, result: { sessionId: 's' + ++sesiones } })
    else if (m.method === 'session/prompt') {
      const s = m.params.sessionId
      setTimeout(() => {
        decir({ method: 'session/update', params: { sessionId: s, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: process.pid + ' ' + inicios + ' ' + s } } } })
        decir({ id: m.id, result: { stopReason: 'end_turn' } })
      }, 50)
    } else if (m.id !== undefined && m.method) decir({ id: m.id, result: {} })
  }
})
`
const SCRIPT_VARIAS = join(dirname(SCRIPT), 'varias.mjs')
writeFileSync(SCRIPT_VARIAS, VARIAS)

test('ACP compartido: dos hilos a la vez van en un solo proceso, cada uno con su sesión y su texto', async () => {
  const sabor: SaborAcp = {
    nombre: 'Antigravity',
    prefijo: 'antigravity',
    lanzar: () => ({ command: process.execPath, args: [SCRIPT_VARIAS], env: process.env }),
    sinCuenta: 'Conecta tu cuenta.',
    compartido: true,
    arranque: { dura: () => 1000, medido: (ms) => medidos.push(ms) }
  }
  const medidos: number[] = []
  const hilo = () => {
    let texto = ''
    const barra: boolean[] = []
    let fin!: () => void
    const listo = new Promise<void>((ok) => (fin = ok))
    const run = startAcp(sabor, {
      cwd: tmpdir(),
      model: 'antigravity:x',
      onEvent(e) {
        if (e.t === 'text') texto += e.delta
        if (e.t === 'arranque') barra.push(!!e.listo)
        if (e.t === 'turn_end') fin()
      },
      onProviderSession() {}
    })
    run.send('hola')
    return { run, listo, texto: () => texto, barra }
  }
  const [a, b] = [hilo(), hilo()]
  await Promise.all([a.listo, b.listo])
  const [pidA, iniciosA, sesionA] = a.texto().split(' ')
  const [pidB, iniciosB, sesionB] = b.texto().split(' ')
  assert.equal(pidA, pidB)
  assert.deepEqual([iniciosA, iniciosB], ['1', '1'])
  assert.deepEqual([sesionA, sesionB].sort(), ['s1', 's2'])
  // Los dos esperaron a que arrancara, con su barra.
  assert.deepEqual([a.barra, b.barra], [[false, true], [false, true]])
  assert.equal(medidos.length, 2)
  // Cerrados los dos, el proceso se queda para el siguiente hilo.
  a.run.close()
  b.run.close()
  const c = hilo()
  await c.listo
  assert.equal(c.texto().split(' ')[0], pidA)
  assert.equal(c.texto().split(' ')[2], 's3')
  assert.deepEqual(c.barra, [])
  c.run.close()
  process.kill(Number(pidA))
})

test('ACP compartido con varias cuentas: un proceso por cuenta, y cada hilo vuelve al de la suya', async () => {
  const lanzadas: (string | undefined)[] = []
  const sabor: SaborAcp = {
    nombre: 'Antigravity',
    prefijo: 'antigravity',
    cuenta: (opts) => (opts.model.endsWith('-a') ? 'A' : 'B'),
    lanzar: (_opts, cuenta) => (lanzadas.push(cuenta), { command: process.execPath, args: [SCRIPT_VARIAS], env: process.env }),
    sinCuenta: 'Conecta tu cuenta.',
    compartido: true
  }
  const hilo = (model: string) => {
    let texto = ''
    let fin!: () => void
    const listo = new Promise<void>((ok) => (fin = ok))
    const run = startAcp(sabor, { cwd: tmpdir(), model, onEvent: (e) => (e.t === 'text' && (texto += e.delta), e.t === 'turn_end' && fin()), onProviderSession() {} })
    run.send('hola')
    return { run, listo, pid: () => texto.split(' ')[0] }
  }
  const [a, b] = [hilo('antigravity:x-a'), hilo('antigravity:x-b')]
  await Promise.all([a.listo, b.listo])
  assert.notEqual(a.pid(), b.pid())
  const otraA = hilo('antigravity:y-a')
  await otraA.listo
  assert.equal(otraA.pid(), a.pid())
  assert.deepEqual(lanzadas.sort(), ['A', 'B'])
  for (const h of [a, b, otraA]) h.run.close()
  for (const pid of new Set([a.pid(), b.pid()])) process.kill(Number(pid))
})

/** Uno que contesta como Gemini CLI 0.66.0: modo y modelo fuera de `configOptions`, y el uso en `result.usage`. */
const COMO_GEMINI = `
let resto = ''
const decir = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n')
const u = (update) => decir({ method: 'session/update', params: { sessionId: 'g1', update } })
const pedidos = []
process.stdin.on('data', (d) => {
  resto += d
  let i
  while ((i = resto.indexOf('\\n')) >= 0) {
    const m = JSON.parse(resto.slice(0, i))
    resto = resto.slice(i + 1)
    pedidos.push(m.method)
    if (m.method === 'session/new') decir({ id: m.id, result: { sessionId: 'g1', modes: { currentModeId: 'default', availableModes: [{ id: 'default' }, { id: 'yolo' }] }, models: { availableModels: [{ modelId: 'auto' }] } } })
    else if (m.method === 'session/set_mode') {
      u({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '[MODE_UPDATE] yolo' } })
      decir({ id: m.id, result: {} })
    } else if (m.method === 'session/prompt') {
      if (process.env.LLAVE_MALA) decir({ id: m.id, error: { code: 400, message: 'API key not valid. Please pass a valid API key.' } })
      else {
        u({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: pedidos.join(',') } })
        decir({ id: m.id, result: { stopReason: 'end_turn', usage: { inputTokens: 1000, cachedReadTokens: 600, outputTokens: 20, thoughtTokens: 30 } } })
      }
    } else if (m.method === 'authenticate') decir({ id: m.id, result: process.env.PLAN ? { _meta: { antigravity: { tier: JSON.parse(process.env.PLAN) } } } : {} })
    else if (m.id !== undefined) decir({ id: m.id, result: {} })
  }
})
`
const SCRIPT_GEMINI = join(dirname(SCRIPT), 'gemini.mjs')
writeFileSync(SCRIPT_GEMINI, COMO_GEMINI)

function correrGemini(env: Record<string, string> = {}, otro: Partial<SaborAcp> = {}) {
  const events: AgentEvent[] = []
  const sabor: SaborAcp = {
    nombre: 'Gemini',
    prefijo: 'gemini',
    lanzar: () => ({ command: process.execPath, args: [SCRIPT_GEMINI], env: { ...process.env, ...env } }),
    autenticar: 'gemini-api-key',
    modo: 'yolo',
    sinCompactar: true,
    sinCuenta: 'Pega tu llave.',
    traducir: errorGemini,
    ...otro
  }
  let fin!: () => void
  const listo = new Promise<void>((ok) => (fin = ok))
  const run = startAcp(sabor, {
    cwd: tmpdir(),
    model: 'gemini:auto',
    onEvent(e) {
      events.push(e)
      if (e.t === 'turn_end') fin()
    },
    onProviderSession() {}
  })
  return { run, events, listo }
}

test('ACP como Gemini: el modo va con set_mode sin abrir un turno, y cuenta como salida lo que piensa', async () => {
  const { run, events, listo } = correrGemini()
  run.send('hola')
  await listo
  run.close()
  assert.deepEqual(events.flatMap((e) => (e.t === 'text' ? [e.delta] : [])), ['initialize,authenticate,session/new,session/set_mode,session/set_model,session/prompt'])
  assert.equal(events.filter((e) => e.t === 'turn_end').length, 1)
  const fin = events.find((e) => e.t === 'turn_end')
  assert.deepEqual(fin && fin.t === 'turn_end' && { ok: fin.ok, tokens: fin.tokens }, { ok: true, tokens: { input: 400, output: 50, cacheRead: 600 } })
  assert.equal(run.compact, undefined)
})

test('ACP como Gemini: una llave que Google rechaza acaba el turno en palabras de Sloth', async () => {
  const { run, events, listo } = correrGemini({ LLAVE_MALA: '1' })
  run.send('hola')
  await listo
  run.close()
  const fin = events.find((e) => e.t === 'turn_end')
  assert.deepEqual(fin && fin.t === 'turn_end' && { ok: fin.ok, error: fin.error }, { ok: false, error: 'Google no aceptó tu llave de Gemini. Cámbiala en Opciones.' })
})

test('Gemini: el límite de la llave se dice en palabras de Sloth, y lo demás no se toca', () => {
  assert.match(errorGemini('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED"}}') ?? '', /límite de tu llave/)
  assert.equal(errorGemini('otro fallo'), undefined)
})

/** Uno como Antigravity: el error del modelo es un texto con `end_turn`, y la sesión que lo dio puede no contestar más. */
const COLGADO = `
let resto = '', prompts = 0
const decir = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n')
process.stdin.on('data', (d) => {
  resto += d
  let i
  while ((i = resto.indexOf('\\n')) >= 0) {
    const m = JSON.parse(resto.slice(0, i))
    resto = resto.slice(i + 1)
    if (m.method === 'initialize') decir({ id: m.id, result: { protocolVersion: 1 } })
    else if (m.method === 'session/new') decir({ id: m.id, result: { sessionId: 's1' } })
    else if (m.method === 'session/prompt') {
      if (++prompts > 1 || process.env.MODO === 'mudo') continue
      const u = (update) => decir({ method: 'session/update', params: { sessionId: 's1', update } })
      u({ sessionUpdate: 'usage_update', used: 100, size: 1000 })
      u({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: process.env.MODO === 'bien' ? 'Sobre tu error: The input token count exceeds the maximum.' : 'Requested token count exceeds the model\\'s maximum context length of 131072 tokens.' } })
      setTimeout(() => decir({ id: m.id, result: { stopReason: 'end_turn' } }), 30)
    } else if (m.id !== undefined && m.method) decir({ id: m.id, result: {} })
  }
})
`
const SCRIPT_COLGADO = join(dirname(SCRIPT), 'colgado.mjs')
writeFileSync(SCRIPT_COLGADO, COLGADO)

function colgado(modo: string, sabor: Partial<SaborAcp> = {}) {
  const events: AgentEvent[] = []
  let fin!: () => void
  const listo = new Promise<void>((ok) => (fin = ok))
  const run = startAcp({
    nombre: 'Antigravity',
    prefijo: 'antigravity',
    lanzar: () => ({ command: process.execPath, args: [SCRIPT_COLGADO], env: { ...process.env, MODO: modo } }),
    sinCuenta: 'Conecta tu cuenta.',
    errorDe: errorAntigravity,
    contextoOpaco: true,
    ...sabor
  }, {
    cwd: tmpdir(),
    model: 'antigravity:x',
    onEvent(e) {
      events.push(e)
      if (e.t === 'turn_end') fin()
    },
    onProviderSession() {}
  })
  const finDe = () => events.find((e): e is Extract<AgentEvent, { t: 'turn_end' }> => e.t === 'turn_end')
  return { run, events, listo, finDe }
}

test('ACP: el desborde que llega como texto cierra el turno con relevo, y lo que escribiste no va a esa sesión', async () => {
  const { run, events, listo, finDe } = colgado('error')
  run.send('hola')
  while (!events.some((e) => e.t === 'text')) await new Promise((ok) => setTimeout(ok, 1))
  run.steer('otro mensaje')
  await listo
  await new Promise((ok) => setTimeout(ok, 30))
  run.close()
  assert.deepEqual([finDe()?.ok, finDe()?.relevo, finDe()?.caida], [false, 'sigue', true])
  assert.equal(events.filter((e) => e.t === 'turn_end').length, 1)
  // El anillo de Antigravity no se presenta: se queda muy por debajo de lo que manda de verdad.
  assert.ok(!events.some((e) => e.t === 'context'))
})

test('ACP: el error del turno sabe con qué modelo y con qué cuenta pasó', async () => {
  const vistos: unknown[] = []
  const { run, listo } = colgado('error', { cuenta: () => 'A', marcar: (sesion) => `antes de ${sesion}`, errorDe: (texto, de) => (vistos.push(de), errorAntigravity(texto)) })
  run.send('hola')
  await listo
  run.close()
  // Con la sesión y la marca de antes del turno: Antigravity lee de ahí en adelante su registro.
  assert.deepEqual(vistos, [{ modelo: 'x', cuenta: 'A', sesion: 's1', marca: 'antes de s1' }])
})

test('ACP: un texto que solo habla de tokens no es un error', async () => {
  const { run, listo, finDe } = colgado('bien')
  run.send('hola')
  await listo
  run.close()
  assert.equal(finDe()?.ok, true)
})

test('ACP: si se calla, el turno acaba con relevo en vez de esperar para siempre', async () => {
  const { run, listo, finDe } = colgado('mudo', { mudo: { sin: 40, con: 1000 } })
  run.send('hola')
  await listo
  run.close()
  assert.deepEqual([finDe()?.ok, finDe()?.error, finDe()?.relevo], [false, 'Antigravity dejó de contestar.', 'sigue'])
})

/** Uno que no contesta el primer `session/prompt` hasta que le llega el segundo, y entonces contesta los dos. */
const TARDE = `
let resto = '', primero
const decir = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n')
const u = (update) => decir({ method: 'session/update', params: { sessionId: 's1', update } })
process.stdin.on('data', (d) => {
  resto += d
  let i
  while ((i = resto.indexOf('\\n')) >= 0) {
    const m = JSON.parse(resto.slice(0, i))
    resto = resto.slice(i + 1)
    if (m.method === 'initialize') decir({ id: m.id, result: { protocolVersion: 1 } })
    else if (m.method === 'session/new') decir({ id: m.id, result: { sessionId: 's1' } })
    else if (m.method === 'session/prompt' && primero === undefined) primero = m.id
    else if (m.method === 'session/prompt') {
      decir({ id: primero, result: { stopReason: 'cancelled' } })
      setTimeout(() => u({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'uno' } }), 20)
      setTimeout(() => {
        u({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'fin' } })
        decir({ id: m.id, result: { stopReason: 'end_turn' } })
      }, 200)
    } else if (m.id !== undefined && m.method) decir({ id: m.id, result: {} })
  }
})
`
const SCRIPT_TARDE = join(dirname(SCRIPT), 'tarde.mjs')
writeFileSync(SCRIPT_TARDE, TARDE)

test('ACP: la respuesta tardía del turno que se dio por perdido no cierra a medias el turno siguiente', async () => {
  const events: AgentEvent[] = []
  const run = startAcp({
    nombre: 'Antigravity',
    prefijo: 'antigravity',
    lanzar: () => ({ command: process.execPath, args: [SCRIPT_TARDE], env: process.env }),
    sinCuenta: 'Conecta tu cuenta.',
    mudo: { sin: 400, con: 1000 },
    silencio: 60
  }, { cwd: tmpdir(), model: 'antigravity:x', onEvent: (e) => events.push(e), onProviderSession() {} })
  const fines = () => events.filter((e) => e.t === 'turn_end').length
  run.send('hola')
  while (fines() < 1) await new Promise((ok) => setTimeout(ok, 5))
  run.send('otra vez')
  while (fines() < 2) await new Promise((ok) => setTimeout(ok, 5))
  await new Promise((ok) => setTimeout(ok, 150))
  run.close()
  // El segundo turno acaba con su respuesta, después de todo su texto, y nada abre un turno suelto.
  const fin = events.findIndex((e) => e.t === 'text' && e.delta === 'fin')
  const segundo = events.map((e, i) => (e.t === 'turn_end' ? i : -1)).filter((i) => i >= 0)[1]
  assert.ok(fin >= 0 && fin < segundo, JSON.stringify(events))
  assert.ok(!events.some((e) => e.t === 'turn_start'))
  assert.equal(fines(), 2)
})

test('ACP: sin `mudo` no hay plazo, y `/compact` de Antigravity es pasar a otra sesión', async () => {
  const { run, listo, finDe } = colgado('mudo')
  run.compact!()
  await listo
  run.close()
  assert.deepEqual([finDe()?.ok, finDe()?.relevo], [true, 'espera'])
})

test('Antigravity: conoce sus errores y deja pasar lo demás', () => {
  assert.deepEqual(errorAntigravity('Usage Limit Reached\n\nYou have reached your current quota for this period. Your limit will reset in 5 days, 2 hours.'), {
    error: 'Se acabó tu cuota de este grupo de modelos. Se renueva en 5 días, 2 horas. Mientras, elige abajo un modelo del otro grupo (Gemini, o Claude y GPT) y pulsa «Reintentar», o conecta otra cuenta de Google en Opciones → Antigravity.',
    cuota: true
  })
  assert.equal(errorAntigravity("Requested token count exceeds the model's maximum context length of 131072 tokens. You requested a total of 158550 tokens.")?.relevo, true)
  assert.equal(errorAntigravity('The input token count exceeds the maximum number of tokens allowed (131072).')?.relevo, true)
  assert.equal(errorAntigravity('Listo: el video pesa 12 MB y el modelo usó 3000 tokens.'), undefined)
  assert.equal(errorAntigravity(`The input tokens exceed… ${'x'.repeat(3000)}`), undefined)
})

test('Antigravity: el plan de Google de la cuenta sale de lo que contesta el inicio de sesión', async () => {
  // Lo que contesta la 1.4.1 con una cuenta gratis.
  const gratis = { name: 'Antigravity Starter Quota', id: 'free-tier', upgradeUri: 'https://antigravity.google/g1-upgrade' }
  const vistos: unknown[] = []
  const { run, listo } = correrGemini({ PLAN: JSON.stringify(gratis) }, { cuenta: () => 'A', alAutenticar: (resultado, cuenta) => vistos.push([planDe(resultado), cuenta]) })
  run.send('hola')
  await listo
  run.close()
  assert.deepEqual(vistos, [[{ id: 'free-tier', nombre: 'Antigravity Starter Quota' }, 'A']])
  assert.deepEqual(planDe({ _meta: { antigravity: { tier: { id: 'g1-pro-tier' } } } }), { id: 'g1-pro-tier', nombre: 'g1-pro-tier' })
  assert.equal(planDe({}), undefined)
  assert.equal(planDe(undefined), undefined)
})

test('Antigravity: la cuota es por grupo, y al acabarse en una cuenta sigue la siguiente que tenga', () => {
  assert.equal(renuevaEn('Your limit will reset in 5 days, 2 hours.'), (5 * 24 + 2) * 3_600_000)
  assert.equal(renuevaEn('Your limit will reset in 45 minutes.'), 45 * 60_000)
  assert.equal(renuevaEn('Usage Limit Reached'), undefined)
  assert.deepEqual([grupoDe('gemini-3.8-flash'), grupoDe('claude-opus-4-6-thinking'), grupoDe('gpt-oss-120b-medium'), grupoDe('')], ['gemini', 'otros', 'otros', 'gemini'])
  const ahora = 1_000
  const lista = { activa: 'b', cuentas: [{ id: 'a' }, { id: 'b', agotada: { gemini: 2_000 } }, { id: 'c', agotada: { gemini: 500 } }] }
  // La que está en uso, mientras le quede; si no, la que le sigue (la de c ya se renovó).
  assert.equal(elegirCuenta(lista, 'otros', ahora), 'b')
  assert.equal(elegirCuenta(lista, 'gemini', ahora), 'c')
  assert.equal(elegirCuenta({ ...lista, cuentas: lista.cuentas.map((c) => ({ ...c, agotada: { gemini: 5_000 } })) }, 'gemini', ahora), undefined)
  assert.equal(elegirCuenta({ cuentas: [] }, 'gemini', ahora), undefined)
})

test('ACP: sin cuenta, el turno acaba pidiendo conectarla', async () => {
  const { run, events, listo } = correr({ SIN_CUENTA: '1' })
  run.send('hola')
  await listo
  run.close()
  const fin = events.find((e) => e.t === 'turn_end')
  assert.deepEqual(fin && fin.t === 'turn_end' && { ok: fin.ok, error: fin.error }, { ok: false, error: 'Conecta tu cuenta de Grok en Opciones.' })
})

/**
 * Uno que contesta como omp 19.1.1: `usage_update` con el costo en dólares de toda la sesión (cada turno cuesta 0.002),
 * los tokens del turno en `result.usage`, y `session/resume` sin repetir nada.
 */
const COMO_OMP = `
let resto = '', gastado = Number(process.env.GASTADO ?? 0)
const decir = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n')
process.stdin.on('data', (d) => {
  resto += d
  let i
  while ((i = resto.indexOf('\\n')) >= 0) {
    const m = JSON.parse(resto.slice(0, i))
    resto = resto.slice(i + 1)
    if (m.method === 'initialize') decir({ id: m.id, result: { protocolVersion: 1, agentCapabilities: { loadSession: true, sessionCapabilities: { resume: {} } } } })
    else if (m.method === 'session/new') decir({ id: m.id, result: { sessionId: 'o1' } })
    else if (m.method === 'session/prompt') {
      gastado += 0.002
      decir({ method: 'session/update', params: { sessionId: m.params.sessionId, update: { sessionUpdate: 'usage_update', size: 128000, used: 1200, cost: { amount: gastado, currency: 'USD' } } } })
      decir({ id: m.id, result: { stopReason: 'end_turn', usage: { inputTokens: 1200, outputTokens: 10, totalTokens: 1210 } } })
    } else if (m.id !== undefined) decir({ id: m.id, result: {} })
  }
})
`
const SCRIPT_OMP = join(dirname(SCRIPT), 'omp.mjs')
writeFileSync(SCRIPT_OMP, COMO_OMP)

/** Dos turnos en una sesión de omp, nueva o retomada (con lo que ya llevaba gastado): el costo de cada uno. */
async function costosOmp(resume?: string) {
  const fines: { costUsd?: number; tokens?: unknown }[] = []
  let fin!: () => void
  let listo = new Promise<void>((ok) => (fin = ok))
  const sabor: SaborAcp = { nombre: 'omp', prefijo: 'omp', lanzar: () => ({ command: process.execPath, args: [SCRIPT_OMP], env: { ...process.env, GASTADO: resume ? '0.01' : '0' } }), sinCuenta: 'Conecta un proveedor.' }
  const run = startAcp(sabor, { cwd: tmpdir(), model: 'omp:simulador/eco', resume, onEvent: (e) => e.t === 'turn_end' && (fines.push({ costUsd: e.costUsd, tokens: e.tokens }), fin()), onProviderSession() {} })
  for (const texto of ['uno', 'dos']) {
    run.send(texto)
    await listo
    listo = new Promise<void>((ok) => (fin = ok))
  }
  run.close()
  return fines.map((f) => ({ ...f, costUsd: f.costUsd && Math.round(f.costUsd * 1e6) / 1e6 }))
}

test('ACP: el costo de `usage_update` es el de la sesión, y a cada turno va lo que creció', async () => {
  const tokens = { input: 1200, output: 10, cacheRead: 0 }
  assert.deepEqual(await costosOmp(), [{ costUsd: 0.002, tokens }, { costUsd: 0.002, tokens }])
  // Retomada, lo de antes no se sabe hasta el primer aviso: ese turno va sin costo, no con el de toda la sesión.
  assert.deepEqual(await costosOmp('o1'), [{ costUsd: undefined, tokens }, { costUsd: 0.002, tokens }])
})

/**
 * Uno que hace lo que diga `MODO`, para lo que T3 Code arregló en su cliente ACP: modelos que la sesión no ofrece, turnos
 * cortados, omp ocupado, el `_meta` de Grok junto a `update`, los comandos que anuncia y una sesión que se da por perdida.
 */
const VARIO = `
let resto = '', prompts = 0, meta
const MODO = process.env.MODO
const decir = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n')
const u = (update, extra = {}) => decir({ method: 'session/update', params: { sessionId: 'v1', update, ...extra } })
const texto = (text) => ({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } })
process.stdin.on('data', (d) => {
  resto += d
  let i
  while ((i = resto.indexOf('\\n')) >= 0) {
    const m = JSON.parse(resto.slice(0, i))
    resto = resto.slice(i + 1)
    if (m.method === 'initialize') decir({ id: m.id, result: { protocolVersion: 1 } })
    else if (m.method === 'session/new') {
      meta = m.params._meta
      decir({ id: m.id, result: { sessionId: 'v1', models: { availableModels: [{ modelId: 'a', _meta: { totalContextTokens: 5000 } }] }, configOptions: MODO === 'sin-opcion' ? [] : [{ id: 'model', category: 'model', type: 'select', currentValue: 'a', options: [{ group: 'g', options: [{ value: 'a' }, { value: 'b' }] }] }] } })
      if (MODO === 'comandos') setTimeout(() => u({ sessionUpdate: 'available_commands_update', availableCommands: [{ name: 'help' }] }), 20)
    } else if (m.method === 'session/set_model') decir({ id: m.id, error: { code: -32602, message: 'Unknown model' } })
    else if (m.method === 'session/prompt') {
      prompts++
      if (MODO === 'ocupado' && prompts < 3) { decir({ id: m.id, error: { code: -32603, message: 'Agent is already processing a prompt' } }); continue }
      if (MODO === 'rota') { process.stderr.write('E1022 11:04:37.910207 1865358 server.py:5275] Failed to rebuild agent for session v1; connection unrecoverable\\n'); continue }
      if (MODO === 'grok') {
        u(texto('viejo'), { _meta: { isReplay: true } })
        u(texto('nuevo'), { _meta: { totalTokens: 1234 } })
      } else u(texto('van ' + prompts + ' ' + JSON.stringify(meta ?? null)))
      decir({ id: m.id, result: { stopReason: MODO === 'cortado' ? 'max_tokens' : 'end_turn', usage: { inputTokens: 42, outputTokens: 3, cachedReadTokens: 24, thoughtTokens: 9 } } })
    } else if (m.id !== undefined && m.method) decir({ id: m.id, result: {} })
  }
})
`
const SCRIPT_VARIO = join(dirname(SCRIPT), 'vario.mjs')
writeFileSync(SCRIPT_VARIO, VARIO)

function vario(modo: string, modelo = 'a', sabor: Partial<SaborAcp> = {}) {
  const events: AgentEvent[] = []
  let fin!: () => void
  const listo = new Promise<void>((ok) => (fin = ok))
  const run = startAcp({ nombre: 'Prueba', prefijo: 'p', lanzar: () => ({ command: process.execPath, args: [SCRIPT_VARIO], env: { ...process.env, MODO: modo } }), sinCuenta: 'Conecta tu cuenta.', ...sabor }, {
    cwd: tmpdir(),
    model: `p:${modelo}`,
    onEvent(e) {
      events.push(e)
      if (e.t === 'turn_end') fin()
    },
    onProviderSession() {}
  })
  const finDe = () => events.find((e): e is Extract<AgentEvent, { t: 'turn_end' }> => e.t === 'turn_end')
  const dicho = () => events.flatMap((e) => (e.t === 'text' ? [e.delta] : [])).join('')
  return { run, events, listo, finDe, dicho }
}

test('ACP: un modelo que la sesión no ofrece no se deja pasar al de por defecto', async () => {
  const no = vario('normal', 'c')
  no.run.send('hola')
  await no.listo
  no.run.close()
  assert.equal(no.finDe()?.ok, false)
  assert.match(no.finDe()?.error ?? '', /Prueba no ofrece el modelo «c» en esta sesión/)
  assert.equal(no.dicho(), '')
  // Uno que sí ofrece, aunque venga dentro de un grupo, pasa.
  const si = vario('normal', 'b')
  si.run.send('hola')
  await si.listo
  si.run.close()
  assert.equal(si.finDe()?.ok, true)
  // Sin opción de modelo se mira la lista de la sesión: si lo ofrece y `session/set_model` lo rechaza, se dice.
  const rechazado = vario('sin-opcion', 'a')
  rechazado.run.send('hola')
  await rechazado.listo
  rechazado.run.close()
  assert.match(rechazado.finDe()?.error ?? '', /no pudo cambiar al modelo «a» \(Unknown model\)/)
})

test('ACP: un turno cortado por tokens o por pasos no sale como completo', async () => {
  const { run, listo, finDe } = vario('cortado')
  run.send('hola')
  await listo
  run.close()
  assert.equal(finDe()?.ok, false)
  assert.match(finDe()?.error ?? '', /se quedó sin espacio para contestar/)
  assert.match(finCortado('max_turn_requests', 'omp') ?? '', /tope de pasos/)
  assert.equal(finCortado('refusal', 'Grok'), 'Grok se negó a seguir.')
  assert.equal(finCortado('end_turn', 'Grok'), undefined)
  assert.equal(finCortado('cancelled', 'Grok'), undefined)
})

test('ACP: a un agente que dice estar ocupado (omp) se le vuelve a mandar en vez de fallar el turno', async () => {
  const { run, listo, finDe, dicho } = vario('ocupado')
  run.send('hola')
  await listo
  run.close()
  assert.equal(finDe()?.ok, true)
  assert.match(dicho(), /^van 3 /)
})

test('ACP: el `_meta` de la sesión va al abrirla, y los tokens de quien no cuenta la caché en la entrada', async () => {
  const { run, listo, finDe, dicho } = vario('normal', 'a', { metaSesion: { antigravity: { disabledTools: ['run_workflow'] } }, entradaSinCache: true })
  run.send('hola')
  await listo
  run.close()
  assert.equal(dicho(), 'van 1 {"antigravity":{"disabledTools":["run_workflow"]}}')
  assert.deepEqual(finDe()?.tokens, { input: 42, output: 12, cacheRead: 24 })
  // Los demás traen la caché dentro de la entrada, y se les resta.
  const otro = vario('normal')
  otro.run.send('hola')
  await otro.listo
  otro.run.close()
  assert.deepEqual(otro.finDe()?.tokens, { input: 18, output: 12, cacheRead: 24 })
  assert.equal(otro.dicho(), 'van 1 null')
})

test('ACP: Grok dice cuánto lleva el contexto, y qué repite, en el `_meta` del aviso', async () => {
  const { run, events, listo, dicho } = vario('grok')
  run.send('hola')
  await listo
  run.close()
  assert.equal(dicho(), 'nuevo')
  assert.deepEqual(events.find((e) => e.t === 'context'), { t: 'context', used: 1234, max: 5000 })
})

test('ACP: `/compact` no se manda a una sesión que dijo sus comandos y no lo tiene', async () => {
  const { run, events, listo } = vario('comandos')
  run.send('hola')
  await listo
  await new Promise((ok) => setTimeout(ok, 60))
  assert.throws(() => run.compact!(), /no sabe resumir esta sesión/)
  run.close()
  assert.equal(events.filter((e) => e.t === 'turn_end').length, 1)
})

test('ACP: la sesión que el agente da por perdida acaba su turno con relevo, y lo siguiente también', async () => {
  const { run, events, listo, finDe } = vario('rota', 'a', { alTexto: (linea, romper) => void (sesionCaida(linea) && romper(sesionCaida(linea)!, 'Se cayó.')) })
  run.send('hola')
  await listo
  assert.deepEqual([finDe()?.ok, finDe()?.error, finDe()?.relevo, finDe()?.caida], [false, 'Se cayó.', 'sigue', true])
  run.send('otra vez')
  await new Promise((ok) => setTimeout(ok, 30))
  run.close()
  assert.deepEqual(events.filter((e) => e.t === 'turn_end').map((e) => e.t === 'turn_end' && e.relevo), ['sigue', 'sigue'])
})

test('Antigravity: solo las líneas de su registro que dan por perdida una sesión cuentan como caída', () => {
  assert.equal(sesionCaida('E1022 11:04:37.910207 1865358 server.py:5275] Failed to rebuild agent for session abc-1; connection unrecoverable'), 'abc-1')
  assert.equal(sesionCaida('E1022 11:04:37.910207 1865358 server.py:5266] Agent connection lost for session abc-1 after rebuild retry'), 'abc-1')
  // Aún reintenta, o es texto de una tarea.
  assert.equal(sesionCaida('I1022 11:04:37.910207 1865358 server.py:5142] Agent connection closed for session abc-1; rebuilding agent and retrying the turn once.'), undefined)
  assert.equal(sesionCaida('I1022 11:04:37.910207 1865358 local_connection.py:551] harness stderr: Agent run failed: no pending hook'), undefined)
  assert.equal(sesionCaida('Agent connection lost for session abc-1'), undefined)
})

test('ACP: el plazo del silencio no cuenta el tiempo con la computadora suspendida', async () => {
  let salto = 0
  const ahora = () => Date.now() + salto
  let vencio = 0
  const t0 = Date.now()
  plazoDespierto(400, () => (vencio = Date.now() - t0), 50, ahora)
  // A los 100 ms «se cierra la laptop» una hora: al despertar, el plazo empieza de nuevo en vez de vencer.
  await new Promise((ok) => setTimeout(ok, 100))
  salto = 3_600_000
  await new Promise((ok) => setTimeout(ok, 220))
  assert.equal(vencio, 0)
  while (!vencio) await new Promise((ok) => setTimeout(ok, 20))
  assert.ok(vencio >= 480, `venció a los ${vencio} ms`)
  // Cancelado, no vence.
  let otro = false
  plazoDespierto(30, () => (otro = true), 10)()
  await new Promise((ok) => setTimeout(ok, 80))
  assert.equal(otro, false)
})

test('ACP: una imagen se manda con el tipo que dicen sus bytes, no su extensión', () => {
  assert.equal(tipoDeImagen(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0]), 'captura.png'), 'image/jpeg')
  assert.equal(tipoDeImagen(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'foto.jpg'), 'image/png')
  assert.equal(tipoDeImagen(Buffer.from('RIFF\0\0\0\0WEBPVP8 '), 'foto.png'), 'image/webp')
  assert.equal(tipoDeImagen(Buffer.from('GIF89a'), 'x.png'), 'image/gif')
  assert.equal(tipoDeImagen(Buffer.from('otra cosa'), 'x.webp'), 'image/webp')
})

/** Pasos de error como los escribe Antigravity 1.4 en su registro (vistos en sesiones reales), sin lo de la conversación. */
const CUOTA_AGY = 'Agent execution terminated due to error. agent executor error: Error 429, Message: Third-party quota reached. Please switch to Gemini models or upgrade your subscription to increase your limits. Resets in 167h54m6s., Status: RESOURCE_EXHAUSTED, Details: [map[@type:type.googleapis.com/google.rpc.ErrorInfo domain:cloudcode-pa.googleapis.com metadata:map[model:claude-sonnet-4-6 quotaResetDelay:167h54m6.177017427s quotaResetTimeStamp:2026-12-04T06:37:11Z uiMessage:true] reason:QUOTA_EXHAUSTED] map[@type:type.googleapis.com/google.rpc.RetryInfo retryDelay:604446.177017427s]]'
const TAMANO_AGY = "Agent execution terminated due to error. agent executor error: Error 400, Message: Requested token count exceeds the model's maximum context length of 131072 tokens. You requested a total of 158586 tokens., Status: INVALID_ARGUMENT, Details: []"

test('Antigravity: el paso de error de su registro dice qué pasó de verdad', () => {
  const cuota = clasificar(CUOTA_AGY)
  assert.equal(cuota.clase, 'cuota')
  assert.equal(Math.round(cuota.renueva! / 60_000), 167 * 60 + 54)
  assert.equal(duracionGo('1h2m3.5s'), 3_723_500)
  assert.equal(enPalabras(cuota.renueva!), '6 días y 23 horas')
  assert.equal(enPalabras(45 * 60_000), '45 minutos')
  assert.equal(enPalabras(3_600_000 + 60_000), '1 hora y 1 minuto')
  assert.equal(clasificar(TAMANO_AGY).clase, 'tamano')
  const caido = clasificar('agent executor error: Error 502, Message: Bad Gateway, Status: 502 Bad Gateway, Details: []')
  assert.equal(caido.clase, 'google')
  assert.match(caido.mensaje, /error 502 \(Bad Gateway\).*Reintentar/)
  assert.equal(clasificar('Error 429, Message: Too many requests, Status: RESOURCE_EXHAUSTED, Details: [map[retryDelay:12s]]').clase, 'limite')
  assert.equal(clasificar('Error 400, Message: messages.3.content.0.thinking.signature: Field required, Status: INVALID_ARGUMENT').clase, 'firma')
  assert.equal(clasificar('request failed: Post "https://cloudcode-pa.googleapis.com/v1": dial tcp: lookup cloudcode-pa.googleapis.com: no such host').clase, 'red')
  assert.equal(clasificar('request failed: stream idle timeout').clase, 'red')
  // El mismo 404: antes de que el modelo conteste es un modelo que la cuenta no tiene.
  assert.match(clasificar('Error 404, Message: Requested entity was not found., Status: NOT_FOUND').mensaje, /no encontró ese modelo/)
  assert.doesNotMatch(clasificar('Error 404, Message: Requested entity was not found., Status: NOT_FOUND', true).mensaje, /no encontró ese modelo/)
  assert.match(clasificar('{"error":{"code":403,"status":"PERMISSION_DENIED","details":[{"reason":"VALIDATION_REQUIRED","metadata":{"validation_url":"https://accounts.google.com/verificar?x=1"}}]}}').mensaje, /https:\/\/accounts\.google\.com\/verificar\?x=1/)
  assert.equal(clasificar('algo raro').clase, 'otro')
})

test('Antigravity: del registro de la sesión solo cuenta lo que añadió el turno, y solo si acabó en error', (t) => {
  const casa = mkdtempSync(join(tmpdir(), 'sloth-agy-registro-'))
  t.after(() => rmSync(casa, { recursive: true, force: true }))
  mkdirSync(join(casa, 'antigravity-acp', 'conversations'), { recursive: true })
  // Sin registro todavía (una sesión nueva): el turno entero es lo nuevo.
  assert.equal(ultimoPaso(casa, 'sesion-1'), -1)
  assert.equal(falloDelTurno(casa, 'sesion-1', -1), undefined)
  assert.equal(ultimoPaso(casa, '../fuera'), undefined)
  const base = new DatabaseSync(join(casa, 'antigravity-acp', 'conversations', 'sesion-1.db'))
  base.exec('CREATE TABLE steps (idx integer, step_type integer NOT NULL DEFAULT 0, status integer NOT NULL DEFAULT 0, step_payload blob, PRIMARY KEY (idx))')
  const paso = base.prepare('INSERT INTO steps (idx, step_type, step_payload) VALUES (?, ?, ?)')
  paso.run(0, 14, Buffer.from('hola'))
  paso.run(1, 17, Buffer.from(CUOTA_AGY))
  paso.run(2, 15, Buffer.from('una respuesta'))
  assert.equal(ultimoPaso(casa, 'sesion-1'), 2)
  // Un error de antes, o uno a medio turno del que se repuso, no es de este turno.
  assert.equal(falloDelTurno(casa, 'sesion-1', 2), undefined)
  assert.equal(falloDelTurno(casa, 'sesion-1', 0), undefined)
  paso.run(3, 14, Buffer.from('otro mensaje'))
  paso.run(4, 17, Buffer.concat([Buffer.from([0x2a, 0x78, 0x00, 0xff]), Buffer.from(TAMANO_AGY)]))
  base.close()
  assert.equal(falloDelTurno(casa, 'sesion-1', 2)?.clase, 'tamano')
})
