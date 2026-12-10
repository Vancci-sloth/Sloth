// Cancelar un mensual de tarjeta con el cobro sin pasar (`past_due`): pedir que se acabe al final del periodo no
// detiene los reintentos de la factura que no pasó, así que Stripe cobraría después de cancelar, y Sloth contestaba
// «Stripe no pudo cancelar» sin folio. Ahora se cancela ya y sale el folio.
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import worker from './index.ts'

const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as never
const EQUIPO = '0f8fad5bd9cb469fa16570867728950e'
const CLAVE = 'SLOTH-MMMM-MMMM-MMMM-MMMM'

function cobro() {
  const db = new DatabaseSync(':memory:')
  const carpeta = new URL('../migrations/', import.meta.url)
  for (const m of readdirSync(carpeta).sort()) db.exec(readFileSync(new URL(m, carpeta), 'utf8'))
  const consulta = (sql: string, args: unknown[]) => ({
    bind: (...mas: unknown[]) => consulta(sql, [...args, ...mas]),
    all: async () => ({ results: db.prepare(sql).all(...(args as never[])) }),
    first: async () => db.prepare(sql).get(...(args as never[])) ?? null,
    run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...(args as never[])).changes) } })
  })
  const FIRMA = generateKeyPairSync('ed25519').privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64')
  const env = { MP_MODO: 'produccion', MONEDA: 'USD', ORIGEN: 'https://cobro.x', FIRMA, STRIPE_SECRET_KEY: 'sk_test_x', DB: { prepare: (sql: string) => consulta(sql, []) } }
  return { db, env }
}

/** Stripe de mentira: una suscripción que va en `estado` y lo que se le pidió. */
function stripeFalso(estado: string) {
  const pedidos: string[] = []
  const fin = Math.floor(Date.now() / 1000) + 20 * 86400
  const sub = { id: 'sub_1', customer: 'cus_1', status: estado, cancel_at_period_end: false, items: { data: [{ current_period_start: fin - 30 * 86400, current_period_end: fin }] } }
  const original = globalThis.fetch
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const metodo = init?.method ?? 'GET'
    pedidos.push(`${metodo} ${new URL(url).pathname}`)
    if (metodo === 'POST') sub.cancel_at_period_end = true
    if (metodo === 'DELETE') sub.status = 'canceled'
    return new Response(JSON.stringify(sub), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  return { pedidos, restaurar: () => (globalThis.fetch = original) }
}

const cancelar = (env: unknown) =>
  worker.fetch(new Request('https://cobro.x/cancelar', { method: 'POST', body: JSON.stringify({ clave: CLAVE, equipo: EQUIPO }) }), env as never, ctx)

function filaMensual(db: DatabaseSync) {
  const hasta = new Date(Date.now() + 20 * 864e5).toISOString()
  db.prepare(
    "INSERT INTO licencias (id, clave, email, plan, monto, moneda, fundador, estado, pagado_hasta, autorizada, creada, modo, stripe) VALUES ('f1', ?, 'yo@x.com', 'mensual', 10, 'USD', 0, 'authorized', ?, '2026-11-01', '2026-11-01', 'prueba', 'sub_1')"
  ).run(CLAVE, hasta)
}

test('cancelar un mensual con el cobro sin pasar lo cancela ya en Stripe y da el folio', async () => {
  const { db, env } = cobro()
  filaMensual(db)
  const s = stripeFalso('past_due')
  try {
    const r = await cancelar(env)
    assert.equal(r.status, 200)
    assert.ok(s.pedidos.includes('DELETE /v1/subscriptions/sub_1'), 'se cancela del todo, no solo al final del periodo')
    const f = db.prepare("SELECT estado, folio FROM licencias WHERE id = 'f1'").get() as { estado: string; folio: string | null }
    assert.equal(f.estado, 'cancelled')
    assert.match(f.folio ?? '', /^C-/)
  } finally {
    s.restaurar()
  }
})

test('cancelar un mensual al corriente solo lo deja acabar al final de lo pagado', async () => {
  const { db, env } = cobro()
  filaMensual(db)
  const s = stripeFalso('active')
  try {
    const r = await cancelar(env)
    assert.equal(r.status, 200)
    assert.ok(!s.pedidos.some((p) => p.startsWith('DELETE')), 'lo pagado del mes sigue en Stripe hasta su fecha')
    const f = db.prepare("SELECT estado, folio FROM licencias WHERE id = 'f1'").get() as { estado: string; folio: string | null }
    assert.equal(f.estado, 'cancelled')
    assert.match(f.folio ?? '', /^C-/)
  } finally {
    s.restaurar()
  }
})
