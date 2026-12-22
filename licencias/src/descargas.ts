/** Descargas de instaladores, actualizaciones de `electron-updater`, anticipo de versiones y publicación en R2. */
import type { VersionLiberable } from '../../shared/types.ts'
import { DIA, Rechazo, apoya, conLlave, cuerpo, delCreador, json, type Env } from './base.ts'
import { abreALaPrimera, avisoMac, type Ultima } from './paginas.ts'
import { APERTURA_VOZ } from './voz-mensual.ts'

/**
 * Lo que sube `npm run publicar` de cada sistema: el instalador (el .exe de Windows, el .dmg de Mac, el AppImage de Linux),
 * el .zip con que se actualiza la de Mac, sus mapas de bloques y `latest.yml` (`latest-mac.yml`, `latest-linux.yml`), el
 * que lee electron-updater. `tipo` es lo que va tras la versión: el de cada archivo que se poda.
 */
const BINARIO = /^Sloth-(?:Setup-)?\d+\.\d+\.\d+(?<tipo>\.exe|-mac-(?:arm64|x64)\.(?:dmg|zip)|-mac12-x64\.(?:dmg|zip)|-linux-(?:arm64|x86_64)\.AppImage)$/
const AL_DIA = /^latest(-mac|-arm64-mac|-mac12-mac|-linux)?\.yml$/
const publicable = (archivo: string) => AL_DIA.test(archivo) || BINARIO.test(archivo.replace(/\.blockmap$/, ''))

/**
 * Cada sistema que se descarga (`?so=`) y dónde dice cuál es su última versión. Sin `so`, Windows. La de Mac con Apple
 * Silicon sale en su propia máquina y tiene su última aparte; `mac` es la de Intel, y `mac12`, la de Intel con Electron
 * 43 que abre en macOS 12 (scripts/compilar.mjs).
 */
const ULTIMAS = { windows: 'ultima.json', mac: 'ultima-mac.json', 'mac-arm64': 'ultima-mac-arm64.json', mac12: 'ultima-mac12.json', linux: 'ultima-linux.json' } as const
/** Lo que lee electron-updater de cada sistema. */
const YML = { windows: 'latest.yml', mac: 'latest-mac.yml', 'mac-arm64': 'latest-arm64-mac.yml', mac12: 'latest-mac12-mac.yml', linux: 'latest-linux.yml' } as const
const NOMBRES = { windows: 'Windows', mac: 'Mac con Intel', 'mac-arm64': 'Mac con Apple Silicon', mac12: 'Mac con macOS 12', linux: 'Linux' } as const
export type Sistema = keyof typeof ULTIMAS

export const sistema = (so: string | null): Sistema => (so && so !== 'windows' && Object.hasOwn(ULTIMAS, so) ? (so as Sistema) : 'windows')

/** El sistema del que `archivo` es el instalador; `undefined` si no es uno (el .zip de Mac, un mapa, latest.yml). */
export function instaladorDe(archivo: string): Sistema | undefined {
  const tipo = BINARIO.exec(archivo)?.groups?.tipo
  if (tipo?.endsWith('.dmg')) return tipo.includes('arm64') ? 'mac-arm64' : tipo.includes('mac12') ? 'mac12' : 'mac'
  return tipo === '.exe' ? 'windows' : tipo?.endsWith('.AppImage') ? 'linux' : undefined
}

/** El sistema de un instalador, del .zip de Mac o de su mapa de bloques; `undefined` si no es uno. */
export function sistemaDelBinario(archivo: string): Sistema | undefined {
  const tipo = BINARIO.exec(archivo.replace(/\.blockmap$/, ''))?.groups?.tipo
  if (!tipo) return
  if (tipo === '.exe') return 'windows'
  if (tipo.endsWith('.AppImage')) return 'linux'
  return tipo.includes('arm64') ? 'mac-arm64' : tipo.includes('mac12') ? 'mac12' : 'mac'
}

/** La versión en el nombre de un archivo publicado (`0.3.4`). */
export const versionDe = (archivo: string) => /\d+\.\d+\.\d+/.exec(archivo)?.[0]

/** El sistema de un `latest*.yml`. */
export const sistemaDelYml = (archivo: string): Sistema => (Object.entries(YML).find(([, y]) => y === archivo)?.[0] as Sistema | undefined) ?? 'windows'

/** De cada tipo de archivo (el .exe, el .dmg y el .zip de Mac, el AppImage) se quedan el último y el de antes en R2, por si alguien lo está bajando al publicar. */
const INSTALADORES = 3
/** Cuánto antes que los demás recibe lo nuevo quien apoya. */
const ANTICIPO = 7 * DIA
/** Cuánto guarda la caché `/ultima`: la piden todas las apps abiertas cada pocos minutos. */
const ULTIMA_EN_CACHE = 30

/**
 * De los instaladores de un tipo en R2, los que sobran: los que pasan de los `INSTALADORES` más nuevos, salvo los de
 * `guardar` (las versiones de `anterior/`, que aún se dan a quien no apoya, aunque detrás hayan salido varias).
 */
export function sobran(objetos: { key: string; uploaded: Date }[], guardar: string[]): string[] {
  return [...objetos]
    .sort((a, b) => b.uploaded.getTime() - a.uploaded.getTime())
    .slice(INSTALADORES)
    .map((o) => o.key)
    .filter((key) => !guardar.includes(/\d+\.\d+\.\d+/.exec(key)?.[0] ?? ''))
}

async function ultima(env: Env, so: Sistema = 'windows'): Promise<Ultima> {
  const u = await env.DESCARGAS.get(ULTIMAS[so])
  if (!u) throw new Rechazo(404, so === 'windows' ? 'Todavía no hay una versión de Sloth para descargar.' : `Todavía no hay una versión de Sloth para ${NOMBRES[so]}.`)
  return u.json<Ultima>()
}

/** Si `u` ya es de todos (`todos` pasó o no lo tiene). */
export const deTodos = (u: Pick<Ultima, 'todos'>, ahora = Date.now()) => !u.todos || ahora >= Date.parse(u.todos)

/** `u`, de todos desde `ahora` si aún era solo de quien apoya; si ya lo era, igual. */
export const liberada = <U extends Pick<Ultima, 'todos'>>(u: U, ahora: string): U => (deTodos(u, Date.parse(ahora)) ? u : { ...u, todos: ahora })

/**
 * Para el creador (`/comunidad/liberar`): la última versión de cada sistema y, si aún es solo de quien apoya, desde
 * cuándo será de todos. Con `liberar`, lo es ya: cuando el chat de un live cumple su meta.
 */
export async function liberar(env: Env, liberar: boolean): Promise<VersionLiberable[]> {
  const ahora = new Date().toISOString()
  const sistemas = await Promise.all(
    (Object.keys(ULTIMAS) as Sistema[]).map(async (so) => {
      const u = await (await env.DESCARGAS.get(ULTIMAS[so]))?.json<Ultima>()
      if (!u) return
      const nueva = liberar ? liberada(u, ahora) : u
      if (nueva !== u) await env.DESCARGAS.put(ULTIMAS[so], JSON.stringify(nueva), { httpMetadata: { contentType: 'application/json' } })
      return { so, version: nueva.version, ...(deTodos(nueva) ? {} : { todos: nueva.todos }) }
    })
  )
  return sistemas.filter((s) => s !== undefined)
}

/**
 * El vistazo de la app instalada (electron/main.ts): la última versión de `so` y desde cuándo es de todos. Si cambia
 * (salió una, o se liberó en un live), la app pregunta por ella de inmediato. Es igual para todos: va en caché.
 */
export async function ultimaLigera(req: Request, env: Env, ctx: ExecutionContext, so: Sistema): Promise<Response> {
  const cache = typeof caches === 'undefined' ? undefined : caches.default
  const llave = new Request(new URL(`/ultima?so=${so}`, req.url))
  const guardada = await cache?.match(llave)
  if (guardada) return guardada
  const [u, yml] = await Promise.all([env.DESCARGAS.get(ULTIMAS[so]).then((o) => o?.json<Ultima>()), env.DESCARGAS.head(YML[so])])
  const r = json(u ? { version: u.version, ...(u.todos ? { todos: u.todos } : {}), ...(yml ? { yml: yml.etag } : {}) } : {}, 200, { 'cache-control': `public, max-age=${ULTIMA_EN_CACHE}` })
  if (cache) ctx.waitUntil(cache.put(llave, r.clone()))
  return r
}

/**
 * La versión que le toca a quien pregunta: la última, o la anterior si la última todavía es solo de quien apoya; entonces
 * `nueva` dice cuál es esa, para que sloth.vancci.org la enseñe.
 */
export async function ultimaPara(req: Request, env: Env, so: Sistema): Promise<Ultima & { nueva?: string }> {
  const u = await ultima(env, so)
  if (deTodos(u) || delCreador(req, env) || (await apoya(req, env))) return u
  const anterior = await anteriorDe(env, so)
  if (anterior) return { ...anterior, nueva: u.version }
  // Sin el instalador de la anterior, la última ya se le da a todos: sin `todos`, que diría que aún no.
  const { todos: _, ...deTodas } = u
  return deTodas
}

/** `GET/HEAD /descargar`: el instalador o el aviso de Mac antes de bajar. */
export async function descargar(req: Request, env: Env, url: URL): Promise<Response> {
  const so = sistema(url.searchParams.get('so'))
  const u = await ultimaPara(req, env, so)
  // `?so=mac` (el enlace de la página y de los correos) deja elegir entre la de Apple Silicon, la de Intel y la de
  // macOS 12; la que aún no va firmada por Apple dice antes cómo se abre la primera vez.
  if ((so === 'mac' || so === 'mac-arm64' || so === 'mac12') && !url.searchParams.has('visto')) {
    const otra = (cual: Sistema) => (so === cual ? u : so === 'mac' ? ultimaPara(req, env, cual).catch(() => undefined) : undefined)
    const [intel, arm, viejo] = await Promise.all([so === 'mac' ? u : undefined, otra('mac-arm64'), otra('mac12')])
    if ([intel, arm, viejo].some((m) => m && !abreALaPrimera(m)) || (intel && (arm || viejo))) return avisoMac(intel, arm, viejo)
  }
  return servir(req, env, u.archivo, u.bytes, { 'content-disposition': `attachment; filename="${u.archivo}"` })
}

/** La versión de antes de `so`, la que se da a quien no apoya, si su instalador sigue en R2; si no, a todos la última. */
async function anteriorDe(env: Env, so: Sistema): Promise<Ultima | undefined> {
  const a = await (await env.DESCARGAS.get(`anterior/${ULTIMAS[so]}`))?.json<Ultima>()
  return a && (await env.DESCARGAS.head(a.archivo)) ? a : undefined
}

/**
 * Lo que pide electron-updater: `latest.yml`, que nunca se guarda en caché, y los instaladores y sus mapas por pedazos.
 * Mientras la última sea solo de quien apoya, a los demás se les da el `latest.yml` de la anterior, y los archivos de la
 * última no: con el número de `/ultima`, que es público, cualquiera armaría su nombre.
 */
export async function actualizaciones(req: Request, env: Env, url: URL): Promise<Response> {
  let archivo = ''
  try {
    archivo = decodeURIComponent(url.pathname.slice('/actualizaciones/'.length))
  } catch {}
  if (!publicable(archivo)) throw new Rechazo(404, 'No existe')
  const yml = AL_DIA.test(archivo)
  let llave = archivo
  const so = yml ? sistemaDelYml(archivo) : sistemaDelBinario(archivo)
  const u = so && (await (await env.DESCARGAS.get(ULTIMAS[so]))?.json<Ultima>())
  const deQuienApoya = !!u && !deTodos(u) && (yml || versionDe(archivo) === u.version)
  if (so && deQuienApoya && !delCreador(req, env) && !(await apoya(req, env)) && (await anteriorDe(env, so))) {
    if (!yml) throw new Rechazo(404, 'No existe')
    if (await env.DESCARGAS.head(`anterior/${archivo}`)) llave = `anterior/${archivo}`
  }
  const cabeza = await env.DESCARGAS.head(llave)
  if (!cabeza) throw new Rechazo(404, 'No existe')
  return servir(req, env, llave, cabeza.size, yml ? { 'content-type': 'text/yaml; charset=utf-8', 'cache-control': 'no-store' } : {})
}

/** Un archivo de `DESCARGAS`, entero o el pedazo que pide `Range`. */
export async function servir(req: Request, env: Env, archivo: string, bytes: number, extra: Record<string, string>): Promise<Response> {
  const rango = rangoDe(req.headers.get('range'), bytes)
  if (req.method === 'HEAD') return responder(null, rango, bytes, extra)
  const obj = await env.DESCARGAS.get(archivo, rango ? { range: rango } : undefined)
  if (!obj) throw new Rechazo(404, 'No se encontró el archivo.')
  return responder(obj, rango, bytes, extra)
}

/**
 * Lo mismo con una sola lectura de R2, para lo que cualquiera puede ver: cuánto mide y qué es (`extra`) llegan con el
 * archivo. `null` si no está o si pide un pedazo que R2 no da tal cual: ese va por `servir`, que antes mira cuánto mide.
 */
export async function servirDirecto(req: Request, env: Env, archivo: string, extra: (o: R2Object) => Record<string, string>): Promise<Response | null> {
  const pide = req.headers.get('range')
  const m = /^bytes=(\d+)-(\d*)$/.exec(pide?.trim() ?? '')
  if (pide && !m) return null
  const offset = Number(m?.[1])
  const length = m?.[2] ? Number(m[2]) - offset + 1 : undefined
  if (length !== undefined && length < 1) return null
  const obj = await env.DESCARGAS.get(archivo, m ? { range: length ? { offset, length } : { offset } } : undefined).catch(() => null)
  if (!obj) return null
  const rango = rangoDe(pide, obj.size)
  const dado = obj.range as { offset?: number; length?: number } | undefined
  if (m && (!rango || !dado || dado.offset !== rango.offset || (dado.length ?? obj.size - rango.offset) !== rango.length)) {
    await obj.body.cancel()
    return null
  }
  return responder(obj, rango, obj.size, extra(obj))
}

/** La respuesta con el archivo (sin `obj`, solo sus cabeceras), entero o el pedazo `rango`. */
function responder(obj: R2ObjectBody | null, rango: { offset: number; length: number } | undefined, bytes: number, extra: Record<string, string>): Response {
  const cabeceras = new Headers({
    'content-type': 'application/octet-stream',
    'accept-ranges': 'bytes',
    'content-length': String(rango ? rango.length : bytes),
    ...extra
  })
  if (rango) cabeceras.set('content-range', `bytes ${rango.offset}-${rango.offset + rango.length - 1}/${bytes}`)
  const status = rango ? 206 : 200
  if (!obj) return new Response(null, { status, headers: cabeceras })
  cabeceras.set('etag', obj.httpEtag)
  // Ya comprimido (el `.glb` de un modelo 3D): que Cloudflare no lo vuelva a comprimir.
  return new Response(obj.body, { status, headers: cabeceras, ...(cabeceras.has('content-encoding') ? { encodeBody: 'manual' as const } : {}) })
}

/** `bytes=100-199`, `bytes=100-` o `bytes=-50`, dentro del archivo. Uno que no se entiende se ignora: va entero. */
export function rangoDe(cabecera: string | null, bytes: number): { offset: number; length: number } | undefined {
  const m = /^bytes=(\d*)-(\d*)$/.exec(cabecera?.trim() ?? '')
  if (!m || (!m[1] && !m[2])) return
  const desde = m[1] ? Number(m[1]) : Math.max(0, bytes - Number(m[2]))
  const hasta = m[1] && m[2] ? Math.min(Number(m[2]), bytes - 1) : bytes - 1
  if (desde > hasta) return
  return { offset: desde, length: hasta - desde + 1 }
}

/**
 * La subida por partes de `scripts/publicar.mjs`: `inicio` la abre, cada `parte` (`?n=1`, `2`…) lleva un pedazo y
 * `fin` la cierra. Un instalador, al cerrarse, pasa a ser el último de su sistema (`ULTIMAS`), y de cada tipo de archivo
 * quedan solo `INSTALADORES` en R2.
 */
export async function publicar(req: Request, env: Env, url: URL): Promise<Response> {
  if (!conLlave(req, env)) throw new Rechazo(401, 'No autorizado.')
  const archivo = url.searchParams.get('archivo') ?? ''
  if (!publicable(archivo)) throw new Rechazo(400, 'El archivo debe ser un instalador de Sloth (.exe, .dmg, .zip de Mac o .AppImage), su .blockmap o latest.yml.')
  if (req.method === 'POST' && url.pathname === '/publicar/inicio')
    return json({ upload: (await env.DESCARGAS.createMultipartUpload(archivo, { httpMetadata: { contentType: 'application/octet-stream' } })).uploadId })
  const subida = env.DESCARGAS.resumeMultipartUpload(archivo, url.searchParams.get('upload') ?? '')
  if (req.method === 'PUT' && url.pathname === '/publicar/parte') {
    const n = Number(url.searchParams.get('n'))
    if (!Number.isInteger(n) || n < 1 || !req.body) throw new Rechazo(400, 'Parte inválida.')
    return json(await subida.uploadPart(n, req.body))
  }
  if (req.method === 'POST' && url.pathname === '/publicar/fin') {
    const { partes, version, paraTodos, firmada, sinTicket, vozMensual } = (await cuerpo(req)) as { partes: R2UploadedPart[]; version: string; paraTodos?: boolean; firmada?: boolean; sinTicket?: boolean; vozMensual?: boolean }
    const so = instaladorDe(archivo)
    const previa = so ? await (await env.DESCARGAS.get(ULTIMAS[so]))?.json<Ultima>() : undefined
    // macOS solo pone encima una versión firmada por el mismo equipo de Apple: una sin firma dejaría a todos sin actualizar.
    if (previa?.firmada && !firmada) throw new Rechazo(409, `La última de ${NOMBRES[so!]} va firmada por Apple: una sin firma no se podría poner encima. Faltan los secretos de Apple en GitHub.`)
    if (so && previa && previa.version !== String(version) && (deTodos(previa) || !(await anteriorDe(env, so)))) {
      const yml = YML[so]
      const actual = await env.DESCARGAS.get(yml)
      // Sin `todos`: la anterior ya es de todos, aunque su fecha no hubiera llegado.
      const { todos: _, ...anterior } = previa
      await env.DESCARGAS.put(`anterior/${ULTIMAS[so]}`, JSON.stringify(anterior), { httpMetadata: { contentType: 'application/json' } })
      if (actual) await env.DESCARGAS.put(`anterior/${yml}`, await actual.arrayBuffer(), { httpMetadata: { contentType: 'text/yaml; charset=utf-8' } })
    }
    const obj = await subida.complete(partes)
    const tipo = BINARIO.exec(archivo)?.groups?.tipo
    if (tipo) {
      const iguales = (await env.DESCARGAS.list({ prefix: 'Sloth-' })).objects.filter((o) => BINARIO.exec(o.key)?.groups?.tipo === tipo)
      const anteriores = await Promise.all(Object.values(ULTIMAS).map(async (n) => (await (await env.DESCARGAS.get(`anterior/${n}`))?.json<Ultima>())?.version))
      const viejos = sobran(iguales, anteriores.filter((v) => v !== undefined))
      if (viejos.length) await env.DESCARGAS.delete(viejos)
    }
    if (!so) {
      // El actualizador se sube al final: la app ya está disponible para quienes recibirán los créditos.
      if (vozMensual && Object.values(YML).some((nombre) => nombre === archivo) && !(await env.DESCARGAS.head(APERTURA_VOZ)))
        await env.DESCARGAS.put(APERTURA_VOZ, JSON.stringify({ version, desde: new Date().toISOString() }), { httpMetadata: { contentType: 'application/json' } })
      return json({ archivo, bytes: obj.size })
    }
    // La misma versión otra vez (se volvió a publicar) conserva cuándo salió; una nueva es de quien apoya `ANTICIPO`.
    const misma = previa?.version === String(version)
    const publicado = misma ? previa.publicado : new Date().toISOString()
    const todos = paraTodos ? undefined : misma ? previa.todos : new Date(Date.parse(publicado) + ANTICIPO).toISOString()
    const u: Ultima = { archivo, version: String(version), bytes: obj.size, publicado, ...(todos ? { todos } : {}), ...(firmada ? { firmada: true, ...(sinTicket ? { sinTicket: true } : {}) } : {}) }
    await env.DESCARGAS.put(ULTIMAS[so], JSON.stringify(u), { httpMetadata: { contentType: 'application/json' } })
    return json(u)
  }
  throw new Rechazo(404, 'No existe')
}
