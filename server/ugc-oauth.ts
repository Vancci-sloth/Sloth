import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PROVEEDORES_UGC, type ProveedorUgc } from '../shared/ugc.ts'
import { guardar } from './disco.ts'

/**
 * Entrar con la cuenta del proveedor UGC en vez de pegar su llave, como se entra con Google en YouTube
 * (`server/youtube.ts`) o con Antigravity.
 *
 * De los 17 proveedores (`shared/ugc.ts`) hoy solo uno sirve para esto, y el campo `oauth` de cada uno lo dice. Lo que
 * distingue a los demás no es que no tengan OAuth: es que el suyo protege su servidor MCP, no la API con la que
 * Sloth genera video, así que su token no vale para generar nada. Un proveedor entra aquí solo cuando él mismo
 * declara que su API es el recurso protegido, y eso se comprueba, no se supone: `descubrir` lee su
 * `/.well-known/oauth-protected-resource` (RFC 9728) y exige que el `resource` sea su propia API.
 *
 * Nada va a medida de una marca. Los extremos salen de los metadatos del servidor de autorización (RFC 8414) y el
 * `client_id` del registro dinámico (RFC 7591), que se pide la primera vez que el usuario pulsa «Entrar» y se guarda.
 * Sloth no lleva ningún `client_id` dentro: no hay secreto que repartir, y el cliente es público (PKCE S256).
 *
 * Advertencia honesta: ninguno de estos proveedores documenta este flujo para aplicaciones de terceros. Sale de los
 * metadatos que ellos publican, que pueden cambiar sin avisar. Por eso la llave pegada sigue siendo el camino
 * principal y esto se ofrece aparte; si un día deja de funcionar, el panel lo dice y la llave sigue ahí.
 */

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DATOS = join(APP, 'data', 'ugc-oauth')
const archivo = (id: string) => join(DATOS, `${id}.json`)

/** Lo que se le pide al proveedor: quién eres, tu correo y poder renovar sin volver a entrar. */
const SCOPES = 'openid profile email offline_access'
/** Lo que se espera a cada petición suya. */
const ESPERA = 30_000
/** Lo que dura el permiso a medio hacer: después hay que volver a pulsar «Entrar». */
const VENTANA = 10 * 60_000
/** Se renueva el token un minuto antes de que caduque. */
const MARGEN = 60_000

/** Los metadatos del servidor de autorización que importan (RFC 8414). */
interface Servidor {
  issuer: string
  authorization_endpoint: string
  token_endpoint: string
  registration_endpoint?: string
  revocation_endpoint?: string
  scopes_supported?: string[]
  code_challenge_methods_supported?: string[]
  authorization_response_iss_parameter_supported?: boolean
}

/** Lo guardado de un proveedor: el cliente que registramos y la sesión del usuario. */
interface Guardado {
  cliente?: { id: string; secreto?: string; retorno: string }
  sesion?: { acceso: string; renovar?: string; caduca: number; quien?: string }
}

const leerGuardado = (id: string): Guardado => {
  try {
    return JSON.parse(readFileSync(archivo(id), 'utf8')) as Guardado
  } catch {
    return {}
  }
}

function escribirGuardado(id: string, g: Guardado) {
  mkdirSync(DATOS, { recursive: true })
  guardar(archivo(id), JSON.stringify(g, null, 2))
}

const proveedor = (id: string): ProveedorUgc => {
  const p = PROVEEDORES_UGC.find((u) => u.id === id)
  if (!p) throw new Error(`No conocemos el proveedor «${id}».`)
  if (!p.oauth) throw new Error(`${p.nombre} no deja entrar con su cuenta: su API va con llave.`)
  return p
}

/** La dirección a la que el proveedor devuelve al usuario. Lleva el puerto, así que el cliente se ata a ella. */
const retornoDe = () => `${process.env.SLOTH_URL ?? `http://127.0.0.1:${process.env.PORT ?? 4848}`}/api/ugc/oauth`

async function pedirJson(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(ESPERA), headers: { accept: 'application/json', ...init?.headers } })
  const cuerpo = await res.json().catch(() => null)
  if (!res.ok) {
    const porque = cuerpo?.error_description || cuerpo?.error || `respondió ${res.status}`
    // Con el código de la respuesta, para que quien llame distinga un «no» del proveedor de un tropiezo.
    throw Object.assign(new Error(String(porque)), { status: res.status })
  }
  return cuerpo
}

/** Los metadatos de un proveedor, mientras viva el servidor: no cambian de un minuto a otro. */
const sabidos = new Map<string, Servidor>()

/**
 * Qué servidor de autorización manda sobre la API del proveedor, y con qué extremos. La API tiene que declararse
 * recurso protegido suyo: si no lo hace, su OAuth es de otra cosa (su MCP) y su token no serviría para generar.
 */
export async function descubrir(p: ProveedorUgc): Promise<Servidor> {
  const guardado = sabidos.get(p.id)
  if (guardado) return guardado
  const api = new URL(p.oauth!)
  const recurso = await pedirJson(`${api.origin}/.well-known/oauth-protected-resource`).catch(() => {
    throw new Error(`${p.nombre} ya no dice que su API se pueda abrir con tu cuenta. Usa su llave.`)
  })
  if (new URL(recurso?.resource ?? '').origin !== api.origin) throw new Error(`${p.nombre} protege con su cuenta otra cosa, no su API. Usa su llave.`)
  const cual = recurso?.authorization_servers?.[0]
  if (!cual) throw new Error(`${p.nombre} no dice quién autoriza su API.`)
  const s = (await pedirJson(`${new URL(cual).origin}/.well-known/oauth-authorization-server`)) as Servidor
  if (!s?.authorization_endpoint || !s?.token_endpoint) throw new Error(`${p.nombre} no publica por dónde se entra.`)
  if (!s.code_challenge_methods_supported?.includes('S256')) throw new Error(`${p.nombre} no admite PKCE, y Sloth no entra sin él.`)
  sabidos.set(p.id, s)
  return s
}

/** Los scopes que el servidor admite de los que pedimos: pedir uno que no tiene es que rechace la entrada entera. */
const scopesDe = (s: Servidor) => {
  const quiere = SCOPES.split(' ')
  return (s.scopes_supported ? quiere.filter((x) => s.scopes_supported!.includes(x)) : quiere).join(' ')
}

/**
 * El `client_id` de Sloth en ese proveedor. La primera vez se registra solo (RFC 7591), que es lo que hace
 * cualquier cliente de MCP, y se guarda. Si cambió el puerto, el retorno ya no es el mismo y hay que registrar otro.
 */
async function asegurarCliente(p: ProveedorUgc, s: Servidor, retorno: string): Promise<{ id: string; secreto?: string }> {
  const g = leerGuardado(p.id)
  if (g.cliente && g.cliente.retorno === retorno) return { id: g.cliente.id, secreto: g.cliente.secreto }
  if (!s.registration_endpoint) throw new Error(`${p.nombre} no deja que Sloth se registre solo. Usa su llave.`)
  const r = await pedirJson(s.registration_endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Sloth',
      application_type: 'native',
      redirect_uris: [retorno],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: scopesDe(s)
    })
  })
  if (!r?.client_id) throw new Error(`${p.nombre} no dio un cliente a Sloth.`)
  escribirGuardado(p.id, { ...g, cliente: { id: r.client_id, secreto: r.client_secret, retorno } })
  return { id: r.client_id, secreto: r.client_secret }
}

/** Un permiso a medio hacer, mientras el usuario está en la página del proveedor. Solo uno a la vez. */
let enCurso: { id: string; state: string; verifier: string; hasta: number } | null = null

/** Si hay alguien entrando ahora mismo (lo mira el reinicio del backend, como Antigravity). */
export const entrandoUgc = () => (enCurso && enCurso.hasta > Date.now() ? `Se está entrando a ${proveedor(enCurso.id).nombre}. Termina de autorizarlo primero.` : null)

/** Empieza: devuelve la página del proveedor donde el usuario autoriza a Sloth. */
export async function entrarUgc(id: string): Promise<{ url: string }> {
  const p = proveedor(id)
  const s = await descubrir(p)
  const retorno = retornoDe()
  const cliente = await asegurarCliente(p, s, retorno)
  const verifier = randomBytes(32).toString('base64url')
  enCurso = { id, state: randomBytes(32).toString('base64url'), verifier, hasta: Date.now() + VENTANA }
  const q = new URLSearchParams({
    client_id: cliente.id,
    redirect_uri: retorno,
    response_type: 'code',
    scope: scopesDe(s),
    state: enCurso.state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256'
  })
  return { url: `${s.authorization_endpoint}?${q}` }
}

/** Deja de esperar al navegador. */
export function cancelarUgc() {
  enCurso = null
}

/** Cambia el código por los tokens y los guarda. Devuelve el proveedor que entró, para que Opciones lo refresque. */
export async function volverUgc(params: URLSearchParams): Promise<string> {
  const c = enCurso
  enCurso = null
  if (!c || c.hasta < Date.now()) throw new Error('La entrada no es válida o venció. Vuelve a empezarla desde Sloth.')
  if (params.get('state') !== c.state) throw new Error('La entrada no es válida o venció. Vuelve a empezarla desde Sloth.')
  const p = proveedor(c.id)
  const s = await descubrir(p)
  // RFC 9207: si el servidor dice de parte de quién vuelve, tiene que ser él.
  const iss = params.get('iss')
  if (iss && iss !== s.issuer) throw new Error('La respuesta no venía del proveedor. No se guardó nada.')
  if (params.get('error')) throw new Error(`No le diste permiso a Sloth (${params.get('error')}).`)
  const code = params.get('code')
  if (!code) throw new Error(`${p.nombre} no devolvió la autorización.`)
  const g = leerGuardado(c.id)
  if (!g.cliente) throw new Error('Se perdió el registro de Sloth. Vuelve a empezar.')
  const cuerpo = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: g.cliente.retorno,
    client_id: g.cliente.id,
    code_verifier: c.verifier
  })
  if (g.cliente.secreto) cuerpo.set('client_secret', g.cliente.secreto)
  const t = await pedirJson(s.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: cuerpo })
  if (!t?.access_token) throw new Error(`${p.nombre} no dio el permiso.`)
  escribirGuardado(c.id, { ...g, sesion: { acceso: t.access_token, renovar: t.refresh_token, caduca: Date.now() + (Number(t.expires_in) || 3600) * 1000 } })
  return c.id
}

/** Lo que no se puede renovar se borra: así el panel vuelve a ofrecer «Entrar» en vez de fallar en cada petición. */
const olvidar = (id: string) => escribirGuardado(id, { ...leerGuardado(id), sesion: undefined })

/**
 * Un token válido del proveedor, renovándolo si hace falta. `undefined` si el usuario no ha entrado: quien llame
 * sigue con la llave pegada.
 */
export async function tokenUgc(id: string): Promise<string | undefined> {
  const g = leerGuardado(id)
  if (!g.sesion) return undefined
  if (g.sesion.caduca > Date.now() + MARGEN) return g.sesion.acceso
  if (!g.sesion.renovar || !g.cliente) {
    olvidar(id)
    return undefined
  }
  const p = proveedor(id)
  const cuerpo = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: g.sesion.renovar, client_id: g.cliente.id })
  if (g.cliente.secreto) cuerpo.set('client_secret', g.cliente.secreto)
  try {
    const s = await descubrir(p)
    const t = await pedirJson(s.token_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: cuerpo })
    if (!t?.access_token) throw Object.assign(new Error('sin token'), { status: 400 })
    escribirGuardado(id, { ...g, sesion: { acceso: t.access_token, renovar: t.refresh_token ?? g.sesion.renovar, caduca: Date.now() + (Number(t.expires_in) || 3600) * 1000 } })
    return t.access_token
  } catch (e) {
    // La sesión solo se olvida si el proveedor la rechazó (400, 401 o 403). Sin red, o con su servidor caído, sigue
    // guardada: quien genera pregunta cada pocos minutos, y un corte de internet no debe obligar a entrar otra vez.
    const estado = (e as { status?: number }).status
    if (estado === 400 || estado === 401 || estado === 403) {
      olvidar(id)
      throw new Error(`Se acabó tu sesión de ${p.nombre}. Vuelve a entrar, o pega su llave.`)
    }
    throw new Error(`No se pudo renovar tu sesión de ${p.nombre} (${e instanceof Error ? e.message : String(e)}). Revisa tu conexión y vuelve a intentarlo.`)
  }
}

/** Si el usuario tiene sesión abierta con ese proveedor (sin renovarla: esto lo mira el panel a cada rato). */
export const entradoUgc = (id: string) => !!leerGuardado(id).sesion

/** Sale: le dice al proveedor que olvide el permiso, si sabe hacerlo, y lo borra de esta computadora. */
export async function salirUgc(id: string): Promise<void> {
  const g = leerGuardado(id)
  if (!g.sesion) return
  try {
    const s = await descubrir(proveedor(id))
    if (s.revocation_endpoint && g.cliente) {
      const cuerpo = new URLSearchParams({ token: g.sesion.renovar ?? g.sesion.acceso, client_id: g.cliente.id })
      if (g.cliente.secreto) cuerpo.set('client_secret', g.cliente.secreto)
      await pedirJson(s.revocation_endpoint, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: cuerpo }).catch(() => {})
    }
  } catch {
    // Que el proveedor no conteste no es razón para dejar la sesión aquí.
  }
  olvidar(id)
}

/** Borra también el cliente registrado: para la prueba, y para cuando cambia el puerto de Sloth. */
export function borrarOauthUgc(id: string) {
  rmSync(archivo(id), { force: true })
}

export const hayOauthUgc = (id: string) => existsSync(archivo(id))
