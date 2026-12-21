import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { huecos, RITMO_VERTICAL } from '../shared/ritmo.ts'
import type { Publicacion, Red } from '../shared/types.ts'
import { conPrincipal, defectoDe, elegirCuenta, migrarCuentas, nombreDe, ocupadasDe } from './redes/cuentas.ts'
import { type ModuloRed, redes } from './redes/index.ts'
import { SinSesion } from './redes/navegador.ts'
import type { Sessions } from './sessions.ts'

const dos = (n: number) => String(n).padStart(2, '0')
/** Una hora de dentro de `dias` días, como las guarda la cola: `'2026-12-24 12:00'`. */
function enDias(dias: number) {
  const d = new Date(Date.now() + dias * 86_400_000)
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} 12:00`
}
const pub = (p: Partial<Publicacion>): Publicacion => ({ red: 'tiktok', ruta: 'x.mp4', huella: 'h', texto: 't', tags: [], estado: 'cola', t: 0, ...p })

test('migrarCuentas: la cuenta de antes de cada red pasa a ser su principal, con la misma sesión', () => {
  const c = migrarCuentas({ tiktok: '@yo', instagram: null })
  assert.deepEqual(c.tiktok, [{ id: 'principal', nombre: '', cuenta: '@yo' }])
  assert.deepEqual(c.instagram, [{ id: 'principal', nombre: '', cuenta: null }])
})

test('migrarCuentas: la forma nueva se conserva, limpia, con la principal delante', () => {
  const c = migrarCuentas({
    tiktok: [
      { id: 'b2', nombre: 'Canal de cocina', cuenta: '@cocina' },
      { id: 'principal', nombre: '', cuenta: '@yo' },
      { id: 'b2', nombre: 'repetida', cuenta: null },
      { id: '../malo', nombre: 'x', cuenta: '@x' },
      'basura',
    ],
  })
  assert.deepEqual(c.tiktok, [
    { id: 'principal', nombre: '', cuenta: '@yo' },
    { id: 'b2', nombre: 'Canal de cocina', cuenta: '@cocina' },
  ])
  assert.deepEqual(migrarCuentas(undefined), {})
  assert.deepEqual(migrarCuentas([1, 2]), {})
})

test('cuentas: la de por defecto, el nombre que se enseña y en cuál va un video', () => {
  const lista = conPrincipal([{ id: 'b2', nombre: '', cuenta: '@dos' }, { id: 'c3', nombre: 'Recetas', cuenta: null }])
  assert.equal(lista[0].id, 'principal')
  assert.equal(defectoDe(lista, 'b2'), 'b2')
  assert.equal(defectoDe(lista, 'ya-no-existe'), 'principal')
  assert.equal(nombreDe(lista, 'principal'), 'Cuenta 1')
  assert.equal(nombreDe(lista, 'b2'), '@dos')
  assert.equal(nombreDe(lista, 'c3'), 'Recetas')
  // La elegida si está conectada; si no, la de por defecto; si no, la primera conectada.
  assert.equal(elegirCuenta(['principal', 'b2'], 'principal', 'b2'), 'b2')
  assert.equal(elegirCuenta(['principal', 'b2'], 'b2', 'c3'), 'b2')
  assert.equal(elegirCuenta(['b2'], 'principal'), 'b2')
  assert.equal(elegirCuenta([], 'principal'), undefined)
})

test('ocupadasDe: cada cuenta tiene sus huecos; lo de antes (sin cuenta) es de la principal', () => {
  const ps = [pub({ cuando: enDias(1) }), pub({ cuando: enDias(2), cuenta: 'b2' }), pub({ cuando: enDias(3), cuenta: 'b2', estado: 'error' })]
  assert.deepEqual(ocupadasDe(ps, 'tiktok', 'principal'), [enDias(1)])
  assert.deepEqual(ocupadasDe(ps, 'tiktok', 'b2'), [enDias(2)])
  assert.deepEqual(ocupadasDe(ps, 'instagram', 'principal'), [])
  // Lo que ocupa una cuenta no le quita el hueco a la otra: las dos estrenan en el primero del ritmo.
  const desde = Date.now() + 20 * 60000
  const primero = huecos(RITMO_VERTICAL, 1, [], desde)[0]
  const conUna = [pub({ cuando: primero })]
  assert.equal(huecos(RITMO_VERTICAL, 1, ocupadasDe(conUna, 'tiktok', 'b2'), desde)[0], primero)
  assert.notEqual(huecos(RITMO_VERTICAL, 1, ocupadasDe(conUna, 'tiktok', 'principal'), desde)[0], primero)
})

/** Una red de mentira, que apunta con qué cuenta se le pidió cada cosa y no toca ninguna red de verdad. */
function redFalsa(opciones: { sinSesion?: string[]; sesiones?: Record<string, string | null> } = {}) {
  const programadas: { ref: string; cuenta?: string; ruta: string }[] = []
  const tokens: { token: string | null; cuenta?: string }[] = []
  const sesiones: Record<string, string | null> = { ...opciones.sesiones }
  const modulo: ModuloRed = {
    id: 'tiktok',
    nombre: 'TikTok',
    varias: true,
    async cuenta(_nav, cuenta = 'principal') {
      return { cuenta: sesiones[cuenta] ?? null }
    },
    async token(token, cuenta) {
      tokens.push({ token, cuenta })
      return (sesiones[cuenta ?? 'principal'] = token ? `@${cuenta}` : null)
    },
    async programar(_nav, p) {
      if (opciones.sinSesion?.includes(p.cuenta ?? 'principal')) throw new SinSesion('Se cerró la sesión')
      programadas.push({ ref: p.ref, cuenta: p.cuenta, ruta: p.ruta })
    },
  }
  return { modulo, programadas, tokens }
}

const sinHilos = { list: () => [] } as unknown as Sessions
/** Espera a que la cola acabe lo que tiene (los módulos de mentira contestan al momento). */
const esperar = async (si: () => boolean) => {
  for (let i = 0; i < 100 && !si(); i++) await new Promise((r) => setTimeout(r, 20))
}
function carpeta(datos: unknown) {
  const app = mkdtempSync(join(tmpdir(), 'sloth-redes-'))
  mkdirSync(join(app, 'data', 'redes'), { recursive: true })
  writeFileSync(join(app, 'data', 'redes', 'redes.json'), JSON.stringify(datos))
  return app
}
const leerDatos = (app: string) => JSON.parse(readFileSync(join(app, 'data', 'redes', 'redes.json'), 'utf8'))

/** Llama a la API como lo haría la interfaz, y devuelve su respuesta. */
async function pedir(api: ReturnType<typeof redes>['api'], metodo: string, ruta: string, cuerpo?: unknown) {
  const req = Object.assign(Readable.from(cuerpo === undefined ? [] : [Buffer.from(JSON.stringify(cuerpo))]), { method: metodo, headers: {} }) as unknown as IncomingMessage
  let estado = 0
  let texto = ''
  const res = { writeHead: (s: number) => void (estado = s), setHeader() {}, end: (t: string) => void (texto = t) } as unknown as ServerResponse
  await api(req, res, new URL(`http://x${ruta}`))
  return { estado, datos: JSON.parse(texto || 'null') }
}

test('redes: lo de antes migra solo, sin volver a entrar, y lo que ya estaba en la cola sigue yendo a la cuenta de siempre', async () => {
  const app = carpeta({
    ritmo: RITMO_VERTICAL,
    cuentas: { tiktok: '@yo' },
    estilos: {},
    publicaciones: [pub({ ruta: join('a', 'uno.mp4'), huella: '', cuando: enDias(2), ref: '11111111-1111-1111-1111-111111111111' })],
  })
  try {
    const { modulo, programadas } = redFalsa()
    redes(app, sinHilos, () => [], () => {}, undefined, [modulo])
    await esperar(() => programadas.length > 0)
    assert.deepEqual(programadas.map((p) => p.cuenta), ['principal'])
    const datos = leerDatos(app)
    assert.deepEqual(datos.cuentas.tiktok, [{ id: 'principal', nombre: '', cuenta: '@yo' }])
    assert.equal(datos.publicaciones[0].estado, 'programado')
    assert.equal(datos.publicaciones[0].cuenta, undefined, 'lo de antes no gana una cuenta: sigue siendo de la principal')
  } finally {
    rmSync(app, { recursive: true, force: true })
  }
})

test('redes: la cola sube cada video con su cuenta, y la que perdió la sesión no frena a las demás', async () => {
  const app = carpeta({
    ritmo: RITMO_VERTICAL,
    cuentas: { tiktok: [{ id: 'principal', nombre: '', cuenta: '@yo' }, { id: 'b2', nombre: 'Cocina', cuenta: '@cocina' }, { id: 'c3', nombre: '', cuenta: '@tres' }] },
    estilos: {},
    publicaciones: [
      pub({ ruta: 'uno.mp4', huella: '', cuando: enDias(2), cuenta: 'b2', ref: '22222222-2222-2222-2222-222222222222' }),
      pub({ ruta: 'dos.mp4', huella: '', cuando: enDias(2), cuenta: 'c3', ref: '33333333-3333-3333-3333-333333333333' }),
      pub({ ruta: 'tres.mp4', huella: '', cuando: enDias(2), ref: '44444444-4444-4444-4444-444444444444' }),
    ],
  })
  try {
    const { modulo, programadas } = redFalsa({ sinSesion: ['c3'] })
    const r = redes(app, sinHilos, () => [], () => {}, undefined, [modulo])
    await esperar(() => programadas.length >= 2)
    assert.deepEqual(programadas.map((p) => [p.ruta, p.cuenta]), [['uno.mp4', 'b2'], ['tres.mp4', 'principal']])
    const datos = leerDatos(app)
    const de = (ruta: string) => datos.publicaciones.find((p: Publicacion) => p.ruta === ruta)
    assert.equal(de('uno.mp4').estado, 'programado')
    assert.equal(de('dos.mp4').estado, 'cola', 'sin sesión vuelve a la cola, no falla')
    assert.equal(de('tres.mp4').estado, 'programado')
    // El aviso dice qué red tiene una cuenta sin sesión.
    const { datos: aviso } = await pedir(r.api, 'GET', '/api/redes/aviso')
    assert.deepEqual(aviso.sinSesion, ['tiktok'])
  } finally {
    rmSync(app, { recursive: true, force: true })
  }
})

test('redes: agregar, nombrar, elegir la de por defecto y quitar cuentas; con videos por salir no se quita', async () => {
  const app = carpeta({
    ritmo: RITMO_VERTICAL,
    cuentas: { tiktok: '@yo' },
    estilos: {},
    publicaciones: [],
  })
  try {
    const { modulo } = redFalsa({ sesiones: { principal: '@yo' } })
    const r = redes(app, sinHilos, () => [], () => {}, undefined, [{ ...modulo, programar: () => new Promise(() => {}) }])
    const { datos: nueva } = await pedir(r.api, 'POST', '/api/redes/tiktok/cuentas', { agregar: '  Canal   de cocina ' })
    assert.match(nueva.id, /^[a-z0-9]{8}$/)
    // Sin conectar no puede ser la de por defecto.
    assert.equal((await pedir(r.api, 'POST', '/api/redes/tiktok/cuentas', { defecto: nueva.id })).estado, 400)
    // Se conecta con su token (aquí, el de la red de mentira) y ya puede.
    assert.equal((await pedir(r.api, 'POST', '/api/redes/tiktok/token', { token: 'x', cuenta: nueva.id })).datos.cuenta, `@${nueva.id}`)
    assert.equal((await pedir(r.api, 'POST', '/api/redes/tiktok/cuentas', { defecto: nueva.id })).estado, 200)
    await pedir(r.api, 'POST', '/api/redes/tiktok/cuentas', { nombre: { id: nueva.id, nombre: 'Recetas' } })
    let { datos: lista } = await pedir(r.api, 'GET', '/api/redes')
    const tiktok = (lista as Red[])[0]
    assert.equal(tiktok.defecto, nueva.id)
    assert.deepEqual(tiktok.cuentas.map((c) => [c.id, c.nombre]), [['principal', ''], [nueva.id, 'Recetas']])
    // La principal no se quita.
    assert.equal((await pedir(r.api, 'POST', '/api/redes/tiktok/cuentas', { quitar: 'principal' })).estado, 400)
    // Con un video en su cola, tampoco.
    const datos = leerDatos(app)
    datos.publicaciones.push(pub({ cuenta: nueva.id, huella: '', cuando: enDias(3) }))
    writeFileSync(join(app, 'data', 'redes', 'redes.json'), JSON.stringify(datos))
    const r2 = redes(app, sinHilos, () => [], () => {}, undefined, [{ ...modulo, programar: () => new Promise(() => {}) }])
    const negado = await pedir(r2.api, 'POST', '/api/redes/tiktok/cuentas', { quitar: nueva.id })
    assert.equal(negado.estado, 400)
    assert.match(negado.datos.error, /1 video por salir/)
    // Sin nada pendiente, se quita, y la de por defecto vuelve a ser la principal.
    const limpio = leerDatos(app)
    limpio.publicaciones = []
    writeFileSync(join(app, 'data', 'redes', 'redes.json'), JSON.stringify(limpio))
    const { modulo: otra, tokens } = redFalsa({ sesiones: { principal: '@yo' } })
    const r3 = redes(app, sinHilos, () => [], () => {}, undefined, [otra])
    assert.equal((await pedir(r3.api, 'POST', '/api/redes/tiktok/cuentas', { quitar: nueva.id })).estado, 200)
    assert.deepEqual(tokens, [{ token: null, cuenta: nueva.id }], 'su sesión se borra (aquí, su token)')
    ;({ datos: lista } = await pedir(r3.api, 'GET', '/api/redes'))
    assert.equal((lista as Red[])[0].defecto, 'principal')
    assert.equal((lista as Red[])[0].cuentas.length, 1)
  } finally {
    rmSync(app, { recursive: true, force: true })
  }
})
