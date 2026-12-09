import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, join } from 'node:path'
import type { AlmacenR2, CostoNube, MedidorNube, NubeAdmin, UsoNube } from '../shared/types.ts'
import { guardar } from './disco.ts'
import { cuerpo, json as enviar } from './http.ts'

/**
 * Administrador → Nube (`web/src/NubeAdmin.tsx`): cómo va Cloudflare, donde viven el cobro y la comunidad, y cuánto sale
 * al mes. Solo en la computadora del creador. Lee la analítica de Cloudflare (su API de GraphQL) con un token de solo
 * lectura («Account Analytics: Read»), que se pega una vez en el panel y se guarda junto a `admin.txt`
 * (`%APPDATA%\lafabrica\licencias\cloudflare.json`): de esta computadora solo sale hacia api.cloudflare.com. Qué ocupa R2,
 * por tipo, lo cuenta el cobro (`/comunidad/almacen`, `licencias/src/almacen.ts`).
 *
 * El costo se calcula aquí con los precios de Cloudflare (`PRECIOS`, los de noviembre de 2026). En el plan gratis de
 * Workers (el de La Fábrica, según `docs/agents/publicacion.md`) no se cobran las peticiones ni D1: tienen tope al día, y al
 * pasarlo se caen el cobro y la comunidad hasta las 18:00 de México. Lo que sí se cobra es R2 por encima de lo gratis. En
 * el de pago, $5 al mes y lo que pase de lo incluido. El cierre del mes se estima al ritmo de lo que va, y lo incluido se
 * cuenta por mes de calendario (Cloudflare lo cuenta desde el día en que se pagó el plan).
 *
 * - `GET /api/admin/nube` (`?fresco` vuelve a leer; si no, vale `CADA`): `NubeAdmin`.
 * - `POST /api/admin/nube/token` `{token, cuenta?}`: lo prueba y lo guarda. `POST /api/admin/nube/olvidar`.
 * - `POST /api/admin/nube/plan` `{plan: 'gratis' | 'pago'}`.
 */

/** Los precios y topes de Cloudflare que se usan (dólares). */
export const PRECIOS = {
  gratis: { peticionesDia: 100_000, d1LeidasDia: 5_000_000, d1EscritasDia: 100_000, d1Bytes: 5e9 },
  pago: { base: 5, peticionesMes: 10e6, porMillonPeticiones: 0.3, d1LeidasMes: 25e9, porMillonLeidas: 0.001, d1EscritasMes: 50e6, porMillonEscritas: 1, d1Bytes: 5e9, porGBD1: 0.75 },
  r2: { bytes: 10e9, porGB: 0.015, claseA: 1e6, porMillonA: 4.5, claseB: 10e6, porMillonB: 0.36 }
} as const

/** Las operaciones de R2 que se cobran como clase A y como clase B (las demás, como borrar, son gratis). */
const CLASE_A = new Set(['ListBuckets', 'PutBucket', 'ListObjects', 'PutObject', 'CopyObject', 'CompleteMultipartUpload', 'CreateMultipartUpload', 'LifecycleStorageTierTransition', 'ListMultipartUploads', 'UploadPart', 'UploadPartCopy', 'ListParts', 'PutBucketEncryption', 'PutBucketCors', 'PutBucketLifecycleConfiguration'])
const CLASE_B = new Set(['HeadBucket', 'HeadObject', 'GetObject', 'UsageSummary', 'GetBucketEncryption', 'GetBucketLocation', 'GetBucketCors', 'GetBucketLifecycleConfiguration'])

const CADA = 5 * 60_000
const API = 'https://api.cloudflare.com/client/v4'

/** Cloudflare redondea a la unidad siguiente lo que pasa de lo incluido: 1,1 millones se cobran como 2. */
const pasado = (usado: number, incluido: number, unidad: number) => Math.ceil(Math.max(0, usado - incluido) / unidad)
const redondo = (n: number) => Math.round(n * 100) / 100

/** El día del mes (UTC) y cuántos tiene: con ellos se estima el cierre. */
export function delMes(ahora: Date) {
  const dias = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth() + 1, 0)).getUTCDate()
  const transcurrido = (ahora.getUTCDate() - 1 + (ahora.getUTCHours() * 60 + ahora.getUTCMinutes()) / 1440) / dias
  return { dias, transcurrido: Math.max(transcurrido, 1 / (dias * 24)) }
}

/** Los medidores y lo que cuesta, con lo usado, el plan y la fecha. */
export function resumen(uso: UsoNube, plan: NubeAdmin['plan'], ahora = new Date()): Pick<NubeAdmin, 'medidores' | 'costos' | 'mes' | 'alCierre'> {
  const { transcurrido } = delMes(ahora)
  const alRitmo = (n: number) => n / transcurrido
  const medidores: MedidorNube[] = []
  const costos: CostoNube[] = []
  const { peticiones: w, d1, r2 } = uso
  const g = PRECIOS.gratis
  const p = PRECIOS.pago
  if (plan === 'gratis') {
    if (w) medidores.push({ nombre: 'Peticiones a Workers', usado: w.hoy, tope: g.peticionesDia, unidad: 'peticiones', periodo: 'hoy', alPasar: 'se cae' })
    if (d1) {
      medidores.push({ nombre: 'Filas leídas en D1', usado: d1.leidasHoy, tope: g.d1LeidasDia, unidad: 'filas', periodo: 'hoy', alPasar: 'se cae' })
      medidores.push({ nombre: 'Filas escritas en D1', usado: d1.escritasHoy, tope: g.d1EscritasDia, unidad: 'filas', periodo: 'hoy', alPasar: 'se cae' })
      medidores.push({ nombre: 'Tamaño de D1', usado: d1.bytes, tope: g.d1Bytes, unidad: 'bytes', periodo: 'total', alPasar: 'se cae' })
    }
  } else {
    costos.push({ concepto: 'Plan Workers de pago', mes: p.base, alCierre: p.base })
    if (w) {
      medidores.push({ nombre: 'Peticiones a Workers', usado: w.mes, tope: p.peticionesMes, unidad: 'peticiones', periodo: 'mes', alPasar: 'se cobra' })
      costos.push({ concepto: 'Peticiones a Workers', mes: pasado(w.mes, p.peticionesMes, 1e6) * p.porMillonPeticiones, alCierre: pasado(alRitmo(w.mes), p.peticionesMes, 1e6) * p.porMillonPeticiones })
    }
    if (d1) {
      medidores.push({ nombre: 'Filas leídas en D1', usado: d1.leidasMes, tope: p.d1LeidasMes, unidad: 'filas', periodo: 'mes', alPasar: 'se cobra' })
      medidores.push({ nombre: 'Filas escritas en D1', usado: d1.escritasMes, tope: p.d1EscritasMes, unidad: 'filas', periodo: 'mes', alPasar: 'se cobra' })
      medidores.push({ nombre: 'Tamaño de D1', usado: d1.bytes, tope: p.d1Bytes, unidad: 'bytes', periodo: 'total', alPasar: 'se cobra' })
      const leidas = (n: number) => pasado(n, p.d1LeidasMes, 1e6) * p.porMillonLeidas
      const escritas = (n: number) => pasado(n, p.d1EscritasMes, 1e6) * p.porMillonEscritas
      const tamano = pasado(d1.bytes, p.d1Bytes, 1e9) * p.porGBD1
      costos.push({ concepto: 'D1', mes: leidas(d1.leidasMes) + escritas(d1.escritasMes) + tamano, alCierre: leidas(alRitmo(d1.leidasMes)) + escritas(alRitmo(d1.escritasMes)) + tamano })
    }
  }
  // R2 se cobra igual en los dos planes, por encima de lo gratis de cada mes.
  if (r2) {
    const q = PRECIOS.r2
    medidores.push({ nombre: 'Almacenamiento en R2', usado: r2.bytes, tope: q.bytes, unidad: 'bytes', periodo: 'total', alPasar: 'se cobra' })
    medidores.push({ nombre: 'Escrituras en R2 (clase A)', usado: r2.claseA, tope: q.claseA, unidad: 'operaciones', periodo: 'mes', alPasar: 'se cobra' })
    medidores.push({ nombre: 'Lecturas en R2 (clase B)', usado: r2.claseB, tope: q.claseB, unidad: 'operaciones', periodo: 'mes', alPasar: 'se cobra' })
    const guardado = pasado(r2.bytes, q.bytes, 1e9) * q.porGB
    costos.push({ concepto: 'Almacenamiento en R2', mes: guardado, alCierre: guardado })
    costos.push({ concepto: 'Operaciones en R2', mes: pasado(r2.claseA, q.claseA, 1e6) * q.porMillonA + pasado(r2.claseB, q.claseB, 1e6) * q.porMillonB, alCierre: pasado(alRitmo(r2.claseA), q.claseA, 1e6) * q.porMillonA + pasado(alRitmo(r2.claseB), q.claseB, 1e6) * q.porMillonB })
  }
  const limpios = costos.map((c) => ({ ...c, mes: redondo(c.mes), alCierre: redondo(c.alCierre) }))
  return { medidores, costos: limpios, mes: redondo(limpios.reduce((n, c) => n + c.mes, 0)), alCierre: redondo(limpios.reduce((n, c) => n + c.alCierre, 0)) }
}

interface Config {
  token?: string
  cuenta?: string
  plan?: NubeAdmin['plan']
}

const dia = (d: Date) => d.toISOString().slice(0, 10)

export function nubeCostos(o: {
  /** Si esta es la computadora del creador. */
  creador(): boolean
  /** Qué ocupa R2, por tipo, del cobro (`/comunidad/almacen`). */
  almacen(fresco: boolean): Promise<AlmacenR2>
  /** Para las pruebas: su analítica de mentira es de un mes fijo, y lo del mes se cuenta desde el día 1 de `ahora`. */
  pedir?: typeof fetch
  archivo?: string
  ahora?(): Date
}) {
  const pedir = o.pedir ?? fetch
  const archivo = o.archivo ?? join(process.env.APPDATA ?? '', 'lafabrica', 'licencias', 'cloudflare.json')
  const leer = (): Config => {
    try {
      return JSON.parse(readFileSync(archivo, 'utf8')) as Config
    } catch {
      return {}
    }
  }
  const escribir = (c: Config) => {
    mkdirSync(dirname(archivo), { recursive: true })
    guardar(archivo, `${JSON.stringify(c, null, 2)}\n`)
  }

  /** Una consulta a la analítica: da `viewer.accounts[0]`, o el error que diga Cloudflare. */
  async function graphql(token: string, consulta: string): Promise<Record<string, unknown>> {
    const r = await pedir(`${API}/graphql`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ query: consulta }),
      signal: AbortSignal.timeout(20_000)
    })
    const j = (await r.json().catch(() => ({}))) as { data?: { viewer?: { accounts?: Record<string, unknown>[] } }; errors?: { message: string }[] }
    if (j.errors?.length) throw new Error(j.errors.map((e) => e.message).join('; '))
    if (!r.ok) throw new Error(`Cloudflare respondió ${r.status}.`)
    const cuenta = j.data?.viewer?.accounts?.[0]
    if (!cuenta) throw new Error('El token no tiene acceso a esa cuenta de Cloudflare.')
    return cuenta
  }
  const deLaCuenta = (cuenta: string, cuerpoConsulta: string) => `{ viewer { accounts(filter: { accountTag: ${JSON.stringify(cuenta)} }) { ${cuerpoConsulta} } } }`

  /** La cuenta del token: la que se dio, la de `SLOTH_CLOUDFLARE_CUENTA` (la de desplegar) o la única que ve el token. */
  async function cuentaDe(token: string, dada?: string): Promise<string> {
    const cuenta = dada?.trim() || process.env.SLOTH_CLOUDFLARE_CUENTA?.trim()
    if (cuenta) return cuenta
    const r = await pedir(`${API}/accounts?per_page=5`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) })
    const j = (await r.json().catch(() => ({}))) as { result?: { id: string }[] }
    if (j.result?.length === 1) return j.result[0].id
    throw new Error('No pude saber de qué cuenta de Cloudflare es el token: escribe también el ID de la cuenta (en el panel de Cloudflare, a la derecha de «Descripción general»).')
  }

  /** Lo usado, por parte: lo que falle no tumba lo demás. */
  async function uso(token: string, cuenta: string, ahora = new Date()): Promise<{ uso: UsoNube; errores: string[] }> {
    const hoy = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate()))
    const inicioMes = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), 1))
    const hace30 = new Date(hoy.getTime() - 29 * 86_400_000)
    const desde = hace30 < inicioMes ? hace30 : inicioMes
    const t = (d: Date) => JSON.stringify(d.toISOString())
    const errores: string[] = []
    const parte = async <T>(nombre: string, f: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await f()
      } catch (e) {
        errores.push(`${nombre}: ${e instanceof Error ? e.message : String(e)}`)
        return undefined
      }
    }
    const [peticiones, d1, r2] = await Promise.all([
      parte('Workers', async () => {
        const c = await graphql(token, deLaCuenta(cuenta, `workersInvocationsAdaptive(limit: 10000, filter: { datetime_geq: ${t(desde)}, datetime_leq: ${t(ahora)} }) { sum { requests } dimensions { date scriptName } }`))
        const filas = (c.workersInvocationsAdaptive as { sum: { requests: number }; dimensions: { date: string; scriptName: string } }[]) ?? []
        const porDia = new Map<string, number>()
        const porWorker = new Map<string, number>()
        for (const f of filas) {
          porDia.set(f.dimensions.date, (porDia.get(f.dimensions.date) ?? 0) + f.sum.requests)
          if (f.dimensions.date >= dia(inicioMes)) porWorker.set(f.dimensions.scriptName, (porWorker.get(f.dimensions.scriptName) ?? 0) + f.sum.requests)
        }
        const dias = Array.from({ length: 30 }, (_, i) => dia(new Date(hace30.getTime() + i * 86_400_000)))
        return {
          hoy: porDia.get(dia(hoy)) ?? 0,
          mes: [...porDia].filter(([d]) => d >= dia(inicioMes)).reduce((n, [, v]) => n + v, 0),
          porDia: dias.map((d) => ({ dia: d, n: porDia.get(d) ?? 0 })),
          porWorker: [...porWorker].map(([nombre, mes]) => ({ nombre, mes })).sort((a, b) => b.mes - a.mes)
        }
      }),
      parte('D1', async () => {
        const c = await graphql(
          token,
          deLaCuenta(
            cuenta,
            `uso: d1AnalyticsAdaptiveGroups(limit: 10000, filter: { date_geq: ${JSON.stringify(dia(inicioMes))}, date_leq: ${JSON.stringify(dia(hoy))} }) { sum { rowsRead rowsWritten } dimensions { date } }
             tamano: d1StorageAdaptiveGroups(limit: 1000, filter: { date_geq: ${JSON.stringify(dia(new Date(hoy.getTime() - 86_400_000)))}, date_leq: ${JSON.stringify(dia(hoy))} }) { max { databaseSizeBytes } dimensions { date databaseId } }`
          )
        )
        const usoD1 = (c.uso as { sum: { rowsRead: number; rowsWritten: number }; dimensions: { date: string } }[]) ?? []
        const deHoy = usoD1.filter((f) => f.dimensions.date === dia(hoy))
        // El tamaño más reciente de cada base.
        const ultimo = new Map<string, { date: string; bytes: number }>()
        for (const f of (c.tamano as { max: { databaseSizeBytes: number }; dimensions: { date: string; databaseId: string } }[]) ?? []) {
          const antes = ultimo.get(f.dimensions.databaseId)
          if (!antes || f.dimensions.date > antes.date) ultimo.set(f.dimensions.databaseId, { date: f.dimensions.date, bytes: f.max.databaseSizeBytes })
        }
        const suma = (l: typeof usoD1, k: 'rowsRead' | 'rowsWritten') => l.reduce((n, f) => n + f.sum[k], 0)
        return { leidasHoy: suma(deHoy, 'rowsRead'), escritasHoy: suma(deHoy, 'rowsWritten'), leidasMes: suma(usoD1, 'rowsRead'), escritasMes: suma(usoD1, 'rowsWritten'), bytes: [...ultimo.values()].reduce((n, u) => n + u.bytes, 0) }
      }),
      parte('R2', async () => {
        const c = await graphql(
          token,
          deLaCuenta(
            cuenta,
            `ops: r2OperationsAdaptiveGroups(limit: 10000, filter: { datetime_geq: ${t(inicioMes)}, datetime_leq: ${t(ahora)} }) { sum { requests } dimensions { actionType } }
             tamano: r2StorageAdaptiveGroups(limit: 1000, filter: { datetime_geq: ${t(new Date(ahora.getTime() - 86_400_000))}, datetime_leq: ${t(ahora)} }, orderBy: [datetime_DESC]) { max { objectCount payloadSize metadataSize } dimensions { bucketName datetime } }`
          )
        )
        let claseA = 0
        let claseB = 0
        for (const f of (c.ops as { sum: { requests: number }; dimensions: { actionType: string } }[]) ?? []) {
          if (CLASE_A.has(f.dimensions.actionType)) claseA += f.sum.requests
          else if (CLASE_B.has(f.dimensions.actionType)) claseB += f.sum.requests
        }
        // Lo más reciente de cada bucket (vienen del más nuevo al más viejo).
        const buckets = new Map<string, { bytes: number; objetos: number }>()
        for (const f of (c.tamano as { max: { objectCount: number; payloadSize: number; metadataSize: number }; dimensions: { bucketName: string } }[]) ?? [])
          if (!buckets.has(f.dimensions.bucketName)) buckets.set(f.dimensions.bucketName, { bytes: f.max.payloadSize + f.max.metadataSize, objetos: f.max.objectCount })
        const porBucket = [...buckets].map(([nombre, b]) => ({ nombre, ...b })).sort((a, b) => b.bytes - a.bytes)
        return { bytes: porBucket.reduce((n, b) => n + b.bytes, 0), objetos: porBucket.reduce((n, b) => n + b.objetos, 0), claseA, claseB, porBucket }
      })
    ])
    return { uso: { ...(peticiones ? { peticiones } : {}), ...(d1 ? { d1 } : {}), ...(r2 ? { r2 } : {}) }, errores }
  }

  let guardado: { cuando: number; datos: NubeAdmin } | null = null
  async function panel(fresco: boolean): Promise<NubeAdmin> {
    const c = leer()
    const plan = c.plan ?? 'gratis'
    if (!c.token || !c.cuenta) return { configurado: false, plan }
    const ahora = o.ahora?.() ?? new Date()
    // Lo leído hace poco vale; si solo cambió el plan, se vuelve a calcular con lo mismo.
    if (!fresco && guardado && Date.now() - guardado.cuando < CADA)
      return guardado.datos.plan === plan ? guardado.datos : { ...guardado.datos, plan, ...resumen(guardado.datos.uso ?? {}, plan, ahora) }
    const [{ uso: u, errores }, almacen] = await Promise.all([
      uso(c.token, c.cuenta, ahora),
      o.almacen(fresco).then(
        (a) => ({ a }),
        (e: unknown) => ({ error: `Qué ocupa R2: ${e instanceof Error ? e.message : String(e)}` })
      )
    ])
    const datos: NubeAdmin = {
      configurado: true,
      plan,
      cuenta: c.cuenta,
      uso: u,
      ...resumen(u, plan, ahora),
      ...('a' in almacen ? { almacen: almacen.a } : {}),
      errores: [...errores, ...('error' in almacen ? [almacen.error] : [])],
      leido: new Date().toISOString()
    }
    guardado = { cuando: Date.now(), datos }
    return datos
  }

  async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    if (url.pathname !== '/api/admin/nube' && !url.pathname.startsWith('/api/admin/nube/')) return false
    if (!o.creador()) return enviar(res, 404, { error: 'No existe' })
    const metodo = req.method ?? 'GET'
    try {
      if (url.pathname === '/api/admin/nube' && metodo === 'GET') return enviar(res, 200, await panel(url.searchParams.has('fresco')))
      if (url.pathname === '/api/admin/nube/token' && metodo === 'POST') {
        const { token, cuenta } = await cuerpo<{ token?: unknown; cuenta?: unknown }>(req)
        const limpio = String(token ?? '').trim()
        if (!limpio) return enviar(res, 400, { error: 'Pega el token de Cloudflare.' })
        const id = await cuentaDe(limpio, typeof cuenta === 'string' ? cuenta : undefined)
        // Se prueba antes de guardarlo: una consulta chica de hoy.
        await graphql(limpio, deLaCuenta(id, `workersInvocationsAdaptive(limit: 1, filter: { datetime_geq: ${JSON.stringify(new Date(Date.now() - 3_600_000).toISOString())} }) { sum { requests } }`))
        escribir({ ...leer(), token: limpio, cuenta: id })
        guardado = null
        return enviar(res, 200, await panel(true))
      }
      if (url.pathname === '/api/admin/nube/plan' && metodo === 'POST') {
        const { plan } = await cuerpo<{ plan?: unknown }>(req)
        escribir({ ...leer(), plan: plan === 'pago' ? 'pago' : 'gratis' })
        return enviar(res, 200, await panel(false))
      }
      if (url.pathname === '/api/admin/nube/olvidar' && metodo === 'POST') {
        rmSync(archivo, { force: true })
        guardado = null
        return enviar(res, 200, { configurado: false, plan: 'gratis' } satisfies NubeAdmin)
      }
    } catch (e) {
      return enviar(res, 400, { error: e instanceof Error ? e.message : String(e) })
    }
    return false
  }

  return { api }
}
