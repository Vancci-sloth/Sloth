import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  alReiniciar,
  cargoDeFallo,
  etiquetaDeFallo,
  type RegistroFlow,
  AVISO_FRENADA,
  AVISO_INUSUAL,
  CLIPS_META,
  clipsPosible,
  creditosDe,
  creditosDe1080,
  esCalidadClip,
  ladoCortoDeMp4,
  opcionDeCalidad,
  DESCANSO,
  descansoNuevo,
  descansoVids,
  elegirCuenta,
  ENTRE_PEDIDOS,
  espacioEntrePedidos,
  gastoDeRechazo,
  hechoDeFlow,
  IMAGEN_CHATGPT,
  imagenPosible,
  lineaClips,
  lineaImagenes,
  MODELO_VIDS,
  MODELOS_IMAGEN,
  MODELOS_VIDEO,
  modeloDeImagen,
  motivoDeAviso,
  motivoDeVids,
  esOmni,
  OPCIONES_CLIPS,
  precioClip,
  referenciasDeVideo,
  RESOLUCIONES_OMNI,
  saldoDe,
  sinSesion,
  tipoDeArchivo,
  type UsoCuenta
} from './flow.ts'

test('cada pedido va a la cuenta libre que lleva más sin generar', () => {
  const cuentas: UsoCuenta[] = [
    { correo: 'a', ocupada: false, usada: 300 },
    { correo: 'b', ocupada: false, usada: 100 },
    { correo: 'c', ocupada: true, usada: 0 }
  ]
  assert.equal(elegirCuenta(cuentas, 'video', 1000), 'b')
  // La que ya lo probó y no pudo, no otra vez.
  assert.equal(elegirCuenta(cuentas, 'video', 1000, ['b']), 'a')
  // Solo queda la ocupada: espera su turno.
  assert.equal(elegirCuenta(cuentas, 'video', 1000, ['a', 'b']), 'esperar')
  assert.equal(elegirCuenta(cuentas, 'video', 1000, ['a', 'b', 'c']), 'ninguna')
})

test('sin créditos una cuenta descansa de videos pero sigue con imágenes, y vuelve al acabar su descanso', () => {
  const cuentas: UsoCuenta[] = [{ correo: 'a', ocupada: false, usada: 0, descansa: { hasta: 5000, motivo: 'creditos' } }]
  assert.equal(elegirCuenta(cuentas, 'video', 1000), 'ninguna')
  assert.equal(elegirCuenta(cuentas, 'imagen', 1000), 'a')
  assert.equal(elegirCuenta(cuentas, 'video', 5000), 'a')
  const frenada: UsoCuenta[] = [{ correo: 'a', ocupada: false, usada: 0, descansa: { hasta: 5000, motivo: 'frenada' } }]
  assert.equal(elegirCuenta(frenada, 'imagen', 1000), 'ninguna')
})

test('el aviso de Flow dice si la cuenta se quedó sin créditos o la frenaron', () => {
  assert.equal(motivoDeAviso('No tienes suficientes créditos', 'video'), 'creditos')
  assert.equal(motivoDeAviso('You have reached your daily limit', 'video'), 'creditos')
  assert.equal(motivoDeAviso('Demasiadas solicitudes. Inténtalo más tarde', 'video'), 'frenada')
  assert.equal(motivoDeAviso('', 'video'), 'creditos')
  assert.equal(motivoDeAviso('', 'imagen'), 'frenada')
})

test('el rechazo por «actividad inusual» en la tarjeta se ve como frenada, en cualquier idioma', () => {
  assert.ok(AVISO_FRENADA.test('Failed: We noticed some unusual activity. Please visit the Help Centre for more information.'))
  assert.ok(AVISO_FRENADA.test('Error: Notamos actividad inusual. Visita el Centro de ayuda'))
  assert.ok(!AVISO_FRENADA.test('Failed: This prompt may violate our policies'))
})

test('una cuenta frenada otra vez descansa el doble cada vez, hasta 8 h, y lo olvida tras unas horas', () => {
  const h = 60 * 60_000
  const primera = descansoNuevo('frenada', 0, undefined)
  assert.deepEqual(primera, { hasta: DESCANSO.frenada, motivo: 'frenada', veces: 1 })
  const segunda = descansoNuevo('frenada', primera.hasta + 1000, primera)
  assert.equal(segunda.veces, 2)
  assert.equal(segunda.hasta - (primera.hasta + 1000), 2 * DESCANSO.frenada)
  let d = segunda
  for (let i = 0; i < 6; i++) d = descansoNuevo('frenada', d.hasta, d)
  assert.equal(descansoNuevo('frenada', d.hasta, d).hasta - d.hasta, 8 * h)
  // Mucho después de su último descanso, empieza de nuevo.
  assert.equal(descansoNuevo('frenada', d.hasta + 7 * h, d).veces, 1)
  // Sin créditos, hasta que se renueven.
  assert.deepEqual(descansoNuevo('creditos', 0, undefined, 5 * h), { hasta: 5 * h, motivo: 'creditos' })
})

test('un video rechazado dice cuánto gastó comparando el saldo de antes y el de después', () => {
  assert.equal(gastoDeRechazo({ creditos: 50 }, { creditos: 50 }), 0)
  assert.equal(gastoDeRechazo({ creditos: 50 }, { creditos: 40 }), 10)
  assert.equal(gastoDeRechazo(null, { creditos: 40 }), null)
  // Subió: se renovó en medio, no se sabe.
  assert.equal(gastoDeRechazo({ creditos: 2 }, { creditos: 50 }), null)
})

test('entre dos pedidos hay un espacio al azar, y cuatro veces más tras una frenada', () => {
  assert.equal(espacioEntrePedidos(false, 0), ENTRE_PEDIDOS)
  assert.equal(espacioEntrePedidos(false, 1), 2 * ENTRE_PEDIDOS)
  assert.equal(espacioEntrePedidos(true, 0), 4 * ENTRE_PEDIDOS)
})

test('el costo se lee del panel de Flow en cualquier idioma', () => {
  assert.equal(creditosDe('Veo 3.1 - Lite\nx1\nx2\nLa generación usará 10 créditos'), 10)
  assert.equal(creditosDe('x1\nThis generation will use 100 credits'), 100)
  assert.equal(creditosDe('La generación usará 0 créditos'), 0)
  // En el español de España, Flow los llama puntos.
  assert.equal(creditosDe('Veo 3.1 - Lite\nx1\nx4\nLa generación consumirá 10 puntos'), 10)
})

test('sin costo escrito no hay número: así no se genera a ciegas', () => {
  assert.equal(creditosDe('Veo 3.1 - Lite\nx1\nx2'), null)
  assert.equal(creditosDe('Créditos de Google Flow'), null)
})

test('las imágenes usan lo elegido si está conectado y, si no, lo que haya', () => {
  const ambos = { chatgpt: true, google: true }
  assert.equal(imagenPosible('Nano Banana 3', ambos), 'Nano Banana 3')
  // Quien tenía elegido el que Flow retiró sigue en Flow, con el que lo reemplazó, y no cae a ChatGPT.
  assert.equal(imagenPosible('Nano Banana Pro', ambos), 'Nano Banana 3')
  assert.equal(imagenPosible(IMAGEN_CHATGPT, ambos), IMAGEN_CHATGPT)
  assert.equal(imagenPosible('', ambos), IMAGEN_CHATGPT)
  assert.equal(imagenPosible(IMAGEN_CHATGPT, { chatgpt: false, google: true }), 'Nano Banana 2.1')
  assert.equal(imagenPosible('Nano Banana Pro', { chatgpt: true, google: false }), IMAGEN_CHATGPT)
  assert.equal(imagenPosible('', { chatgpt: false, google: false }), '')
})

test('la línea Imágenes dice con qué generar y sin elección no sale', () => {
  assert.match(lineaImagenes('Nano Banana 3'), /^Imágenes: genéralas en Google Flow con Nano Banana 3, no con ChatGPT/)
  assert.match(lineaImagenes('Nano Banana Pro'), /con Nano Banana 3, no con ChatGPT/)
  assert.match(lineaImagenes(IMAGEN_CHATGPT), /^Imágenes: con ChatGPT/)
  assert.equal(lineaImagenes(''), '')
})

test('la línea Clips lleva el modelo, la resolución de Omni y su costo de tope; lo que no existe no sale', () => {
  assert.match(lineaClips('Omni 1.2 Flash · 720p'), /^Clips: genéralos en Google Flow con Omni 1\.2 Flash en 720p, 24 créditos .*modelo "Omni 1\.2 Flash", resolucion "720p" y tope 24/)
  assert.match(lineaClips('Omni 1.2 Flash · 360p'), /con Omni 1\.2 Flash en 360p, 8 créditos .*modelo "Omni 1\.2 Flash", resolucion "360p" y tope 8/)
  assert.match(lineaClips('Veo 3.1 - Lite'), /con Veo 3\.1 - Lite, 10 créditos .*modelo "Veo 3\.1 - Lite" y tope 10/)
  // Los que Flow retiró el 5 de diciembre de 2026 ya no salen; quien los tenía elegidos vuelve a Lite.
  assert.equal(lineaClips('Veo 3.1 - Quality'), '')
  assert.equal(clipsPosible('Omni 1.1 Flash · 720p', false), 'Veo 3.1 - Lite')
  assert.equal(lineaClips('Veo 9'), '')
  // Todo modelo que acepta el servidor sale en el menú, y la resolución solo en Omni.
  assert.deepEqual([...new Set(Object.values(OPCIONES_CLIPS).map((o) => o.modelo))].sort(), [...MODELOS_VIDEO].sort())
  for (const o of Object.values(OPCIONES_CLIPS)) assert.ok(o.resolucion === undefined || (esOmni(o.modelo) && RESOLUCIONES_OMNI.includes(o.resolucion)))
})

test('Meta Muse va en el menú Clips solo con cuentas de Meta, y su línea manda al MCP meta sin modelo ni tope', () => {
  assert.equal(clipsPosible(CLIPS_META, true), CLIPS_META)
  assert.equal(clipsPosible(CLIPS_META, false), 'Veo 3.1 - Lite')
  assert.equal(clipsPosible('Omni 1.2 Flash · 720p', false), 'Omni 1.2 Flash · 720p')
  assert.equal(clipsPosible('', true), 'Veo 3.1 - Lite')
  assert.match(lineaClips(CLIPS_META), /^Clips: genéralos con Meta Muse, no con Google Flow: con el generar_video del MCP meta/)
  assert.doesNotMatch(lineaClips(CLIPS_META), /tope|modelo "/)
  // No es un modelo de Flow: el servidor de Flow no lo aceptaría.
  assert.ok(!OPCIONES_CLIPS[CLIPS_META] && !MODELOS_VIDEO.includes(CLIPS_META))
})

test('Google Vids va en el menú Clips sin créditos ni tope, y su pedido hecho se lee igual que uno de Flow', () => {
  assert.match(lineaClips(MODELO_VIDS), /^Clips: genéralos en Google Vids .*modelo "Google Vids · Omni"/)
  assert.doesNotMatch(lineaClips(MODELO_VIDS), /tope/)
  assert.equal(precioClip(OPCIONES_CLIPS[MODELO_VIDS]), 'cupo de Vids, sin créditos')
  assert.equal(precioClip(OPCIONES_CLIPS['Veo 3.1 - Lite']), '10 créditos')
  assert.deepEqual(hechoDeFlow('Lista: C:\\v\\clip.mp4 (Google Vids · Omni, 0 créditos gastados, con una@gmail.com, pedido z).'), {
    archivo: 'C:\\v\\clip.mp4',
    modelo: 'Google Vids · Omni',
    creditos: 0,
    cuenta: 'una@gmail.com',
    pedido: 'z'
  })
})

test('el aviso de Vids dice si se acabó su cupo del mes o si pide esperar un minuto', () => {
  // Los textos de su página (23 de noviembre de 2026), en español y en inglés.
  assert.equal(motivoDeVids('Has alcanzado el límite de vídeos que puedes generar en Vids.'), 'creditos')
  assert.equal(motivoDeVids("You've reached your limit for videos you can generate in Vids."), 'creditos')
  assert.equal(motivoDeVids('Has alcanzado un límite provisional de generación de vídeos. Espera un minuto y vuelve a intentarlo.'), 'frenada')
  assert.equal(motivoDeVids('You reached a temporary video generation limit. Wait a minute and try again.'), 'frenada')
  assert.equal(motivoDeVids('No se ha podido generar el vídeo. Inténtalo de nuevo.'), null)
})

test('sin cupo de Vids la cuenta descansa de Vids hasta el día 1; su frenada, dos minutos', () => {
  const ahora = Date.UTC(2026, 10, 23, 18)
  assert.deepEqual(descansoVids('creditos', ahora), { hasta: Date.UTC(2026, 11, 1, 8), motivo: 'creditos' })
  // En diciembre pasa al año siguiente.
  assert.equal(descansoVids('creditos', Date.UTC(2026, 11, 31)).hasta, Date.UTC(2027, 0, 1, 8))
  assert.deepEqual(descansoVids('frenada', ahora), { hasta: ahora + 2 * 60_000, motivo: 'frenada' })
})

test('lo que baja se reconoce por sus bytes, no por el nombre', () => {
  assert.equal(tipoDeArchivo(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0])), 'imagen')
  assert.equal(tipoDeArchivo(Uint8Array.from([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70])), 'video')
  assert.equal(tipoDeArchivo(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 ')), 'imagen')
  assert.equal(tipoDeArchivo(new TextEncoder().encode('<!doctype html>')), null)
})

test('lo que le queda a una cuenta se lee de su menú, con la hora en que se renueva', () => {
  const ahora = new Date(2026, 10, 3, 15, 0).getTime()
  const mexico = saldoDe('Agencia DK\nCambiar de cuenta\nmovie_filter_auto\n20 créditos de Google Flow\nLos créditos se actualizan todos los días a la(s) 12:02 p.m.\nActualizar', ahora)
  assert.deepEqual(mexico, { creditos: 20, renueva: new Date(2026, 10, 4, 12, 2).getTime() })
  const espana = saldoDe('movie_filter_auto\n50 puntos de Google Flow\nLos puntos se actualizan a diario a las 17:11\nActualizar', ahora)
  assert.deepEqual(espana, { creditos: 50, renueva: new Date(2026, 10, 3, 17, 11).getTime() })
  assert.equal(saldoDe('1,000 credits\nYour credits refresh daily at 12:30 AM', ahora)?.renueva, new Date(2026, 10, 4, 0, 30).getTime())
  assert.deepEqual(saldoDe('1.000 créditos de Google Flow\nSe renuevan el 5 de diciembre', ahora), { creditos: 1000 })
  // Sin gastar aún, Flow dice la hora de ahora: no es cuándo se renuevan.
  assert.deepEqual(saldoDe('50 puntos de Google Flow\nLos puntos se actualizan a diario a las 15:00', ahora), { creditos: 50 })
  assert.equal(saldoDe('Créditos de Google Flow', ahora), null)
})

test('una cuenta con más que los 50 de cada día suma sus créditos de IA, que Flow gasta cuando se acaban los de Flow', () => {
  const ahora = new Date(2026, 10, 3, 15, 0).getTime()
  const manana = new Date(2026, 10, 4, 12, 2).getTime()
  const deIA = '120 créditos de IA\nSe usan cuando te quedas sin créditos de Google Flow'
  // Gratis, con créditos de IA comprados: los dos renglones. Los de cada día se renuevan; los de IA, no.
  assert.deepEqual(saldoDe(`movie_filter_auto\n50 créditos de Google Flow\nLos créditos se actualizan todos los días a la(s) 12:02 p.m.\n${deIA}`, ahora), { creditos: 170, renueva: manana })
  // Sin los de cada día, sigue pudiendo con los de IA.
  assert.deepEqual(saldoDe(`movie_filter_auto\n0 créditos de Google Flow\nLos créditos se actualizan todos los días a la(s) 12:02 p.m.\n${deIA}`, ahora), { creditos: 120, renueva: manana })
  // Los miles van con coma, punto o espacio según el idioma.
  assert.deepEqual(saldoDe(`movie_filter_auto\n1,000 créditos de Google Flow\n${deIA}`, ahora), { creditos: 1120 })
  assert.deepEqual(saldoDe('12.500 puntos de IA', ahora), { creditos: 12500 })
  assert.deepEqual(saldoDe('1 000 crédits Google Flow\n1 crédit d’IA', ahora), { creditos: 1001 })
  // En inglés la palabra no va pegada al número.
  const ingles = saldoDe("movie_filter_auto\n50 Google Flow credits\nCredits refresh daily at 12:02 PM\n1,200 AI credits\nUsed when you're out of Google Flow credits", ahora)
  assert.deepEqual(ingles, { creditos: 1250, renueva: manana })
  assert.deepEqual(saldoDe('25,000 AI credits', ahora), { creditos: 25000 })
})

test('una cuenta de pago dice cuándo vuelven los de su plan, no cuándo vuelve a tener: los 50 de cada día le llegan antes', () => {
  const ahora = new Date(2026, 10, 27, 0, 29).getTime()
  const el24 = new Date(2026, 11, 24, 15, 55).getTime()
  // Leído de una cuenta Plus (50 al día y 200 al mes, en un solo número), en el español de España.
  const plus = 'movie_filter_auto\n238 puntos de Google Flow\nSe restablece el 24 dic a las 15:55'
  assert.deepEqual(saldoDe(plus, ahora), { creditos: 238, delMes: el24 })
  // Sin `renueva`, sin créditos descansa lo de siempre y vuelve a probar: no espera a su fecha.
  assert.equal(descansoNuevo('creditos', ahora, undefined, saldoDe(plus, ahora)?.renueva).hasta, ahora + DESCANSO.creditos)
  // En los demás idiomas, como lo escribe Flow en cada uno.
  assert.deepEqual(saldoDe('238 créditos de Google Flow\nSe restablece el 24 dic a la(s) 3:55 p.m.\n120 créditos de IA', ahora), { creditos: 358, delMes: el24 })
  assert.deepEqual(saldoDe('238 Google Flow credits\nResets Dec 24 at 3:55 PM', ahora), { creditos: 238, delMes: el24 })
  assert.deepEqual(saldoDe('238 créditos do Google Flow\nRedefinição do limite de uso: 24 de dez., 15:55', ahora), { creditos: 238, delMes: el24 })
  assert.deepEqual(saldoDe('238 crédits Google Flow\nRéinitialisation le 24 déc. à 15:55', ahora), { creditos: 238, delMes: el24 })
  // El día entero («4 dic» no es el 24), y en enero ya es el año que viene.
  assert.equal(saldoDe('9 puntos de Google Flow\nSe restablece el 4 dic a las 9:05', ahora)?.delMes, new Date(2026, 11, 4, 9, 5).getTime())
  assert.equal(saldoDe('9 puntos de Google Flow\nSe restablece el 24 ene a las 15:55', new Date(2026, 11, 28).getTime())?.delMes, new Date(2027, 0, 24, 15, 55).getTime())
  // Una fecha que ya pasó (la página se quedó vieja) no dice cuándo.
  assert.deepEqual(saldoDe('9 puntos de Google Flow\nSe restablece el 27 nov a las 0:10', ahora), { creditos: 9 })
})

test('sin la sesión de Flow, Google manda a entrar o a la página pública; el inicio y los proyectos sí la tienen', () => {
  assert.ok(sinSesion('https://accounts.google.com/ServiceLogin?continue=https://flow.google.com/'))
  assert.ok(sinSesion('https://flow.google.com/about'))
  assert.ok(sinSesion('https://flow.google.com/about#pricing'))
  assert.ok(!sinSesion('https://flow.google.com/'))
  assert.ok(!sinSesion('https://flow.google.com/project/bdbc9543-a6ed-46e5-b7f4-595116cd8590'))
  assert.ok(!sinSesion('https://flow.google.com/aboutness'))
})

test('el cobro de un pedido que falló depende de si ya se pulsó la flecha', () => {
  assert.equal(cargoDeFallo('video', 'configurar'), 'ninguno')
  assert.equal(cargoDeFallo('video', 'enviado'), 'incierto')
  assert.equal(cargoDeFallo('video', 'enviado', null), 'incierto')
  assert.equal(cargoDeFallo('video', 'enviado', 0), 'ninguno')
  assert.equal(cargoDeFallo('video', 'enviado', 10), 'cobrado')
  assert.equal(cargoDeFallo('video', 'descargar'), 'cobrado')
  assert.equal(cargoDeFallo('imagen', 'enviado'), 'ninguno', 'las imágenes no gastan créditos')
})

test('del error de Playwright sale lo que no se pudo pulsar', () => {
  assert.equal(etiquetaDeFallo("locator.click: Timeout 15000ms exceeded.\nCall log:\n  - waiting for locator('button:has(mat-icon:text-is(\"arrow_forward\"))').last()\n"), 'locator(\'button:has(mat-icon:text-is("arrow_forward"))\').last()')
  assert.equal(etiquetaDeFallo("elementHandle.click: x\n  - waiting for getByRole('menuitem').filter({ hasText: 'Veo' })"), "getByRole('menuitem').filter({ hasText: 'Veo' })")
  assert.equal(etiquetaDeFallo('locator.waitFor: Timeout 10000ms exceeded.'), 'locator.waitFor')
  assert.equal(etiquetaDeFallo('Flow ya no tiene Veo 3.1 - Fast.'), undefined)
})

test('al reiniciar, lo que iba en camino se cierra diciendo si pudo cobrarse', () => {
  const r = (x: Partial<RegistroFlow>): RegistroFlow => ({ id: 'a', estado: 'generando', tipo: 'video', modelo: 'Veo 3.1 - Lite', fase: 'enviado', salida: '/x.mp4', huella: 'h', creado: 1, cambio: 1, ...x })
  assert.equal(alReiniciar(r({}), true, 5).estado, 'lista')
  assert.equal(alReiniciar(r({}), false, 5).cargo, 'incierto')
  assert.equal(alReiniciar(r({ fase: 'descargar' }), false, 5).cargo, 'cobrado')
  assert.equal(alReiniciar(r({ fase: 'configurar' }), false, 5).cargo, 'ninguno')
  assert.equal(alReiniciar(r({ estado: 'en-fila', fase: 'turno' }), false, 5).cargo, 'ninguno')
  assert.equal(alReiniciar(r({ tipo: 'imagen' }), false, 5).cargo, 'ninguno')
  assert.equal(alReiniciar(r({ modelo: MODELO_VIDS, fase: 'configurar' }), false, 5).cargo, 'incierto', 'Vids no dice en qué fase va')
  const hecho = r({ estado: 'lista' })
  assert.equal(alReiniciar(hecho, false, 5), hecho, 'lo terminado no se toca')
})

test('Nano Banana 3 está en el menú y Pro, retirado, va a él', () => {
  assert.ok(MODELOS_IMAGEN.includes('Nano Banana 3'))
  assert.ok(!MODELOS_IMAGEN.includes('Nano Banana Pro'))
  assert.equal(modeloDeImagen('Nano Banana Pro'), 'Nano Banana 3')
  assert.equal(modeloDeImagen('Nano Banana 2 Lite'), 'Nano Banana 2 Lite')
})

test('Omni toma hasta 10 referencias y Veo 3, y «actividad inusual» se reconoce en español y en inglés', () => {
  assert.equal(referenciasDeVideo('Omni 1.2 Flash'), 10)
  assert.equal(referenciasDeVideo('Veo 3.1 - Lite'), 3)
  assert.ok(AVISO_INUSUAL.test('Notamos actividad inusual. Inténtalo más tarde.'))
  assert.ok(AVISO_INUSUAL.test('We noticed some unusual activity'))
  assert.ok(!AVISO_INUSUAL.test('Demasiadas solicitudes. Inténtalo más tarde.'))
})

test('opcionDeCalidad: halla 1080p y 720p en el menú de descarga, en español o inglés, y nunca el 4K ni el GIF', () => {
  const es = ['GIF animado (270p)', 'Tamaño original (720p)', 'Mejorado (1080p)', 'Mejorado (4K)']
  assert.equal(opcionDeCalidad(es, '1080p'), 2)
  assert.equal(opcionDeCalidad(es, '720p'), 1)
  const en = ['Animated GIF (270p)', 'Original size (720p)', 'Upscaled (1080p)', 'Upscaled (4K)']
  assert.equal(opcionDeCalidad(en, '1080p'), 2)
  assert.equal(opcionDeCalidad(en, '720p'), 1)
  // Sin la cifra, por las palabras; el 4K (gasta créditos) no cuenta aunque diga «mejorado».
  assert.equal(opcionDeCalidad(['Descargar', 'Mejorado (4K)', 'Aumentar resolución'], '1080p'), 2)
  assert.equal(opcionDeCalidad(['Download', 'Upscaled (4K)', 'Original size'], '720p'), 2)
  // Una cuenta sin 1080p: no se confunde con la de 720p ni con el 360p subido de Omni.
  assert.equal(opcionDeCalidad(['Animated GIF (270p)', 'Original size (720p)'], '1080p'), -1)
  assert.equal(opcionDeCalidad(['Tamaño original (360p)', 'Mejorado (720p)'], '1080p'), -1)
  assert.equal(opcionDeCalidad(['Descargar', 'Compartir'], '720p'), -1)
})

/** Un MP4 mínimo con la caja `tkhd` de una pista de audio (0 × 0) y la del video, en la versión dada. */
function mp4(ancho: number, alto: number, version: 0 | 1) {
  const caja = (w: number, h: number) => {
    const largo = version === 1 ? 104 : 92
    const b = new Uint8Array(largo)
    const v = new DataView(b.buffer)
    v.setUint32(0, largo)
    b.set([0x74, 0x6b, 0x68, 0x64], 4)
    b[8] = version
    const donde = version === 1 ? 96 : 84
    v.setUint32(donde, w * 65536)
    v.setUint32(donde + 4, h * 65536)
    return b
  }
  const ftyp = new Uint8Array([0, 0, 0, 16, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0])
  const partes = [ftyp, caja(0, 0), caja(ancho, alto)]
  const todo = new Uint8Array(partes.reduce((n, p) => n + p.length, 0))
  let o = 0
  for (const p of partes) {
    todo.set(p, o)
    o += p.length
  }
  return todo
}

test('ladoCortoDeMp4: dice 1080 en un 1080p vertical u horizontal, 720 en un 720p, y null si no es un MP4', () => {
  assert.equal(ladoCortoDeMp4(mp4(1080, 1920, 0)), 1080)
  assert.equal(ladoCortoDeMp4(mp4(1920, 1080, 1)), 1080)
  assert.equal(ladoCortoDeMp4(mp4(720, 1280, 0)), 720)
  assert.equal(ladoCortoDeMp4(new TextEncoder().encode('<html>sesión vencida</html>')), null)
})

test('subir a 1080p no cobra hasta 10 s; cada segundo de más, 1 crédito', () => {
  assert.equal(creditosDe1080(), 0)
  assert.equal(creditosDe1080(10), 0)
  assert.equal(creditosDe1080(15), 5)
  assert.equal(esCalidadClip('1080p'), true)
  assert.equal(esCalidadClip('4K'), false)
})
