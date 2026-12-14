import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { test } from 'node:test'
import { setTimeout as esperar } from 'node:timers/promises'
import { IMAGEN_MYSTIC, MODELO_MEJORA, type TrabajoMagnific } from '../shared/magnific.ts'
import { flow } from './flow/index.ts'
import { magnific, mensajeDeMagnific } from './magnific.ts'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2WQAAAAASUVORK5CYII=', 'base64')
/** Lo justo para que pase por MP4: la caja `ftyp` al principio. */
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(200, 7)])
const API = 'https://api.magnific.com'

/** Una API de Magnific de mentira: cada pedido termina en la segunda consulta, y lo hecho se baja de `cdn`. */
function magnificFalso(o: { llaves?: string[]; falla?: boolean; resultado?: Buffer } = {}) {
  const llaves = o.llaves ?? ['buena']
  const pedidos: { ruta: string; cuerpo: Record<string, unknown> }[] = []
  const consultas = new Map<string, number>()
  const pedir = (async (entrada: string | URL | Request, init?: RequestInit) => {
    const url = String(entrada)
    if (!url.startsWith(API)) {
      if (url.startsWith('https://cdn.magnific.test/')) return new Response(new Uint8Array(o.resultado ?? PNG))
      return fetch(url, init) // el enlace temporal del video, en 127.0.0.1
    }
    const llave = (init?.headers as Record<string, string>)['x-magnific-api-key']
    if (!llaves.includes(llave)) return Response.json({ message: 'Invalid API key' }, { status: 401 })
    const ruta = url.slice(API.length)
    if (init?.method === 'POST') {
      pedidos.push({ ruta, cuerpo: JSON.parse(String(init.body)) })
      return Response.json({ data: { task_id: `t${pedidos.length}`, status: 'CREATED', generated: [] } })
    }
    const tarea = /\/(t\d+)$/.exec(ruta)?.[1]
    if (!tarea) return Response.json({ data: [] })
    const n = (consultas.get(tarea) ?? 0) + 1
    consultas.set(tarea, n)
    if (n < 2) return Response.json({ data: { task_id: tarea, status: 'IN_PROGRESS', generated: [] } })
    if (o.falla) return Response.json({ data: { task_id: tarea, status: 'FAILED', generated: [] } })
    return Response.json({ data: { task_id: tarea, status: 'COMPLETED', generated: [`https://cdn.magnific.test/${tarea}`] } })
  }) as typeof fetch
  return { pedir, pedidos, consultas }
}

function llaveEnMemoria(inicial = '') {
  let valor = inicial
  return { leer: () => valor, escribir: (v: string | null) => void (valor = v ?? '') }
}

/** Llama a la API como lo haría el servidor y devuelve el estado y el JSON. */
async function llamar(servicio: { api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> }, ruta: string, cuerpo?: object) {
  const req = Object.assign(Readable.from(cuerpo ? [Buffer.from(JSON.stringify(cuerpo))] : []), { method: cuerpo ? 'POST' : 'GET', url: ruta })
  const partes: Buffer[] = []
  let status = 0
  const res = Object.assign(new Writable({ write(t: Buffer, _e, listo) { partes.push(t); listo() } }), { writeHead(c: number) { status = c } })
  assert.equal(await servicio.api(req as unknown as IncomingMessage, res as unknown as ServerResponse, new URL(ruta, 'http://sloth')), true)
  return { status, datos: JSON.parse(Buffer.concat(partes).toString() || 'null') }
}

const rapido = { imagen: 5, video: 5 }

test('los errores de Magnific se dicen en palabras de quien los lee', () => {
  assert.match(mensajeDeMagnific(401, ''), /no aceptó tu llave/)
  assert.match(mensajeDeMagnific(403, 'Insufficient credits'), /no tiene créditos/)
  assert.match(mensajeDeMagnific(429, ''), /límite de pedidos/)
  assert.match(mensajeDeMagnific(400, 'scale_factor must be 2-16'), /no aceptó el pedido: scale_factor/)
  assert.match(mensajeDeMagnific(503, ''), /respondió 503/)
})

test('la llave se prueba contra Magnific antes de guardarse, y se puede quitar', async () => {
  const app = await mkdtemp(join(tmpdir(), 'sloth-magnific-'))
  try {
    const llave = llaveEnMemoria()
    const servicio = magnific({ app, llave, ...magnificFalso(), pausas: rapido })
    assert.deepEqual((await llamar(servicio, '/api/magnific')).datos.conectada, false)
    const mala = await llamar(servicio, '/api/magnific/llave', { llave: 'mala' })
    assert.equal(mala.status, 400)
    assert.match(mala.datos.error, /no aceptó esa llave/)
    assert.equal(llave.leer(), '')
    assert.equal((await llamar(servicio, '/api/magnific/llave', { llave: 'con espacio' })).status, 400)
    const buena = await llamar(servicio, '/api/magnific/llave', { llave: ' buena ' })
    assert.deepEqual(buena.datos, { conectada: true, final: 'uena' })
    assert.equal(llave.leer(), 'buena')
    assert.deepEqual((await llamar(servicio, '/api/magnific/llave', { llave: null })).datos, { conectada: false })
    // Sin llave no se pide nada.
    const sin = await llamar(servicio, '/api/magnific/trabajos', { tipo: 'mystic', prompt: 'a fox', salida: join(app, 'zorro.png') })
    assert.equal(sin.status, 400)
    assert.match(sin.datos.error, /Falta la llave/)
  } finally {
    await rm(app, { recursive: true, force: true })
  }
})

test('mejorar una imagen: la manda en base64 con su escala, espera a Magnific y baja el resultado con su huella', async () => {
  const app = await mkdtemp(join(tmpdir(), 'sloth-magnific-'))
  try {
    const falso = magnificFalso()
    const servicio = magnific({ app, llave: llaveEnMemoria('buena'), ...falso, pausas: rapido })
    const entrada = join(app, 'foto.jpg')
    await writeFile(entrada, PNG)
    const salida = join(app, 'salida', 'foto-x4.jpg')
    const t = await servicio.hacer({ tipo: 'imagen', entrada, salida, escala: 4, huella: 'magnific-mejora' })
    assert.equal(t.estado, 'lista')
    assert.deepEqual(falso.pedidos, [{ ruta: '/v1/ai/image-upscaler-precision-v2', cuerpo: { image: PNG.toString('base64'), scale_factor: 4 } }])
    assert.deepEqual(await readFile(salida), PNG)
    assert.equal(await readFile(`${salida}.huella`, 'utf8'), 'magnific-mejora')
    assert.equal(existsSync(`${salida}.parte`), false)
    assert.equal(servicio.ocupado(), null)
    // Lo que no es imagen no se manda; y si Magnific dice que falló, el motivo llega a quien esperaba.
    await writeFile(join(app, 'texto.jpg'), 'hola')
    await assert.rejects(servicio.hacer({ tipo: 'imagen', entrada: join(app, 'texto.jpg'), salida: join(app, 'x.jpg') }), /no es una imagen/)
    const fallida = magnific({ app: join(app, 'otra'), llave: llaveEnMemoria('buena'), ...magnificFalso({ falla: true }), pausas: rapido })
    await assert.rejects(fallida.hacer({ tipo: 'imagen', entrada, salida: join(app, 'y.jpg') }), /no pudo mejorar la imagen/)
    assert.equal(existsSync(join(app, 'y.jpg')), false)
  } finally {
    await rm(app, { recursive: true, force: true })
  }
})

test('lo que ya tenía número en Magnific se retoma tras un cierre sin pedirlo otra vez', async () => {
  const app = await mkdtemp(join(tmpdir(), 'sloth-magnific-'))
  try {
    const salida = join(app, 'mystic.jpg')
    const quedo: TrabajoMagnific = { id: '1-a', tipo: 'mystic', estado: 'generando', salida, prompt: 'a fox', formato: '9:16', tarea: 't7', creado: 1 }
    const enFila: TrabajoMagnific = { id: '2-b', tipo: 'mystic', estado: 'en-fila', salida: join(app, 'otra.jpg'), prompt: 'a cat', formato: '1:1', creado: 2 }
    await mkdir(join(app, 'data', 'magnific'), { recursive: true })
    await writeFile(join(app, 'data', 'magnific', 'trabajos.json'), JSON.stringify([quedo, enFila]))
    const falso = magnificFalso()
    const servicio = magnific({ app, llave: llaveEnMemoria('buena'), ...falso, pausas: rapido })
    assert.match(servicio.ocupado() ?? '', /Magnific está trabajando/)
    const visto = await llamar(servicio, '/api/magnific/trabajos/1-a?esperar=5')
    assert.equal(visto.datos.estado, 'lista')
    assert.equal((await llamar(servicio, '/api/magnific/trabajos/2-b?esperar=5')).datos.estado, 'lista')
    // Solo se mandó el que no tenía número; al otro solo se le preguntó.
    assert.deepEqual(falso.pedidos, [{ ruta: '/v1/ai/mystic', cuerpo: { prompt: 'a cat', aspect_ratio: 'square_1_1', resolution: '2k' } }])
    assert.equal(falso.consultas.get('t7'), 2)
    assert.deepEqual(await readFile(salida), PNG)
    assert.equal((await llamar(servicio, '/api/magnific/trabajos/no-existe')).status, 404)
  } finally {
    await rm(app, { recursive: true, force: true })
  }
})

test('el video de la Entrega se sirve un rato por un enlace temporal y lo mejorado queda en magnific/', async () => {
  const app = await mkdtemp(join(tmpdir(), 'sloth-magnific-'))
  const carpeta = join(app, 'video')
  try {
    await mkdir(join(carpeta, 'out'), { recursive: true })
    await writeFile(join(carpeta, 'out', 'video-vertical.mp4'), MP4)
    const falso = magnificFalso({ resultado: MP4 })
    let cerrado = 0
    let servido: Buffer | undefined
    let rango: Response | undefined
    const pedir = (async (entrada: string | URL | Request, init?: RequestInit) => {
      const r = await falso.pedir(entrada, init)
      // Cuando Magnific recibe el pedido, «baja» el video del enlace: entero y a trozos.
      if (init?.method === 'POST' && String(entrada).endsWith('/v1/ai/video-upscaler')) {
        const enlace = falso.pedidos.at(-1)!.cuerpo.video as string
        servido = Buffer.from(await (await fetch(enlace)).arrayBuffer())
        rango = await fetch(enlace, { headers: { range: 'bytes=4-11' } })
        assert.equal((await fetch(enlace.replace('video.mp4', 'otro.mp4'))).status, 404)
      }
      return r
    }) as typeof fetch
    const servicio = magnific({
      app,
      carpeta: (id) => (id === 'hilo-1' ? carpeta : undefined),
      llave: llaveEnMemoria('buena'),
      pedir,
      pausas: rapido,
      abrirTunel: async (puerto) => ({ url: `http://127.0.0.1:${puerto}`, cerrado: new Promise(() => {}), cerrar: () => void cerrado++ })
    })
    const ruta = '/api/sessions/hilo-1/magnific'
    assert.equal((await llamar(servicio, `${ruta}?ruta=../fuera.mp4`)).status, 404)
    assert.deepEqual((await llamar(servicio, `${ruta}?ruta=out/video-vertical.mp4`)).datos, { conectada: true, hechos: [] })
    assert.equal((await llamar(servicio, ruta, { ruta: 'out/video-vertical.mp4', resolucion: '8k' })).status, 400)
    const pedido = await llamar(servicio, ruta, { ruta: 'out/video-vertical.mp4', resolucion: '4k' })
    assert.equal(pedido.status, 200)
    assert.ok(pedido.datos.trabajo)
    let vista
    for (let i = 0; i < 100; i++) {
      vista = (await llamar(servicio, `${ruta}?ruta=out/video-vertical.mp4`)).datos
      if (!vista.trabajo) break
      await esperar(20)
    }
    assert.deepEqual(vista.hechos.map((h: { resolucion: string; ruta: string }) => [h.resolucion, h.ruta]), [['4k', 'magnific/video-vertical-4k.mp4']])
    assert.equal(falso.pedidos[0].ruta, '/v1/ai/video-upscaler')
    assert.equal(falso.pedidos[0].cuerpo.resolution, '4k')
    assert.match(String(falso.pedidos[0].cuerpo.video), /^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{36}\/video\.mp4$/)
    assert.deepEqual(servido, MP4)
    assert.equal(rango?.status, 206)
    assert.equal(rango?.headers.get('content-range'), `bytes 4-11/${MP4.length}`)
    assert.deepEqual(Buffer.from(await rango!.arrayBuffer()), Buffer.from('ftypisom'))
    assert.equal(cerrado, 1)
    assert.deepEqual(await readFile(join(carpeta, 'magnific', 'video-vertical-4k.mp4')), MP4)
  } finally {
    await rm(app, { recursive: true, force: true })
  }
})

test('el estudio de Imágenes mejora una de la galería y crea con Mystic por la fila de Magnific', async () => {
  const app = await mkdtemp(join(tmpdir(), 'sloth-magnific-'))
  try {
    const falso = magnificFalso()
    const llave = llaveEnMemoria()
    const fila = magnific({ app, llave, ...falso, pausas: rapido })
    const estudio = flow(app, { cuenta: () => null, enEdge: async () => { throw new Error('No debe abrir Google Flow') }, abrirEnEdge: async () => {} }, {
      async preparar() { return { texto: '' } },
      async chatgpt() { return PNG },
      magnific: { conectada: fila.conectada, hacer: fila.hacer }
    })
    const pedir = async (ruta: string, cuerpo?: object) => {
      const req = Object.assign(Readable.from(cuerpo ? [Buffer.from(JSON.stringify(cuerpo))] : []), { method: cuerpo ? 'POST' : 'GET', url: ruta })
      const partes: Buffer[] = []
      let status = 0
      const res = Object.assign(new Writable({ write(t: Buffer, _e, listo) { partes.push(t); listo() } }), { writeHead(c: number) { status = c } })
      assert.equal(await estudio.api(req as unknown as IncomingMessage, res as unknown as ServerResponse, ruta.split('?')[0]), true)
      return { status, datos: JSON.parse(Buffer.concat(partes).toString() || 'null') }
    }
    const base = '/api/flow/estudio'
    const imagenes = join(app, 'data', 'imagenes')
    await mkdir(imagenes, { recursive: true })
    const id = '1795276800000-abc123abc123'
    await writeFile(join(imagenes, `${id}.json`), JSON.stringify({ id, prompt: 'Un faro', estilo: 'libre', modelo: 'chatgpt', formato: '1:1', creada: 1795276800000 }))
    await writeFile(join(imagenes, `${id}.jpg`), PNG)
    await writeFile(join(imagenes, `${id}.jpg.huella`), 'chatgpt')
    const mejora = { prompt: 'x', estilo: 'libre', formato: '1:1', modelo: MODELO_MEJORA, origen: id, escala: 4 }
    // Sin llave, no; con ella, solo con una imagen de partida, sin marcas y con una escala que exista.
    assert.equal((await pedir(base)).datos.magnific, false)
    assert.equal((await pedir(base, mejora)).status, 409)
    llave.escribir('buena')
    assert.equal((await pedir(base)).datos.magnific, true)
    assert.equal((await pedir(base, { ...mejora, origen: undefined })).status, 400)
    assert.equal((await pedir(base, { ...mejora, escala: 3 })).status, 400)
    assert.equal((await pedir(base, { ...mejora, marcas: [{ x: 1, y: 1, ancho: 5, alto: 5 }] })).status, 400)
    assert.equal((await pedir(base, { prompt: 'a lighthouse', estilo: 'libre', formato: '1:1', modelo: IMAGEN_MYSTIC, origen: id })).status, 400)
    const mejorada = await pedir(base, mejora)
    assert.equal(mejorada.status, 200)
    assert.equal(mejorada.datos.prompt, 'Mejorar la resolución ×4 con Magnific')
    const creada = await pedir(base, { prompt: 'Un faro de noche', estilo: 'realista', formato: '9:16', modelo: IMAGEN_MYSTIC })
    assert.equal(creada.status, 200)
    let estado
    for (let i = 0; i < 100; i++) {
      estado = (await pedir(base)).datos
      if (!estado.pedidos.length) break
      await esperar(20)
    }
    assert.deepEqual(estado.pedidos, [])
    const hechas = new Map(estado.imagenes.map((i: { id: string; modelo: string; escala?: number }) => [i.id, i]))
    assert.equal((hechas.get(mejorada.datos.id) as { escala?: number }).escala, 4)
    assert.equal((hechas.get(creada.datos.id) as { modelo: string }).modelo, IMAGEN_MYSTIC)
    assert.equal(await readFile(join(imagenes, `${mejorada.datos.id}.jpg.huella`), 'utf8'), MODELO_MEJORA)
    const [aMejorar, aCrear] = falso.pedidos
    assert.equal(aMejorar.ruta, '/v1/ai/image-upscaler-precision-v2')
    assert.equal(aMejorar.cuerpo.scale_factor, 4)
    assert.equal(aCrear.ruta, '/v1/ai/mystic')
    assert.equal(aCrear.cuerpo.aspect_ratio, 'social_story_9_16')
    assert.match(String(aCrear.cuerpo.prompt), /Instrucción original del usuario: Un faro de noche/)
  } finally {
    await rm(app, { recursive: true, force: true })
  }
})
