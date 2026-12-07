import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { after, test, type TestContext } from 'node:test'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import type { AddressInfo } from 'node:net'
import { combinacionUgc, estiloDe, ESTILOS_UGC, fijasUgc, FORMATOS_UGC, guionClipUgc, guionEnteroUgc, MAX_GUION_UGC, modoUgc, PESOS_UGC, PIEZAS_UGC, RESOLUCIONES_UGC, type TrabajoUgc } from '../shared/ugc-estudio.ts'
import { promptAudioUgc, tramosAudioUgc, type AudioUgc, type PalabraUgc } from '../shared/ugc-audio.ts'
import { FORMATOS_VIDEO, MODELOS_VIDEO } from '../shared/flow.ts'
import type { Adaptador, AvanceUgc, PedidoUgc } from './ugc-adaptadores.ts'

// El estudio se prueba en una carpeta de quitar y poner, con el latido corto y un adaptador de mentira: sin red, sin
// llaves y sin gastar. Las variables van antes de cargar el módulo, que es cuando las lee.
const casa = mkdtempSync(join(tmpdir(), 'sloth-ugc-'))
process.env.SLOTH_UGC_CASA = casa
process.env.SLOTH_UGC_LATIDO = '15'
// La llave de los adaptadores de mentira que la piden: así no se leen (ni se tocan) las de verdad.
process.env.SLOTH_UGC_LLAVE = 'llave-de-prueba'
after(() => rmSync(casa, { recursive: true, force: true, maxRetries: 3 }))
// Los audios del Audio Studio que se adjuntan, también en su carpeta de quitar y poner.
const casaAudios = mkdtempSync(join(tmpdir(), 'sloth-ugc-audios-'))
process.env.SLOTH_UGC_AUDIOS = casaAudios
after(() => rmSync(casaAudios, { recursive: true, force: true, maxRetries: 3 }))

const estudio = await import('./ugc-estudio.ts')
const audios = await import('./ugc-audios.ts')
const { ADAPTADORES, adaptadorDe, ErrorProveedor, esperaDeSubida, MODELO_FLOW, motivoDe, paraQuienMira, pasajero, promptFlow, registrarAdaptadorUgc, TAMANOS_RUNWAY } = await import('./ugc-adaptadores.ts')

/** Lo que el proveedor de mentira contesta a cada pregunta, en orden; la última se repite. */
let guionDeMirar: ((carpeta: string) => AvanceUgc | Promise<AvanceUgc>)[] = []
let empezados = 0
let mirados = 0
let carpetaPedida = ''
/** El guion con que llegó el último pedido al proveedor de mentira. */
let guionPedido: string | undefined
const hecho =(texto: string) => (carpeta: string): AvanceUgc => {
  const archivo = join(carpeta, 'salida-falsa.mp4')
  writeFileSync(archivo, texto)
  return { listo: true, archivo, costo: 'nada, es de mentira' }
}
const generando = (): AvanceUgc => ({ listo: false, aviso: 'El de mentira lo está generando' })
const sinRed = (): AvanceUgc => {
  throw new ErrorProveedor('No se pudo hablar con Falso: fetch failed', 0)
}

const falso: Adaptador = {
  id: 'falso',
  nombre: 'Falso',
  clase: 'referencia',
  que: 'De mentira, para las pruebas.',
  sinLlave: true,
  formatos: FORMATOS_UGC,
  resoluciones: [{ valor: '720p' }],
  usaGuion: true,
  usaEstilo: true,
  piezas: ['foto'],
  estilos: ESTILOS_UGC.map((e) => e.id).filter((e) => e !== 'flow'),
  async empezar(_llave, p) {
    empezados++
    carpetaPedida = p.carpeta ?? ''
    guionPedido = p.guion
    return { trabajo: `remoto-${empezados}` }
  },
  async mirar() {
    const paso = guionDeMirar[Math.min(mirados, guionDeMirar.length - 1)]
    mirados++
    return paso(carpetaPedida)
  }
}
after(registrarAdaptadorUgc(falso))

const PNG = Buffer.from('89504e470d0a1a0a', 'hex')

async function nuevo(extra: Record<string, unknown> = {}): Promise<TrabajoUgc> {
  const t = estudio.crearUgc({ titulo: 'Prueba', proveedor: 'falso', guion: 'Saluda a cámara.', ...extra })
  return estudio.subirUgc(t.id, 'foto', 'image/png', PNG, 'cara.png')
}

const fichaDe = (id: string) => estudio.trabajosUgc().find((t) => t.id === id)!
/** Deja la ficha como la habría dejado otro arranque, u otra versión. */
const escribir = (t: TrabajoUgc, cambios: Partial<TrabajoUgc>) => writeFileSync(join(casa, t.id, 'trabajo.json'), JSON.stringify({ ...t, hayVideo: undefined, estimado: undefined, ...cambios }))

async function hasta(id: string, cuando: (t: TrabajoUgc) => boolean): Promise<TrabajoUgc> {
  for (let i = 0; i < 400; i++) {
    const t = fichaDe(id)
    if (t && cuando(t)) return t
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error(`No llegó: se quedó en ${JSON.stringify(fichaDe(id))}`)
}

function preparar(pasos: typeof guionDeMirar) {
  guionDeMirar = pasos
  empezados = 0
  mirados = 0
  guionPedido = undefined
}

test('un fallo pasajero al preguntar no tira el trabajo: se vuelve a preguntar', async () => {
  preparar([generando, sinRed, sinRed, hecho('video uno')])
  const t = await nuevo()
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(empezados, 1, 'Se mandó más de una vez.')
  assert.equal(readFileSync(join(casa, t.id, 'resultado.mp4'), 'utf8'), 'video uno')
  assert.equal(fin.remoto, undefined, 'Al terminar ya no hay nada que retomar.')
  assert.equal(fin.costo, 'nada, es de mentira')
  assert.ok(estudio.estudioUgc().trabajos.find((x) => x.id === t.id)!.hayVideo)
})

test('si la red no vuelve, falla guardando el número: reintentar pregunta por él y no vuelve a mandar', async () => {
  preparar([sinRed])
  const t = await nuevo()
  await estudio.generarUgc(t.id)
  const fallo = await hasta(t.id, (x) => x.estado === 'error')
  assert.match(fallo.error!, /sin pagar de nuevo/)
  assert.equal(fallo.remoto, 'remoto-1')
  assert.equal(empezados, 1)
  // Reintentar: el proveedor ya lo tenía.
  guionDeMirar = [hecho('recogido')]
  mirados = 0
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || (x.estado === 'error' && x.error !== fallo.error))
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(empezados, 1, 'Reintentar volvió a mandarlo (y a cobrarlo).')
})

test('lo que el proveedor da por perdido es definitivo y olvida el número', async () => {
  preparar([() => ({ listo: false, error: 'Falso no pudo generarlo.' })])
  const t = await nuevo()
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'error')
  assert.equal(fin.error, 'Falso no pudo generarlo.')
  assert.equal(fin.remoto, undefined)
})

test('un estado que nadie conoce no espera hasta el tope', async () => {
  preparar([() => ({ listo: false, raro: 'ARCHIVED' })])
  const t = await nuevo()
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'error')
  assert.match(fin.error!, /ARCHIVED/)
  assert.equal(fin.remoto, 'remoto-1', 'El número se queda: puede que sí saliera.')
})

test('tras un cierre, lo que tenía número se retoma sin pagar y lo demás queda como fallido', async () => {
  preparar([hecho('retomado')])
  const conNumero = await nuevo()
  const sinNumero = await nuevo()
  // Como las dejó un Sloth que se cerró a medias.
  escribir(conNumero, { estado: 'generando', remoto: 'de-antes', remotoDe: 'falso' })
  escribir(sinNumero, { estado: 'audio' })
  carpetaPedida = join(casa, conNumero.id)
  assert.equal(estudio.recuperarUgc(0), 1)
  const quieto = fichaDe(sinNumero.id)
  assert.equal(quieto.estado, 'error')
  assert.match(quieto.error!, /no se mandó nada/)
  const fin = await hasta(conNumero.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(empezados, 0, 'Al retomar se volvió a mandar.')
  assert.equal(readFileSync(join(casa, conNumero.id, 'resultado.mp4'), 'utf8'), 'retomado')
  // Y el que quedó fallido ya no está atascado: se puede borrar.
  await estudio.borrarUgc(sinNumero.id)
  assert.equal(fichaDe(sinNumero.id), undefined)
})

test('regenerar no pierde el video anterior si el intento nuevo falla', async () => {
  preparar([hecho('el bueno')])
  const t = await nuevo()
  await estudio.generarUgc(t.id)
  await hasta(t.id, (x) => x.estado === 'listo')
  preparar([() => ({ listo: false, error: 'Esta vez no.' })])
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'error')
  assert.equal(empezados, 1, 'Sobre uno listo, generar es una toma nueva.')
  assert.equal(readFileSync(join(casa, t.id, 'resultado.mp4'), 'utf8'), 'el bueno')
  assert.ok(estudio.estudioUgc().trabajos.find((x) => x.id === fin.id)!.hayVideo)
  assert.ok(estudio.archivoUgc(t.id, 'resultado'))
})

test('cancelar corta al que corre, dice lo que pasa con el dinero y guarda el número', async () => {
  preparar([generando])
  const t = await nuevo()
  const otro = await nuevo()
  await estudio.generarUgc(t.id)
  await estudio.generarUgc(otro.id)
  await hasta(t.id, (x) => x.estado === 'generando')
  assert.deepEqual(estudio.estudioUgc().cola, [t.id, otro.id])
  // El que corre no se borra ni se edita: primero se cancela.
  await assert.rejects(estudio.borrarUgc(t.id), /cancélalo primero/)
  await assert.rejects(estudio.editarUgc(t.id, { guion: 'Otro.' }), /corriendo/)
  // El que espera sale de la cola sin más.
  assert.equal(estudio.pararUgc(otro.id).estado, 'borrador')
  estudio.pararUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'borrador')
  assert.match(fin.nota!, /cancelaste/)
  assert.match(fin.nota!, /sin pagar otra vez/)
  assert.equal(fin.remoto, 'remoto-1')
  assert.equal(estudio.ocupadoUgc(), null)
  assert.throws(() => estudio.pararUgc(t.id), /no está corriendo/)
  // Tocar el pedido olvida el número: lo siguiente es otro trabajo.
  assert.equal((await estudio.editarUgc(t.id, { guion: 'Otro.' })).remoto, undefined)
})

test('cambiar solo el título no borra el error ni el número del proveedor', async () => {
  const t = await nuevo()
  writeFileSync(join(casa, t.id, 'trabajo.json'), JSON.stringify({ ...t, hayVideo: undefined, estado: 'error', error: 'Falló.', remoto: 'x', remotoDe: 'falso' }))
  const fin = await estudio.editarUgc(t.id, { titulo: 'Otro nombre' })
  assert.equal(fin.titulo, 'Otro nombre')
  assert.equal(fin.estado, 'error')
  assert.equal(fin.error, 'Falló.')
  assert.equal(fin.remoto, 'x')
})

test('las entradas se comprueban: id, pieza, formato, detalle, estilo y guion', async () => {
  for (const id of ['..', '../x', 'ABCDEF0123', 'abc', '', 5 as unknown as string]) {
    await assert.rejects(estudio.editarUgc(id, { titulo: 'x' }), /ya no está/)
    assert.equal(estudio.archivoUgc(id, 'foto'), undefined)
  }
  const t = await nuevo()
  assert.ok(estudio.archivoUgc(t.id, 'foto'))
  // `trabajo` casaría con trabajo.json si la pieza no se comprobara.
  assert.equal(estudio.archivoUgc(t.id, 'trabajo' as 'foto'), undefined)
  assert.throws(() => estudio.crearUgc({ proveedor: 'falso', formato: '9x16' }), /formato no está/)
  assert.throws(() => estudio.crearUgc({ proveedor: 'falso', resolucion: '4k' }), /detalle no está/)
  assert.throws(() => estudio.crearUgc({ proveedor: 'falso', estilo: 'inventado' }), /estilo no existe/)
  assert.throws(() => estudio.crearUgc({ proveedor: 'nadie' }), /no sabe generar/)
  assert.throws(() => estudio.crearUgc({ proveedor: 'falso', guion: 7 }), /texto/)
  await assert.rejects(estudio.editarUgc(t.id, { guion: 'x'.repeat(4001) }), /acórtalo/)
  await assert.rejects(estudio.editarUgc(t.id, { formato: 'cuadrado' }), /formato no está/)
  // El estilo se puede quitar.
  assert.equal((await estudio.editarUgc(t.id, { estilo: 'mascota' })).estilo, 'mascota')
  assert.equal((await estudio.editarUgc(t.id, { estilo: '' })).estilo, undefined)
})

test('el modo (Premium o Flow) es el proveedor, y todos los estilos van en los dos', async () => {
  // Sin decir proveedor va el primero de pago; con el estilo de id «flow» (Natural), Google Flow, como antes.
  const deFlow = estudio.crearUgc({ estilo: 'flow', guion: 'Hola.' })
  assert.equal(deFlow.proveedor, 'flow')
  assert.match(deFlow.estimado!, /créditos/)
  assert.equal(estudio.crearUgc({ estilo: 'testimonio' }).proveedor, 'hedra')
  // Con Google Flow, sin decir el estilo va el suyo de siempre (Natural).
  assert.equal(estudio.crearUgc({ proveedor: 'flow' }).estilo, 'flow')
  // Cualquier estilo va con Flow y con los de pago, también el Natural.
  for (const e of ESTILOS_UGC) {
    assert.equal(estudio.crearUgc({ proveedor: 'flow', estilo: e.id }).estilo, e.id)
    assert.equal(estudio.crearUgc({ proveedor: 'hedra', estilo: e.id }).estilo, e.id)
  }
  assert.throws(() => estudio.crearUgc({ proveedor: 'flow', formato: '1:1' }), /solo hace 9:16 o 16:9/)
  const conVlog = estudio.crearUgc({ proveedor: 'flow', guion: 'Hola.' })
  assert.equal((await estudio.editarUgc(conVlog.id, { estilo: 'vlog' })).estilo, 'vlog')
  const mascotaFlow = estudio.crearUgc({ proveedor: 'flow', estilo: 'mascota', guion: 'Hola.' })
  assert.equal((await estudio.editarUgc(mascotaFlow.id, { titulo: 'Otro' })).estilo, 'mascota')
  assert.equal((await estudio.editarUgc(mascotaFlow.id, { proveedor: 'hedra' })).estilo, 'mascota')
  assert.equal((await estudio.editarUgc(mascotaFlow.id, { proveedor: 'flow' })).estilo, 'mascota')
  await assert.rejects(estudio.editarUgc(deFlow.id, { formato: '4:3' }), /cambia el formato/)
  // Al cambiar de modo (de proveedor) el estilo se queda.
  const aHedra = await estudio.editarUgc(deFlow.id, { proveedor: 'hedra' })
  assert.equal(aHedra.estilo, 'flow')
  const vuelta = await estudio.editarUgc(deFlow.id, { proveedor: 'flow' })
  assert.equal(vuelta.estilo, 'flow')
  assert.equal(vuelta.resolucion, '720p')
  // Un formato que Flow no hace impide el cambio, diciendo qué tocar.
  const cuadrado = estudio.crearUgc({ proveedor: 'hedra', formato: '1:1', resolucion: '1080p' })
  await assert.rejects(estudio.editarUgc(cuadrado.id, { proveedor: 'flow' }), /cambia el formato/)
  const yaSi = await estudio.editarUgc(cuadrado.id, { proveedor: 'flow', formato: '16:9' })
  assert.equal(yaSi.resolucion, '720p', 'El detalle que Flow no saca se pasa al suyo.')
})

test('una subida se comprueba antes de leerla, y lo que pasa del tope no se guarda', async () => {
  const t = estudio.crearUgc({ proveedor: 'falso', guion: 'Hola.' })
  // Con lo que anuncia la petición basta para rechazarla.
  assert.throws(() => estudio.puedeSubirUgc(t.id, 'foto', 'image/png', PESOS_UGC.foto + 1, 'cara.png'), estudio.DemasiadoPeso)
  assert.throws(() => estudio.puedeSubirUgc(t.id, 'foto', 'video/mp4', 10, 'clip.mp4'), /JPG, PNG o WEBP/)
  assert.throws(() => estudio.puedeSubirUgc(t.id, 'otra' as 'foto', 'image/png', 10), /qué pieza/)
  // Los nombres raros de los navegadores valen.
  assert.equal(estudio.puedeSubirUgc(t.id, 'voz', 'audio/x-wav', 10, 'voz.wav'), 'audio/wav')
  assert.equal(estudio.puedeSubirUgc(t.id, 'voz', 'audio/webm;codecs=opus', 10), 'audio/webm')
  assert.equal(estudio.puedeSubirUgc(t.id, 'guia', 'video/x-m4v', 10, 'clip.m4v'), 'video/mp4')
  assert.equal(estudio.puedeSubirUgc(t.id, 'voz', '', 10, 'nota.M4A'), 'audio/mp4')
  // Si anuncia menos de lo que manda, la cuenta lo corta al pasar el tope y no queda nada en disco.
  async function* gordo() {
    const trozo = Buffer.alloc(1024 * 1024)
    for (let i = 0; i < 12; i++) yield trozo
  }
  await assert.rejects(estudio.subirUgc(t.id, 'foto', 'image/png', gordo(), 'cara.png'), estudio.DemasiadoPeso)
  assert.equal(estudio.archivoUgc(t.id, 'foto'), undefined)
  assert.deepEqual(fichaDe(t.id).piezas, {})
  // A trozos y dentro del tope, se guarda con su extensión.
  async function* fino() {
    yield PNG.subarray(0, 4)
    yield PNG.subarray(4)
  }
  const con = await estudio.subirUgc(t.id, 'foto', 'image/x-png; algo=1', fino(), 'cara.PNG')
  assert.equal(con.piezas.foto, 'cara.PNG')
  assert.ok(estudio.archivoUgc(t.id, 'foto')!.endsWith('foto.png'))
  assert.deepEqual(readFileSync(estudio.archivoUgc(t.id, 'foto')!), PNG)
  assert.equal(estudio.tipoDe(estudio.archivoUgc(t.id, 'foto')!), 'image/png')
})

test('una pieza se puede quitar, y con el guía se va la voz que se sacó de él', async () => {
  const t = estudio.crearUgc({ proveedor: 'hedra', guion: 'Hola.' })
  await estudio.subirUgc(t.id, 'guia', 'video/mp4', Buffer.from('video'), 'guia.mp4')
  await estudio.subirUgc(t.id, 'voz', 'audio/mpeg', Buffer.from('audio'), 'voz.mp3')
  writeFileSync(join(casa, t.id, 'voz-guia.m4a'), 'sacada')
  // La voz sacada del guía no se confunde con la que subió el usuario.
  assert.ok(estudio.archivoUgc(t.id, 'voz')!.endsWith('voz.mp3'))
  const sinVoz = await estudio.quitarUgc(t.id, 'voz')
  assert.deepEqual(Object.keys(sinVoz.piezas), ['guia'])
  assert.equal(estudio.archivoUgc(t.id, 'voz'), undefined, 'voz-guia.m4a no es la voz del usuario.')
  assert.ok(existsSync(join(casa, t.id, 'voz-guia.m4a')))
  await estudio.quitarUgc(t.id, 'guia')
  assert.ok(!existsSync(join(casa, t.id, 'voz-guia.m4a')))
  await assert.rejects(estudio.quitarUgc(t.id, 'trabajo' as 'voz'), /qué pieza/)
})

test('generar rechaza la combinación que no vale antes de encolar, diciendo qué cambiar', async () => {
  const t = await nuevo()
  // Una ficha de antes, con un estilo que este proveedor no lleva.
  writeFileSync(join(casa, t.id, 'trabajo.json'), JSON.stringify({ ...t, hayVideo: undefined, estilo: 'flow' }))
  await assert.rejects(estudio.generarUgc(t.id), /no va con el estilo Natural/)
  assert.equal(fichaDe(t.id).estado, 'borrador')
  const sinFoto = estudio.crearUgc({ proveedor: 'falso', guion: 'Hola.' })
  await assert.rejects(estudio.generarUgc(sinFoto.id), /Falta la foto/)
})

test('a Veo no le llega el formato escrito, que lo dibuja como la hora de un móvil', () => {
  const p = promptFlow('Crea un video UGC corto en formato vertical 9:16, usando la foto. También vale (16 x 9).\n\nDiálogo: «Abrimos a las 9:16. ¡Ven!»')
  assert.match(p, /^Crea un video UGC corto en formato vertical, usando la foto\. También vale\.\n\nDiálogo: «Abrimos a las 9:16\. ¡Ven!»/, 'Solo se quita fuera de lo que la persona dice.')
  assert.match(p, /sin texto, subtítulos/)
})

test('el chat se vuelve a abrir si el hilo guardado ya no existe, y dice dónde está el script', () => {
  const t = estudio.crearUgc({ proveedor: 'flow', guion: 'Hola.' })
  const mensajes: string[] = []
  const abrir = (_t: TrabajoUgc, cwd: string, mensaje: string) => {
    assert.equal(cwd, join(casa, t.id))
    mensajes.push(mensaje)
    return `hilo-${mensajes.length}`
  }
  assert.equal(estudio.chatUgc(t.id, abrir, () => true).hilo, 'hilo-1')
  // Sigue vivo: no se abre otro.
  assert.equal(estudio.chatUgc(t.id, abrir, () => true).hilo, 'hilo-1')
  // Lo borraron: se abre otro.
  assert.equal(estudio.chatUgc(t.id, abrir, () => false).hilo, 'hilo-2')
  assert.equal(mensajes.length, 2)
  assert.match(mensajes[0], /Google Flow/)
  assert.match(mensajes[0], /clase referencia/)
  assert.match(mensajes[0], /Estilo: Natural/)
  assert.match(mensajes[0], /no está en esta carpeta/, 'El script no está en la carpeta del trabajo, y hay que decirlo.')
  assert.match(mensajes[0], /modelos-ugc[\\/]ugc\.mjs/)
})

test('cada adaptador declara lo que admite, y es coherente con lo que manda', () => {
  const estilos = ESTILOS_UGC.map((e) => e.id)
  for (const a of ADAPTADORES.filter((x) => !x.id.startsWith('falso'))) {
    const p = estudio.proveedorEstudio(a)
    assert.ok(p.nombre && p.nombre !== a.id, `${a.id} no tiene nombre.`)
    assert.ok(p.que.trim() && p.cobra?.trim(), `${a.id} no dice qué hace o qué gasta.`)
    for (const f of a.formatos) assert.ok(FORMATOS_UGC.includes(f), `${a.id}: formato ${f}`)
    assert.ok(a.resoluciones.length, `${a.id} no dice en qué detalle saca.`)
    for (const r of a.resoluciones) assert.ok(RESOLUCIONES_UGC.includes(r.valor), `${a.id}: detalle ${r.valor}`)
    assert.ok(a.estilos.length, `${a.id} no va con ningún estilo.`)
    for (const e of a.estilos) assert.ok(estilos.includes(e), `${a.id}: estilo ${e}`)
    for (const pieza of a.piezas) assert.ok(PIEZAS_UGC.includes(pieza))
    assert.ok(a.piezas.includes('foto'))
    // Las piezas son las de su clase.
    assert.deepEqual([...a.piezas].sort(), { habla: ['foto', 'guia', 'voz'], movimiento: ['foto', 'guia'], referencia: ['foto'] }[a.clase], `${a.id}: piezas`)
    // Quien no lee el guion tampoco lee el estilo, que va dentro de él.
    if (!a.usaGuion) assert.equal(a.usaEstilo, false, `${a.id} dice usar el estilo sin usar el guion.`)
    // Lo que declara pasa su propia comprobación.
    for (const f of a.formatos.length ? a.formatos : FORMATOS_UGC)
      for (const r of a.resoluciones) for (const e of a.estilos) assert.equal(combinacionUgc(p, { estilo: e, formato: f, resolucion: r.valor }), undefined)
    // Todos los estilos van con todos: con qué se genera lo dice el modo, no el estilo.
    assert.deepEqual([...a.estilos], estilos, `${a.id} no lleva todos los estilos.`)
  }
  // Hedra, Runway y Replicate son el modo Premium; Flow, el modo Flow.
  assert.deepEqual(ADAPTADORES.filter((a) => !a.id.startsWith('falso')).map((a) => a.id), ['hedra', 'runway', 'replicate', 'flow'])
  assert.deepEqual(ADAPTADORES.filter((a) => !a.id.startsWith('falso')).map((a) => modoUgc(a)), ['premium', 'premium', 'premium', 'flow'])
  const flow = adaptadorDe('flow')!
  assert.equal(flow.clase, 'referencia')
  for (const f of flow.formatos) assert.ok(FORMATOS_VIDEO[f], `Veo no saca ${f}.`)
  assert.ok(MODELOS_VIDEO.includes(MODELO_FLOW), 'Flow ya no tiene el modelo con que se pide.')
  assert.equal(flow.sinLlave, true)
  for (const f of adaptadorDe('runway')!.formatos) assert.ok(TAMANOS_RUNWAY[f], `Act-Two no tiene tamaño para ${f}.`)
  // Runway copia el video: no lee el guion, y no se le pide.
  assert.equal(adaptadorDe('runway')!.usaGuion, false)
})

test('los fallos del proveedor se entienden y se sabe cuáles pasan solos', () => {
  assert.ok(pasajero(new ErrorProveedor('sin red', 0)))
  assert.ok(pasajero(new ErrorProveedor('saturado', 429)))
  assert.ok(pasajero(new ErrorProveedor('caído', 502)))
  assert.ok(!pasajero(new ErrorProveedor('no está', 404)))
  assert.ok(!pasajero(new ErrorProveedor('llave', 401)))
  // El motivo, venga como venga.
  assert.equal(motivoDe({ error: 'texto plano' }, '', 400), 'texto plano')
  assert.equal(motivoDe({ error: { message: 'en objeto' } }, '', 400), 'en objeto')
  assert.match(motivoDe({ detail: [{ loc: ['input'], msg: 'falta' }] }, '', 422), /falta/)
  assert.equal(motivoDe(null, '<html>502</html>', 502), 'respondió 502')
  assert.equal(motivoDe(null, 'Payload too large', 413), 'Payload too large')
  // Una subida grande tiene más de un minuto, y nunca infinito.
  assert.equal(esperaDeSubida(0), 60_000)
  assert.ok(esperaDeSubida(100 * 1024 * 1024) > 10 * 60_000)
  assert.ok(esperaDeSubida(100 * 1024 * 1024 * 1024) <= 30 * 60_000)
  // Lo que Flow le dice al agente, dicho para quien mira la pantalla.
  const derechos = paraQuienMira('Para mandar imágenes a Flow (referencias o fotogramas), el usuario debe confirmar que tiene sus derechos, en Opciones → Google Flow. No se generó nada.')
  assert.match(derechos, /Opciones → Google Flow/)
  assert.ok(!derechos.includes('el usuario'))
  const cuenta = paraQuienMira('No hay cuenta de Google conectada: que el usuario conecte una en Opciones → Voz o agregue una en Opciones → Google Flow.')
  assert.match(cuenta, /Conecta tu cuenta de Google en Opciones → Google Flow/)
  assert.ok(!paraQuienMira('Flow cobró 10 créditos aunque no lo hizo. No lo pidas otra vez sin decírselo al usuario.').includes('usuario'))
  // El rechazo por contenido de otros (una persona famosa, un personaje, una marca) viene en la jerga de Google: se
  // explica qué suele ser y qué cambiar, sin el nombre del icono de su tarjeta, y lo gastado se dice como vino.
  const terceros = 'Flow no lo generó: warning No se pudo completar la acción No puedo generar el video que solicitaste en este momento debido a intereses de proveedores de contenido de terceros. Edita la instrucción y vuelve a intentarlo.'
  const claro = paraQuienMira(`${terceros} No gastó créditos: se puede pedir otra vez cambiando lo que Flow no aceptó.`)
  assert.match(claro, /^Google no quiso generar este video porque la foto o el texto usan contenido de otros: suele ser una persona famosa o reconocible, un personaje, o el nombre de una marca\. No gastó créditos\. Usa una foto tuya/)
  assert.doesNotMatch(claro, /warning|proveedores de contenido/)
  assert.match(paraQuienMira(`${terceros} Flow cobró 10 créditos aunque no lo hizo. No lo pidas otra vez sin decírselo al usuario.`), /Flow cobró 10 créditos aunque no lo hizo/)
  assert.match(paraQuienMira(`${terceros} No se pudo comprobar si gastó créditos. No lo pidas otra vez sin decírselo al usuario.`), /No se pudo comprobar si gastó créditos/)
  // En cualquier otro rechazo, el nombre del icono tampoco se enseña.
  assert.equal(paraQuienMira('Flow no lo generó: warning Algo salió mal.'), 'Flow no lo generó: Algo salió mal.')
})

// ─── El camino de pago: con llave, subiendo, y bajando el video de una URL ────

/** Lo que contesta el servidor de donde se baja el video, en orden; lo último se repite. `null` corta la conexión. */
let bajadas: (string | null)[] = []
let pedidasBajadas = 0
const deVideos = createServer((req, res) => {
  const toca = bajadas[Math.min(pedidasBajadas, bajadas.length - 1)]
  pedidasBajadas++
  if (toca === null || req.headers.authorization !== 'Bearer llave-de-prueba') return void res.destroy()
  res.writeHead(200, { 'content-type': 'video/mp4' }).end(toca)
})
await new Promise<void>((listo) => deVideos.listen(0, '127.0.0.1', listo))
after(() => void deVideos.close())
const urlVideo = () => `http://127.0.0.1:${(deVideos.address() as AddressInfo).port}/video.mp4`

let creados = 0
let llaves: string[] = []
/** La subida, que el de mentira deja a medias hasta que se suelta. */
let subida: Promise<void> = Promise.resolve()
let mirarGuia: (() => AvanceUgc)[] = []
let miradosGuia = 0

const falsoGuia: Adaptador = {
  id: 'falso-guia',
  nombre: 'Falso con guía',
  clase: 'movimiento',
  que: 'De mentira: copia el movimiento y se paga.',
  formatos: FORMATOS_UGC,
  resoluciones: [{ valor: '720p' }, { valor: '1080p' }],
  usaGuion: true,
  usaEstilo: true,
  piezas: ['foto', 'guia'],
  estilos: ESTILOS_UGC.map((e) => e.id).filter((e) => e !== 'flow'),
  async empezar(llave, p: PedidoUgc) {
    llaves.push(llave)
    await subida
    p.seguir?.()
    creados++
    return { trabajo: `pago-${creados}`, costo: `c-${creados}` }
  },
  async mirar(llave) {
    llaves.push(llave)
    const paso = mirarGuia[Math.min(miradosGuia, mirarGuia.length - 1)]
    miradosGuia++
    return paso()
  },
  bajadaCon: (llave) => ({ Authorization: `Bearer ${llave}` })
}
after(registrarAdaptadorUgc(falsoGuia))

async function conGuia(): Promise<TrabajoUgc> {
  const t = estudio.crearUgc({ titulo: 'De pago', proveedor: 'falso-guia', guion: 'En la cocina.' })
  await estudio.subirUgc(t.id, 'foto', 'image/png', PNG, 'cara.png')
  return estudio.subirUgc(t.id, 'guia', 'video/mp4', Buffer.from('no es un video'), 'guia.mp4')
}

function prepararGuia(pasos: typeof mirarGuia, deBajada: typeof bajadas) {
  mirarGuia = pasos
  miradosGuia = 0
  bajadas = deBajada
  pedidasBajadas = 0
  creados = 0
  llaves = []
  subida = Promise.resolve()
}
const bajable = (): AvanceUgc => ({ listo: true, video: urlVideo() })

test('el video se baja de su URL con la llave, aguanta un corte y no vuelve a mandar el trabajo', async () => {
  prepararGuia([generando, bajable], [null, 'video bajado'])
  const t = await conGuia()
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(readFileSync(join(casa, t.id, 'resultado.mp4'), 'utf8'), 'video bajado')
  assert.ok(!existsSync(join(casa, t.id, 'resultado.parcial.mp4')))
  assert.equal(pedidasBajadas, 2, 'La bajada cortada se reintenta.')
  assert.equal(creados, 1, 'Reintentar la bajada no es volver a mandar el trabajo.')
  assert.ok(llaves.length && llaves.every((l) => l === 'llave-de-prueba'), 'La llave le llega al proveedor.')
  assert.equal(fin.costo, 'c-1')
  assert.equal(fin.remoto, undefined)
  // El guía de mentira no es un video: lo del sonido queda en una nota, nunca en un error.
  assert.match(fin.nota!, /sonido/)
})

test('si la bajada no sale, el video de antes sigue entero y reintentar lo baja sin pagar otra vez', async () => {
  prepararGuia([bajable], ['el de antes'])
  const t = await conGuia()
  await estudio.generarUgc(t.id)
  await hasta(t.id, (x) => x.estado === 'listo')
  // Otra toma: se manda de nuevo, y esta vez no hay forma de bajarla.
  bajadas = [null]
  pedidasBajadas = 0
  miradosGuia = 0
  await estudio.generarUgc(t.id)
  const fallo = await hasta(t.id, (x) => x.estado === 'error')
  assert.match(fallo.error!, /No se pudo bajar/)
  assert.equal(pedidasBajadas, 3)
  assert.equal(creados, 2)
  assert.equal(fallo.remoto, 'pago-2', 'El número se queda para bajarlo luego.')
  assert.equal(readFileSync(join(casa, t.id, 'resultado.mp4'), 'utf8'), 'el de antes')
  // Reintentar: no se manda otra vez, y el costo que dijo al aceptarlo no se pierde.
  bajadas = ['el nuevo']
  pedidasBajadas = 0
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || (x.estado === 'error' && x.error !== fallo.error))
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(creados, 2, 'Reintentar volvió a mandarlo (y a cobrarlo).')
  assert.equal(fin.costo, 'c-2')
  assert.equal(readFileSync(join(casa, t.id, 'resultado.mp4'), 'utf8'), 'el nuevo')
})

test('cancelar mientras suben los archivos no llega a crear el trabajo', async () => {
  prepararGuia([generando], ['da igual'])
  let soltar = () => {}
  subida = new Promise<void>((listo) => (soltar = listo))
  const t = await conGuia()
  await estudio.generarUgc(t.id)
  await hasta(t.id, (x) => x.estado === 'subiendo')
  estudio.pararUgc(t.id)
  soltar()
  const fin = await hasta(t.id, (x) => x.estado === 'borrador')
  assert.equal(creados, 0, 'Se creó (y se cobra) un trabajo que ya estaba cancelado.')
  assert.equal(fin.remoto, undefined)
  assert.match(fin.nota!, /no se gastó nada/)
})

test('una llave que caduca a media espera se pide otra vez, y el trabajo sigue', async () => {
  let rechazos = 0
  prepararGuia([() => {
    if (rechazos++ < 2) throw new ErrorProveedor('Falso no aceptó tu llave.', 401)
    return bajable()
  }], ['con otra llave'])
  const t = await conGuia()
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(creados, 1)
})

test('solo se ofrece calcular el costo con quien sabe decirlo, y un modo no es un costo', () => {
  assert.equal(estudio.proveedorEstudio(adaptadorDe('hedra')!).estima, true)
  assert.equal(estudio.proveedorEstudio(adaptadorDe('runway')!).estima, false)
  assert.equal(estudio.crearUgc({ proveedor: 'replicate', resolucion: '1080p' }).estimado, undefined)
})

// ─── Con fila propia y sin cancelación, como Google Flow ─────────────────────

let pedidosFila = 0
let mirarFila: ((carpeta: string) => AvanceUgc)[] = []
let miradosFila = 0
let yaMismos = 0
/** El texto de cada pedido que le llegó: de él sale la huella con que reconoce uno ya hecho. */
let guionesFila: (string | undefined)[] = []
const falsoFila: Adaptador = {
  ...falso,
  id: 'falso-fila',
  nombre: 'Falso con fila',
  repideGratis: true,
  async empezar(_llave, p) {
    pedidosFila++
    guionesFila.push(p.guion)
    return { trabajo: `fila-${pedidosFila}` }
  },
  async mirar(_llave, _trabajo, como) {
    if (como?.yaMismo) yaMismos++
    const paso = mirarFila[Math.min(miradosFila, mirarFila.length - 1)]
    miradosFila++
    return paso(carpetaFila)
  }
}
let carpetaFila = ''
after(registrarAdaptadorUgc(falsoFila))
const olvidado = (): AvanceUgc => {
  throw new ErrorProveedor('No conozco ese pedido: Sloth se reinició.', 404)
}
const enFila = (): AvanceUgc => ({ listo: false, enFila: true, aviso: 'En fila' })

async function conFila(cambios: Partial<TrabajoUgc> = {}): Promise<TrabajoUgc> {
  const t = estudio.crearUgc({ titulo: 'En fila', proveedor: 'falso-fila', guion: 'Saluda.' })
  const con = await estudio.subirUgc(t.id, 'foto', 'image/png', PNG, 'cara.png')
  escribir(con, cambios)
  carpetaFila = join(casa, t.id)
  miradosFila = 0
  pedidosFila = 0
  yaMismos = 0
  guionesFila = []
  return fichaDe(t.id)
}
const dejarHecho = (id: string) => {
  writeFileSync(join(casa, id, 'flow.mp4'), 'hecho antes de cerrar')
  writeFileSync(join(casa, id, 'flow.mp4.huella'), 'huella')
}

test('tras un cierre, lo que la fila del proveedor perdió no se vuelve a pedir solo: gastaría', async () => {
  mirarFila = [olvidado]
  const t = await conFila({ estado: 'generando', remoto: 'de-antes', remotoDe: 'falso-fila' })
  assert.equal(estudio.recuperarUgc(0), 0)
  const fin = fichaDe(t.id)
  assert.equal(fin.estado, 'error')
  assert.match(fin.error!, /gasta créditos/)
  assert.equal(fin.remoto, undefined)
  assert.equal(pedidosFila, 0)
  // Y un «Reintentar» de una ficha que quedó con número antes del reinicio tampoco lo repide a escondidas.
  escribir(fin, { estado: 'error', remoto: 'de-antes', remotoDe: 'falso-fila' })
  await estudio.generarUgc(t.id)
  const otra = await hasta(t.id, (x) => x.estado === 'error' && x.remoto === undefined)
  assert.match(otra.error!, /gasta créditos/)
  assert.equal(pedidosFila, 0, 'Se pidió (y gastó) sin que nadie lo decidiera.')
})

test('tras un cierre, lo que el proveedor ya dejó hecho en la carpeta se recoge', async () => {
  mirarFila = [olvidado, (carpeta) => ({ listo: true, archivo: join(carpeta, 'flow.mp4'), costo: 'Nada: ya lo tenía hecho' })]
  const t = await conFila({ estado: 'generando', remoto: 'de-antes', remotoDe: 'falso-fila' })
  dejarHecho(t.id)
  assert.equal(estudio.recuperarUgc(0), 1)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(pedidosFila, 1, 'Se repide una vez, que es como se recoge por la huella.')
  assert.equal(readFileSync(join(casa, t.id, 'resultado.mp4'), 'utf8'), 'hecho antes de cerrar')
  assert.ok(!existsSync(join(casa, t.id, 'flow.mp4.huella')), 'La huella se va con el archivo: otra toma genera de verdad.')
})

test('lo hecho sin recoger se repide con el texto que se mandó, aunque las frases fijas sean otras', async () => {
  const recoge = [olvidado, (carpeta: string): AvanceUgc => ({ listo: true, archivo: join(carpeta, 'flow.mp4'), costo: 'Nada: ya lo tenía hecho' })]
  // Mandado con el código de ahora: en la ficha queda el texto exacto, y es el que vuelve a ir.
  mirarFila = recoge
  const t = await conFila({ estado: 'generando', remoto: 'de-antes', remotoDe: 'falso-fila', enviado: 'Saluda. Las frases fijas de entonces.' })
  dejarHecho(t.id)
  assert.equal(estudio.recuperarUgc(0), 1)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.deepEqual(guionesFila, ['Saluda. Las frases fijas de entonces.'], 'Con otro texto la huella no coincide: lo generaría (y cobraría) otra vez.')
  assert.equal(fin.enviado, undefined, 'Recogido el video, ese texto ya no hace falta.')
  assert.equal(fin.idiomaVideo, undefined, 'En lo que se mandó no iba la frase del idioma: no se sabe en cuál salió.')

  // Mandado antes de que hubiera frases fijas (con número y sin texto guardado): va sin ellas, como entonces.
  mirarFila = recoge
  const viejo = await conFila({ estado: 'error', error: 'Sigue con este pedido.', remoto: 'de-antes', remotoDe: 'falso-fila' })
  dejarHecho(viejo.id)
  await estudio.generarUgc(viejo.id)
  const recogido = await hasta(viejo.id, (x) => x.estado === 'listo' || (x.estado === 'error' && x.error !== 'Sigue con este pedido.'))
  assert.equal(recogido.estado, 'listo', recogido.error ?? '')
  assert.deepEqual(guionesFila, ['Saluda.'])

  // Y con orquestador, lo que el modelo escribió, tal cual.
  mirarFila = recoge
  const orquestado = await conFila({ estado: 'error', error: 'Sigue con este pedido.', remoto: 'de-antes', remotoDe: 'falso-fila', orquestador: 'modelo-de-prueba', promptPreparado: 'Lo que escribió el modelo.' })
  dejarHecho(orquestado.id)
  await estudio.generarUgc(orquestado.id)
  const suyo = await hasta(orquestado.id, (x) => x.estado === 'listo' || (x.estado === 'error' && x.error !== 'Sigue con este pedido.'))
  assert.equal(suyo.estado, 'listo', suyo.error ?? '')
  assert.deepEqual(guionesFila, ['Lo que escribió el modelo.'])
})

test('un pedido nuevo guarda el texto que mandó, y se va al cambiar el pedido o empezar de cero', async () => {
  mirarFila = [enFila]
  const t = await conFila()
  await estudio.generarUgc(t.id)
  const mandado = await hasta(t.id, (x) => x.estado === 'generando' && !!x.remoto)
  assert.equal(mandado.enviado, `Saluda. ${fijasUgc({})}`)
  assert.deepEqual(guionesFila, [mandado.enviado])
  estudio.pararUgc(t.id)
  const parado = await hasta(t.id, (x) => x.estado === 'borrador')
  assert.equal(parado.enviado, mandado.enviado, 'Cancelado aquí sigue en la fila del proveedor: se recoge con el mismo texto.')
  // Cambiar el pedido es otro pedido: el texto de antes ya no vale.
  escribir(parado, { remoto: undefined, remotoDe: undefined })
  assert.equal((await estudio.editarUgc(t.id, { idioma: 'en' })).enviado, undefined)
})

test('el idioma con que salió el video queda con él, aunque después se cambie el ajuste', async () => {
  preparar([hecho('en español')])
  const t = await nuevo()
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.deepEqual([fin.idioma, fin.idiomaVideo], [undefined, 'es'])
  const cambiado = await estudio.editarUgc(t.id, { idioma: 'en' })
  assert.deepEqual([cambiado.estado, cambiado.idioma, cambiado.idiomaVideo], ['listo', 'en', 'es'], 'El video que hay sigue siendo el de español.')
  // Donde la voz no la hace el proveedor no se apunta ninguno.
  prepararGuia([bajable], ['con guía'])
  const guia = await conGuia()
  await estudio.editarUgc(guia.id, { idioma: 'fr' })
  await estudio.generarUgc(guia.id)
  const mudo = await hasta(guia.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(mudo.estado, 'listo', mudo.error ?? '')
  assert.equal(mudo.idiomaVideo, undefined)
})

test('empezar de cero borra lo que el proveedor dejó sin recoger', async () => {
  mirarFila = [enFila]
  const t = await conFila()
  dejarHecho(t.id)
  await estudio.generarUgc(t.id, { nuevo: true })
  assert.ok(!existsSync(join(casa, t.id, 'flow.mp4')))
  assert.ok(!existsSync(join(casa, t.id, 'flow.mp4.huella')))
  await hasta(t.id, (x) => x.estado === 'generando')
  estudio.pararUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'borrador')
  assert.match(fin.nota!, /sigue en su fila/)
})

test('mientras el proveedor tiene el pedido en su fila no se borra ni se cambia, pero sí se renombra', async () => {
  mirarFila = [enFila]
  const t = await conFila({ remoto: 'fila-9', remotoDe: 'falso-fila', nota: 'Sigue en su fila.' })
  await assert.rejects(estudio.editarUgc(t.id, { guion: 'Otro texto.' }), /todavía tiene este pedido/)
  await assert.rejects(estudio.quitarUgc(t.id, 'foto'), /todavía tiene este pedido/)
  await assert.rejects(estudio.subirUgc(t.id, 'foto', 'image/png', PNG, 'otra.png'), /todavía tiene este pedido/)
  await assert.rejects(estudio.borrarUgc(t.id), /todavía tiene este pedido/)
  assert.equal(yaMismos, 4, 'Se pregunta sin quedarse esperando a que avance.')
  const con = await estudio.editarUgc(t.id, { titulo: 'Otro nombre' })
  assert.equal(con.remoto, 'fila-9')
  assert.equal(con.nota, 'Sigue en su fila.')
  assert.equal(fichaDe(t.id).piezas.foto, 'cara.png')
  // Cuando ya no lo tiene en fila, se puede.
  mirarFila = [() => ({ listo: false, error: 'Se perdió.' })]
  assert.equal((await estudio.editarUgc(t.id, { guion: 'Otro texto.' })).remoto, undefined)
})

test('las fichas de antes se pueden renombrar y corregir sin que lo normalizado cuente como un cambio', async () => {
  // Un Flow de antes, con otro estilo (que ahora sí lleva) y un detalle que no saca.
  const deFlow = estudio.crearUgc({ proveedor: 'flow', guion: 'Hola.' })
  escribir(deFlow, { estilo: 'testimonio', resolucion: '1080p', estado: 'error', error: 'Falló.' })
  const renombrado = await estudio.editarUgc(deFlow.id, { titulo: 'Nuevo nombre' })
  assert.equal(renombrado.titulo, 'Nuevo nombre')
  assert.equal(renombrado.estado, 'error')
  assert.equal(renombrado.error, 'Falló.')
  const corregido = await estudio.editarUgc(deFlow.id, { guion: 'Hola de nuevo.' })
  assert.equal(corregido.guion, 'Hola de nuevo.')
  assert.equal(corregido.estilo, 'testimonio')
  // Uno de Runway con un detalle que ya no tiene: renombrarlo no borra el error ni el número.
  const deRunway = estudio.crearUgc({ proveedor: 'runway' })
  escribir(deRunway, { resolucion: '1080p', estado: 'error', error: 'Falló.', remoto: 'x', remotoDe: 'runway' })
  const igual = await estudio.editarUgc(deRunway.id, { titulo: 'Con otro nombre' })
  assert.equal(igual.estado, 'error')
  assert.equal(igual.remoto, 'x')
})

test('quitar o cambiar una pieza no borra lo que dura el video que ya hay', async () => {
  const t = estudio.crearUgc({ proveedor: 'hedra', guion: 'Hola.' })
  await estudio.subirUgc(t.id, 'guia', 'video/mp4', Buffer.from('video'), 'guia.mp4')
  escribir(fichaDe(t.id), { estado: 'listo', segundos: 12 })
  assert.equal((await estudio.quitarUgc(t.id, 'guia')).segundos, 12)
  escribir(fichaDe(t.id), { estado: 'borrador', segundos: 12 })
  assert.equal((await estudio.subirUgc(t.id, 'voz', 'audio/mpeg', Buffer.from('audio'), 'voz.mp3')).segundos, undefined)
})

// ─── El audio del Audio Studio como adjunto, y quién escribe el prompt ───────

const PALABRAS: PalabraUgc[] = [
  { text: 'Hola,', start: 0.2, end: 0.6 }, { text: 'mira', start: 0.7, end: 1 },
  { text: 'esto.', start: 2.2, end: 2.6 }, { text: '¡Ven!', start: 3.1, end: 3.5 }
]

/** Un audio ya transcrito en el Audio Studio de mentira, con un transcriptor que no escucha nada. */
async function audioListo(nombre = 'Mi anuncio'): Promise<AudioUgc> {
  audios.transcriptorAudios(async () => PALABRAS)
  async function* trozos() {
    yield Buffer.from('abc')
  }
  const a = await audios.crearAudioUgc('audio/mpeg', `${nombre}.mp3`, trozos())
  await audios.esperarAudioUgc(a.id)
  return audios.audioUgcListo(a.id)
}

/** El preparador de mentira: apunta lo que le piden y contesta lo que toque. */
let encargos: { modelo: string; encargo: string; cwd: string }[] = []
/** Las frases fijas de la clase `referencia` (el idioma y sin interfaz de teléfono) de un trabajo sin idioma: en español. */
const FIJAS = fijasUgc({})

function conPreparador(contesta: () => string | Promise<string>) {
  encargos = []
  estudio.preparadorUgc(async (modelo, encargo, cwd) => {
    encargos.push({ modelo, encargo, cwd })
    return contesta()
  })
}

test('crear con un audio guarda la copia de lo que dice y, sin título, se llama como él', async () => {
  const a = await audioListo('Falabella corto')
  const dice = promptAudioUgc(a)
  assert.ok(dice.includes('«Hola, mira»'), 'El audio de mentira no dice nada.')
  const t = estudio.crearUgc({ proveedor: 'falso', audio: a.id })
  assert.deepEqual(t.audio, { id: a.id, nombre: 'Falabella corto', dice, segundos: 3.5, tramos: tramosAudioUgc(a) })
  // Cabe en un clip: es un solo tramo, que dice lo mismo que el audio entero.
  assert.deepEqual(t.audio!.tramos!.map((x) => x.dice), [dice])
  assert.equal(t.titulo, 'Falabella corto')
  assert.equal(t.guion, '', 'Lo que dice el audio no se escribe en el guion.')
  assert.deepEqual(fichaDe(t.id).audio, t.audio, 'La copia queda en la ficha.')
  // Con título propio, manda el título.
  assert.equal(estudio.crearUgc({ titulo: 'El mío', proveedor: 'falso', audio: a.id }).titulo, 'El mío')
  // Sin audio (o quitándolo al crear) no queda nada.
  for (const nada of ['', null, 'ninguno']) assert.equal(estudio.crearUgc({ proveedor: 'falso', audio: nada }).audio, undefined)
  // Uno que no existe, o que no tiene forma de id, no crea el trabajo.
  const antes = estudio.trabajosUgc().length
  assert.throws(() => estudio.crearUgc({ proveedor: 'falso', audio: '0000000000' }), /Ese audio ya no está/)
  assert.throws(() => estudio.crearUgc({ proveedor: 'falso', audio: '../x' }), /Ese audio ya no está/)
  assert.throws(() => estudio.crearUgc({ proveedor: 'falso', audio: 7 }), /Ese audio ya no está/)
  assert.equal(estudio.trabajosUgc().length, antes)
  const sin = estudio.crearUgc({ proveedor: 'falso' })
  await assert.rejects(estudio.editarUgc(sin.id, { audio: '0000000000' }), /Ese audio ya no está/)
})

test('al proveedor le llega el estilo, lo escrito y lo que dice el audio, en ese orden', async () => {
  const a = await audioListo()
  const dice = promptAudioUgc(a)
  const indicacion = estiloDe('testimonio')!.indicacion
  preparar([hecho('con audio')])
  const t = await nuevo({ estilo: 'testimonio', audio: a.id })
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(guionPedido, `${indicacion} Saluda a cámara. ${dice} ${FIJAS}`)
  assert.equal(fin.promptPreparado, undefined, 'Sin orquestador no se prepara nada.')
  // Sin nada escrito, el audio basta para generar.
  preparar([hecho('solo el audio')])
  const solo = await nuevo({ guion: '', audio: a.id })
  await estudio.generarUgc(solo.id)
  const otro = await hasta(solo.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(otro.estado, 'listo', otro.error ?? '')
  assert.equal(guionPedido, `${dice} ${FIJAS}`)
  // Y sin audio ni texto, no.
  const vacio = await nuevo({ guion: '' })
  await assert.rejects(estudio.generarUgc(vacio.id), /Falta decir cómo actúa/)
})

test('quitar el audio cambia el pedido: se van el número del proveedor y el prompt preparado', async () => {
  const a = await audioListo()
  const t = await nuevo({ audio: a.id })
  escribir(t, { estado: 'error', error: 'Falló.', remoto: 'x', remotoDe: 'falso', promptPreparado: 'Uno ya escrito.' })
  // Cambiar solo el título no toca nada de eso.
  const renombrado = await estudio.editarUgc(t.id, { titulo: 'Otro nombre' })
  assert.deepEqual([renombrado.remoto, renombrado.promptPreparado, renombrado.error], ['x', 'Uno ya escrito.', 'Falló.'])
  assert.deepEqual(renombrado.audio, t.audio)
  // Adjuntar otra vez el mismo, sin que haya cambiado lo que dice, tampoco.
  const igual = await estudio.editarUgc(t.id, { audio: a.id })
  assert.deepEqual([igual.remoto, igual.promptPreparado], ['x', 'Uno ya escrito.'])
  const sin = await estudio.editarUgc(t.id, { audio: '' })
  assert.equal(sin.audio, undefined)
  assert.deepEqual([sin.remoto, sin.remotoDe, sin.promptPreparado, sin.error, sin.estado], [undefined, undefined, undefined, undefined, 'borrador'])
  const guardada = JSON.parse(readFileSync(join(casa, t.id, 'trabajo.json'), 'utf8'))
  assert.ok(!('audio' in guardada) && !('promptPreparado' in guardada) && !('remoto' in guardada), 'En la ficha tampoco queda.')
  // «ninguno» y null también lo quitan.
  for (const nada of ['ninguno', null]) {
    await estudio.editarUgc(t.id, { audio: a.id })
    assert.equal((await estudio.editarUgc(t.id, { audio: nada })).audio, undefined)
  }
})

test('el mismo audio otra vez vuelve a copiar lo que dice ahora, y eso sí es otro pedido', async () => {
  const a = await audioListo()
  const t = await nuevo({ audio: a.id })
  escribir(t, { remoto: 'x', remotoDe: 'falso', promptPreparado: 'Uno ya escrito.' })
  const corregido = audios.guardarAudioUgc({ id: a.id, nombre: 'Corregido', texto: 'Hola [2 s] ven.', ritmo: 'rapido' })
  assert.deepEqual(fichaDe(t.id).audio, t.audio, 'Corregir el audio no cambia el trabajo hasta que se actualiza.')
  const con = await estudio.editarUgc(t.id, { audio: a.id })
  assert.deepEqual(con.audio, { id: a.id, nombre: 'Corregido', dice: promptAudioUgc(corregido), segundos: 3.5, tramos: tramosAudioUgc(corregido) })
  assert.notEqual(con.audio!.dice, t.audio!.dice)
  assert.deepEqual([con.remoto, con.promptPreparado], [undefined, undefined])
})

test('borrar el audio en el Audio Studio no cambia el trabajo que ya lleva su copia', async () => {
  const a = await audioListo()
  const t = await nuevo({ audio: a.id })
  audios.borrarAudioUgc(a.id)
  assert.deepEqual(audios.audiosUgc().filter((x) => x.id === a.id), [])
  assert.deepEqual(fichaDe(t.id).audio, t.audio)
  // Se puede seguir editando lo demás sin perderlo, y generar con lo que decía.
  const con = await estudio.editarUgc(t.id, { guion: 'Sonríe.' })
  assert.deepEqual(con.audio, t.audio)
  preparar([hecho('con el audio borrado')])
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(guionPedido, `Sonríe. ${t.audio!.dice} ${FIJAS}`)
  // Lo que ya no se puede es adjuntarlo de nuevo.
  await assert.rejects(estudio.editarUgc(t.id, { audio: a.id }), /Ese audio ya no está/)
  assert.deepEqual(fichaDe(t.id).audio, t.audio)
})

test('lo escrito y lo que dice el audio no pasan juntos del tope, y no se corta nada', async () => {
  const a = await audioListo()
  const dice = promptAudioUgc(a)
  // Justo lo que cabe: el guion, un espacio y lo que dice.
  const justo = 'x'.repeat(MAX_GUION_UGC - dice.length - 1)
  const cabe = estudio.crearUgc({ proveedor: 'falso', guion: justo, audio: a.id })
  assert.equal(cabe.guion.length + 1 + cabe.audio!.dice.length, MAX_GUION_UGC)
  const antes = estudio.trabajosUgc().length
  assert.throws(() => estudio.crearUgc({ proveedor: 'falso', guion: `${justo}x`, audio: a.id }), /pasan de 4000 caracteres \(son 4001\)/)
  assert.equal(estudio.trabajosUgc().length, antes, 'Lo que no cabe no deja un trabajo a medias.')
  // Al editar: alargando el texto de uno que ya lleva audio, o adjuntando el audio a un texto que ya es largo.
  await assert.rejects(estudio.editarUgc(cabe.id, { guion: `${justo}x` }), /pasan de 4000 caracteres/)
  assert.equal(fichaDe(cabe.id).guion, justo)
  const largo = estudio.crearUgc({ proveedor: 'falso', guion: 'x'.repeat(MAX_GUION_UGC) })
  await assert.rejects(estudio.editarUgc(largo.id, { audio: a.id }), /pasan de 4000 caracteres/)
  assert.equal(fichaDe(largo.id).audio, undefined)
  assert.equal(fichaDe(largo.id).guion.length, MAX_GUION_UGC, 'El guion no se recorta para hacerle sitio.')
})

test('con orquestador, al proveedor le llega lo que escribió el modelo, y un reintento no lo vuelve a escribir', async () => {
  const a = await audioListo()
  let soltar = () => {}
  // El modelo conserva lo que dice el audio (si no, no se manda): lo demás lo escribe él.
  let dice = ''
  conPreparador(async () => (await new Promise<void>((ok) => (soltar = ok)), `  Una chica saluda   a cámara\n y dice: ${dice}\t `))
  // La primera vez el proveedor lo da por perdido, después de haberlo aceptado.
  preparar([() => ({ listo: false, error: 'Esta vez no.' })])
  const t = await nuevo({ estilo: 'testimonio', audio: a.id, orquestador: 'modelo-de-prueba' })
  dice = t.audio!.dice
  assert.equal(t.orquestador, 'modelo-de-prueba')
  await estudio.generarUgc(t.id)
  // Mientras el modelo escribe, se dice.
  const escribiendo = await hasta(t.id, (x) => x.aviso === 'Preparando el prompt' || x.estado === 'error')
  assert.equal(escribiendo.estado, 'audio', escribiendo.error ?? '')
  assert.equal(empezados, 0, 'Se mandó antes de tener el prompt.')
  soltar()
  const fallo = await hasta(t.id, (x) => x.estado === 'error')
  assert.equal(fallo.error, 'Esta vez no.')
  const prompt = `Una chica saluda a cámara y dice: ${dice}`
  assert.equal(guionPedido, `${prompt} ${FIJAS}`, 'Va lo del modelo, con los espacios normalizados, y detrás las frases fijas, que pone el código.')
  assert.equal(fallo.promptPreparado, prompt)
  assert.equal(encargos.length, 1)
  assert.equal(encargos[0].modelo, 'modelo-de-prueba')
  assert.equal(encargos[0].cwd, join(casa, t.id))
  // El encargo lleva todo lo que hay que juntar.
  assert.ok(encargos[0].encargo.includes(estiloDe('testimonio')!.indicacion))
  assert.ok(encargos[0].encargo.includes('Saluda a cámara.'))
  assert.ok(encargos[0].encargo.includes(t.audio!.dice))
  // Reintentar: se manda de nuevo (el proveedor lo perdió), pero con el mismo prompt, sin volver a escribirlo.
  guionDeMirar = [hecho('con prompt preparado')]
  mirados = 0
  guionPedido = undefined
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || (x.estado === 'error' && x.error !== fallo.error))
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(encargos.length, 1, 'El reintento volvió a llamar al modelo.')
  assert.equal(empezados, 2)
  assert.equal(guionPedido, `${prompt} ${FIJAS}`)
  assert.equal(fin.promptPreparado, prompt, 'En la ficha queda lo del modelo, sin las frases fijas.')
  // Otra toma de uno ya listo es de cero: ahí sí se escribe de nuevo.
  const otraVersion = `Otra versión. ${dice}`
  conPreparador(() => otraVersion)
  await estudio.generarUgc(t.id)
  const otra = await hasta(t.id, (x) => x.estado === 'listo' && x.promptPreparado === otraVersion)
  assert.equal(encargos.length, 1)
  assert.equal(guionPedido, `${otraVersion} ${FIJAS}`)
  // Y cambiar el pedido lo borra; volver a «Directo» manda lo escrito.
  const directo = await estudio.editarUgc(otra.id, { orquestador: 'directo' })
  assert.deepEqual([directo.orquestador, directo.promptPreparado], [undefined, undefined])
  estudio.preparadorUgc(undefined)
})

test('si el modelo no consigue escribir el prompt, falla antes de mandar nada: no se gastó', async () => {
  const a = await audioListo()
  preparar([hecho('no debería salir')])
  conPreparador(() => {
    throw new Error('El modelo no contestó.')
  })
  const t = await nuevo({ audio: a.id, orquestador: 'modelo-de-prueba' })
  await estudio.generarUgc(t.id)
  const fallo = await hasta(t.id, (x) => x.estado === 'error')
  assert.match(fallo.error!, /No se pudo preparar el prompt, y no se mandó nada: El modelo no contestó\./)
  assert.equal(encargos.length, 1)
  assert.equal(empezados, 0, 'Se mandó (y se cobra) sin prompt.')
  assert.deepEqual([fallo.remoto, fallo.promptPreparado, fallo.costo], [undefined, undefined, undefined])
  assert.ok(!existsSync(join(casa, t.id, 'resultado.mp4')))
  // Lo que no es un prompt (vacío, un «Listo.», o más largo que el tope) tampoco se manda.
  for (const malo of [' \n ', 'Listo.', 'x'.repeat(MAX_GUION_UGC + 1)]) {
    conPreparador(() => malo)
    await estudio.generarUgc(t.id)
    const otro = await hasta(t.id, (x) => x.estado === 'error' && x.error !== fallo.error)
    assert.match(otro.error!, /no devolvió un prompt de hasta 4000 caracteres, y no se mandó nada/)
    assert.equal(encargos.length, 1)
    assert.equal(empezados, 0)
    assert.equal(otro.promptPreparado, undefined)
    escribir(otro, { error: fallo.error })
  }
  // Un prompt que resume o cambia lo que dice el audio tampoco: lo dicho tiene que seguir ahí, tramo a tramo.
  conPreparador(() => 'Una persona saluda a cámara y dice «Hola a todos».')
  await estudio.generarUgc(t.id)
  const recortado = await hasta(t.id, (x) => x.estado === 'error' && x.error !== fallo.error)
  assert.match(recortado.error!, /cambió o recortó lo que dice el audio, y no se mandó nada/)
  assert.deepEqual([empezados, recortado.promptPreparado], [0, undefined])
  escribir(recortado, { error: fallo.error })
  // Cuando el modelo lo hace bien, reintentar lo escribe y lo manda, sin lo que le puso alrededor.
  conPreparador(() => `**Aquí tienes el prompt:** Persona a cámara, luz natural.\n${t.audio!.dice}`)
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || (x.estado === 'error' && x.error !== fallo.error))
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.deepEqual([empezados, guionPedido], [1, `Persona a cámara, luz natural. ${t.audio!.dice} ${FIJAS}`])
  estudio.preparadorUgc(undefined)
})

test('sin nadie que escriba el prompt, falla antes de mandar nada', async () => {
  estudio.preparadorUgc(undefined)
  preparar([hecho('no debería salir')])
  const t = await nuevo({ orquestador: 'modelo-de-prueba' })
  await estudio.generarUgc(t.id)
  const fallo = await hasta(t.id, (x) => x.estado === 'error')
  assert.match(fallo.error!, /no están listos para escribir el prompt/)
  assert.equal(empezados, 0)
  assert.deepEqual([fallo.remoto, fallo.promptPreparado], [undefined, undefined])
  // Con «Directo» ese mismo trabajo sale, con lo escrito.
  await estudio.editarUgc(t.id, { orquestador: '' })
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || (x.estado === 'error' && x.error !== fallo.error))
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.deepEqual([empezados, guionPedido], [1, `Saluda a cámara. ${FIJAS}`])
})

test('el idioma se elige al crear y al editar, y uno que no existe se rechaza', async () => {
  // Sin decirlo no se guarda nada: es el español, como en los trabajos de antes.
  const sin = estudio.crearUgc({ proveedor: 'falso' })
  assert.equal(sin.idioma, undefined)
  for (const nada of ['', null]) assert.equal(estudio.crearUgc({ proveedor: 'falso', idioma: nada }).idioma, undefined)
  const t = estudio.crearUgc({ proveedor: 'falso', idioma: 'en' })
  assert.equal(t.idioma, 'en')
  assert.equal(fichaDe(t.id).idioma, 'en', 'Queda en la ficha.')
  assert.equal((await estudio.editarUgc(t.id, { idioma: 'pt' })).idioma, 'pt')
  // Uno inventado, o que no es texto, no crea ni cambia nada, y dice cuáles hay.
  const antes = estudio.trabajosUgc().length
  for (const malo of ['klingon', 'ES', 7, {}]) {
    assert.throws(() => estudio.crearUgc({ proveedor: 'falso', idioma: malo }), /Ese idioma no está\. Hay: es \(Español\), en \(Inglés\)/)
    await assert.rejects(estudio.editarUgc(t.id, { idioma: malo }), /Ese idioma no está/)
  }
  assert.equal(estudio.trabajosUgc().length, antes)
  assert.equal(fichaDe(t.id).idioma, 'pt')
  // La página y la skill reciben la lista.
  assert.deepEqual(estudio.estudioUgc().idiomas.map((i) => i.id), ['es', 'en', 'pt', 'fr', 'it', 'de'])
})

test('al proveedor que hace la voz le llega el idioma elegido; sin elegirlo, el español', async () => {
  preparar([hecho('en español')])
  const t = await nuevo({ guion: 'Has que hable de la IA.' })
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(guionPedido, `Has que hable de la IA. ${fijasUgc({ idioma: 'es' })}`)
  assert.match(guionPedido!, /La persona habla en español latino.*no habla en inglés/)
  assert.match(guionPedido!, /sin interfaz ni barra de estado de teléfono/)
  // Con otro idioma, el suyo.
  preparar([hecho('en inglés')])
  const ingles = await nuevo({ idioma: 'en' })
  await estudio.generarUgc(ingles.id)
  const otro = await hasta(ingles.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(otro.estado, 'listo', otro.error ?? '')
  assert.equal(guionPedido, `Saluda a cámara. ${fijasUgc({ idioma: 'en' })}`)
  assert.ok(guionPedido!.includes('La persona habla en inglés') && !guionPedido!.includes('español'))
})

test('cambiar el idioma cambia el pedido: se van el número del proveedor y el prompt preparado', async () => {
  const t = await nuevo({ orquestador: 'modelo-de-prueba' })
  const aMedias = { estado: 'error' as const, error: 'Falló.', remoto: 'x', remotoDe: 'falso', promptPreparado: 'Uno ya escrito.' }
  escribir(t, aMedias)
  // Ponerle el español a uno de antes, que no traía idioma, no cambia nada: ya hablaba en español.
  const igual = await estudio.editarUgc(t.id, { idioma: 'es' })
  assert.deepEqual([igual.idioma, igual.remoto, igual.promptPreparado, igual.error], ['es', 'x', 'Uno ya escrito.', 'Falló.'])
  const otro = await estudio.editarUgc(t.id, { idioma: 'en' })
  assert.deepEqual([otro.idioma, otro.remoto, otro.remotoDe, otro.promptPreparado, otro.error, otro.estado], ['en', undefined, undefined, undefined, undefined, 'borrador'])
  // El mismo otra vez tampoco es un cambio.
  escribir(otro, aMedias)
  const mismo = await estudio.editarUgc(t.id, { idioma: 'en' })
  assert.deepEqual([mismo.remoto, mismo.promptPreparado], ['x', 'Uno ya escrito.'])
  // Donde la voz no la hace el proveedor el idioma no es del pedido: se guarda sin tocar lo ya pagado.
  const guia = await conGuia()
  escribir(guia, { remoto: 'y', remotoDe: 'falso-guia' })
  const conIdioma = await estudio.editarUgc(guia.id, { idioma: 'fr' })
  assert.deepEqual([conIdioma.idioma, conIdioma.remoto], ['fr', 'y'])
})

test('con orquestador, el encargo dice el idioma y las frases fijas las pone el código, una sola vez', async () => {
  preparar([hecho('con idioma')])
  conPreparador(() => 'Una chica en su cocina habla de la IA.')
  const t = await nuevo({ orquestador: 'modelo-de-prueba', idioma: 'en' })
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.match(encargos[0].encargo, /La persona habla en inglés: lo que escribas que diga va en ese idioma/)
  assert.equal(guionPedido, `Una chica en su cocina habla de la IA. ${fijasUgc({ idioma: 'en' })}`)
  assert.equal(guionPedido!.split('La persona habla en').length, 2)
  assert.equal(fin.promptPreparado, 'Una chica en su cocina habla de la IA.', 'En la ficha queda solo lo del modelo.')
  estudio.preparadorUgc(undefined)
})

// ─── Clips encadenados: lo dicho no cabe en un clip ──────────────────────────

/** Tres frases que no caben de dos en dos en un clip: un tramo cada una. */
const TRES_FRASES = 'Hoy te quiero enseñar una cosa que me cambió las mañanas por completo. La encontré de casualidad buscando otra cosa en una tienda del centro. Desde entonces no salgo de casa sin ella y te cuento por qué.'

/** Lo que pasó, en orden: cada pedido, cada clip que llega, cada fotograma que se saca y cada unión. */
let pasosClips: string[] = []
/** Los pedidos que le llegaron al proveedor de mentira, en orden. */
let pedidosClips: PedidoUgc[] = []
/** Los pedidos que se mandaron con otro todavía sin acabar: en serie, ninguno. */
let solapados = 0
let abierto: string | undefined
const enVuelo = new Map<string, { p: PedidoUgc; numero: number; mirado: number }>()
/** Lo que el proveedor de mentira contesta a un pedido cada vez que se le pregunta. Por defecto, lo hace. */
let contestaClips: (p: PedidoUgc, numero: number, mirado: number) => AvanceUgc = (p, numero) => clipHecho(p, numero)
/** Lo que pasa al sacar un fotograma, y si unir falla. */
let alSacarCuadro: (() => void) | undefined
let unirFalla = false

/** Como Flow: deja el video en la carpeta, con el nombre que le pidieron, y dice lo que gastó. */
const clipHecho = (p: PedidoUgc, numero: number): AvanceUgc => {
  const archivo = join(p.carpeta!, p.salida ?? 'flow.mp4')
  writeFileSync(archivo, `video de ${p.salida ?? 'flow.mp4'}`)
  return { listo: true, archivo, costo: `10 créditos de Falso en clips, quedan ${1000 - numero * 10}` }
}
/** Como Flow de verdad: primero en su fila, y a la siguiente pregunta, hecho. */
const trasLaFila = (p: PedidoUgc, numero: number, mirado: number): AvanceUgc => (mirado ? clipHecho(p, numero) : { listo: false, enFila: true, aviso: 'En fila' })

const falsoClips: Adaptador = {
  ...falso,
  id: 'falso-clips',
  nombre: 'Falso en clips',
  repideGratis: true,
  async empezar(_llave, p) {
    // Como los de verdad: si lo cancelaron justo antes, no se llega a crear.
    p.seguir?.()
    if (abierto) solapados++
    pedidosClips.push(p)
    const trabajo = `clip-remoto-${pedidosClips.length}`
    enVuelo.set(trabajo, { p, numero: pedidosClips.length, mirado: 0 })
    abierto = trabajo
    pasosClips.push(`pide ${p.salida ?? 'flow.mp4'}`)
    return { trabajo }
  },
  async mirar(_llave, trabajo) {
    const suyo = enVuelo.get(trabajo)
    if (!suyo) throw new ErrorProveedor('No conozco ese pedido.', 404)
    const r = contestaClips(suyo.p, suyo.numero, suyo.mirado++)
    if (r.listo || r.error) {
      if (abierto === trabajo) abierto = undefined
      pasosClips.push(`${r.listo ? 'llega' : 'falla'} ${suyo.p.salida ?? 'flow.mp4'}`)
    }
    return r
  }
}
after(registrarAdaptadorUgc(falsoClips))

/** Deja al proveedor de mentira a cero, y pone el fotograma y la unión de mentira: sin FFmpeg. Al acabar la prueba se quitan. */
function prepararClips(ctx: TestContext, contesta: typeof contestaClips = trasLaFila) {
  pasosClips = []
  pedidosClips = []
  solapados = 0
  abierto = undefined
  enVuelo.clear()
  contestaClips = contesta
  alSacarCuadro = undefined
  unirFalla = false
  estudio.herramientasVideoUgc({
    async ultimoCuadro(clip, png) {
      assert.ok(existsSync(clip), `Se pidió el último fotograma de ${basename(clip)}, que no está.`)
      pasosClips.push(`saca ${basename(png)} de ${basename(clip)}`)
      writeFileSync(png, PNG)
      alSacarCuadro?.()
    },
    async unir(clips, destino) {
      pasosClips.push(`une ${clips.map((c) => basename(c)).join(' + ')}`)
      if (unirFalla) throw new Error('el FFmpeg de mentira no quiso')
      writeFileSync(destino, clips.map((c) => readFileSync(c, 'utf8')).join(' + '))
    }
  })
  ctx.after(() => {
    estudio.herramientasVideoUgc()
    estudio.preparadorUgc(undefined)
  })
}

/** Un audio del Audio Studio corregido a mano para que diga las tres frases: tres tramos. */
async function audioLargo(nombre = 'Anuncio largo'): Promise<AudioUgc> {
  const a = await audioListo(nombre)
  const largo = audios.guardarAudioUgc({ id: a.id, texto: TRES_FRASES, ritmo: 'normal' })
  assert.equal(tramosAudioUgc(largo).length, 3, 'El audio de mentira ya no sale en tres tramos.')
  return largo
}

/** Un trabajo del proveedor de mentira con ese audio largo y su foto. */
async function enClips(extra: Record<string, unknown> = {}): Promise<TrabajoUgc> {
  const a = await audioLargo()
  const t = await nuevo({ proveedor: 'falso-clips', estilo: 'testimonio', audio: a.id, ...extra })
  assert.equal(t.audio!.tramos!.length, 3)
  return t
}

const UNO_FALLA = (cual: string, motivo = 'Falso no pudo con ese.'): typeof contestaClips => (p, numero) => (p.salida === cual ? { listo: false, error: motivo } : clipHecho(p, numero))
/** El tramo que le encargaron al modelo: lo que viene detrás de «Lo que dice, con sus pausas (audio «…»):». */
const tramoEncargado = (encargo: string) => /^Lo que dice, con sus pausas \(audio «[^»]*»\): (.+)$/m.exec(encargo)![1]
const sueltos = (id: string) => readdirSync(join(casa, id)).filter((f) => /^(?:clip|cuadro|clips\.)/.test(f)).sort()
const acabado = (antes?: TrabajoUgc) => (x: TrabajoUgc) => x.estado === 'listo' || (x.estado === 'error' && x.error !== antes?.error)

test('lo dicho que no cabe en un clip sale en varios, en serie, cada uno desde el último fotograma del anterior', async (ctx) => {
  prepararClips(ctx)
  const t = await enClips()
  assert.deepEqual(t.audio!.tramos, tramosAudioUgc(audios.audioUgcListo(t.audio!.id)), 'Los tramos se guardan con la copia del audio.')
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, acabado())
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  // Uno detrás de otro: el siguiente no se pide hasta tener el anterior y su último fotograma.
  assert.deepEqual(pasosClips, [
    'pide clip-1.mp4', 'llega clip-1.mp4',
    'saca cuadro-1.png de clip-1.mp4', 'pide clip-2.mp4', 'llega clip-2.mp4',
    'saca cuadro-2.png de clip-2.mp4', 'pide clip-3.mp4', 'llega clip-3.mp4',
    'une clip-1.mp4 + clip-2.mp4 + clip-3.mp4'
  ])
  assert.equal(solapados, 0, 'Se mandó un clip con otro todavía sin acabar.')
  // Cada pedido lleva su archivo, su prompt y, del segundo en adelante, dónde empieza.
  assert.deepEqual(pedidosClips.map((p) => p.salida), ['clip-1.mp4', 'clip-2.mp4', 'clip-3.mp4'])
  assert.deepEqual(pedidosClips.map((p) => p.desde && [basename(p.desde.ruta), p.desde.tipo]), [undefined, ['cuadro-1.png', 'image/png'], ['cuadro-2.png', 'image/png']])
  for (const [i, p] of pedidosClips.entries()) {
    assert.equal(p.guion, guionClipUgc(t, falsoClips, i), `El prompt del clip ${i + 1}.`)
    assert.equal(p.carpeta, join(casa, t.id))
    assert.equal(basename(p.foto.ruta), 'foto.png')
    assert.equal(p.conFoto, true, 'Cada clip nuevo recibe la foto original.')
    assert.deepEqual([p.formato, p.resolucion], [t.formato, t.resolucion])
  }
  assert.ok(pedidosClips[0].guion.includes(estiloDe('testimonio')!.indicacion) && pedidosClips[0].guion.includes('Saluda a cámara.'))
  assert.ok(pedidosClips[1].guion.startsWith('Es la continuación de la misma toma'))
  // Unidos en el resultado, y de los clips no queda nada suelto.
  assert.equal(readFileSync(join(casa, t.id, 'resultado.mp4'), 'utf8'), 'video de clip-1.mp4 + video de clip-2.mp4 + video de clip-3.mp4')
  assert.deepEqual(sueltos(t.id), [], 'Quedaron clips o fotogramas en la carpeta.')
  assert.equal(fin.clips, undefined, 'Al acabar, los apuntes de los clips se limpian con el «listo».')
  // El costo es el de todos.
  assert.equal(fin.costo, '30 créditos de Falso en clips en 3 clips, quedan 970')
  assert.deepEqual([fin.remoto, fin.remotoDe, fin.aviso, fin.nota], [undefined, undefined, undefined, undefined])
  assert.ok(estudio.estudioUgc().trabajos.find((x) => x.id === t.id)!.hayVideo)
  assert.equal(estudio.ocupadoUgc(), null)
})

test('antes de generar se dice lo que gastan todos los clips, no uno', async () => {
  const a = await audioLargo()
  const corto = await audioListo()
  // Con Google Flow de verdad, pero sin pedirle nada: crear no genera.
  assert.match(estudio.crearUgc({ proveedor: 'flow', audio: a.id }).estimado!, /^30 créditos de tu cuenta de Google \(3 clips de 8 s, encadenados\)/)
  assert.match(estudio.crearUgc({ proveedor: 'flow', audio: corto.id }).estimado!, /^10 créditos de tu cuenta de Google \(un clip de 8 s\)/)
  assert.match(estudio.crearUgc({ proveedor: 'flow', guion: 'Hola.' }).estimado!, /^10 créditos de tu cuenta de Google \(un clip de 8 s\)/)
})

test('un audio que cabe en un clip sigue yendo por el camino de siempre', async (ctx) => {
  prepararClips(ctx)
  const a = await audioListo()
  const t = await nuevo({ proveedor: 'falso-clips', estilo: 'testimonio', audio: a.id })
  assert.equal(t.audio!.tramos!.length, 1)
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, acabado())
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.deepEqual(pasosClips, ['pide flow.mp4', 'llega flow.mp4'], 'Ni fotogramas ni unión.')
  assert.equal(pedidosClips.length, 1)
  assert.deepEqual([pedidosClips[0].salida, pedidosClips[0].desde], [undefined, undefined])
  assert.equal(pedidosClips[0].guion, guionEnteroUgc(t, falsoClips))
  assert.ok(!pedidosClips[0].guion.includes('cierra la boca'), 'Las frases de encadenar no van en un trabajo de un clip.')
  assert.equal(fin.clips, undefined)
  assert.equal(readFileSync(join(casa, t.id, 'resultado.mp4'), 'utf8'), 'video de flow.mp4')
  assert.ok(!existsSync(join(casa, t.id, 'flow.mp4')))
  // Y con otra clase de proveedor el audio largo no encadena nada: ahí la voz es de verdad.
  mirarGuia = [() => ({ listo: false, error: 'Hasta aquí.' })]
  miradosGuia = 0
  creados = 0
  const largo = await audioLargo()
  const deGuia = await conGuia()
  await estudio.editarUgc(deGuia.id, { audio: largo.id })
  await estudio.generarUgc(deGuia.id)
  const otro = await hasta(deGuia.id, (x) => x.estado === 'error')
  assert.equal(otro.error, 'Hasta aquí.')
  assert.deepEqual([creados, otro.clips, pedidosClips.length], [1, undefined, 1])
})

test('si un clip falla, los ya hechos no se piden ni se pagan otra vez al reintentar', async (ctx) => {
  prepararClips(ctx, UNO_FALLA('clip-2.mp4'))
  const t = await enClips()
  await estudio.generarUgc(t.id)
  const fallo = await hasta(t.id, (x) => x.estado === 'error')
  assert.match(fallo.error!, /^Clip 2 de 3: Falso no pudo con ese\. Los 1 clips ya hechos quedan guardados: Reintentar sigue desde este, sin volver a pagarlos\.$/)
  assert.equal(pedidosClips.length, 2)
  // El primero sigue hecho, en la ficha y en disco, con su fotograma; el segundo tiene ya su prompt, pero no está.
  assert.deepEqual(fallo.clips!.map((c) => !!c.listo), [true, false])
  assert.deepEqual(fallo.clips!.map((c) => c.prompt), pedidosClips.map((p) => p.guion))
  assert.deepEqual(sueltos(t.id), ['clip-1.mp4', 'cuadro-1.png'])
  assert.equal(fallo.costo, '10 créditos en 1 de 3 clips')
  assert.deepEqual([fallo.remoto, fallo.remotoDe], [undefined, undefined], 'El pedido que el proveedor dio por perdido no se retoma.')
  assert.ok(!existsSync(join(casa, t.id, 'resultado.mp4')))

  // Reintentar: solo el segundo y el tercero.
  contestaClips = trasLaFila
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, acabado(fallo))
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(pedidosClips.length, 4, 'Dos la primera vez y dos al reintentar: el primero no se pide otra vez.')
  assert.deepEqual(pedidosClips.map((p) => p.salida), ['clip-1.mp4', 'clip-2.mp4', 'clip-2.mp4', 'clip-3.mp4'])
  // El mismo prompt y el mismo fotograma: otro distinto sería, para el proveedor, otro pedido.
  assert.equal(pedidosClips[2].guion, pedidosClips[1].guion)
  assert.equal(pedidosClips[2].guion, guionClipUgc(t, falsoClips, 1))
  assert.equal(pedidosClips[2].desde!.ruta, pedidosClips[1].desde!.ruta)
  assert.deepEqual(pasosClips.filter((p) => p.startsWith('saca')), ['saca cuadro-1.png de clip-1.mp4', 'saca cuadro-2.png de clip-2.mp4'], 'El fotograma del primero se sacó dos veces.')
  assert.equal(solapados, 0)
  assert.equal(readFileSync(join(casa, t.id, 'resultado.mp4'), 'utf8'), 'video de clip-1.mp4 + video de clip-2.mp4 + video de clip-3.mp4')
  assert.deepEqual(sueltos(t.id), [])
  assert.equal(fin.clips, undefined, 'Al acabar, los apuntes de los clips se limpian con el «listo».')
  assert.equal(fin.costo, '30 créditos de Falso en clips en 3 clips, quedan 960')
})

test('un clip que el proveedor dice hecho pero no dejó en la carpeta no cuenta como hecho', async (ctx) => {
  prepararClips(ctx, (p, numero) => (p.salida === 'clip-2.mp4' ? { listo: true, archivo: join(p.carpeta!, p.salida) } : clipHecho(p, numero)))
  const t = await enClips()
  await estudio.generarUgc(t.id)
  const fallo = await hasta(t.id, (x) => x.estado === 'error')
  assert.match(fallo.error!, /^Clip 2 de 3: Falso en clips dijo que estaba hecho, pero el video no llegó a la carpeta\./)
  assert.deepEqual(fallo.clips!.map((c) => !!c.listo), [true, false])
  assert.deepEqual(sueltos(t.id), ['clip-1.mp4', 'cuadro-1.png'])
})

test('cancelar entre un clip y otro deja los hechos, y lo dice', async (ctx) => {
  prepararClips(ctx)
  const t = await enClips()
  // Justo cuando ya está el primero y todavía no se mandó el segundo.
  alSacarCuadro = () => {
    alSacarCuadro = undefined
    estudio.pararUgc(t.id)
  }
  await estudio.generarUgc(t.id)
  const parado = await hasta(t.id, (x) => x.estado === 'borrador' || x.estado === 'error' || x.estado === 'listo')
  assert.equal(parado.estado, 'borrador', parado.error ?? '')
  assert.equal(parado.nota, 'Lo cancelaste entre un clip y otro. Los 1 clips ya hechos quedan guardados y no se vuelven a pagar: Generar sigue desde el 2.')
  assert.equal(pedidosClips.length, 1, 'El segundo se mandó (y se cobra) ya cancelado.')
  assert.deepEqual(parado.clips!.map((c) => !!c.listo), [true, false])
  assert.deepEqual(sueltos(t.id), ['clip-1.mp4', 'cuadro-1.png'])
  assert.deepEqual([parado.remoto, parado.error], [undefined, undefined])
  assert.equal(estudio.ocupadoUgc(), null)

  // Con uno ya en la fila del proveedor, que no deja cancelar: se dice cuál es, y que se recoge sin gastar otra vez.
  contestaClips = (p, numero) => (p.salida === 'clip-2.mp4' ? { listo: false, aviso: 'Lo está generando' } : clipHecho(p, numero))
  await estudio.generarUgc(t.id)
  const enMarcha = await hasta(t.id, (x) => x.estado === 'generando' && x.aviso === 'Clip 2 de 3: lo está generando')
  assert.equal(enMarcha.remoto, 'clip-remoto-2')
  estudio.pararUgc(t.id)
  const otra = await hasta(t.id, (x) => x.estado === 'borrador')
  assert.match(otra.nota!, /^Lo cancelaste aquí, pero Falso en clips no deja cancelar un pedido ya mandado: el clip 2 sigue en su fila/)
  assert.match(otra.nota!, /se recoge sin gastar otra vez\. Los 1 clips ya hechos quedan guardados y no se vuelven a pagar: Generar sigue desde el 2\.$/)
  assert.deepEqual([otra.remoto, otra.remotoDe], ['clip-remoto-2', 'falso-clips'])
  assert.equal(pedidosClips.length, 2)

  // Generar sin cambiar nada: recoge el que estaba en vuelo y pide solo el que falta.
  contestaClips = trasLaFila
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, acabado())
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.deepEqual(pedidosClips.map((p) => p.salida), ['clip-1.mp4', 'clip-2.mp4', 'clip-3.mp4'], 'Tres clips, tres pedidos: cancelar no hizo pagar ninguno dos veces.')
  assert.deepEqual(pasosClips.filter((p) => p.startsWith('saca')), ['saca cuadro-1.png de clip-1.mp4', 'saca cuadro-2.png de clip-2.mp4'])
  assert.equal(fin.nota, undefined)
  assert.deepEqual(sueltos(t.id), [])
})

test('si los clips no se pueden unir, siguen ahí y reintentar solo vuelve a unirlos', async (ctx) => {
  prepararClips(ctx)
  unirFalla = true
  const t = await enClips()
  await estudio.generarUgc(t.id)
  const fallo = await hasta(t.id, (x) => x.estado === 'error')
  assert.equal(fallo.error, 'Los 3 clips están hechos y pagados, pero no se pudieron unir (el FFmpeg de mentira no quiso). Pulsa Reintentar: solo vuelve a unirlos, sin gastar.')
  assert.equal(pedidosClips.length, 3)
  assert.deepEqual(fallo.clips!.map((c) => c.listo), [true, true, true])
  assert.deepEqual(sueltos(t.id), ['clip-1.mp4', 'clip-2.mp4', 'clip-3.mp4', 'cuadro-1.png', 'cuadro-2.png'], 'Los clips pagados tienen que seguir en disco, y la unión a medias no.')
  assert.ok(!existsSync(join(casa, t.id, 'resultado.mp4')))
  assert.equal(fallo.costo, '30 créditos en 3 de 3 clips')

  unirFalla = false
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, acabado(fallo))
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(pedidosClips.length, 3, 'Reintentar la unión volvió a pedir (y a cobrar) un clip.')
  assert.deepEqual(pasosClips.filter((p) => !p.startsWith('une')).length, 8, 'Tampoco se preguntó ni se sacó nada más.')
  assert.equal(pasosClips.filter((p) => p.startsWith('une')).length, 2)
  assert.equal(readFileSync(join(casa, t.id, 'resultado.mp4'), 'utf8'), 'video de clip-1.mp4 + video de clip-2.mp4 + video de clip-3.mp4')
  assert.deepEqual(sueltos(t.id), [])
  assert.equal(fin.costo, '30 créditos de Falso en clips en 3 clips, quedan 970')
})

test('generar otra vez sobre uno listo, o de cero sobre uno a medias, vuelve a pedir todos los clips', async (ctx) => {
  prepararClips(ctx)
  const t = await enClips()
  await estudio.generarUgc(t.id)
  const primero = await hasta(t.id, acabado())
  assert.equal(primero.estado, 'listo', primero.error ?? '')
  assert.equal(pedidosClips.length, 3)
  // Otra toma: los clips de la anterior ya no valen (ni están), y el video de antes se queda hasta tener el nuevo.
  contestaClips = UNO_FALLA('clip-2.mp4')
  await estudio.generarUgc(t.id)
  const fallo = await hasta(t.id, (x) => x.estado === 'error')
  assert.deepEqual(pedidosClips.map((p) => p.salida), ['clip-1.mp4', 'clip-2.mp4', 'clip-3.mp4', 'clip-1.mp4', 'clip-2.mp4'], 'Sobre uno listo, generar es una toma nueva desde el primer clip.')
  assert.equal(pedidosClips[3].desde, undefined)
  assert.deepEqual(fallo.clips!.map((c) => !!c.listo), [true, false])
  assert.equal(readFileSync(join(casa, t.id, 'resultado.mp4'), 'utf8'), 'video de clip-1.mp4 + video de clip-2.mp4 + video de clip-3.mp4', 'El video de antes se perdió con el intento que falló.')
  assert.deepEqual(sueltos(t.id), ['clip-1.mp4', 'cuadro-1.png'])

  // De cero, a propósito: lo hecho a medias se borra y se piden los tres.
  contestaClips = trasLaFila
  const antes = pasosClips.filter((p) => p.startsWith('saca')).length
  await estudio.generarUgc(t.id, { nuevo: true })
  assert.deepEqual(sueltos(t.id), [], 'Al empezar de cero quedó un clip (o su fotograma) de la toma anterior.')
  const fin = await hasta(t.id, acabado(fallo))
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.deepEqual(pedidosClips.slice(5).map((p) => p.salida), ['clip-1.mp4', 'clip-2.mp4', 'clip-3.mp4'])
  assert.equal(pasosClips.filter((p) => p.startsWith('saca')).length, antes + 2, 'Los fotogramas son de los clips nuevos.')
  for (const [i, p] of pedidosClips.slice(5).entries()) assert.equal(p.guion, guionClipUgc(t, falsoClips, i))
  assert.equal(fin.clips, undefined, 'Al acabar, los apuntes de los clips se limpian con el «listo».')
  assert.equal(fin.costo, '30 créditos de Falso en clips en 3 clips, quedan 920', 'El costo es el de esta toma, no la suma de las anteriores.')
})

test('cambiar el pedido a medias borra los clips y sus archivos; cambiar el título, no', async (ctx) => {
  prepararClips(ctx, UNO_FALLA('clip-2.mp4'))
  const t = await enClips()
  await estudio.generarUgc(t.id)
  const fallo = await hasta(t.id, (x) => x.estado === 'error')
  assert.deepEqual(sueltos(t.id), ['clip-1.mp4', 'cuadro-1.png'])
  // El título no es del pedido.
  const renombrado = await estudio.editarUgc(t.id, { titulo: 'Otro nombre' })
  assert.deepEqual(renombrado.clips, fallo.clips)
  assert.deepEqual(sueltos(t.id), ['clip-1.mp4', 'cuadro-1.png'])
  // El guion sí: lo que había era de otro pedido.
  const cambiado = await estudio.editarUgc(t.id, { guion: 'Sonríe y saluda.' })
  assert.deepEqual([cambiado.clips, cambiado.estado, cambiado.error], [undefined, 'borrador', undefined])
  assert.ok(!('clips' in JSON.parse(readFileSync(join(casa, t.id, 'trabajo.json'), 'utf8'))), 'En la ficha tampoco quedan.')
  assert.deepEqual(sueltos(t.id), [])
  // Y lo siguiente empieza por el primero, con el texto nuevo.
  contestaClips = trasLaFila
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, acabado(fallo))
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.deepEqual(pedidosClips.slice(2).map((p) => p.salida), ['clip-1.mp4', 'clip-2.mp4', 'clip-3.mp4'])
  for (const [i, p] of pedidosClips.slice(2).entries()) assert.equal(p.guion, guionClipUgc(cambiado, falsoClips, i))
  assert.ok(pedidosClips[2].guion.includes('Sonríe y saluda.'))

  // Lo mismo al cambiar el audio, la foto o quitarla: con clips a medias como los dejaría un intento cortado.
  const aMedias = () => {
    escribir(fichaDe(t.id), { estado: 'error', error: 'Clip 2 de 3: falló.', clips: [{ prompt: 'El del primero.', listo: true, costo: '10 créditos' }, { prompt: 'El del segundo.' }] })
    for (const f of ['clip-1.mp4', 'clip-1.mp4.huella', 'cuadro-1.png', 'clips.parcial.mp4']) writeFileSync(join(casa, t.id, f), 'de antes')
  }
  const corto = await audioListo()
  for (const cambio of [
    () => estudio.editarUgc(t.id, { audio: corto.id }),
    () => estudio.editarUgc(t.id, { formato: '16:9' }),
    () => estudio.editarUgc(t.id, { orquestador: 'modelo-de-prueba' }),
    () => estudio.subirUgc(t.id, 'foto', 'image/png', PNG, 'otra.png'),
    () => estudio.quitarUgc(t.id, 'foto')
  ]) {
    aMedias()
    assert.deepEqual(sueltos(t.id), ['clip-1.mp4', 'clip-1.mp4.huella', 'clips.parcial.mp4', 'cuadro-1.png'])
    const con = await cambio()
    assert.equal(con.clips, undefined, String(cambio))
    assert.deepEqual(sueltos(t.id), [], String(cambio))
  }
  assert.ok(existsSync(join(casa, t.id, 'resultado.mp4')), 'El video que ya había no es un clip: se queda.')
})

test('con orquestador, el modelo escribe cada clip una sola vez, con solo su tramo', async (ctx) => {
  prepararClips(ctx, UNO_FALLA('clip-2.mp4'))
  // El modelo devuelve lo que dice el tramo que le encargaron, con su escena delante.
  encargos = []
  estudio.preparadorUgc(async (modelo, encargo, cwd) => {
    encargos.push({ modelo, encargo, cwd })
    return `  Una chica en su cocina,\n con luz de mañana. ${tramoEncargado(encargo)} `
  })
  const t = await enClips({ orquestador: 'modelo-de-prueba' })
  const tramos = t.audio!.tramos!
  const cuerpo = (i: number) => `Una chica en su cocina, con luz de mañana. ${tramos[i].dice}`
  await estudio.generarUgc(t.id)
  const fallo = await hasta(t.id, (x) => x.estado === 'error')
  assert.match(fallo.error!, /^Clip 2 de 3: Falso no pudo con ese\./)
  // Uno por clip pedido, cada uno con su tramo y sin los de los demás.
  assert.equal(encargos.length, 2)
  for (const [i, e] of encargos.entries()) {
    assert.deepEqual([e.modelo, e.cwd], ['modelo-de-prueba', join(casa, t.id)])
    for (const [k, tramo] of tramos.entries()) assert.equal(e.encargo.includes(tramo.dice), i === k, `Encargo ${i + 1}, tramo ${k + 1}.`)
    assert.ok(!e.encargo.includes(t.audio!.dice), 'Al modelo le llegó el audio entero.')
    assert.ok(e.encargo.includes('Saluda a cámara.') && e.encargo.includes(estiloDe('testimonio')!.indicacion))
  }
  // Al proveedor le llega lo del modelo, con la continuidad que pone siempre el código alrededor.
  for (const [i, p] of pedidosClips.entries()) assert.equal(p.guion, guionClipUgc(t, falsoClips, i, cuerpo(i)))
  assert.ok(pedidosClips[1].guion.startsWith('Es la continuación de la misma toma'))
  assert.ok(!pedidosClips[0].guion.includes(estiloDe('testimonio')!.indicacion), 'Con orquestador el estilo no se antepone: ya lo juntó el modelo.')
  assert.equal(fallo.promptPreparado, undefined)

  // Reintentar: el del primero y el del segundo ya están escritos; solo se encarga el tercero.
  contestaClips = trasLaFila
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, acabado(fallo))
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(encargos.length, 3, 'El reintento volvió a llamar al modelo para un clip ya preparado.')
  assert.ok(encargos[2].encargo.includes(tramos[2].dice))
  assert.equal(pedidosClips.length, 4)
  assert.equal(pedidosClips[2].guion, pedidosClips[1].guion, 'El clip que falló se repide con el mismo prompt.')
  assert.equal(pedidosClips[3].guion, guionClipUgc(t, falsoClips, 2, cuerpo(2)))
  // (El segundo se pidió dos veces en esta prueba, con el mismo prompt: por eso se miran los distintos.)
  assert.deepEqual([...new Set(pedidosClips.map((p) => p.guion))], [0, 1, 2].map((i) => guionClipUgc(t, falsoClips, i, cuerpo(i))))
})

test('si el modelo recorta lo que dice un tramo, ese clip no se manda, y los de antes se quedan', async (ctx) => {
  prepararClips(ctx)
  encargos = []
  estudio.preparadorUgc(async (modelo, encargo, cwd) => {
    encargos.push({ modelo, encargo, cwd })
    // El primero lo hace bien; en el segundo resume.
    return encargos.length === 2 ? 'Una chica dice «La encontré de casualidad».' : tramoEncargado(encargo)
  })
  const t = await enClips({ orquestador: 'modelo-de-prueba' })
  await estudio.generarUgc(t.id)
  const fallo = await hasta(t.id, (x) => x.estado === 'error')
  assert.match(fallo.error!, /^Clip 2 de 3: el modelo cambió o recortó lo que dice el audio, y no se mandó nada\. Reinténtalo, o elige «Prompt: Directo»\. Los 1 clips ya hechos quedan guardados/)
  assert.equal(pedidosClips.length, 1)
  assert.deepEqual(fallo.clips!.map((c) => [!!c.listo, !!c.prompt]), [[true, true]], 'Un prompt que no pasa no se guarda: el reintento se lo vuelve a pedir al modelo.')
  // Sin nadie que escriba, tampoco se manda nada.
  estudio.preparadorUgc(undefined)
  await estudio.generarUgc(t.id)
  const sin = await hasta(t.id, acabado(fallo))
  assert.match(sin.error!, /no están listos para escribir el prompt/)
  assert.equal(pedidosClips.length, 1)
  // El fotograma ni se llegó a sacar: sin prompt no hay nada que mandar.
  assert.deepEqual(sueltos(t.id), ['clip-1.mp4'])
  assert.deepEqual(pasosClips, ['pide clip-1.mp4', 'llega clip-1.mp4'])
})

// ─── La pausa del proveedor: se espera y se manda otra vez, sin fallar ─────────
//
// Google pausa una cuenta un rato («actividad inusual») sin gastar nada. El estudio no lo da por fallo: el trabajo deja
// el turno (queda en cola en su ficha, con su aviso y `pausaHasta`), un temporizador lo devuelve a la cola cuando acaba
// la pausa y `hacer` lo manda otra vez él solo. Mientras espera no ocupa el turno: otros trabajos corren.
//
// La espera lleva 20 s de margen sobre la hora que da el proveedor (`esperarPausa`). Para no dormirlos, la hora de las
// pruebas que sí esperan cae en el pasado cercano: con «hace 19,6 s» la espera de verdad son unos 400 ms.
const MARGEN_PAUSA = 20_000
const PAUSADO = 'Google pausó la cuenta un rato por «actividad inusual». No se gastó nada.'
/** El proveedor dice que está en pausa y que vuelve en `ms` (contados ya con el margen: lo que de verdad se espera). */
const enPausa = (ms: number) => (): AvanceUgc => ({ listo: false, error: PAUSADO, vuelveA: Date.now() - MARGEN_PAUSA + ms })
/** El trabajo mientras espera la pausa: en cola, con el aviso de la pausa (no el de la cola de siempre). */
const esperandoPausa = (x: TrabajoUgc) => x.estado === 'cola' && !!x.aviso?.includes('pausó la cuenta')
/** La hora como la dice el aviso («12:38 p.m.», con el espacio que ponga el sistema). */
const HORA = String.raw`\d{1,2}:\d{2}\s[ap]\.\s?m\.`
const unRato = (ms: number) => new Promise((r) => setTimeout(r, ms))

test('si el proveedor está en pausa, el video espera en cola y se manda solo al acabar, sin fallar', async () => {
  preparar([enPausa(600), generando, hecho('tras la pausa')])
  const t = await nuevo()
  const antes = Date.now()
  await estudio.generarUgc(t.id)
  const espera = await hasta(t.id, (x) => esperandoPausa(x) || x.estado === 'error' || x.estado === 'listo')
  assert.equal(espera.estado, 'cola', espera.error ?? 'Acabó sin pasar por la espera.')
  assert.match(espera.aviso!, new RegExp(`^En pausa hasta las ${HORA}: Falso pausó la cuenta un rato y el video se manda solo\\. No se gastó nada$`))
  assert.deepEqual([espera.remoto, espera.remotoDe, espera.error], [undefined, undefined, undefined], 'El pedido pausado no se retoma: no hay número que guardar.')
  // Hasta cuándo: la hora del proveedor más el margen, que aquí cae unos 600 ms después de pedirlo.
  assert.equal(typeof espera.pausaHasta, 'number')
  assert.ok(espera.pausaHasta! >= antes + 600 && espera.pausaHasta! <= Date.now() + 600, `pausaHasta: ${espera.pausaHasta! - antes} ms después de pedirlo.`)
  assert.equal(empezados, 1, 'Durante la pausa no se manda nada.')
  // No ocupa el turno (no hay nada mandado), pero sigue vivo: no se puede editar ni poner a generar otra vez.
  assert.deepEqual(estudio.estudioUgc().cola, [])
  assert.equal(estudio.ocupadoUgc(), null)
  await assert.rejects(estudio.editarUgc(t.id, { guion: 'Otro.' }), /corriendo/)
  assert.equal((await estudio.generarUgc(t.id)).aviso, espera.aviso, 'Generar otra vez durante la pausa no hace nada.')
  assert.equal(empezados, 1, 'Generar otra vez durante la pausa mandó otro pedido.')

  const fin = await hasta(t.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.equal(empezados, 2, 'Tras la pausa se manda otra vez, una sola.')
  assert.equal(guionPedido, guionEnteroUgc(t, falso), 'El pedido de después es el mismo de antes.')
  assert.equal(readFileSync(join(casa, t.id, 'resultado.mp4'), 'utf8'), 'tras la pausa')
  assert.deepEqual([fin.remoto, fin.remotoDe, fin.aviso, fin.error, fin.nota, fin.pausaHasta], [undefined, undefined, undefined, undefined, undefined, undefined])
  assert.equal(estudio.ocupadoUgc(), null)
  // Ya no está vivo: se puede editar.
  await estudio.editarUgc(t.id, { guion: 'Otro.' })
})

test('al volver de la pausa, el pedido nuevo lleva su número y su aviso de siempre', async () => {
  preparar([enPausa(60), generando])
  const t = await nuevo()
  await estudio.generarUgc(t.id)
  const otra = await hasta(t.id, (x) => (x.estado === 'generando' && x.remoto === 'remoto-2') || x.estado === 'error')
  assert.equal(otra.estado, 'generando', otra.error ?? '')
  assert.equal(otra.remotoDe, 'falso')
  assert.ok(!otra.aviso?.includes('pausó'), `El aviso de la pausa se quedó puesto: ${otra.aviso}`)
  assert.equal(otra.pausaHasta, undefined, 'Al volver a correr, la ficha ya no dice que está en pausa.')
  assert.equal(guionPedido, guionEnteroUgc(t, falso), 'El pedido de después es el mismo de antes.')
  estudio.pararUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'borrador')
  // Este sí llegó al proveedor: el número se queda para recogerlo.
  assert.equal(fin.remoto, 'remoto-2')
})

test('cancelar durante la pausa corta enseguida, sin mandar nada más y diciendo que no se gastó', async () => {
  // La pausa dura un segundo: lo justo para cancelar dentro, y después ver que su temporizador ya no manda nada.
  preparar([enPausa(1_000), hecho('no debía salir')])
  const t = await nuevo()
  await estudio.generarUgc(t.id)
  await hasta(t.id, esperandoPausa)
  // No hay nada en vuelo que cortar: queda en reposo en la misma llamada.
  const fin = estudio.pararUgc(t.id)
  assert.equal(fin.estado, 'borrador', fin.error ?? '')
  assert.equal(fin.nota, 'Dejaste de esperar la pausa: no se gastó nada.')
  assert.deepEqual([fin.remoto, fin.remotoDe, fin.aviso, fin.error, fin.pausaHasta], [undefined, undefined, undefined, undefined, undefined])
  assert.equal(estudio.ocupadoUgc(), null)
  assert.throws(() => estudio.pararUgc(t.id), /no está corriendo/, 'Ya no espera: no hay nada que cancelar.')
  // Pasa la hora a la que iba a volver, y no vuelve.
  await unRato(1_300)
  assert.equal(empezados, 1, 'Tras cancelar se volvió a mandar.')
  assert.equal(mirados, 1)
  assert.equal(fichaDe(t.id).estado, 'borrador')
  assert.ok(!existsSync(join(casa, t.id, 'resultado.mp4')))
  // Y la cola no se queda parada: el siguiente corre.
  preparar([hecho('el siguiente')])
  await estudio.generarUgc(t.id)
  assert.equal((await hasta(t.id, (x) => x.estado === 'listo' || x.estado === 'error')).estado, 'listo')
  assert.equal(empezados, 1)
})

test('cancelar justo cuando llega la pausa cancela: no se queda esperando ni se manda solo después', async () => {
  let id = ''
  // El «Cancelar» cae mientras se le pregunta al proveedor, y esa misma respuesta trae la pausa.
  preparar([() => (estudio.pararUgc(id), enPausa(60)()), hecho('no debía salir')])
  const t = await nuevo()
  id = t.id
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'borrador' && !x.aviso)
  assert.deepEqual([fin.pausaHasta, fin.pausasSeguidas, fin.error], [undefined, undefined, undefined])
  assert.match(fin.nota!, /no se gastó nada/)
  assert.throws(() => estudio.pararUgc(t.id), /no está corriendo/, 'Ya no espera: no hay nada que cancelar.')
  // Pasa la hora a la que habría vuelto, y no vuelve.
  await unRato(300)
  assert.deepEqual([empezados, fichaDe(t.id).estado], [1, 'borrador'])
  assert.equal(estudio.ocupadoUgc(), null)
})

test('una pausa tras otra no se espera sin fin: a la cuarta seguida es el fallo de siempre', async () => {
  // Siempre en pausa, y cada espera de verdad dura un instante.
  preparar([enPausa(10)])
  const t = await nuevo()
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'error' || x.estado === 'listo')
  assert.equal(fin.estado, 'error')
  assert.equal(fin.error, PAUSADO, 'El fallo es lo que dijo el proveedor, tal cual.')
  // Tres esperas, cada una con su pedido de después; la cuarta pausa ya no se espera.
  assert.deepEqual([empezados, mirados], [4, 4])
  assert.deepEqual([fin.remoto, fin.remotoDe, fin.aviso, fin.pausaHasta], [undefined, undefined, undefined, undefined])
  assert.equal(estudio.ocupadoUgc(), null)
  // No quedó ningún temporizador: no vuelve a mandarlo.
  await unRato(150)
  assert.deepEqual([empezados, fichaDe(t.id).estado], [4, 'error'])
  // La cuenta es de ese intento: al reintentar a mano se esperan otra vez tres pausas, no ninguna.
  preparar([enPausa(10)])
  await estudio.generarUgc(t.id)
  await hasta(t.id, (x) => x.estado === 'error' && empezados === 4)
  assert.deepEqual([empezados, mirados], [4, 4])
})

test('una pausa de más de dos horas no se espera: falla al momento con lo que dijo el proveedor', async () => {
  preparar([() => ({ listo: false, error: PAUSADO, vuelveA: Date.now() + 3 * 60 * 60_000 }), hecho('no debía salir')])
  const t = await nuevo()
  const desde = Date.now()
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'error' || x.estado === 'listo' || esperandoPausa(x))
  assert.equal(fin.estado, 'error', `Se puso a esperar: ${fin.aviso}`)
  assert.ok(Date.now() - desde < 2_000, `Tardó ${Date.now() - desde} ms en fallar.`)
  assert.equal(fin.error, PAUSADO)
  assert.deepEqual([empezados, mirados], [1, 1])
  assert.deepEqual([fin.remoto, fin.remotoDe, fin.aviso, fin.pausaHasta], [undefined, undefined, undefined, undefined])
  // Justo por debajo del tope sí se espera (y se puede cancelar).
  preparar([() => ({ listo: false, error: PAUSADO, vuelveA: Date.now() + 119 * 60_000 })])
  const otro = await nuevo()
  await estudio.generarUgc(otro.id)
  const espera = await hasta(otro.id, (x) => esperandoPausa(x) || x.estado === 'error')
  assert.equal(espera.estado, 'cola', espera.error ?? '')
  assert.equal(estudio.pararUgc(otro.id).estado, 'borrador')
  assert.equal(empezados, 1)
})

test('un error sin hora de vuelta sigue siendo definitivo, aunque hable de una pausa', async () => {
  preparar([() => ({ listo: false, error: PAUSADO }), hecho('no debía salir')])
  const t = await nuevo()
  await estudio.generarUgc(t.id)
  const fin = await hasta(t.id, (x) => x.estado === 'error' || x.estado === 'listo')
  assert.deepEqual([fin.estado, fin.error, empezados], ['error', PAUSADO, 1])
})

test('un trabajo en pausa no ocupa el turno: otro se genera entero mientras tanto', async () => {
  // Media hora de pausa en un proveedor: no se espera a que acabe, se cancela al final.
  mirarFila = [() => ({ listo: false, error: PAUSADO, vuelveA: Date.now() + 30 * 60_000 })]
  const pausado = await conFila()
  await estudio.generarUgc(pausado.id)
  const espera = await hasta(pausado.id, (x) => esperandoPausa(x) || x.estado === 'error' || x.estado === 'listo')
  assert.equal(espera.estado, 'cola', espera.error ?? 'Acabó sin pasar por la espera.')
  assert.match(espera.aviso!, new RegExp(`^En pausa hasta las ${HORA}: Falso con fila pausó la cuenta un rato y el video se manda solo\\. No se gastó nada$`))
  assert.equal(estudio.ocupadoUgc(), null, 'Con solo un trabajo en pausa no hay nada generándose: se puede reiniciar.')
  assert.deepEqual(estudio.estudioUgc().cola, [])

  // Otro trabajo, de otro proveedor: arranca enseguida (no espera la media hora) y termina.
  preparar([generando, hecho('el que no esperó')])
  const otro = await nuevo()
  const desde = Date.now()
  await estudio.generarUgc(otro.id)
  assert.match(estudio.ocupadoUgc() ?? '', /Se está generando/, 'El que corre sí ocupa.')
  const fin = await hasta(otro.id, (x) => x.estado === 'listo' || x.estado === 'error')
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  assert.ok(Date.now() - desde < 3_000, `El segundo tardó ${Date.now() - desde} ms: esperó al que está en pausa.`)
  assert.equal(readFileSync(join(casa, otro.id, 'resultado.mp4'), 'utf8'), 'el que no esperó')
  assert.equal(empezados, 1)

  // El pausado sigue esperando, igual que estaba, y sin mandar nada más.
  const sigue = fichaDe(pausado.id)
  assert.deepEqual([sigue.estado, sigue.aviso, sigue.pausaHasta], ['cola', espera.aviso, espera.pausaHasta])
  assert.deepEqual([pedidosFila, miradosFila], [1, 1])
  assert.equal(estudio.ocupadoUgc(), null, 'Solo queda el pausado: nada ocupa.')
  assert.deepEqual(estudio.estudioUgc().cola, [])
  await assert.rejects(estudio.editarUgc(pausado.id, { guion: 'Otro.' }), /corriendo/)

  // Se deja de esperar: que su temporizador no quede para las pruebas siguientes.
  const parado = estudio.pararUgc(pausado.id)
  assert.deepEqual([parado.estado, parado.nota, parado.pausaHasta], ['borrador', 'Dejaste de esperar la pausa: no se gastó nada.', undefined])
  assert.equal(pedidosFila, 1)
})

test('borrar un trabajo en pausa lo borra sin más, y su temporizador no lo resucita', async () => {
  // Un segundo de pausa: se borra dentro, y después se deja pasar la hora a la que iba a volver.
  preparar([enPausa(1_000), hecho('no debía salir')])
  const t = await nuevo()
  await estudio.generarUgc(t.id)
  await hasta(t.id, esperandoPausa)
  await estudio.borrarUgc(t.id)
  assert.ok(!existsSync(join(casa, t.id)), 'La carpeta del trabajo sigue ahí.')
  assert.equal(fichaDe(t.id), undefined)
  assert.equal(estudio.ocupadoUgc(), null)
  await unRato(1_300)
  assert.deepEqual([empezados, mirados], [1, 1], 'Tras borrarlo se volvió a mandar.')
  assert.ok(!existsSync(join(casa, t.id)), 'El temporizador volvió a crear el trabajo.')
  assert.equal(fichaDe(t.id), undefined)
  assert.equal(estudio.ocupadoUgc(), null)
  assert.deepEqual(estudio.estudioUgc().cola, [])
  // Y la cola sigue andando para los demás.
  preparar([hecho('el siguiente')])
  const otro = await nuevo()
  await estudio.generarUgc(otro.id)
  assert.equal((await hasta(otro.id, (x) => x.estado === 'listo' || x.estado === 'error')).estado, 'listo')
  assert.equal(empezados, 1)
})

test('encadenado, la pausa en un clip espera y vuelve a pedir solo ese, con su mismo prompt y fotograma', async (ctx) => {
  let pausas = 0
  prepararClips(ctx, (p, numero) => (p.salida === 'clip-2.mp4' && !pausas++ ? enPausa(600)() : clipHecho(p, numero)))
  const t = await enClips()
  await estudio.generarUgc(t.id)
  const espera = await hasta(t.id, (x) => esperandoPausa(x) || x.estado === 'error' || x.estado === 'listo')
  assert.equal(espera.estado, 'cola', espera.error ?? 'Acabó sin pasar por la espera.')
  // Con un clip ya pagado no se dice que no se gastó nada: solo que este no gastó.
  assert.match(espera.aviso!, new RegExp(`^En pausa hasta las ${HORA}: Falso en clips pausó la cuenta un rato y el clip 2 de 3 se manda solo\\. Este clip no gastó nada$`))
  assert.deepEqual([espera.remoto, espera.remotoDe, espera.error], [undefined, undefined, undefined])
  assert.equal(typeof espera.pausaHasta, 'number')
  // El primero sigue hecho, en la ficha y en disco, con su fotograma; el segundo tiene su prompt, pero no está.
  assert.deepEqual(espera.clips!.map((c) => !!c.listo), [true, false])
  assert.deepEqual(sueltos(t.id), ['clip-1.mp4', 'cuadro-1.png'])
  assert.equal(pedidosClips.length, 2, 'Durante la pausa no se manda nada.')
  assert.equal(estudio.ocupadoUgc(), null, 'En pausa no ocupa el turno.')

  const fin = await hasta(t.id, acabado())
  assert.equal(fin.estado, 'listo', fin.error ?? '')
  // Tres clips y una pausa: cuatro pedidos, y el repetido es solo el segundo. Al volver no se rehace el primero ni
  // se saca otra vez su fotograma.
  assert.deepEqual(pedidosClips.map((p) => p.salida), ['clip-1.mp4', 'clip-2.mp4', 'clip-2.mp4', 'clip-3.mp4'])
  assert.deepEqual(pasosClips, [
    'pide clip-1.mp4', 'llega clip-1.mp4',
    'saca cuadro-1.png de clip-1.mp4', 'pide clip-2.mp4', 'falla clip-2.mp4',
    'pide clip-2.mp4', 'llega clip-2.mp4',
    'saca cuadro-2.png de clip-2.mp4', 'pide clip-3.mp4', 'llega clip-3.mp4',
    'une clip-1.mp4 + clip-2.mp4 + clip-3.mp4'
  ])
  // El mismo prompt y el mismo fotograma: otro distinto sería, para el proveedor, otro pedido.
  assert.equal(pedidosClips[2].guion, pedidosClips[1].guion)
  assert.equal(pedidosClips[2].guion, guionClipUgc(t, falsoClips, 1))
  assert.deepEqual(pedidosClips[2].desde, pedidosClips[1].desde)
  assert.equal(basename(pedidosClips[2].desde!.ruta), 'cuadro-1.png')
  assert.equal(solapados, 0)
  assert.equal(readFileSync(join(casa, t.id, 'resultado.mp4'), 'utf8'), 'video de clip-1.mp4 + video de clip-2.mp4 + video de clip-3.mp4')
  assert.deepEqual(sueltos(t.id), [])
  // El pedido pausado no gastó: se pagan tres clips.
  assert.equal(fin.costo, '30 créditos de Falso en clips en 3 clips, quedan 960')
  assert.deepEqual([fin.remoto, fin.remotoDe, fin.aviso, fin.nota, fin.clips, fin.pausaHasta], [undefined, undefined, undefined, undefined, undefined, undefined])
  assert.equal(estudio.ocupadoUgc(), null)
})

test('reiniciar con una pausa pendiente conserva la hora y permite continuar el mismo intento', async (ctx) => {
  prepararClips(ctx, clipHecho)
  const t = await enClips()
  const pausaHasta = Date.now() + 60_000
  escribir(t, { estado: 'cola', pausaHasta })
  assert.equal(estudio.recuperarUgc(0), 1)
  assert.equal(fichaDe(t.id).pausaHasta, pausaHasta)
  assert.equal(pedidosClips.length, 0)
  await estudio.continuarUgc(t.id, pausaHasta, async () => {})
  assert.equal((await hasta(t.id, acabado())).estado, 'listo')
  assert.equal(pedidosClips.length, 3)
})

test('Continuar conserva el reloj si la cuenta sigue pausada y retoma una sola vez el clip pendiente al volver', async (ctx) => {
  let pausas = 0
  prepararClips(ctx, (p, numero) => p.salida === 'clip-2.mp4' && !pausas++ ? enPausa(5_000)() : clipHecho(p, numero))
  const t = await enClips()
  await estudio.generarUgc(t.id)
  const { pausaHasta } = await hasta(t.id, esperandoPausa)
  await assert.rejects(estudio.continuarUgc(t.id, pausaHasta!, async () => { throw new Error('Sigue en pausa') }), /Sigue en pausa/)
  assert.equal(fichaDe(t.id).pausaHasta, pausaHasta)
  assert.equal(pedidosClips.length, 2)
  const continuar = () => estudio.continuarUgc(t.id, pausaHasta!, async () => {})
  await Promise.all([continuar(), continuar()])
  assert.equal((await hasta(t.id, acabado())).estado, 'listo')
  assert.equal((await continuar()).estado, 'listo')
  assert.deepEqual(pedidosClips.map((p) => p.salida), ['clip-1.mp4', 'clip-2.mp4', 'clip-2.mp4', 'clip-3.mp4'])
})

test('encadenado, cancelar durante la pausa deja los clips hechos; y las pausas se cuentan entre todos los clips', async (ctx) => {
  // Un segundo de pausa en el clip 2: se cancela dentro, y después se ve que su temporizador ya no manda nada.
  prepararClips(ctx, (p, numero) => (p.salida === 'clip-2.mp4' ? enPausa(1_000)() : clipHecho(p, numero)))
  const t = await enClips()
  await estudio.generarUgc(t.id)
  await hasta(t.id, esperandoPausa)
  const parado = estudio.pararUgc(t.id)
  assert.equal(parado.estado, 'borrador', parado.error ?? '')
  assert.equal(parado.nota, 'Dejaste de esperar la pausa. Los 1 clips ya hechos quedan guardados y no se vuelven a pagar: Generar sigue desde el 2.')
  assert.deepEqual([parado.remoto, parado.remotoDe, parado.error, parado.aviso, parado.pausaHasta], [undefined, undefined, undefined, undefined, undefined])
  assert.deepEqual(parado.clips!.map((c) => !!c.listo), [true, false])
  assert.equal(estudio.ocupadoUgc(), null)
  await unRato(1_300)
  assert.equal(pedidosClips.length, 2, 'Tras cancelar se volvió a mandar.')
  assert.equal(fichaDe(t.id).estado, 'borrador')
  assert.deepEqual(sueltos(t.id), ['clip-1.mp4', 'cuadro-1.png'])

  // Otro intento: el clip 2 pausa dos veces y sale; el 3 pausa siempre. Se esperan tres pausas entre los dos, y la
  // cuarta (la segunda del clip 3) ya es el fallo, con los dos clips hechos a salvo. (La pausa cancelada de antes no
  // cuenta: si contara, el fallo llegaría una antes, en el primer pedido del clip 3.)
  let delDos = 0
  contestaClips = (p, numero) => (p.salida === 'clip-3.mp4' || (p.salida === 'clip-2.mp4' && delDos++ < 2) ? enPausa(10)() : clipHecho(p, numero))
  await estudio.generarUgc(t.id)
  const fallo = await hasta(t.id, (x) => x.estado === 'error' || x.estado === 'listo')
  assert.equal(fallo.error, `Clip 3 de 3: ${PAUSADO} Los 2 clips ya hechos quedan guardados: Reintentar sigue desde este, sin volver a pagarlos.`)
  assert.deepEqual(pedidosClips.slice(2).map((p) => p.salida), ['clip-2.mp4', 'clip-2.mp4', 'clip-2.mp4', 'clip-3.mp4', 'clip-3.mp4'], 'Cada pausa esperada trae un pedido más, y la cuarta ninguno.')
  assert.deepEqual(fallo.clips!.map((c) => !!c.listo), [true, true, false])
  assert.deepEqual([fallo.remoto, fallo.aviso, fallo.pausaHasta], [undefined, undefined, undefined])
  assert.deepEqual(sueltos(t.id), ['clip-1.mp4', 'clip-2.mp4', 'cuadro-1.png', 'cuadro-2.png'])
  assert.equal(solapados, 0)
  assert.equal(estudio.ocupadoUgc(), null)
  // Tras el fallo no queda temporizador: no se manda nada más.
  await unRato(150)
  assert.equal(pedidosClips.length, 7)
})

test('el fundido de salida usa la duración fraccionaria del MP4', async (ctx) => {
  const t = await nuevo()
  const original = join(casa, t.id, 'resultado.mp4')
  const ff = (...args: string[]) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args], { windowsHide: true })
  ff('-f', 'lavfi', '-i', 'color=s=64x64:r=25:d=1.4', '-f', 'lavfi', '-i', 'sine=d=1.4',
    '-c:v', 'libx264', '-c:a', 'aac', original)
  async function* sinPortada() {}
  const copia = await estudio.exportarMontajeUgc(t.id, 0, .5, sinPortada())
  ctx.after(copia.limpiar)
  const nivel = (archivo: string) => {
    const pcm = ff('-ss', '1.18', '-i', archivo, '-t', '0.04', '-vn', '-ac', '1', '-f', 's16le', '-')
    let suma = 0
    for (let i = 0; i < pcm.length; i += 2) suma += Math.abs(pcm.readInt16LE(i))
    return suma / (pcm.length / 2)
  }
  const proporcion = nivel(copia.archivo) / nivel(original)
  assert.ok(proporcion > .3 && proporcion < .5, `A 1,2 s deben quedar dos quintos del volumen. Se obtuvo ${proporcion}.`)
})

test('la guía y el corte conservan el cuadro claro que coincide dentro del silencio de entrada', async (ctx) => {
  const dir = mkdtempSync(join(tmpdir(), 'ugc-transicion-'))
  ctx.after(() => rmSync(dir, { recursive: true, force: true }))
  const a = join(dir, 'saliente.mp4'), b = join(dir, 'entrante.mp4')
  const guia = join(dir, 'guia-corte.png'), salida = join(dir, 'montaje.mp4')
  const ff = (...args: string[]) => execFileSync('ffmpeg', ['-nostdin', '-v', 'error', ...args], { windowsHide: true })
  const clip = (ruta: string, blanco: string, onda: string) => ff('-f', 'lavfi', '-i',
    `color=black:s=128x192:r=24:d=2,drawbox=color=white:t=fill:enable='${blanco}'`,
    '-f', 'lavfi', '-i', onda, '-t', '2', '-c:v', 'libx264', '-c:a', 'aac', ruta)
  // El clip saliente termina en negro, pero el corte cae en blanco. En el entrante solo el cuadro 8 coincide.
  clip(a, 'lt(n,31)', 'sine=f=500:d=1,apad')
  clip(b, 'eq(n,8)', 'sine=f=500:d=1.4,adelay=600')
  await estudio.ultimoCuadro(a, guia, 0)
  const cortes = await estudio.unirClips([a, b], salida)
  assert.deepEqual(cortes && cortes.map(s => Math.round(s * 24)), [0, 28])
  const niveles = (ruta: string) => ff('-i', ruta, '-vf', 'scale=1:1,format=gray', '-an', '-f', 'rawvideo', '-')
  assert.ok(niveles(guia)[0] > 190)
  const cuadros = niveles(salida)
  assert.ok(cuadros[28] > 190 && cuadros[29] < 60, 'El primer cuadro entrante debe continuar el blanco del saliente.')
})

test('Flow envía la foto original en cada clip nuevo y añade el cuadro de continuidad desde el segundo', async (ctx) => {
  const pedidos: { referencias?: string[]; primerCuadro?: string }[] = []
  ctx.mock.method(globalThis, 'fetch', async (_url: string, opciones: RequestInit) => {
    pedidos.push(JSON.parse(String(opciones.body)))
    return Response.json({ id: 'simulado' })
  })
  const foto = { ruta: 'original.jpg', tipo: 'image/jpeg' }
  const pedido: PedidoUgc = { foto, carpeta: casa, guion: 'Hola', formato: '9:16', resolucion: '720p', conFoto: true }
  for (const cuadro of [undefined, 'corte-1.png', 'corte-2.png']) {
    await adaptadorDe('flow')!.empezar('', { ...pedido, desde: cuadro ? { ruta: cuadro, tipo: 'image/png' } : undefined })
  }
  assert.deepEqual(pedidos.map((p) => p.referencias), [[foto.ruta], [foto.ruta, 'corte-1.png'], [foto.ruta, 'corte-2.png']])
  assert.ok(pedidos.every((p) => !p.primerCuadro))
})

test('Google Flow dice cuándo acaba la pausa solo si su servidor lo dice', async (ctx) => {
  // El servidor de Flow de Sloth, de mentira: nada de esto sale de esta computadora.
  const vuelve = Date.now() + 30 * 60_000
  const pausada = 'Ninguna cuenta de Google puede generarlo ahora: una@prueba.test (Google la pausó un rato por «actividad inusual»). Desde las 12:38 p.m. vuelven a probar. No se gastó nada. Para tener más, el usuario puede agregar cuentas en Opciones → Google Flow.'
  const trabajosFlow: Record<string, object> = {
    pausado: { id: 'pausado', estado: 'error', tipo: 'video', error: pausada, vuelve },
    agotado: { id: 'agotado', estado: 'error', tipo: 'video', error: 'Ninguna cuenta de Google puede generarlo ahora: una@prueba.test (sin créditos de video).' },
    raro: { id: 'raro', estado: 'error', tipo: 'video', error: pausada, vuelve: 'luego' }
  }
  const deFlow = createServer((req, res) => {
    const t = trabajosFlow[/^\/api\/flow\/trabajos\/(\w+)/.exec(req.url ?? '')?.[1] ?? '']
    res.writeHead(t ? 200 : 404, { 'content-type': 'application/json' })
    res.end(JSON.stringify(t ?? { error: 'No conozco ese pedido.' }))
  })
  await new Promise<void>((r) => deFlow.listen(0, '127.0.0.1', r))
  const antes = process.env.SLOTH_URL
  process.env.SLOTH_URL = `http://127.0.0.1:${(deFlow.address() as AddressInfo).port}`
  ctx.after(() => {
    if (antes === undefined) delete process.env.SLOTH_URL
    else process.env.SLOTH_URL = antes
    deFlow.close()
  })
  const flow = adaptadorDe('flow')!
  const r = await flow.mirar('', 'pausado', { yaMismo: true })
  assert.deepEqual([r.listo, r.vuelveA], [false, vuelve])
  // El texto, para quien mira la pantalla: dice por qué, que no se gastó, y no habla de «el usuario».
  assert.match(r.error!, /Google la pausó un rato por «actividad inusual»/)
  assert.match(r.error!, /No se gastó nada/)
  assert.doesNotMatch(r.error!, /pedir mucho|el usuario/)
  const agotado = await flow.mirar('', 'agotado', { yaMismo: true })
  assert.match(agotado.error!, /sin créditos de video/)
  assert.ok(!('vuelveA' in agotado), 'Sin créditos no es una pausa: no hay hora a la que volver.')
  assert.ok(!('vuelveA' in (await flow.mirar('', 'raro', { yaMismo: true }))), 'Una hora que no es un número no se usa.')
})

test('la carpeta de pruebas no es la de los trabajos de verdad', () => {
  mkdirSync(join(casa, 'no-es-un-trabajo'), { recursive: true })
  writeFileSync(join(casa, 'no-es-un-trabajo', 'trabajo.json'), '{"id":"no-es-un-trabajo","creado":1}')
  assert.ok(estudio.trabajosUgc().every((t) => /^[a-f0-9]{10}$/.test(t.id)), 'Una carpeta sin forma de id no es un trabajo.')
})

test('si el video nuevo no se deja mover, el de antes sigue en su sitio', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-ugc-reemplazar-'))
  try {
    const [nuevoVideo, destino] = [join(dir, 'resultado.parcial.mp4'), join(dir, 'resultado.mp4')]
    writeFileSync(nuevoVideo, 'el nuevo')
    writeFileSync(destino, 'el de antes')
    // El nuevo lo tiene tomado otro programa (OneDrive, el antivirus): moverlo falla todas las veces.
    const tomado = () => { throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' }) }
    assert.throws(() => estudio.reemplazar(nuevoVideo, destino, tomado), /EBUSY/)
    assert.equal(readFileSync(destino, 'utf8'), 'el de antes', 'Se perdió el video que ya había.')
    assert.deepEqual(readdirSync(dir).sort(), ['resultado.mp4', 'resultado.parcial.mp4'])
    // Y cuando sí se deja, ocupa su sitio sin dejar nada apartado.
    estudio.reemplazar(nuevoVideo, destino)
    assert.equal(readFileSync(destino, 'utf8'), 'el nuevo')
    assert.deepEqual(readdirSync(dir), ['resultado.mp4'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
