import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  aGuardar,
  archivoDeGrupo,
  buscarMensajes,
  claveDe,
  fechaDeConsulta,
  fechaLegible,
  fotoComoDato,
  juntar,
  juntarChats,
  leerPrefijo,
  MARGEN_LECTURA,
  type MensajeCrudo,
  type MensajeGuardado,
  mensajesNuevos,
  ordenDeFechas,
  whatsappVigia
} from './vigia-whatsapp.ts'

// Las horas son de esta computadora, como las enseña WhatsApp Web: se arman igual para que valga en cualquier zona.
const hora = (a: number, m: number, d: number, h: number, min: number) => new Date(a, m - 1, d, h, min).getTime()
const AHORA = hora(2026, 12, 17, 12, 0)

test('lee la hora y el autor del prefijo en español, de 24 horas', () => {
  assert.deepEqual(leerPrefijo('[10:32, 17/12/2026] Ana López: '), { autor: 'Ana López', cuando: hora(2026, 12, 17, 10, 32) })
  assert.deepEqual(leerPrefijo('[22:05, 1/12/2026] Beto: ', { orden: 'dm' }), { autor: 'Beto', cuando: hora(2026, 12, 1, 22, 5) })
})

test('entiende la hora de 12 con «a. m.» y «p. m.», con los espacios finos de WhatsApp', () => {
  assert.equal(leerPrefijo('[10:32 p. m., 17/12/2026] Beto: ')?.cuando, hora(2026, 12, 17, 22, 32))
  assert.equal(leerPrefijo('[12:05 a. m., 17/12/2026] Beto: ')?.cuando, hora(2026, 12, 17, 0, 5))
  assert.equal(leerPrefijo('[12:40 p.m., 17/12/2026] Beto: ')?.cuando, hora(2026, 12, 17, 12, 40))
  assert.equal(leerPrefijo('[3:07 PM, 12/17/2026] John Smith: ')?.cuando, hora(2026, 12, 17, 15, 7))
  assert.equal(leerPrefijo('[9:15 AM, 12/17/26] John: ')?.cuando, hora(2026, 12, 17, 9, 15))
})

test('la fecha va día/mes o mes/día según la cuenta, y también año-mes-día o con puntos', () => {
  assert.equal(leerPrefijo('[09:00, 5/12/2026] X: ', { orden: 'dm' })?.cuando, hora(2026, 12, 5, 9, 0))
  assert.equal(leerPrefijo('[09:00, 5/12/2026] X: ', { orden: 'md' })?.cuando, hora(2026, 5, 12, 9, 0))
  assert.equal(leerPrefijo('[10:32, 2026-12-17] X: ')?.cuando, hora(2026, 12, 17, 10, 32))
  assert.equal(leerPrefijo('[10:32, 17.12.26] X: ')?.cuando, hora(2026, 12, 17, 10, 32))
})

test('sin saber el orden, una fecha que se lee de las dos maneras es la más cercana a ahora, nunca de mañana', () => {
  // 5 de diciembre (hace 12 días) o 12 de mayo (hace 7 meses).
  assert.equal(leerPrefijo('[09:00, 5/12/2026] X: ', { ahora: AHORA })?.cuando, hora(2026, 12, 5, 9, 0))
  // 12 de diciembre (hace 5 días) o 12 de diciembre otra vez: no importa.
  assert.equal(leerPrefijo('[09:00, 12/12/2026] X: ', { ahora: AHORA })?.cuando, hora(2026, 12, 12, 9, 0))
  // El 2 de octubre, «5/10» sería el 5 de octubre (en tres días, no puede ser) o el 10 de mayo: es el 10 de mayo.
  assert.equal(leerPrefijo('[09:00, 5/10/2026] X: ', { ahora: hora(2026, 10, 2, 12, 0) })?.cuando, hora(2026, 5, 10, 9, 0))
})

test('el autor puede ser un teléfono o llevar dos puntos, y se quitan las marcas de dirección', () => {
  assert.equal(leerPrefijo('[10:32, 17/12/2026] +52 1 55 1234 5678: ')?.autor, '+52 1 55 1234 5678')
  assert.equal(leerPrefijo('[10:32, 17/12/2026] Juan: el bueno: ')?.autor, 'Juan: el bueno')
  assert.equal(leerPrefijo('‎[10:32, 17/12/2026] ‎Ana‎: ')?.autor, 'Ana')
})

test('lo que no es un prefijo de WhatsApp da null', () => {
  for (const malo of ['hola', '', '[10:32, 17/12/2026]', '[25:00, 17/12/2026] Ana: ', '[10:32, 31/31/2026] Ana: ', '[10:32, 30/2/2026] Ana: ', '[13:10 p. m., 17/12/2026] Ana: ', '[ayer] Ana: '])
    assert.equal(leerPrefijo(malo), null, malo)
})

test('el orden de las fechas sale del primer mensaje que no se lee de las dos maneras', () => {
  assert.equal(ordenDeFechas(['[10:00, 5/12/2026] A: ', '[10:00, 17/12/2026] B: ']), 'dm')
  assert.equal(ordenDeFechas(['[10:00 AM, 12/5/2026] A: ', '[10:00 AM, 12/17/2026] B: ']), 'md')
  assert.equal(ordenDeFechas(['[10:00, 5/12/2026] A: ', '[10:00, 2026-12-17] B: ']), null)
  assert.equal(ordenDeFechas([]), null)
})

const crudo = (id: string, pre: string, texto: string, propio = false): MensajeCrudo => ({ id, pre, texto, propio })

test('guarda los mensajes con texto, también los tuyos, en el orden de la página y sin repetir', () => {
  const guardados = aGuardar(
    [
      crudo('a', '[09:00, 17/12/2026] Ana: ', 'buenos días'),
      crudo('c', '[11:05, 17/12/2026] Yo: ', 'ya lo veo', true),
      crudo('d', '[11:06, 17/12/2026] Caro: ', '   '),
      crudo('x', 'sin prefijo', 'no se entiende'),
      crudo('a', '[09:00, 17/12/2026] Ana: ', 'buenos días')
    ],
    { ahora: AHORA }
  )
  assert.deepEqual(guardados, [
    { id: 'a', autor: 'Ana', texto: 'buenos días', cuando: hora(2026, 12, 17, 9, 0) },
    { id: 'c', autor: 'Yo', texto: 'ya lo veo', cuando: hora(2026, 12, 17, 11, 5), propio: true }
  ])
})

test('a la vigía le da lo nuevo de otros, el más viejo primero, sin los tuyos ni los ya vistos', () => {
  const guardados = aGuardar(
    [
      crudo('a', '[09:00, 17/12/2026] Ana: ', 'buenos días'),
      crudo('b', '[11:00, 17/12/2026] Beto: ', 'no me baja el video de Flow'),
      crudo('c', '[11:05, 17/12/2026] Yo: ', 'ya lo veo', true),
      crudo('e', '[11:10, 17/12/2026] Dani: ', 'a mí tampoco')
    ],
    { ahora: AHORA }
  )
  const nuevos = mensajesNuevos(guardados, hora(2026, 12, 17, 10, 30), { margen: 0, vistos: ['e'] })
  assert.deepEqual(nuevos, [{ id: 'b', autor: 'Beto', texto: 'no me baja el video de Flow', cuando: hora(2026, 12, 17, 11, 0) }])
})

test('mira también la hora antes de `desde`: WhatsApp no da segundos y lo que llegó tarde trae su hora de envío', () => {
  const desde = hora(2026, 12, 17, 11, 0) + 40_000
  const guardados = aGuardar([crudo('v', '[09:30, 17/12/2026] Vale: ', 'viejo'), crudo('a', '[11:00, 17/12/2026] Ana: ', 'la voz ya no sale')], { ahora: AHORA })
  assert.deepEqual(mensajesNuevos(guardados, desde).map((m) => m.id), ['a'])
  assert.equal(MARGEN_LECTURA, 60 * 60_000)
  assert.deepEqual(mensajesNuevos(guardados, desde, { margen: 2 * 60 * 60_000 }).map((m) => m.id), ['v', 'a'])
})

test('a la vigía, con muchos, le da los más nuevos; los del mismo minuto, en el orden de la página', () => {
  const crudos = Array.from({ length: 100 }, (_, i) => crudo(`m${i}`, `[11:${String(Math.floor(i / 2)).padStart(2, '0')}, 17/12/2026] Ana: `, `mensaje ${i}`))
  const nuevos = mensajesNuevos(juntar([], aGuardar(crudos, { ahora: AHORA })), 0, { max: 80 })
  assert.equal(nuevos.length, 80)
  assert.equal(nuevos[0].id, 'm20')
  assert.equal(nuevos.at(-1)?.id, 'm99')
  assert.deepEqual(nuevos.slice(0, 2).map((m) => m.texto), ['mensaje 20', 'mensaje 21'])
})

test('el orden de la fecha sale de todo lo leído: un 5/12 junto a un 17/12 es 5 de diciembre', () => {
  const crudos = [crudo('a', '[10:00, 5/12/2026] Ana: ', 'uno'), crudo('b', '[10:00, 17/12/2026] Beto: ', 'dos')]
  // Lejos de diciembre, sin el otro mensaje se leería 12 de mayo.
  const lejos = hora(2026, 5, 20, 0, 0)
  assert.equal(aGuardar(crudos, { ahora: lejos })[0].cuando, hora(2026, 12, 5, 10, 0))
  // Ya sabido el orden, un 5/12 solo también.
  assert.equal(aGuardar([crudos[0]], { ahora: lejos, orden: 'dm' })[0].cuando, hora(2026, 12, 5, 10, 0))
})

test('sin `data-id`, un mensaje se reconoce por su prefijo y su texto', () => {
  assert.equal(claveDe({ pre: '‎[10:32, 17/12/2026] Ana: ', texto: ' hola ' }), claveDe({ pre: '[10:32, 17/12/2026] Ana: ', texto: 'hola' }))
  assert.equal(claveDe({ id: 'false_123', pre: 'x', texto: 'y' }), 'false_123')
  const sinId = [{ pre: '[11:00, 17/12/2026] Ana: ', texto: 'hola' }, { pre: '[11:00, 17/12/2026] Ana: ', texto: 'hola' }]
  assert.equal(aGuardar(sinId, { ahora: AHORA }).length, 1)
})

const msj = (id: string, h: number, min: number, texto = id, autor = 'Ana'): MensajeGuardado => ({ id, autor, texto, cuando: hora(2026, 12, 17, h, min) })

test('juntar: lo leído se suma a lo guardado sin repetir, por la hora, y reemplaza lo editado', () => {
  const guardados = [msj('a', 9, 0), msj('b', 10, 0, 'antes'), msj('c', 11, 0)]
  // Una lectura trae desde lo último guardado menos el margen: `b` (editado), `c` y lo nuevo, en el orden de la página.
  const leidos = [msj('b', 10, 0, 'después'), msj('c', 11, 0), msj('d', 11, 0), msj('e', 11, 30)]
  const juntos = juntar(guardados, leidos)
  assert.deepEqual(juntos.map((m) => m.id), ['a', 'b', 'c', 'd', 'e'])
  assert.equal(juntos[1].texto, 'después')
  // Lo de la primera lectura (más viejo) también entra en su lugar.
  assert.deepEqual(juntar(juntos, [msj('z', 8, 0)]).map((m) => m.id), ['z', 'a', 'b', 'c', 'd', 'e'])
})

test('buscar: por fechas, texto y autor sin acentos ni mayúsculas, con el total y los más nuevos', () => {
  const guardados = [msj('a', 9, 0, 'Quiero participar en el sorteo'), msj('b', 10, 0, 'hola', 'Beto'), msj('c', 11, 0, 'yo también al SORTÉO', 'José'), msj('d', 12, 0, 'sorteo!', 'Caro')]
  assert.deepEqual(buscarMensajes(guardados, { buscar: 'sorteo' }), { total: 3, mensajes: [guardados[0], guardados[2], guardados[3]] })
  assert.deepEqual(buscarMensajes(guardados, { autor: 'jose' }).mensajes.map((m) => m.id), ['c'])
  assert.deepEqual(buscarMensajes(guardados, { desde: hora(2026, 12, 17, 10, 0), hasta: hora(2026, 12, 17, 11, 0) }).mensajes.map((m) => m.id), ['b', 'c'])
  assert.deepEqual(buscarMensajes(guardados, { buscar: 'sorteo', limite: 2 }), { total: 3, mensajes: [guardados[2], guardados[3]] })
  assert.equal(buscarMensajes(guardados, { limite: 0 }).mensajes.length, 1)
})

test('las fechas de la consulta: un día va de su primer a su último instante, en la hora de esta computadora', () => {
  assert.equal(fechaDeConsulta('2026-12-01'), new Date(2026, 11, 1).getTime())
  assert.equal(fechaDeConsulta('2026-12-01', true), new Date(2026, 11, 2).getTime() - 1)
  assert.equal(fechaDeConsulta('1765000000000'), 1765000000000)
  assert.equal(fechaDeConsulta('2026-12-01T10:00:00Z'), Date.UTC(2026, 11, 1, 10))
  assert.equal(fechaDeConsulta(null), undefined)
  assert.equal(fechaDeConsulta('  '), undefined)
  assert.equal(fechaDeConsulta('2026-02-30'), null)
  assert.equal(fechaDeConsulta('ayer'), null)
  assert.equal(fechaLegible(hora(2026, 12, 7, 9, 5)), '2026-12-07 09:05')
})

test('el archivo de un grupo lleva su nombre sin lo que Windows no deja', () => {
  assert.equal(archivoDeGrupo('Sloth 🦥 Comunidad'), 'Sloth 🦥 Comunidad.json')
  assert.equal(archivoDeGrupo('Ayuda: Flow/Voz?'), 'Ayuda_ Flow_Voz_.json')
  assert.equal(archivoDeGrupo('Grupo. '), 'Grupo.json')
  assert.equal(archivoDeGrupo('...'), 'grupo.json')
})

test('los chats: primero los de la lista, luego los archivados, sin repetir nombre y con la foto que se les vio', () => {
  const lista: [string, string | undefined][] = [['Sloth', 'f1'], ['Mamá', undefined]]
  const archivados: [string, string | undefined][] = [['Trabajo', 'f2'], ['Sloth', 'f3'], ['Viejo', undefined]]
  assert.deepEqual(juntarChats(lista, archivados), [
    { nombre: 'Sloth', foto: 'f1' },
    { nombre: 'Mamá' },
    { nombre: 'Trabajo', archivado: true, foto: 'f2' },
    { nombre: 'Viejo', archivado: true }
  ])
})

test('la foto de un chat se baja solo de WhatsApp y queda como data:, si es una imagen y no pesa de más', async () => {
  const pedidas: string[] = []
  const bajar = (async (u: URL | string) => {
    pedidas.push(String(u))
    const tipo = String(u).includes('texto') ? 'text/html' : 'image/jpeg'
    return new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': tipo } })
  }) as typeof fetch
  assert.equal(await fotoComoDato('https://pps.whatsapp.net/v/t61/foto.jpg', bajar), 'data:image/jpeg;base64,AQID')
  assert.equal(await fotoComoDato('https://pps.whatsapp.net/texto', bajar), undefined)
  assert.equal(await fotoComoDato('https://otro.com/foto.jpg', bajar), undefined)
  assert.equal(await fotoComoDato('http://pps.whatsapp.net/foto.jpg', bajar), undefined)
  assert.equal(await fotoComoDato('https://static.whatsapp.net/emoji.png', bajar), undefined)
  assert.equal(await fotoComoDato('blob:https://web.whatsapp.com/1', bajar), undefined)
  assert.deepEqual(pedidas, ['https://pps.whatsapp.net/v/t61/foto.jpg', 'https://pps.whatsapp.net/texto'])
  // Una que ya viene como data: se queda si es una foto; un gif (los emojis) o un svg no.
  assert.equal(await fotoComoDato('data:image/png;base64,AQID', bajar), 'data:image/png;base64,AQID')
  assert.equal(await fotoComoDato('data:image/gif;base64,AQID', bajar), undefined)
  const fallida = (async () => {
    throw new Error('sin red')
  }) as typeof fetch
  assert.equal(await fotoComoDato('https://pps.whatsapp.net/foto.jpg', fallida), undefined)
})

test('la ruta de mensajes da lo guardado de los grupos, juntos o uno, con su búsqueda, y la vigía no lee sin vincular', async (t) => {
  const carpeta = mkdtempSync(join(tmpdir(), 'sloth-whatsapp-'))
  let servidor: Server | undefined
  t.after(() => (servidor?.closeAllConnections(), servidor?.close(), rmSync(carpeta, { recursive: true, force: true })))
  writeFileSync(join(carpeta, 'vigia.json'), JSON.stringify({ conectado: false, grupos: [{ nombre: 'Sloth: gente', foto: 'data:image/jpeg;base64,AQID' }, { nombre: 'Mejoras' }], desvinculadoEn: 5 }))
  mkdirSync(join(carpeta, 'mensajes'))
  const archivar = (grupo: string, mensajes: MensajeGuardado[]) =>
    writeFileSync(join(carpeta, 'mensajes', archivoDeGrupo(grupo)), `{"grupo":${JSON.stringify(grupo)},"mensajes":[\n${mensajes.map((m) => JSON.stringify(m)).join(',\n')}\n]}\n`)
  archivar('Sloth: gente', [msj('a', 9, 0, 'Me apunto al sorteo'), { ...msj('b', 10, 0, 'gracias a todos', 'Vancci'), propio: true }, msj('c', 11, 0, 'otro', 'Beto')])
  archivar('Mejoras', [msj('m', 9, 30, 'Que haya modo oscuro', 'Caro')])
  const w = whatsappVigia({ carpeta })
  servidor = createServer((req, res) => void w.api(req, res, new URL(req.url ?? '/', 'http://x')).then((si) => si || (res.statusCode = 404, res.end())))
  await new Promise<void>((ok) => servidor!.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/api/vigia/whatsapp`
  type Respuesta = { grupos: { nombre: string; guardados: number; primero?: string }[]; total: number; error?: string; mensajes: { fecha: string; grupo: string; autor: string; texto: string; tuyo?: boolean }[] }

  // Todos juntos, el más viejo primero, cada uno con su grupo.
  const todo = (await (await fetch(`${base}/mensajes`)).json()) as Respuesta
  assert.deepEqual(todo.grupos, [
    { nombre: 'Sloth: gente', guardados: 3, primero: '2026-12-17 09:00', ultimo: '2026-12-17 11:00' },
    { nombre: 'Mejoras', guardados: 1, primero: '2026-12-17 09:30', ultimo: '2026-12-17 09:30' }
  ])
  assert.equal(todo.total, 4)
  assert.match(todo.error ?? '', /se desvinculó/)
  assert.deepEqual(todo.mensajes.map((m) => m.grupo), ['Sloth: gente', 'Mejoras', 'Sloth: gente', 'Sloth: gente'])
  assert.deepEqual(todo.mensajes[2], { fecha: '2026-12-17 10:00', cuando: hora(2026, 12, 17, 10, 0), grupo: 'Sloth: gente', autor: 'Vancci', texto: 'gracias a todos', tuyo: true })

  // Uno, por parte de su nombre sin acentos ni mayúsculas.
  const mejoras = (await (await fetch(`${base}/mensajes?grupo=MEJORAS`)).json()) as Respuesta
  assert.deepEqual([mejoras.grupos.map((g) => g.nombre), mejoras.total], [['Mejoras'], 1])
  const otro = await fetch(`${base}/mensajes?grupo=ventas`)
  assert.equal(otro.status, 400)
  assert.match(((await otro.json()) as { error: string }).error, /«Sloth: gente», «Mejoras»/)

  const sorteo = (await (await fetch(`${base}/mensajes?buscar=SORTEO&desde=2026-12-17&hasta=2026-12-17`)).json()) as Respuesta
  assert.deepEqual([sorteo.total, sorteo.mensajes.map((m) => m.autor)], [1, ['Ana']])
  assert.equal((await fetch(`${base}/mensajes?desde=ayer`)).status, 400)
  assert.equal((await fetch(`${base}/mensajes?limite=0`)).status, 400)

  // Sin vincular, leer no abre nada: dice por qué con un 409.
  const leer = await fetch(`${base}/leer`, { method: 'POST' })
  assert.equal(leer.status, 409)
  assert.match(((await leer.json()) as { error: string }).error, /se desvinculó/)
  const estado = (await (await fetch(base)).json()) as { grupos: { nombre: string; foto?: string; guardados: number; primero?: number }[]; desvinculadoEn: number }
  assert.deepEqual(estado.grupos, [
    { nombre: 'Sloth: gente', foto: 'data:image/jpeg;base64,AQID', guardados: 3, primero: hora(2026, 12, 17, 9, 0) },
    { nombre: 'Mejoras', guardados: 1, primero: hora(2026, 12, 17, 9, 30) }
  ])
  assert.equal(estado.desvinculadoEn, 5)
  assert.deepEqual(await w.leer(0), [])

  // Añadir y quitar grupos: el mismo no se repite, y al quitarlo lo guardado se queda.
  const elegir = async (cuerpo: object) => (await (await fetch(`${base}/grupo`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })).json()) as { grupos: { nombre: string }[] }
  assert.deepEqual((await elegir({ nombre: 'Ventas' })).grupos.map((g) => g.nombre), ['Sloth: gente', 'Mejoras', 'Ventas'])
  assert.deepEqual((await elegir({ nombre: 'Ventas' })).grupos.map((g) => g.nombre), ['Sloth: gente', 'Mejoras', 'Ventas'])
  assert.deepEqual((await elegir({ nombre: 'Mejoras', quitar: true })).grupos.map((g) => g.nombre), ['Sloth: gente', 'Ventas'])
  assert.match(readFileSync(join(carpeta, 'mensajes', archivoDeGrupo('Mejoras')), 'utf8'), /modo oscuro/)
  assert.deepEqual((JSON.parse(readFileSync(join(carpeta, 'vigia.json'), 'utf8')) as { grupos: { nombre: string }[] }).grupos.map((g) => g.nombre), ['Sloth: gente', 'Ventas'])
  // Lo guardado sigue igual.
  assert.match(readFileSync(join(carpeta, 'mensajes', archivoDeGrupo('Sloth: gente')), 'utf8'), /Me apunto al sorteo/)
})
