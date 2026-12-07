import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { partesAudio, promptAudioUgc, ritmoMedido, textoConPausas, type PalabraUgc } from '../shared/ugc-audio.ts'

// En su propia carpeta: los audios de verdad no se tocan.
const casa = mkdtempSync(join(tmpdir(), 'sloth-ugc-audios-'))
process.env.SLOTH_UGC_AUDIOS = casa
const audios = await import('./ugc-audios.ts')
after(() => rmSync(casa, { recursive: true, force: true }))

const PALABRAS: PalabraUgc[] = [
  { text: 'Hola,', start: 0.2, end: 0.6 }, { text: 'mira', start: 0.7, end: 1 },
  { text: 'esto.', start: 2.2, end: 2.6 }, { text: ' ', start: 2.6, end: 2.7 }, { text: '¡Ven!', start: 3.1, end: 3.5 }
]
async function* trozos(...partes: string[]) {
  for (const p of partes) yield Buffer.from(p)
}

test('el texto lleva cada pausa en su sitio, y el aire entre palabras no cuenta', () => {
  assert.equal(textoConPausas(PALABRAS), 'Hola, mira [1,2 s] esto. [0,5 s] ¡Ven!')
  assert.equal(textoConPausas([]), '')
  assert.equal(ritmoMedido(PALABRAS), 'normal')
  assert.equal(ritmoMedido(PALABRAS.map((p) => ({ ...p, start: p.start * 4, end: p.end * 4 }))), 'despacio')
})

test('el prompt sale del texto corregido a mano, con sus pausas, su paso y su tono', () => {
  assert.deepEqual(partesAudio('Hola [1.5] mira [ 2 s ] esto [0 s] ya'), [{ dicho: 'Hola' }, { pausa: 1.5 }, { dicho: 'mira' }, { pausa: 2 }, { dicho: 'esto' }, { dicho: 'ya' }])
  const p = promptAudioUgc({ texto: 'Hola, mira [1,2 s] esto. [0,5 s] ¡Ven!', ritmo: 'despacio', tono: 'cercano, sonriendo.' })
  assert.equal(p, 'Habla a cámara y dice esto despacio, sin prisa, con tono cercano, sonriendo, respetando cada pausa donde va: «Hola, mira» (pausa de 1,2 s, respira) «esto.» (pausa de 0,5 s) «¡Ven!»')
  // Fuera de lo que se dice no va ningún tiempo escrito como reloj: un generador de video lo dibuja.
  assert.doesNotMatch(p.replace(/«[^»]*»/g, ''), /\d:\d/)
  assert.equal(promptAudioUgc({ texto: 'Hola', ritmo: 'normal', tono: '' }), 'Habla a cámara y dice esto a ritmo de conversación: «Hola»')
  assert.equal(promptAudioUgc({ texto: ' [1 s] ', ritmo: 'normal', tono: '' }), '')
})

test('un audio se guarda transcrito, se corrige y se borra', async () => {
  let soltar = () => {}
  audios.transcriptorAudios(async (audio) => (assert.ok(existsSync(audio)), await new Promise<void>((ok) => (soltar = ok)), PALABRAS))
  // Contesta en cuanto el archivo está entero: se transcribe de fondo, y mientras tanto no se corrige ni se borra.
  const nuevo = await audios.crearAudioUgc('audio/mpeg', 'Mi anuncio.mp3', trozos('abc', 'def'))
  assert.deepEqual([nuevo.nombre, nuevo.estado, nuevo.texto], ['Mi anuncio', 'transcribiendo', ''])
  assert.equal(audios.audiosUgc()[0].estado, 'transcribiendo')
  assert.throws(() => audios.guardarAudioUgc({ id: nuevo.id, texto: 'Hola' }), /todavía se está transcribiendo/)
  soltar()
  await audios.esperarAudioUgc(nuevo.id)
  const a = audios.audiosUgc()[0]
  assert.equal(a.estado, undefined)
  assert.equal(a.texto, 'Hola, mira [1,2 s] esto. [0,5 s] ¡Ven!')
  assert.equal(a.segundos, 3.5)
  assert.equal(a.palabras.length, 4, 'Las palabras vacías no se guardan.')
  assert.match(audios.archivoAudioUgc(a.id)!, /voz\.mp3$/)
  assert.deepEqual(readdirSync(join(casa, a.id)).sort(), ['audio.json', 'voz.mp3'], 'Lo del transcriptor no se queda.')

  const b = audios.guardarAudioUgc({ id: a.id, nombre: '  Falabella  corto ', texto: 'Hola [2 s] ven.', ritmo: 'rapido', tono: 'alegre' })
  assert.deepEqual([b.nombre, b.texto, b.ritmo, b.tono], ['Falabella corto', 'Hola [2 s] ven.', 'rapido', 'alegre'])
  assert.equal(b.palabras.length, 4, 'Lo que salió del audio no cambia al corregir.')
  assert.deepEqual(audios.audiosUgc().map((x) => x.nombre), ['Falabella corto'])
  assert.throws(() => audios.guardarAudioUgc({ id: a.id, texto: '  ' }), /vacío/)
  assert.throws(() => audios.guardarAudioUgc({ id: a.id, ritmo: 'volando' }), /paso/)
  assert.throws(() => audios.guardarAudioUgc({ id: '../x' }), /ya no está/)

  audios.borrarAudioUgc(a.id)
  assert.deepEqual(audios.audiosUgc(), [])
  assert.equal(audios.archivoAudioUgc(a.id), undefined)
})

test('lo que no es audio o llega vacío no deja nada guardado; lo que no se entiende queda con su motivo', async () => {
  audios.transcriptorAudios(async () => [])
  await assert.rejects(audios.crearAudioUgc('audio/wav', 'vacio.wav', trozos()), /vacío/)
  await assert.rejects(audios.crearAudioUgc('image/png', 'foto.png', trozos('abc')), /no sirve como audio/)
  assert.deepEqual(readdirSync(casa), [])

  const mudo = await audios.crearAudioUgc('audio/wav', 'mudo.wav', trozos('abc'))
  await audios.esperarAudioUgc(mudo.id)
  audios.transcriptorAudios(async () => { throw new Error('Falta el transcriptor') })
  // Una grabación no trae nombre: si no llega a transcribirse, se queda con el de relleno.
  const roto = await audios.crearAudioUgc('audio/webm', 'voz-grabada.weba', trozos('abc'))
  await audios.esperarAudioUgc(roto.id)
  const por = Object.fromEntries(audios.audiosUgc().map((x) => [x.id, x]))
  assert.deepEqual([por[mudo.id].estado, por[mudo.id].error], ['error', 'No se oye a nadie hablar en ese audio.'])
  assert.deepEqual([por[roto.id].nombre, por[roto.id].estado, por[roto.id].error], ['Audio nuevo', 'error', 'Falta el transcriptor'])
  assert.throws(() => audios.guardarAudioUgc({ id: mudo.id, texto: 'Hola' }), /no se pudo transcribir/)
  audios.borrarAudioUgc(mudo.id)
  audios.borrarAudioUgc(roto.id)
  assert.deepEqual(readdirSync(casa), [])
})

test('mientras se transcribe se ve por dónde va, y eso no se guarda', async () => {
  let soltar = () => {}
  audios.transcriptorAudios(async (_audio, _aparte, avisar) => {
    avisar?.('Cargo Whisper una vez; las siguientes voces ya no lo esperan.')
    avisar?.('Transcribiendo: 40 % (faltan unos 5 s).')
    await new Promise<void>((ok) => (soltar = ok))
    return PALABRAS
  })
  const a = await audios.crearAudioUgc('audio/mpeg', 'largo.mp3', trozos('abc'))
  assert.equal(audios.ocupadoAudiosUgc(), 'Se está transcribiendo un audio del Audio Studio. Espera a que termine o bórralo.')
  const [va] = audios.audiosUgc()
  assert.deepEqual([va.estado, va.aviso, va.avance], ['transcribiendo', 'Transcribiendo: faltan unos 5 s', 0.4])
  assert.doesNotMatch(readFileSync(join(casa, a.id, 'audio.json'), 'utf8'), /aviso|avance/)
  soltar()
  await audios.esperarAudioUgc(a.id)
  const [listo] = audios.audiosUgc()
  assert.deepEqual([listo.estado, listo.aviso, listo.avance], [undefined, undefined, undefined])
  assert.doesNotMatch(readFileSync(join(casa, a.id, 'audio.json'), 'utf8'), /aviso|avance/)
  assert.equal(audios.ocupadoAudiosUgc(), null)
  audios.borrarAudioUgc(a.id)

  // Las frases de verdad de `sloth.py`; lo que no se conoce (una traza, un aviso de biblioteca) deja lo que había.
  const antes = { aviso: 'Preparando el audio' }
  const de = (linea: string) => audios.avisoDeTranscripcion(linea, antes)
  assert.deepEqual(de('Esperando: otro vídeo está transcribiendo.'), { aviso: 'Esperando al transcriptor: se está cargando o lo usa un video; puede tardar unos minutos' })
  assert.deepEqual(de('Cargo Whisper una vez; las siguientes voces ya no lo esperan.'), { aviso: 'Cargando el transcriptor: puede tardar unos minutos; después va en segundos' })
  assert.deepEqual(de('Transcribo 0:31 de voz; en este equipo, unos 20 s.'), { aviso: 'Transcribiendo 0:31 de voz', avance: 0 })
  assert.deepEqual(de('Transcribo 0:31 de voz.'), { aviso: 'Transcribiendo 0:31 de voz', avance: 0 })
  assert.deepEqual(de('Transcribiendo: 90 % (faltan unos 1 s).'), { aviso: 'Transcribiendo: ya casi está', avance: 0.9 })
  assert.deepEqual(de('Transcribiendo: 10 % (faltan unos 2 min).'), { aviso: 'Transcribiendo: faltan unos 2 min', avance: 0.1 })
  assert.deepEqual(de('Whisper no quedó cargado: transcribo con el proceso de siempre.'), { aviso: 'Transcribiendo sin el transcriptor precargado: va más lento' })
  assert.equal(de('UserWarning: torchaudio._backend is deprecated'), antes)
})

test('borrar uno que todavía se transcribe lo corta, y no deja nada', async () => {
  let cortado = false
  audios.transcriptorAudios((_audio, _aparte, _avisar, corte) => new Promise((_ok, mal) => corte?.addEventListener('abort', () => (cortado = true, mal(new Error('cortado'))))))
  const a = await audios.crearAudioUgc('audio/mpeg', 'atascado.mp3', trozos('abc'))
  assert.equal(audios.audiosUgc()[0].estado, 'transcribiendo')
  audios.borrarAudioUgc(a.id)
  assert.equal(cortado, true)
  await audios.esperarAudioUgc(a.id)
  assert.deepEqual(audios.audiosUgc(), [])
  assert.deepEqual(readdirSync(casa), [], 'Al acabar de cortarse no vuelve a escribir su ficha.')
  assert.equal(audios.ocupadoAudiosUgc(), null)
})

test('cortar una transcripción corta también el proceso que ella lanzó', async () => {
  // Un `subtitulos.py` de mentira (Node, con su código en las banderas): lanza un hijo que apunta su pid y se queda,
  // como `transcribir.py`.
  const scripts = mkdtempSync(join(tmpdir(), 'sloth-ugc-arbol-'))
  const apunte = join(scripts, 'hijo.pid')
  const codigo = `
    const { spawn } = require('node:child_process')
    spawn(process.execPath, ['-e', 'require("node:fs").writeFileSync(process.argv[1], String(process.pid)); setInterval(() => {}, 1000)', ${JSON.stringify(apunte)}], { stdio: 'ignore' })
    setInterval(() => {}, 1000)
  `
  const vive = (pid: number) => {
    try { return process.kill(pid, 0) } catch { return false }
  }
  const corte = new AbortController()
  const fin = audios.transcriptorPython(() => process.execPath, ['-e', codigo], scripts)(join(scripts, 'voz.mp3'), scripts, undefined, corte.signal).catch((e: Error) => e)
  try {
    for (let i = 0; i < 200 && !existsSync(apunte); i++) await new Promise((r) => setTimeout(r, 25))
    const hijo = Number(readFileSync(apunte, 'utf8'))
    assert.ok(vive(hijo), 'El hijo no llegó a arrancar.')
    corte.abort()
    assert.match(String(await fin), /No se pudo transcribir/)
    for (let i = 0; i < 80 && vive(hijo); i++) await new Promise((r) => setTimeout(r, 25))
    assert.equal(vive(hijo), false, 'El hijo siguió transcribiendo con el turno ya suelto.')
  } finally {
    corte.abort()
    rmSync(scripts, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
  }
})

test('solo se adjunta a un modelo un audio ya transcrito', async () => {
  let soltar = () => {}
  audios.transcriptorAudios(async () => (await new Promise<void>((ok) => (soltar = ok)), PALABRAS))
  const a = await audios.crearAudioUgc('audio/mpeg', 'Mi anuncio.mp3', trozos('abc'))
  // Mientras se transcribe todavía no hay nada que copiar.
  assert.throws(() => audios.audioUgcListo(a.id), /todavía se está transcribiendo: espera a que termine/)
  soltar()
  await audios.esperarAudioUgc(a.id)
  const listo = audios.audioUgcListo(a.id)
  assert.deepEqual([listo.id, listo.nombre, listo.estado, listo.segundos], [a.id, 'Mi anuncio', undefined, 3.5])
  assert.equal(listo.texto, 'Hola, mira [1,2 s] esto. [0,5 s] ¡Ven!')
  assert.match(promptAudioUgc(listo), /«Hola, mira» \(pausa de 1,2 s, respira\) «esto\.»/)
  // Lo que se corrige después es lo que se da.
  audios.guardarAudioUgc({ id: a.id, texto: 'Hola [2 s] ven.' })
  assert.equal(audios.audioUgcListo(a.id).texto, 'Hola [2 s] ven.')

  // Uno que no se pudo transcribir no sirve.
  audios.transcriptorAudios(async () => [])
  const mudo = await audios.crearAudioUgc('audio/wav', 'mudo.wav', trozos('abc'))
  await audios.esperarAudioUgc(mudo.id)
  assert.throws(() => audios.audioUgcListo(mudo.id), /no se pudo transcribir: no se puede usar/)

  // Ni uno que no existe, que ya se borró o que no tiene forma de id.
  for (const malo of ['0000000000', '../x', '', undefined, null, 7]) assert.throws(() => audios.audioUgcListo(malo), /Ese audio ya no está/)
  audios.borrarAudioUgc(a.id)
  audios.borrarAudioUgc(mudo.id)
  assert.throws(() => audios.audioUgcListo(a.id), /Ese audio ya no está/)
  assert.deepEqual(readdirSync(casa), [])
})

test('una grabación se llama como empieza y guarda el color que salió de su sonido', async () => {
  audios.transcriptorAudios(async () => PALABRAS)
  const g = await audios.crearAudioUgc('audio/webm', 'voz-grabada.weba', trozos('abc'), 0, '0a1b2c3d')
  await audios.esperarAudioUgc(g.id)
  assert.equal(audios.audiosUgc()[0].nombre, 'Hola, mira esto. ¡Ven!')
  assert.equal(audios.audiosUgc()[0].huella, '0a1b2c3d')
  audios.borrarAudioUgc(g.id)
  // Lo que no es una huella no se guarda.
  const otro = await audios.crearAudioUgc('audio/webm', 'voz-grabada.weba', trozos('abc'), 0, '<b>rojo</b>')
  assert.equal(otro.huella, undefined)
  await audios.esperarAudioUgc(otro.id)
  audios.borrarAudioUgc(otro.id)
})
