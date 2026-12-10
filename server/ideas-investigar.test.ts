import assert from 'node:assert/strict'
import { test } from 'node:test'
import { esReciente, leerBusqueda } from './ideas/investigar.ts'
import { traer } from './radar/leer.ts'

test('una búsqueda sin videos con vistas no cuenta como hecha y se repite la vuelta siguiente', () => {
  const ahora = Date.now()
  // yt-dlp sin `view_count` (o un fallo pasajero que no trae nada): no hay nada que guardar por tres días.
  for (const d of [{ entries: [] }, {}, { entries: [{ id: 'a', title: 'x', duration: 900 }] }]) {
    const { t, vacia } = leerBusqueda('perder grasa', false, d)
    assert.equal(vacia, true)
    assert.equal(t.cortado, true)
    assert.equal(esReciente(t, ahora), false)
  }
})

test('una búsqueda con resultados guarda su caché de tres días', () => {
  const ahora = Date.now()
  const d = { entries: [{ id: 'a', view_count: 1000, duration: 900, channel_id: 'c' }, { id: 'b', view_count: 50, duration: 20 }] }
  const { t, largos, vacia } = leerBusqueda('perder grasa', false, d)
  assert.equal(vacia, false)
  assert.equal(largos.length, 1)
  // Al terminar de abrir sus canales se le quita `cortado`: entonces sí cuenta.
  delete t.cortado
  assert.equal(esReciente(t, ahora), true)
  assert.equal(esReciente({ ...t, visto: ahora - 4 * 864e5 }, ahora), false)
  // Solo cortos también es una búsqueda real: no se repite.
  assert.equal(leerBusqueda('x', false, { entries: [{ id: 'b', view_count: 5, duration: 20 }] }).vacia, false)
})

test('traer corta a 5 MB leyendo por trozos y deja de descargar', async (t) => {
  const trozo = new Uint8Array(1_000_000).fill(97)
  let enviados = 0
  let cancelado = false
  const cuerpo = new ReadableStream<Uint8Array>({
    pull(c) {
      enviados++
      // Un cuerpo «sin fin»: si se leyera entero, no acabaría nunca.
      c.enqueue(trozo)
    },
    cancel() {
      cancelado = true
    }
  })
  const original = globalThis.fetch
  globalThis.fetch = (async () => new Response(cuerpo, { headers: { 'content-type': 'text/html' } })) as typeof fetch
  t.after(() => void (globalThis.fetch = original))
  const texto = await traer('https://ejemplo.test/')
  assert.equal(texto.length, 5_000_000)
  assert.ok(cancelado)
  assert.ok(enviados <= 7, `pidió ${enviados} trozos`)
})

test('traer devuelve entera una página chica', async (t) => {
  const original = globalThis.fetch
  globalThis.fetch = (async () => new Response('<p>hola ñ</p>', { headers: { 'content-type': 'text/html' } })) as typeof fetch
  t.after(() => void (globalThis.fetch = original))
  assert.equal(await traer('https://ejemplo.test/'), '<p>hola ñ</p>')
})
