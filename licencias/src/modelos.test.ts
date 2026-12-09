// Los modelos 3D de la comunidad en el cobro (ADR 0031), de punta a punta: con las migraciones reales, D1 sobre SQLite y
// R2 de mentira, como los pide la app. Y lo que cuenta el almacenamiento (`almacen.ts`).
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import type { AvisoComunidad, PublicacionComunidad } from '../../shared/types.ts'
import { grupoDe, porGrupo } from './almacen.ts'
import { juntarPaquetes } from '../../shared/paquetes.ts'
import { PAQUETES_DE_UNA } from './comunidad.ts'
import worker from './index.ts'

const EQUIPO = '0f8fad5bd9cb469fa16570867728950e'
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as never

function cobro() {
  const db = new DatabaseSync(':memory:')
  const carpeta = new URL('../migrations/', import.meta.url)
  for (const m of readdirSync(carpeta).sort()) db.exec(readFileSync(new URL(m, carpeta), 'utf8'))
  /** Cuántas filas se leen: lo que cobra D1. */
  let leidas = 0
  type Consulta = { sql: string; bind(...mas: unknown[]): Consulta; all(): Promise<{ results: unknown[] }>; first(): Promise<unknown>; run(): Promise<{ meta: { changes: number } }> }
  const consulta = (sql: string, args: unknown[]): Consulta => ({
    sql,
    bind: (...mas: unknown[]) => consulta(sql, [...args, ...mas]),
    all: async () => {
      const results = db.prepare(sql).all(...(args as never[]))
      leidas += results.length
      return { results }
    },
    first: async () => db.prepare(sql).get(...(args as never[])) ?? null,
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...(args as never[])).changes) } })
  })
  const DB = {
    prepare: (sql: string) => consulta(sql, []),
    batch: async (qs: Consulta[]) => {
      const r = []
      for (const q of qs) r.push(/^\s*SELECT/i.test(q.sql) ? { ...(await q.all()), meta: { changes: 0 } } : { results: [], ...(await q.run()) })
      return r
    }
  }
  /** R2: cada archivo con quién lo subió y lo que trae. */
  const archivos = new Map<string, { miembro: string; datos: string }>()
  const DESCARGAS = {
    head: async (k: string) => (archivos.has(k) ? { size: archivos.get(k)!.datos.length, customMetadata: { miembro: archivos.get(k)!.miembro }, httpMetadata: {} } : null),
    get: async (k: string) => {
      const a = archivos.get(k)
      return a ? { size: a.datos.length, body: a.datos, httpEtag: '"e"', customMetadata: { miembro: a.miembro }, httpMetadata: {}, writeHttpMetadata() {}, arrayBuffer: async () => new TextEncoder().encode(a.datos).buffer } : null
    },
    delete: async (ks: string[]) => ks.forEach((k) => archivos.delete(k)),
    list: async () => ({ objects: [...archivos].map(([key, a]) => ({ key, size: a.datos.length })), truncated: false })
  }
  const env = { MP_MODO: 'produccion', MONEDA: 'USD', ORIGEN: 'https://cobro.x', ADMIN: 'admin', DB, DESCARGAS }
  const miembro = (id: string) => {
    const clave = `SLOTH-${id[0].toUpperCase().repeat(4)}-AAAA-AAAA-AAAA`
    db.prepare("INSERT INTO licencias (id, clave, email, plan, monto, fundador, estado, creada, modo) VALUES (?, ?, ?, 'cuenta', 0, 0, 'gratis', '2026-11-01', 'produccion')").run(clave, clave, `${id}@x.com`)
    db.prepare('INSERT INTO equipos (clave, equipo, visto) VALUES (?, ?, ?)').run(clave, EQUIPO, '2026-11-19')
    db.prepare("INSERT INTO miembros (id, clave, nombre, creado, visto) VALUES (?, ?, ?, '2026-11-01', '2026-11-19')").run(id, clave, id)
    return { 'x-sloth-clave': clave, 'x-sloth-equipo': EQUIPO }
  }
  const creador = { authorization: 'Bearer admin' }
  const pedir = async <T>(quien: Record<string, string>, ruta: string, cuerpo?: unknown): Promise<{ status: number; json: T; bytes: Uint8Array }> => {
    const r = await worker.fetch(
      new Request(`https://cobro.x${ruta}`, cuerpo === undefined ? { headers: quien } : { method: 'POST', headers: { ...quien, 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) }),
      env as never,
      ctx
    )
    const bytes = new Uint8Array(await r.arrayBuffer())
    let json = {} as T
    try {
      json = JSON.parse(new TextDecoder().decode(bytes)) as T
    } catch {
      // No es JSON: los paquetes juntos.
    }
    return { status: r.status, json, bytes }
  }
  /** Un modelo con sus archivos (paquete, foto y vuelta) subidos por `de`. */
  const modelo = (n: string, de: string) => {
    const llave = (ext: string) => `${n.repeat(20).slice(0, 20)}.${ext}`
    archivos.set(`comunidad/${llave('modelo')}`, { miembro: de, datos: `paquete-${n}` })
    for (const ext of ['webp', 'webm']) archivos.set(`comunidad/${llave(ext)}`, { miembro: de, datos: 'x' })
    return [
      { tipo: 'modelo', llave: llave('modelo'), nombre: `Caja ${n}`, modelo: { id: `caja-${n}`, descripcion: 'Una caja.', hace: ['se abre'], etiquetas: ['caja'], exporta: ['Caja'], usa: ['icono-3d'], vuelta: true } },
      { tipo: 'imagen', llave: llave('webp') },
      { tipo: 'video', llave: llave('webm'), poster: llave('webp') }
    ]
  }
  return { db, archivos, miembro, creador, pedir, modelo, leidas: () => leidas }
}

type Seccion = { publicaciones: PublicacionComunidad[]; apoya: boolean }

test('un modelo de alguien espera al creador; aprobado, lo ve toda la comunidad y su paquete es de quien apoya', async () => {
  const c = cobro()
  // El creador ya entró alguna vez a la comunidad (así tiene dónde recibir avisos).
  await c.pedir(c.creador, '/comunidad/modelos')
  const ana = c.miembro('ana')
  const caro = c.miembro('caro')
  const publicado = await c.pedir<PublicacionComunidad>(ana, '/comunidad/publicar', { categoria: 'modelos', titulo: 'Caja', texto: 'Una caja.', adjuntos: c.modelo('a', 'ana') })
  assert.equal(publicado.status, 200)
  assert.equal(publicado.json.porAprobar, true)
  const seccion = async (quien: Record<string, string>) => (await c.pedir<Seccion>(quien, '/comunidad/modelos')).json
  assert.deepEqual((await seccion(caro)).publicaciones, [], 'en revisión, nadie más lo ve')
  assert.deepEqual((await seccion(ana)).publicaciones.map((p) => [p.id, p.porAprobar]), [[publicado.json.id, true]], 'su autor sí')
  assert.equal((await seccion(caro)).apoya, false)
  // Le llega el aviso al creador, que dice que es un modelo.
  const avisos = (await c.pedir<{ avisos: AvisoComunidad[] }>(c.creador, '/comunidad/avisos')).json.avisos
  assert.deepEqual(avisos.map((a) => [a.tipo, a.texto]), [['estilo', 'modelo']])

  // Aprobado: ya lo ve toda la comunidad (lo guardado para todos se vuelve a armar), con su ficha y sus archivos.
  assert.equal((await c.pedir(c.creador, `/comunidad/p/${publicado.json.id}`, { aprobada: true })).status, 200)
  const vista = (await seccion(caro)).publicaciones
  assert.deepEqual(vista.map((p) => [p.titulo, p.autor.id, p.porAprobar]), [['Caja', 'ana', undefined]])
  assert.deepEqual(vista[0].adjuntos.find((a) => a.tipo === 'modelo')?.modelo?.usa, ['icono-3d'])
  const aviso = (await c.pedir<{ avisos: AvisoComunidad[] }>(ana, '/comunidad/avisos')).json.avisos.find((a) => a.tipo === 'aprobado')
  assert.equal(aviso?.texto, 'modelo')

  // El paquete: quien no apoya no lo baja, ni solo ni junto con otros; el creador sí.
  assert.equal((await c.pedir(caro, '/comunidad/archivo/aaaaaaaaaaaaaaaaaaaa.modelo')).status, 402)
  assert.equal((await c.pedir(caro, '/comunidad/modelos/paquetes', { llaves: ['aaaaaaaaaaaaaaaaaaaa.modelo'] })).status, 402)
  const juntos = await c.pedir(c.creador, '/comunidad/modelos/paquetes', { llaves: ['aaaaaaaaaaaaaaaaaaaa.modelo', 'zzzzzzzzzzzzzzzzzzzz.modelo', '../x.modelo', 'aaaaaaaaaaaaaaaaaaaa.webp'] })
  assert.equal(juntos.status, 200)
  const largo = new DataView(juntos.bytes.buffer).getUint32(0)
  const cabeza = JSON.parse(new TextDecoder().decode(juntos.bytes.subarray(4, 4 + largo)))
  assert.deepEqual(cabeza, [{ llave: 'aaaaaaaaaaaaaaaaaaaa.modelo', bytes: 9 }], 'solo los paquetes de modelos que existen')
  assert.equal(new TextDecoder().decode(juntos.bytes.subarray(4 + largo)), 'paquete-a')
})

test('la sección Modelos 3D se arma una vez para todos: otra visita no vuelve a leer la tabla', async () => {
  const c = cobro()
  const ana = c.miembro('ana')
  for (const n of 'abcdef') {
    const p = await c.pedir<PublicacionComunidad>(ana, '/comunidad/publicar', { categoria: 'modelos', titulo: `Caja ${n}`, texto: '', adjuntos: c.modelo(n, 'ana') })
    await c.pedir(c.creador, `/comunidad/p/${p.json.id}`, { aprobada: true })
  }
  const caro = c.miembro('caro')
  const dani = c.miembro('dani')
  await c.pedir(caro, '/comunidad/modelos')
  const antes = c.leidas()
  const r = await c.pedir<Seccion>(dani, '/comunidad/modelos')
  assert.equal(r.json.publicaciones.length, 6)
  assert.ok(c.leidas() - antes < 6, `leyó ${c.leidas() - antes} filas`)
})

test('el almacenamiento, por tipo, del que más ocupa al que menos', () => {
  assert.equal(grupoDe('comunidad/aaaaaaaaaaaaaaaaaaaa.modelo'), 'Modelos 3D')
  assert.equal(grupoDe('comunidad/aaaaaaaaaaaaaaaaaaaa.mp4'), 'Videos de la comunidad')
  assert.equal(grupoDe('respaldos/abc/def'), 'Respaldos (tu Fábrica en otra computadora)')
  assert.equal(grupoDe('LaFabrica-Setup-0.5.0.exe'), 'Instaladores de La Fábrica')
  assert.equal(grupoDe('voz-mensual.json'), 'Otros')
  assert.deepEqual(
    porGrupo([
      { key: 'comunidad/a.modelo', size: 10 },
      { key: 'comunidad/b.mp4', size: 500 },
      { key: 'comunidad/c.modelo', size: 30 }
    ]),
    [
      { nombre: 'Videos de la comunidad', objetos: 1, bytes: 500 },
      { nombre: 'Modelos 3D', objetos: 2, bytes: 40 }
    ]
  )
  assert.equal(PAQUETES_DE_UNA <= 45, true, 'caben en las 50 subpeticiones del plan gratis')
  assert.deepEqual([...juntarPaquetes([])], [0, 0, 0, 2, 91, 93])
})
