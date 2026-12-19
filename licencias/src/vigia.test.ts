// La vigía del lado del cobro (`vigia.ts`), de punta a punta con las migraciones reales: solo una cuenta activa avisa,
// lo que llega se limpia y se corta, la computadora se guarda resumida, cada una tiene su tope del día y solo el creador
// lee el resumen.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'
import type { SenalDeClientes } from '../../shared/vigia.ts'
import worker, { type Env } from './index.ts'
import { AL_DIA, GRUPOS, GUARDAR, VENTANA, olvidarSenales } from './vigia.ts'

const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as never
const DIA = 864e5
const ANA = 'SLOTH-GGGG-GGGG-GGGG-GGGG'
const BETO = 'SLOTH-HHHH-HHHH-HHHH-HHHH'
const VENCIDA = 'SLOTH-JJJJ-JJJJ-JJJJ-JJJJ'
const EQUIPO_ANA = '0f8fad5bd9cb469fa16570867728950e'
const EQUIPO_BETO = '1f8fad5bd9cb469fa16570867728950e'
const CREADOR = { authorization: 'Bearer llave-del-creador' }
const SENAL = { servicio: 'flow', paso: 'descargar', etiqueta: 'button.download-button', mensaje: 'Timeout 30000ms exceeded', version: '0.5.2', so: 'win32' }

function cobro(t: { after(fn: () => void): void }) {
  const db = new DatabaseSync(':memory:')
  const carpeta = new URL('../migrations/', import.meta.url)
  for (const m of readdirSync(carpeta).sort()) db.exec(readFileSync(new URL(m, carpeta), 'utf8'))
  t.after(() => db.close())
  const consulta = (sql: string, args: unknown[]) => ({
    bind: (...mas: unknown[]) => consulta(sql, [...args, ...mas]),
    all: async () => ({ results: db.prepare(sql).all(...(args as never[])) }),
    first: async () => db.prepare(sql).get(...(args as never[])) ?? null,
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...(args as never[])).changes) } })
  })
  const fila = (clave: string, equipo: string, estado: string, pagadoHasta: string | null) => {
    db.prepare("INSERT INTO licencias (id, clave, email, plan, monto, fundador, estado, pagado_hasta, creada, modo) VALUES (?, ?, ?, 'cuenta', 0, 0, ?, ?, '2026-11-01', 'produccion')").run(clave, clave, `${clave}@x.com`, estado, pagadoHasta)
    db.prepare('INSERT INTO equipos (clave, equipo, visto) VALUES (?, ?, ?)').run(clave, equipo, '2026-12-01')
  }
  fila(ANA, EQUIPO_ANA, 'gratis', null)
  fila(BETO, EQUIPO_BETO, 'gratis', null)
  fila(VENCIDA, EQUIPO_ANA, 'cancelled', '2026-01-01')
  const env = { MP_MODO: 'produccion', MONEDA: 'USD', ORIGEN: 'https://cobro.x', ADMIN: 'llave-del-creador', DB: { prepare: (sql: string) => consulta(sql, []) } } as unknown as Env
  const pedir = (ruta: string, quien: Record<string, string>, cuerpo?: unknown) =>
    worker.fetch(
      new Request(`https://cobro.x${ruta}`, cuerpo === undefined ? { headers: quien } : { method: 'POST', headers: { ...quien, 'content-type': 'application/json' }, body: typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo) }),
      env,
      ctx
    )
  const avisar = (quien: Record<string, string>, cuerpo: unknown = SENAL) => pedir('/vigia/senal', quien, cuerpo)
  const leer = async (desde = 0) => {
    const r = await pedir(`/vigia/senales?desde=${desde}`, CREADOR)
    assert.equal(r.status, 200)
    return ((await r.json()) as { senales: SenalDeClientes[] }).senales
  }
  const filas = () => db.prepare('SELECT * FROM vigia_senales ORDER BY id').all() as Record<string, unknown>[]
  /** Una señal puesta a mano, con su hora. */
  const anotar = (cuando: number, campos: Partial<typeof SENAL> = {}, equipo = 'resumen-x') => {
    const s = { ...SENAL, ...campos }
    db.prepare('INSERT INTO vigia_senales (servicio, paso, etiqueta, mensaje, version, so, equipo, cuando) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(s.servicio, s.paso, s.etiqueta, s.mensaje, s.version, s.so, equipo, cuando)
  }
  return { db, env, pedir, avisar, leer, filas, anotar }
}

const de = (clave: string, equipo = EQUIPO_ANA) => ({ 'x-sloth-clave': clave, 'x-sloth-equipo': equipo })

test('avisa solo una cuenta activa en su computadora, o el creador; el resumen es solo del creador', async (t) => {
  const c = cobro(t)
  for (const quien of [{}, de(VENCIDA), de(ANA, EQUIPO_BETO), de('SLOTH-KKKK-KKKK-KKKK-KKKK'), { authorization: 'Bearer otra' }]) {
    const r = await c.avisar(quien)
    assert.equal(r.status, 401, JSON.stringify(quien))
    assert.match(((await r.json()) as { error: string }).error, /clave de Sloth/)
  }
  assert.equal(c.filas().length, 0)
  assert.deepEqual(await (await c.avisar(de(ANA))).json(), { ok: true })
  assert.deepEqual(await (await c.avisar(CREADOR)).json(), { ok: true })
  assert.equal(c.filas().length, 2)

  for (const quien of [{}, de(ANA), { authorization: 'Bearer otra' }]) assert.equal((await c.pedir('/vigia/senales', quien)).status, 401)
  assert.equal((await c.pedir('/vigia/senal', CREADOR)).status, 404)
  assert.equal((await c.pedir('/vigia/otra', CREADOR)).status, 404)
})

test('lo que llega se revisa, se corta a su largo y pierde los correos', async (t) => {
  const c = cobro(t)
  for (const malo of [{ ...SENAL, servicio: 'veo' }, { ...SENAL, servicio: undefined }, { ...SENAL, paso: '   ' }, { ...SENAL, mensaje: 42 }, { ...SENAL, mensaje: undefined }, 'no es json', [1, 2]])
    assert.equal((await c.avisar(de(ANA), malo)).status, 400, JSON.stringify(malo))
  assert.equal(c.filas().length, 0)

  await c.avisar(de(ANA), {
    servicio: 'aistudio',
    paso: `  elegir\n\tla voz ${'p'.repeat(200)}`,
    etiqueta: `button[aria-label="ana.perez+sloth@gmail.com"] ${'e'.repeat(300)}`,
    mensaje: `La cuenta beto@empresa.com.mx no respondió en C:\\Users\\beto\\sloth \u0000${'m'.repeat(500)}`,
    version: '0.5.2-beta.1234567890123',
    so: 'win32-x64-muy-largo',
    extra: 'no se guarda'
  })
  const [f] = c.filas()
  assert.equal(f.servicio, 'aistudio')
  assert.equal((f.paso as string).length, 80)
  assert.ok((f.paso as string).startsWith('elegir la voz pp'))
  assert.equal((f.etiqueta as string).length, 200)
  assert.ok((f.etiqueta as string).startsWith('button[aria-label="<correo>"]'))
  assert.equal((f.mensaje as string).length, 300)
  assert.ok((f.mensaje as string).startsWith('La cuenta <correo> no respondió en <ruta> mmm'))
  assert.equal(f.version, '0.5.2-beta.123456789')
  assert.equal(f.so, 'win32-x64-mu')
  assert.ok(!JSON.stringify(f).includes('@'))
  assert.ok(!('extra' in f))

  // Sin etiqueta (o vacía), va sin ella; sin versión ni sistema, vacíos.
  await c.avisar(de(ANA), { servicio: 'flow', paso: 'subir la foto', etiqueta: '  ', mensaje: 'No apareció el botón' })
  assert.deepEqual({ ...c.filas()[1], id: 0, cuando: 0, equipo: '' }, { id: 0, servicio: 'flow', paso: 'subir la foto', etiqueta: null, mensaje: 'No apareció el botón', version: '', so: '', equipo: '', cuando: 0 })
})

test('la computadora se guarda resumida, nunca la clave ni el equipo tal cual', async (t) => {
  const c = cobro(t)
  await c.avisar(de(ANA))
  await c.avisar(de(ANA))
  await c.avisar(de(BETO, EQUIPO_BETO))
  const [a1, a2, b] = c.filas()
  assert.match(a1.equipo as string, /^[0-9a-f]{24}$/)
  assert.equal(a1.equipo, a2.equipo)
  assert.notEqual(a1.equipo, b.equipo)
  const todo = JSON.stringify(c.filas())
  for (const secreto of [ANA, BETO, EQUIPO_ANA, EQUIPO_BETO]) assert.ok(!todo.includes(secreto), secreto)
})

test('cada computadora guarda hasta AL_DIA señales en un día; las de más se reciben y se tiran', async (t) => {
  const c = cobro(t)
  for (let i = 0; i < AL_DIA + 3; i++) {
    const r = await c.avisar(de(ANA))
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { ok: true })
  }
  assert.equal(c.filas().length, AL_DIA)
  // Otra computadora tiene su propio tope.
  await c.avisar(de(BETO, EQUIPO_BETO))
  assert.equal(c.filas().length, AL_DIA + 1)
  // Pasado un día, la primera vuelve a avisar.
  c.db.prepare('UPDATE vigia_senales SET cuando = cuando - ?').run(DIA + 1000)
  await c.avisar(de(ANA))
  assert.equal(c.filas().length, AL_DIA + 2)
})

test('el creador ve una fila por servicio, paso y etiqueta, con cuántas computadoras y cuántas veces', async (t) => {
  const c = cobro(t)
  const antes = Date.now() - 1
  await c.avisar(de(ANA), { ...SENAL, mensaje: 'primero', version: '0.5.1' })
  await c.avisar(de(ANA))
  await c.avisar(de(BETO, EQUIPO_BETO), { ...SENAL, mensaje: 'el último', version: '0.5.3', so: 'darwin' })
  await c.avisar(de(ANA), { ...SENAL, etiqueta: 'otra' })
  await c.avisar(de(BETO, EQUIPO_BETO), { ...SENAL, servicio: 'aistudio', paso: 'bajar la voz', etiqueta: undefined })
  // De hace más de VENTANA: no cuenta.
  c.anotar(Date.now() - VENTANA - 60_000, { mensaje: 'viejo' }, 'otra-computadora')

  const senales = await c.leer()
  const despues = Date.now()
  assert.equal(senales.length, 3)
  // La más reciente primero.
  assert.deepEqual(senales.map((s) => [s.servicio, s.paso, s.etiqueta]), [['aistudio', 'bajar la voz', undefined], ['flow', 'descargar', 'otra'], ['flow', 'descargar', 'button.download-button']])
  assert.ok(!('etiqueta' in senales[0]))
  const [, , descargar] = senales
  assert.equal(descargar.equipos, 2)
  assert.equal(descargar.veces, 3)
  assert.equal(descargar.mensaje, 'el último')
  assert.equal(descargar.version, '0.5.3')
  assert.equal(descargar.so, 'darwin')
  assert.ok(antes < descargar.primera && descargar.primera <= descargar.ultima && descargar.ultima <= despues)
  assert.deepEqual(Object.keys(descargar).sort(), ['equipos', 'etiqueta', 'mensaje', 'paso', 'primera', 'servicio', 'so', 'ultima', 'veces', 'version'])
  assert.equal(senales[1].equipos, 1)
  assert.equal(senales[1].veces, 1)
})

test('con `desde`, solo lo que tuvo alguna después; cuenta lo de toda la ventana', async (t) => {
  const c = cobro(t)
  const ahora = Date.now()
  c.anotar(ahora - 10 * 3600_000, {}, 'a')
  c.anotar(ahora - 5 * 3600_000, {}, 'b')
  c.anotar(ahora - 3 * 3600_000, { paso: 'generar' }, 'a')
  c.anotar(ahora - 1 * 3600_000, { paso: 'generar' }, 'c')
  c.anotar(ahora - 8 * 3600_000, { paso: 'subir' }, 'a')

  assert.equal((await c.leer()).length, 3)
  // Desde hace 4 horas solo `generar` tuvo alguna, y cuenta también la de hace 3 horas.
  const nuevas = await c.leer(ahora - 4 * 3600_000)
  assert.deepEqual(nuevas.map((s) => [s.paso, s.equipos, s.veces]), [['generar', 2, 2]])
  // `descargar` (la última, de hace 5 horas) entra si se pregunta desde antes, con la de hace 10.
  const desde6 = await c.leer(ahora - 6 * 3600_000)
  assert.deepEqual(desde6.map((s) => [s.paso, s.equipos, s.veces, s.primera]), [['generar', 2, 2, ahora - 3 * 3600_000], ['descargar', 2, 2, ahora - 10 * 3600_000]])
  // Nada nuevo: vacío.
  assert.deepEqual(await c.leer(ahora), [])
  assert.deepEqual(await c.leer(Date.now() + 1000), [])
})

test(`el creador recibe hasta ${GRUPOS} filas, y lo de más de 14 días se borra`, async (t) => {
  const c = cobro(t)
  const ahora = Date.now()
  for (let i = 0; i < GRUPOS + 10; i++) c.anotar(ahora - i * 1000, { paso: `paso ${i}` })
  const senales = await c.leer()
  assert.equal(senales.length, GRUPOS)
  assert.equal(senales[0].paso, 'paso 0')

  c.anotar(ahora - GUARDAR - 1000, { paso: 'viejo' })
  c.anotar(ahora - GUARDAR + 60_000, { paso: 'casi viejo' })
  await olvidarSenales(c.env, ahora)
  const pasos = c.filas().map((f) => f.paso)
  assert.ok(!pasos.includes('viejo'))
  assert.ok(pasos.includes('casi viejo'))
  assert.equal(pasos.length, GRUPOS + 11)
})
