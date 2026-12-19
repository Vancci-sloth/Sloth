import assert from 'node:assert/strict'
import { test } from 'node:test'
import { encargoDeArreglo, esDeLaPagina, limpiarParaCobro, lineaDeSenal, ramaDeArreglo, servicioDeQueja, type SenalVigia } from './vigia.ts'

test('esDeLaPagina: lo que Google cambió sí; la cuota, la sesión, la red y los rechazos no', () => {
  // Los de los arreglos de noviembre y diciembre de 2026.
  assert.equal(esDeLaPagina('AI Studio no dio el audio.'), true)
  assert.equal(esDeLaPagina('Google Flow no respondió al elegir la proporción: su página tardó de más o cambió. No se generó ni se gastó nada: se puede reintentar.'), true)
  assert.equal(esDeLaPagina('locator.click: Timeout 15000ms exceeded.\n  - waiting for locator(\'button:has(mat-icon:text-is("arrow_forward"))\')'), true)
  assert.equal(esDeLaPagina('Edge no bajó lo generado (canceled).'), true)
  assert.equal(esDeLaPagina('Flow no enseñó los huecos de los fotogramas. No se generó nada.'), true)
  // Un tiempo vencido es de la página aunque el resto nombre la sesión.
  assert.equal(esDeLaPagina('Esperando la sesión: Timeout 10000ms exceeded.'), true)

  assert.equal(esDeLaPagina('AI Studio no dio el audio: You exceeded your current quota.'), false)
  assert.equal(esDeLaPagina('Google negó la voz (403): The caller does not have permission.'), false)
  assert.equal(esDeLaPagina('Flow ya no tiene la sesión de esta cuenta de Google: vuelve a conectarla.'), false)
  assert.equal(esDeLaPagina('La conexión con Flow falló antes de pedirlo (net::ERR_INTERNET_DISCONNECTED). No se gastó nada.'), false)
  assert.equal(esDeLaPagina('Flow no lo generó: Notamos actividad inusual'), false)
  assert.equal(esDeLaPagina('Cuesta 24 créditos y el tope es 10. No se generó nada.'), false)
  assert.equal(esDeLaPagina('AI Studio no tiene la voz «Pepe» (quedó «Kore»).'), false)
  assert.equal(esDeLaPagina(''), false)
})

test('servicioDeQueja: lo que dice la gente de Flow o de la voz, si es una falla', () => {
  assert.equal(servicioDeQueja('Oigan, a alguien más no le baja el video de Flow?'), 'flow')
  assert.equal(servicioDeQueja('la voz de AI Studio ya no sale, se queda cargando'), 'aistudio')
  assert.equal(servicioDeQueja('Nano Banana me da error desde ayer'), 'flow')
  assert.equal(servicioDeQueja('No me jala el flow'), 'flow')
  // Sin falla, o sin nombrar el servicio: nada.
  assert.equal(servicioDeQueja('Hice esta frutinovela con Flow, ¿qué les parece?'), null)
  assert.equal(servicioDeQueja('No me funciona el render'), null)
})

test('limpiarParaCobro: sin correos, rutas ni datos de los enlaces', () => {
  const s = limpiarParaCobro('Falló con ana.perez@gmail.com en C:\\Users\\ana\\Videos\\x.mp4 y https://flow.google.com/project/123?token=abc')
  assert.ok(!s.includes('ana.perez'))
  assert.ok(!s.includes('C:\\Users'))
  assert.ok(!s.includes('token'))
  assert.match(s, /<correo>.*<ruta>.*https:\/\/flow\.google\.com\/project\/123/)
  assert.equal(limpiarParaCobro('x'.repeat(500)).length, 300)
})

test('ramaDeArreglo: una rama por servicio y hora, en la de México', () => {
  assert.equal(ramaDeArreglo('flow', Date.UTC(2026, 11, 17, 16, 32)), 't3/arreglar-flow-17dic-1032')
  assert.equal(ramaDeArreglo('aistudio', Date.UTC(2026, 0, 3, 6, 5)), 't3/arreglar-aistudio-3ene-0005')
})

test('encargoDeArreglo: el paso, las señales (la más nueva primero), el expediente y las pruebas reales', () => {
  const senales: SenalVigia[] = [
    { fuente: 'whatsapp', servicio: 'aistudio', paso: 'reporte', mensaje: 'ya no sale la voz', quien: 'Tycks', cuando: Date.UTC(2026, 11, 16, 20, 0) },
    { fuente: 'local', servicio: 'aistudio', paso: 'descargar la voz', mensaje: 'AI Studio no dio el audio.', etiqueta: 'button.download-button', version: '0.5.13', cuando: Date.UTC(2026, 11, 16, 20, 30) }
  ]
  const e = encargoDeArreglo('aistudio', senales, 'C:\\trabajo\\vigia\\x')
  assert.match(e, /^Google AI Studio cambió y Sloth falla al descargar la voz/)
  assert.ok(e.indexOf('tu Sloth') < e.indexOf('el grupo de WhatsApp (Tycks)'))
  assert.match(e, /buscaba button\.download-button · versión 0\.5\.13/)
  assert.match(e, /C:\\trabajo\\vigia\\x/)
  assert.match(e, /docs\/agents\/vigia\.md/)
  assert.match(e, /No publiques/)
})

test('lineaDeSenal: los clientes dicen en cuántas computadoras', () => {
  const l = lineaDeSenal({ fuente: 'clientes', servicio: 'flow', paso: 'descargar', mensaje: 'Edge no bajó', equipos: 4, veces: 9, cuando: 0 })
  assert.match(l, /4 computadora\(s\) de clientes, 9 veces · descargar: «Edge no bajó»/)
})
