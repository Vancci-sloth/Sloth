import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { RpcLineas } from './rpc-lineas.ts'

/**
 * Un agente de mentira que habla JSON-RPC por líneas, como Grok o Muse: contesta según el método, y así se prueba el
 * lector de `RpcLineas` con trozos partidos, `\r\n`, U+2028 dentro del texto, avisos, ruido y preguntas al revés.
 */
const AGENTE = String.raw`
const salir = (m) => process.stdout.write(JSON.stringify(m) + '\n')
const esperando = new Map()
let resto = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (d) => {
  resto += d
  let i
  while ((i = resto.indexOf('\n')) >= 0) {
    const linea = resto.slice(0, i)
    resto = resto.slice(i + 1)
    const m = JSON.parse(linea)
    if (m.method === undefined && esperando.has(m.id)) {
      const id = esperando.get(m.id)
      esperando.delete(m.id)
      salir({ jsonrpc: '2.0', id, result: m.error ? { error: m.error } : { respuesta: m.result } })
      continue
    }
    if (m.method === 'eco') salir({ jsonrpc: '2.0', id: m.id, result: m.params })
    if (m.method === 'falla') salir({ jsonrpc: '2.0', id: m.id, error: { code: 7, message: 'mal', data: 'detalle' } })
    if (m.method === 'partido') {
      const todo = JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { texto: 'a b c' } }) + '\r\n'
      process.stdout.write(todo.slice(0, 10))
      setTimeout(() => process.stdout.write(todo.slice(10)), 30)
    }
    if (m.method === 'ruido') {
      process.stdout.write('no soy json\n\n   \n')
      salir({ jsonrpc: '2.0', method: 'progreso', params: { n: 1 } })
      salir({ jsonrpc: '2.0', id: m.id, result: 'listo' })
    }
    if (m.method === 'pregunta') {
      const id = 'p-' + m.id
      esperando.set(id, m.id)
      salir({ jsonrpc: '2.0', id, method: m.params.metodo, params: { cosa: 1 } })
    }
    if (m.method === 'ajeno') salir({ jsonrpc: '2.0', id: 9999, result: 'de nadie' }), salir({ jsonrpc: '2.0', id: m.id, result: 'mio' })
    if (m.method === 'salir') {
      process.stderr.write('primero\nadiós cruel\n')
      setTimeout(() => process.exit(3), 150)
    }
    // «nunca»: no contesta.
  }
})
`

const dir = mkdtempSync(join(tmpdir(), 'sloth-rpc-lineas-'))
const script = join(dir, 'agente.cjs')
writeFileSync(script, AGENTE)
after(() => rmSync(dir, { recursive: true, force: true }))

function abrir(alPedir: (method: string, params: any) => unknown = () => null) {
  const avisos: [string, unknown][] = []
  const textos: string[] = []
  let cerrado: { error?: Error } | undefined
  const rpc = new RpcLineas('Prueba', process.execPath, [script], { cwd: dir, env: process.env }, {
    alAvisar: (method, params) => avisos.push([method, params]),
    alPedir,
    alCerrar: (error) => (cerrado = { error }),
    alTexto: (linea) => textos.push(linea)
  })
  return { rpc, avisos, textos, cerrado: () => cerrado }
}

test('contesta cada petición con su resultado, aunque llegue partido y con \\r\\n', async () => {
  const { rpc } = abrir()
  try {
    assert.deepEqual(await rpc.request('eco', { hola: 'mundo' }), { hola: 'mundo' })
    // U+2028 y U+2029 van dentro del texto del modelo: no parten la línea.
    assert.deepEqual(await rpc.request('partido'), { texto: 'a b c' })
    // Varias a la vez, cada una con lo suyo.
    const [a, b] = await Promise.all([rpc.request('eco', 1), rpc.request('eco', 2)])
    assert.deepEqual([a, b], [1, 2])
  } finally {
    rpc.close(true)
  }
})

test('un error del agente llega como Error con su código y el detalle', async () => {
  const { rpc } = abrir()
  try {
    await assert.rejects(rpc.request('falla'), (e: Error & { code?: number }) => e.message === 'mal (detalle)' && e.code === 7)
  } finally {
    rpc.close(true)
  }
})

test('lo que no es JSON va a alTexto, las líneas vacías se saltan y los avisos a alAvisar', async () => {
  const { rpc, avisos, textos } = abrir()
  try {
    assert.equal(await rpc.request('ruido'), 'listo')
    assert.deepEqual(textos, ['no soy json'])
    assert.deepEqual(avisos, [['progreso', { n: 1 }]])
  } finally {
    rpc.close(true)
  }
})

test('una respuesta a un id que nadie espera no se confunde con otra', async () => {
  const { rpc } = abrir()
  try {
    assert.equal(await rpc.request('ajeno'), 'mio')
  } finally {
    rpc.close(true)
  }
})

test('contesta lo que pregunta el agente; si alPedir falla, con un error -32601', async () => {
  const { rpc } = abrir(async (method, params) => {
    if (method === 'permiso') return { ok: true, vio: params }
    if (method === 'nada') return undefined
    throw new Error('no sé hacer eso')
  })
  try {
    assert.deepEqual(await rpc.request('pregunta', { metodo: 'permiso' }), { respuesta: { ok: true, vio: { cosa: 1 } } })
    // Sin respuesta se contesta null: JSON-RPC pide un `result`.
    assert.deepEqual(await rpc.request('pregunta', { metodo: 'nada' }), { respuesta: null })
    assert.deepEqual(await rpc.request('pregunta', { metodo: 'otro' }), { error: { code: -32601, message: 'no sé hacer eso' } })
  } finally {
    rpc.close(true)
  }
})

test('una petición sin respuesta vence en su plazo y no deja nada pendiente', async () => {
  const { rpc } = abrir()
  try {
    await assert.rejects(rpc.request('nunca', {}, 50), /Prueba no contestó a tiempo \(nunca\)/)
    // Sigue vivo para lo demás.
    assert.equal(await rpc.request('eco', 'sigo'), 'sigo')
  } finally {
    rpc.close(true)
  }
})

test('si el agente se cae, lo pendiente falla con su código y su última línea de stderr', async () => {
  const { rpc, cerrado, textos } = abrir()
  await assert.rejects(rpc.request('salir', {}, 0), (e: Error) => /Prueba se cerró \(código 3\): adiós cruel\./.test(e.message))
  assert.ok(rpc.terminado)
  assert.match(cerrado()?.error?.message ?? '', /código 3/)
  // stderr también llega a alTexto, línea por línea.
  assert.deepEqual(textos, ['primero', 'adiós cruel'])
  await assert.rejects(rpc.request('eco'), /Prueba ya está cerrado/)
})

test('la respuesta que el agente escribe justo antes de salir no se pierde, y se cierra una sola vez', async () => {
  const fugaz = join(dir, 'fugaz.cjs')
  writeFileSync(fugaz, String.raw`
process.stdin.once('data', (d) => {
  const m = JSON.parse(String(d).split('\n')[0])
  // Sale en cuanto su salida llegó al tubo: en Mac y Linux escribir a un tubo es asíncrono, y un exit() directo la
  // cortaba en el propio hijo. 'exit' aún puede llegarle al padre antes de que lea lo que quedó en el tubo.
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { ultima: 'palabra'.repeat(20000) } }) + '\n', () => process.exit(5))
})
`)
  let veces = 0
  let error: Error | undefined
  const rpc = new RpcLineas('Prueba', process.execPath, [fugaz], { cwd: dir, env: process.env }, {
    alAvisar() {},
    alPedir: () => null,
    alCerrar: (e) => (veces++, (error = e))
  })
  const r = await rpc.request<{ ultima: string }>('hola', {}, 10_000)
  assert.equal(r.ultima.length, 'palabra'.length * 20000)
  while (!rpc.terminado) await new Promise((ok) => setTimeout(ok, 20))
  assert.match(error?.message ?? '', /código 5/)
  await new Promise((ok) => setTimeout(ok, 100))
  assert.equal(veces, 1)
})

test('close rechaza lo pendiente y avisa una sola vez', async () => {
  let veces = 0
  const rpc = new RpcLineas('Prueba', process.execPath, [script], { cwd: dir, env: process.env }, {
    alAvisar() {},
    alPedir: () => null,
    alCerrar: () => veces++
  })
  const pendiente = rpc.request('nunca', {}, 0)
  rpc.close(true)
  rpc.close(true)
  await assert.rejects(pendiente, /Se cerró Prueba/)
  // La salida del proceso, que llega después, no vuelve a cerrar.
  await new Promise((r) => setTimeout(r, 200))
  assert.equal(veces, 1)
})

test('una línea de stderr que llega en dos trozos (el enlace de inicio de sesión) va entera a alTexto, y una «ñ» partida en stdout también', async () => {
  const partido = join(dir, 'partido.cjs')
  writeFileSync(partido, String.raw`
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms))
process.stdin.once('data', async (d) => {
  const m = JSON.parse(String(d).split('\n')[0])
  process.stderr.write('Abre https://accounts.example.com/o/oauth2/auth?client_id=')
  await esperar(50)
  process.stderr.write('abc&state=xyz para iniciar sesión\n')
  const linea = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { texto: 'año' } }) + '\r\n')
  const corte = linea.indexOf(Buffer.from('ñ')) + 1
  process.stdout.write(linea.subarray(0, corte))
  await esperar(50)
  process.stdout.write(linea.subarray(corte))
})
`)
  const textos: string[] = []
  const rpc = new RpcLineas('Prueba', process.execPath, [partido], { cwd: dir, env: process.env }, {
    alAvisar() {},
    alPedir: () => null,
    alCerrar() {},
    alTexto: (linea) => textos.push(linea)
  })
  try {
    assert.deepEqual(await rpc.request('hola', {}, 10_000), { texto: 'año' })
    assert.deepEqual(textos, ['Abre https://accounts.example.com/o/oauth2/auth?client_id=abc&state=xyz para iniciar sesión'])
  } finally {
    rpc.close(true)
  }
})

test('la última línea, aunque no acabe en salto de línea, no se pierde', async () => {
  const sinSalto = join(dir, 'sin-salto.cjs')
  writeFileSync(sinSalto, String.raw`
process.stdin.once('data', (d) => {
  const m = JSON.parse(String(d).split('\n')[0])
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: 'sin salto' }), () => process.exit(0))
})
`)
  const rpc = new RpcLineas('Prueba', process.execPath, [sinSalto], { cwd: dir, env: process.env }, { alAvisar() {}, alPedir: () => null, alCerrar() {} })
  assert.equal(await rpc.request('hola', {}, 10_000), 'sin salto')
})

test('si ya no se le puede escribir porque murió, el error dice cómo murió y no «EPIPE»', async () => {
  const sordo = join(dir, 'sordo.cjs')
  writeFileSync(sordo, String.raw`
process.stdin.once('data', () => {
  process.stdin.destroy()
  process.stderr.write('me quedé sin memoria\n')
  setTimeout(() => process.exit(7), 120)
})
`)
  let error: Error | undefined
  const rpc = new RpcLineas('Prueba', process.execPath, [sordo], { cwd: dir, env: process.env }, { alAvisar() {}, alPedir: () => null, alCerrar: (e) => (error = e) })
  const pendiente = rpc.request('hola', {}, 0)
  pendiente.catch(() => {})
  await new Promise((ok) => setTimeout(ok, 60))
  rpc.notify('otro')
  await assert.rejects(pendiente, /Prueba se cerró \(código 7\): me quedé sin memoria\./)
  assert.match(error?.message ?? '', /código 7/)
})
