import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CodexRpc } from './codex-rpc.ts'

/**
 * Un CodexRpc sin proceso: se arma a mano con un stdin falso y se le dan trozos de stdout, para probar el lector sin
 * necesitar el programa de Codex.
 */
function armar() {
  const escritos: string[] = []
  const avisos: [string, unknown][] = []
  let cerrado: { error?: Error } | undefined
  const rpc = Object.create(CodexRpc.prototype) as any
  Object.assign(rpc, {
    proc: { stdin: { write: (s: string) => escritos.push(s) }, pid: undefined },
    siguiente: 0,
    pendientes: new Map(),
    resto: '',
    terminado: false,
    onNotification: (method: string, params: unknown) => avisos.push([method, params]),
    onExit: (error?: Error) => (cerrado = { error })
  })
  return { rpc, escritos, avisos, cerrado: () => cerrado }
}

test('una línea de stdout que no es JSON se salta y no cierra Codex a mitad del turno', async () => {
  const { rpc, avisos, cerrado } = armar()
  const avisar = console.warn
  console.warn = () => {}
  try {
    let resultado: unknown
    rpc.pendientes.set(1, { ok: (v: unknown) => (resultado = v), mal: assert.fail, reloj: setTimeout(() => {}, 0) })
    rpc.leer('no soy json\n')
    rpc.leer('null\n42\n')
    rpc.leer(JSON.stringify({ method: 'turn/started', params: { n: 1 } }) + '\n')
    rpc.leer(JSON.stringify({ id: 1, result: 'listo' }) + '\n')
    assert.equal(rpc.terminado, false)
    assert.equal(cerrado(), undefined)
    assert.deepEqual(avisos, [['turn/started', { n: 1 }]])
    assert.equal(resultado, 'listo')
  } finally {
    console.warn = avisar
  }
})
