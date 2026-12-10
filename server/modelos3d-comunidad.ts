import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { separarPaquetes } from '../shared/paquetes.ts'
import type { Autor, Comunidad3D, Ficha3DComunidad, Modelo3D, Modelo3DComunidad, PublicacionComunidad } from '../shared/types.ts'
import { guardar } from './disco.ts'
import { cuerpo, json as enviar } from './http.ts'

/**
 * Los modelos 3D de la comunidad, en esta computadora (ADR 0031). «Compartir», en la ficha de un modelo tuyo de «Modelos
 * 3D» (o «Compartir todos»), lo empaqueta (`.sloth-modelo`), sube su foto y lo publica en la sección Modelos 3D de la
 * comunidad, donde sale cuando el creador lo aprueba (`licencias/src/comunidad.ts`). Para verlo ahí, la app manda antes el
 * modelo quieto en su foto como `.glb` (lo exporta su visor, `web/src/exportarGlb.ts`) y se gira en la publicación; sin
 * él (sin visor, o si no salió), va su vuelta en video, como antes. Quien apoya los instala uno a uno o todos de una vez.
 *
 * El código de lo instalado vive en la memoria de Sloth, nunca en el disco. Al disco va solo la lista de qué se instaló,
 * con lo público de cada uno (su ficha, su foto y su vuelta, que ve cualquiera en la comunidad): `data/modelos3d-comunidad.json`.
 * Cuando deja de apoyar (`sinApoyo`, `server/licencia.ts`) se borran de la memoria y el cobro ya no le da su paquete;
 * al volver a apoyar, vuelven solos.
 *
 * Para gastar poco del cobro (el plan gratis de Cloudflare da 100.000 peticiones al día para todo Sloth):
 * - Abrir Sloth no baja nada. La biblioteca y `buscar` salen de lo público guardado; «Instalar todos» tampoco baja nada.
 * - Un paquete se baja la primera vez que un agente lo usa, y con él los demás instalados que falten, de `DE_UNA` en
 *   `DE_UNA` por petición (`/comunidad/modelos/paquetes`), no uno por petición.
 * - La sección de la comunidad se lee al abrir «Modelos 3D» y vale `CATALOGO` (el cobro la arma una vez para todos).
 *
 * Los agentes los usan como los de su biblioteca: `modelos.py buscar` y `usar` le preguntan a Sloth (`SLOTH_URL`), y
 * `usar` copia el modelo al proyecto del video, que lo necesita para renderizar. Esas copias se quedan, como los videos.
 * `guardar` no mete en tu biblioteca uno de la comunidad.
 *
 * El paquete es como el de un estilo (`server/estilos.ts`): gzip de 4 bytes con el largo del manifiesto, el manifiesto
 * (JSON) y los archivos uno tras otro. Lleva el modelo y los de tu biblioteca que usa (no los de la plantilla, que trae
 * toda Sloth), cada uno con su ficha, su `.tsx` y sus `archivos/`. Solo importa lo que deja la biblioteca y solo lleva
 * archivos de `TIPOS`; lo mismo se comprueba al instalarlo.
 *
 * - `GET /api/modelos3d/comunidad`: la sección entera, con lo que ya instalaste (`Comunidad3D`).
 * - `POST /api/modelos3d/comunidad/instalar` `{publicacion}` o `{todos: true}`: a la memoria. Da los que entraron y los
 *   que no, con por qué.
 * - `POST /api/modelos3d/comunidad/quitar` `{publicacion}`.
 * - `POST /api/modelos3d/comunidad/compartir` `{id, texto?, glb?}`: lo publica o, si ya lo compartiste desde aquí, pone al día
 *   esa publicación (`data/modelos3d-compartidos.json`), que vuelve a esperar al creador. `glb`: la llave del modelo para
 *   girarlo, ya subido (`POST /api/comunidad/archivo?tipo=model/gltf-binary`).
 * - `GET /api/modelos3d/comunidad/fichas` y `GET /api/modelos3d/comunidad/modelo/<id>`: para `modelos.py`, las fichas de
 *   los instalados y los archivos de uno (en base64). Sin apoyo no hay fichas (solo los ids `cerrados`) y los archivos dan 402.
 */

export const TIPO = 'application/x-sloth-modelo'
export const FORMATO = 1
/** Lo más que pesa un paquete ya comprimido (lo mismo topa el Worker) y lo que ocupa abierto. */
export const PESO = 10 * 1024 * 1024
const ABIERTO = 40 * 1024 * 1024
const MAX_ARCHIVOS = 300
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/
const esId = (id: unknown) => typeof id === 'string' && id.length <= 60 && ID.test(id)
/** Lo único que un modelo importa, además de ./comun y otros modelos (`PERMITIDOS` de `modelos.py`). */
const PERMITIDOS = /^(react|react-dom|three|three\/.+|@react-three\/fiber|remotion|@remotion\/.+)$/
/** Lo que va en `archivos/`: texturas, geometría, letras y sonido. Y el decodificador de Draco, con su nombre (`importar`). */
const TIPOS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'glb', 'gltf', 'bin', 'ktx2', 'hdr', 'json', 'txt', 'woff', 'woff2', 'ttf', 'otf', 'mp3', 'wav', 'ogg', 'm4a', 'mp4', 'webm'])
const DRACO = new Set(['draco/draco_wasm_wrapper.js', 'draco/draco_decoder.wasm', 'draco/draco_decoder.js'])
/**
 * Lo que ningún modelo de la biblioteca usa (se miró en todas): pedir algo a internet o a la API de Sloth, abrir ventanas
 * o leer lo guardado en el navegador. Sus archivos los carga three con `staticFile`.
 */
const RIESGO = /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|importScripts|sendBeacon|eval)\s*\(|\bnew\s+(?:XMLHttpRequest|WebSocket|EventSource|Function)\b|\bFunction\s*\(|document\.cookie|\b(?:localStorage|sessionStorage|indexedDB)\b|window\.open|\b(?:https?|wss?):\/\//
/** Sin sus comentarios: la licencia de un .glb importado lleva su enlace (`// Licencia: …`). */
const sinComentarios = (t: string) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
/** De su ficha no viaja de qué video de su autor salió: es el nombre de una carpeta suya. */
const NO_VIAJA = ['origen']
const SOLO_APOYO = 'Los modelos 3D de la comunidad son para quienes apoyan a Sloth. Vuelve a apoyar y regresan a tu biblioteca.'
/** La llave de un `.glb` ya subido a la comunidad. */
const LLAVE_GLB = /^[a-z0-9]{20}\.glb$/

export class ModeloMalo extends Error {}

class Rechazo extends Error {
  constructor(
    readonly status: number,
    mensaje: string
  ) {
    super(mensaje)
  }
}

/** Lo de `modelo.json` que se usa aquí; lo demás viaja tal cual. */
export interface Ficha {
  nombre: string
  resumen?: string
  categoria?: string
  descripcion: string
  hace?: string[]
  etiquetas?: string[]
  exporta: string[]
  usa: string[]
  creado?: string
  actualizado?: string
  [otro: string]: unknown
}

/** Un modelo de un paquete: su ficha y sus archivos (`<id>.tsx` y `archivos/…`). */
export interface Pieza {
  id: string
  ficha: Ficha
  archivos: Map<string, Buffer>
}

interface Manifiesto {
  formato: number
  /** La versión de Sloth donde se compartió. */
  sloth: string
  /** El que se comparte; los demás son los que usa. */
  id: string
  modelos: { id: string; ficha: Ficha; archivos: { ruta: string; bytes: number }[] }[]
}

const extension = (ruta: string) => (/\.([a-z0-9]+)$/i.exec(ruta)?.[1] ?? '').toLowerCase()

/** Los archivos de una carpeta y las de dentro, con `/`. */
function archivosDe(carpeta: string, dentro = ''): string[] {
  if (!existsSync(carpeta)) return []
  return readdirSync(join(carpeta, dentro), { withFileTypes: true }).flatMap((e) => {
    const ruta = dentro ? `${dentro}/${e.name}` : e.name
    return e.isDirectory() ? archivosDe(carpeta, ruta) : e.isFile() ? [ruta] : []
  })
}

/** Los modelos que trae la plantilla de toda Sloth (la moneda, el ícono 3D): no viajan, porque todos los tienen. */
export function deLaPlantilla(biblioteca: string): Set<string> {
  const plantilla = join(biblioteca, 'plantilla')
  return new Set(existsSync(plantilla) ? readdirSync(plantilla).filter((id) => existsSync(join(plantilla, id, 'modelo.json'))) : [])
}

/** Que un modelo sea un modelo de la biblioteca y no traiga nada más: lo que importa, sus archivos y su ficha. */
function comprobar(p: Pieza, ids: Set<string>, plantilla: Set<string>) {
  if (!ID.test(p.id) || p.id.length > 60) throw new ModeloMalo('El nombre de un modelo no es válido.')
  const f = p.ficha
  if (!f || typeof f.nombre !== 'string' || typeof f.descripcion !== 'string' || !Array.isArray(f.exporta) || !Array.isArray(f.usa))
    throw new ModeloMalo(`La ficha de «${p.id}» no es la de un modelo 3D.`)
  const tsx = p.archivos.get(`${p.id}.tsx`)
  if (!tsx) throw new ModeloMalo(`A «${p.id}» le falta su ${p.id}.tsx.`)
  for (const ruta of p.archivos.keys()) {
    if (ruta === `${p.id}.tsx`) continue
    const resto = ruta.slice('archivos/'.length)
    const partes = resto.split('/')
    // Con punto o espacio al final, Windows recorta el nombre al abrirlo («.. » acaba en «..»): no entra.
    if (!ruta.startsWith('archivos/') || ruta.includes('\\') || ruta.includes(':') || partes.some((x) => !x || x === '.' || x === '..' || /[. ]$/.test(x)) || !(TIPOS.has(extension(resto)) || DRACO.has(resto)))
      throw new ModeloMalo(`«${p.id}» trae un archivo que no va en un modelo 3D: ${ruta.slice(0, 120)}`)
  }
  const texto = tsx.toString('utf8')
  if (/\brequire\s*\(|\bimport\s*\(/.test(texto)) throw new ModeloMalo(`«${p.id}» carga código al correr (import() o require): un modelo solo importa, arriba, lo que deja la biblioteca.`)
  // Corre en el navegador del render, que también ve la API de Sloth: un modelo solo dibuja con sus archivos.
  const riesgo = RIESGO.exec(sinComentarios(texto))
  if (riesgo) throw new ModeloMalo(`«${p.id}» se conecta a otro lado o lee lo de la computadora (${riesgo[0].trim()}): un modelo 3D solo dibuja, con sus archivos.`)
  for (const [, de] of texto.matchAll(/(?:\bfrom|^\s*import)\s*["']([^"']+)["']/gm)) {
    if (de.startsWith('./')) {
      const otro = de.slice(2)
      if (otro !== 'comun' && !ids.has(otro) && !plantilla.has(otro)) throw new ModeloMalo(`«${p.id}» importa «${de}», que no viene con él.`)
    } else if (!PERMITIDOS.test(de)) throw new ModeloMalo(`«${p.id}» importa «${de}»: un modelo solo usa react, three, @react-three/fiber, remotion, ./comun y otros modelos.`)
  }
  for (const u of f.usa) if (!ids.has(String(u)) && !plantilla.has(String(u))) throw new ModeloMalo(`«${p.id}» usa «${u}», que no viene con él.`)
}

/** Un modelo de tu biblioteca (`<biblioteca>/modelos/<id>`) y los que usa, en un paquete. El que se comparte va primero. */
export function empaquetar(biblioteca: string, id: string, sloth: string): { paquete: Buffer; piezas: Pieza[] } {
  const plantilla = deLaPlantilla(biblioteca)
  const piezas: Pieza[] = []
  const junta = (x: string, de?: string) => {
    if (piezas.some((p) => p.id === x) || (de && plantilla.has(x))) return
    const carpeta = join(biblioteca, 'modelos', x)
    if (!ID.test(x) || !existsSync(join(carpeta, 'modelo.json')))
      throw new ModeloMalo(de ? `«${de}» usa «${x}», que no está en tu biblioteca: sin él no se puede compartir.` : 'Ese modelo no está en tu biblioteca: solo se comparten los tuyos.')
    const ficha = JSON.parse(readFileSync(join(carpeta, 'modelo.json'), 'utf8')) as Ficha
    for (const k of NO_VIAJA) delete ficha[k]
    ficha.usa = Array.isArray(ficha.usa) ? ficha.usa : []
    const archivos = new Map<string, Buffer>()
    const tsx = join(carpeta, `${x}.tsx`)
    if (!existsSync(tsx)) throw new ModeloMalo(`A «${x}» le falta su ${x}.tsx.`)
    archivos.set(`${x}.tsx`, readFileSync(tsx))
    for (const ruta of archivosDe(join(carpeta, 'archivos'))) archivos.set(`archivos/${ruta}`, readFileSync(join(carpeta, 'archivos', ...ruta.split('/'))))
    piezas.push({ id: x, ficha, archivos })
    for (const u of ficha.usa) junta(String(u), x)
  }
  junta(id)
  const ids = new Set(piezas.map((p) => p.id))
  for (const p of piezas) comprobar(p, ids, plantilla)
  const rutas = piezas.flatMap((p) => [...p.archivos.keys()].map((r) => ({ p, r })))
  if (rutas.length > MAX_ARCHIVOS) throw new ModeloMalo(`Lleva ${rutas.length} archivos; un modelo lleva hasta ${MAX_ARCHIVOS}.`)
  const manifiesto: Manifiesto = {
    formato: FORMATO,
    sloth,
    id,
    modelos: piezas.map((p) => ({ id: p.id, ficha: p.ficha, archivos: [...p.archivos].map(([ruta, b]) => ({ ruta, bytes: b.length })) }))
  }
  const cabeza = Buffer.from(JSON.stringify(manifiesto), 'utf8')
  const largo = Buffer.alloc(4)
  largo.writeUInt32BE(cabeza.length)
  const paquete = gzipSync(Buffer.concat([largo, cabeza, ...rutas.map(({ p, r }) => p.archivos.get(r)!)]), { level: 9 })
  if (paquete.length > PESO) throw new ModeloMalo(`Pesa ${(paquete.length / 1024 ** 2).toFixed(1)} MB; un modelo 3D pesa hasta ${PESO / 1024 ** 2} MB. Baja el peso de sus texturas o de su .glb.`)
  return { paquete, piezas }
}

/** Abre un paquete y comprueba cada modelo como al empaquetarlo. */
export function leer(paquete: Buffer, plantilla: Set<string>): { principal: string; piezas: Pieza[] } {
  const malo = 'Ese archivo no es un modelo 3D de Sloth, o está dañado.'
  if (paquete.length > PESO) throw new ModeloMalo(malo)
  let todo: Buffer
  let m: Manifiesto
  try {
    todo = gunzipSync(paquete, { maxOutputLength: ABIERTO })
    m = JSON.parse(todo.subarray(4, 4 + todo.readUInt32BE(0)).toString('utf8'))
  } catch {
    throw new ModeloMalo(malo)
  }
  if (typeof m?.formato !== 'number' || !Array.isArray(m.modelos) || !m.modelos.length) throw new ModeloMalo(malo)
  if (m.formato > FORMATO) throw new ModeloMalo('Ese modelo es de una Sloth más nueva: actualiza la tuya para usarlo.')
  let desde = 4 + todo.readUInt32BE(0)
  let cuantos = 0
  const piezas = m.modelos.map((x): Pieza => {
    const archivos = new Map<string, Buffer>()
    for (const a of Array.isArray(x?.archivos) ? x.archivos : []) {
      if (++cuantos > MAX_ARCHIVOS) throw new ModeloMalo(malo)
      if (!Number.isInteger(a?.bytes) || a.bytes < 0 || desde + a.bytes > todo.length) throw new ModeloMalo('El modelo está dañado: faltan archivos.')
      archivos.set(String(a.ruta ?? ''), todo.subarray(desde, desde + a.bytes))
      desde += a.bytes
    }
    return { id: String(x?.id ?? ''), ficha: x?.ficha, archivos }
  })
  const ids = new Set(piezas.map((p) => p.id))
  if (ids.size !== piezas.length || piezas[0].id !== m.id) throw new ModeloMalo(malo)
  for (const p of piezas) comprobar(p, ids, plantilla)
  return { principal: m.id, piezas }
}

/** Lo que la comunidad ve del modelo sin su paquete (`Ficha3DComunidad`). */
export function fichaPublica(p: Pieza, vuelta: boolean): Ficha3DComunidad {
  const f = p.ficha
  return {
    id: p.id,
    ...(f.resumen ? { resumen: f.resumen } : {}),
    ...(f.categoria ? { categoria: f.categoria } : {}),
    descripcion: f.descripcion,
    hace: f.hace ?? [],
    etiquetas: f.etiquetas ?? [],
    exporta: f.exporta,
    ...(f.usa.length ? { usa: f.usa.map(String) } : {}),
    ...(vuelta ? { vuelta } : {})
  }
}

/** Lo que dice su publicación si su autor no escribe otra cosa: qué es y qué puede hacer. */
export const textoDe = (f: Ficha) => `${f.descripcion}${f.hace?.length ? `\n\nQué puede hacer: ${f.hace.join('; ')}.` : ''}`

/** Los paquetes que se piden juntos: los que el cobro da de una vez (`PAQUETES_DE_UNA`, por el plan gratis). */
const DE_UNA = 40
/** Cuánto vale la sección de la comunidad que ya se leyó. */
const CATALOGO = 10 * 60_000

/** Uno instalado, con lo público de su publicación (lo que ve cualquiera en la comunidad). Es lo único que va al disco. */
interface Instalado {
  publicacion: string
  id: string
  /** Su paquete de hoy. */
  llave: string
  nombre: string
  autor: Autor
  ficha: Ficha3DComunidad
  vista?: string
  giro?: string
  vuelta?: string
  /** El modelo para girarlo (su URL), si su publicación lo trae. */
  glb?: string
  creado?: string
  actualizado?: string
}

/** Lo bajado de una publicación, en la memoria: sus modelos (el suyo primero). */
interface EnMemoria {
  llave: string
  principal: string
  piezas: Pieza[]
}

interface Seccion {
  publicaciones: PublicacionComunidad[]
  apoya: boolean
}

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))
const estado = (e: unknown) => (typeof (e as { status?: unknown })?.status === 'number' ? (e as { status: number }).status : undefined)

/** Lo público de una publicación de la sección, para guardarlo al instalar. */
function instaladoDe(p: PublicacionComunidad): Instalado | undefined {
  const a = p.adjuntos.find((x) => x.tipo === 'modelo')
  // Su id y los que usa son nombres de carpeta para `modelos.py` (su foto, su copia en el proyecto): solo los de la biblioteca.
  if (!a?.modelo || !esId(a.modelo.id) || !(a.modelo.usa ?? []).every(esId)) return
  const video = p.adjuntos.find((x) => x.tipo === 'video')
  return {
    publicacion: p.id,
    id: a.modelo.id,
    llave: a.llave,
    nombre: a.nombre ?? p.titulo,
    autor: { id: p.autor.id, nombre: p.autor.nombre },
    ficha: a.modelo,
    vista: p.adjuntos.find((x) => x.tipo === 'imagen')?.url,
    giro: video?.url,
    ...(a.modelo.vuelta && video ? { vuelta: video.url } : {}),
    ...(a.glbUrl ? { glb: a.glbUrl } : {}),
    creado: p.creada.slice(0, 10),
    actualizado: (p.editada ?? p.creada).slice(0, 10)
  }
}

/** Cómo se ve en la biblioteca, con lo público. */
const comoModelo = (i: Instalado): Modelo3D => ({
  id: i.id,
  nombre: i.nombre,
  ...(i.ficha.resumen ? { resumen: i.ficha.resumen } : {}),
  ...(i.ficha.categoria ? { categoria: i.ficha.categoria } : {}),
  descripcion: i.ficha.descripcion,
  hace: i.ficha.hace,
  etiquetas: i.ficha.etiquetas,
  exporta: i.ficha.exporta,
  usa: i.ficha.usa ?? [],
  ...(i.creado ? { creado: i.creado } : {}),
  ...(i.actualizado ? { actualizado: i.actualizado } : {}),
  vista: i.vista,
  giro: i.giro,
  vuelta: i.vuelta,
  ...(i.glb ? { glb: i.glb } : {}),
  procedencia: 'comunidad',
  comunidad: { publicacion: i.publicacion, autor: i.autor }
})

export function modelos3dComunidad(o: {
  /** Donde van `data/modelos3d-comunidad.json` y `data/modelos3d-compartidos.json`. */
  app: string
  /** La skill `modelos-3d`, la biblioteca de esta computadora. */
  biblioteca: string
  sloth: string
  /** Si esta computadora ya no apoya (la del creador, nunca). */
  sinApoyo(): boolean
  /** Una petición al Worker, con quién eres (`nube` de `server/comunidad.ts`). */
  nube(ruta: string, init?: { metodo?: string; cuerpo?: string | Buffer; tipo?: string }): Promise<Response>
}) {
  const archivoLista = join(o.app, 'data', 'modelos3d-comunidad.json')
  const archivoCompartidos = join(o.app, 'data', 'modelos3d-compartidos.json')
  const leerJson = <T>(archivo: string, vacio: T): T => {
    try {
      return JSON.parse(readFileSync(archivo, 'utf8')) as T
    } catch {
      return vacio
    }
  }
  const escribir = (archivo: string, datos: unknown) => {
    mkdirSync(dirname(archivo), { recursive: true })
    guardar(archivo, `${JSON.stringify(datos, null, 2)}\n`)
  }
  let instalados = (leerJson<{ instalados?: Instalado[] }>(archivoLista, {}).instalados ?? []).filter(
    (i) => typeof i?.publicacion === 'string' && esId(i.id) && typeof i.llave === 'string' && !!i.ficha && (i.ficha.usa ?? []).every(esId)
  )
  const apuntar = () => escribir(archivoLista, { instalados })
  /** En qué publicación compartiste cada modelo tuyo, por su id: al volver a compartirlo se pone al día esa. */
  const compartidos = () => leerJson<Record<string, string>>(archivoCompartidos, {})
  /** Lo bajado, por publicación. */
  const memoria = new Map<string, EnMemoria>()
  /** Los que no se pudieron abrir, por publicación, con por qué: se dice al pedirlos. */
  const fallidos = new Map<string, string>()

  /** Los ids que ya tiene tu biblioteca: los tuyos y los de la plantilla. Uno de la comunidad no los pisa. */
  function locales(): Set<string> {
    const modelos = join(o.biblioteca, 'modelos')
    const tuyos = existsSync(modelos) ? readdirSync(modelos).filter((id) => existsSync(join(modelos, id, 'modelo.json'))) : []
    return new Set([...tuyos, ...deLaPlantilla(o.biblioteca)])
  }

  /** Cada modelo en la memoria por su id (el instalado y los que usa). */
  function porId(): Map<string, Pieza> {
    const m = new Map<string, Pieza>()
    for (const de of memoria.values()) for (const pieza of de.piezas) if (!m.has(pieza.id)) m.set(pieza.id, pieza)
    return m
  }

  async function pedir<T>(ruta: string, init?: Parameters<typeof o.nube>[1]): Promise<T> {
    const r = await o.nube(ruta, init)
    const j = (await r.json().catch(() => ({}))) as T & { error?: string }
    if (!r.ok) throw new Rechazo(r.status, j.error ?? `La comunidad respondió ${r.status}.`)
    return j
  }
  const subir = (bytes: Buffer, tipo: string) => pedir<{ llave: string }>('/comunidad/archivo', { metodo: 'PUT', cuerpo: bytes, tipo })

  /** La sección Modelos 3D de la comunidad, que vale `CATALOGO`: se lee al abrir «Modelos 3D», al instalar y al compartir. */
  let catalogoGuardado: { cuando: number; datos: Promise<Seccion> } | null = null
  function catalogo(fresco = false): Promise<Seccion> {
    if (!fresco && catalogoGuardado && Date.now() - catalogoGuardado.cuando < CATALOGO) return catalogoGuardado.datos
    const datos = pedir<Seccion>('/comunidad/modelos')
    catalogoGuardado = { cuando: Date.now(), datos }
    datos.then(refrescar, () => (catalogoGuardado = null))
    return datos
  }

  /** Lo público de los instalados, como está hoy en la sección (su autor pudo mandar otra versión, ya aprobada). */
  function refrescar({ publicaciones }: Seccion) {
    let cambio = false
    instalados = instalados.map((i) => {
      const p = publicaciones.find((x) => x.id === i.publicacion && !x.porAprobar)
      const hoy = p && instaladoDe(p)
      if (!hoy || hoy.id !== i.id || JSON.stringify(hoy) === JSON.stringify(i)) return i
      cambio = true
      return hoy
    })
    if (cambio) apuntar()
  }

  const vaciar = () => (memoria.clear(), fallidos.clear())

  /** Baja los paquetes de esos instalados, de `DE_UNA` en `DE_UNA`, y los deja en la memoria. */
  async function bajarJuntos(lista: Instalado[]) {
    const plantilla = deLaPlantilla(o.biblioteca)
    for (let i = 0; i < lista.length; i += DE_UNA) {
      const parte = lista.slice(i, i + DE_UNA)
      const r = await o.nube('/comunidad/modelos/paquetes', { cuerpo: JSON.stringify({ llaves: parte.map((x) => x.llave) }) })
      if (r.status === 402) throw new Rechazo(402, ((await r.json().catch(() => ({}))) as { error?: string }).error ?? SOLO_APOYO)
      if (!r.ok) throw new Rechazo(502, 'No hay conexión con la comunidad de Sloth.')
      const llegaron = separarPaquetes(new Uint8Array(await r.arrayBuffer()))
      // Si dejó de apoyar mientras se bajaban, no se quedan.
      if (o.sinApoyo()) return vaciar()
      for (const { llave, bytes } of llegaron) {
        const inst = parte.find((x) => x.llave === llave)
        if (!inst) continue
        try {
          memoria.set(inst.publicacion, { llave, ...leer(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), plantilla) })
          fallidos.delete(inst.publicacion)
        } catch (e) {
          // Uno dañado no tumba a los demás: se dice al pedirlo.
          fallidos.set(inst.publicacion, mensaje(e))
        }
      }
    }
  }

  /**
   * Que los instalados estén en la memoria con su paquete de hoy: se llama cuando un agente pide uno, no al abrir Sloth.
   * Si alguno ya no está con su llave (su autor mandó otra versión y se aprobó), se lee la sección y se pide el de hoy.
   */
  let asegurando: Promise<void> | null = null
  function asegurar(): Promise<void> {
    if (o.sinApoyo()) return Promise.resolve(vaciar())
    const faltan = () => instalados.filter((i) => memoria.get(i.publicacion)?.llave !== i.llave && !fallidos.has(i.publicacion))
    if (!faltan().length) return Promise.resolve()
    return (asegurando ??= (async () => {
      try {
        await bajarJuntos(faltan())
        if (faltan().length) {
          refrescar(await catalogo(true))
          await bajarJuntos(faltan())
        }
      } finally {
        asegurando = null
      }
    })())
  }

  async function instalar(c: { publicacion?: unknown; todos?: unknown }): Promise<{ instalados: string[]; saltados: { nombre: string; por: string }[] }> {
    if (o.sinApoyo()) throw new Rechazo(402, SOLO_APOYO)
    const datos = await catalogo(true)
    if (!datos.apoya) throw new Rechazo(402, SOLO_APOYO)
    // «Instalar todos» no toma los que aún no se aprueban (los ve su autor, y el creador).
    const elegidas = c.todos === true ? datos.publicaciones.filter((p) => !p.porAprobar) : datos.publicaciones.filter((p) => p.id === c.publicacion)
    if (c.todos !== true && !elegidas.length) throw new Rechazo(404, 'Ese modelo ya no está en la comunidad.')
    const plantilla = deLaPlantilla(o.biblioteca)
    const tuyos = locales()
    const mios = new Set(Object.values(compartidos()))
    const entraron: string[] = []
    const saltados: { nombre: string; por: string }[] = []
    for (const p of elegidas) {
      const nuevo = instaladoDe(p)
      if (!nuevo || instalados.some((i) => i.publicacion === p.id)) continue
      const ya = new Set(instalados.map((i) => i.id))
      // Lo que usa, si choca con uno tuyo o con otro instalado, tomaría el otro al usarlo: no se instala.
      const choca = (nuevo.ficha.usa ?? []).find((u) => !plantilla.has(u) && (tuyos.has(u) || ya.has(u)))
      const por = mios.has(p.id)
        ? 'Es tuyo: ya está en tu biblioteca.'
        : tuyos.has(nuevo.id)
          ? `Ya tienes en tu biblioteca un modelo «${nuevo.id}».`
          : ya.has(nuevo.id)
            ? `Ya instalaste otro modelo «${nuevo.id}».`
            : choca
              ? `Usa un modelo «${choca}», y ya tienes otro con ese nombre.`
              : ''
      if (por) {
        saltados.push({ nombre: nuevo.nombre, por })
        continue
      }
      // No se baja nada todavía: su paquete llega la primera vez que un agente lo usa.
      instalados = [...instalados, nuevo]
      entraron.push(nuevo.nombre)
    }
    if (entraron.length) apuntar()
    return { instalados: entraron, saltados }
  }

  function quitar(publicacion: string) {
    memoria.delete(publicacion)
    fallidos.delete(publicacion)
    instalados = instalados.filter((i) => i.publicacion !== publicacion)
    apuntar()
    return { ok: true }
  }

  async function compartir(id: string, texto?: unknown, glb?: unknown): Promise<PublicacionComunidad> {
    const { paquete, piezas } = empaquetar(o.biblioteca, id, o.sloth)
    const carpeta = join(o.biblioteca, 'modelos', id)
    const vista = join(carpeta, 'vista.webp')
    if (!existsSync(vista)) throw new ModeloMalo('A este modelo aún le falta su foto: espera a que salga y vuelve a intentarlo.')
    // Con el modelo para girarlo, el video sobra; sin él, su vuelta (o su giro) como antes.
    const conGlb = typeof glb === 'string' && LLAVE_GLB.test(glb) ? glb : undefined
    const vuelta = join(carpeta, 'vuelta.webm')
    const giro = join(carpeta, 'vista.webm')
    const video = conGlb ? undefined : existsSync(vuelta) ? vuelta : existsSync(giro) ? giro : undefined
    const [modelo, foto, mov] = await Promise.all([subir(paquete, TIPO), subir(readFileSync(vista), 'image/webp'), video ? subir(readFileSync(video), 'video/webm') : undefined])
    const { ficha } = piezas[0]
    const datos = {
      categoria: 'modelos',
      titulo: ficha.nombre,
      texto: (typeof texto === 'string' && texto.trim()) || textoDe(ficha),
      adjuntos: [
        { tipo: 'modelo', llave: modelo.llave, nombre: ficha.nombre, modelo: fichaPublica(piezas[0], !!video && video === vuelta), ...(conGlb ? { glb: conGlb } : {}) },
        { tipo: 'imagen', llave: foto.llave },
        ...(mov ? [{ tipo: 'video', llave: mov.llave, poster: foto.llave }] : [])
      ]
    }
    const ya = compartidos()[id]
    // La de antes, si sigue y es tuya; si no, otra.
    const puesta = ya
      ? await pedir<PublicacionComunidad>(`/comunidad/p/${ya}`, { cuerpo: JSON.stringify(datos) }).catch((e) => {
          if (estado(e) === 404 || estado(e) === 403) return undefined
          throw e
        })
      : undefined
    const p = puesta ?? (await pedir<PublicacionComunidad>('/comunidad/publicar', { cuerpo: JSON.stringify(datos) }))
    escribir(archivoCompartidos, { ...compartidos(), [id]: p.id })
    catalogoGuardado = null
    return p
  }

  /** Un modelo de la sección como lo ve esta computadora. */
  function deLaSeccion(p: PublicacionComunidad, mios: Set<string>): Modelo3DComunidad | undefined {
    const i = instaladoDe(p)
    if (!i) return
    return {
      ...comoModelo(i),
      comunidad: { publicacion: p.id, autor: p.autor },
      instalado: instalados.some((x) => x.publicacion === p.id),
      ...(mios.has(p.id) ? { suyo: true } : {}),
      ...(p.porAprobar ? { porAprobar: true } : {})
    }
  }

  async function seccion(): Promise<Comunidad3D> {
    const sin = o.sinApoyo()
    const cerrados = sin ? instalados.length : 0
    let datos: Seccion
    try {
      datos = await catalogo()
    } catch (e) {
      return { apoya: !sin, modelos: [], cerrados, error: mensaje(e) }
    }
    const yaCompartidos = compartidos()
    const mios = new Set(Object.values(yaCompartidos))
    const enLaSeccion = new Set(datos.publicaciones.map((p) => p.id))
    return {
      apoya: datos.apoya && !sin,
      modelos: datos.publicaciones.flatMap((p) => deLaSeccion(p, mios) ?? []),
      cerrados,
      compartidos: Object.entries(yaCompartidos).flatMap(([id, publicacion]) => (enLaSeccion.has(publicacion) ? [id] : []))
    }
  }

  /** Los instalados, para enseñarlos en tu biblioteca (`GET /api/modelos3d`), con lo público: no baja nada. Sin apoyo, ninguno. */
  const enLaBiblioteca = (): Modelo3D[] => (o.sinApoyo() ? [] : instalados.map(comoModelo))

  /** Para `modelos.py buscar` y `lista`: las fichas públicas de los instalados, sin bajar nada. Sin apoyo, solo sus ids. */
  function fichas() {
    if (o.sinApoyo()) return { modelos: [], cerrados: instalados.map((i) => i.id) }
    return {
      modelos: instalados.map((i) => ({ id: i.id, ficha: { nombre: i.nombre, ...i.ficha, usa: i.ficha.usa ?? [] }, principal: true, autor: i.autor.nombre, ...(i.vista ? { vista: i.vista } : {}) })),
      cerrados: []
    }
  }

  /** Para `modelos.py usar`: el código y los archivos de uno (o de uno que usa), que se bajan entonces si faltan. */
  async function archivos(id: string) {
    if (o.sinApoyo()) throw new Rechazo(402, SOLO_APOYO)
    await asegurar()
    const pieza = porId().get(id)
    if (!pieza) {
      const fallo = instalados.find((i) => i.id === id && fallidos.has(i.publicacion))
      if (fallo) throw new ModeloMalo(`«${id}» no se pudo abrir: ${fallidos.get(fallo.publicacion)}`)
      throw new Rechazo(404, `«${id}» no está entre tus modelos de la comunidad.`)
    }
    return { id, ficha: pieza.ficha, archivos: Object.fromEntries([...pieza.archivos].map(([ruta, b]) => [ruta, b.toString('base64')])) }
  }

  async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const ruta = url.pathname
    if (ruta !== '/api/modelos3d/comunidad' && !ruta.startsWith('/api/modelos3d/comunidad/')) return false
    const metodo = req.method ?? 'GET'
    try {
      if (ruta === '/api/modelos3d/comunidad' && metodo === 'GET') return enviar(res, 200, await seccion())
      if (ruta === '/api/modelos3d/comunidad/instalar' && metodo === 'POST') return enviar(res, 200, await instalar(await cuerpo(req)))
      if (ruta === '/api/modelos3d/comunidad/quitar' && metodo === 'POST') return enviar(res, 200, quitar(String((await cuerpo<{ publicacion?: unknown }>(req)).publicacion ?? '')))
      if (ruta === '/api/modelos3d/comunidad/compartir' && metodo === 'POST') {
        const { id, texto, glb } = await cuerpo<{ id?: unknown; texto?: unknown; glb?: unknown }>(req)
        return enviar(res, 200, await compartir(String(id ?? ''), texto, glb))
      }
      if (ruta === '/api/modelos3d/comunidad/fichas' && metodo === 'GET') return enviar(res, 200, fichas())
      const uno = /^\/api\/modelos3d\/comunidad\/modelo\/([a-z0-9-]+)$/.exec(ruta)
      if (uno && metodo === 'GET') return enviar(res, 200, await archivos(uno[1]))
    } catch (e) {
      return enviar(res, e instanceof ModeloMalo ? 400 : (estado(e) ?? 500), { error: mensaje(e) })
    }
    return false
  }

  return {
    api,
    enLaBiblioteca,
    seccion,
    instalar,
    quitar,
    compartir,
    fichas,
    archivos,
    /** Cuando esta computadora deja de apoyar, lo bajado sale de la memoria. Al volver, se baja otra vez al usarlo. */
    alCambiarApoyo: (sin: boolean) => {
      if (sin) vaciar()
    },
    /** Cuántos paquetes hay en la memoria (para las pruebas). */
    enMemoria: () => memoria.size
  }
}
