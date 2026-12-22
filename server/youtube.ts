import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join, relative, resolve, isAbsolute } from 'node:path'
import { fechaRitmo, huecos, RITMO_YOUTUBE, validarRitmo } from '../shared/ritmo.ts'
import type { Card, EstadoRitmo, Model, Ritmo, VideoHecho } from '../shared/types.ts'
import { VIGENCIA_YOUTUBE } from '../shared/youtube.ts'
import type { BorradorYoutube, CalendarioYoutube, CatalogoYoutube, ConexionYoutube, CuentaYoutube, DatosYoutube, EstadoSubidaYoutube, VideoParaYoutube } from '../shared/youtube.ts'
import { aLaPapelera, guardar, huella } from './disco.ts'
import { folderOf, servir, videosDe, videosSinDetener } from './etapas.ts'
import { leer, escribir } from './opciones.ts'
import type { Credencial } from './comunidad.ts'
import { COBRO } from './licencia.ts'
import { VENTA } from '../shared/venta.ts'
import type { Sessions } from './sessions.ts'
import { errorYoutube, sesionGoogle, subirYoutube, type SubidaYoutube } from './youtube-subida.ts'
import { carpetaYoutube, formaYoutube, miniaturasYoutube, propuestaYoutube, validarMiniatura } from './youtube-catalogo.ts'
import { programarYoutube } from './youtube-publicacion.ts'
import { textosDeEntrega } from './youtube-entrega.ts'
import { recomendacionesYoutube } from './youtube-recomendar.ts'
import { llaveYoutube } from './opciones.ts'
import { modeloYoutube } from './youtube-modelo.ts'

/**
 * YouTube para videos largos, separado del calendario de verticales: autorización OAuth de escritorio con PKCE,
 * elección explícita de privacidad y subida reanudable. Las credenciales viven en el entorno del usuario, como las
 * llaves de Opciones; el avance y las sesiones de subida, en data/youtube.json. Solo acepta videos terminados de Sloth.
 *
 * El canal se conecta con una de dos apps de Google: la de Sloth, para quien apoya (`AppSloth`: el cobro guarda su
 * secreto y canjea cada permiso, `licencias/src/youtube.ts`), o la propia de cada quien, con el JSON que importa.
 */
const CLIENTE = 'YOUTUBE_CLIENT_ID'
const SECRETO = 'YOUTUBE_CLIENT_SECRET'
const REFRESH = 'YOUTUBE_REFRESH_TOKEN'
const PERMISOS = 'YOUTUBE_SCOPES'
/** `1` si el canal se conectó con la app de Sloth: su permiso se renueva en el cobro, no directo con Google. */
const CON_SLOTH = 'YOUTUBE_CON_SLOTH'
/**
 * El permiso más chico que deja subir (`videos.insert`), poner la miniatura, ver si ya se procesó y programar o mover la
 * fecha (`videos.update`, que no acepta `youtube.upload` ni `youtube.readonly`). Es el único que pide la app de Google de
 * Sloth, la que verifica Google: lo que pide tiene que ser idéntico a lo registrado en su consola, y uno de más la deja
 * «sin verificar». `youtube.readonly` solo lo pide el repo con tu propia app, para leer YouTube Analytics en Ideas →
 * «Tus videos», que no va en la venta.
 */
const FORCE_SSL = 'https://www.googleapis.com/auth/youtube.force-ssl'
const permisosDe = (conLaDeSloth: boolean) => [FORCE_SSL, ...(VENTA || conLaDeSloth ? [] : ['https://www.googleapis.com/auth/youtube.readonly'])].join(' ')
const TOKEN = 'https://oauth2.googleapis.com/token'
type Credenciales = { leer(nombre: string): string; escribir(nombre: string, valor: string | null): void }
/** `revisado`: cuándo se confirmó con Google que el permiso sigue y se volvió a leer el nombre del canal. */
type Datos = { cuenta: CuentaYoutube | null; revisado?: number; subidas: Record<string, SubidaYoutube>; borradores: Partial<Record<string, BorradorYoutube>>; ritmo?: Ritmo }
/** Lo más pronto que «Pasar al ritmo nuevo» pone o mueve una fecha: YouTube pide que falten al menos dos minutos. */
const MARGEN = 10 * 60_000
/** Cada cuánto se vuelve a preguntar al cobro si la app de Sloth está lista y si esta computadora apoya. */
const MIRAR_SLOTH = 5 * 60_000

/** La app de Google de Sloth, en el cobro (`licencias/src/youtube.ts`), con la clave de esta computadora. */
export interface AppSloth {
  /** Su id y si quien pregunta apoya; `{}` si aún no está lista. */
  info(): Promise<{ cliente?: string; apoya?: boolean }>
  /** Canjea el código de la autorización (`code`, `verifier`, `retorno`) o renueva el permiso (`refresh`). */
  token(cuerpo: Record<string, string>): Promise<Response>
}

/** `AppSloth` sobre el cobro, con quién eres: la clave de tu apoyo o, en la computadora del creador, su llave. */
export function appSloth(credencial: () => Credencial | undefined | Promise<Credencial | undefined>, cobro = process.env.SLOTH_COBRO || COBRO): AppSloth {
  async function pedir(ruta: string, cuerpo?: Record<string, string>) {
    const c = await credencial()
    const quien: Record<string, string> = !c ? {} : 'llave' in c ? { authorization: `Bearer ${c.llave}` } : { 'x-sloth-clave': c.clave, 'x-sloth-equipo': c.equipo }
    return fetch(`${cobro}${ruta}`, {
      method: cuerpo ? 'POST' : 'GET',
      headers: { ...quien, ...(cuerpo ? { 'content-type': 'application/json' } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      signal: AbortSignal.timeout(20_000)
    })
  }
  return {
    info: async () => {
      const r = await pedir('/youtube')
      return r.ok ? ((await r.json()) as { cliente?: string; apoya?: boolean }) : {}
    },
    token: (cuerpo) => pedir('/youtube/token', cuerpo)
  }
}

export function youtube(app: string, sessions: Sessions, cards: () => Card[], retorno: string, credenciales: Credenciales = {
  leer: (nombre) => process.env[nombre] || leer(nombre), escribir
}, modelos: () => Model[] = () => [], papelera: typeof aLaPapelera = aLaPapelera, sloth?: AppSloth) {
  const archivo = join(app, 'data', 'youtube.json')
  let datos: Datos = { cuenta: null, subidas: {}, borradores: {} }
  let roto = false
  try {
    if (existsSync(archivo)) {
      datos = JSON.parse(readFileSync(archivo, 'utf8')) as Datos
      if (!datos || !datos.subidas || typeof datos.subidas !== 'object' || Array.isArray(datos.subidas)) throw new Error('Datos inválidos')
      datos.borradores ??= {}
      for (const subida of Object.values(datos.subidas)) if (subida.estado === 'subiendo' || subida.estado === 'preparando') {
        subida.estado = subida.datos.cuando ? 'cola' : 'error'
        subida.error = 'Sloth se cerró durante la subida. Pulsa «Reintentar» para retomarla.'
      }
    }
  } catch { roto = true }
  /** Tu ritmo de YouTube (`Ritmo`), el que eliges en «Mis videos». */
  const ritmo = () => {
    try { return validarRitmo(datos.ritmo ?? {}, RITMO_YOUTUBE) } catch { return RITMO_YOUTUBE }
  }
  /** `'2026-10-27T18:00:00.000Z'` en la hora local del ritmo, `'2026-10-27 12:00'`, y de vuelta. */
  const local = (iso: string) => fechaRitmo(new Date(iso))
  const iso = (f: string) => new Date(f.replace(' ', 'T')).toISOString()
  /** Lo del canal que tiene fecha, sin lo que falló: lo que ocupa el calendario. */
  const conFecha = () => datos.cuenta ? Object.entries(datos.subidas).filter(([k, s]) => k.startsWith(`${datos.cuenta!.id}:`) && s.datos.cuando && s.estado !== 'error') : []
  /**
   * «Pasar al ritmo nuevo»: lo que aún espera o está programado, con su fecha aún lejos, va en el mismo orden a los primeros
   * huecos del ritmo de ahora. Lo que se está subiendo y lo que ya salió se quedan, y cuentan como ocupados.
   */
  function reacomodo() {
    const limite = Date.now() + MARGEN
    const todas = conFecha()
    const mueven = todas.filter(([k, s]) => k !== activa && (s.estado === 'cola' || s.estado === 'programado') && Date.parse(s.datos.cuando!) >= limite)
      .sort(([, a], [, b]) => Date.parse(a.datos.cuando!) - Date.parse(b.datos.cuando!))
    const nuevas = huecos(ritmo(), mueven.length, todas.filter((e) => !mueven.includes(e)).map(([, s]) => local(s.datos.cuando!)), limite).map(iso)
    return mueven.flatMap(([k, s], i) => Date.parse(s.datos.cuando!) === Date.parse(nuevas[i]) ? [] : [{ k, s, cuando: nuevas[i] }])
  }
  const estadoRitmo = (): EstadoRitmo => ({ ritmo: ritmo(), conectada: !!datos.cuenta && conectado(), cambian: reacomodo().length, fijas: 0 })
  function guardarDatos() {
    mkdirSync(join(app, 'data'), { recursive: true })
    guardar(archivo, JSON.stringify(datos, null, 2))
  }
  let permiso: { state: string; verifier: string; hasta: number; sloth?: boolean } | null = null
  let error: string | undefined
  let acceso: { token: string; hasta: number } | null = null
  let renovando: Promise<string> | null = null
  let autorizando = false
  /** Google dijo `invalid_grant`: el permiso se retiró (en la cuenta de Google) o caducó. */
  let retirado = false
  let activa: string | null = null
  let procesando = false
  let eliminando = false
  const conectado = () => !!credenciales.leer(REFRESH)
  const conSloth = () => credenciales.leer(CON_SLOTH) === '1'
  const puedeProgramar = () => conectado() && credenciales.leer(PERMISOS).split(' ').includes(FORCE_SSL)
  /** Quien guarda algo del canal fuera de aquí (los Shorts de la cola de redes) y lo borra al perder el permiso. */
  const olvidos: ((canal: string) => void)[] = []
  /** Lo último que dijo el cobro de la app de Sloth (`AppSloth.info`). Sin conexión, lo de antes. */
  let infoSloth: { cliente?: string; apoya?: boolean; leida: number } = { leida: 0 }
  async function mirarSloth(ya = false) {
    if (!sloth || (!ya && Date.now() - infoSloth.leida < MIRAR_SLOTH)) return infoSloth
    try { infoSloth = { ...(await sloth.info()), leida: Date.now() } } catch { infoSloth.leida = Date.now() - MIRAR_SLOTH + 30_000 }
    return infoSloth
  }
  function estado(): ConexionYoutube {
    if (permiso && permiso.hasta < Date.now()) { permiso = null; error = 'La conexión con Google venció. Pulsa «Conectar canal» para intentarlo otra vez.' }
    return { cliente: !!credenciales.leer(CLIENTE), cuenta: conectado() ? datos.cuenta : null, conectando: !!permiso || autorizando, error, programar: puedeProgramar(),
      ...(infoSloth.cliente ? { sloth: { apoya: !!infoSloth.apoya } } : {}), ...(conectado() && conSloth() ? { conSloth: true } : {}) }
  }
  /** Pide el permiso a Google: con la app propia, directo; con la de Sloth, por el cobro, que guarda su secreto. */
  async function canjear(body: Record<string, string>, viaSloth: boolean) {
    const res = viaSloth
      ? await sloth!.token(body)
      : await fetch(TOKEN, { method: 'POST', body: new URLSearchParams({ client_id: credenciales.leer(CLIENTE), client_secret: credenciales.leer(SECRETO), ...body }), signal: AbortSignal.timeout(30_000) })
    const j = await res.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; expires_in?: number; error?: string; scope?: string }
    if (!res.ok || !j.access_token) {
      // El cobro dice que ya no apoya: el permiso queda, y vuelve a servir al apoyar otra vez.
      if (viaSloth && res.status === 402) { infoSloth = { ...infoSloth, apoya: false }; throw new Error(j.error ?? 'Conectar YouTube con la app de Sloth es para quienes apoyan a Sloth.') }
      if (viaSloth && res.status !== 400) throw new Error(j.error && res.status < 500 ? j.error : 'No hay conexión con el cobro de Sloth, que renueva el permiso de YouTube. Reintenta en un momento.')
      // Retirado en la cuenta de Google: `revisar` lo olvida aquí, con lo leído del canal, en cuanto nada lo usa.
      if (j.error === 'invalid_grant') { retirado = true; error = 'Google retiró el permiso o caducó. Vuelve a conectar el canal.'; setTimeout(() => void revisar(), 0).unref() }
      throw new Error(error ?? (viaSloth ? 'Google no pudo autorizar el canal. Vuelve a conectarlo.' : 'Google no pudo autorizar el canal. Revisa las credenciales OAuth de escritorio y vuelve a conectarlo.'))
    }
    acceso = { token: j.access_token, hasta: Date.now() + (j.expires_in ?? 3600) * 1000 }
    return j
  }
  async function token(): Promise<string> {
    if (acceso && acceso.hasta > Date.now() + 60_000) return acceso.token
    if (renovando) return renovando
    const refresh = credenciales.leer(REFRESH)
    if (!refresh) throw new Error('Conecta tu canal de YouTube en Opciones antes de subir un video.')
    renovando = (conSloth() ? canjear({ refresh }, true) : canjear({ refresh_token: refresh, grant_type: 'refresh_token' }, false))
      .then((j) => j.access_token!)
    try { return await renovando } finally { renovando = null }
  }
  /**
   * Olvida el permiso del canal aquí y le pide a Google que lo retire (lo piden las políticas de la API de YouTube al
   * desconectar). Retirarlo no necesita el secreto de la app. Sin conexión, aquí se olvida igual.
   */
  async function revocar() {
    const refresh = credenciales.leer(REFRESH)
    credenciales.escribir(REFRESH, null)
    credenciales.escribir(PERMISOS, null)
    credenciales.escribir(CON_SLOTH, null)
    acceso = null
    if (refresh) await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: refresh }), signal: AbortSignal.timeout(10_000) }).catch(() => undefined)
  }
  /**
   * Sin permiso (al desconectar, al cambiar el JSON de tu app o si se retiró en la cuenta de Google), Sloth retira el
   * permiso y borra en ese momento lo que leyó de YouTube: el canal y el registro de lo subido (ids y estados), aquí y en
   * los Shorts (`olvidos`). Las políticas de la API (III.D.2.3 y III.E.4.g) dan 7 días como máximo. Tus títulos y
   * descripciones (`borradores`) son tuyos y se quedan.
   */
  async function olvidarCanal() {
    const canal = datos.cuenta?.id
    await revocar()
    datos.cuenta = null
    datos.subidas = {}
    delete datos.revisado
    retirado = false
    guardarDatos()
    if (canal) for (const olvidar of olvidos) {
      try { olvidar(canal) } catch (e) { console.error('youtube: no pude borrar lo de los Shorts del canal:', e instanceof Error ? e.message : e) }
    }
  }
  /**
   * Vuelve a leer de YouTube los videos que Sloth subió al canal y borra el registro de los que ya no están (se borraron
   * en YouTube Studio). Lo de otro canal, que ya no se puede leer, se borra. Las políticas (III.E.4.c) piden actualizar o
   * borrar a los 30 días lo que se guarda de la API.
   */
  async function refrescarSubidas(canal: string) {
    for (const k of Object.keys(datos.subidas)) if (!k.startsWith(`${canal}:`)) delete datos.subidas[k]
    const conId = Object.entries(datos.subidas).filter(([k, s]) => k !== activa && s.id)
    const vistos = new Set<string>()
    for (let i = 0; i < conId.length; i += 50) {
      const ids = conId.slice(i, i + 50).map(([, s]) => encodeURIComponent(s.id!)).join(',')
      const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=id&id=${ids}`, { headers: { authorization: `Bearer ${await token()}` }, signal: AbortSignal.timeout(30_000) })
      if (!res.ok) throw await errorYoutube(res)
      for (const v of ((await res.json()) as { items?: { id: string }[] }).items ?? []) vistos.add(v.id)
    }
    for (const [k, s] of conId) if (!vistos.has(s.id!)) delete datos.subidas[k]
  }
  async function cuenta(): Promise<CuentaYoutube> {
    const res = await fetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', { headers: { authorization: `Bearer ${await token()}` }, signal: AbortSignal.timeout(30_000) })
    if (!res.ok) throw await errorYoutube(res)
    const j = await res.json() as { items?: { id: string; snippet: { title: string } }[] }
    const canal = j.items?.[0]
    if (!canal) throw new Error('La cuenta elegida no tiene un canal de YouTube. Conecta la cuenta que lo administra.')
    return { id: canal.id, nombre: canal.snippet.title }
  }
  const recomendar = recomendacionesYoutube(app, async (recurso, params) => {
    const q = new URLSearchParams(params)
    const llave = llaveYoutube()
    const headers: Record<string, string> = {}
    if (llave) q.set('key', llave)
    else headers.authorization = `Bearer ${await token()}`
    const res = await fetch(`https://www.googleapis.com/youtube/v3/${recurso}?${q}`, { headers, signal: AbortSignal.timeout(30_000) })
    if (!res.ok) throw new Error(`YouTube no permitió consultar ${recurso} (${res.status}). Revisa la llave de Ideas o la conexión del canal.`)
    return res.json()
  })
  const entregasLeidas = new Map<string, { fecha: number; textos: string[] }>()
  async function entregas(v: VideoHecho): Promise<string[]> {
    const folder = carpetaYoutube(v).toLowerCase()
    const textos: string[] = []
    for (const m of sessions.list().filter((s) => s.cardId === v.cardId && folderOf(s).toLowerCase() === folder).sort((a, b) => a.updatedAt - b.updatedAt).slice(-8)) {
      let leida = entregasLeidas.get(m.id)
      if (!leida || leida.fecha !== m.updatedAt) {
        leida = { fecha: m.updatedAt, textos: textosDeEntrega((await sessions.historial(m.id))?.events ?? []) }
        entregasLeidas.set(m.id, leida)
      }
      textos.push(...leida.textos)
    }
    return textos
  }
  const publico = (s: SubidaYoutube): EstadoSubidaYoutube => ({ estado: s.datos.cuando && s.estado === 'terminado' ? 'preparando' : s.estado, enviados: s.enviados, total: s.total, id: s.id, error: s.error, datos: s.datos })
  async function todos(cardId?: string) {
    const unicos = new Map<string, VideoHecho>()
    for (const c of cards()) if (c.etapas?.length && (!cardId || c.id === cardId))
      for (const v of await videosSinDetener(c, sessions)) {
        const h = huella(v.ruta)
        if (!unicos.has(h)) unicos.set(h, v)
      }
    return [...unicos.values()]
  }
  function buscar(cardId: unknown, ruta: unknown): VideoHecho {
    const card = cards().find((c) => c.id === cardId)
    const v = card?.etapas?.length && typeof ruta === 'string' && videosDe(card, sessions).find((v) => v.ruta.toLowerCase() === resolve(ruta).toLowerCase())
    if (!v) throw new Error('Este archivo no es un video terminado de Sloth.')
    return v
  }
  const claveDe = (v: VideoHecho) => `${datos.cuenta!.id}:${huella(v.ruta)}`
  function enUso(v: VideoHecho) {
    return sessions.list().some((m) => {
      if (m.cardId !== v.cardId || !(m.running || m.background?.length || m.pendiente)) return false
      const r = relative(folderOf(m), v.ruta)
      return !r.startsWith('..') && !isAbsolute(r)
    })
  }
  function puedeEliminar(v: VideoHecho, h: string): boolean {
    const subida = datos.cuenta && datos.subidas[`${datos.cuenta.id}:${h}`]
    if (!h || !subida?.id || !['terminado', 'programado'].includes(publico(subida).estado) || enUso(v)) return false
    if (['cola', 'trabajando'].includes(recomendar.estado(h)?.estado ?? '')) return false
    return !Object.entries(datos.subidas).some(([k, s]) => (k === activa || ['cola', 'subiendo', 'preparando'].includes(s.estado)) && (s.huella === h || k.endsWith(`:${h}`)))
  }
  async function catalogo(cardId?: string): Promise<CatalogoYoutube> {
    const videos: VideoParaYoutube[] = []
    let verticales = 0
    const lista = await todos(cardId)
    for (let i = 0; i < lista.length; i += 3) {
      const tanda = await Promise.all(lista.slice(i, i + 3).map(async (v) => {
        const forma = await formaYoutube(v)
        if (forma.formato === 'vertical') { verticales++; return null }
        const h = huella(v.ruta)
        const subida = datos.cuenta ? datos.subidas[`${datos.cuenta.id}:${h}`] : undefined
        const propuesta = propuestaYoutube(v, await entregas(v))
        const guardado = datos.borradores[h]
        const imagenes = miniaturasYoutube(app, v, guardado?.miniatura ?? subida?.datos.miniatura)
        const inicial = imagenes[0]
        const borrador: BorradorYoutube = { cardId: v.cardId, ruta: v.ruta, huella: h, titulo: propuesta.titulo, descripcion: propuesta.descripcion, privacidad: 'private', infantil: false, sintetico: false,
          miniatura: inicial?.ruta, huellaMiniatura: inicial?.huella, revisado: false, ...subida?.datos, ...guardado }
        return { ...forma, cardId: v.cardId, ruta: v.ruta, huella: h, src: v.src, titulo: v.titulo, estilo: cards().find((c) => c.id === v.cardId)?.title ?? v.cardId,
          miniaturas: imagenes, borrador, alternativas: propuesta.alternativas, propuesta: propuesta.propuesta, propuestaFuente: propuesta.propuestaFuente, miniaturaPropuesta: propuesta.miniaturaPropuesta,
          tituloPropuesto: propuesta.tituloPropuesto,
          recomendacion: recomendar.estado(h), subida: subida ? publico(subida) : undefined, eliminable: puedeEliminar(v, h) } satisfies VideoParaYoutube
      }))
      videos.push(...tanda.filter((v) => v !== null))
    }
    return { conexion: estado(), videos, verticales, ritmo: ritmo(), ocupadas: conFecha().map(([k, s]) => ({ huella: k.slice(k.indexOf(':') + 1), cuando: s.datos.cuando! })) }
  }
  function fallo(subida: SubidaYoutube, e: unknown) {
    subida.estado = subida.id && !subida.datos.cuando ? 'terminado' : 'error'
    subida.error = e instanceof Error ? e.message : 'No se pudo completar la publicación.'
    if (/https?:\/\//i.test(subida.error)) subida.error = 'Se cortó la conexión con YouTube. Pulsa «Reintentar» para comprobar y retomar la publicación.'
    guardarDatos()
  }
  async function ejecutar(clave: string) {
    const s = datos.subidas[clave]
    activa = clave
    try {
      // Ya subido, solo falta (o cambia) su fecha: no hace falta el archivo, que pudo irse a la Papelera.
      const v = s.id ? undefined : buscar(s.cardId, s.ruta)
      if (v && s.huella !== huella(v.ruta)) throw new Error('El video cambió después de revisarlo. Esta versión no se subió: revisa la nueva antes de programar.')
      if (v && enUso(v)) throw new Error('El agente todavía trabaja en la carpeta de este video. Reintenta cuando termine.')
      s.estado = s.id ? 'preparando' : 'subiendo'
      delete s.error
      guardarDatos()
      if (v) await subirYoutube(v.ruta, s, token, guardarDatos)
      if (s.datos.cuando) {
        s.estado = 'preparando'
        guardarDatos()
        await programarYoutube(s, token, guardarDatos)
      }
    } catch (e) { fallo(s, e) }
    finally { activa = null }
  }
  async function seguir() {
    if (roto || activa || procesando || !datos.cuenta || !puedeProgramar() || permiso || autorizando) return
    procesando = true
    try {
      for (let siguiente = Object.keys(datos.subidas).find((k) => k.startsWith(`${datos.cuenta!.id}:`) && datos.subidas[k].estado === 'cola'); siguiente;
        siguiente = Object.keys(datos.subidas).find((k) => k.startsWith(`${datos.cuenta!.id}:`) && datos.subidas[k].estado === 'cola')) await ejecutar(siguiente)
    } catch { error = 'No se pudo guardar la cola de YouTube. Revisa el espacio libre en disco.' }
    finally { procesando = false }
  }
  async function leerBorrador(input: Record<string, unknown>, paraProgramar = false): Promise<{ v: VideoHecho; b: BorradorYoutube }> {
    const v = buscar(input.cardId, input.ruta)
    const h = huella(v.ruta)
    if (input.huella !== h) throw new Error('El video cambió desde que abriste la revisión. Vuelve a abrirla para revisar la nueva versión.')
    if (typeof input.titulo !== 'string' || typeof input.descripcion !== 'string' || typeof input.infantil !== 'boolean' || typeof input.sintetico !== 'boolean') throw new Error('Revisa los datos de la publicación.')
    if (input.titulo.length > 500 || input.descripcion.length > 10_000) throw new Error('El título o la descripción son demasiado largos.')
    let miniatura: ReturnType<typeof validarMiniatura> | undefined
    if (typeof input.miniatura === 'string' && input.miniatura) miniatura = validarMiniatura(app, v, input.miniatura)
    if (input.revisado === true && (!miniatura || input.huellaMiniatura !== miniatura.huella)) throw new Error('Elige y revisa la miniatura actual antes de marcar esta publicación como revisada.')
    const b: BorradorYoutube = { cardId: v.cardId, ruta: v.ruta, huella: h, titulo: input.titulo, descripcion: input.descripcion, privacidad: 'private', infantil: input.infantil, sintetico: input.sintetico,
      miniatura: miniatura?.ruta, huellaMiniatura: miniatura?.huella, revisado: input.revisado === true, cuando: typeof input.cuando === 'string' && input.cuando ? input.cuando : undefined }
    if (paraProgramar) {
      const peso = statSync(v.ruta).size
      if (!peso || peso > 256 * 1024 ** 3) throw new Error('El video está vacío o supera los 256 GB que acepta YouTube.')
      datosYoutube(b as unknown as Record<string, unknown>)
      if (!b.revisado || !b.miniatura) throw new Error('Marca «Título y miniatura revisados» en cada video seleccionado.')
      if ((await formaYoutube(v)).formato !== 'horizontal') throw new Error('Este video no se pudo identificar como horizontal. Revisa su archivo antes de programar.')
      if (!b.cuando || !/(Z|[+-]\d{2}:\d{2})$/.test(b.cuando) || !Number.isFinite(Date.parse(b.cuando)) || Date.parse(b.cuando) < Date.now() + 120_000) throw new Error('Elige una fecha futura, al menos dos minutos después de ahora, para cada video seleccionado.')
      b.cuando = new Date(b.cuando).toISOString()
      if (enUso(v)) throw new Error('Un agente todavía trabaja en uno de los videos seleccionados. Reintenta cuando termine.')
    }
    return { v, b }
  }
  function json(res: ServerResponse, status: number, data: unknown) {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    res.end(JSON.stringify(data))
    return true
  }
  async function body(req: IncomingMessage) {
    let texto = ''
    for await (const chunk of req) {
      texto += chunk
      if (texto.length > 2_000_000) throw new Error('La petición es demasiado grande.')
    }
    return JSON.parse(texto || '{}')
  }
  async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    if (!url.pathname.startsWith('/api/youtube')) return false
    if (roto) return json(res, 500, { error: 'data/youtube.json no se pudo leer. Recupéralo antes de subir, para no repetir videos.' })
    const post = req.method === 'POST'
    if (post && req.headers.origin && ![new URL(retorno).origin, new URL(retorno).origin.replace('127.0.0.1', 'localhost')].includes(req.headers.origin))
      return json(res, 403, { error: 'La petición tiene que venir de Sloth.' })
    if (post && eliminando) return json(res, 409, { error: 'Espera a que termine de enviar los videos a la Papelera.' })
    try {
      if (url.pathname === '/api/youtube' && req.method === 'GET') {
        await mirarSloth()
        return json(res, 200, estado())
      }
      // El calendario sale del registro de YouTube, incluso cuando el MP4 local ya fue enviado a la Papelera.
      if (url.pathname === '/api/youtube/calendario' && req.method === 'GET') {
        const delCanal = datos.cuenta ? Object.entries(datos.subidas).filter(([k]) => k.startsWith(`${datos.cuenta!.id}:`)).map(([, s]) => s) : []
        const publicaciones = new Map<string, CalendarioYoutube['publicaciones'][number]>()
        for (const s of delCanal) if (s.estado === 'programado' && s.id && s.datos.cuando && Number.isFinite(Date.parse(s.datos.cuando))) publicaciones.set(s.id, { id: s.id, titulo: s.datos.titulo, cuando: s.datos.cuando })
        const pendientes = delCanal.filter((s) => ['cola', 'subiendo', 'preparando'].includes(publico(s).estado) && s.datos.cuando && Date.parse(s.datos.cuando) > Date.now()).length
        const siguiente = huecos(ritmo(), 1, conFecha().map(([, s]) => local(s.datos.cuando!)), Date.now() + MARGEN)[0]
        return json(res, 200, { cuenta: datos.cuenta, publicaciones: [...publicaciones.values()].sort((a, b) => Date.parse(a.cuando) - Date.parse(b.cuando)), pendientes, siguiente } satisfies CalendarioYoutube)
      }
      // Tu ritmo, en «Mis videos». Guardarlo vale para lo que programes después; lo ya programado se mueve solo con «Pasar
      // al ritmo nuevo» (`reacomodar`), aparte para que sea a propósito: vuelve a la cola con su fecha nueva, y la cola solo
      // le cambia el `publishAt` en YouTube, sin subirlo otra vez.
      if (url.pathname === '/api/youtube/ritmo' && req.method === 'GET') return json(res, 200, estadoRitmo())
      if (url.pathname === '/api/youtube/ritmo' && post) {
        datos.ritmo = validarRitmo(await body(req), ritmo())
        guardarDatos()
        return json(res, 200, estadoRitmo())
      }
      if (url.pathname === '/api/youtube/reacomodar' && post) {
        if (!puedeProgramar()) return json(res, 400, { error: 'Vuelve a conectar YouTube en Opciones para conceder el permiso de programar publicaciones.' })
        const cambios = reacomodo()
        for (const { k, s, cuando } of cambios) {
          s.datos.cuando = cuando
          if (s.estado === 'programado') s.estado = 'cola'
          const b = datos.borradores[k.slice(k.indexOf(':') + 1)]
          if (b) b.cuando = cuando
        }
        guardarDatos()
        void seguir()
        return json(res, 200, { ...estadoRitmo(), movidas: cambios.length })
      }
      if (url.pathname === '/api/youtube/catalogo' && req.method === 'GET') return json(res, 200, await catalogo(url.searchParams.get('cardId') ?? undefined))
      // Solo el MP4 ya confirmado en YouTube va a la Papelera. Se conservan la publicación y su registro para no subirlo otra vez.
      if (url.pathname === '/api/youtube/eliminar' && post) {
        eliminando = true
        try {
          const lista = (await body(req)).videos
          if (!Array.isArray(lista) || !lista.length || lista.length > 200) throw new Error('Selecciona entre 1 y 200 videos subidos.')
          const seleccionados: { v: VideoHecho; h: string }[] = []
          const rutas = new Set<string>()
          for (const item of lista) {
            if (!item || typeof item.huella !== 'string' || !/^[a-f0-9]{64}$/.test(item.huella)) throw new Error('Falta la versión del archivo que quieres eliminar. Vuelve a abrir la galería.')
            const v = buscar(item.cardId, item.ruta)
            const ruta = resolve(v.ruta).toLowerCase()
            if (rutas.has(ruta)) throw new Error('Un video aparece dos veces en la selección.')
            rutas.add(ruta)
            seleccionados.push({ v, h: item.huella })
          }
          const listas = seleccionados.filter(({ v, h }) => huella(v.ruta) === h && puedeEliminar(v, h)).map(({ v }) => resolve(v.ruta))
          const siguen = listas.length ? await papelera(listas) : []
          return json(res, 200, { borrados: listas.length - siguen.length, quedan: seleccionados.length - listas.length + siguen.length })
        } finally { eliminando = false }
      }
      const imagenAnalisis = /^\/api\/youtube\/analisis\/([a-f0-9]{64})\/(fotograma-[0-2]|[\w-]{11})\.jpg$/.exec(url.pathname)
      if (imagenAnalisis && req.method === 'GET') return servir(req, res, join(app, 'data', 'youtube', 'analisis', imagenAnalisis[1], `${imagenAnalisis[2]}.jpg`))
      if (url.pathname === '/api/youtube/recomendacion' && req.method === 'GET') {
        const v = buscar(url.searchParams.get('cardId'), url.searchParams.get('ruta'))
        return json(res, 200, recomendar.estado(huella(v.ruta)) ?? null)
      }
      if (url.pathname === '/api/youtube/recomendar' && post) {
        const b = await body(req)
        const v = buscar(b.cardId, b.ruta)
        const card = cards().find((c) => c.id === v.cardId)!
        if (!['titulo', 'miniatura', 'descripcion'].includes(b.tipo)) throw new Error('Elige título, miniatura o descripción.')
        if (b.titulo !== undefined && (typeof b.titulo !== 'string' || !b.titulo.trim() || [...b.titulo].length > 100 || /[<>]/.test(b.titulo))) throw new Error('El título debe tener entre 1 y 100 caracteres, sin < ni >.')
        if (b.tema !== undefined && (typeof b.tema !== 'string' || b.tema.length > 200)) throw new Error('El tema debe ser un texto de hasta 200 caracteres.')
        if (enUso(v)) throw new Error('Espera a que el agente termine de trabajar en este video antes de analizarlo.')
        const s = datos.cuenta && datos.subidas[claveDe(v)]
        if (s && ['cola', 'subiendo', 'preparando', 'programado'].includes(s.estado)) throw new Error('Este video ya está en cola o programado. Revisa sus datos en YouTube Studio.')
        const elegido = modeloYoutube(b, modelos())
        return json(res, 202, recomendar.iniciar(v, card, elegido.model, await entregas(v), b.tema, datos.cuenta, { tipo: b.tipo, titulo: b.titulo, effort: elegido.effort }))
      }
      if (url.pathname === '/api/youtube/miniatura' && req.method === 'GET') {
        const v = buscar(url.searchParams.get('cardId'), url.searchParams.get('ruta'))
        const imagen = validarMiniatura(app, v, url.searchParams.get('imagen') ?? '')
        return servir(req, res, imagen.ruta)
      }
      if (url.pathname === '/api/youtube/elegir-miniatura' && post) {
        const b = await body(req)
        const v = buscar(b.cardId, b.ruta)
        const imagen = validarMiniatura(app, v, b.imagen)
        return json(res, 200, miniaturasYoutube(app, v, imagen.ruta).find((m) => m.ruta === imagen.ruta))
      }
      if ((url.pathname === '/api/youtube/borradores' || url.pathname === '/api/youtube/programar') && post) {
        const programar = url.pathname.endsWith('/programar')
        if (programar && (!datos.cuenta || !puedeProgramar())) return json(res, 400, { error: 'Vuelve a conectar YouTube en Opciones para conceder el permiso de programar publicaciones.' })
        const lista = (await body(req)).borradores
        if (!Array.isArray(lista) || !lista.length || lista.length > 200) throw new Error('Selecciona entre 1 y 200 publicaciones.')
        const revisados = []
        for (const input of lista) revisados.push(await leerBorrador(input, programar))
        const fechas = new Set<string>()
        const huellas = new Set<string>()
        if (programar) for (const { v, b } of revisados) {
          if (huellas.has(b.huella)) throw new Error('Un video aparece dos veces en la selección. Revisa el lote antes de programar.')
          huellas.add(b.huella)
          const previa = datos.subidas[claveDe(v)]
          if (previa && ['cola', 'subiendo', 'preparando', 'programado'].includes(previa.estado)) throw new Error('Uno de estos videos ya está en cola o programado. Actualiza la revisión antes de confirmar.')
          if (previa?.id && !previa.datos.cuando && previa.datos.privacidad !== 'private') throw new Error('Uno de estos videos ya se subió como público o no listado. Revisa su fecha en YouTube Studio.')
          if (fechas.has(b.cuando!) || Object.entries(datos.subidas).some(([k, s]) => k !== claveDe(v) && k.startsWith(`${datos.cuenta!.id}:`) && s.datos.cuando === b.cuando && s.estado !== 'error')) throw new Error('Dos publicaciones tienen la misma fecha y hora. Ajusta sus fechas antes de programarlas.')
          fechas.add(b.cuando!)
        }
        const anteriores = { borradores: { ...datos.borradores }, subidas: { ...datos.subidas } }
        for (const { v, b } of revisados) {
          datos.borradores[b.huella] = b
          if (programar) {
            const clave = claveDe(v)
            const anterior = datos.subidas[clave]
            datos.subidas[clave] = { ...anterior, estado: 'cola', enviados: anterior?.enviados ?? 0, total: statSync(v.ruta).size, datos: b, ruta: v.ruta, cardId: v.cardId, huella: b.huella,
              miniaturaPuesta: anterior?.datos.huellaMiniatura === b.huellaMiniatura && anterior?.miniaturaPuesta, error: undefined }
          }
        }
        try { guardarDatos() } catch (e) { Object.assign(datos, anteriores); throw e }
        if (programar) void seguir()
        return json(res, 200, { guardados: revisados.length, encolados: programar ? revisados.length : 0 })
      }
      if (url.pathname === '/api/youtube/quitar' && post) {
        const b = await body(req)
        const v = buscar(b.cardId, b.ruta)
        if (!datos.cuenta) throw new Error('Conecta el canal para ver su cola.')
        const clave = claveDe(v)
        const s = datos.subidas[clave]
        if (s?.estado !== 'cola' || s.id || activa === clave) throw new Error('Solo se pueden quitar los videos que esperan y todavía no llegaron a YouTube.')
        // Tras un reinicio, una subida a medias vuelve a la cola con su sesión, y pudo terminar en YouTube sin que Sloth se
        // enterara: el video quedaría ahí, privado, y programarlo otra vez subiría una copia. Se pregunta a la sesión antes
        // de olvidarla, como en los Shorts (`redes/youtube.ts`).
        if (s.url) {
          if (!sesionGoogle(s.url)) throw new Error('La sesión de subida guardada no es válida.')
          const pedir = async (u: string, init: RequestInit) => fetch(u, { ...init, headers: { ...init.headers, authorization: `Bearer ${await token()}` }, signal: AbortSignal.timeout(30_000) })
          const r = await pedir(s.url, { method: 'PUT', headers: { 'content-length': '0', 'content-range': `bytes */${s.total}` } })
          if (r.ok) {
            const id = ((await r.json().catch(() => ({}))) as { id?: string }).id
            if (!id) throw new Error('YouTube terminó la subida pero no dijo qué video es. Revisa en YouTube Studio antes de quitarlo.')
            const borrado = await pedir(`https://www.googleapis.com/youtube/v3/videos?id=${encodeURIComponent(id)}`, { method: 'DELETE' })
            if (!borrado.ok && borrado.status !== 404) {
              // No se pudo borrar: se guarda su id para no volver a subirlo, y se deja a la vista para reintentar.
              const e = await errorYoutube(borrado)
              Object.assign(s, { id, estado: 'error', error: 'Ya estaba en YouTube (privado) y no se pudo borrar. Bórralo en YouTube Studio.' })
              guardarDatos()
              throw e
            }
          } else if (r.status !== 308 && r.status !== 404 && r.status !== 410) throw await errorYoutube(r)
        }
        delete datos.subidas[clave]
        guardarDatos()
        return json(res, 200, { ok: true })
      }
      if (url.pathname === '/api/youtube/cliente' && post) {
        if (activa || autorizando || recomendar.ocupado()) return json(res, 409, { error: 'Espera a que termine la subida, el análisis o la conexión.' })
        const cliente = clienteYoutube((await body(req)).cliente)
        credenciales.escribir(CLIENTE, cliente.id)
        credenciales.escribir(SECRETO, cliente.secreto)
        // Conectado con la app de Sloth, se queda así: tu app queda lista para cuando la elijas.
        if (conSloth() && conectado()) return json(res, 200, estado())
        await olvidarCanal()
        permiso = null
        error = undefined
        return json(res, 200, estado())
      }
      // `sloth`: con la app de Google de Sloth, si apoyas; si no, con la tuya.
      if (url.pathname === '/api/youtube/conectar' && post) {
        if (activa || autorizando || recomendar.ocupado()) return json(res, 409, { error: 'Espera a que termine la subida, el análisis o la conexión.' })
        const conLaDeSloth = (await body(req)).sloth === true
        const info = conLaDeSloth ? await mirarSloth(true) : undefined
        if (info && !info.cliente) return json(res, 400, { error: 'La app de YouTube de Sloth todavía no está lista. Conecta tu propia app de Google.' })
        if (info && !info.apoya) return json(res, 402, { error: 'Conectar YouTube con la app de Sloth es para quienes apoyan a Sloth. Apoya, o conecta tu propia app de Google.' })
        const id = info ? info.cliente! : credenciales.leer(CLIENTE)
        if (!id) return json(res, 400, { error: 'Importa primero el JSON de las credenciales OAuth de escritorio de Google Cloud.' })
        permiso = { state: randomBytes(32).toString('base64url'), verifier: randomBytes(32).toString('base64url'), hasta: Date.now() + 10 * 60_000, ...(info ? { sloth: true } : {}) }
        error = undefined
        const q = new URLSearchParams({ client_id: id, redirect_uri: retorno, response_type: 'code',
          scope: permisosDe(!!info),
          state: permiso.state, code_challenge: createHash('sha256').update(permiso.verifier).digest('base64url'), code_challenge_method: 'S256',
          access_type: 'offline', prompt: 'consent select_account'
        })
        return json(res, 200, { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}` })
      }
      if (url.pathname === '/api/youtube/oauth' && req.method === 'GET') {
        const p = permiso
        if (!p || p.hasta < Date.now() || url.searchParams.get('state') !== p.state) return json(res, 400, { error: 'La conexión no es válida o venció. Vuelve a iniciarla desde Sloth.' })
        permiso = null
        autorizando = true
        try {
          if (url.searchParams.has('error')) throw new Error('No se concedió el permiso a Sloth. Puedes conectar el canal de nuevo.')
          const code = url.searchParams.get('code')
          if (!code) throw new Error('Google no devolvió la autorización del canal.')
          const j = p.sloth
            ? await canjear({ code, verifier: p.verifier, retorno }, true)
            : await canjear({ code, code_verifier: p.verifier, redirect_uri: retorno, grant_type: 'authorization_code' }, false)
          if (!j.refresh_token) throw new Error('Google no devolvió el permiso para futuras subidas. Vuelve a conectar el canal.')
          const canal = await cuenta()
          // El permiso de antes no se retira: las variables las comparten la Sloth instalada y la de desarrollo, y la otra
          // seguiría usándolo. Se retira al pulsar «Desconectar canal».
          credenciales.escribir(REFRESH, j.refresh_token)
          credenciales.escribir(CON_SLOTH, p.sloth ? '1' : null)
          credenciales.escribir(PERMISOS, j.scope ?? permisosDe(!!p.sloth))
          datos.cuenta = canal
          datos.revisado = Date.now()
          retirado = false
          guardarDatos()
          error = undefined
          void seguir()
          res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
          res.end('Canal de YouTube conectado. Puedes cerrar esta pestaña y volver a Sloth.')
          return true
        } catch (e) {
          acceso = null
          error = e instanceof Error ? e.message : 'No se pudo conectar YouTube.'
          return json(res, 400, { error })
        } finally { autorizando = false; void seguir() }
      }
      if (url.pathname === '/api/youtube/desconectar' && post) {
        if (activa || autorizando || recomendar.ocupado()) return json(res, 409, { error: 'Espera a que termine la subida, el análisis o la conexión.' })
        await olvidarCanal()
        permiso = null
        error = undefined
        return json(res, 200, estado())
      }
      if (url.pathname === '/api/youtube/subida' && (post || req.method === 'GET')) {
        const b = post ? await body(req) : Object.fromEntries(url.searchParams)
        const card = cards().find((c) => c.id === b.cardId)
        const video = card?.etapas?.length && typeof b.ruta === 'string' && videosDe(card, sessions).find((v) => v.ruta.toLowerCase() === resolve(b.ruta).toLowerCase())
        if (!video) return json(res, 404, { error: 'Este archivo no es un video terminado de Sloth.' })
        if (!conectado() || !datos.cuenta) return post ? json(res, 400, { error: 'Conecta tu canal de YouTube en Opciones antes de subir.' }) : json(res, 200, null)
        const clave = `${datos.cuenta.id}:${huella(video.ruta)}`
        let s = datos.subidas[clave]
        if (!post) return json(res, 200, s ? publico(s) : null)
        // Con `id` ya está en YouTube (p. ej. una programada que falló al poner la miniatura o la fecha): empezar otra subida
        // borraba ese registro y subía el video otra vez. Se retoma con «Reintentar» de su programación.
        if (s && (s.id || ['terminado', 'programado', 'subiendo', 'cola', 'preparando'].includes(s.estado))) return json(res, 200, publico(s))
        if (activa || procesando || permiso || autorizando) return json(res, 409, { error: 'Espera a que termine la otra subida o la conexión del canal.' })
        if (sessions.list().some((m) => m.cardId === card!.id && (m.running || m.background?.length || m.pendiente)))
          return json(res, 409, { error: 'Espera a que el agente termine de trabajar en este estilo antes de subir el video.' })
        const d = datosYoutube(b)
        // Con sesión ya creada, conserva los datos que Google recibió antes del corte.
        const total = statSync(video.ruta).size
        if (!total || total > 256 * 1024 ** 3) return json(res, 400, { error: 'El video está vacío o supera los 256 GB que acepta YouTube.' })
        if (!s || !s.url) s = datos.subidas[clave] = { estado: 'subiendo', enviados: 0, total, datos: d }
        Object.assign(s, { ruta: video.ruta, cardId: video.cardId, huella: huella(video.ruta) })
        s.estado = 'subiendo'
        delete s.error
        activa = clave
        try { guardarDatos() } catch (e) { activa = null; s.estado = 'error'; s.error = 'No se pudo guardar la subida. Revisa el espacio libre en disco.'; throw e }
        void ejecutar(clave).then(seguir).catch(() => { error = 'No se pudo guardar el avance de la subida. Revisa el espacio libre en disco.' })
        return json(res, 202, publico(s))
      }
      return json(res, 404, { error: 'No existe esta función de YouTube.' })
    } catch (e) {
      return json(res, 400, { error: e instanceof Error ? e.message : 'No se pudo completar la petición de YouTube.' })
    }
  }
  /**
   * Cada 30 días se confirma con Google que el permiso sigue, y se vuelven a leer el nombre del canal y los videos que
   * Sloth subió (`refrescarSubidas`), como piden las políticas de la API de YouTube (III.E.4). Si el permiso se retiró
   * desde la cuenta de Google (`retirado`, al renovarlo en cualquier momento), se olvida aquí también, con lo leído del
   * canal (`olvidarCanal`): en cuanto nada lo usa, o en la vuelta diaria.
   */
  async function revisar() {
    if (!conectado() || !datos.cuenta || (!retirado && Date.now() - (datos.revisado ?? 0) < VIGENCIA_YOUTUBE) || activa || procesando || permiso || autorizando) return
    try {
      const canal = await cuenta()
      if (canal.id === datos.cuenta?.id) {
        datos.cuenta = canal
        await refrescarSubidas(canal.id)
      }
      datos.revisado = Date.now()
      guardarDatos()
    } catch {
      if (!retirado || permiso || autorizando) return
      await olvidarCanal()
    }
  }
  // Sin permiso no se guarda nada de YouTube: lo que dejó una versión anterior al desconectar se borra al abrir.
  if (!roto && !conectado() && (datos.cuenta || Object.keys(datos.subidas).length)) {
    datos.cuenta = null
    datos.subidas = {}
    delete datos.revisado
    try { guardarDatos() } catch { /* se vuelve a intentar al abrir */ }
  }
  setTimeout(() => { void seguir(); void revisar() }, 0).unref()
  setInterval(() => { void revisar() }, 24 * 3600_000).unref()
  /**
   * El canal conectado y un token para leer sus números (Ideas → «Tus videos») o subir los Shorts. `alOlvidar`: quien
   * guarde algo del canal lo borra cuando Sloth pierde el permiso (`olvidarCanal`).
   */
  const lectura = { canal: () => (conectado() ? datos.cuenta?.id : undefined), cuenta: () => (conectado() ? datos.cuenta : null), token,
    alOlvidar: (olvidar: (canal: string) => void) => { olvidos.push(olvidar) } }
  // `rutasEnCola`: los videos que esperan subirse o se suben, para no borrarlos con su hilo (`server/borrar-hilo.ts`).
  return { api, lectura, rutasEnCola: () => Object.values(datos.subidas).filter((s) => s.estado === 'cola' || s.estado === 'subiendo' || s.estado === 'preparando').flatMap((s) => (s.ruta ? [s.ruta] : [])), ocupado: () => eliminando ? 'Se están enviando videos de YouTube a la Papelera.' : activa || procesando ? 'Se está preparando una publicación de YouTube. Espera a que termine.' : recomendar.ocupado() ?? (autorizando || permiso && permiso.hasta > Date.now() ? 'Se está conectando el canal de YouTube.' : null) }
}

/** Acepta el JSON descargado para una aplicación de escritorio, nunca una llave de API ni un cliente web. */
export function clienteYoutube(input: unknown): { id: string; secreto: string } {
  const c = (input as { installed?: { client_id?: unknown; client_secret?: unknown } } | null)?.installed
  if (!c || typeof c.client_id !== 'string' || !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(c.client_id) || typeof c.client_secret !== 'string' || !c.client_secret.trim())
    throw new Error('Elige el JSON de un cliente OAuth de tipo «Aplicación de escritorio» en Google Cloud. La llave de API de Ideas no sirve para subir videos.')
  return { id: c.client_id, secreto: c.client_secret }
}

function datosYoutube(b: Record<string, unknown>): DatosYoutube {
  if (typeof b.titulo !== 'string' || !b.titulo.trim() || [...b.titulo.trim()].length > 100 || /[<>]/.test(b.titulo)) throw new Error('El título debe tener entre 1 y 100 caracteres, sin < ni >.')
  if (typeof b.descripcion !== 'string' || Buffer.byteLength(b.descripcion) > 5000 || /[<>]/.test(b.descripcion)) throw new Error('La descripción debe ocupar como máximo 5000 bytes, sin < ni >.')
  if (!['private', 'unlisted', 'public'].includes(String(b.privacidad))) throw new Error('Elige la privacidad del video.')
  if (typeof b.infantil !== 'boolean' || typeof b.sintetico !== 'boolean') throw new Error('Indica si el video es infantil y si contiene material sintético realista.')
  return { titulo: b.titulo.trim(), descripcion: b.descripcion, privacidad: b.privacidad as DatosYoutube['privacidad'], infantil: b.infantil, sintetico: b.sintetico }
}
