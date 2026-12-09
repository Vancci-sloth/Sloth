import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { gzipSync } from 'node:zlib'
import type { PublicacionComunidad } from '../shared/types.ts'
import { juntarPaquetes, separarPaquetes } from '../shared/paquetes.ts'
import { deLaPlantilla, empaquetar, leer, ModeloMalo, modelos3dComunidad } from './modelos3d-comunidad.ts'

const ficha = (nombre: string, usa: string[] = [], extra = {}) => JSON.stringify({ nombre, descripcion: `${nombre} de prueba.`, hace: ['se abre'], etiquetas: ['caja'], exporta: ['Caja'], usa, origen: 'nuevo-10', ...extra })

/** Una biblioteca con «caja» (que usa «engranaje» y el ícono de la plantilla) y «engranaje». */
function biblioteca(raiz: string) {
  const b = join(raiz, 'biblioteca')
  const modelo = (id: string, tsx: string, json: string, archivos: Record<string, string> = {}) => {
    mkdirSync(join(b, 'modelos', id, 'archivos'), { recursive: true })
    writeFileSync(join(b, 'modelos', id, `${id}.tsx`), tsx)
    writeFileSync(join(b, 'modelos', id, 'modelo.json'), json)
    for (const [ruta, texto] of Object.entries(archivos)) {
      mkdirSync(join(b, 'modelos', id, 'archivos', ruta, '..'), { recursive: true })
      writeFileSync(join(b, 'modelos', id, 'archivos', ruta), texto)
    }
  }
  modelo(
    'caja',
    'import * as THREE from "three";\nimport { conGris } from "./comun";\nimport { Engranaje } from "./engranaje";\nimport { Icono3D } from "./icono-3d";\nexport const Caja = () => null;\n',
    ficha('Caja', ['engranaje', 'icono-3d']),
    { 'tapa.png': 'png', 'draco/draco_decoder.wasm': 'wasm' }
  )
  modelo('engranaje', 'import React from "react";\nexport const Engranaje = () => null;\n', ficha('Engranaje'))
  writeFileSync(join(b, 'modelos', 'caja', 'vista.webp'), 'foto')
  writeFileSync(join(b, 'modelos', 'caja', 'vuelta.webm'), 'vuelta')
  mkdirSync(join(b, 'plantilla', 'icono-3d'), { recursive: true })
  writeFileSync(join(b, 'plantilla', 'icono-3d', 'modelo.json'), ficha('Ícono 3D'))
  return b
}

/** La biblioteca de quien instala: vacía, con la plantilla que trae toda Fábrica. */
function receptor(raiz: string) {
  const b = join(raiz, 'biblioteca')
  mkdirSync(join(b, 'modelos'), { recursive: true })
  mkdirSync(join(b, 'plantilla', 'icono-3d'), { recursive: true })
  writeFileSync(join(b, 'plantilla', 'icono-3d', 'modelo.json'), ficha('Ícono 3D'))
  return b
}

/** Un paquete hecho a mano, con lo que se quiera dentro (lo que no armaría `empaquetar`). */
function paqueteCon(modelos: { id: string; ficha: unknown; archivos: Record<string, string> }[]) {
  const m = { formato: 1, sloth: '0.5.0', id: modelos[0].id, modelos: modelos.map((x) => ({ id: x.id, ficha: x.ficha, archivos: Object.entries(x.archivos).map(([ruta, t]) => ({ ruta, bytes: Buffer.byteLength(t) })) })) }
  const cabeza = Buffer.from(JSON.stringify(m))
  const largo = Buffer.alloc(4)
  largo.writeUInt32BE(cabeza.length)
  return gzipSync(Buffer.concat([largo, cabeza, ...modelos.flatMap((x) => Object.values(x.archivos).map((t) => Buffer.from(t)))]))
}

test('un modelo viaja con los de tu biblioteca que usa, sin los de la plantilla ni de qué video salió', () => {
  const raiz = mkdtempSync(join(tmpdir(), 'm3d-comunidad-'))
  try {
    const b = biblioteca(raiz)
    const { paquete, piezas } = empaquetar(b, 'caja', '0.5.0')
    assert.deepEqual(piezas.map((p) => p.id), ['caja', 'engranaje'])
    const abierto = leer(paquete, deLaPlantilla(b))
    assert.equal(abierto.principal, 'caja')
    const [caja] = abierto.piezas
    assert.deepEqual([...caja.archivos.keys()].sort(), ['archivos/draco/draco_decoder.wasm', 'archivos/tapa.png', 'caja.tsx'])
    assert.equal(caja.archivos.get('caja.tsx')!.toString(), readFileSync(join(b, 'modelos', 'caja', 'caja.tsx'), 'utf8'))
    assert.equal(caja.ficha.origen, undefined)
    assert.deepEqual(caja.ficha.usa, ['engranaje', 'icono-3d'])
    // Uno que usa otro que no está en tu biblioteca (uno de la comunidad, por ejemplo) no se comparte.
    writeFileSync(join(b, 'modelos', 'engranaje', 'modelo.json'), ficha('Engranaje', ['de-otro']))
    assert.throws(() => empaquetar(b, 'caja', '0.5.0'), /usa «de-otro», que no está en tu biblioteca/)
    assert.throws(() => empaquetar(b, 'icono-3d', '0.5.0'), /solo se comparten los tuyos/)
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

test('un paquete solo trae modelos: lo que importa, sus archivos y su ficha se miran al abrirlo', () => {
  const plantilla = new Set(['icono-3d'])
  type Modelo = { id: string; ficha: unknown; archivos: Record<string, string> }
  const bien: Modelo = { id: 'caja', ficha: JSON.parse(ficha('Caja')), archivos: { 'caja.tsx': 'import { a } from "three/examples/jsm/x.js";\nexport const Caja = () => null;' } }
  assert.equal(leer(paqueteCon([bien]), plantilla).principal, 'caja')
  const con = (cambio: Partial<Modelo>) => () => leer(paqueteCon([{ ...bien, ...cambio }]), plantilla)
  assert.throws(con({ archivos: { 'caja.tsx': 'import { execSync } from "node:child_process";' } }), /importa «node:child_process»/)
  assert.throws(con({ archivos: { 'caja.tsx': "import fs from 'fs';" } }), /importa «fs»/)
  assert.throws(con({ archivos: { 'caja.tsx': 'const x = await import("./otro");' } }), /carga código al correr/)
  assert.throws(con({ archivos: { 'caja.tsx': 'import { Otro } from "./otro";' } }), /importa «\.\/otro», que no viene con él/)
  // Nada de internet, de la API de La Fábrica ni de lo guardado en el navegador; el enlace de su licencia, en un comentario, sí.
  for (const malo of ['fetch("http://127.0.0.1:4848/api/licencia")', 'new WebSocket(u)', 'const k = localStorage.getItem("x")', 'const u = "https://otro.com/x.png"', 'new Function("return 1")()', 'eval(x)'])
    assert.throws(con({ archivos: { 'caja.tsx': `export const Caja = () => { ${malo}; return null }` } }), /se conecta a otro lado/, malo)
  assert.equal(leer(paqueteCon([{ ...bien, archivos: { 'caja.tsx': '// Licencia: CC-BY https://sketchfab.com/x\n/* de https://x.org */\nexport const Caja = () => null; // https://y.org' } }]), plantilla).principal, 'caja')
  assert.throws(con({ archivos: { 'caja.tsx': 'x', 'archivos/../../../evil.png': 'x' } }), /trae un archivo que no va/)
  assert.throws(con({ archivos: { 'caja.tsx': 'x', 'archivos/programa.exe': 'x' } }), /trae un archivo que no va/)
  assert.throws(con({ archivos: { 'caja.tsx': 'x', 'archivos/otro.js': 'x' } }), /trae un archivo que no va/)
  assert.throws(con({ archivos: { 'caja.tsx': 'x', 'fuera.png': 'x' } }), /trae un archivo que no va/)
  assert.throws(con({ archivos: {} }), /le falta su caja\.tsx/)
  assert.throws(con({ id: '../caja' }), /no es válido/)
  assert.throws(con({ ficha: { nombre: 'Caja' } }), /no es la de un modelo/)
  assert.throws(con({ ficha: JSON.parse(ficha('Caja', ['engranaje'])) }), /usa «engranaje», que no viene con él/)
  assert.throws(() => leer(Buffer.from('no es un paquete'), plantilla), ModeloMalo)
})

/** Una sección de la comunidad de mentira: sus publicaciones, el paquete que da por cada llave y si quien pide apoya. */
function comunidadDePrueba(paquete: Buffer, publicaciones: PublicacionComunidad[]) {
  const estado = { apoya: true, peticiones: 0, paquetesPedidos: 0, publicadas: [] as unknown[] }
  const nube = async (ruta: string, init?: { metodo?: string; cuerpo?: string | Buffer; tipo?: string }): Promise<Response> => {
    estado.peticiones++
    if (ruta === '/comunidad/modelos') return Response.json({ publicaciones, apoya: estado.apoya })
    if (ruta === '/comunidad/modelos/paquetes') {
      if (!estado.apoya) return Response.json({ error: 'Los modelos 3D de la comunidad son para quienes apoyan a La Fábrica.' }, { status: 402 })
      const { llaves } = JSON.parse(String(init?.cuerpo)) as { llaves: string[] }
      estado.paquetesPedidos += llaves.length
      return new Response(new Uint8Array(juntarPaquetes(llaves.map((llave) => ({ llave, bytes: new Uint8Array(paquete) })))))
    }
    if (ruta === '/comunidad/archivo' && init?.metodo === 'PUT') return Response.json({ llave: `${'a'.repeat(20)}.${init.tipo?.split('/')[1]}` })
    if (ruta === '/comunidad/publicar') {
      estado.publicadas.push(JSON.parse(String(init?.cuerpo)))
      return Response.json({ ...publicaciones[0], id: 'nueva' })
    }
    return Response.json({ error: 'no' }, { status: 404 })
  }
  return { estado, nube }
}

const publicacion = (id: string, modeloId: string, extra: Partial<PublicacionComunidad> = {}, usa: string[] = []): PublicacionComunidad => ({
  id,
  autor: { id: 'otro', nombre: 'Ana' },
  categoria: 'modelos',
  titulo: 'Caja',
  texto: '',
  adjuntos: [
    { tipo: 'modelo', llave: `${id.padEnd(20, 'x')}.modelo`, url: 'u', nombre: 'Caja', modelo: { id: modeloId, descripcion: 'Una caja.', hace: [], etiquetas: [], exporta: ['Caja'], usa, vuelta: true } },
    { tipo: 'imagen', llave: 'f.webp', url: 'https://cobro/foto.webp' },
    { tipo: 'video', llave: 'v.webm', url: 'https://cobro/vuelta.webm' }
  ],
  fijada: false,
  creada: '2026-11-20T00:00:00Z',
  actividad: '2026-11-20T00:00:00Z',
  likes: 0,
  megusta: false,
  comentarios: 0,
  comentaron: [],
  ...extra
})

/** El paquete de la «caja» (con su «engranaje») que compartió otra persona. */
function paqueteDeOtro() {
  const deOtro = mkdtempSync(join(tmpdir(), 'm3d-otro-'))
  try {
    return empaquetar(biblioteca(deOtro), 'caja', '0.5.0').paquete
  } finally {
    rmSync(deOtro, { recursive: true, force: true })
  }
}

test('instalar no baja nada; usarlo baja su código a la memoria, en una petición, y al disco solo va lo público', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'm3d-comunidad-'))
  try {
    const b = receptor(raiz)
    const { estado, nube } = comunidadDePrueba(paqueteDeOtro(), [publicacion('pub1', 'caja', {}, ['engranaje', 'icono-3d'])])
    let sinApoyo = false
    const app = join(raiz, 'app')
    const c = modelos3dComunidad({ app, biblioteca: b, sloth: '0.5.0', sinApoyo: () => sinApoyo, nube })

    assert.deepEqual(await c.instalar({ publicacion: 'pub1' }), { instalados: ['Caja'], saltados: [] })
    assert.equal(estado.paquetesPedidos, 0, 'instalar no baja su paquete')
    // En la biblioteca y para `buscar`, con lo público: sin pedir nada.
    const antes = estado.peticiones
    assert.deepEqual(c.enLaBiblioteca().map((m) => [m.id, m.procedencia, m.vista, m.vuelta, m.usa]), [['caja', 'comunidad', 'https://cobro/foto.webp', 'https://cobro/vuelta.webm', ['engranaje', 'icono-3d']]])
    assert.deepEqual(c.fichas().modelos.map((m) => [m.id, m.ficha.nombre, m.autor]), [['caja', 'Caja', 'Ana']])
    assert.equal(estado.peticiones, antes)
    assert.equal(c.enMemoria(), 0)

    // Un agente lo usa: se baja en una petición, y lo que usa (el engranaje) viene con él.
    assert.equal(Buffer.from((await c.archivos('caja')).archivos['caja.tsx'], 'base64').toString().includes('export const Caja'), true)
    assert.ok((await c.archivos('engranaje')).archivos['engranaje.tsx'])
    assert.deepEqual([estado.paquetesPedidos, c.enMemoria()], [1, 1])

    // En el disco, la lista con lo público; ni el código ni los archivos del modelo.
    assert.deepEqual(readdirSync(join(app, 'data')), ['modelos3d-comunidad.json'])
    const lista = readFileSync(join(app, 'data', 'modelos3d-comunidad.json'), 'utf8')
    assert.equal(lista.includes('export const'), false)
    assert.deepEqual((JSON.parse(lista) as { instalados: { id: string; llave: string }[] }).instalados.map((i) => [i.id, i.llave]), [['caja', 'pub1xxxxxxxxxxxxxxxx.modelo']])
    assert.deepEqual(readdirSync(join(b, 'modelos')), [])

    // Deja de apoyar: se borra de la memoria, y ni las fichas ni el código salen.
    sinApoyo = true
    estado.apoya = false
    c.alCambiarApoyo(true)
    assert.equal(c.enMemoria(), 0)
    assert.deepEqual(c.enLaBiblioteca(), [])
    assert.deepEqual(c.fichas(), { modelos: [], cerrados: ['caja'] })
    await assert.rejects(c.archivos('caja'), /para quienes apoyan/)
    await assert.rejects(c.instalar({ publicacion: 'pub1' }), /para quienes apoyan/)
    assert.deepEqual((await c.seccion()).cerrados, 1)

    // Si su Fábrica no se entera (otra computadora con la lista), el cobro tampoco le da el paquete.
    const otra = modelos3dComunidad({ app, biblioteca: b, sloth: '0.5.0', sinApoyo: () => false, nube })
    await assert.rejects(otra.archivos('caja'), /para quienes apoyan/)
    assert.equal(otra.enMemoria(), 0)
    // Al volver a apoyar, regresa sola al usarlo.
    estado.apoya = true
    assert.ok((await otra.archivos('caja')).archivos['caja.tsx'])

    otra.quitar('pub1')
    assert.deepEqual([otra.enLaBiblioteca(), otra.enMemoria()], [[], 0])
    assert.deepEqual(JSON.parse(readFileSync(join(app, 'data', 'modelos3d-comunidad.json'), 'utf8')), { instalados: [] })
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

test('con muchos instalados, se bajan de 40 en 40 por petición, y solo cuando se usan', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'm3d-comunidad-'))
  try {
    const pubs = Array.from({ length: 45 }, (_, n) => publicacion(`p${n}`, `modelo-${n}`))
    const { estado, nube } = comunidadDePrueba(paqueteDeOtro(), pubs)
    const c = modelos3dComunidad({ app: join(raiz, 'app'), biblioteca: receptor(raiz), sloth: '0.5.0', sinApoyo: () => false, nube })
    assert.equal((await c.instalar({ todos: true })).instalados.length, 45)
    const antes = estado.peticiones
    await c.archivos('caja')
    assert.equal(estado.peticiones - antes, 2, '45 paquetes en dos peticiones')
    await c.archivos('caja')
    assert.equal(estado.peticiones - antes, 2, 'ya están en la memoria')
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

test('«Instalar todos» salta lo que ya tienes, lo que choca y lo que aún no se aprueba', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'm3d-comunidad-'))
  try {
    // Aquí ya hay un «engranaje» propio: la caja de la comunidad lo usa y tomaría el tuyo.
    const b = receptor(raiz)
    mkdirSync(join(b, 'modelos', 'engranaje'), { recursive: true })
    writeFileSync(join(b, 'modelos', 'engranaje', 'modelo.json'), ficha('Engranaje'))
    const pubs = [publicacion('pub1', 'caja', {}, ['engranaje', 'icono-3d']), publicacion('pub2', 'engranaje'), publicacion('pub3', 'otra', { porAprobar: true })]
    const { estado, nube } = comunidadDePrueba(paqueteDeOtro(), pubs)
    const c = modelos3dComunidad({ app: join(raiz, 'app'), biblioteca: b, sloth: '0.5.0', sinApoyo: () => false, nube })
    const r = await c.instalar({ todos: true })
    assert.deepEqual(r.instalados, [])
    assert.deepEqual(
      r.saltados.map((s) => s.por),
      ['Usa un modelo «engranaje», y ya tienes otro con ese nombre.', 'Ya tienes en tu biblioteca un modelo «engranaje».']
    )
    assert.equal(estado.paquetesPedidos, 0)
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

test('los paquetes juntos se separan como los juntó el cobro', () => {
  const juntos = juntarPaquetes([{ llave: 'a.modelo', bytes: new Uint8Array([1, 2]) }, { llave: 'b.modelo', bytes: new Uint8Array([3]) }])
  assert.deepEqual(separarPaquetes(juntos).map((p) => [p.llave, [...p.bytes]]), [['a.modelo', [1, 2]], ['b.modelo', [3]]])
  // Cortado a la mitad: lo que llegó entero, nada más.
  assert.deepEqual(separarPaquetes(juntos.subarray(0, juntos.length - 1)).map((p) => p.llave), ['a.modelo'])
  assert.deepEqual(separarPaquetes(new TextEncoder().encode('basura')), [])
})

test('compartir sube su paquete, su foto y su vuelta, y publica en Modelos 3D con su ficha', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'm3d-comunidad-'))
  try {
    const b = biblioteca(raiz)
    const { estado, nube } = comunidadDePrueba(Buffer.alloc(0), [publicacion('pub1', 'caja')])
    const app = join(raiz, 'app')
    const c = modelos3dComunidad({ app, biblioteca: b, sloth: '0.5.0', sinApoyo: () => false, nube })
    await c.compartir('caja')
    const [p] = estado.publicadas as { categoria: string; titulo: string; texto: string; adjuntos: { tipo: string; llave: string; modelo?: { id: string; usa?: string[]; vuelta?: boolean } }[] }[]
    assert.equal(p.categoria, 'modelos')
    assert.equal(p.titulo, 'Caja')
    assert.equal(p.texto, 'Caja de prueba.\n\nQué puede hacer: se abre.')
    assert.deepEqual(p.adjuntos.map((a) => [a.tipo, a.llave.split('.')[1]]), [['modelo', 'x-sloth-modelo'], ['imagen', 'webp'], ['video', 'webm']])
    assert.deepEqual([p.adjuntos[0].modelo?.id, p.adjuntos[0].modelo?.usa, p.adjuntos[0].modelo?.vuelta], ['caja', ['engranaje', 'icono-3d'], true])
    // Se apunta dónde, para poner al día esa misma publicación la próxima vez.
    assert.deepEqual(JSON.parse(readFileSync(join(app, 'data', 'modelos3d-compartidos.json'), 'utf8')), { caja: 'nueva' })
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

test('con el modelo para girarlo (.glb) no sube video; la sección dice cuáles tuyos ya están, y uno instalado trae su .glb', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'm3d-comunidad-'))
  try {
    const b = biblioteca(raiz)
    const deOtro = publicacion('pub2', 'cofre')
    deOtro.adjuntos = [{ ...deOtro.adjuntos[0], glb: 'g.glb', glbUrl: 'https://cobro/cofre.glb' }, deOtro.adjuntos[1]]
    const { estado, nube } = comunidadDePrueba(Buffer.alloc(0), [publicacion('nueva', 'caja', { autor: { id: 'yo', nombre: 'Yo' } }), deOtro])
    const c = modelos3dComunidad({ app: join(raiz, 'app'), biblioteca: b, sloth: '0.5.0', sinApoyo: () => false, nube })
    type Publicada = { adjuntos: { tipo: string; llave: string; glb?: string; modelo?: { vuelta?: boolean } }[] }
    await c.compartir('caja', undefined, 'gggggggggggggggggggg.glb')
    const [con] = estado.publicadas as Publicada[]
    assert.deepEqual(con.adjuntos.map((a) => a.tipo), ['modelo', 'imagen'])
    assert.equal(con.adjuntos[0].glb, 'gggggggggggggggggggg.glb')
    assert.equal(con.adjuntos[0].modelo?.vuelta, undefined)
    // Lo que no es la llave de un .glb no cuenta: va con su vuelta, como antes.
    await c.compartir('caja', undefined, '../otro.glb')
    const sin = (estado.publicadas as Publicada[])[1]
    assert.deepEqual(sin.adjuntos.map((a) => a.tipo), ['modelo', 'imagen', 'video'])
    assert.equal(sin.adjuntos[0].glb, undefined)
    // «Compartir todos» no repite la caja: su publicación está en la sección.
    assert.deepEqual((await c.seccion()).compartidos, ['caja'])
    await c.instalar({ publicacion: 'pub2' })
    assert.deepEqual(c.enLaBiblioteca().map((m) => [m.id, m.glb]), [['cofre', 'https://cobro/cofre.glb']])
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})
