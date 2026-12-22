// Que lo que se pide a cada rato no lea de más: los índices de la migración 0045 y el borrado de un comentario, con las
// migraciones reales, y los archivos libres de la comunidad, que salen con una sola lectura de R2.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import worker, { reenviarClaves } from './index.ts'

const EQUIPO = '0f8fad5bd9cb469fa16570867728950e'
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as never

function cobro() {
  const db = new DatabaseSync(':memory:')
  const carpeta = new URL('../migrations/', import.meta.url)
  for (const m of readdirSync(carpeta).sort()) db.exec(readFileSync(new URL(m, carpeta), 'utf8'))
  const pedidas: string[] = []
  type Consulta = { sql: string; bind(...mas: unknown[]): Consulta; all(): Promise<{ results: unknown[] }>; first(): Promise<unknown>; run(): Promise<{ meta: { changes: number } }> }
  const consulta = (sql: string, args: unknown[]): Consulta => ({
    sql,
    bind: (...mas: unknown[]) => consulta(sql, [...args, ...mas]),
    all: async () => (pedidas.push(sql), { results: db.prepare(sql).all(...(args as never[])) }),
    first: async () => (pedidas.push(sql), db.prepare(sql).get(...(args as never[])) ?? null),
    run: async () => (pedidas.push(sql), { meta: { changes: Number(db.prepare(sql).run(...(args as never[])).changes) } })
  })
  const DB = {
    prepare: (sql: string) => consulta(sql, []),
    batch: async (qs: Consulta[]) => {
      const r = []
      for (const q of qs) r.push(/^\s*SELECT/i.test(q.sql) ? { ...(await q.all()), meta: { changes: 0 } } : { results: [], ...(await q.run()) })
      return r
    }
  }
  /** Cómo lee SQLite cada consulta pedida que toca `tabla`. */
  const planes = (tabla: string) =>
    pedidas
      .filter((sql) => new RegExp(`\\b${tabla}\\b`).test(sql))
      .flatMap((sql) => (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...(Array(sql.split('?').length - 1).fill('x') as never[])) as { detail: string }[]).map((p) => p.detail))
      .filter((d) => /^(SCAN|SEARCH|USE)/.test(d))
  /** R2 como el de Cloudflare: da el pedazo que se pide, recortado al archivo, y se queja si empieza fuera. */
  const lecturas: string[] = []
  const archivos = new Map<string, { datos: string; tipo: string; miembro: string; codificado?: string }>()
  const meta = (k: string) => {
    const a = archivos.get(k)
    return a && { size: a.datos.length, httpEtag: '"e"', customMetadata: { miembro: a.miembro }, httpMetadata: { contentType: a.tipo, ...(a.codificado ? { contentEncoding: a.codificado } : {}) } }
  }
  const DESCARGAS = {
    head: async (k: string) => (lecturas.push('head'), meta(k) ?? null),
    get: async (k: string, o?: { range?: { offset: number; length?: number } }) => {
      lecturas.push('get')
      const m = meta(k)
      if (!m) return null
      const r = o?.range
      if (r && r.offset >= m.size) throw new Error('get: The requested range is not satisfiable (10039)')
      const range = r ? { offset: r.offset, length: Math.min(r.length ?? m.size, m.size - r.offset) } : undefined
      const datos = archivos.get(k)!.datos
      return { ...m, range, body: new Response(range ? datos.slice(range.offset, range.offset + range.length) : datos).body }
    }
  }
  const env = { MP_MODO: 'produccion', MONEDA: 'USD', ORIGEN: 'https://cobro.x', ADMIN: 'admin', DB, DESCARGAS }
  const miembro = (id: string) => {
    const clave = `SLOTH-${id[0].toUpperCase().repeat(4)}-AAAA-AAAA-AAAA`
    db.prepare("INSERT INTO licencias (id, clave, email, plan, monto, fundador, estado, creada, modo) VALUES (?, ?, ?, 'cuenta', 0, 0, 'gratis', '2026-11-01', 'produccion')").run(clave, clave, `${id}@x.com`)
    db.prepare('INSERT INTO equipos (clave, equipo, visto) VALUES (?, ?, ?)').run(clave, EQUIPO, '2026-11-19')
    db.prepare("INSERT INTO miembros (id, clave, nombre, creado, visto) VALUES (?, ?, ?, '2026-11-01', '2026-11-19')").run(id, clave, id)
    return { 'x-sloth-clave': clave, 'x-sloth-equipo': EQUIPO }
  }
  const pedir = async (quien: Record<string, string>, ruta: string, cuerpo?: unknown, method = 'POST') =>
    worker.fetch(new Request(`https://cobro.x${ruta}`, cuerpo === undefined ? { headers: quien, method: method === 'HEAD' ? 'HEAD' : 'GET' } : { method, headers: { ...quien, 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) }), env as never, ctx)
  return { db, env, pedidas, planes, lecturas, archivos, miembro, pedir }
}

test('el cron que busca claves sin enviar va por su índice, no por todas las licencias', async () => {
  const c = cobro()
  await reenviarClaves(c.env as never)
  assert.deepEqual(c.planes('licencias'), ['SEARCH licencias USING INDEX licencias_clave_sin_enviar (autorizada>? AND autorizada<?)'])
})

test('la campana lee tus avisos por fecha, sin ordenarlos todos', async () => {
  const c = cobro()
  const ana = c.miembro('ana')
  assert.equal((await c.pedir(ana, '/comunidad/avisos')).status, 200)
  const planes = c.planes('avisos')
  assert.ok(planes.includes('SEARCH a USING INDEX avisos_para_creado (para=?)'), planes.join('\n'))
  assert.ok(planes.includes('SEARCH avisos USING INDEX avisos_para_creado (para=? AND creado<?)'), planes.join('\n'))
  assert.equal(planes.some((p) => /^SCAN|TEMP B-TREE/.test(p)), false, planes.join('\n'))
})

test('borrar un comentario se lleva sus respuestas, me gusta, reportes y avisos, y nada más; sin recorrer las tablas', async () => {
  const c = cobro()
  const [ana, beto, caro] = ['ana', 'beto', 'caro'].map(c.miembro)
  const publicar = async () => ((await (await c.pedir(ana, '/comunidad/publicar', { categoria: 'general', titulo: 'Hola', texto: 'Hola' })).json()) as { id: string }).id
  const [p, otra] = [await publicar(), await publicar()]
  const comentar = async (quien: Record<string, string>, donde: string, responde?: string) =>
    ((await (await c.pedir(quien, `/comunidad/p/${donde}/comentar`, { texto: 'Qué bien', ...(responde ? { responde } : {}) })).json()) as { id: string }).id
  const primero = await comentar(beto, p)
  const respuesta = await comentar(caro, p, primero)
  const suelto = await comentar(caro, p)
  const deOtra = await comentar(beto, otra)
  for (const id of [primero, respuesta, suelto]) {
    assert.equal((await c.pedir(ana, `/comunidad/c/${id}/megusta`, {})).status, 200)
    assert.equal((await c.pedir(ana, `/comunidad/c/${id}/reportar`, { motivo: 'x' })).status, 200)
  }
  c.pedidas.length = 0
  assert.equal((await c.pedir(caro, `/comunidad/c/${primero}/borrar`, {})).status, 403, 'no es suyo')
  assert.equal((await c.pedir(beto, `/comunidad/c/${primero}/borrar`, {})).status, 200)
  const quedan = (sql: string) => c.db.prepare(sql).all().map((f) => Object.values(f)[0]).sort()
  assert.deepEqual(quedan('SELECT id FROM comentarios'), [suelto, deOtra].sort())
  assert.deepEqual(quedan('SELECT comentario FROM likes_comentarios'), [suelto])
  assert.deepEqual(quedan('SELECT objeto FROM reportes'), [suelto])
  assert.deepEqual([...new Set(quedan('SELECT comentario FROM avisos WHERE comentario IS NOT NULL'))], [suelto, deOtra].sort())
  assert.equal(c.db.prepare('SELECT comentarios FROM publicaciones WHERE id = ?').get(p)?.comentarios, 1)
  const planes = ['comentarios', 'avisos', 'reportes', 'likes_comentarios'].flatMap(c.planes)
  assert.equal(planes.some((d) => /^SCAN/.test(d)), false, planes.join('\n'))
})

test('una imagen o un video de la comunidad sale con una sola lectura, entero o por pedazos', async () => {
  const c = cobro()
  const video = 'v'.repeat(20) + '.mp4'
  c.archivos.set(`comunidad/${video}`, { datos: '0123456789', tipo: 'video/mp4', miembro: 'ana' })
  const pedir = async (range?: string, method = 'GET') => {
    c.lecturas.length = 0
    const r = await c.pedir(range ? { range } : {}, `/comunidad/archivo/${video}`, undefined, method)
    return { status: r.status, texto: await r.text(), largo: r.headers.get('content-length'), pedazo: r.headers.get('content-range'), lecturas: c.lecturas.join(' '), cabeceras: r.headers }
  }
  const corto = ({ cabeceras: _, ...r }: Awaited<ReturnType<typeof pedir>>) => r
  const entero = await pedir()
  assert.deepEqual(corto(entero), { status: 200, texto: '0123456789', largo: '10', pedazo: null, lecturas: 'get' })
  assert.equal(entero.cabeceras.get('content-type'), 'video/mp4')
  assert.equal(entero.cabeceras.get('cache-control'), 'public, max-age=31536000, immutable')
  assert.equal(entero.cabeceras.get('x-content-type-options'), 'nosniff')
  assert.equal(entero.cabeceras.get('content-security-policy'), "default-src 'none'; sandbox")
  assert.equal(entero.cabeceras.get('accept-ranges'), 'bytes')
  assert.equal(entero.cabeceras.get('etag'), '"e"')
  assert.deepEqual(corto(await pedir('bytes=0-')), { status: 206, texto: '0123456789', largo: '10', pedazo: 'bytes 0-9/10', lecturas: 'get' })
  assert.deepEqual(corto(await pedir('bytes=2-4')), { status: 206, texto: '234', largo: '3', pedazo: 'bytes 2-4/10', lecturas: 'get' })
  assert.deepEqual(corto(await pedir('bytes=8-99')), { status: 206, texto: '89', largo: '2', pedazo: 'bytes 8-9/10', lecturas: 'get' })
  // Lo raro, como siempre: primero cuánto mide. El final del archivo, y uno que empieza fuera (va entero).
  assert.deepEqual(corto(await pedir('bytes=-3')), { status: 206, texto: '789', largo: '3', pedazo: 'bytes 7-9/10', lecturas: 'head get' })
  assert.deepEqual(corto(await pedir('bytes=50-')), { status: 200, texto: '0123456789', largo: '10', pedazo: null, lecturas: 'get head get' })
  assert.deepEqual(corto(await pedir('bytes=0-1,4-5')), { status: 200, texto: '0123456789', largo: '10', pedazo: null, lecturas: 'head get' })
  // Solo las cabeceras: no abre el archivo.
  assert.deepEqual(corto(await pedir(undefined, 'HEAD')), { status: 200, texto: '', largo: '10', pedazo: null, lecturas: 'head' })
  assert.equal((await c.pedir({}, `/comunidad/archivo/${'n'.repeat(20)}.png`)).status, 404)
})

test('el modelo 3D de una publicación sale comprimido y libre; un paquete y el hilo de una prueba siguen pidiendo permiso antes', async () => {
  const c = cobro()
  const [ana, caro] = ['ana', 'caro'].map(c.miembro)
  const poner = (ext: string, codificado?: string) => (c.archivos.set(`comunidad/${ext[0].repeat(20)}.${ext}`, { datos: 'abc', tipo: 'application/x', miembro: 'ana', codificado }), `/comunidad/archivo/${ext[0].repeat(20)}.${ext}`)
  const glb = await c.pedir({}, poner('glb', 'gzip'))
  assert.deepEqual([glb.status, glb.headers.get('content-encoding'), glb.headers.get('access-control-allow-origin')], [200, 'gzip', '*'])
  for (const [ext, sinPermiso] of [['estilo', 402], ['modelo', 402], ['hilo', 404]] as const) {
    const ruta = poner(ext)
    assert.equal((await c.pedir({}, ruta)).status, 401, `${ext} sin cuenta`)
    c.lecturas.length = 0
    assert.equal((await c.pedir(caro, ruta)).status, sinPermiso, `${ext} de otra persona`)
    assert.deepEqual(c.lecturas, ['head'], 'sin permiso no se abre')
    const suyo = await c.pedir(ana, ruta)
    assert.deepEqual([suyo.status, suyo.headers.get('cache-control')], [200, 'private, no-store'])
  }
})

test('quién pide se sabe en un viaje a la base, y los rechazos siguen en su orden', async (t) => {
  const c = cobro()
  const anterior = globalThis.fetch
  globalThis.fetch = (async () => new Response('{}')) as typeof fetch
  t.after(() => void (globalThis.fetch = anterior))
  const ana = c.miembro('ana')
  const entrar = async (quien: Record<string, string>) => {
    const r = await c.pedir(quien, '/comunidad')
    return { status: r.status, json: (await r.json()) as { yo?: { id: string }; error?: string } }
  }
  assert.equal((await entrar(ana)).json.yo?.id, 'ana')
  // Sin cuenta, con una clave que no existe, o con la suya en otra computadora: no entra.
  assert.equal((await entrar({})).status, 401)
  assert.equal((await entrar({ ...ana, 'x-sloth-clave': 'SLOTH-ZZZZ-ZZZZ-ZZZZ-ZZZZ' })).status, 401)
  assert.equal((await entrar({ ...ana, 'x-sloth-equipo': 'f'.repeat(32) })).status, 401)
  // Otra clave de su mismo correo es la misma persona; una cuenta nueva se vuelve miembro al entrar.
  const cuenta = (clave: string, email: string, equipo = EQUIPO) => {
    c.db.prepare("INSERT INTO licencias (id, clave, email, plan, monto, fundador, estado, creada, modo) VALUES (?, ?, ?, 'cuenta', 0, 0, 'gratis', '2026-11-02', 'produccion')").run(clave, clave, email)
    c.db.prepare('INSERT INTO equipos (clave, equipo, visto) VALUES (?, ?, ?)').run(clave, equipo, '2026-11-19')
    return { 'x-sloth-clave': clave, 'x-sloth-equipo': equipo }
  }
  assert.equal((await entrar(cuenta('SLOTH-AAAA-BBBB-AAAA-BBBB', 'ana@x.com'))).json.yo?.id, 'ana')
  const nueva = cuenta('SLOTH-DDDD-DDDD-DDDD-DDDD', 'dani@x.com')
  const id = (await entrar(nueva)).json.yo?.id
  assert.ok(id && id !== 'ana')
  assert.equal((await entrar(nueva)).json.yo?.id, id)
  // Una computadora inventada queda vigilada y no crea miembro; una cuenta vetada lo oye antes que nada.
  const antes = c.db.prepare('SELECT COUNT(*) AS n FROM miembros').get()?.n
  const inventada = cuenta('SLOTH-EEEE-EEEE-EEEE-EEEE', 'eva@x.com', 'equipo-inventado-001')
  assert.match((await entrar(inventada)).json.error ?? '', /no viene de la app/)
  c.db.prepare("UPDATE licencias SET estado = 'vetada' WHERE email = 'eva@x.com'").run()
  const vetada = await entrar(inventada)
  assert.equal(vetada.status, 403)
  assert.doesNotMatch(vetada.json.error ?? '', /no viene de la app/)
  assert.equal(c.db.prepare('SELECT COUNT(*) AS n FROM miembros').get()?.n, antes)
  // El creador, con su llave y sin licencia.
  assert.equal((await entrar({ authorization: 'Bearer admin' })).status, 200)
  assert.equal((await entrar({ authorization: 'Bearer otra' })).status, 401)
})
