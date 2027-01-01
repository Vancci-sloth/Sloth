/**
 * El fondo de la comunidad: la mitad de los apoyos de Sloth que cobra Stripe (la tarjeta: las suscripciones, el año y el
 * apoyo de una vez, no otros cobros de la cuenta como un link de pago) de un corte al siguiente, ya sin su
 * comisión, sin lo devuelto y sin el IVA, se reparte en cada corte entre quienes comparten en Estilos lo que la gente
 * usa (los puntos de `tienda.ts`) y quisieron participar con su Binance ID (`reparto.ts`). Lo decidió el creador el 13
 * de noviembre de 2026. Arriba de la comunidad sale cuánto va, en vivo, y el paso a paso para participar
 * (`web/src/Fondo.tsx`).
 *
 * El primer reparto es el 1 de enero de 2027 y junta lo que entra desde que el fondo se anunció (`DESDE`, el 15 de
 * noviembre de 2026): así quien quiera participar tiene tiempo de hacer su estilo. Lo que Stripe había cobrado antes no
 * cuenta: es del creador. De ahí en adelante se corta y se reparte todo el día 25 (`CORTE`, `periodoFondo`): el segundo, el
 * 25 de febrero de 2027, con lo que entra desde el 1 de enero; después, cada mes.
 *
 * - `GET /comunidad/fondo`: el periodo y lo que se lleva la comunidad, por moneda.
 *
 * Lo cobrado sale de los movimientos del saldo de Stripe (`balance_transactions`) del periodo, que ya vienen sin su
 * comisión, y solo de los que son de Sloth (`deSloth`). El IVA no viene ahí: los precios lo llevan dentro (Stripe Tax, `tax_behavior: inclusive`), así que se saca
 * qué parte de lo cobrado en el mes fue impuesto, de las sesiones de los pagos sueltos y de las facturas de los
 * mensuales (`proporcionDeImpuesto`), y se quita en esa misma proporción. Se lee a lo más cada minuto (en la memoria del
 * isolate).
 */
import type { FondoComunidad } from '../../shared/types.ts'
import { guardado } from './guardado.ts'
import type { Env } from './index.ts'
import { stripe } from './stripe.ts'
import { mesDe } from './voz-mensual.ts'

/** La parte de la comunidad. */
export const PARTE = 0.5
/** Lo que entra y sale con los apoyos: cobros, devoluciones, contracargos y comisiones sueltas. Los retiros al banco no. */
const CUENTAN = new Set(['charge', 'refund', 'dispute', 'dispute_reversal', 'fee', 'refund_failure', 'partial_capture_reversal'])
const CADA = 60_000
/** Lo más que se pagina de cada lista: 5.000 movimientos al mes. */
const PAGINAS = 50

export interface Movimiento {
  /** Lo que entró o salió (negativo en una devolución o una comisión suelta), lo que se quedó Stripe y lo que queda. */
  amount: number
  fee: number
  net: number
  currency: string
  reporting_category: string
  /** De dónde viene, abierto (`expand[]=data.source`): el cobro, la devolución o el contracargo, con su pago. */
  source?: string | { payment_intent?: string | null } | null
}

/**
 * Si un movimiento es de Sloth: su pago (`payment_intent`) es de un apoyo, y no de un link de pago u otro cobro de la
 * cuenta de Stripe, que no entran al fondo (decisión del creador, 20 de noviembre de 2026). Las comisiones sueltas
 * (`fee`, de Stripe Tax y Billing) no dicen de qué cobro son y se quitan igual.
 */
export function deSloth(m: Pick<Movimiento, 'reporting_category' | 'source'>, pagos: Set<string>): boolean {
  if (m.reporting_category === 'fee') return true
  const pago = m.source && typeof m.source === 'object' ? m.source.payment_intent : null
  return !!pago && pagos.has(pago)
}

/** Lo que es devolver: devoluciones y contracargos (y lo que regresa de ellos). */
const DEVUELTO = new Set(['refund', 'dispute', 'dispute_reversal', 'refund_failure', 'partial_capture_reversal'])

/** Un pago, para saber cuánto fue impuesto: lo cobrado y su impuesto (en la misma moneda), y cuánto pesa (en la del precio). */
export interface Cobrado {
  total: number
  impuesto: number
  peso: number
}

/**
 * Las cuentas del fondo de unos movimientos, por moneda y en unidades (no centavos): lo cobrado, la comisión de Stripe,
 * lo devuelto, el impuesto (`impuesto`, la proporción de lo cobrado que lo fue, sobre lo que no se devolvió), lo que
 * queda y la mitad para la comunidad. Nada negativo; de la moneda con más, primero.
 */
export function cuentasDelFondo(movimientos: Movimiento[], impuesto = 0): FondoComunidad['cuentas'] {
  const por = new Map<string, { cobrado: number; comision: number; devuelto: number; neto: number }>()
  for (const m of movimientos) {
    if (!CUENTAN.has(m.reporting_category)) continue
    const c = por.get(m.currency) ?? { cobrado: 0, comision: 0, devuelto: 0, neto: 0 }
    if (m.reporting_category === 'charge') c.cobrado += m.amount
    else if (DEVUELTO.has(m.reporting_category)) c.devuelto -= m.amount
    // Una comisión suelta (la de Stripe Tax o Billing) va en `amount`, negativa.
    if (m.reporting_category === 'fee') c.comision -= m.amount
    c.comision += m.fee
    c.neto += m.net
    por.set(m.currency, c)
  }
  const parte = Math.min(Math.max(impuesto, 0), 1)
  // Hacia abajo, pero sin que el redondeo de los decimales quite un centavo (499.9999… es 500).
  const abajo = (centavos: number) => Math.max(0, Math.floor(centavos + 1e-6)) / 100
  return [...por]
    .map(([moneda, c]) => {
      const iva = Math.max(0, Math.round((c.cobrado - c.devuelto) * parte))
      const queda = Math.max(0, c.neto - iva)
      return {
        moneda: moneda.toUpperCase(),
        cobrado: abajo(c.cobrado),
        comision: abajo(c.comision),
        devuelto: abajo(c.devuelto),
        impuesto: abajo(iva),
        neto: abajo(queda),
        comunidad: abajo(queda * PARTE)
      }
    })
    .filter((c) => c.cobrado > 0)
    .sort((a, b) => b.comunidad - a.comunidad)
}

/** Lo que se lleva la comunidad, de sus cuentas. */
export const montosDe = (cuentas: FondoComunidad['cuentas']): FondoComunidad['montos'] =>
  cuentas.filter((c) => c.comunidad > 0).map((c) => ({ moneda: c.moneda, monto: c.comunidad }))

/**
 * Qué parte de lo cobrado fue impuesto: la de cada pago (su impuesto entre su total, que no depende de la moneda en que
 * se pagó), pesada por lo que vale en la moneda del precio. Sin pagos, nada.
 */
export function proporcionDeImpuesto(pagos: Cobrado[]): number {
  let impuesto = 0
  let peso = 0
  for (const p of pagos) {
    if (!(p.total > 0) || !(p.peso > 0)) continue
    impuesto += (Math.min(Math.max(p.impuesto, 0), p.total) / p.total) * p.peso
    peso += p.peso
  }
  return peso ? impuesto / peso : 0
}

/** El día 1 a las 00:00 de Ciudad de México (UTC-6 todo el año desde 2022), en segundos. */
export function inicioDelMes(periodo: string): number {
  const [anio, mes] = periodo.split('-').map(Number)
  return Date.UTC(anio, mes - 1, 1, 6) / 1000
}

/** El primer periodo del fondo, que se reparte el 1 de enero de 2027. */
export const PRIMER_PERIODO = '2026-12'
/**
 * Desde cuándo cuenta lo que entra, en segundos: el 15 de noviembre de 2026 a las 14:45 de Ciudad de México, cuando el
 * creador lo fijó. Lo cobrado antes, también lo de noviembre, es suyo y no entra al fondo.
 */
export const DESDE = Date.UTC(2026, 10, 15, 20, 45) / 1000
const PERIODO = /^\d{4}-(0[1-9]|1[0-2])$/

/** El día de cada mes en que se corta el periodo y se reparte (decisión del creador, 1 de enero de 2027). */
export const CORTE = 25
/** El segundo periodo: del primer corte (el 1 de enero de 2027) al 25 de febrero. Desde ahí, de un 25 al siguiente. */
const SEGUNDO_PERIODO = '2027-01'
/** Las 00:00 de un día en Ciudad de México, en segundos. `mes` de 1 a 12; el 13 es enero del año siguiente. */
const medianoche = (anio: number, mes: number, dia: number) => Date.UTC(anio, mes - 1, dia, 6) / 1000

/**
 * El periodo del fondo al que cuenta una fecha. Se llama como el mes en que empieza: `2027-02` va del 25 de febrero al 25
 * de marzo. Los dos primeros no empiezan en 25: todo lo de antes del primer corte es `PRIMER_PERIODO`, y lo de ahí al
 * 25 de febrero, `SEGUNDO_PERIODO`.
 */
export function periodoFondo(ahora = new Date()): string {
  if (ahora.getTime() / 1000 < inicioDelMes(SEGUNDO_PERIODO)) return PRIMER_PERIODO
  const local = new Date(ahora.getTime() - 6 * 3600_000)
  // Antes del corte, el periodo empezó el mes pasado.
  const empezo = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - (local.getUTCDate() < CORTE ? 1 : 0), 1))
  const p = empezo.toISOString().slice(0, 7)
  return p < SEGUNDO_PERIODO ? SEGUNDO_PERIODO : p
}

/** Si es un periodo del fondo: un mes, del primero en adelante. */
export const esPeriodo = (p: string) => PERIODO.test(p) && p >= PRIMER_PERIODO

/** De cuándo a cuándo (en segundos) entra lo de un periodo: de un corte al siguiente, que es cuando se reparte. */
export function tramoDe(periodo: string): { desde: number; hasta: number } {
  const [anio, mes] = periodo.split('-').map(Number)
  if (periodo === PRIMER_PERIODO) return { desde: DESDE, hasta: inicioDelMes(SEGUNDO_PERIODO) }
  return { desde: periodo === SEGUNDO_PERIODO ? inicioDelMes(periodo) : medianoche(anio, mes, CORTE), hasta: medianoche(anio, mes + 1, CORTE) }
}

const enMexico = (segundos: number, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('es-MX', { ...o, timeZone: 'America/Mexico_City' }).format(new Date(segundos * 1000))
/** «25 de febrero». */
export const diaDe = (segundos: number) => enMexico(segundos, { day: 'numeric', month: 'long' })

/** Cómo se llama un periodo, por sus días: «1 de enero al 24 de febrero de 2027»; el primero, «noviembre y diciembre de 2026». */
export function nombreDe(periodo: string): string {
  if (periodo === PRIMER_PERIODO) return `noviembre y ${mesDe(periodo)}`
  const { desde, hasta } = tramoDe(periodo)
  const ultimo = hasta - 1
  const [a, b] = [desde, ultimo].map((s) => enMexico(s, { year: 'numeric' }))
  return `${diaDe(desde)}${a === b ? '' : ` de ${a}`} al ${diaDe(ultimo)} de ${b}`
}

/** Los periodos del fondo, del primero al de `ahora`. */
export function periodosHasta(ahora = new Date()): string[] {
  const lista: string[] = []
  const fin = periodoFondo(ahora)
  for (let [anio, mes] = PRIMER_PERIODO.split('-').map(Number); ; mes === 12 ? (anio++, (mes = 1)) : mes++) {
    const p = `${anio}-${String(mes).padStart(2, '0')}`
    lista.push(p)
    if (p >= fin) return lista
  }
}

/**
 * La versión de la API con que se leen las facturas y los movimientos: en ella la factura dice su pago
 * (`payment_intent`), que desde la de 2025-03-31 ya no trae.
 */
const VERSION = '2024-06-20'
/** Cuánto atrás se buscan los pagos de Sloth, para reconocer la devolución o el contracargo de uno de meses antes. */
const ATRAS = 120 * 24 * 3600
/** Desde cuándo cobra Stripe los apoyos de Sloth: el 6 de noviembre de 2026. */
const INICIO = Date.UTC(2026, 10, 6) / 1000

/** Todas las páginas de una lista de Stripe creadas en ese tramo. */
async function todos<T extends { id: string }>(env: Env, ruta: string, tramo: { desde: number; hasta: number }, extra: Record<string, string> = {}, version?: string): Promise<T[]> {
  const lista: T[] = []
  let despues = ''
  for (let i = 0; i < PAGINAS; i++) {
    const q = new URLSearchParams({ 'created[gte]': String(tramo.desde), 'created[lt]': String(tramo.hasta), limit: '100', ...extra, ...(despues ? { starting_after: despues } : {}) })
    const r = await stripe<{ data: T[]; has_more: boolean }>(env, 'GET', `${ruta}?${q}`, undefined, version)
    lista.push(...r.data)
    if (!r.has_more || !r.data.length) break
    despues = r.data[r.data.length - 1].id
  }
  return lista
}

export interface Sesion {
  id: string
  created: number
  mode: string
  payment_status: string
  /** La licencia que la abrió (`sesionStripe`); un link de pago no la trae. */
  client_reference_id?: string | null
  payment_link?: string | null
  payment_intent?: string | null
  amount_total: number | null
  total_details?: { amount_tax?: number } | null
  currency_conversion?: { amount_total: number } | null
}
export interface Factura {
  id: string
  created: number
  total: number
  payment_intent?: string | null
  /** Lo de la suscripción: las de Sloth llevan su licencia (`subscription_data[metadata][licencia]`). */
  subscription_details?: { metadata?: Record<string, string> | null } | null
  tax?: number | null
  total_taxes?: { amount: number }[] | null
}

/**
 * Los pagos de Sloth: los sueltos (el año, el apoyo de una vez) en las sesiones de Checkout que abrió una licencia, y los
 * mensuales (el primero y cada renovación) en las facturas de sus suscripciones. La sesión de un mensual no: su factura
 * ya lo cuenta. De ellos, `pagos` (para reconocer los movimientos) y, los del tramo, su impuesto.
 */
export function pagosDeSloth(sesiones: Sesion[], facturas: Factura[], tramo: { desde: number; hasta: number }): { pagos: Set<string>; cobrados: Cobrado[] } {
  const sueltos = sesiones.filter((s) => s.client_reference_id && !s.payment_link && s.mode === 'payment' && s.payment_status === 'paid')
  const mensuales = facturas.filter((f) => f.subscription_details?.metadata?.licencia)
  const enTramo = (c: number) => c >= tramo.desde && c < tramo.hasta
  return {
    pagos: new Set([...sueltos, ...mensuales].flatMap((p) => (p.payment_intent ? [p.payment_intent] : []))),
    cobrados: [
      ...sueltos
        .filter((s) => enTramo(s.created))
        .map((s) => ({ total: s.amount_total ?? 0, impuesto: s.total_details?.amount_tax ?? 0, peso: s.currency_conversion?.amount_total ?? s.amount_total ?? 0 })),
      // Desde la API de 2025-03-31 el impuesto va en `total_taxes`; antes, en `tax`.
      ...mensuales
        .filter((f) => enTramo(f.created))
        .map((f) => ({ total: f.total, impuesto: f.total_taxes ? f.total_taxes.reduce((s, t) => s + (t.amount ?? 0), 0) : (f.tax ?? 0), peso: f.total }))
    ]
  }
}

/** El fondo del periodo de `ahora`. */
export const fondo = (env: Env, ahora = new Date()): Promise<FondoComunidad> => fondoDe(env, periodoFondo(ahora), ahora)

/**
 * El fondo de un periodo: en vivo si sigue abierto, entero si ya cerró. Se lee de Stripe a lo más cada minuto para
 * todas las copias del Worker (`guardado.ts`): son hasta 150 páginas de Stripe, y se abre con la comunidad. Si Stripe no
 * contesta, sale lo último que se leyó.
 */
export async function fondoDe(env: Env, periodo: string, ahora = new Date()): Promise<FondoComunidad> {
  const tramo = tramoDe(periodo)
  const vacio: FondoComunidad = {
    periodo,
    mes: nombreDe(periodo),
    montos: [],
    cuentas: [],
    cierra: new Date(tramo.hasta * 1000).toISOString(),
    desde: new Date(tramo.desde * 1000).toISOString(),
    ...(periodo === PRIMER_PERIODO ? { primero: true } : {})
  }
  if (!env.STRIPE_SECRET_KEY) return vacio
  return guardado(env, `fondo:${periodo}`, async () => {
    const antes = { desde: Math.max(INICIO, tramo.desde - ATRAS), hasta: tramo.hasta }
    const [movimientos, sesiones, facturas] = await Promise.all([
      todos<Movimiento & { id: string }>(env, '/v1/balance_transactions', tramo, { 'expand[]': 'data.source' }, VERSION),
      todos<Sesion>(env, '/v1/checkout/sessions', antes, { status: 'complete' }),
      todos<Factura>(env, '/v1/invoices', antes, { status: 'paid' }, VERSION)
    ])
    const { pagos, cobrados } = pagosDeSloth(sesiones, facturas, tramo)
    const cuentas = cuentasDelFondo(
      movimientos.filter((m) => deSloth(m, pagos)),
      proporcionDeImpuesto(cobrados)
    )
    return { ...vacio, montos: montosDe(cuentas), cuentas }
  }, false, CADA)
}
