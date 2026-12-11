import assert from 'node:assert/strict'
import test from 'node:test'
import type { Env } from './index.ts'
import { MAX_LETRAS, datosDe, errorDe, estadoVoz, idDe, juntas, laDeMasSaldo, llavesDe, mensajeDe, pedidoTts, vigilarVoz } from './voz.ts'

test('la Administrador de antes ve todas las llaves como una sola cuenta', () => {
  const r = (datos: Record<string, unknown>, status = 200) => ({ status, datos })
  const j = juntas([
    { saldo: r({ balance: 3_000_000, users: 0, daily_limit: null }), usuarios: r({ users: [], total: 0, per_page: 100 }), uso: r({ items: [{ credits: 1 }] }) },
    { saldo: r({ balance: 499_954, users: 1 }), usuarios: r({ users: [{ external_id: 'creador' }], total: 1 }), uso: r({ items: [{ credits: 2 }] }) },
    { saldo: r({ error: 'x' }, 401), usuarios: r({}, 401), uso: r({}, 401) }
  ])
  assert.deepEqual(j.saldo, { status: 200, datos: { balance: 3_499_954, users: 1, daily_limit: null } })
  assert.deepEqual(j.usuarios?.datos, { users: [{ external_id: 'creador' }], total: 1, per_page: 100 })
  assert.deepEqual(j.uso?.datos.items, [{ credits: 1 }, { credits: 2 }])
  assert.equal(juntas([{ saldo: r({ error: 'no' }, 401), usuarios: r({}, 401), uso: r({}, 401) }]).saldo?.status, 401)
  assert.deepEqual(juntas([]), {})
})

test('las llaves del socio se leen de cada VOICES_PK_LIVE_n, en orden, sin vacías ni repetidas', async () => {
  const env = { VOICES_PK_LIVE_10: 'pk_live_diez', VOICES_PK_LIVE_2: 'pk_live_dos', VOICES_PK_LIVE: ' pk_live_uno ', VOICES_PK_LIVE_3: '', VOICES_PK_LIVE_4: 'pk_live_dos', OTRA: 'pk_live_x', VOICES_PK_LIVE_X: 'pk_live_y' } as unknown as Env
  const llaves = await llavesDe(env)
  assert.deepEqual(
    llaves.map((l) => [l.nombre, l.valor, l.fin]),
    [
      ['VOICES_PK_LIVE', 'pk_live_uno', '_uno'],
      ['VOICES_PK_LIVE_2', 'pk_live_dos', '_dos'],
      ['VOICES_PK_LIVE_10', 'pk_live_diez', 'diez']
    ]
  )
  // El id es de la llave, no del secreto: la misma llave con otro nombre es la misma cuenta.
  assert.equal(llaves[1].id, await idDe('pk_live_dos'))
  assert.match(llaves[0].id, /^[0-9a-f]{12}$/)
  assert.ok(!llaves[0].id.includes('uno'))
  assert.deepEqual(await llavesDe({} as Env), [])
})

test('los nuevos y los que se mudan van a la llave con más saldo, nunca a una vacía', async () => {
  const [a, b, c] = await llavesDe({ VOICES_PK_LIVE: 'pk_live_a', VOICES_PK_LIVE_2: 'pk_live_b', VOICES_PK_LIVE_3: 'pk_live_c' } as unknown as Env)
  const saldo = (balance: unknown, status = 200) => ({ status, datos: { balance } })
  assert.equal(laDeMasSaldo([{ llave: a, r: saldo(500_000) }, { llave: b, r: saldo(3_000_000) }, { llave: c, r: saldo(10) }]), b)
  // Una que no se pudo leer no cuenta, aunque diga mucho.
  assert.equal(laDeMasSaldo([{ llave: a, r: saldo(5) }, { llave: b, r: saldo(9_000_000, 401) }]), a)
  assert.equal(laDeMasSaldo([{ llave: a, r: saldo(0) }, { llave: b, r: saldo('mucho') }]), undefined)
  assert.equal(laDeMasSaldo([]), undefined)
})

test('a Voices Cloning solo va un trozo con texto, voz y una velocidad que acepta', () => {
  assert.deepEqual(pedidoTts({ text: '  Hola.  ', voice_id: 'v1' }), { text: 'Hola.', voice_id: 'v1' })
  assert.deepEqual(pedidoTts({ text: 'Hola.', voice_id: 'v1', speed: 1.2 }), { text: 'Hola.', voice_id: 'v1', speed: 1.2 })
  // Lo que llega de más no pasa.
  assert.deepEqual(pedidoTts({ text: 'Hola.', voice_id: 'v1', external_id: 'otro' }), { text: 'Hola.', voice_id: 'v1' })
  assert.throws(() => pedidoTts({ text: '', voice_id: 'v1' }), /Falta el texto/)
  assert.throws(() => pedidoTts({ text: 'x'.repeat(MAX_LETRAS + 1), voice_id: 'v1' }), /5000 por llamada/)
  assert.throws(() => pedidoTts({ text: 'Hola.' }), /Falta la voz/)
  assert.throws(() => pedidoTts({ text: 'Hola.', voice_id: 'v1', speed: 2 }), /0.5 a 1.5/)
})

test('cada error de las voces se dice en español y con qué hacer', () => {
  const de = (status: number, code?: string, espera?: string) => mensajeDe({ status, datos: code ? { code, error: 'x' } : {}, espera })
  assert.match(de(402, 'insufficient_credits'), /acabaron los créditos/)
  assert.match(de(402, 'partner_balance_empty'), /se acabó su saldo/)
  assert.match(de(402, 'partner_daily_limit'), /medianoche, hora de Lima/)
  assert.match(de(429, 'queue_full', '12'), /en 12 segundos/)
  assert.match(de(504), /no se cobró/)
  assert.match(de(401), /no aceptaron su llave/)
  assert.match(de(403), /suspendido/)
  // Un 5xx suyo es que están caídas, sin cobrar; lo que dijeron va en `detalle`, no en el mensaje.
  assert.match(de(500), /están caídas ahora.*no se cobró/)
  assert.match(mensajeDe({ status: 520, datos: { texto: 'error code: 520' } }), /están caídas ahora/)
  // Lo suyo va en el mensaje aunque no lo llame `error`.
  assert.match(mensajeDe({ status: 409, datos: { message: 'Voice busy' } }), /respondieron 409: Voice busy/)
  // Una voz clonada con la que no puede hablar (502) pide clonarla otra vez; otra voz, o sin conexión, no.
  assert.match(mensajeDe({ status: 502, datos: {} }, 'clone_2746891'), /clónala otra vez/)
  assert.match(mensajeDe({ status: 502, datos: {} }, 'elevenlabs_abc'), /están caídas ahora/)
  assert.match(mensajeDe({ status: 502, datos: { code: 'sin_conexion' } }, 'clone_1'), /No hubo conexión/)
})

test('de un fallo se guarda lo que respondió Voices Cloning, aunque no traiga `error` o no sea JSON', () => {
  assert.deepEqual(datosDe('{"error":"x","code":"y"}'), { error: 'x', code: 'y' })
  assert.deepEqual(datosDe('[1]'), { valor: [1] })
  assert.deepEqual(datosDe('<html>502 Bad Gateway</html>'), { texto: '<html>502 Bad Gateway</html>' })
  assert.equal(errorDe({ error: 'Saldo insuficiente', code: 'insufficient_credits' }), 'Saldo insuficiente')
  assert.equal(errorDe({ detail: 'voice not ready' }), 'voice not ready')
  assert.equal(errorDe({}), '{}')
  assert.equal(errorDe({ texto: 'Bad Gateway' }), '{"texto":"Bad Gateway"}')
  assert.equal(errorDe({ texto: 'x'.repeat(900) }).length, 500)
})

/** El cobro con una base de verdad (SQLite con las migraciones), R2 en memoria y la llave del creador `admin`. */
async function cobro() {
  const { DatabaseSync } = await import('node:sqlite')
  const { readdirSync, readFileSync } = await import('node:fs')
  const { default: worker } = await import('./index.ts')
  const db = new DatabaseSync(':memory:')
  const carpeta = new URL('../migrations/', import.meta.url)
  for (const m of readdirSync(carpeta).sort()) db.exec(readFileSync(new URL(m, carpeta), 'utf8'))
  const consulta = (sql: string, args: unknown[]) => ({
    bind: (...mas: unknown[]) => consulta(sql, [...args, ...mas]),
    all: async () => ({ results: db.prepare(sql).all(...(args as never[])) }),
    first: async () => db.prepare(sql).get(...(args as never[])) ?? null,
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...(args as never[])).changes) } })
  })
  const r2 = new Map<string, string>()
  const DESCARGAS = {
    get: async () => null,
    put: async (k: string, v: string, o?: { onlyIf?: { etagDoesNotMatch?: string } }) => (o?.onlyIf && r2.has(k) ? null : (r2.set(k, v), {}))
  }
  const env = {
    DB: { prepare: (sql: string) => consulta(sql, []) },
    DESCARGAS,
    ADMIN: 'admin',
    VOICES_PK_LIVE: 'pk_live_a',
    MP_MODO: 'prueba',
    CORREO_DE: 'Sloth <a@x.com>',
    CORREO_RESPUESTA: 'soporte@x.com',
    RESEND_API_KEY: 're_x'
  }
  // Lo que se deja para después de responder (el registro) se espera con `pendiente`.
  const pendientes: Promise<unknown>[] = []
  const ctx = { waitUntil: (p: Promise<unknown>) => void pendientes.push(p), passThroughOnException: () => {} } as never
  return { db, env, ctx, worker, pendiente: () => Promise.all(pendientes) }
}

test('una voz clonada que da 502 dice que la clones otra vez, y el registro guarda lo que respondió', async () => {
  const { db, env, ctx, worker, pendiente } = await cobro()
  const antes = globalThis.fetch
  globalThis.fetch = (async (url: string) => {
    const u = String(url)
    if (u.endsWith('/api/partner/v1/users/creador')) return new Response('{"credits":100}')
    if (u.endsWith('/api/v1/tts')) return new Response('<html>502 Bad Gateway</html>', { status: 502 })
    return new Response('{"error":"no"}', { status: 404 })
  }) as typeof fetch
  try {
    const r = await worker.fetch(
      new Request('https://cobro.x/voz/tts', { method: 'POST', headers: { authorization: 'Bearer admin', 'content-type': 'application/json' }, body: JSON.stringify({ text: 'Hola.', voice_id: 'clone_1' }) }),
      env as never,
      ctx
    )
    assert.equal(r.status, 502)
    assert.match(((await r.json()) as { error: string }).error, /clónala otra vez/)
    await pendiente()
    const fila = db.prepare("SELECT voz, status, error FROM voz_registro WHERE accion = 'tts'").get()
    assert.deepEqual({ ...fila }, { voz: 'clone_1', status: 502, error: '{"texto":"<html>502 Bad Gateway</html>"}' })
  } finally {
    globalThis.fetch = antes
  }
})

test('las voces se dan por caídas con 5 fallos y casi nada bueno, y por vueltas cuando sale más de lo que falla', () => {
  assert.equal(estadoVoz(12, 0), 'caida')
  assert.equal(estadoVoz(8, 2), 'caida')
  assert.equal(estadoVoz(4, 0), undefined) // poco para saber
  assert.equal(estadoVoz(4, 1), undefined) // a medias: sigue como estaba
  assert.equal(estadoVoz(9, 3), undefined)
  assert.equal(estadoVoz(1, 1), 'bien')
  assert.equal(estadoVoz(0, 0), undefined)
})

test('al caerse las voces le llega un correo al creador, una sola vez, y otro cuando vuelven', async () => {
  const { db, env } = await cobro()
  const r2 = new Map<string, string>()
  const DESCARGAS = {
    get: async (k: string) => (r2.has(k) ? { json: async () => JSON.parse(r2.get(k)!) } : null),
    put: async (k: string, v: string) => void r2.set(k, v),
    delete: async (k: string) => void r2.delete(k)
  }
  const e = { ...env, DESCARGAS } as unknown as Env
  const correos: { para: string; asunto: string; texto: string }[] = []
  const antes = globalThis.fetch
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    const c = JSON.parse(String(init.body))
    correos.push({ para: c.to[0], asunto: c.subject, texto: c.text })
    return new Response('{}')
  }) as typeof fetch
  const t0 = Date.parse('2026-12-10T04:00:00Z')
  const fila = (min: number, externo: string, voz: string, status: number, error: string | null = null) =>
    db
      .prepare("INSERT INTO voz_registro (cuando, externo, accion, llave, voz, status, error, ms) VALUES (?, ?, 'tts', 'k', ?, ?, ?, 100)")
      .run(new Date(t0 + min * 60_000).toISOString(), externo, voz, status, error)
  try {
    // Una voz clonada rota y una tarea que tarda (504) no son caída.
    for (let i = 0; i < 6; i++) fila(i, 'ana', 'clone_1', 502)
    fila(1, 'ana', 'edge_x', 504)
    await vigilarVoz(e, t0 + 10 * 60_000)
    assert.equal(correos.length, 0)
    // Cinco fallos del proveedor, de dos personas, y nada bueno: caída.
    for (let i = 0; i < 5; i++) fila(10 + i, i % 2 ? 'beto' : 'caro', 'elevenlabs_a', 502, '{"texto":"error code: 502"}')
    await vigilarVoz(e, t0 + 20 * 60_000)
    await vigilarVoz(e, t0 + 30 * 60_000) // sigue caída: no se repite
    assert.equal(correos.length, 1)
    assert.deepEqual([correos[0].para, correos[0].asunto], ['soporte@x.com', 'Las voces de Sloth están caídas'])
    assert.match(correos[0].texto, /fallaron 5 de 5 voces, a 2 personas/)
    assert.match(correos[0].texto, /error code: 502/)
    // Vuelven a salir: el segundo correo, con cuánto duró.
    fila(150, 'beto', 'elevenlabs_a', 200)
    fila(151, 'caro', 'elevenlabs_a', 200)
    await vigilarVoz(e, t0 + 160 * 60_000)
    await vigilarVoz(e, t0 + 170 * 60_000)
    assert.equal(correos.length, 2)
    assert.equal(correos[1].asunto, 'Las voces de Sloth volvieron')
    assert.match(correos[1].texto, /unas 3 horas/)
    assert.match(correos[1].texto, /fallaron 5 voces a 2 personas/)
    assert.equal(r2.size, 0)
  } finally {
    globalThis.fetch = antes
  }
})

test('un regalo de créditos da una cuenta gratis a quien no tiene, suma una sola vez por motivo y manda su clave', async () => {
  const { db, env, ctx, worker } = await cobro()
  const sumas: number[] = []
  const correos: { to: string[]; subject: string; text: string }[] = []
  const antes = globalThis.fetch
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const u = String(url)
    if (u.includes('resend')) return correos.push(JSON.parse(String(init?.body))), new Response('{"id":"1"}')
    if (u.endsWith('/balance')) return new Response('{"balance":1000000}')
    if (u.endsWith('/credits')) return sumas.push(JSON.parse(String(init?.body)).amount), new Response('{"credits":1}')
    if (init?.method === 'POST') return sumas.push(JSON.parse(String(init?.body)).credits), new Response('{}', { status: 201 })
    return new Response('{"error":"no"}', { status: 404 })
  }) as typeof fetch
  try {
    const regalar = (email: string) =>
      worker
        .fetch(
          new Request('https://cobro.x/voz/admin/regalo', {
            method: 'POST',
            headers: { authorization: 'Bearer admin', 'content-type': 'application/json' },
            body: JSON.stringify({ email, creditos: 50000, motivo: 'testers', asunto: 'Perdon', parrafos: ['Hola', 'Tu clave: {clave}'] })
          }),
          env as never,
          ctx
        )
        .then(async (r) => ({ status: r.status, ...((await r.json()) as { clave: string; sumado: boolean; yaTenia: boolean; enviado: boolean }) }))
    const r = await regalar('Nuevo@x.com')
    assert.equal(r.status, 200)
    assert.deepEqual([r.sumado, r.yaTenia, r.enviado], [true, false, true])
    const fila = db.prepare("SELECT plan, estado, fundador FROM licencias WHERE email = 'nuevo@x.com'").get()
    assert.deepEqual({ ...fila }, { plan: 'cuenta', estado: 'gratis', fundador: 0 })
    assert.match(correos[0].text, new RegExp(`Tu clave: ${r.clave}`))
    // Otra vez con el mismo motivo: no suma, no crea otra cuenta y el correo va con la misma clave.
    const otra = await regalar('nuevo@x.com')
    assert.deepEqual([otra.sumado, otra.yaTenia, otra.clave], [false, true, r.clave])
    assert.deepEqual(sumas, [50000])
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM licencias').get() as { n: number }).n, 1)
  } finally {
    globalThis.fetch = antes
  }
})
