import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve, sep } from 'node:path'
import test, { type TestContext } from 'node:test'
import { huella } from './disco.ts'
import { descripcionShort, tituloShort, youtubeShorts } from './redes/youtube.ts'

const URL_SUBIDA = 'https://www.googleapis.com/upload/youtube/v3/videos?upload_id=prueba'
const canal = { cuenta: () => ({ id: 'UC1', nombre: 'Mi canal' }), token: async () => 'prueba' }

function preparar(t: TestContext) {
  const base = resolve('data')
  mkdirSync(base, { recursive: true })
  const app = mkdtempSync(join(base, 'prueba-shorts-'))
  t.after(() => { assert.ok(app.startsWith(base + sep)); rmSync(app, { recursive: true, force: true }) })
  const ruta = join(app, 'corte.mp4')
  writeFileSync(ruta, Buffer.alloc(300, 7))
  return { app, ruta }
}
const nav = async () => { throw new Error('YouTube no usa el navegador') }

test('el título cabe en los 100 caracteres de YouTube, y la descripción lleva los hashtags y #Shorts', () => {
  assert.equal(tituloShort('Pidió frenar a los hackers. El hacker era él.'), 'Pidió frenar a los hackers. El hacker era él.')
  const largo = 'Prometió que su IA haría todo el trabajo de la oficina sin errores. Al día siguiente borró la base de datos de la empresa entera.'
  assert.equal(tituloShort(largo), 'Prometió que su IA haría todo el trabajo de la oficina sin errores.')
  assert.ok([...tituloShort('a '.repeat(80))].length <= 100)
  assert.equal(descripcionShort('Texto <con> signos', ['IA', 'shorts']), 'Texto con signos\n\n#IA #Shorts')
})

test('no publica Shorts hasta que se activa, y pide el canal de YouTube conectado', async (t) => {
  const { app } = preparar(t)
  const sinCanal = youtubeShorts(app, { cuenta: () => null, token: canal.token })
  await assert.rejects(sinCanal.token!('si'), /conecta tu canal/)
  const red = youtubeShorts(app, canal)
  assert.deepEqual(await red.cuenta(nav), { cuenta: null })
  assert.equal(await red.token!('si'), 'Mi canal')
  assert.deepEqual(await red.cuenta(nav), { cuenta: 'Mi canal' })
  assert.equal(await red.token!(null), null)
  assert.deepEqual(await youtubeShorts(app, canal).cuenta(nav), { cuenta: null })
})

test('sube el Short privado con su hora, y al moverlo solo cambia la hora', async (t) => {
  const { app, ruta } = preparar(t)
  const red = youtubeShorts(app, canal)
  await red.token!('si')
  const llamadas: string[] = []
  let publishAt = ''
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => {
    llamadas.push(`${init.method ?? 'GET'} ${url.split('?')[0].split('/').pop()}`)
    if (init.method === 'POST') {
      const b = JSON.parse(String(init.body))
      assert.equal(b.status.privacyStatus, 'private')
      assert.equal(b.snippet.title, 'Pidió frenar a los hackers.')
      assert.match(b.snippet.description, /#IA #Shorts$/)
      assert.equal(b.status.selfDeclaredMadeForKids, false)
      assert.equal(b.status.containsSyntheticMedia, true)
      publishAt = b.status.publishAt
      return new Response(null, { headers: { location: URL_SUBIDA } })
    }
    if (url === URL_SUBIDA) return Response.json({ id: 'short-1' })
    if (init.method === 'PUT') {
      const status = JSON.parse(String(init.body)).status
      // Al cambiar la hora, lo declarado sigue igual: YouTube borraría lo que no se manda.
      assert.equal(status.containsSyntheticMedia, true)
      assert.equal(status.selfDeclaredMadeForKids, false)
      publishAt = status.publishAt
      return Response.json({})
    }
    return Response.json({ items: [{ id: 'short-1', status: { privacyStatus: 'private', publishAt } }] })
  })
  const p = { ruta, huella: huella(ruta), texto: 'Pidió frenar a los hackers.', tags: ['IA'], cuando: '2099-01-02 12:00', ref: 'r1', reintento: false, sintetico: true }
  await red.programar(nav, p)
  assert.equal(Date.parse(publishAt), new Date('2099-01-02T12:00').getTime())
  assert.deepEqual(llamadas, ['POST videos', 'PUT videos'])
  // «Pasar al ritmo nuevo»: el mismo `ref`, otra hora. No se sube otra vez.
  llamadas.length = 0
  await red.programar(nav, { ...p, cuando: '2099-01-03 18:00', reintento: true })
  assert.deepEqual(llamadas, ['GET videos', 'PUT videos'])
  assert.equal(Date.parse(publishAt), new Date('2099-01-03T18:00').getTime())
  // Con el archivo ya en la Papelera (salió en todas las redes), moverlo otra vez tampoco lo pide.
  rmSync(ruta)
  llamadas.length = 0
  await red.programar(nav, { ...p, cuando: '2099-01-04 12:00', reintento: true })
  assert.deepEqual(llamadas, ['GET videos', 'PUT videos'])
  assert.equal(Date.parse(publishAt), new Date('2099-01-04T12:00').getTime())
  assert.ok(existsSync(join(app, 'data', 'redes', 'youtube.json')))
})

test('ve qué ya salió o qué rechazó YouTube, y quitar borra el video del canal', async (t) => {
  const { app } = preparar(t)
  mkdirSync(join(app, 'data', 'redes'), { recursive: true })
  const subida = (id: string) => ({ canal: 'UC1', id, estado: 'terminado', enviados: 1, total: 1, datos: { titulo: 'x', descripcion: '', privacidad: 'private', infantil: false, sintetico: false } })
  writeFileSync(join(app, 'data', 'redes', 'youtube.json'), JSON.stringify({ activo: true, subidas: { a: subida('va'), b: subida('vb'), c: subida('vc'), d: subida('vd') } }))
  const borrados: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => {
    if (init.method === 'DELETE') return borrados.push(new URL(url).searchParams.get('id')!), new Response(null, { status: 204 })
    return Response.json({ items: [
      { id: 'va', status: { privacyStatus: 'public' } },
      { id: 'vb', status: { privacyStatus: 'private', uploadStatus: 'rejected', rejectionReason: 'duplicate' } },
      { id: 'vd', status: { privacyStatus: 'private', uploadStatus: 'processed' } },
    ] })
  })
  const red = youtubeShorts(app, canal)
  const estados = await red.estados!()
  assert.deepEqual(estados.a, { estado: 'publicado' })
  assert.equal(estados.b?.estado, 'error')
  assert.match(estados.c && 'error' in estados.c ? estados.c.error : '', /Ya no está/)
  assert.equal(estados.d, undefined)
  await red.quitar!('d')
  assert.deepEqual(borrados, ['vd'])
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(app, 'data', 'redes', 'youtube.json'), 'utf8')).subidas), ['b', 'c'])
})

test('lo subido a un canal se borra al perder su permiso, o si el conectado es otro', async (t) => {
  const { app } = preparar(t)
  mkdirSync(join(app, 'data', 'redes'), { recursive: true })
  const archivo = join(app, 'data', 'redes', 'youtube.json')
  const subida = (canal: string, id: string) => ({ canal, id, estado: 'terminado', enviados: 1, total: 1, datos: { titulo: 'x', descripcion: '', privacidad: 'private', infantil: false, sintetico: false } })
  writeFileSync(archivo, JSON.stringify({ activo: true, subidas: { a: subida('UC1', 'va'), b: subida('UC2', 'vb'), c: subida('UC3', 'vc') } }))
  t.mock.method(globalThis, 'fetch', async () => Response.json({ items: [{ id: 'va', status: { privacyStatus: 'private', uploadStatus: 'processed' } }] }))
  let olvidar!: (canal: string) => void
  const red = youtubeShorts(app, { ...canal, alOlvidar: (f) => { olvidar = f } })
  const guardadas = () => Object.keys(JSON.parse(readFileSync(archivo, 'utf8')).subidas)
  // Sloth perdió el permiso del canal UC3: lo suyo se borra al momento.
  olvidar('UC3')
  assert.deepEqual(guardadas(), ['a', 'b'])
  // El conectado es UC1: lo de UC2 ya no se puede volver a leer, y se borra.
  await red.estados!()
  assert.deepEqual(guardadas(), ['a'])
  // Sin canal conectado al abrir (lo dejó una versión anterior al desconectar), no queda nada.
  youtubeShorts(app, { cuenta: () => null, token: canal.token })
  assert.deepEqual(guardadas(), [])
})

test('el título y la descripción caben en YouTube aunque el texto sea larguísimo o traiga emojis', () => {
  const titulo = tituloShort('😀'.repeat(150))
  assert.ok([...titulo].length <= 100)
  // Sin medio emoji suelto: cada unidad alta de UTF-16 va con su pareja.
  assert.doesNotMatch(titulo, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/)
  const descripcion = descripcionShort('ñ'.repeat(4000) + ' <b>', ['IA', 'Claude'])
  assert.ok(Buffer.byteLength(descripcion) <= 5000, `${Buffer.byteLength(descripcion)} bytes`)
  assert.match(descripcion, /…\n\n#IA #Claude #Shorts$/)
  assert.doesNotMatch(descripcion, /[<>]/)
  assert.ok(Buffer.byteLength(descripcionShort('x', Array.from({ length: 900 }, (_, i) => `Etiqueta${i}`))) <= 5000)
})

test('un reintento que abre otra sesión de subida lleva la hora nueva, no la del intento que falló', async (t) => {
  const { app, ruta } = preparar(t)
  const red = youtubeShorts(app, canal)
  await red.token!('si')
  let caido = true
  const horas: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => {
    if (init.method === 'POST') {
      horas.push(JSON.parse(String(init.body)).status.publishAt)
      // El primer intento no llega a abrir la sesión.
      if (caido) return Response.json({}, { status: 503 })
      return new Response(null, { headers: { location: URL_SUBIDA } })
    }
    if (url === URL_SUBIDA) return Response.json({ id: 'short-1' })
    throw new Error(`Petición inesperada: ${init.method} ${url}`)
  })
  const p = { ruta, huella: huella(ruta), texto: 'Texto', tags: [], cuando: '2099-01-02 12:00', ref: 'r1', reintento: false }
  await assert.rejects(red.programar(nav, p), /503/)
  caido = false
  // «Reintentar» le da otro hueco: esa es la hora con que YouTube lo tiene que publicar.
  await red.programar(nav, { ...p, cuando: '2099-01-05 16:00', reintento: true })
  assert.equal(horas.length, 2)
  assert.equal(Date.parse(horas[1]), new Date('2099-01-05T16:00').getTime())
})

test('quitar una subida cortada que sí llegó a YouTube borra el video del canal', async (t) => {
  const { app, ruta } = preparar(t)
  const red = youtubeShorts(app, canal)
  await red.token!('si')
  let quitando = false
  const borrados: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => {
    if (init.method === 'POST') return new Response(null, { headers: { location: URL_SUBIDA } })
    if (url === URL_SUBIDA) {
      // El último bloque llega a Google, pero la respuesta se pierde, y también al comprobarlo: la red se cayó.
      if (!quitando) throw new TypeError('fetch failed')
      return Response.json({ id: 'short-perdido' })
    }
    if (init.method === 'DELETE') return borrados.push(new URL(url).searchParams.get('id')!), new Response(null, { status: 204 })
    throw new Error(`Petición inesperada: ${init.method} ${url}`)
  })
  const p = { ruta, huella: huella(ruta), texto: 'Texto', tags: [], cuando: '2099-01-02 12:00', ref: 'r1', reintento: false }
  await assert.rejects(red.programar(nav, p))
  quitando = true
  await red.quitar!('r1')
  assert.deepEqual(borrados, ['short-perdido'])
  assert.deepEqual(JSON.parse(readFileSync(join(app, 'data', 'redes', 'youtube.json'), 'utf8')).subidas, {})
})

test('quitar una subida que no terminó no borra nada del canal', async (t) => {
  const { app } = preparar(t)
  mkdirSync(join(app, 'data', 'redes'), { recursive: true })
  writeFileSync(join(app, 'data', 'redes', 'youtube.json'), JSON.stringify({ activo: true, subidas: { r1: { canal: 'UC1', url: URL_SUBIDA, estado: 'subiendo', enviados: 100, total: 300, datos: { titulo: 'x', descripcion: '', privacidad: 'private', infantil: false, sintetico: false } } } }))
  const pedidas: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit = {}) => {
    pedidas.push(`${init.method} ${url}`)
    if (url === URL_SUBIDA) return new Response(null, { status: 308, headers: { range: 'bytes=0-99' } })
    throw new Error(`Petición inesperada: ${init.method} ${url}`)
  })
  await youtubeShorts(app, canal).quitar!('r1')
  assert.deepEqual(pedidas, [`PUT ${URL_SUBIDA}`])
  assert.deepEqual(JSON.parse(readFileSync(join(app, 'data', 'redes', 'youtube.json'), 'utf8')).subidas, {})
})
