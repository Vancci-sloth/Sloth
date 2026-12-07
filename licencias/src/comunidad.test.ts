import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { AVISO_BINANCE, COMO_PONER_BINANCE } from '../../shared/fondo.ts'
import { gzipSync } from 'node:zlib'
import { adjuntosDe, animadaDe, BIO, bioDe, EN_LINEA, presenciaDe, consultaBuscar, consultaFeed, consultaIndice, consultaPerfil, esGzip, estiloEnSuSitio, FALTA_BINANCE, fotosDeComentario, insigniasDe, palabrasDe, redesDe, redesGuardadas, temaGuardado } from './comunidad.ts'

const imagen = (n: number) => ({ tipo: 'imagen', llave: `${String(n).padStart(20, 'a')}.png` })
const video = { tipo: 'video', llave: 'bbbbbbbbbbbbbbbbbbbb.mp4', poster: 'cccccccccccccccccccc.webp', vertical: true }

/**
 * D1 no acepta más de 100 niveles entre una expresión y las de sus subconsultas, y SQLite solo trae 1000: sin esto, una
 * consulta que en producción falla aquí pasaba (el buscador, con `sinAcentos` dentro de un `IN (SELECT …)`).
 */
const COMO_D1 = { limits: { exprDepth: 100 } } as ConstructorParameters<typeof DatabaseSync>[1]

test('solo guarda archivos de la comunidad, cada uno con su tipo', () => {
  assert.deepEqual(adjuntosDe([imagen(1), video]), [imagen(1), video])
  assert.deepEqual(adjuntosDe('nada'), [])
  // Una ruta, una URL de fuera o una llave con otro tipo no pasan.
  assert.deepEqual(adjuntosDe([{ tipo: 'imagen', llave: '../licencias.png' }, { tipo: 'imagen', llave: 'https://otro.com/x.png' }, { tipo: 'imagen', llave: 'bbbbbbbbbbbbbbbbbbbb.mp4' }, { tipo: 'video', llave: 'aaaaaaaaaaaaaaaaaaaa.png' }]), [])
  // Lo que llega de más (la URL que manda la interfaz) se descarta.
  assert.deepEqual(adjuntosDe([{ ...imagen(2), url: 'https://x' }]), [imagen(2)])
})

test('un solo video, a lo más diez adjuntos, y la portada solo si es una imagen', () => {
  const otro = { ...video, llave: 'dddddddddddddddddddd.webm' }
  assert.deepEqual(adjuntosDe([video, otro]), [video])
  assert.equal(adjuntosDe(Array.from({ length: 14 }, (_, i) => imagen(i))).length, 10)
  assert.deepEqual(adjuntosDe([{ ...video, poster: 'eeeeeeeeeeeeeeeeeeee.mp4' }]), [{ tipo: 'video', llave: video.llave, vertical: true }])
  // El adelanto del video de un estilo es otro MP4 de la comunidad; lo que no lo sea, no se guarda.
  assert.deepEqual(adjuntosDe([{ ...video, previa: 'dddddddddddddddddddd.mp4' }]), [{ ...video, previa: 'dddddddddddddddddddd.mp4' }])
  assert.deepEqual(adjuntosDe([{ ...video, previa: 'dddddddddddddddddddd.webp' }]), [video])
  assert.deepEqual(adjuntosDe([{ ...video, previa: 'https://otro.com/x.mp4' }]), [video])
  assert.deepEqual(adjuntosDe([{ ...imagen(1), previa: 'dddddddddddddddddddd.mp4' }]), [imagen(1)])
})

test('un estilo es un paquete de la comunidad, uno solo, con su nombre, y va en Estilos', () => {
  const estilo = { tipo: 'estilo', llave: 'ffffffffffffffffffff.estilo', nombre: 'Receta rápida' }
  assert.deepEqual(adjuntosDe([estilo, { ...estilo, llave: 'gggggggggggggggggggg.estilo' }, imagen(1)]), [estilo, imagen(1)])
  // Con otra extensión no es un estilo, ni un estilo es una imagen.
  assert.deepEqual(adjuntosDe([{ ...estilo, llave: 'ffffffffffffffffffff.png' }, { tipo: 'imagen', llave: estilo.llave }]), [])
  assert.deepEqual(adjuntosDe([{ tipo: 'estilo', llave: estilo.llave }]), [{ tipo: 'estilo', llave: estilo.llave, nombre: 'Estilo' }])
  assert.throws(() => estiloEnSuSitio('estilos', adjuntosDe([imagen(1)]), 'Algo'), /se comparte un estilo/)
  assert.throws(() => estiloEnSuSitio('general', adjuntosDe([estilo]), 'Algo'), /sección Estilos/)
  assert.doesNotThrow(() => estiloEnSuSitio('general', adjuntosDe([imagen(1)]), ''))
})

test('un modelo 3D es un paquete de la comunidad con su ficha limpia, uno solo, y va en Modelos 3D con su foto', () => {
  const ficha = { id: 'caja-fuerte', resumen: 'Caja fuerte que se abre', categoria: 'Objetos', descripcion: 'Una caja fuerte de acero.', hace: ['se abre'], etiquetas: ['caja', 'bóveda'], exporta: ['CajaFuerte'], vuelta: true }
  const modelo = { tipo: 'modelo', llave: 'hhhhhhhhhhhhhhhhhhhh.modelo', nombre: 'Caja fuerte', modelo: ficha }
  assert.deepEqual(adjuntosDe([modelo, { ...modelo, llave: 'iiiiiiiiiiiiiiiiiiii.modelo' }, imagen(1)]), [modelo, imagen(1)])
  // Su llave tiene que ser de un modelo, y su ficha, la de un modelo: con su id de biblioteca y lo que es.
  assert.deepEqual(adjuntosDe([{ ...modelo, llave: 'hhhhhhhhhhhhhhhhhhhh.estilo' }, { tipo: 'imagen', llave: modelo.llave }]), [])
  assert.deepEqual(adjuntosDe([{ ...modelo, modelo: { ...ficha, id: '../x' } }, { ...modelo, modelo: { ...ficha, descripcion: '' } }, { tipo: 'modelo', llave: modelo.llave }]), [])
  // Lo que no es de la ficha se descarta, y lo demás se recorta.
  const [limpio] = adjuntosDe([{ ...modelo, nombre: '', modelo: { ...ficha, otro: 'x', hace: ['se abre', 7, ''], exporta: ['CajaFuerte', 'no vale;'], vuelta: 'si' } }])
  const { vuelta: _, ...sinVuelta } = ficha
  assert.deepEqual(limpio, { tipo: 'modelo', llave: modelo.llave, nombre: 'caja-fuerte', modelo: { ...sinVuelta, hace: ['se abre', '7'] } })
  assert.doesNotThrow(() => estiloEnSuSitio('modelos', adjuntosDe([modelo, imagen(1)]), ''))
  assert.throws(() => estiloEnSuSitio('modelos', adjuntosDe([imagen(1)]), 'Algo'), /se comparte un modelo/)
  assert.throws(() => estiloEnSuSitio('modelos', adjuntosDe([modelo]), 'Algo'), /falta su foto/)
  assert.throws(() => estiloEnSuSitio('general', adjuntosDe([modelo, imagen(1)]), 'Algo'), /sección Modelos 3D/)
  assert.throws(() => estiloEnSuSitio('estilos', adjuntosDe([modelo, imagen(1)]), 'Algo'), /sección Modelos 3D/)
})

test('el modelo para girarlo va dentro del adjunto del modelo, y solo si es un .glb de la comunidad', () => {
  const ficha = { id: 'cofre', descripcion: 'Un cofre de tesoro.', hace: [], etiquetas: [], exporta: ['Cofre'] }
  const modelo = { tipo: 'modelo', llave: 'hhhhhhhhhhhhhhhhhhhh.modelo', nombre: 'Cofre', modelo: ficha }
  assert.deepEqual(adjuntosDe([{ ...modelo, glb: 'gggggggggggggggggggg.glb' }]), [{ ...modelo, glb: 'gggggggggggggggggggg.glb' }])
  for (const glb of ['gggggggggggggggggggg.png', 'https://otro.com/x.glb', '../x.glb', 7]) assert.deepEqual(adjuntosDe([{ ...modelo, glb }]), [modelo])
  // Solo dentro del suyo: suelto no es un adjunto, y en una imagen no se guarda.
  assert.deepEqual(adjuntosDe([{ tipo: 'glb', llave: 'gggggggggggggggggggg.glb' }, { ...imagen(1), glb: 'gggggggggggggggggggg.glb' }]), [imagen(1)])
})

test('el .glb solo se guarda si llega comprimido con gzip, que es como se sirve', () => {
  const glb = Buffer.concat([Buffer.from('glTF'), Buffer.alloc(200)])
  assert.equal(esGzip(gzipSync(glb)), true)
  assert.equal(esGzip(glb), false)
  assert.equal(esGzip(new Uint8Array([0x1f, 0x8b])), false)
})

test('un estilo no se publica sin lo que lleva todo estilo: qué hace, su guía completa, un video entero y su prueba', () => {
  const guia = { das: 'Solo el tema del video.', entrega: 'Un vertical de 30 segundos.', ejemplo: 'Hazme un video del ciclo del agua.', herramientas: ['codigo', 'tu-voz'], agentes: ['claude'] }
  const prueba = { agente: 'claude', modelo: 'claude-opus-5-5', costo: 0.49, segundos: 222, evidencia: 'hhhhhhhhhhhhhhhhhhhh.hilo' }
  const video = { tipo: 'video', llave: 'eeeeeeeeeeeeeeeeeeee.mp4' }
  const estilo = { tipo: 'estilo', llave: 'ffffffffffffffffffff.estilo', nombre: 'Receta rápida' }
  const con = (g: unknown) => adjuntosDe([{ ...estilo, guia: g }])
  /** Como lo manda «Compartir»: el estilo con su guía y su prueba, y su video. */
  const completo = (g: unknown = guia, p: unknown = prueba) => adjuntosDe([{ ...estilo, guia: g, prueba: p }, video])
  // La guía se guarda limpia: recortada, sin lo que no es suyo ni los campos vacíos.
  assert.deepEqual(con({ ...guia, das: `  Solo el
 tema del video.  `, necesita: ' ', otro: 'x', ejemplo: 'e'.repeat(900) }), [{ ...estilo, guia: { ...guia, ejemplo: 'e'.repeat(400) } }])
  assert.deepEqual(con('nada'), [estilo])
  // La prueba también se guarda limpia, y una que no dice con qué se hizo no se guarda.
  assert.deepEqual(adjuntosDe([{ ...estilo, prueba: { ...prueba, costo: 0.487, otro: 'x' } }]), [{ ...estilo, prueba }])
  assert.deepEqual(adjuntosDe([{ ...estilo, prueba: { costo: 1, segundos: 60 } }]), [estilo])
  assert.doesNotThrow(() => estiloEnSuSitio('estilos', completo({ ...guia, necesita: 'Google Flow con créditos.' }), 'Recetas en 30 segundos.'))
  assert.doesNotThrow(() => estiloEnSuSitio('estilos', completo(), 'Recetas en 30 segundos.'))
  // Una Sloth de antes no manda todo: dice qué falta, todo de una vez, y que se actualice.
  assert.throws(() => estiloEnSuSitio('estilos', adjuntosDe([estilo]), 'Recetas.'), /falta: Qué le das; Un video entero hecho con él; La prueba de con qué agente.*actualízala/)
  assert.throws(() => estiloEnSuSitio('estilos', completo({ ...guia, ejemplo: 'x' }), 'Recetas.'), /falta: Ejemplo de lo que le escribes\./)
  assert.throws(() => estiloEnSuSitio('estilos', completo({ ...guia, herramientas: [] }), 'Recetas.'), /falta: Con qué lo hace\./)
  // El agente de su prueba y lo que su hilo usó van en su guía sin que los marque; y lo que llega con los acentos rotos se guarda bien.
  assert.deepEqual(completo({ ...guia, agentes: ['uno-inventado'] })[0].guia?.agentes, ['claude'])
  const usada = { ...prueba, agente: 'antigravity', hilo: { pedido: 'Hazme uno.', turnos: [{ segundos: 60, costo: 0, herramientas: 2 }], usa: ['flow-imagenes'] } }
  assert.deepEqual(completo({ ...guia, necesita: 'Google Flow con crÃ©ditos.' }, usada)[0].guia, { ...guia, necesita: 'Google Flow con créditos.', herramientas: ['codigo', 'tu-voz', 'flow-imagenes'], agentes: ['claude', 'antigravity'] })
  assert.throws(() => estiloEnSuSitio('estilos', adjuntosDe([{ ...estilo, guia: { ...guia, agentes: [] } }, video]), 'Recetas.'), /falta: Con qué agentes funciona bien; La prueba/)
  // El hilo de una prueba no se adjunta suelto, ni como video: va dentro de la prueba.
  assert.deepEqual(adjuntosDe([{ tipo: 'video', llave: prueba.evidencia }]), [])
  assert.throws(() => estiloEnSuSitio('estilos', completo(guia, { ...prueba, evidencia: undefined }), 'Recetas.'), /falta: La prueba de con qué agente/)
  assert.throws(() => estiloEnSuSitio('estilos', completo(guia, null), 'Recetas.'), /falta: La prueba de con qué agente se hizo, cuánto costó y cuánto tardó\./)
  assert.throws(() => estiloEnSuSitio('estilos', adjuntosDe([{ ...estilo, guia, prueba }]), 'Recetas.'), /falta: Un video entero hecho con él\./)
  assert.throws(() => estiloEnSuSitio('estilos', completo(), ''), /falta: Qué hace\./)
  assert.deepEqual(fotosDeComentario([estilo]), [])
})

test('un comentario lleva solo imágenes de la comunidad, a lo más cuatro', () => {
  assert.deepEqual(fotosDeComentario([video, imagen(1)]), [imagen(1)])
  assert.equal(fotosDeComentario(Array.from({ length: 7 }, (_, i) => imagen(i))).length, 4)
  assert.deepEqual(fotosDeComentario(undefined), [])
  assert.deepEqual(fotosDeComentario([{ tipo: 'imagen', llave: 'https://otro.com/x.png' }]), [])
})

test('el feed por actividad, por lo más reciente y, para el creador, lo que no ha contestado', () => {
  const db = new DatabaseSync(':memory:', COMO_D1)
  for (const m of ['0004_comunidad', '0009_comentarios_adjuntos', '0019_estilos', '0026_comunidad_recientes', '0035_preaprobados']) db.exec(readFileSync(new URL(`../migrations/${m}.sql`, import.meta.url), 'utf8'))
  const pub = db.prepare("INSERT INTO publicaciones (id, autor, categoria, titulo, texto, creada, actividad, fijada) VALUES (?, ?, 'general', '', '', ?, ?, ?)")
  const com = db.prepare("INSERT INTO comentarios (id, publicacion, autor, texto, creada) VALUES (?, ?, ?, '', ?)")
  // a: de Ana, sin comentarios. b: de Beto, ya le contestó el creador. c: de Ana, le contestó y luego Beto volvió a
  // escribir. d: un anuncio del creador, comentado por Ana. e: un anuncio del creador, sin comentarios, fijado.
  pub.run('a', 'ana', '2026-11-05', '2026-11-05', 0)
  pub.run('b', 'beto', '2026-11-04', '2026-11-08', 0)
  com.run('b1', 'b', 'yo', '2026-11-08')
  pub.run('c', 'ana', '2026-11-03', '2026-11-09', 0)
  com.run('c1', 'c', 'yo', '2026-11-06')
  com.run('c2', 'c', 'beto', '2026-11-09')
  pub.run('d', 'yo', '2026-11-02', '2026-11-07', 0)
  com.run('d1', 'd', 'ana', '2026-11-07')
  pub.run('e', 'yo', '2026-11-01', '2026-11-01', 1)
  // m: un modelo 3D de Ana, el más nuevo. En «Todo» no sale (salvo lo que falta contestar); en su sección, sí.
  db.prepare("INSERT INTO publicaciones (id, autor, categoria, titulo, texto, creada, actividad, fijada) VALUES ('m', 'ana', 'modelos', '', '', '2026-11-10', '2026-11-10', 0)").run()
  const creador = { id: 'yo', creador: true }
  const ids = (orden: string, antes = '', yo = creador) => {
    const { sql, valores } = consultaFeed(yo, { categoria: '', antes, orden })
    return db.prepare(sql).all(...valores).map((f) => f.id)
  }
  assert.deepEqual(ids(''), ['e', 'c', 'b', 'd', 'a'])
  assert.deepEqual(ids('actividad', '2026-11-08'), ['d', 'a'])
  assert.deepEqual(ids('recientes'), ['a', 'b', 'c', 'd', 'e'])
  assert.deepEqual(ids('recientes', '2026-11-04'), ['c', 'd', 'e'])
  assert.deepEqual(ids('sin-contestar'), ['m', 'c', 'd', 'a'])
  assert.deepEqual(ids('sin-contestar', '2026-11-09'), ['d', 'a'])
  const modelos = consultaFeed(creador, { categoria: 'modelos', antes: '', orden: '' })
  assert.deepEqual(db.prepare(modelos.sql).all(...modelos.valores).map((f) => f.id), ['m'])
  assert.deepEqual(ids('recientes', '', { id: 'ana', creador: false }), ['a', 'b', 'c', 'd', 'e'])
  assert.throws(() => ids('sin-contestar', '', { id: 'ana', creador: false }), /solo lo ve el creador/)
  assert.throws(() => ids('popular'), /no existe/)
})

test('el buscador encuentra cada palabra sin importar acentos ni mayúsculas, en el título, el texto o un comentario', () => {
  const db = new DatabaseSync(':memory:', COMO_D1)
  for (const m of ['0004_comunidad', '0009_comentarios_adjuntos', '0019_estilos', '0026_comunidad_recientes', '0035_preaprobados']) db.exec(readFileSync(new URL(`../migrations/${m}.sql`, import.meta.url), 'utf8'))
  const pub = db.prepare("INSERT INTO publicaciones (id, autor, categoria, titulo, texto, creada, actividad, reportes, aprobada) VALUES (?, ?, 'ayuda', ?, ?, ?, ?, ?, ?)")
  pub.run('a', 'ana', 'La voz clonada suena ROBÓTICA', 'Grabé 30 segundos.', '2026-11-01', '2026-11-01', 0, 1)
  pub.run('b', 'beto', 'Música que no se oye', 'En el mp4 no suena; parece robótica la mezcla', '2026-11-02', '2026-11-09', 0, 1)
  pub.run('c', 'ana', 'El año del niño', 'Sin nada más', '2026-11-03', '2026-11-03', 0, 1)
  pub.run('d', 'beto', 'Robótica escondida', 'reportada', '2026-11-04', '2026-11-04', 3, 1)
  pub.run('e', 'beto', 'Otra cosa', 'nada', '2026-11-05', '2026-11-05', 0, 1)
  db.prepare("INSERT INTO comentarios (id, publicacion, autor, texto, creada) VALUES ('e1', 'e', 'ana', 'a mí me sonó robotica también', '2026-11-06')").run()
  const ids = (q: string, yo = { id: 'ana', creador: false }) => {
    const { sql, valores } = consultaBuscar(yo, q)
    return sql ? db.prepare(sql).all(...valores).map((f) => f.id) : []
  }
  // Primero la del título; luego por actividad. La reportada por tres no sale (salvo al creador).
  assert.deepEqual(ids('robotica'), ['a', 'b', 'e'])
  assert.deepEqual(ids('Robótica', { id: 'yo', creador: true }), ['d', 'a', 'b', 'e'])
  assert.deepEqual(ids('voz robot'), ['a'])
  // Con todas las palabras que admite, para quien menos ve: cabe en el límite de D1.
  assert.deepEqual(ids('la voz clonada suena robotica grabe segundos'), ['a'])
  assert.deepEqual(ids('niño'), ['c'])
  assert.deepEqual(ids('nino'), [])
  assert.deepEqual(ids('  '), [])
  // Un comentario oculto por reportes no delata su texto: solo lo encuentran su autor y el creador.
  db.prepare("INSERT INTO comentarios (id, publicacion, autor, texto, creada, reportes) VALUES ('c1', 'c', 'beto', 'palabra secreta', '2026-11-07', 3)").run()
  assert.deepEqual(ids('secreta'), [])
  assert.deepEqual(ids('secreta', { id: 'beto', creador: false }), ['c'])
  assert.deepEqual(ids('secreta', { id: 'yo', creador: true }), ['c'])
  // Otros acentos (portugués, francés) se quitan igual en el SQL y en las palabras.
  pub.run('f', 'ana', 'Ação em português', 'Ça va', '2026-11-08', '2026-11-08', 0, 1)
  assert.deepEqual(ids('acao portugues'), ['f'])
  assert.deepEqual(ids('AÇÃO'), ['f'])
  assert.deepEqual(palabrasDe('¿La MÚSICA, pingüino… año? 100%'), ['la', 'musica', 'pinguino', 'año', '100'])
})

test('el índice del buscador trae lo que cada quien ve, sin lo oculto ni lo que no se aprobó', () => {
  const db = new DatabaseSync(':memory:', COMO_D1)
  for (const m of ['0004_comunidad', '0009_comentarios_adjuntos', '0019_estilos', '0026_comunidad_recientes', '0035_preaprobados']) db.exec(readFileSync(new URL(`../migrations/${m}.sql`, import.meta.url), 'utf8'))
  db.prepare("INSERT INTO miembros (id, clave, nombre, creado, visto) VALUES ('ana', 'k1', 'Ana', '2026-11-01', '2026-11-01')").run()
  const pub = db.prepare("INSERT INTO publicaciones (id, autor, categoria, titulo, texto, creada, actividad, reportes, aprobada) VALUES (?, ?, 'general', ?, ?, ?, ?, ?, ?)")
  pub.run('a', 'ana', 'Visible', 'x'.repeat(500), '2026-11-01', '2026-11-03', 0, 1)
  pub.run('b', 'beto', 'Reportada', '', '2026-11-02', '2026-11-02', 3, 1)
  pub.run('c', 'beto', 'Sin aprobar', '', '2026-11-03', '2026-11-01', 0, 0)
  const filas = (yo: { id: string; creador: boolean }) => {
    const { sql, valores } = consultaIndice(yo)
    return db.prepare(sql).all(...valores) as { id: string; autor: string; texto: string }[]
  }
  const ana = filas({ id: 'ana', creador: false })
  assert.deepEqual(ana.map((f) => f.id), ['a'])
  assert.equal(ana[0].autor, 'Ana')
  assert.equal(ana[0].texto.length, 300)
  assert.deepEqual(filas({ id: 'beto', creador: false }).map((f) => f.id), ['a', 'b', 'c'])
  assert.deepEqual(filas({ id: 'yo', creador: true }).map((f) => f.id), ['a', 'b', 'c'])
})

test('el perfil de alguien: sus publicaciones que tú puedes ver, lo más nuevo primero, y sus números sin delatar lo oculto', () => {
  const db = new DatabaseSync(':memory:', COMO_D1)
  for (const m of ['0004_comunidad', '0009_comentarios_adjuntos', '0019_estilos', '0026_comunidad_recientes', '0035_preaprobados']) db.exec(readFileSync(new URL(`../migrations/${m}.sql`, import.meta.url), 'utf8'))
  const pub = db.prepare('INSERT INTO publicaciones (id, autor, categoria, titulo, texto, creada, actividad, reportes, aprobada) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
  pub.run('a1', 'ana', 'general', 'Hola', '', '2026-11-01', '2026-11-09', 0, 1)
  pub.run('a2', 'ana', 'hice', 'Mi video', '', '2026-11-03', '2026-11-03', 0, 1)
  pub.run('a3', 'ana', 'general', 'Reportada', '', '2026-11-04', '2026-11-04', 3, 1)
  pub.run('a4', 'ana', 'estilos', 'Mi estilo', '', '2026-11-05', '2026-11-05', 0, 1)
  pub.run('a5', 'ana', 'estilos', 'Sin aprobar', '', '2026-11-06', '2026-11-06', 0, 0)
  pub.run('b1', 'beto', 'general', 'De otro', '', '2026-11-07', '2026-11-07', 0, 1)
  const com = db.prepare("INSERT INTO comentarios (id, publicacion, autor, texto, creada, reportes) VALUES (?, 'b1', 'ana', '', ?, ?)")
  com.run('c1', '2026-11-08', 0)
  com.run('c2', '2026-11-09', 3)
  const ver = (yo: { id: string; creador: boolean }, antes = '') => {
    const { pagina, cuentas } = consultaPerfil(yo, 'ana', antes)
    return { ids: (db.prepare(pagina.sql).all(...pagina.valores) as { id: string }[]).map((f) => f.id), ...(db.prepare(cuentas.sql).get(...cuentas.valores) as object) }
  }
  // Los demás ven sus estilos aprobados, apoyen o no; nadie más ve lo reportado ni lo que falta aprobar.
  assert.deepEqual(ver({ id: 'caro', creador: false }), { ids: ['a4', 'a2', 'a1'], publicaciones: 3, comentarios: 1, estilos: 1 })
  // Ella misma y el creador, todo.
  assert.deepEqual(ver({ id: 'ana', creador: false }), { ids: ['a5', 'a4', 'a3', 'a2', 'a1'], publicaciones: 5, comentarios: 2, estilos: 1 })
  assert.deepEqual(ver({ id: 'yo', creador: true }), { ids: ['a5', 'a4', 'a3', 'a2', 'a1'], publicaciones: 5, comentarios: 2, estilos: 1 })
  // La página siguiente sigue desde la última; los números no cambian.
  assert.deepEqual(ver({ id: 'caro', creador: false }, '2026-11-03'), { ids: ['a1'], publicaciones: 3, comentarios: 1, estilos: 1 })
})

test('las redes del perfil se guardan como la URL de cada una, y lo que no es un perfil de esa red no entra', () => {
  // La migración solo añade la columna: lo que ya había queda sin redes.
  const db = new DatabaseSync(':memory:', COMO_D1)
  for (const m of ['0004_comunidad', '0040_redes_perfil']) db.exec(readFileSync(new URL(`../migrations/${m}.sql`, import.meta.url), 'utf8'))
  db.prepare("INSERT INTO miembros (id, clave, nombre, creado, visto) VALUES ('ana', 'k1', 'Ana', '2026-11-01', '2026-11-01')").run()
  assert.equal((db.prepare("SELECT redes FROM miembros WHERE id = 'ana'").get() as { redes: string | null }).redes, null)

  const guardadas = redesDe({ youtube: '@Sloth', tiktok: 'tigrillo', instagram: '', x: '@vancci' })
  assert.deepEqual(JSON.parse(guardadas!), { youtube: 'https://www.youtube.com/@Sloth', tiktok: 'https://www.tiktok.com/@tigrillo', x: 'https://x.com/vancci' })
  assert.deepEqual(redesGuardadas(guardadas), JSON.parse(guardadas!))
  // Sin ninguna, no se guarda nada.
  assert.equal(redesDe({ youtube: ' ' }), null)
  assert.equal(redesDe('nada'), null)
  assert.throws(() => redesDe({ youtube: 'javascript:alert(1)' }), /no es un perfil de YouTube/)
  assert.throws(() => redesDe({ instagram: 'https://malo.com/yo' }), /no es un perfil de Instagram/)
  assert.throws(() => redesDe({ x: { toString: () => 'vancci' } }), /no es un perfil de X/)
  // Lo guardado que ya no vale (tocado a mano, o ilegible) no sale.
  assert.deepEqual(redesGuardadas('{"x":"javascript:alert(1)","tiktok":"https://www.tiktok.com/@a.b"}'), { tiktok: 'https://www.tiktok.com/@a.b' })
  assert.deepEqual(redesGuardadas('no es json'), {})
  assert.deepEqual(redesGuardadas(null), {})
})

test('las insignias de un perfil las decide el Worker: hoy, las que ya existían, una por persona', () => {
  assert.deepEqual(insigniasDe({ clave: 'admin', insignia: 'fundador' }).map((i) => i.id), ['creador'])
  assert.deepEqual(insigniasDe({ clave: 'k1', insignia: 'fundador' }).map((i) => i.id), ['fundador'])
  assert.deepEqual(insigniasDe({ clave: 'k1', insignia: 'grande' }).map((i) => i.nombre), ['Donador PRO'])
  assert.deepEqual(insigniasDe({ clave: 'k1', insignia: 'apoya' }).map((i) => i.id), ['apoya'])
  assert.deepEqual(insigniasDe({ clave: 'k1', insignia: null }), [])
  assert.deepEqual(insigniasDe({ clave: 'k1' }), [])
  // Cada una dice qué es al pasar por encima.
  for (const m of ['fundador', 'grande', 'apoya'] as const) for (const i of insigniasDe({ clave: 'k1', insignia: m })) assert.ok(i.nombre && i.descripcion && i.icono && i.color)
})

test('lo que alguien cuenta de sí se guarda limpio y con tope, y el banner y la bio tienen su columna', () => {
  assert.equal(bioDe('  Hago videos de fábulas.  \r\n\r\n\r\n\r\nEscríbeme.  '), 'Hago videos de fábulas.\n\nEscríbeme.')
  assert.equal(bioDe('a'.repeat(BIO + 50)).length, BIO)
  assert.equal(bioDe(undefined), '')
  assert.equal(bioDe(42), '42')
  const db = new DatabaseSync(':memory:', COMO_D1)
  for (const m of ['0004_comunidad', '0040_redes_perfil']) db.exec(readFileSync(new URL(`../migrations/${m}.sql`, import.meta.url), 'utf8'))
  db.prepare("INSERT INTO miembros (id, clave, nombre, creado, visto) VALUES ('ana', 'k1', 'Ana', '2026-11-01', '2026-11-01')").run()
  assert.deepEqual({ ...(db.prepare("SELECT banner, bio FROM miembros WHERE id = 'ana'").get() as object) }, { banner: null, bio: '' })
})

test('el GIF de una foto o un banner es un GIF de la comunidad, y el tema se guarda limpio', () => {
  assert.equal(animadaDe('aaaaaaaaaaaaaaaaaaaa.gif'), 'aaaaaaaaaaaaaaaaaaaa.gif')
  for (const no of ['aaaaaaaaaaaaaaaaaaaa.webp', 'aaaaaaaaaaaaaaaaaaaa.mp4', 'https://otro.com/x.gif', '../x.gif', null, 7]) assert.equal(animadaDe(no), null, String(no))
  assert.deepEqual(temaGuardado('{"colores":["#b9aff2","#90d6cb"],"nombre":{"efecto":"brillo"}}'), { colores: ['#b9aff2', '#90d6cb'], nombre: { efecto: 'brillo' } })
  // Lo guardado que ya no vale (tocado a mano, o ilegible) no sale.
  assert.equal(temaGuardado('{"colores":["red","url(x)"]}'), null)
  assert.equal(temaGuardado('no es json'), null)
  assert.equal(temaGuardado(null), null)
  const db = new DatabaseSync(':memory:', COMO_D1)
  for (const m of ['0004_comunidad', '0040_redes_perfil']) db.exec(readFileSync(new URL(`../migrations/${m}.sql`, import.meta.url), 'utf8'))
  db.prepare("INSERT INTO miembros (id, clave, nombre, creado, visto) VALUES ('ana', 'k1', 'Ana', '2026-11-01', '2026-11-01')").run()
  assert.deepEqual({ ...(db.prepare("SELECT foto_animada, banner_animado, tema FROM miembros WHERE id = 'ana'").get() as object) }, { foto_animada: null, banner_animado: null, tema: null })
})

test('los estilos de otros le salen a cualquiera, apoye o no: en el feed, en el buscador y en su índice', () => {
  const db = new DatabaseSync(':memory:', COMO_D1)
  for (const m of ['0004_comunidad', '0009_comentarios_adjuntos', '0019_estilos', '0026_comunidad_recientes', '0035_preaprobados']) db.exec(readFileSync(new URL(`../migrations/${m}.sql`, import.meta.url), 'utf8'))
  const pub = db.prepare("INSERT INTO publicaciones (id, autor, categoria, titulo, texto, creada, actividad) VALUES (?, ?, ?, ?, '', ?, ?)")
  pub.run('g', 'ana', 'general', 'Hola receta', '2026-11-01', '2026-11-01')
  pub.run('e1', 'ana', 'estilos', 'Receta rápida', '2026-11-02', '2026-11-02')
  pub.run('e2', 'beto', 'estilos', 'Receta lenta', '2026-11-03', '2026-11-03')
  const ver = (yo: { id: string; creador: boolean }) => {
    const feed = consultaFeed(yo, { categoria: '', antes: '', orden: 'recientes' })
    const buscar = consultaBuscar(yo, 'receta')
    const indice = consultaIndice(yo)
    return [feed, buscar, indice].map((c) => (db.prepare(c.sql).all(...c.valores) as { id: string }[]).map((f) => f.id).sort().join())
  }
  // Las consultas ya no preguntan si apoyas: lo que es de quien apoya es instalarlos (el paquete, `servirArchivo`).
  assert.deepEqual(ver({ id: 'caro', creador: false }), ['e1,e2,g', 'e1,e2,g', 'e1,e2,g'])
  assert.deepEqual(ver({ id: 'yo', creador: true }), ['e1,e2,g', 'e1,e2,g', 'e1,e2,g'])
  assert.deepEqual(ver({ id: 'ana', creador: false }), ['e1,e2,g', 'e1,e2,g', 'e1,e2,g'])
  // Y la sección Estilos, con los de todos.
  const estilos = consultaFeed({ id: 'caro', creador: false }, { categoria: 'estilos', antes: '', orden: '' })
  assert.deepEqual((db.prepare(estilos.sql).all(...estilos.valores) as { id: string }[]).map((f) => f.id).sort(), ['e1', 'e2'])
})

test('a quien le aprueban un estilo y no ha puesto su Binance ID se le dice cómo, una vez por autor; al creador y a quien ya lo puso, no', () => {
  const db = new DatabaseSync(':memory:')
  const carpeta = new URL('../migrations/', import.meta.url)
  for (const m of readdirSync(carpeta).sort()) db.exec(readFileSync(new URL(m, carpeta), 'utf8'))
  for (const [id, clave, binance] of [['creador', 'admin', null], ['ana', 'SLOTH-ana', null], ['beto', 'SLOTH-beto', '123456789']])
    db.prepare("INSERT INTO miembros (id, clave, nombre, creado, visto, binance) VALUES (?, ?, ?, '2026-11-01', '2026-11-01', ?)").run(id, clave, id, binance)
  for (const [id, autor] of [['e1', 'ana'], ['e2', 'ana'], ['e3', 'beto']])
    db.prepare("INSERT INTO publicaciones (id, autor, categoria, titulo, texto, adjuntos, creada, actividad, aprobada) VALUES (?, ?, 'estilos', ?, 'Qué hace', '[]', '2026-11-10', '2026-11-10', 1)").run(id, autor, id)
  const falta = (autor: string) => !!db.prepare(FALTA_BINANCE).get(autor, AVISO_BINANCE)
  assert.deepEqual(['ana', 'beto', 'creador'].map(falta), [true, false, false])
  // Ya se le dijo en uno de sus estilos: en el otro no se repite. Un comentario cualquiera no cuenta.
  db.prepare("INSERT INTO comentarios (id, publicacion, autor, texto, creada, adjuntos) VALUES ('c0', 'e2', 'creador', 'Qué buen estilo.', '2026-11-20', '[]')").run()
  assert.equal(falta('ana'), true)
  db.prepare("INSERT INTO comentarios (id, publicacion, autor, texto, creada, adjuntos) VALUES ('c1', 'e1', 'creador', ?, '2026-11-20', '[]')").run(COMO_PONER_BINANCE)
  assert.equal(falta('ana'), false)
  // Lo que se le dice: dónde se pone, paso a paso, y qué es.
  assert.match(COMO_PONER_BINANCE, /^Aviso automático de Sloth: tu estilo ya está en la tienda\. /)
  // D1 no acepta un patrón de LIKE de más de 50 bytes, y este aviso empieza con más: la consulta no lo usa.
  assert.doesNotMatch(FALTA_BINANCE, /LIKE|GLOB/i)
  assert.match(COMO_PONER_BINANCE, /1\. En Sloth, abre Comunidad y dale clic al renglón «Fondo», arriba\.\n2\. Pulsa «¿Quieres participar\?» y baja a «Pon tu Binance ID y cobra»\.\n3\. Escribe tu Binance ID y pulsa «Participar»\./)
  db.close()
})

test('cómo se ve a alguien: su estado si pasó hace poco, y sin conexión si no o si eligió ser invisible', () => {
  const ahora = Date.parse('2026-12-01T12:00:00.000Z')
  const hace = (ms: number) => new Date(ahora - ms).toISOString()
  assert.equal(presenciaDe({ visto: hace(60_000), estado: null }, ahora), 'en-linea')
  assert.equal(presenciaDe({ visto: hace(60_000), estado: 'ausente' }, ahora), 'ausente')
  assert.equal(presenciaDe({ visto: hace(60_000), estado: 'no-molestar' }, ahora), 'no-molestar')
  assert.equal(presenciaDe({ visto: hace(60_000), estado: 'invisible' }, ahora), 'desconectado')
  // Justo en el margen sigue; pasado, ya no, elija lo que elija.
  assert.equal(presenciaDe({ visto: hace(EN_LINEA), estado: null }, ahora), 'en-linea')
  assert.equal(presenciaDe({ visto: hace(EN_LINEA + 1000), estado: null }, ahora), 'desconectado')
  assert.equal(presenciaDe({ visto: hace(3_600_000), estado: 'no-molestar' }, ahora), 'desconectado')
  // Un estado que no existe (tocado a mano) cuenta como en línea; sin fecha, sin conexión.
  assert.equal(presenciaDe({ visto: hace(60_000), estado: 'bailando' }, ahora), 'en-linea')
  assert.equal(presenciaDe({ estado: null }, ahora), 'desconectado')
  const db = new DatabaseSync(':memory:', COMO_D1)
  for (const m of ['0004_comunidad', '0040_redes_perfil']) db.exec(readFileSync(new URL(`../migrations/${m}.sql`, import.meta.url), 'utf8'))
  db.prepare("INSERT INTO miembros (id, clave, nombre, creado, visto) VALUES ('ana', 'k1', 'Ana', '2026-11-01', '2026-11-01')").run()
  assert.equal((db.prepare("SELECT estado FROM miembros WHERE id = 'ana'").get() as { estado: string | null }).estado, null)
})
