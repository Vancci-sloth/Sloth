import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { test, type TestContext } from 'node:test'
import { chromium, type Browser, type Page } from 'playwright-core'
import { PROVEEDORES } from '../shared/providers.ts'
import { alReiniciar, type RegistroFlow } from '../shared/flow.ts'
import { segundosWav, wavDePcm } from '../shared/voz.ts'
import { guardar } from './disco.ts'
import { actividadMedios, controlarMedio, esEditor, observar, pasoDePagina } from './actividad-medios.ts'
import { compararVoz, escenasDe, medios, unirTomas } from './medios.ts'
import { herramientasHilo } from './herramientas-hilo.ts'
import { mcpSloth } from './instrucciones.ts'
import { presupuestos } from './flow/presupuesto.ts'
import { buscarResultado, coincidentes, firma, recienCreada, tarjetas } from './flow/recuperar.ts'
import { ejecutarStudio } from './voz/index.ts'
import { registroVoces, type Trabajo } from './voz/registro.ts'
import { bajar, esperar } from './flow/pagina.ts'
import { registroFlow } from './flow/registro.ts'
import { chromiumDelSistema } from './chromium.ts'
import { flow } from './flow/index.ts'
import { Sessions } from './sessions.ts'

function carpeta(t: TestContext) {
  const ruta = mkdtempSync(join(tmpdir(), 'sloth-medios-'))
  t.after(() => rmSync(ruta, { recursive: true, force: true, maxRetries: 3 }))
  return ruta
}

async function llamada(datos: object, accion: (req: IncomingMessage, res: ServerResponse) => Promise<boolean>) {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(datos))]), { method: 'POST' })
  const partes: Buffer[] = []
  let status = 0
  const res = Object.assign(new Writable({ write(b, _, fin) { partes.push(b); fin() } }), { writeHead(n: number) { status = n } })
  await accion(req as unknown as IncomingMessage, res as unknown as ServerResponse)
  return { status, datos: JSON.parse(Buffer.concat(partes).toString()) }
}

test('los dos registros de herramientas dan la misma voz y Flow al hilo sin entregar la cuenta', () => {
  const antes = process.env.SLOTH_URL
  try {
    process.env.SLOTH_URL = 'http://127.0.0.1:1'
    const directo = herramientasHilo(false, 'hilo-local')
    const comunes = mcpSloth(false, 'hilo-local')
    for (const nombre of ['voz', 'flow', 'meta']) {
      assert.equal(comunes[nombre].command, directo[nombre].command)
      assert.deepEqual(comunes[nombre].env, { SLOTH_URL: process.env.SLOTH_URL, SLOTH_HILO: 'hilo-local' })
    }
  } finally {
    if (antes === undefined) delete process.env.SLOTH_URL
    else process.env.SLOTH_URL = antes
  }
})

test('cada proveedor puede ejecutar escenas de texto sin herramientas ni visión, conservando el mismo hilo', async (t) => {
  const app = carpeta(t)
  const sesiones = new Sessions(join(app, 'hilos'), () => {}, () => {}, () => {}, () => {})
  t.after(() => sesiones.closeAll())
  const envios: string[][] = []
  const pedir = (...args: string[]) => { envios.push(args); return { id: String(envios.length) } }
  const videos = { actividad: () => [], presupuesto: presupuestos(app), crearEscena: pedir }
  const voz = { actividad: () => [], vocesStudio: () => ['Fola'], crearEscena: pedir }
  let elegido: string | undefined
  const atender = medios(sesiones, videos as unknown as Parameters<typeof medios>[1], voz as unknown as Parameters<typeof medios>[2], async () => [], undefined, async (modelo) => {
    elegido = modelo
    return '{"escenas":["Una flor"]}'
  })
  for (const proveedor of PROVEEDORES) {
    const sesion = sesiones.create({ cardId: 'chat', model: proveedor + ':texto', cwd: app, title: proveedor })
    const borrador = await llamada({ hilo: sesion.id, tipo: 'imagen', texto: 'flor' },
      (req, res) => atender(req, res, new URL('http://localhost/api/medios/redactar')))
    assert.equal(elegido, sesion.model)
    assert.deepEqual(borrador.datos.escenas, ['Una flor'])
    for (const tipo of ['voz', 'imagen', 'video']) {
      const r = await llamada({ hilo: sesion.id, tipo, limite: 20, modelo: tipo === 'imagen' ? 'Nano Banana 3' : 'Veo 3.1 - Lite', formato: '9:16', escenas: [{ numero: 1, texto: 'Una flor', voz: 'Fola' }] },
        (req,res) => atender(req, res, new URL('http://localhost/api/medios/generar')))
      assert.equal(r.status, 200, proveedor)
      assert.equal(envios.at(-1)?.[0], sesion.id)
    }
  }
  assert.equal(envios.length, 3 * PROVEEDORES.length)
  assert.equal(escenasDe('{"escenas":["Luz", "Sol"]}').escenas.length, 2)
  assert.ok(escenasDe('{"escenas":[{"ejecutar":"algo"}]}').aviso)
})

test('un cierre antes del clic confirmado conserva la reserva y nunca reenvía un pedido incierto', (t) => {
  const dir = carpeta(t)
  const antes = presupuestos(dir)
  antes.fijar('h', 15)
  antes.reservar('h','a',10)
  const despues = presupuestos(dir)
  assert.throws(() => despues.reservar('h','b',10), /presupuesto/)
  const pedido: RegistroFlow = { id: 'a', hilo: 'h', modelo: 'Veo 3.1 - Lite', tipo: 'video', fase: 'enviando', salida: 'a.mp4', huella: 'marca', estado: 'generando', creado: Date.now(), cambio: Date.now() }
  assert.equal(alReiniciar(pedido, false, Date.now()).cargo, 'incierto')
  registroFlow(dir).apuntar(pedido)
  assert.equal(registroFlow(dir).pagado('b.mp4', 'marca', 'h')?.id, 'a')
  despues.cerrar('h','a',true)
  despues.cerrar('h','a',true)
  assert.deepEqual(despues.resumen('h'), { limite: 15, gastado: 10, pendiente: 0 })
})

test('se retoma una voz sin enviar y se conserva la enviada sin repetirla ni retener el guion', (t) => {
  const dir = carpeta(t)
  const r = registroVoces(dir, 'a')
  const base: Trabajo = { id: 'a', estado: 'en-fila', cuenta: 'a', voz: 'Fola', palabras: 1, salida: join(dir, 'a.wav'), texto: 'Primera', huella: 'a' }
  r.trabajos.set('a', base)
  r.trabajos.set('b', { ...base, id: 'b', enviado: true, estado: 'generando', texto: 'Segunda' })
  r.guardarFila()
  assert.ok(!readFileSync(join(dir, 'trabajos.json'), 'utf8').includes('Segunda'))
  const despues = registroVoces(dir, 'a')
  assert.deepEqual(despues.fila.map((t) => t.id), ['a'])
  assert.equal(despues.trabajos.get('b')?.estado, 'error')
  assert.equal(registroVoces(dir, 'otra').fila.length, 0)
})

test('el diálogo local conserva las dos tomas y señala una frase repetida u omitida', (t) => {
  const dir = carpeta(t)
  const archivos = ['a.wav','b.wav'].map((n) => join(dir,n))
  for (const ruta of archivos) guardar(ruta, wavDePcm([new Uint8Array(48000)], 24000))
  assert.equal(segundosWav(unirTomas(archivos)), 2.18)
  assert.match(compararVoz('¡Qué tal! <laugh>', 'que tal'), /coincide/)
  assert.match(compararVoz('A B C', 'A B B C'), /Revisa/)
  assert.match(compararVoz('A B C', 'A C'), /Revisa/)
})

test('pausar, intervenir y continuar solo en la página que está ejecutando el pedido', async () => {
  const page = { url: () => 'https://flow.google.com/project/falso', keyboard: { press: async () => {} } } as unknown as Page
  const soltar = observar('h', 'Flow', page)
  const enviar = (accion: string) => llamada({ id: 'h', accion }, controlarMedio)
  assert.equal((await enviar('cerrar')).status, 409)
  await enviar('pausar')
  const pausa = pasoDePagina(page, 'Prueba')
  assert.equal(actividadMedios([]).find((t) => t.id === 'h')?.vista, 'manual')
  assert.equal((await enviar('cerrar')).status, 200)
  await enviar('continuar')
  await pausa
  await enviar('detener')
  await assert.rejects(pasoDePagina(page, 'Prueba'), /espera local/)
  soltar()
  assert.equal((await enviar('ver')).status, 409)
})

const exe = chromiumDelSistema(false)
test('Flow agrega el resultado al principio y carga otras miniaturas antiguas al final', () => {
  const r = { tipo: 'imagen' as const, anteriores: ['a', 'b', 'c'] }
  const galeria = (claves: string[]) => claves.map((clave, indice) => ({ clave, indice, lista: true, video: false, textos: [] }))
  assert.equal(recienCreada(r, galeria(['taza','a','b','c','antigua']))?.clave, 'taza')
  assert.equal(recienCreada(r, galeria(['taza','otra','a','b','c'])), undefined)
  assert.equal(recienCreada(r, galeria(['taza','a','b','c','taza'])), undefined)
  assert.equal(recienCreada(r, galeria(['a','b','c','antigua'])), undefined)
  assert.equal(coincidentes(r, galeria(['taza','a','b','c','antigua'])).length, 0)
})
test('Flow simulado en Chromium distingue las tarjetas, excluye las pendientes y recupera sin generar', { skip: !exe, timeout: 60_000 }, async (t) => {
  const navegador = await chromium.launch({ executablePath: exe, headless: true })
  t.after(() => navegador.close())
  const page = await navegador.newPage()
  const proyecto = 'https://flow.google.com/project/prueba'
  const tile = (id: string) => '<flow-tile-container data-media-id="' + id + '"><flow-video-tile>La flor</flow-video-tile></flow-tile-container>'
  await page.route('**/*', (ruta) => ruta.fulfill({ contentType: 'text/html', body: '<style>flow-tile-container {display:block}</style>' + tile('uno') + tile('dos') + '<flow-tile-container data-media-id="tres"><flow-pending-tile>play_circle</flow-pending-tile></flow-tile-container>' }))
  const r: RegistroFlow = { id: 'a', proyecto, modelo: 'Veo 3.1 - Lite', tipo: 'video', fase: 'descargar', salida: 'video.mp4', huella: 'huella', estado: 'error', creado: 1, cambio: 1, indicacion: firma('La flor') }
  const opciones = await buscarResultado(page, r)
  assert.equal(opciones.opciones?.length, 2)
  assert.equal(coincidentes({ ...r, anteriores: [firma('uno')] }, await tarjetas(page))[0].clave, firma('dos'))
  assert.equal(coincidentes({ ...r, tarjeta: firma('perdida') }, await tarjetas(page)).length, 0)
  await assert.rejects(buscarResultado(page, { ...r, tarjeta: firma('perdida') }, undefined, true), /original/)
  const seleccion = await buscarResultado(page, { ...r, tarjeta: firma('dos') }, undefined, true)
  assert.equal(await seleccion.tarjeta?.getAttribute('data-media-id'), 'dos')
  await assert.rejects(buscarResultado(page, { ...r, proyecto: 'https://otro.test/project/falso' }), /proyecto/)
  // La vista previa borrosa ya está decodificada y todavía no tiene la identidad final.
  await page.setContent('<flow-tile-container><flow-pending-tile><img src="data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="></flow-pending-tile></flow-tile-container>')
  assert.equal((await tarjetas(page))[0].lista, false)
  await page.evaluate(() => {
    setTimeout(() => {
      const img = document.querySelector('img')!
      img.src = URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"></svg>'], { type: 'image/svg+xml' }))
      img.setAttribute('data-media-id', 'definitiva')
      document.querySelector('flow-pending-tile')!.replaceWith(img)
    }, 300)
  })
  await esperar(page, page.locator('flow-tile-container'), 'imagen', '')
  const [final] = await tarjetas(page)
  assert.equal(final.lista, true)
  assert.equal(final.clave, firma('definitiva'))
})

test('el presupuesto se comprueba antes de pulsar Generar y el cargo incierto no pasa a otra cuenta', async (t) => {
  const dir = carpeta(t)
  let clics = 0
  const s = flow(dir, { cuenta: () => 'cuenta', abrirEnEdge: async () => {}, enEdge: (fn) => fn({} as Browser) }, undefined, {
    paginaFlow: async () => ({ close: async () => {} }) as unknown as Page, ponerAportar: async () => {},
    generarEnFlow: async (_b, _p, _url, pedido) => { pedido.reservar!(10, []); clics++; throw new Error('fallo tras el clic') }
  })
  s.presupuesto.fijar('h', 5)
  const pedido = s.crearEscena('h', 'video', 'texto', join(dir,'a.mp4'), 'Veo 3.1 - Lite', '9:16', 20)
  await new Promise((ok) => setImmediate(ok))
  assert.equal(clics, 0)
  assert.match(s.actividad().find((p) => p.id === pedido.id)?.aviso ?? '', /presupuesto/)
})

test('la recuperación descarga la creación indicada en Chromium sin tocar Generar', { skip: !exe, timeout: 30_000 }, async (t) => {
  const navegador = await chromium.launch({ executablePath: exe, headless: true })
  t.after(() => navegador.close())
  const page = await navegador.newPage()
  const proyecto = 'https://flow.google.com/project/guardado'
  await page.route('**/*', (ruta) => ruta.fulfill({ contentType: 'text/html', body: `
    <style>flow-tile-container {display:block}</style>
    <button onclick="document.title='envío'">Generar</button>
    <flow-tile-container data-media-id="primer"><flow-video-tile>Uno</flow-video-tile></flow-tile-container>
    <flow-tile-container data-media-id="segundo" oncontextmenu="document.querySelector('a').hidden=false;return false"><flow-video-tile>Dos</flow-video-tile></flow-tile-container>
    <a role="menuitem" hidden download="dos.mp4" href="data:video/mp4;base64,RG9z"><mat-icon>download</mat-icon></a>
  ` }))
  const r: RegistroFlow = { id: 'dos', proyecto, tarjeta: firma('segundo'), modelo: 'Veo 3.1 - Lite', tipo: 'video', fase: 'descargar', salida: 'dos.mp4', huella: 'huella', estado: 'error', creado: 1, cambio: 1 }
  const { tarjeta } = await buscarResultado(page, r, undefined, true)
  assert.ok(tarjeta)
  const archivo = await bajar(page, tarjeta, carpeta(t))
  assert.equal(readFileSync(archivo, 'utf8'), 'Dos')
  assert.equal(await page.title(), '')
  await page.setContent('<flow-tile-container><video poster="/preview?mediaId=a&sig=1"></video></flow-tile-container><flow-tile-container><video poster="/preview?mediaId=b&sig=2"></video></flow-tile-container>')
  const [a, b] = await tarjetas(page)
  assert.notEqual(a.clave, b.clave)
  assert.equal(a.clave, firma('/preview?mediaId=a'))
})

test('un historial ilegible conserva el original e impide gastos nuevos', (t) => {
  const dir = carpeta(t)
  for (const nombre of ['trabajos', 'presupuestos']) guardar(join(dir, nombre + '.json'), '{')
  assert.throws(() => presupuestos(dir).reservar('h', 'a', 5), /presupuestos/)
  assert.match(registroFlow(dir).error ?? '', /historial/)
  assert.throws(() => registroVoces(dir, 'a').guardarFila(), /historial/)
  assert.equal(readFileSync(join(dir, 'trabajos.json'), 'utf8'), '{')
})

test('AI Studio puede terminar por el reproductor sin depender del nombre de una respuesta', { skip: !exe, timeout: 45_000 }, async (t) => {
  const navegador = await chromium.launch({ executablePath: exe, headless: true })
  t.after(() => navegador.close())
  const page = await navegador.newPage()
  const wav = Buffer.from(wavDePcm([new Uint8Array(48000)], 24000)).toString('base64')
  await page.setContent(`<button onclick="document.title+='x';document.querySelector('audio').src='data:audio/wav;base64,${wav}'">Ejecutar</button><audio preload="auto"></audio>`)
  assert.equal(await ejecutarStudio(page), undefined)
  assert.equal(await page.title(), 'x')
})

test('las capturas se limitan al editor del sitio activo', () => {
  assert.ok(esEditor('AI Studio', 'https://aistudio.google.com/generate-speech'))
  assert.ok(esEditor('Flow', 'https://flow.google.com/project/abc'))
  assert.ok(esEditor('Vids', 'https://docs.google.com/videos/d/abc/edit'))
  assert.ok(esEditor('Meta', 'https://muse.ai/thread/new'))
  assert.ok(!esEditor('Flow', 'https://accounts.google.com/project/abc'))
  assert.ok(!esEditor('Flow', 'https://flow.google.com/signin?next=/project/abc'))
  assert.ok(!esEditor('AI Studio', 'https://aistudio.google.com/welcome'))
  assert.ok(!esEditor('Vids', 'https://docs.google.com/document/d/abc/edit'))
})
