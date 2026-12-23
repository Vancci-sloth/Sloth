import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { AgentEvent } from '../shared/types.ts'
import { cancelarPermisos, clave, detalle, peligroso, permisosDeHilo, permitirTodo, PREGUNTA_CON_OPCIONES, responderPermiso, textoNegados, todoPermitido } from './permisos.ts'

const opciones = (extra: Record<string, unknown> = {}) => ({ signal: new AbortController().signal, toolUseID: 'tu1', ...extra }) as never

test('AskUserQuestion se niega pidiendo el bloque de opciones de Sloth', async () => {
  const r = await permisosDeHilo({ hilo: 'h', emit: () => {} })('AskUserQuestion', {}, opciones())
  assert.deepEqual(r, { behavior: 'deny', message: PREGUNTA_CON_OPCIONES })
})

test('la pregunta sale en el hilo y la respuesta la permite', async () => {
  const eventos: AgentEvent[] = []
  const pedir = permisosDeHilo({ hilo: 'h1', emit: (e) => eventos.push(e) })
  const r = pedir('PowerShell', { command: 'Move-Item a b' }, opciones({ title: 'Claude quiere mover a' }))
  await new Promise((ok) => setImmediate(ok))
  assert.equal(eventos[0].t, 'permiso')
  assert.equal((eventos[0] as Extract<AgentEvent, { t: 'permiso' }>).titulo, 'Claude quiere mover a')
  assert.equal(responderPermiso('otro', 'tu1', 'permitido'), false)
  assert.equal(responderPermiso('h1', 'tu1', 'permitido'), true)
  assert.equal((await r)?.behavior, 'allow')
  assert.deepEqual(eventos[1], { t: 'permiso_fin', id: 'tu1', decision: 'permitido' })
})

test('«siempre en este hilo» ya no pregunta por el mismo programa', async () => {
  const eventos: AgentEvent[] = []
  const pedir = permisosDeHilo({ hilo: 'h2', emit: (e) => eventos.push(e) })
  const r = pedir('Bash', { command: 'cp a b' }, opciones({ toolUseID: 'x1' }))
  await new Promise((ok) => setImmediate(ok))
  responderPermiso('h2', 'x1', 'siempre')
  assert.equal((await r)?.behavior, 'allow')
  const otra = await pedir('Bash', { command: 'cp c d' }, opciones({ toolUseID: 'x2' }))
  assert.equal(otra?.behavior, 'allow')
  assert.equal(eventos.length, 2)
})

test('negar, vencer y cerrar el hilo niegan', async () => {
  const pedir = permisosDeHilo({ hilo: 'h3', emit: () => {}, espera: 20 })
  const r1 = pedir('Bash', { command: 'mv a b' }, opciones({ toolUseID: 'n1' }))
  await new Promise((ok) => setImmediate(ok))
  responderPermiso('h3', 'n1', 'negado')
  assert.equal((await r1)?.behavior, 'deny')
  assert.equal((await pedir('Bash', { command: 'mv a b' }, opciones({ toolUseID: 'n2' })))?.behavior, 'deny')
  const largo = permisosDeHilo({ hilo: 'h4', emit: () => {} })
  const r3 = largo('Bash', { command: 'mv a b' }, opciones({ toolUseID: 'n3' }))
  await new Promise((ok) => setImmediate(ok))
  cancelarPermisos('h4')
  assert.equal((await r3)?.behavior, 'deny')
})

test('un lote permite lo normal y niega borrar en grande', async () => {
  const pedir = permisosDeHilo({ hilo: 'l', lote: true, emit: () => {} })
  assert.equal((await pedir('PowerShell', { command: 'Copy-Item a b' }, opciones()))?.behavior, 'allow')
  assert.equal((await pedir('Bash', { command: 'rm -rf out' }, opciones()))?.behavior, 'deny')
})

test('peligroso, clave, detalle y textoNegados', () => {
  assert.equal(peligroso('Bash', { command: 'rm -rf /' }), true)
  assert.equal(peligroso('Bash', { command: 'rm out/a.mp4' }), false)
  assert.equal(peligroso('PowerShell', { command: 'Remove-Item C:\\x -Recurse -Force' }), true)
  assert.equal(peligroso('PowerShell', { command: 'del /s /q C:\\temp' }), true)
  assert.equal(peligroso('Write', { file_path: '/x' }), false)
  assert.equal(clave('Bash', { command: 'C:\\tools\\ffmpeg.exe -i a' }), 'Bash:ffmpeg')
  assert.equal(clave('Write', { file_path: '/x' }), 'Write')
  assert.equal(detalle({ file_path: '/a/b' }), '/a/b')
  assert.equal(textoNegados([]), '')
  assert.match(textoNegados([{ tool_name: 'Bash', tool_use_id: '1', tool_input: { command: 'mv a b' } }]), /no dejó una acción/)
})

test('«Permitir todo» deja pasar lo que esperaba y ya no pregunta en ningún hilo', async () => {
  const eventos: AgentEvent[] = []
  const pedir = permisosDeHilo({ hilo: 'ht', emit: (e) => eventos.push(e), guardarTodo: false })
  const r = pedir('Bash', { command: 'mv a b' }, opciones({ toolUseID: 't1' }))
  await new Promise((ok) => setImmediate(ok))
  assert.equal(responderPermiso('ht', 't1', 'todo'), true)
  assert.equal((await r)?.behavior, 'allow')
  assert.equal(todoPermitido(), true)
  const otro = await permisosDeHilo({ hilo: 'otro-hilo', emit: (e) => eventos.push(e) })('WebSearch', { query: 'x' }, opciones({ toolUseID: 't2' }))
  assert.equal(otro?.behavior, 'allow')
  assert.equal(eventos.filter((e) => e.t === 'permiso').length, 1)
  permitirTodo(false, false)
  assert.equal(todoPermitido(), false)
})
