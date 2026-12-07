import assert from 'node:assert/strict'
import test from 'node:test'
import type { AgentEvent } from '../../shared/types.ts'

/** El servidor de mentira: cada hilo con sus eventos, y las respuestas se sueltan a mano para ver lo que pasa entre medias. */
const servidor = new Map<string, AgentEvent[]>()
const pendientes: (() => void)[] = []
let pedidos: string[] = []
globalThis.fetch = (async (url: string) => {
  const id = /sessions\/([\w-]+)\/historial/.exec(url)![1]
  pedidos.push(id)
  const events = [...(servidor.get(id) ?? [])]
  await new Promise<void>((ok) => pendientes.push(ok))
  return new Response(JSON.stringify({ meta: { id }, events }), { status: 200, headers: { 'content-type': 'application/json' } })
}) as typeof fetch

const { eventos, eventosEstudioDe, resumenDe } = await import('./eventos.ts')
// Lo que ve la pantalla: lo que guarda el almacén para cada hilo.
const ve = (id: string) => eventos.lista(id)
const soltar = async () => {
  while (pendientes.length) pendientes.shift()!()
  for (let i = 0; i < 5; i++) await new Promise((ok) => setTimeout(ok, 0))
}
const texto = (n: number): AgentEvent => ({ t: 'text', id: 'x', delta: `${n} ` })
const trabaja = new Set<string>()

test('el abierto se pide una vez; lo que llega mientras tanto se junta, y un hueco lo vuelve a pedir', async () => {
  servidor.set('a', [texto(0), texto(1)])
  eventos.conexion(true)
  eventos.abrir('a', (id) => trabaja.has(id))
  assert.equal(ve('a'), undefined)
  // Llega el evento 2 antes que la respuesta (que no lo trae): no se pierde.
  servidor.get('a')!.push(texto(2))
  eventos.llegan('a', { from: 2, events: [texto(2)] })
  await soltar()
  assert.equal(ve('a')?.length, 3)
  eventos.llegan('a', { from: 3, events: [texto(3)] })
  assert.equal(ve('a')?.length, 4)
  // Lo repetido no se duplica.
  eventos.llegan('a', { from: 3, events: [texto(3)] })
  assert.equal(ve('a')?.length, 4)
  // Un hueco (falta el 4): se pide entero otra vez.
  servidor.get('a')!.push(texto(3), texto(4), texto(5))
  pedidos = []
  eventos.llegan('a', { from: 5, events: [texto(5)] })
  assert.deepEqual(pedidos, ['a'])
  await soltar()
  assert.equal(ve('a')?.length, 6)
})

test('volver a un hilo quieto no lo pide otra vez; uno que trabajó sin mirarlo, sí', async () => {
  servidor.set('b', [texto(0)])
  eventos.abrir('b', (id) => trabaja.has(id))
  await soltar()
  pedidos = []
  eventos.abrir('a', (id) => trabaja.has(id))
  assert.deepEqual(pedidos, [], 'a sigue guardado')
  assert.equal(ve('a')?.length, 6)
  // b empieza un turno mientras miras a: lo guardado de b ya no vale.
  eventos.cambio('b')
  assert.equal(ve('b'), undefined)
  eventos.abrir('b', (id) => trabaja.has(id))
  assert.deepEqual(pedidos, ['b'])
  await soltar()
  // Dejar uno que trabaja no lo guarda: sus eventos dejan de llegar.
  trabaja.add('b')
  eventos.abrir('a', (id) => trabaja.has(id))
  assert.equal(ve('b'), undefined)
  trabaja.delete('b')
})

test('al reconectar, el chat abierto se sigue viendo hasta que llega lo nuevo', async () => {
  eventos.conexion(false)
  servidor.get('a')!.push(texto(6), texto(7))
  eventos.conexion(true)
  const antes = ve('a')
  assert.equal(antes?.length, 6, 'no se vacía')
  // Lo que llega antes de la respuesta no toca lo viejo (iría con hueco) y se junta con lo nuevo.
  servidor.get('a')!.push(texto(8))
  eventos.llegan('a', { from: 8, events: [texto(8)] })
  assert.equal(ve('a'), antes)
  await soltar()
  assert.equal(ve('a')?.length, 9)
  eventos.llegan('a', { from: 9, events: [texto(9)] })
  assert.equal(ve('a')?.length, 10)
})

test('el resumen suma solo lo nuevo y no cambia de objeto si nada cambió', () => {
  const ev: AgentEvent[] = [
    { t: 'turn_start', at: 1000 },
    { t: 'context', used: 10, max: 100 },
    { t: 'turn_end', at: 3000, ok: true, costUsd: 0.5, tokens: { input: 10, cacheRead: 5, output: 7 } as never }
  ]
  const r1 = resumenDe(ev)
  assert.deepEqual({ cost: r1.cost, read: r1.read, out: r1.out, ms: r1.ms, used: r1.context?.used }, { cost: 0.5, read: 15, out: 7, ms: 2000, used: 10 })
  assert.deepEqual({ nuevos: r1.nuevos, cache: r1.cache, turnos: r1.turnos, ultimo: r1.ultimo }, { nuevos: 10, cache: 5, turnos: 1, ultimo: { tokens: 22, usd: 0.5 } })
  const mas = [...ev, texto(1)]
  assert.equal(resumenDe(mas), r1, 'un trozo de texto no cambia el resumen')
  const r2 = resumenDe([...mas, { t: 'turn_start', at: 5000 }, { t: 'turn_end', at: 6000, ok: false }])
  assert.equal(r2.sinCosto, 1)
  assert.equal(r2.turnos, 2)
  assert.deepEqual(r2.ultimo, r1.ultimo, 'un turno sin tokens no borra el último que se midió')
  assert.equal(r2.ms, 3000)
})

test('el resumen cuenta los videos de Flow del chat, una vez cada pedido y sin imágenes ni repetidos', () => {
  const lista = (texto: string) => JSON.stringify({ content: [{ type: 'text', text: texto }] })
  const ev: AgentEvent[] = [
    { t: 'tool', id: 'a', name: 'mcp__flow__generar_video', input: {} },
    { t: 'tool_update', id: 'a', done: true, output: lista('Sigue generándose (Veo 3.1 - Lite). Llama a estado_flow con id "p1"') },
    { t: 'tool', id: 'b', name: 'mcp__flow__estado_flow', input: { id: 'p1' } },
    { t: 'tool_update', id: 'b', done: true, output: lista('Lista: C:\\v\\esc-01.mp4 (Veo 3.1 - Lite, 10 créditos gastados, con una@gmail.com, pedido p1).') },
    // Un estado_flow de más sobre el mismo pedido no es otro video.
    { t: 'tool', id: 'c', name: 'mcp__flow__estado_flow', input: { id: 'p1' } },
    { t: 'tool_update', id: 'c', done: true, output: lista('Lista: C:\\v\\esc-01.mp4 (Veo 3.1 - Lite, 10 créditos gastados, con una@gmail.com, pedido p1).') },
    { t: 'tool', id: 'd', name: 'mcp__flow__generar_imagen', input: {} },
    { t: 'tool_update', id: 'd', done: true, output: 'Lista: C:\\v\\cuadro.jpg (Nano Banana 2.1, 0 créditos gastados, con una@gmail.com, pedido p2).' },
    { t: 'tool', id: 'e', name: 'mcp__flow__generar_video', input: {} },
    { t: 'tool_update', id: 'e', done: true, output: 'Lista: C:\\v\\esc-02.mp4 (Omni 1.2 Flash, 24 créditos gastados, con otra@gmail.com, pedido p3). Les quedan 20 créditos a las cuentas.' }
  ]
  const r = resumenDe(ev)
  assert.deepEqual({ videos: r.flowVideos, creditos: r.flowCreditos }, { videos: 2, creditos: 34 })
})

test('los eventos del estudio no cambian con trozos de texto y siguen mensajes y herramientas', () => {
  const base: AgentEvent[] = [
    { t: 'user', text: 'C:\\v\\voz.wav', at: 100 },
    { t: 'tool', id: 't1', name: 'Write', input: { file_path: 'b01.png' } }
  ]
  const e1 = eventosEstudioDe(base)
  assert.equal(e1.usuarios.length, 1)
  assert.equal(e1.ultimaHerramienta?.key, 'tool:t1')
  assert.equal(e1.fallidas.size, 0)
  // Trozos de texto, pensamiento y salidas normales no cambian la referencia.
  const conStream = [
    ...base,
    texto(1),
    { t: 'thinking', id: 'th', delta: 'pensando' } as AgentEvent,
    { t: 'tool_update', id: 't1', delta: 'ok' } as AgentEvent,
    { t: 'tool', id: 'sub1', name: 'Bash', input: {}, parent: 't1' } as AgentEvent
  ]
  assert.equal(eventosEstudioDe(conStream), e1)
  // Un fallo en una herramienta o una nueva herramienta sí actualiza.
  const e2 = eventosEstudioDe([...conStream, { t: 'tool_update', id: 't1', done: true, error: true }])
  assert.notEqual(e2, e1)
  assert.equal(e2.fallidas.has('t1'), true)
})
