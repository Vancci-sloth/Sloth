import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type DatosUgc, LLAVES_UGC, PROVEEDORES_UGC, type ProveedorUgc, resumenUgc, variableUgc, variableUgcSegunda } from '../shared/ugc.ts'
import type { CuentaUgc } from '../shared/types.ts'
import { escribir, leer } from './opciones.ts'
import { entradoUgc, tokenUgc } from './ugc-oauth.ts'
import { guardar } from './disco.ts'
import { cabeceraHedra } from './ugc-adaptadores.ts'

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Los proveedores de video UGC (`shared/ugc.ts`): su llave, probada contra su propia API antes de guardarla, y lo que
 * esa prueba dice de la cuenta (saldo, plan, cuántos modelos). La llave va a las variables del usuario, como las de
 * Opciones (`opciones.ts`), para que los scripts de las skills la lean también fuera de Sloth.
 *
 * `PRUEBAS` es lo único que cambia por proveedor: a qué URL se pregunta, con qué cabecera y qué se saca de la respuesta.
 * Un proveedor sin prueba guarda la llave sin comprobarla, y lo dice en Opciones.
 */
interface Prueba {
  /** Un GET barato y sin efectos: la cuenta, el saldo o el catálogo. Función, si lleva la fecha de hoy. */
  url: string | (() => string)
  cabecera(llave: string, segunda?: string): Record<string, string>
  /** La otra forma de mandar la llave, si la primera da 401: D-ID la acepta cruda o en base64, y no dice cuál. */
  otra?(llave: string, segunda?: string): Record<string, string>
  /** Lo que se saca de la respuesta, en números (`DatosUgc`). Sin esto, solo se dice que la llave vale. */
  leer?(datos: any): DatosUgc | undefined
}

const PRUEBAS: Record<string, Prueba> = {}

/** Registra la prueba de un proveedor; se llama abajo, una vez por proveedor que sepa probarse. */
const probar = (id: string, prueba: Prueba) => (PRUEBAS[id] = prueba)

// ─── Plataformas que alojan modelos ──────────────────────────────────────────

probar('fal', {
  // Su facturación: no gasta nada y da el saldo. La llave necesita el permiso de lectura de facturación.
  url: 'https://api.fal.ai/v1/account/billing?expand=credits',
  cabecera: (l) => ({ Authorization: `Key ${l}` }),
  leer: (d) => {
    const saldo = d?.credits?.current_balance
    if (typeof saldo === 'number') return { saldo, unidad: d.credits.currency ?? 'USD', quien: d.username }
    return d?.username ? { quien: d.username } : undefined
  }
})

probar('replicate', {
  url: 'https://api.replicate.com/v1/account',
  cabecera: (l) => ({ Authorization: `Bearer ${l}` }),
  leer: (d) => (d?.username ? { quien: d.username } : undefined)
})

probar('segmind', {
  // Sus propios docs lo dan como la forma de comprobar la llave: no gasta créditos.
  url: 'https://api.segmind.com/v1/get-user-credits',
  cabecera: (l) => ({ 'x-api-key': l }),
  leer: (d) => {
    if (typeof d?.credits !== 'number') return undefined
    const gratis = typeof d['free-credits'] === 'number' && d['free-credits'] > 0 ? `y ${Math.round(d['free-credits'])} créditos gratis aparte` : undefined
    return { saldo: d.credits, unidad: 'créditos', aviso: gratis }
  }
})

// ─── Modelos de video ────────────────────────────────────────────────────────

probar('runway', {
  url: 'https://api.dev.runwayml.com/v1/organization',
  cabecera: (l) => ({ Authorization: `Bearer ${l}`, 'X-Runway-Version': '2024-11-06' }),
  leer: (d) => (typeof d?.creditBalance === 'number' ? { saldo: d.creditBalance, unidad: 'créditos' } : undefined)
})

probar('minimax', {
  // Su v2 contesta con códigos HTTP de verdad (401 si la llave no vale); la v1 los mete dentro del cuerpo. No publica saldo.
  url: 'https://api.minimax.io/v2/query/video_generation',
  cabecera: (l) => ({ Authorization: `Bearer ${l}` }),
  leer: () => undefined
})

probar('kling', {
  // Sus propios documentos dicen que este es gratis. Pide un rango de fechas: el último mes.
  url: () => `https://api-singapore.klingai.com/account/costs?start_time=${Date.now() - 30 * 24 * 3600_000}&end_time=${Date.now()}`,
  cabecera: (l) => ({ Authorization: `Bearer ${l}` }),
  leer: (d) => {
    const packs = d?.data?.resource_pack_subscribe_infos
    if (!Array.isArray(packs) || !packs.length) return undefined
    const vivos = packs.filter((q: any) => q?.status === 'online')
    const cuales = vivos.length ? vivos : packs
    const quedan = cuales.reduce((t: number, q: any) => t + (Number(q?.remaining_quantity) || 0), 0)
    const de = cuales.reduce((t: number, q: any) => t + (Number(q?.total_quantity) || 0), 0)
    // Kling avisa de que lo que queda lleva 12 h de retraso.
    return { saldo: quedan, total: de || undefined, unidad: 'créditos', aviso: `En ${cuales.length} ${cuales.length === 1 ? 'paquete' : 'paquetes'}. Kling lo publica con 12 h de retraso.` }
  }
})

probar('pika', {
  url: 'https://api.dev.pika.art/billing/balance',
  cabecera: (l) => ({ 'X-API-Key': l }),
  leer: (d) => {
    const micro = typeof d?.balance_micro_usd === 'number' ? d.balance_micro_usd : d?.postpaid?.cycle?.remaining_micro_usd
    return typeof micro === 'number' ? { saldo: micro / 1_000_000, unidad: 'USD' } : undefined
  }
})

probar('magichour', {
  url: 'https://api.magichour.ai/v1/account',
  cabecera: (l) => ({ Authorization: `Bearer ${l}` }),
  leer: (d) => (typeof d?.credits === 'number' ? { saldo: d.credits, unidad: 'créditos', plan: d.tier } : undefined)
})

// ─── Avatares y lip-sync ─────────────────────────────────────────────────────

probar('hedra', {
  // Su monedero de API (v3), en dólares y aparte de los créditos de su plan Studio.
  url: 'https://api.hedra.com/v3/balance',
  // La misma cabecera con que el estudio genera (`cabeceraHedra`): lo que aquí se da por bueno es lo que allí se manda.
  // Y la otra forma, por si la llave no era de las de `id:secreto`.
  cabecera: (l) => cabeceraHedra(l),
  otra: (l) => ({ Authorization: `Bearer ${l}` }),
  leer: (d) => (typeof d?.balance === 'number' ? { saldo: d.balance, unidad: d.currency ?? 'USD' } : undefined)
})

probar('heygen', {
  // Dice de quién es la llave y, según cómo pague, su saldo o sus créditos del mes.
  url: 'https://api.heygen.com/v3/users/me',
  cabecera: (l) => ({ 'X-Api-Key': l }),
  leer: (d) => {
    const u = d?.data
    if (!u) return undefined
    const comun = { plan: u.plan, quien: u.username }
    if (typeof u.remaining_balance === 'number') return { ...comun, saldo: u.remaining_balance, unidad: u.currency === 'credits' ? 'créditos' : 'USD' }
    const premium = u.credits?.premium_credits
    if (typeof premium?.remaining === 'number') return { ...comun, saldo: premium.remaining, total: premium.total, unidad: 'créditos' }
    if (typeof u.remaining_credits === 'number') return { ...comun, saldo: u.remaining_credits, unidad: 'créditos' }
    return u.username ? comun : undefined
  }
})

probar('did', {
  url: 'https://api.d-id.com/credits',
  // Su llave es `usuario:clave`. Sus docs se contradicen en si va cruda o en base64: se prueban las dos.
  cabecera: (l) => ({ Authorization: `Basic ${l}` }),
  otra: (l) => ({ Authorization: `Basic ${Buffer.from(l).toString('base64')}` }),
  leer: (d) => (typeof d?.remaining === 'number' ? { saldo: d.remaining, total: typeof d.total === 'number' ? d.total : undefined, unidad: 'créditos' } : undefined)
})

probar('tavus', {
  url: 'https://tavusapi.com/v2/faces?limit=1',
  cabecera: (l) => ({ 'x-api-key': l }),
  leer: (d) => (typeof d?.total_count === 'number' ? { saldo: d.total_count, unidad: d.total_count === 1 ? 'réplica' : 'réplicas' } : undefined)
})

probar('sync', {
  // Su catálogo: lo más barato que pide la llave. No publica saldo.
  url: 'https://api.sync.so/v2/models',
  cabecera: (l) => ({ 'x-api-key': l }),
  leer: () => undefined
})

// ─── Anuncios UGC ────────────────────────────────────────────────────────────

probar('creatify', {
  url: 'https://api.creatify.ai/api/remaining_credits/',
  // Las dos partes: el id de la cuenta y la llave.
  cabecera: (l, s) => ({ 'X-API-ID': s ?? '', 'X-API-KEY': l }),
  leer: (d) => (typeof d?.remaining_credits === 'number' ? { saldo: d.remaining_credits, unidad: 'créditos', quien: d.account_name } : undefined)
})

probar('arcads', {
  // HTTP Basic con el id y el secreto de su panel. El saldo lo comparten la app y la API.
  url: 'https://external-api.arcads.ai/v1/credits',
  cabecera: (l, s) => ({ Authorization: `Basic ${Buffer.from(`${s ?? ''}:${l}`).toString('base64')}` }),
  leer: (d) => (typeof d?.creditsRemaining === 'number'
    ? { saldo: d.creditsRemaining, total: typeof d.creditsIncluded === 'number' ? d.creditsIncluded : undefined, unidad: 'créditos', plan: d.plan }
    : undefined)
})

probar('captions', {
  // Su API se llama Mirage y vive en otro dominio. No publica saldo: el catálogo solo dice si la llave vale.
  url: 'https://api.mirage.app/v1/videos/captions/templates',
  cabecera: (l) => ({ 'x-api-key': l }),
  leer: () => undefined
})

probar('akool', {
  url: 'https://openapi.akool.com/api/open/v3/faceswap/quota/info',
  cabecera: (l) => ({ 'x-api-key': l }),
  leer: (d) => (typeof d?.data?.credit === 'number' ? { saldo: d.data.credit, unidad: 'créditos' } : undefined)
})

/** Los proveedores que Sloth sabe probar contra su API. Lo comprueba `ugc.test.ts`: ninguno puede sobrar. */
export const PROBADOS = () => Object.keys(PRUEBAS)

/**
 * Las llaves de cada proveedor. Se pueden tener varias, como las cuentas de Claude o de Antigravity: una por cuenta,
 * y Sloth trabaja con la que esté en uso. Cada una vive en su propia variable del usuario (`shared/ugc.ts`), que
 * es donde ya estaban; la primera sigue sin número, para que las skills que la leen no se enteren del cambio.
 *
 * Aquí, en disco, solo va qué huecos están ocupados y cuál está en uso: ninguna llave sale de las variables.
 */
const LISTAS = join(APP, 'data', 'ugc-llaves.json')

interface ListaUgc {
  activa: number
  cuentas: number[]
}

const listas = (): Record<string, ListaUgc> => {
  try {
    return JSON.parse(readFileSync(LISTAS, 'utf8'))
  } catch {
    return {}
  }
}

/** Los huecos de un proveedor. Sin archivo, la llave de siempre es la primera: así se migra sola. */
function listaUgc(id: string): ListaUgc {
  const l = listas()[id]
  if (l?.cuentas?.length) return l
  return leer(variableUgc(id)) ? { activa: 1, cuentas: [1] } : { activa: 1, cuentas: [] }
}

function guardarLista(id: string, l: ListaUgc | undefined) {
  const todas = listas()
  if (l?.cuentas.length) todas[id] = l
  else delete todas[id]
  mkdirSync(dirname(LISTAS), { recursive: true })
  guardar(LISTAS, JSON.stringify(todas, null, 2))
}

/** La llave de un hueco, o la que esté en uso. '' si no hay. */
export const llaveUgc = (id: string, n = listaUgc(id).activa) => leer(variableUgc(id, n))
/** La segunda parte (el id de la cuenta), para los que piden dos. */
export const segundaUgc = (id: string, n = listaUgc(id).activa) => leer(variableUgcSegunda(id, n))

const final = (v: string) => (v ? v.slice(-4) : '')

/**
 * Con qué habla Sloth con ese proveedor: su sesión si entraste con tu cuenta, y si no, la llave en uso. Es lo que
 * usará el estudio de UGC para generar, no solo la prueba de aquí.
 */
export async function credencialUgc(id: string): Promise<string> {
  const llave = llaveUgc(id)
  try {
    return (await tokenUgc(id)) || llave
  } catch (e) {
    // La sesión se acabó o no se pudo renovar, pero hay una llave guardada: se sigue con ella en vez de fallar.
    if (llave) return llave
    throw e
  }
}

/** Lo que Opciones ve de cada proveedor: sus llaves, cuál está en uso y lo que contó la última prueba de cada una. */
export function cuentasUgc(): Record<string, CuentaUgc> {
  return Object.fromEntries(
    PROVEEDORES_UGC.map((p) => {
      const l = listaUgc(p.id)
      const entrado = !!p.oauth && entradoUgc(p.id)
      const llaves = l.cuentas
        .filter((n) => leer(variableUgc(p.id, n)))
        .map((n) => {
          const datos = contado[`${p.id}:${n}`]
          return { n, final: final(leer(variableUgc(p.id, n))), datos, estado: datos && (resumenUgc(datos) || undefined) }
        })
      return [p.id, { llaves, activa: llaves.some((x) => x.n === l.activa) ? l.activa : llaves[0]?.n, prueba: !!PRUEBAS[p.id], oauth: !!p.oauth, entrado }]
    })
  )
}

/** Lo que contó la última prueba de cada llave, mientras viva el servidor. */
const contado: Record<string, DatosUgc> = {}

/** Anota (o borra) lo que acaba de contar la API, con la hora, que es lo que el panel enseña como «Preguntado». */
function anotar(id: string, n: number, datos: DatosUgc | undefined) {
  if (datos && Object.values(datos).some((v) => v !== undefined)) contado[`${id}:${n}`] = { ...datos, cuando: Date.now() }
  else delete contado[`${id}:${n}`]
}

/**
 * Prueba la llave contra la API del proveedor. Devuelve lo que enseñar de la cuenta, o lanza con el motivo. Un
 * proveedor sin prueba devuelve `undefined` sin pedir nada: su llave se guarda tal cual.
 */
async function pedir(p: ProveedorUgc, llave: string, segunda?: string): Promise<DatosUgc | undefined> {
  const prueba = PRUEBAS[p.id]
  if (!prueba) return undefined
  const url = typeof prueba.url === 'function' ? prueba.url() : prueba.url
  const preguntar = async (cabecera: Record<string, string>) => {
    try {
      return await fetch(url, { headers: { accept: 'application/json', ...cabecera } })
    } catch (error) {
      throw new Error(`No se pudo hablar con ${p.nombre}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  let res = await preguntar(prueba.cabecera(llave, segunda))
  // La otra forma de mandarla, por si la primera no era la suya (D-ID).
  if ((res.status === 401 || res.status === 403) && prueba.otra) res = await preguntar(prueba.otra(llave, segunda))
  // 401 y 403 son la llave; 404 y 422 quieren decir que la llave valió y lo que falló fue lo que se pidió.
  if (res.status === 401 || res.status === 403) throw new Error(`${p.nombre} no aceptó esa llave. Revísala y sus permisos.`)
  if (res.status === 429) throw new Error(`${p.nombre} está saturado ahora mismo. Prueba en un momento.`)
  if (!res.ok && res.status !== 404 && res.status !== 422 && res.status !== 400) throw new Error(`${p.nombre} respondió ${res.status}.`)
  if (!prueba.leer || !res.ok) return undefined
  const datos = await res.json().catch(() => null)
  return prueba.leer(datos) ?? undefined
}

const proveedorDe = (id: string): ProveedorUgc => {
  const p = PROVEEDORES_UGC.find((u) => u.id === id)
  if (!p) throw new Error(`No conocemos el proveedor «${id}».`)
  return p
}

/**
 * Añade una llave a un proveedor, probándola antes, y la deja en uso. Si ya tenías otras, se queda al lado: no pisa
 * ninguna. Con `n` se cambia la de ese hueco, que es lo que hace «Cambiar de llave».
 */
export async function agregarLlaveUgc(id: string, llave: string, segunda?: string | null, n?: number): Promise<Record<string, CuentaUgc>> {
  const p = proveedorDe(id)
  const l = listaUgc(id)
  const hueco = n ?? [...Array(LLAVES_UGC).keys()].map((i) => i + 1).find((i) => !l.cuentas.includes(i))
  if (!hueco) throw new Error(`Ya tienes ${LLAVES_UGC} llaves de ${p.nombre}, que es el tope. Quita una para añadir otra.`)
  anotar(id, hueco, await pedir(p, llave, segunda ?? undefined))
  escribir(variableUgc(id, hueco), llave)
  if (p.segunda) escribir(variableUgcSegunda(id, hueco), segunda ?? null)
  guardarLista(id, { activa: hueco, cuentas: l.cuentas.includes(hueco) ? l.cuentas : [...l.cuentas, hueco] })
  return cuentasUgc()
}

/** Quita una llave. Si era la que estaba en uso, pasa a usarse la primera que quede. */
export function quitarLlaveUgc(id: string, n: number): Record<string, CuentaUgc> {
  const p = proveedorDe(id)
  const l = listaUgc(id)
  const quedan = l.cuentas.filter((x) => x !== n)
  escribir(variableUgc(id, n), null)
  if (p.segunda) escribir(variableUgcSegunda(id, n), null)
  anotar(id, n, undefined)
  guardarLista(id, quedan.length ? { activa: l.activa === n ? quedan[0] : l.activa, cuentas: quedan } : undefined)
  return cuentasUgc()
}

/** Trabaja con esta llave desde ahora. */
export function usarLlaveUgc(id: string, n: number): Record<string, CuentaUgc> {
  proveedorDe(id)
  const l = listaUgc(id)
  if (!l.cuentas.includes(n) || !leer(variableUgc(id, n))) throw new Error('Esa llave ya no está.')
  guardarLista(id, { ...l, activa: n })
  return cuentasUgc()
}

/** Vuelve a preguntar con lo que ya está guardado (tu sesión o una llave): para ver el saldo sin volver a pegarla. */
export async function mirarUgc(id: string, n?: number): Promise<Record<string, CuentaUgc>> {
  const p = proveedorDe(id)
  const hueco = n ?? listaUgc(id).activa
  // Con sesión abierta se pregunta con ella, que es con lo que Sloth va a generar.
  const llave = n === undefined ? await credencialUgc(id) : llaveUgc(id, hueco)
  if (!llave) throw new Error(`No hay con qué hablar con ${p.nombre}: entra con tu cuenta o pega su llave.`)
  anotar(id, hueco, await pedir(p, llave, segundaUgc(id, hueco) || undefined))
  return cuentasUgc()
}
