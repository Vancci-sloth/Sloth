import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pasoAudioUgc, promptAudioUgc, TOPE_TRAMO_UGC, tramosAudioUgc, type AudioUgc, type PalabraUgc, type TramoUgc } from './ugc-audio.ts'

// Lo demás de este módulo (el texto con pausas, el prompt, el paso medido) se prueba junto a su servidor, en
// `server/ugc-audios.test.ts`. Aquí va el reparto en tramos de un clip, que no toca el disco.

type Dicho = Pick<AudioUgc, 'texto' | 'ritmo' | 'tono' | 'palabras' | 'segundos'>
const audio = (texto: string, extra: Partial<Dicho> = {}): Dicho => ({ texto, ritmo: 'normal', tono: '', palabras: [], segundos: 0, ...extra })

/** Lo que se dice en un tramo: lo de dentro de sus comillas, en orden. */
const dichoEn = (t: TramoUgc) => [...t.dice.matchAll(/«([^»]*)»/g)].map((m) => m[1]).join(' ')
/** El texto sin sus pausas, con los espacios de siempre. */
const sinPausas = (texto: string) => texto.replace(/\[[^\]]*\]/g, ' ').split(/\s+/).join(' ').trim()

/** Palabras seguidas, todas igual de largas: `letras` cada una, que duran `dura` con `aire` entre una y otra. */
const palabrasDe = (cuantas: number, letras: number, dura: number, aire: number): PalabraUgc[] =>
  Array.from({ length: cuantas }, (_, i) => ({ text: 'a'.repeat(letras), start: i * (dura + aire), end: i * (dura + aire) + dura }))

const LARGO =
  'Déjame decirte [0,8 s] algo. Llevo 20 años en este negocio. [0,6 s] He visto tendencias ir y venir. [0,5 s] He visto gente apostarlo todo a lo equivocado. [0,4 s] Y he acertado lo suficiente como para saber cuándo algo es diferente. [0,7 s] Esto [0,4 s] es diferente. [1,4 s] No lo digo a la ligera. [0,5 s] No lo digo a menudo. [1,2 s] En realidad, mis muchachos te dirán que nunca lo digo. [0,4 s] Pero cuando lo ves, [0,5 s] lo sabes. Y [0,6 s] te lo digo ahora mismo. [0,6 s] Vas a querer prestar atención a esto.'

test('el paso sale de lo medido en el audio si sigue siendo el suyo, y si no, del que se eligió', () => {
  // Sin palabras medidas (o con muy pocas), el del paso elegido.
  assert.equal(pasoAudioUgc({ ritmo: 'despacio', palabras: [] }), 9)
  assert.equal(pasoAudioUgc({ ritmo: 'normal', palabras: [] }), 12.5)
  assert.equal(pasoAudioUgc({ ritmo: 'rapido', palabras: [] }), 15)
  assert.equal(pasoAudioUgc({ ritmo: 'normal', palabras: palabrasDe(4, 5, 0.4, 0.1) }), 12.5, 'Con cuatro palabras no hay medida fiable.')
  // Seis palabras de cinco letras en 2,9 s: unas 10 letras por segundo, a ritmo de conversación.
  const medidas = palabrasDe(6, 5, 0.4, 0.1)
  assert.ok(Math.abs(pasoAudioUgc({ ritmo: 'normal', palabras: medidas }) - 30 / 2.9) < 1e-6)
  // Si el usuario le cambió el paso, lo medido ya no vale: manda el que eligió.
  assert.equal(pasoAudioUgc({ ritmo: 'rapido', palabras: medidas }), 15)
  assert.equal(pasoAudioUgc({ ritmo: 'despacio', palabras: medidas }), 9)
  // Las pausas no cuentan como tiempo hablando.
  const conPausa = medidas.map((p, i) => (i < 3 ? p : { ...p, start: p.start + 2, end: p.end + 2 }))
  assert.ok(Math.abs(pasoAudioUgc({ ritmo: 'normal', palabras: conPausa }) - 30 / 2.8) < 1e-6)
  // Y nunca sale de lo que Veo habla de verdad, por rápido o lento que fuera el audio.
  assert.equal(pasoAudioUgc({ ritmo: 'rapido', palabras: palabrasDe(6, 10, 0.2, 0) }), 15.5)
  assert.equal(pasoAudioUgc({ ritmo: 'despacio', palabras: palabrasDe(6, 2, 0.6, 0.3) }), 8)
})

test('lo que cabe en un clip es un solo tramo, igual que el prompt de siempre', () => {
  const a = audio('Hola, mira [1,2 s] esto. [0,5 s] ¡Ven!', { ritmo: 'despacio', tono: 'cercano, sonriendo.' })
  const tramos = tramosAudioUgc(a)
  assert.equal(tramos.length, 1)
  assert.equal(tramos[0].dice, promptAudioUgc(a))
  assert.deepEqual([tramos[0].pausaAntes, tramos[0].empieza], [0, 'frase'])
  // Lo que dura dicho: sus quince letras al paso, más las pausas de dentro.
  assert.equal(tramos[0].segundos, Math.round((15 / 9 + 1.2 + 0.5) * 10) / 10)
  const corto = audio('Hola, mira esto.')
  assert.deepEqual(tramosAudioUgc(corto), [{ dice: promptAudioUgc(corto), segundos: 1, pausaAntes: 0, empieza: 'frase' }])
})

test('un audio que no dice nada no tiene tramos', () => {
  assert.deepEqual(tramosAudioUgc(audio(' [1 s] ')), [])
  assert.deepEqual(tramosAudioUgc(audio('')), [])
  assert.deepEqual(tramosAudioUgc(audio('   ')), [])
})

test('un audio largo se reparte en tramos que caben, sin perder ni repetir una palabra', () => {
  const a = audio(LARGO, { ritmo: 'rapido' })
  const tramos = tramosAudioUgc(a)
  assert.equal(tramos.length, 5)
  for (const [i, t] of tramos.entries()) {
    assert.ok(t.segundos > 0 && t.segundos <= 7, `El tramo ${i + 1} dura ${t.segundos} s y no cabe en un clip.`)
    assert.notEqual(t.empieza, 'palabra', `El tramo ${i + 1} empieza a media palabra.`)
    // Cada uno es un prompt entero, con su paso y solo sus pausas de dentro.
    assert.match(t.dice, /^Habla a cámara y dice esto rápido, con energía, respetando cada pausa donde va: «/)
    assert.ok(t.dice.endsWith('»'), `El tramo ${i + 1} acaba en una pausa: ${t.dice}`)
  }
  // Lo dicho, de corrido, es exactamente el texto sin sus pausas.
  assert.equal(tramos.map(dichoEn).join(' '), sinPausas(LARGO))
  // Con frases y pausas de sobra, todos los cortes caen en fin de frase, y la pausa de la junta queda apuntada fuera.
  assert.deepEqual(tramos.map((t) => t.empieza), ['frase', 'frase', 'frase', 'frase', 'frase'])
  assert.deepEqual(tramos.map((t) => t.pausaAntes), [0, 0.6, 0.4, 1.4, 0.4])
  assert.deepEqual(tramos.map(dichoEn), [
    'Déjame decirte algo. Llevo 20 años en este negocio.',
    'He visto tendencias ir y venir. He visto gente apostarlo todo a lo equivocado.',
    'Y he acertado lo suficiente como para saber cuándo algo es diferente. Esto es diferente.',
    'No lo digo a la ligera. No lo digo a menudo. En realidad, mis muchachos te dirán que nunca lo digo.',
    'Pero cuando lo ves, lo sabes. Y te lo digo ahora mismo. Vas a querer prestar atención a esto.'
  ])
  // La pausa de la junta no se repite dentro de ningún tramo; las de dentro siguen en su sitio.
  assert.ok(tramos[0].dice.endsWith('«Déjame decirte» (pausa de 0,8 s, respira) «algo. Llevo 20 años en este negocio.»'))
  assert.ok(!tramos[3].dice.includes('1,4 s'))
  assert.ok(tramos[3].dice.includes('«No lo digo a menudo.» (pausa de 1,2 s, respira) «En realidad,'))
})

test('una frase que ni sola cabe se parte por palabras, y se dice', () => {
  const texto = 'uno dos tres cuatro cinco seis siete ocho nueve diez once doce trece catorce quince dieciséis diecisiete dieciocho diecinueve veinte veintiuno veintidós veintitrés veinticuatro veinticinco'
  const tramos = tramosAudioUgc(audio(texto))
  assert.equal(tramos.length, 3)
  assert.deepEqual(tramos.map((t) => t.empieza), ['frase', 'palabra', 'palabra'])
  for (const t of tramos) assert.ok(t.segundos <= TOPE_TRAMO_UGC + 0.5, `Un trozo dura ${t.segundos} s.`)
  // Por palabras enteras: ninguna se parte, se pierde ni se repite.
  assert.equal(tramos.map(dichoEn).join(' '), texto)
  assert.deepEqual(tramos.map((t) => t.pausaAntes), [0, 0, 0])
})

test('sin pausas, corta en el fin de frase y no en la coma', () => {
  const tramos = tramosAudioUgc(audio('Hoy te traigo algo distinto, de verdad, que llevaba tiempo buscando. Lo probé una semana entera, sin parar, y no lo cambio por nada.'))
  assert.deepEqual(tramos.map(dichoEn), ['Hoy te traigo algo distinto, de verdad, que llevaba tiempo buscando.', 'Lo probé una semana entera, sin parar, y no lo cambio por nada.'])
  assert.deepEqual(tramos.map((t) => t.empieza), ['frase', 'frase'])
  assert.deepEqual(tramos.map((t) => t.pausaAntes), [0, 0])
})

test('un corte a media frase dice dónde cayó: en una pausa o en una coma', () => {
  // Una sola frase que no cabe: se corta en su pausa antes que en su coma, y la pausa queda fuera de los dos tramos.
  const conPausa = tramosAudioUgc(audio('Llevo mucho tiempo queriendo contarte con calma una cosa que me pasó, la semana pasada [0,6 s] cuando salía de trabajar ya de noche y sin paraguas'))
  assert.deepEqual(conPausa.map((t) => t.empieza), ['frase', 'pausa'])
  assert.deepEqual(conPausa.map((t) => t.pausaAntes), [0, 0.6])
  assert.ok(conPausa.every((t) => !t.dice.includes('pausa de')), 'La pausa de la junta se coló dentro de un tramo.')
  // Sin pausa, en la coma.
  const conComa = tramosAudioUgc(audio('Llevo mucho tiempo queriendo contarte con calma una cosa que me pasó, la semana pasada cuando salía de trabajar ya de noche y sin paraguas'))
  assert.deepEqual(conComa.map((t) => t.empieza), ['frase', 'coma'])
  assert.deepEqual(conComa.map(dichoEn), ['Llevo mucho tiempo queriendo contarte con calma una cosa que me pasó,', 'la semana pasada cuando salía de trabajar ya de noche y sin paraguas'])
})

test('con otro tope, los tramos se ajustan a él', () => {
  const a = audio(LARGO, { ritmo: 'rapido' })
  const cortos = tramosAudioUgc(a, 4)
  assert.ok(cortos.length > tramosAudioUgc(a).length)
  for (const t of cortos) assert.ok(t.segundos <= 4.5, `Con tope de 4 s salió uno de ${t.segundos} s.`)
  assert.equal(cortos.map(dichoEn).join(' '), sinPausas(LARGO))
  // Y si cabe todo, es uno solo.
  assert.equal(tramosAudioUgc(a, 60).length, 1)
  assert.equal(tramosAudioUgc(a, 60)[0].dice, promptAudioUgc(a))
})
