import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import type { NubeAdmin } from '../shared/types.ts'
import { delMes, nubeCostos, resumen } from './nube-costos.ts'

/** El 16 de noviembre de 2026 a medio día UTC: va la mitad del mes. */
const MEDIO = new Date('2026-11-16T00:00:00Z')

test('en el plan gratis, Workers y D1 tienen tope al día y solo R2 cuesta, por encima de lo gratis y redondeado', () => {
  assert.equal(delMes(MEDIO).transcurrido, 0.5)
  const r = resumen(
    {
      peticiones: { hoy: 85_000, mes: 900_000, porDia: [], porWorker: [] },
      d1: { leidasHoy: 1_000_000, escritasHoy: 5_000, leidasMes: 20e6, escritasMes: 80_000, bytes: 40e6 },
      r2: { bytes: 11.2e9, objetos: 900, claseA: 600_000, claseB: 10.4e6, porBucket: [] }
    },
    'gratis',
    MEDIO
  )
  assert.deepEqual(
    r.medidores?.map((m) => [m.nombre, m.usado, m.tope, m.periodo, m.alPasar]),
    [
      ['Peticiones a Workers', 85_000, 100_000, 'hoy', 'se cae'],
      ['Filas leídas en D1', 1_000_000, 5_000_000, 'hoy', 'se cae'],
      ['Filas escritas en D1', 5_000, 100_000, 'hoy', 'se cae'],
      ['Tamaño de D1', 40e6, 5e9, 'total', 'se cae'],
      ['Almacenamiento en R2', 11.2e9, 10e9, 'total', 'se cobra'],
      ['Escrituras en R2 (clase A)', 600_000, 1e6, 'mes', 'se cobra'],
      ['Lecturas en R2 (clase B)', 10.4e6, 10e6, 'mes', 'se cobra']
    ]
  )
  // 1,2 GB de más se cobran como 2 GB; 0,4 millones de lecturas de más, como un millón. Al cierre, al doble de ritmo,
  // las lecturas llegan a 20,8 millones (11 de más) y las escrituras a 1,2 millones (uno de más).
  assert.deepEqual(r.costos, [
    { concepto: 'Almacenamiento en R2', mes: 0.03, alCierre: 0.03 },
    { concepto: 'Operaciones en R2', mes: 0.36, alCierre: 8.46 }
  ])
  assert.deepEqual([r.mes, r.alCierre], [0.39, 8.49])
})

test('en el plan de pago, $5 al mes y lo que pase de lo incluido', () => {
  const r = resumen({ peticiones: { hoy: 0, mes: 11e6, porDia: [], porWorker: [] }, r2: { bytes: 1e9, objetos: 1, claseA: 0, claseB: 0, porBucket: [] } }, 'pago', MEDIO)
  assert.deepEqual(r.costos?.map((c) => [c.concepto, c.mes, c.alCierre]), [
    ['Plan Workers de pago', 5, 5],
    ['Peticiones a Workers', 0.3, 3.6],
    ['Almacenamiento en R2', 0, 0],
    ['Operaciones en R2', 0, 0]
  ])
  assert.equal(r.medidores?.[0].periodo, 'mes')
})

/** Un Cloudflare de mentira: la cuenta del token y lo que contesta su analítica a cada parte. */
function cloudflare() {
  const pedidas: string[] = []
  const pedir = (async (url: string, init?: RequestInit) => {
    if (String(url).endsWith('/accounts?per_page=5')) return Response.json({ result: [{ id: 'cuenta1' }] })
    const consulta = JSON.parse(String(init?.body)).query as string
    pedidas.push(consulta)
    if (!consulta.includes('"cuenta1"')) return Response.json({ errors: [{ message: 'not authorized for that account' }] })
    if (consulta.includes('workersInvocationsAdaptive(limit: 1,')) return Response.json({ data: { viewer: { accounts: [{ workersInvocationsAdaptive: [] }] } } })
    if (consulta.includes('workersInvocationsAdaptive'))
      return Response.json({
        data: {
          viewer: {
            accounts: [
              {
                workersInvocationsAdaptive: [
                  { sum: { requests: 70_000 }, dimensions: { date: '2026-11-16', scriptName: 'sloth-licencias' } },
                  { sum: { requests: 5_000 }, dimensions: { date: '2026-11-16', scriptName: 'sloth-nube' } },
                  { sum: { requests: 40_000 }, dimensions: { date: '2026-11-02', scriptName: 'sloth-licencias' } },
                  { sum: { requests: 1_000 }, dimensions: { date: '2026-10-30', scriptName: 'sloth-licencias' } }
                ]
              }
            ]
          }
        }
      })
    if (consulta.includes('d1AnalyticsAdaptiveGroups'))
      return Response.json({
        data: {
          viewer: {
            accounts: [
              {
                uso: [
                  { sum: { rowsRead: 4_000_000, rowsWritten: 1_000 }, dimensions: { date: '2026-11-16' } },
                  { sum: { rowsRead: 2_000_000, rowsWritten: 500 }, dimensions: { date: '2026-11-03' } }
                ],
                tamano: [
                  { max: { databaseSizeBytes: 30e6 }, dimensions: { date: '2026-11-15', databaseId: 'db1' } },
                  { max: { databaseSizeBytes: 31e6 }, dimensions: { date: '2026-11-16', databaseId: 'db1' } }
                ]
              }
            ]
          }
        }
      })
    return Response.json({
      data: {
        viewer: {
          accounts: [
            {
              ops: [
                { sum: { requests: 300 }, dimensions: { actionType: 'PutObject' } },
                { sum: { requests: 9_000 }, dimensions: { actionType: 'GetObject' } },
                { sum: { requests: 700 }, dimensions: { actionType: 'HeadObject' } },
                { sum: { requests: 50 }, dimensions: { actionType: 'DeleteObject' } }
              ],
              tamano: [
                { max: { objectCount: 900, payloadSize: 2e9, metadataSize: 1e6 }, dimensions: { bucketName: 'sloth-descargas', datetime: '2026-11-16T00:00:00Z' } },
                { max: { objectCount: 880, payloadSize: 1.9e9, metadataSize: 1e6 }, dimensions: { bucketName: 'sloth-descargas', datetime: '2026-11-15T23:00:00Z' } }
              ]
            }
          ]
        }
      }
    })
  }) as typeof fetch
  return { pedir, pedidas }
}

/** Una petición al panel, como la manda la página. */
async function llamar(api: ReturnType<typeof nubeCostos>['api'], ruta: string, cuerpo?: unknown): Promise<{ status: number; datos: NubeAdmin & { error?: string } }> {
  const req = Readable.from(cuerpo === undefined ? [] : [Buffer.from(JSON.stringify(cuerpo))]) as unknown as IncomingMessage
  req.method = cuerpo === undefined ? 'GET' : 'POST'
  let status = 0
  let texto = ''
  const res = { writeHead: (s: number) => ((status = s), res), end: (t: string) => (texto = t) } as unknown as ServerResponse
  await api(req, res, new URL(`http://x${ruta}`))
  return { status, datos: JSON.parse(texto) }
}

test('con el token guardado, el panel lee la analítica de la cuenta y lo que ocupa R2; sin él, pide configurarlo', async () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'nube-costos-'))
  const antes = process.env.SLOTH_CLOUDFLARE_CUENTA
  delete process.env.SLOTH_CLOUDFLARE_CUENTA
  try {
    const archivo = join(carpeta, 'cloudflare.json')
    const { pedir } = cloudflare()
    let creador = false
    const almacen = { grupos: [{ nombre: 'Modelos 3D', objetos: 2, bytes: 40 }], objetos: 2, bytes: 40, cuando: '2026-11-16T00:00:00Z', completo: true }
    // A mitad de noviembre, el mes de su analítica de mentira: con la hora real, en diciembre ya no contaba nada.
    const { api } = nubeCostos({ creador: () => creador, almacen: async () => almacen, pedir, archivo, ahora: () => new Date('2026-11-16T12:00:00Z') })
    // En otra computadora, no existe.
    assert.equal((await llamar(api, '/api/admin/nube')).status, 404)
    creador = true
    assert.deepEqual((await llamar(api, '/api/admin/nube')).datos, { configurado: false, plan: 'gratis' })

    // El token se prueba con la cuenta que ve, y se guarda.
    const r = await llamar(api, '/api/admin/nube/token', { token: ' abc ' })
    assert.equal(r.status, 200, r.datos.error ?? '')
    assert.deepEqual(JSON.parse(readFileSync(archivo, 'utf8')), { token: 'abc', cuenta: 'cuenta1' })
    const u = r.datos.uso!
    assert.equal(u.peticiones!.porDia.length, 30)
    assert.deepEqual(u.peticiones!.porWorker.length, 2)
    assert.deepEqual(u.d1, { leidasHoy: u.d1!.leidasHoy, escritasHoy: u.d1!.escritasHoy, leidasMes: 6_000_000, escritasMes: 1_500, bytes: 31e6 })
    assert.deepEqual(u.r2, { bytes: 2.001e9, objetos: 900, claseA: 300, claseB: 9_700, porBucket: [{ nombre: 'sloth-descargas', bytes: 2.001e9, objetos: 900 }] })
    assert.deepEqual(r.datos.almacen, almacen)
    assert.deepEqual(r.datos.errores, [])
    assert.equal(r.datos.mes, 0)

    // El plan cambia la cuenta sin volver a leer.
    const pago = await llamar(api, '/api/admin/nube/plan', { plan: 'pago' })
    assert.deepEqual([pago.datos.plan, pago.datos.mes], ['pago', 5])

    // Un token de otra cuenta no se guarda.
    assert.match((await llamar(api, '/api/admin/nube/token', { token: 'otro', cuenta: 'cuenta2' })).datos.error ?? '', /not authorized/)
    assert.equal(JSON.parse(readFileSync(archivo, 'utf8')).cuenta, 'cuenta1')

    await llamar(api, '/api/admin/nube/olvidar', {})
    assert.equal(existsSync(archivo), false)
  } finally {
    if (antes !== undefined) process.env.SLOTH_CLOUDFLARE_CUENTA = antes
    rmSync(carpeta, { recursive: true, force: true })
  }
})
