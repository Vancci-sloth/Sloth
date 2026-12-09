/**
 * La clave de la app que se vende (`VENTA`): la de una cuenta gratis, con la que se entra a la comunidad, o la de un
 * apoyo, que quita el recordatorio (`web/src/Licencia.tsx`). La Fábrica abre sin ella. El apoyo se paga en la página de La Fábrica,
 * que da la clave, o con tarjeta desde la tienda de estilos (`/api/licencia/apoyar`); la cuenta se crea aquí
 * (`/api/licencia/unirse`). El cobro es `licencias/`, un Worker de Cloudflare con
 * Stripe, Mercado Pago y cripto: aquí solo se le pregunta. Su respuesta llega firmada y se guarda en `data/licencia.json`. Sin
 * internet, vale hasta su `hasta` (una semana como mucho), y editar el archivo no la alarga. Se vuelve a preguntar al
 * abrir y cada 6 horas. Lo firmado dice también si su correo apoya hoy: cuando deja de hacerlo, los estilos que instaló
 * de la comunidad se cierran (`sinApoyo`) y se borran de esta computadora hasta que vuelve (`server/estilos-apoyo.ts`).
 */
import { execFile } from 'node:child_process'
import { createHash, createPublicKey, randomUUID, verify } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import type { Licencia } from '../shared/types.ts'
import { cuerpo, json as enviar } from './http.ts'
import { guardar } from './disco.ts'
import { preguntarAlRegistro } from './registro.ts'

import { COBRO } from '../shared/cobro.ts'
/** El Worker de `licencias/` (`shared/cobro.ts`). */
export { COBRO }
/** La llave con la que se comprueba lo que firma el cobro (la privada es su secreto `FIRMA`). */
const PUBLICA = createPublicKey({ key: Buffer.from('MCowBQYDK2VwAyEAlo09wigax6NbF1/ar4az15Aa70NhzL77nRXoqYH6p5M=', 'base64'), format: 'der', type: 'spki' })
const CADA = 6 * 3600_000
const SIN_CONEXION = 'No hay conexión con el cobro de La Fábrica. Revisa tu internet e intenta otra vez.'

/** `data/licencia.json`. `datos` es lo que firmó el cobro, en texto, tal cual. */
interface Archivo {
  clave?: string
  email?: string
  datos?: string
  firma?: string
  /** Solo si Windows no dio el id de esta computadora. */
  equipo?: string
}

/** Lo firmado (`firmada` en licencias/src/index.ts). */
interface Firmado extends Omit<Licencia, 'error'> {
  clave: string
  equipo: string
  hasta: string
  /** Si su correo apoya hoy. Un cobro de antes no lo dice. */
  apoya?: boolean
}

const correr = promisify(execFile)

class Rechazo extends Error {
  status: number
  constructor(status: number, mensaje: string) {
    super(mensaje)
    this.status = status
  }
}

/**
 * Con lo firmado `d`, si ya no hay con qué usar los estilos instalados de la comunidad, que son de quien apoya
 * (`Card.bloqueada`): sin nada firmado que valga (sin clave, o de otra computadora), con lo firmado vencido, o cuando el
 * cobro dice que su correo no apoya hoy (por el correo: quien apoyó desde la tienda sigue con la clave de su cuenta
 * gratis). Un cobro de antes, que no lo dice, no cierra nada.
 */
export const sinApoyoCon = (d: { hasta: string; apoya?: boolean } | undefined, ahora = Date.now()) => !d || ahora >= Date.parse(d.hasta) || d.apoya === false

/** `alCambiar`: cuando esta computadora deja de apoyar a La Fábrica o vuelve a hacerlo (`sinApoyo`). */
export function licencia(app: string, alCambiar?: (sinApoyo: boolean) => void) {
  const archivo = join(app, 'data', 'licencia.json')
  let a: Archivo = leer()
  // De Windows cada vez: copiada a otra computadora, la licencia no vale ahí hasta volver a preguntar, y cuenta como otra.
  // Sin detener el arranque, que preguntarle costaba 300 ms: lo que necesita saberlo espera a `listo`.
  let equipo = ''
  const listo = equipoDeEstaComputadora().then((id) => {
    equipo = id ?? a.equipo ?? nuevoEquipo()
  })
  let error = ''
  /**
   * Si esta computadora ya no tiene con qué usar los estilos que instaló de la comunidad (`sinApoyoCon`). Se mira cuando
   * acaba la primera pregunta al cobro (antes no se sabe: nada se cierra) y cada vez que se guarda lo que dijo.
   */
  let sinApoyo = false
  function mirarApoyo() {
    const ahora = sinApoyoCon(firmado())
    if (ahora !== sinApoyo) alCambiar?.((sinApoyo = ahora))
  }

  /** La primera pregunta al cobro, la de al abrir: `credencial` la espera si lo guardado ya venció. */
  const primera = revisar()
    .catch(() => undefined)
    .finally(mirarApoyo)
  setInterval(() => void revisar(), CADA).unref()

  function leer(): Archivo {
    try {
      return JSON.parse(readFileSync(archivo, 'utf8'))
    } catch {
      return {}
    }
  }

  function escribir() {
    mkdirSync(dirname(archivo), { recursive: true })
    guardar(archivo, `${JSON.stringify(a, null, 2)}\n`)
    if (equipo) mirarApoyo()
  }

  function nuevoEquipo(): string {
    const nuevo = randomUUID()
    a.equipo = nuevo
    escribir()
    return nuevo
  }

  /** Lo firmado, si la firma es buena y es de esta clave y esta computadora. */
  function firmado(): Firmado | undefined {
    if (!a.datos || !a.firma) return
    try {
      if (!verify(null, Buffer.from(a.datos), PUBLICA, Buffer.from(a.firma, 'base64'))) return
      const d = JSON.parse(a.datos) as Firmado
      return d.clave === a.clave && d.equipo === equipo ? d : undefined
    } catch {
      return
    }
  }

  function activa(): boolean {
    const d = firmado()
    return !!d?.activa && Date.now() < Date.parse(d.hasta)
  }

  function estado(): Licencia {
    const d = firmado()
    return { activa: activa(), clave: a.clave, email: d?.email ?? a.email, plan: d?.plan, meses: d?.meses, monto: d?.monto, estado: d?.estado, pagadaHasta: d?.pagadaHasta, folio: d?.folio, fundador: d?.fundador, error: error || undefined }
  }

  async function cobro<T>(ruta: string, cuerpo: object): Promise<T> {
    const r = await fetch(`${COBRO}${ruta}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(20_000)
    })
    const j = (await r.json().catch(() => ({}))) as T & { error?: string }
    if (!r.ok) throw new Rechazo(r.status, j.error ?? `El cobro de La Fábrica respondió ${r.status}.`)
    return j
  }

  /** Pregunta al cobro si la clave sigue activa y guarda lo que firme. Sin conexión, vale lo guardado. */
  async function revisar(): Promise<Licencia> {
    await listo
    if (!a.clave) return estado()
    try {
      const { datos, firma } = await cobro<{ datos: string; firma: string }>('/licencia', { clave: a.clave, equipo })
      a = { ...a, datos, firma }
      error = ''
    } catch (e) {
      // Una clave que no existe se olvida; una que usan otras computadoras deja de valer aquí.
      if (e instanceof Rechazo && e.status === 404) a = { email: a.email, equipo: a.equipo }
      if (e instanceof Rechazo && e.status === 409) a = { ...a, datos: undefined, firma: undefined }
      error = e instanceof Rechazo ? e.message : activa() ? '' : SIN_CONEXION
    }
    escribir()
    return estado()
  }

  /** `/api/licencia*`. */
  async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const ruta = url.pathname
    const metodo = req.method ?? 'GET'
    if (ruta.startsWith('/api/licencia')) await listo
    try {
      // `?fresco`: la suscripción en Opciones, recién leída.
      if (ruta === '/api/licencia' && metodo === 'GET') return enviar(res, 200, url.searchParams.has('fresco') ? await revisar() : estado())
      // La clave que dio la página al pagar, una de otra computadora o la de antes de reinstalar.
      if (ruta === '/api/licencia/clave' && metodo === 'POST') {
        const clave = String((await cuerpo<{ clave?: string }>(req)).clave ?? '').replace(/\s+/g, '').toUpperCase()
        const { datos, firma } = await cobro<{ datos: string; firma: string }>('/licencia', { clave, equipo })
        // Cambiar de clave (Opciones → Cambiar) deja libre el lugar de esta computadora en la de antes.
        if (a.clave && a.clave !== clave) void cobro('/soltar', { clave: a.clave, equipo }).catch(() => {})
        a = { clave, datos, firma, equipo: a.equipo }
        error = ''
        escribir()
        return enviar(res, 200, estado())
      }
      // Quitar la clave de esta computadora, para dejarla sin ninguna o escribir otra. No cancela el apoyo. Se avisa al
      // cobro para que libere el lugar (`/soltar`); sin conexión se quita igual, y el lugar se libera solo en 30 días.
      if (ruta === '/api/licencia/quitar' && metodo === 'POST') {
        if (a.clave) await cobro('/soltar', { clave: a.clave, equipo }).catch(() => {})
        a = { equipo: a.equipo }
        error = ''
        escribir()
        return enviar(res, 200, estado())
      }
      // La cuenta gratis, con su correo: el cobro le manda su clave, que se escribe luego en `/api/licencia/clave`
      // (`enviada`). Solo la da aquí si esta computadora ya tenía una. Si ese correo ya apoya (409), no se le hace
      // otra: entra con la clave de su apoyo, y `yaTiene` dice dónde está, junto al campo para escribirla.
      if (ruta === '/api/licencia/unirse' && metodo === 'POST') {
        const { email, terminos } = await cuerpo<{ email?: string; terminos?: string }>(req)
        const { clave, yaTiene } = await cobro<{ clave?: string; yaTiene?: string }>('/suscribir', { email, plan: 'gratis', equipo, acepto: true, terminos, porCorreo: true }).catch((e) => {
          if (e instanceof Rechazo && e.status === 409) return { clave: undefined, yaTiene: e.message }
          throw e
        })
        if (yaTiene) return enviar(res, 200, { ...estado(), yaTiene })
        if (!clave) return enviar(res, 200, { ...estado(), enviada: true })
        const { datos, firma } = await cobro<{ datos: string; firma: string }>('/licencia', { clave, equipo })
        a = { clave, datos, firma, equipo: a.equipo }
        error = ''
        escribir()
        return enviar(res, 200, estado())
      }
      if (ruta === '/api/licencia/cancelar' && metodo === 'POST') {
        if (!a.clave) throw new Rechazo(400, 'No hay una suscripción en esta computadora.')
        const { datos, firma } = await cobro<{ datos: string; firma: string }>('/cancelar', { clave: a.clave, equipo })
        a = { ...a, datos, firma }
        error = ''
        escribir()
        return enviar(res, 200, estado())
      }
      // «Desbloquea N estilos» (`web/src/Tienda.tsx`): quien ya tiene su cuenta apoya con tarjeta sin pasar por la página.
      // El cobro abre el pago de Stripe con el correo de la cuenta y, al pagarse, la comunidad lo reconoce por ese
      // correo (su insignia), sin escribir otra clave. Los términos y el cobro de cada mes se aceptan junto al botón.
      // `monto`: el apoyo de hoy que enseñó la tienda (`/api/licencia/precio`), que baja cada mes (`sugerido`). Sin él
      // (no pudo leer el precio), el cobro cobra el de hoy, que se ve en la página de pago.
      if (ruta === '/api/licencia/apoyar' && metodo === 'POST') {
        const email = estado().email
        if (!email) throw new Rechazo(400, 'Primero crea tu cuenta de La Fábrica, con tu correo.')
        const { terminos, monto } = await cuerpo<{ terminos?: string; monto?: number }>(req)
        const elegido = Number.isInteger(monto) ? { monto, sugerido: true } : {}
        return enviar(res, 200, await cobro<{ enlace: string }>('/suscribir', { email, plan: 'mensual', pasarela: 'tarjeta', acepto: true, terminos, ...elegido }))
      }
      // Lo que cuesta hoy apoyar con tarjeta: el cobro lo sube por cada 50 personas que apoyan y se lo baja a cada quien
      // cada mes, hasta `base` (`licencias/src/escalera.ts`).
      if (ruta === '/api/licencia/precio' && metodo === 'GET') {
        const r = await fetch(`${COBRO}/precio`, { signal: AbortSignal.timeout(10_000) })
        const p = (await r.json()) as { mensual?: number; base?: number; paso?: number }
        if (!r.ok || !p.mensual) throw new Rechazo(502, SIN_CONEXION)
        return enviar(res, 200, { mensual: p.mensual, base: p.base ?? p.mensual, paso: p.paso ?? 0 })
      }
      // Para la ventana de Electron, al buscar la versión nueva: quien apoya la recibe antes (licencias/, `ANTICIPO`).
      if (ruta === '/api/licencia/credencial' && metodo === 'GET') return enviar(res, 200, (await credencial()) ?? {})
      // Con un año pagado de una vez: el pago del siguiente.
      if (ruta === '/api/licencia/pago' && metodo === 'POST') {
        if (!a.clave) throw new Rechazo(400, 'No hay una suscripción en esta computadora.')
        return enviar(res, 200, await cobro<{ enlace: string }>('/pago', { clave: a.clave, equipo }))
      }
    } catch (e) {
      return enviar(res, e instanceof Rechazo && e.status < 500 ? e.status : 502, { error: e instanceof Rechazo ? e.message : SIN_CONEXION })
    }
    return false
  }

  /**
   * Con qué entra a la comunidad (`server/comunidad.ts`): la clave y esta computadora, mientras esté activa. Lo guardado
   * vale una semana: al abrir La Fábrica después de más días ya venció, y se espera a lo que diga el cobro. Sin esperar, la
   * ventana preguntaba por la versión nueva sin la clave y quien apoya no la veía hasta 6 horas después.
   */
  const credencial = async () => {
    await listo
    if (a.clave && !activa()) await primera
    return activa() && a.clave ? { clave: a.clave, equipo } : undefined
  }

  /** `revisada`: cuando ya se sabe lo de al abrir (`sinApoyo` ya lo dice), para lo que solo se hace apoyando. */
  return { api, credencial, sinApoyo: () => sinApoyo, revisada: primera }
}

/**
 * El id del sistema de esta computadora, resumido: no cambia al reinstalar La Fábrica. En Windows, MachineGuid; en Mac, el
 * IOPlatformUUID; en Linux, /etc/machine-id.
 */
export async function equipoDeEstaComputadora(): Promise<string | undefined> {
  try {
    const id =
      process.platform === 'win32'
        ? /MachineGuid\s+REG_SZ\s+(\S+)/.exec(await preguntarAlRegistro(['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid']))?.[1]
        : process.platform === 'darwin'
          ? /"IOPlatformUUID" = "([^"]+)"/.exec((await correr('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8', timeout: 5000 })).stdout)?.[1]
          : (await readFile('/etc/machine-id', 'utf8')).trim()
    return id ? createHash('sha256').update(`sloth:${id}`).digest('hex').slice(0, 32) : undefined
  } catch {
    return
  }
}

