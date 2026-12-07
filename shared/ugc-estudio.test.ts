import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  AVISOS_UGC, clipsUgc, combinacionUgc, CORRIENDO_UGC, conFijasUgc, ESTILOS_UGC, estiloDe, faltaUgc, fijasUgc, FORMATOS_UGC, guionClipUgc, guionEnteroUgc, ID_UGC, IDIOMA_UGC_POR_DEFECTO, idiomaDe, IDIOMAS_UGC, impideUgc, MODOS_UGC, modoUgc, PESOS_UGC, PIEZAS_UGC, RESOLUCIONES_UGC, revisarPiezaUgc,
  TIPOS_UGC, tipoPiezaUgc, type ProveedorEstudioUgc, type TrabajoUgc
} from './ugc-estudio.ts'
import type { TramoUgc } from './ugc-audio.ts'

const vacio = (): TrabajoUgc => ({ id: 'x', creado: 0, titulo: 'Prueba', proveedor: 'hedra', formato: '9:16', resolucion: '720p', guion: '', piezas: {}, estado: 'borrador' })

test('no se puede generar sin foto, sin voz o sin decir cómo actúa', () => {
  const t = vacio()
  assert.match(faltaUgc(t)!, /foto/)
  t.piezas.foto = 'cara.png'
  assert.match(faltaUgc(t)!, /voz/)
  // Vale el video del que sacarla…
  t.piezas.guia = 'guia.mp4'
  assert.match(faltaUgc(t)!, /actúa/)
  t.guion = 'Habla a cámara.'
  assert.equal(faltaUgc(t), undefined)
  // …o un audio suyo, sin video.
  const otro = { ...vacio(), piezas: { foto: 'cara.png', voz: 'voz.m4a' }, guion: 'Habla.' }
  assert.equal(faltaUgc(otro), undefined)
})

test('para copiar el movimiento hace falta el video: un audio no vale', () => {
  // Con la foto y un audio basta para hablar, pero no para copiar un movimiento que nadie le enseñó.
  const t = { ...vacio(), piezas: { foto: 'cara.png', voz: 'voz.m4a' }, guion: 'Habla.' }
  assert.equal(faltaUgc(t, 'habla'), undefined)
  assert.match(faltaUgc(t, 'movimiento')!, /video guía/)
  assert.equal(faltaUgc({ ...t, piezas: { ...t.piezas, guia: 'guia.mp4' } }, 'movimiento'), undefined)
})

test('con la foto como modelo basta la foto y el texto: ni voz ni video', () => {
  const t = { ...vacio(), guion: 'Saluda a cámara.' }
  assert.match(faltaUgc(t, 'referencia')!, /foto/)
  t.piezas.foto = 'cara.png'
  assert.equal(faltaUgc(t, 'referencia'), undefined)
  // Lo que sobra no estorba, y el texto sigue haciendo falta: es el prompt entero.
  assert.equal(faltaUgc({ ...t, piezas: { foto: 'cara.png', guia: 'guia.mp4', voz: 'voz.m4a' } }, 'referencia'), undefined)
  assert.match(faltaUgc({ ...t, guion: '' }, 'referencia')!, /actúa/)
})

test('a quien no usa el guion no se le pide', () => {
  const t = { ...vacio(), piezas: { foto: 'cara.png', guia: 'guia.mp4' }, guion: '' }
  assert.match(faltaUgc(t, 'movimiento')!, /actúa/)
  assert.equal(faltaUgc(t, 'movimiento', false), undefined)
  // Las piezas se siguen pidiendo.
  assert.match(faltaUgc({ ...t, piezas: { foto: 'cara.png' } }, 'movimiento', false)!, /video guía/)
})

test('los estilos tienen id único, nombre e indicación, y estiloDe no inventa', () => {
  const ids = ESTILOS_UGC.map((e) => e.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const e of ESTILOS_UGC) assert.ok(e.nombre.trim() && e.indicacion.trim(), `al estilo ${e.id} le falta algo`)
  // Las tres tarjetas de la portada.
  for (const id of ['testimonio', 'mascota', 'flow']) assert.equal(estiloDe(id)?.id, id)
  assert.equal(estiloDe(undefined), undefined)
  assert.equal(estiloDe(null), undefined)
  assert.equal(estiloDe(''), undefined)
  assert.equal(estiloDe('inventado'), undefined)
})

const TRADICIONALES = ESTILOS_UGC.map((e) => e.id).filter((e) => e !== 'flow')
const comun = { que: 'x', usaGuion: true, usaEstilo: true }
const DE_VOZ: ProveedorEstudioUgc = { ...comun, id: 'voz', nombre: 'De Voz', clase: 'habla', formatos: FORMATOS_UGC, resoluciones: RESOLUCIONES_UGC.map((valor) => ({ valor })), piezas: ['foto', 'guia', 'voz'], estilos: TRADICIONALES }
const DE_GUIA: ProveedorEstudioUgc = { ...comun, id: 'guia', nombre: 'De Guía', clase: 'movimiento', formatos: [], resoluciones: [{ valor: '720p' }, { valor: '1080p' }], usaGuion: false, usaEstilo: false, piezas: ['foto', 'guia'], estilos: TRADICIONALES }
const DE_FOTO: ProveedorEstudioUgc = { ...comun, id: 'flow', nombre: 'Google Flow', clase: 'referencia', formatos: ['9:16', '16:9'], resoluciones: [{ valor: '720p' }], piezas: ['foto'], estilos: ['flow'] }

test('el modo sale del proveedor, y un estilo solo se rechaza si el proveedor no lo declara', () => {
  assert.equal(modoUgc(DE_FOTO), 'flow')
  assert.equal(modoUgc(DE_VOZ), 'premium')
  assert.equal(modoUgc(DE_GUIA), 'premium')
  assert.deepEqual(MODOS_UGC.map((m) => m.id), ['premium', 'flow'])
  assert.equal(combinacionUgc(DE_FOTO, { estilo: 'flow', formato: '9:16', resolucion: '720p' }), undefined)
  // Flow no exige estilo ni se lo queda: va con los que declare, como cualquiera.
  assert.equal(combinacionUgc(DE_FOTO, { formato: '9:16' }), undefined)
  assert.match(combinacionUgc(DE_FOTO, { estilo: 'mascota', formato: '9:16' })!, /no va con el estilo Mascota: elige Natural/)
  const CON_TODOS = { ...DE_FOTO, estilos: ESTILOS_UGC.map((e) => e.id) }
  for (const e of ESTILOS_UGC) assert.equal(combinacionUgc(CON_TODOS, { estilo: e.id, formato: '9:16' }), undefined)
  assert.match(combinacionUgc(DE_VOZ, { estilo: 'flow', formato: '9:16' })!, /no va con el estilo Natural/)
  // Cada estilo dice cómo se arma en un plano de Flow, para quien escribe el prompt.
  for (const e of ESTILOS_UGC) assert.ok(e.enFlow.trim(), `al estilo ${e.id} le falta enFlow`)
  // Los de siempre van con cualquier otro estilo, y sin ninguno.
  for (const estilo of TRADICIONALES) assert.equal(combinacionUgc(DE_VOZ, { estilo, formato: '1:1', resolucion: '1080p' }), undefined)
  assert.equal(combinacionUgc(DE_VOZ, { formato: '1:1', resolucion: '540p' }), undefined)
  assert.match(combinacionUgc(DE_VOZ, { estilo: 'inventado' })!, /no existe/)
})

test('el formato y el detalle que el proveedor no saca se rechazan diciendo qué cambiar', () => {
  assert.match(combinacionUgc(DE_FOTO, { estilo: 'flow', formato: '1:1' })!, /solo hace 9:16 o 16:9: cambia el formato/)
  assert.match(combinacionUgc(DE_VOZ, { formato: '9x16' })!, /Ese formato no está/)
  assert.match(combinacionUgc(DE_VOZ, { resolucion: '4k' })!, /Ese detalle no está/)
  // Sin lista de formatos, el formato no se elige (sale con la forma del guía): ninguno estorba.
  for (const formato of FORMATOS_UGC) assert.equal(combinacionUgc(DE_GUIA, { formato, resolucion: '720p' }), undefined)
  assert.match(combinacionUgc(DE_GUIA, { resolucion: '540p' })!, /solo saca 720p o 1080p: cambia el detalle/)
  // Con un solo detalle no hay nada que elegir: lo que diga la ficha no impide generar.
  assert.equal(combinacionUgc(DE_FOTO, { estilo: 'flow', formato: '16:9', resolucion: '1080p' }), undefined)
})

test('lo que impide generar junta la combinación, las piezas y el guion', () => {
  const t = { ...vacio(), estilo: 'flow' as const, piezas: { foto: 'cara.png' }, guion: 'Hola.' }
  assert.equal(impideUgc(t, DE_FOTO), undefined)
  assert.match(impideUgc({ ...t, formato: '4:3' }, DE_FOTO)!, /cambia el formato/)
  assert.match(impideUgc({ ...t, piezas: {} }, DE_FOTO)!, /foto/)
  assert.match(impideUgc({ ...t, guion: ' ' }, DE_FOTO)!, /actúa/)
  // El que copia el video no pide guion.
  assert.equal(impideUgc({ ...vacio(), piezas: { foto: 'c.png', guia: 'g.mp4' } }, DE_GUIA), undefined)
})

const AUDIO = { id: '0a1b2c3d4e', nombre: 'Mi anuncio', dice: 'Habla a cámara y dice esto a ritmo de conversación: «Hola»', segundos: 3.5 }

test('con un audio adjunto ya hay qué decir, pero solo donde el audio se usa', () => {
  const t = { ...vacio(), piezas: { foto: 'cara.png', guia: 'guia.mp4', voz: 'voz.m4a' }, guion: '', audio: AUDIO }
  assert.equal(faltaUgc(t, 'referencia'), undefined)
  assert.equal(faltaUgc({ ...t, guion: '   ' }, 'referencia'), undefined)
  // A los de hablar y a los de movimiento se les manda una voz de verdad: el texto sigue haciendo falta.
  assert.equal(faltaUgc(t, 'habla'), 'Falta decir cómo actúa.')
  assert.equal(faltaUgc(t), 'Falta decir cómo actúa.')
  assert.equal(faltaUgc(t, 'movimiento'), 'Falta decir cómo actúa.')
  // Un audio que no dice nada no cuenta, y la foto se sigue pidiendo.
  assert.equal(faltaUgc({ ...t, audio: { ...AUDIO, dice: '' } }, 'referencia'), 'Falta decir cómo actúa.')
  assert.match(faltaUgc({ ...t, piezas: {} }, 'referencia')!, /foto/)
  // Lo mismo por el camino entero.
  const deFlow = { ...t, estilo: 'flow' as const, piezas: { foto: 'cara.png' } }
  assert.equal(impideUgc(deFlow, DE_FOTO), undefined)
  assert.equal(impideUgc({ ...deFlow, audio: undefined }, DE_FOTO), 'Falta decir cómo actúa.')
  assert.equal(impideUgc({ ...t, estilo: 'testimonio' as const }, DE_VOZ), 'Falta decir cómo actúa.')
})

test('el guion entero es el estilo, lo escrito y lo que dice el audio, en ese orden', () => {
  const t = { guion: 'Saluda a cámara.', estilo: 'testimonio' as const, audio: AUDIO }
  const indicacion = estiloDe('testimonio')!.indicacion
  // Donde el proveedor hace la voz (`referencia`), detrás van las frases fijas: el idioma y sin interfaz de teléfono.
  const F = fijasUgc({})
  assert.equal(guionEnteroUgc(t, { clase: 'referencia', usaGuion: true, usaEstilo: true }), `${indicacion} Saluda a cámara. ${AUDIO.dice} ${F}`)
  // Lo que dice el audio solo va donde el proveedor hace la voz.
  assert.equal(guionEnteroUgc(t, { clase: 'habla', usaGuion: true, usaEstilo: true }), `${indicacion} Saluda a cámara.`)
  assert.equal(guionEnteroUgc(t, { clase: 'movimiento', usaGuion: true, usaEstilo: true }), `${indicacion} Saluda a cámara.`)
  // Quien no lee el estilo no recibe su indicación.
  assert.equal(guionEnteroUgc(t, { clase: 'referencia', usaGuion: true, usaEstilo: false }), `Saluda a cámara. ${AUDIO.dice} ${F}`)
  assert.equal(guionEnteroUgc(t, { clase: 'referencia', usaGuion: true }), `Saluda a cámara. ${AUDIO.dice} ${F}`)
  assert.equal(guionEnteroUgc(t, { clase: 'habla', usaGuion: true, usaEstilo: false }), 'Saluda a cámara.')
  // Y quien no lee el guion, nada.
  assert.equal(guionEnteroUgc(t, { clase: 'referencia', usaGuion: false, usaEstilo: true }), '')
  // Lo que falta no deja huecos: sin estilo, sin texto o sin audio.
  assert.equal(guionEnteroUgc({ ...t, estilo: undefined }, { clase: 'referencia', usaGuion: true, usaEstilo: true }), `Saluda a cámara. ${AUDIO.dice} ${F}`)
  assert.equal(guionEnteroUgc({ ...t, guion: '' }, { clase: 'referencia', usaGuion: true, usaEstilo: true }), `${indicacion} ${AUDIO.dice} ${F}`)
  assert.equal(guionEnteroUgc({ ...t, audio: undefined }, { clase: 'referencia', usaGuion: true, usaEstilo: true }), `${indicacion} Saluda a cámara. ${F}`)
  assert.equal(guionEnteroUgc({ guion: '' }, { clase: 'referencia', usaGuion: true, usaEstilo: true }), '')
})

test('los idiomas tienen id único, nombre e indicación; sin id es el español, e idiomaDe no inventa', () => {
  const ids = IDIOMAS_UGC.map((i) => i.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const id of ['es', 'en', 'pt', 'fr', 'it', 'de']) assert.equal(idiomaDe(id)?.id, id)
  for (const i of IDIOMAS_UGC) {
    assert.ok(i.nombre.trim() && i.indicacion.trim(), `al idioma ${i.id} le falta algo`)
    // Sin cifras: Veo las dibuja.
    assert.doesNotMatch(i.indicacion, /\d/)
  }
  assert.equal(IDIOMA_UGC_POR_DEFECTO, 'es')
  // Los trabajos de antes no traen idioma: es el español.
  assert.equal(idiomaDe(undefined)?.id, 'es')
  assert.equal(idiomaDe(null)?.id, 'es')
  assert.equal(idiomaDe('klingon'), undefined)
  assert.equal(idiomaDe(''), undefined)
})

test('el idioma y lo de la interfaz de teléfono van en el prompt solo donde el proveedor hace la voz', () => {
  const t = { guion: 'Has que hable de la IA.', estilo: 'flow' as const }
  const es = idiomaDe('es')!.indicacion
  const en = idiomaDe('en')!.indicacion
  const referencia = { clase: 'referencia' as const, usaGuion: true, usaEstilo: true }
  // Sin idioma, el español; con uno, el suyo y solo el suyo, una sola vez.
  const sin = guionEnteroUgc(t, referencia)
  assert.ok(sin.includes(es) && !sin.includes(en), sin)
  assert.match(sin, /español latino.*no habla en inglés/)
  assert.equal(sin, guionEnteroUgc({ ...t, idioma: 'es' }, referencia))
  const ingles = guionEnteroUgc({ ...t, idioma: 'en' }, referencia)
  assert.ok(ingles.includes(en) && !ingles.includes(es), ingles)
  for (const p of [sin, ingles]) {
    assert.equal(p.split('La persona habla en').length, 2, 'El idioma va una sola vez.')
    assert.equal(p.split('barra de estado de teléfono').length, 2, 'Lo de la interfaz va una sola vez.')
    assert.match(p, /sin interfaz ni barra de estado de teléfono, sin marcos ni barras negras/)
    // Detrás de lo escrito, y sin cifras: Veo las dibuja.
    assert.ok(p.indexOf(t.guion) < p.indexOf('La persona habla en'))
    assert.doesNotMatch(p, /\d/)
  }
  // A los de hablar y a los de movimiento se les manda una voz de verdad: nada de esto les llega.
  for (const clase of ['habla', 'movimiento'] as const) {
    const p = guionEnteroUgc({ ...t, estilo: 'testimonio', idioma: 'en' }, { clase, usaGuion: true, usaEstilo: true })
    assert.ok(!p.includes('La persona habla en') && !p.includes('barra de estado'), p)
  }
  // Encadenado, en cada clip, una sola vez, también con lo que escribió el orquestador.
  const enClips = { ...t, idioma: 'pt' as const, audio: { ...AUDIO, tramos: [tramo('Uno.'), tramo('Dos.'), tramo('Tres.')] } }
  for (const cuerpo of [undefined, 'Una chica dice «Uno.»']) for (const i of [0, 1, 2]) {
    const p = guionClipUgc(enClips, { usaEstilo: true }, i, cuerpo)
    assert.ok(p.includes(fijasUgc(enClips)) && p.includes(idiomaDe('pt')!.indicacion), p)
    assert.equal(p.split('La persona habla en').length, 2)
    assert.equal(p.split('barra de estado de teléfono').length, 2)
  }
  // Lo del orquestador para un clip solo: las fijas detrás si es `referencia`, y nada si no (o si no escribió nada).
  assert.equal(conFijasUgc('Una chica saluda.', { idioma: 'fr' }, 'referencia'), `Una chica saluda. ${fijasUgc({ idioma: 'fr' })}`)
  assert.equal(conFijasUgc('Una chica saluda.', { idioma: 'fr' }, 'habla'), 'Una chica saluda.')
  assert.equal(conFijasUgc('', {}, 'referencia'), '')
})

// ─── Clips encadenados ───────────────────────────────────────────────────────

const tramo = (dice: string, empieza: TramoUgc['empieza'] = 'frase'): TramoUgc => ({ dice: `Habla a cámara y dice esto a ritmo de conversación: «${dice}»`, segundos: 5, pausaAntes: 0, empieza })
const TRAMOS = [tramo('Hoy te enseño una cosa.'), tramo('que me cambió las mañanas,', 'coma'), tramo('La encontré de casualidad.')]
const EN_CLIPS = { ...AUDIO, tramos: TRAMOS }

test('solo se encadenan clips con quien hace la voz, y si lo dicho no cabe en uno', () => {
  assert.deepEqual(clipsUgc({ audio: EN_CLIPS }, 'referencia'), TRAMOS)
  assert.deepEqual(clipsUgc({ audio: { ...AUDIO, tramos: TRAMOS.slice(0, 2) } }, 'referencia'), TRAMOS.slice(0, 2))
  // Con un solo tramo es el trabajo de siempre, de un clip.
  assert.deepEqual(clipsUgc({ audio: { ...AUDIO, tramos: [TRAMOS[0]] } }, 'referencia'), [])
  assert.deepEqual(clipsUgc({ audio: { ...AUDIO, tramos: [] } }, 'referencia'), [])
  // Los trabajos de antes no traen tramos, y uno sin audio tampoco.
  assert.deepEqual(clipsUgc({ audio: AUDIO }, 'referencia'), [])
  assert.deepEqual(clipsUgc({}, 'referencia'), [])
  // A los de hablar y a los de movimiento se les manda una voz de verdad: el audio adjunto no cuenta.
  assert.deepEqual(clipsUgc({ audio: EN_CLIPS }, 'habla'), [])
  assert.deepEqual(clipsUgc({ audio: EN_CLIPS }, 'movimiento'), [])
})

test('el prompt de cada clip lo ata al anterior y lo deja listo para el siguiente', () => {
  const t = { guion: 'Saluda a cámara.', estilo: 'testimonio' as const, audio: EN_CLIPS }
  const indicacion = estiloDe('testimonio')!.indicacion
  const [uno, dos, tres] = TRAMOS.map((_, i) => guionClipUgc(t, { usaEstilo: true }, i))
  const cuerpo = (i: number) => `${indicacion} Saluda a cámara. ${TRAMOS[i].dice}`

  // El primero empieza por lo suyo, como un trabajo de un clip: no continúa nada.
  assert.ok(uno.startsWith(cuerpo(0)), uno)
  assert.ok(!uno.includes('Es la continuación'))
  assert.ok(!uno.includes('Retoma la frase'))
  assert.match(uno, /Un solo plano, con la cámara quieta/)
  // Los siguientes dicen primero que siguen la misma toma, y después lo suyo.
  for (const [i, p] of [dos, tres].entries()) {
    assert.ok(p.startsWith('Es la continuación de la misma toma. La primera foto fija los rasgos'), p)
    assert.ok(p.indexOf('Es la continuación') < p.indexOf(cuerpo(i + 1)), 'La continuidad va delante del cuerpo.')
    assert.ok(p.includes(cuerpo(i + 1)), p)
    assert.match(p, /sin saludar ni presentarse otra vez/)
  }
  // Cada uno lleva solo su tramo: lo dicho en los demás no se cuela.
  for (const [i, p] of [uno, dos, tres].entries()) for (const [k, otro] of TRAMOS.entries()) assert.equal(p.includes(otro.dice), i === k, `Clip ${i + 1}, tramo ${k + 1}.`)
  // El que corta a media frase lo dice, justo antes del cuerpo; el que empieza frase, no.
  assert.ok(dos.includes(`Retoma la frase a la mitad, sin empezarla de nuevo. ${cuerpo(1)}`), dos)
  assert.ok(!tres.includes('Retoma la frase'))
  for (const empieza of ['pausa', 'coma', 'palabra'] as const) {
    const aMedias = { ...t, audio: { ...AUDIO, tramos: [TRAMOS[0], tramo('y sigue', empieza)] } }
    assert.ok(guionClipUgc(aMedias, { usaEstilo: true }, 1).includes('Retoma la frase a la mitad'), empieza)
    // El primero nunca retoma nada, empiece como empiece.
    assert.ok(!guionClipUgc({ ...t, audio: { ...AUDIO, tramos: [tramo('y sigue', empieza), TRAMOS[0]] } }, { usaEstilo: true }, 0).includes('Retoma la frase'), empieza)
  }
  // Los de en medio acaban quietos, para que el siguiente empiece en ese fotograma; el último se despide distinto.
  const QUIETA = 'mantiene el gesto en movimiento, como si siguiera hablando en la misma toma.'
  const FINAL = 'acaba la toma de inmediato, sin despedida ni pose final.'
  for (const p of [uno, dos]) assert.ok(p.endsWith(QUIETA) && !p.includes(FINAL), p)
  assert.ok(tres.endsWith(FINAL) && !tres.includes(QUIETA), tres)
  // Fuera de lo que se dice no hay cifras: Veo las dibuja.
  for (const p of [uno, dos, tres]) assert.doesNotMatch(p.replace(/«[^»]*»/g, ''), /\d/)
})

test('el cuerpo de un clip es el estilo, lo escrito y su tramo, o lo que escribió el orquestador', () => {
  const t = { guion: 'Saluda a cámara.', estilo: 'testimonio' as const, audio: EN_CLIPS }
  const indicacion = estiloDe('testimonio')!.indicacion
  // Quien no lee el estilo no recibe su indicación, y lo que falta no deja huecos.
  assert.ok(guionClipUgc(t, { usaEstilo: false }, 0).startsWith(`Saluda a cámara. ${TRAMOS[0].dice} Un solo plano`))
  assert.ok(guionClipUgc(t, {}, 0).startsWith(`Saluda a cámara. ${TRAMOS[0].dice} Un solo plano`))
  assert.ok(guionClipUgc({ ...t, guion: '' }, { usaEstilo: true }, 0).startsWith(`${indicacion} ${TRAMOS[0].dice} Un solo plano`))
  assert.ok(guionClipUgc({ ...t, guion: '', estilo: undefined }, { usaEstilo: true }, 0).startsWith(`${TRAMOS[0].dice} Un solo plano`))
  // Con lo que escribió el orquestador va eso, y ni el estilo ni lo escrito ni el tramo se le añaden.
  const suyo = 'Una chica en su cocina dice «Hoy te enseño una cosa.»'
  for (const i of [0, 1, 2]) {
    const p = guionClipUgc(t, { usaEstilo: true }, i, suyo)
    assert.ok(p.includes(suyo), p)
    assert.ok(!p.includes(indicacion) && !p.includes('Saluda a cámara.') && !p.includes(TRAMOS[i].dice), p)
    // Lo de alrededor lo pone siempre el código, lo escriba quien lo escriba.
    assert.equal(p.replace(suyo, '·'), guionClipUgc(t, { usaEstilo: true }, i).replace(`${indicacion} Saluda a cámara. ${TRAMOS[i].dice}`, '·'))
  }
  assert.ok(guionClipUgc(t, { usaEstilo: true }, 0, suyo).startsWith(`${suyo} Un solo plano`))
  assert.ok(guionClipUgc(t, { usaEstilo: true }, 1, suyo).includes(`Retoma la frase a la mitad, sin empezarla de nuevo. ${suyo} ${fijasUgc({})} Empieza a hablar`))
})

test('los tipos de archivo se reconocen aunque el navegador los llame de otra forma', () => {
  assert.equal(tipoPiezaUgc('voz', 'audio/x-wav'), 'audio/wav')
  assert.equal(tipoPiezaUgc('voz', 'AUDIO/WEBM; codecs=opus'), 'audio/webm')
  // Un .webm de solo audio llega como `video/webm`: vale como voz, pero no un video con otro nombre.
  assert.equal(tipoPiezaUgc('voz', 'video/webm', 'nota.webm'), 'audio/webm')
  assert.equal(tipoPiezaUgc('voz', 'video/webm', 'clip.mp4'), undefined)
  assert.equal(tipoPiezaUgc('voz', 'video/mp4', 'nota.webm'), undefined)
  assert.equal(tipoPiezaUgc('voz', 'audio/vnd.dlna.adts', 'voz.aac'), 'audio/aac')
  assert.equal(tipoPiezaUgc('guia', 'video/x-m4v'), 'video/mp4')
  // Sin tipo, o con uno que no dice nada, decide la extensión.
  assert.equal(tipoPiezaUgc('foto', '', 'Cara.JPEG'), 'image/jpeg')
  assert.equal(tipoPiezaUgc('voz', 'application/octet-stream', 'nota.ogg'), 'audio/ogg')
  // Un tipo de otra clase no se salva por el nombre.
  assert.equal(tipoPiezaUgc('foto', 'video/mp4', 'cara.png'), undefined)
  assert.equal(tipoPiezaUgc('voz', 'audio/flac', 'voz.flac'), undefined)
  for (const que of PIEZAS_UGC) for (const [tipo, extension] of Object.entries(TIPOS_UGC[que])) {
    assert.equal(tipoPiezaUgc(que, tipo), tipo)
    assert.ok(extension.startsWith('.'))
  }
  assert.equal(revisarPiezaUgc('foto', 'image/png', 1024, 'cara.png'), undefined)
  assert.match(revisarPiezaUgc('foto', 'image/gif', 1024, 'cara.gif')!, /JPG, PNG o WEBP/)
  assert.match(revisarPiezaUgc('voz', 'audio/flac', 1024)!, /MP3, M4A, WAV/)
  assert.match(revisarPiezaUgc('guia', 'video/mp4', PESOS_UGC.guia + 1)!, /200 MB/)
})

test('el id de un trabajo tiene una sola forma', () => {
  assert.ok(ID_UGC.test('0a1b2c3d4e'))
  for (const malo of ['..', '../0a1b2c3d4e', '0A1B2C3D4E', '0a1b2c3d4', '0a1b2c3d4e5', 'trabajo.json', '']) assert.ok(!ID_UGC.test(malo), malo)
})

test('un guion de solo espacios no cuenta', () => {
  assert.match(faltaUgc({ ...vacio(), piezas: { foto: 'c.png', voz: 'v.m4a' }, guion: '   ' })!, /actúa/)
})

test('solo los estados de en medio cuentan como que está corriendo', () => {
  for (const e of ['cola', 'audio', 'subiendo', 'generando', 'bajando'] as const) assert.ok(CORRIENDO_UGC(e), `${e} sí está corriendo`)
  for (const e of ['borrador', 'listo', 'error'] as const) assert.ok(!CORRIENDO_UGC(e), `${e} no está corriendo`)
})

test('todos los estados tienen qué decir mientras pasan', () => {
  for (const e of Object.keys(AVISOS_UGC) as (keyof typeof AVISOS_UGC)[]) assert.ok(AVISOS_UGC[e].trim(), `falta el aviso de ${e}`)
})

test('los formatos y las resoluciones son los que acepta el proveedor', () => {
  // Hedra solo admite estos; si se añade otro a la lista sin que su adaptador lo acepte, el trabajo fallaría al mandarlo.
  const suyos = ['1:1', '4:3', '3:4', '16:9', '9:16', '9:21', '21:9']
  for (const f of FORMATOS_UGC) assert.ok(suyos.includes(f), `Hedra no acepta el formato ${f}.`)
  for (const r of RESOLUCIONES_UGC) assert.ok(['540p', '720p', '1080p'].includes(r), `Hedra no acepta la resolución ${r}.`)
})

test('la página no deja ningún estado sin decir qué pasa', () => {
  // La ficha de la galería escribe «Listo» y «Falló» a mano, y para todo lo demás tira de AVISOS_UGC: si se añadiera
  // un estado sin su aviso, esa ficha se quedaría muda. Se comprueba que la página sigue usando esa tabla.
  const pagina = readFileSync(join(import.meta.dirname, '..', 'web', 'src', 'ModelosUgc.tsx'), 'utf8')
  assert.ok(pagina.includes('AVISOS_UGC[x.estado]'), 'La galería ya no usa AVISOS_UGC: un estado nuevo saldría en blanco.')
  for (const e of Object.keys(AVISOS_UGC)) assert.ok(AVISOS_UGC[e as keyof typeof AVISOS_UGC].trim(), `falta el aviso de ${e}`)
})
