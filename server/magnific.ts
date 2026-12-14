/**
 * Magnific (magnific.com) por su API, con la llave de cada quien: subir la resolución de una imagen (Precision V2) o de
 * un video (su Video Upscaler), y crear imágenes con Mystic. La llave va a las variables del usuario
 * (`VARIABLE_MAGNIFIC`, con `escribir` de `opciones.ts`), como las de voz, para que también la lea
 * `video-base/scripts/magnific.py`; se prueba contra la API antes de guardarse.
 *
 * Todo pasa por una sola fila (`trabajos`), que usan el estudio de Imágenes (`hacer`, desde `server/flow/index.ts`: el
 * editor mejora una imagen, el menú «Imágenes» crea con Mystic), la Entrega de un hilo (`Magnific.tsx`, mejorar el video
 * terminado) y los agentes (`POST /api/magnific/trabajos`, con el script). Magnific trabaja en segundo plano: se le
 * manda el pedido, da un número (`tarea`) y se le pregunta hasta que termina; su resultado es un enlace que caduca a los
 * 30 minutos, y se baja a `salida`. La fila se guarda en `data/magnific/trabajos.json`: tras un cierre, lo que ya tenía
 * número se le vuelve a preguntar (no se paga dos veces) y lo que no, se manda.
 *
 * El video, Magnific solo lo toma de una dirección pública. Para no subirlo a ningún sitio, Sloth lo sirve un rato
 * desde aquí (`servirVideo`): un servidor de un solo archivo en 127.0.0.1, con una ruta al azar, y un túnel rápido de
 * Cloudflare hacia él (el mismo de Sloth en la web, `tunelDeCloudflare`). Se cierra al terminar el pedido.
 *
 *  - `GET /api/magnific`: si hay llave, y los últimos pedidos.
 *  - `POST /api/magnific/llave` `{ llave }`: la prueba y la guarda; `null` la quita.
 *  - `POST /api/magnific/trabajos` `{ tipo, entrada?, salida, escala?, prompt?, formato?, resolucion? }` y
 *    `GET /api/magnific/trabajos/<id>?esperar=45`: los de los agentes.
 *  - `GET|POST /api/sessions/<id>/magnific` `{ ruta, resolucion }`: el video de la Entrega, en `magnific/` de su carpeta.
 *
 * Por ahora solo en la copia de desarrollo: en la app que se vende (`VENTA`) no contesta ninguna ruta, el estudio no
 * lo recibe (`server/index.ts`) y la interfaz no lo enseña. Sacarlo a la venta es quitar esos `VENTA`.
 */
import { randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { open, readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as WebReadableStream } from 'node:stream/web'
import { tipoDeArchivo } from '../shared/flow.ts'
import {
  CARPETA_MAGNIFIC,
  ESCALAS_MAGNIFIC,
  nombreMejorado,
  PROPORCIONES_MYSTIC,
  RESOLUCIONES_VIDEO_MAGNIFIC,
  VARIABLE_MAGNIFIC,
  type EstadoMagnific,
  type ResolucionMagnific,
  type TrabajoMagnific,
  type VideoMagnific
} from '../shared/magnific.ts'
import { VENTA } from '../shared/venta.ts'
import { guardar, renombrar } from './disco.ts'
import { cuerpo, json } from './http.ts'
import { escribir, leer } from './opciones.ts'
import { tunelDeCloudflare, type AbrirTunel } from './web.ts'

const BASE = 'https://api.magnific.com'
/** Dónde se pide cada cosa; el estado de un pedido, en `<ruta>/<tarea>`. */
const RUTAS = { imagen: '/v1/ai/image-upscaler-precision-v2', mystic: '/v1/ai/mystic', video: '/v1/ai/video-upscaler' } as const
/** Lo más que se espera a Magnific en cada uno. */
const TOPES = { imagen: 20 * 60_000, mystic: 20 * 60_000, video: 4 * 60 * 60_000 }
/** Cuántos de cada clase corren a la vez: un video tarda y gasta mucho más. */
const A_LA_VEZ = { imagen: 3, mystic: 3, video: 1 }
/** Los terminados que se guardan. */
const GUARDADOS = 60
/** Las esperas antes de volver a mandar un pedido que Magnific no tomó por estar ocupado (5xx) o por la red. */
const REINTENTOS = [2_000, 6_000, 15_000]
/** Lo más que se espera a que el enlace temporal del video conteste desde fuera. */
const ESPERA_ENLACE = 90_000
const SIN_LLAVE = 'Falta la llave de Magnific: pégala en Opciones → Voz e imágenes → Magnific.'
const LLAVE_MALA = 'Magnific no aceptó tu llave. Revísala en Opciones → Voz e imágenes → Magnific.'

type Pedido = Pick<TrabajoMagnific, 'tipo' | 'entrada' | 'salida' | 'huella' | 'escala' | 'prompt' | 'formato' | 'resolucion' | 'hilo'>

export interface DepsMagnific {
  app: string
  /** La carpeta del video de un hilo, o undefined si no tiene (la Entrega). */
  carpeta?(sessionId: string): string | undefined
  /** Dónde vive la llave. Por defecto, en las variables del usuario; las pruebas ponen la suya. */
  llave?: { leer(): string; escribir(valor: string | null): void }
  /** Lo de fuera, para probar sin red ni túnel. */
  pedir?: typeof fetch
  abrirTunel?: AbrirTunel
  base?: string
  /** Cada cuánto se pregunta por un pedido, en ms. */
  pausas?: { imagen: number; video: number }
}

/** Un error de la API, con su estado HTTP: con 5xx se puede volver a probar; con 4xx, no. */
class FalloMagnific extends Error {
  constructor(readonly estado: number, mensaje: string) {
    super(mensaje)
  }
}

/** Lo que dice cada error, en palabras de quien lo lee. */
export function mensajeDeMagnific(estado: number, detalle: string): string {
  const d = detalle.trim().slice(0, 240)
  if (/credit|balance|insufficient|saldo/i.test(d) || estado === 402) return 'Tu cuenta de Magnific no tiene créditos para esto. Recárgala en magnific.com y vuelve a intentarlo.'
  if (estado === 401 || estado === 403) return LLAVE_MALA
  if (estado === 429) return 'Llegaste al límite de pedidos de Magnific por ahora. Vuelve a intentarlo en un rato.'
  if (estado === 400 || estado === 422) return `Magnific no aceptó el pedido${d ? `: ${d}` : '.'}`
  return `Magnific respondió ${estado}${d ? `: ${d}` : '.'}`
}

const mensaje = (e: unknown) => String(e instanceof Error ? e.message : e).split('\n')[0]
const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
const activo = (t: TrabajoMagnific) => t.estado !== 'lista' && t.estado !== 'error'

export function magnific(d: DepsMagnific) {
  const pedir = d.pedir ?? fetch
  const abrirTunel = d.abrirTunel ?? tunelDeCloudflare
  const base = d.base ?? BASE
  const pausas = d.pausas ?? { imagen: 2_500, video: 10_000 }
  const llave = d.llave ?? { leer: () => process.env[VARIABLE_MAGNIFIC] || leer(VARIABLE_MAGNIFIC), escribir: (v: string | null) => escribir(VARIABLE_MAGNIFIC, v) }
  const archivo = join(d.app, 'data', 'magnific', 'trabajos.json')
  const trabajos = new Map<string, TrabajoMagnific>()
  const corriendo = new Set<string>()
  /** Quien espera un pedido (`hacer`): se le contesta al terminar. */
  const esperas = new Map<string, (t: TrabajoMagnific) => void>()

  try {
    for (const t of JSON.parse(readFileSync(archivo, 'utf8')) as TrabajoMagnific[]) trabajos.set(t.id, t)
  } catch {
    // Aún no se usó.
  }
  // Lo que quedó a medias al cerrarse Sloth vuelve a la fila: con `tarea`, solo se le pregunta a Magnific.
  for (const t of trabajos.values()) if (activo(t)) t.estado = 'en-fila'

  function apuntar() {
    const terminados = [...trabajos.values()].filter((t) => !activo(t))
    for (const t of terminados.slice(0, -GUARDADOS)) trabajos.delete(t.id)
    mkdirSync(dirname(archivo), { recursive: true })
    guardar(archivo, JSON.stringify([...trabajos.values()], null, 1))
  }

  /** Una llamada a la API. Sin `cuerpo`, un GET. */
  async function llamar(ruta: string, datos?: unknown, clave = llave.leer()) {
    if (!clave) throw new FalloMagnific(401, SIN_LLAVE)
    const r = await pedir(base + ruta, {
      method: datos === undefined ? 'GET' : 'POST',
      headers: { 'x-magnific-api-key': clave, accept: 'application/json', ...(datos === undefined ? {} : { 'content-type': 'application/json' }) },
      body: datos === undefined ? undefined : JSON.stringify(datos),
      signal: AbortSignal.timeout(120_000)
    })
    const texto = await r.text()
    let respuesta: { message?: string; detail?: string; data?: unknown } | null = null
    try {
      respuesta = texto ? JSON.parse(texto) : null
    } catch {
      // Una página de error, no JSON.
    }
    if (!r.ok) throw new FalloMagnific(r.status, mensajeDeMagnific(r.status, String(respuesta?.message ?? respuesta?.detail ?? (respuesta ? '' : texto.slice(0, 200)))))
    return respuesta
  }

  /** Lo que importa de la respuesta de un pedido: `{ data: { task_id, status, generated } }`. */
  function tareaDe(respuesta: unknown) {
    const t = ((respuesta as { data?: unknown })?.data ?? respuesta) as { task_id?: unknown; status?: unknown; generated?: unknown } | null
    const generados = Array.isArray(t?.generated) ? t.generated.filter((g): g is string => typeof g === 'string' && /^https:\/\//.test(g)) : []
    return { id: typeof t?.task_id === 'string' ? t.task_id : '', estado: String(t?.status ?? ''), generados }
  }

  /** Manda el pedido; si Magnific no lo tomó por estar ocupado o por la red, lo vuelve a mandar (no se cobró). */
  async function mandar(ruta: string, datos: unknown) {
    for (let intento = 0; ; intento++) {
      try {
        return await llamar(ruta, datos)
      } catch (e) {
        const reintentable = e instanceof FalloMagnific ? e.estado >= 500 : e instanceof TypeError
        if (!reintentable || intento >= REINTENTOS.length) throw e
        await dormir(REINTENTOS[intento])
      }
    }
  }

  /** Pregunta por el pedido hasta que termina; devuelve los enlaces de lo hecho. */
  async function esperarTarea(t: TrabajoMagnific) {
    const ruta = `${RUTAS[t.tipo]}/${encodeURIComponent(t.tarea!)}`
    const hasta = Date.now() + TOPES[t.tipo]
    let fallos = 0
    while (Date.now() < hasta) {
      await dormir(t.tipo === 'video' ? pausas.video : pausas.imagen)
      let tarea
      try {
        tarea = tareaDe(await llamar(ruta))
        fallos = 0
      } catch (e) {
        // Lo ya pagado no se suelta por un corte: solo una llave mala, un pedido que no existe o muchos fallos seguidos.
        if ((e instanceof FalloMagnific && e.estado < 500 && e.estado !== 429) || ++fallos > 30) throw e
        continue
      }
      if (tarea.estado === 'COMPLETED') {
        if (!tarea.generados.length) throw new Error('Magnific terminó sin devolver el archivo.')
        return tarea.generados
      }
      if (tarea.estado === 'FAILED') throw new Error(`Magnific no pudo ${t.tipo === 'mystic' ? 'crear la imagen' : t.tipo === 'video' ? 'mejorar el video' : 'mejorar la imagen'}. Vuelve a intentarlo.`)
    }
    throw new Error('Magnific tardó demasiado en terminar. Revisa en magnific.com si quedó hecho.')
  }

  /** Baja lo hecho a `salida` (por un archivo aparte, para no dejar uno a medias) y comprueba que es lo que se pidió. */
  async function bajar(url: string, salida: string, tipo: 'imagen' | 'video') {
    const r = await pedir(url, { signal: AbortSignal.timeout(60 * 60_000) })
    if (!r.ok || !r.body) throw new Error(`No se pudo bajar el resultado de Magnific (respondió ${r.status}). Su enlace dura 30 minutos.`)
    mkdirSync(dirname(salida), { recursive: true })
    const parte = `${salida}.parte`
    try {
      await pipeline(Readable.fromWeb(r.body as WebReadableStream<Uint8Array>), createWriteStream(parte))
      const cabeza = Buffer.alloc(16)
      const f = await open(parte, 'r')
      try {
        await f.read(cabeza, 0, cabeza.length, 0)
      } finally {
        await f.close()
      }
      if (tipoDeArchivo(cabeza) !== tipo) throw new Error(`Magnific devolvió algo que no es ${tipo === 'video' ? 'un video' : 'una imagen'}.`)
      renombrar(parte, salida)
    } finally {
      rmSync(parte, { force: true })
    }
  }

  /**
   * Sirve el video un rato en una dirección pública, para que Magnific lo baje: un servidor de un solo archivo (con
   * rangos, por si lo pide a trozos) en una ruta al azar, y un túnel rápido de Cloudflare hacia él.
   */
  async function servirVideo(ruta: string) {
    const camino = `/${randomBytes(18).toString('hex')}/video.mp4`
    const { size } = statSync(ruta)
    const servidor = createServer((req, res) => {
      if ((req.url ?? '').split('?')[0] !== camino || (req.method !== 'GET' && req.method !== 'HEAD')) return void res.writeHead(404).end()
      let inicio = 0
      let fin = size - 1
      const rango = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
      if (rango && (rango[1] || rango[2])) {
        if (rango[1]) {
          inicio = Number(rango[1])
          if (rango[2]) fin = Math.min(Number(rango[2]), size - 1)
        } else inicio = Math.max(0, size - Number(rango[2]))
        if (inicio > fin) return void res.writeHead(416, { 'content-range': `bytes */${size}` }).end()
      }
      const parcial = !!rango && (inicio > 0 || fin < size - 1)
      res.writeHead(parcial ? 206 : 200, {
        'content-type': 'video/mp4',
        'content-length': fin - inicio + 1,
        'accept-ranges': 'bytes',
        ...(parcial ? { 'content-range': `bytes ${inicio}-${fin}/${size}` } : {})
      })
      if (req.method === 'HEAD') return void res.end()
      createReadStream(ruta, { start: inicio, end: fin }).on('error', () => res.destroy()).pipe(res)
    })
    await new Promise<void>((ok, falla) => {
      servidor.once('error', falla)
      servidor.listen(0, '127.0.0.1', () => ok())
    })
    const cerrarServidor = () => {
      servidor.close()
      servidor.closeAllConnections()
    }
    let tunel
    try {
      tunel = await abrirTunel((servidor.address() as AddressInfo).port, () => {})
    } catch (e) {
      cerrarServidor()
      throw new Error(`No se pudo abrir el enlace temporal del video: ${mensaje(e)}`)
    }
    const cerrar = () => (tunel.cerrar(), cerrarServidor())
    const url = tunel.url.replace(/\/$/, '') + camino
    // Un túnel rápido recién abierto tarda unos segundos en contestar desde fuera.
    const hasta = Date.now() + ESPERA_ENLACE
    for (;;) {
      const listo = await pedir(url, { method: 'HEAD', signal: AbortSignal.timeout(10_000) }).then((r) => r.ok, () => false)
      if (listo) return { url, cerrar }
      if (Date.now() > hasta) {
        cerrar()
        throw new Error('El enlace temporal del video no contestó. Revisa tu internet y vuelve a intentarlo.')
      }
      await dormir(2_000)
    }
  }

  async function correr(t: TrabajoMagnific) {
    let enlace: { cerrar(): void } | undefined
    try {
      if (!t.tarea) {
        let datos: Record<string, unknown>
        if (t.tipo === 'imagen') {
          const bytes = await readFile(t.entrada!)
          if (tipoDeArchivo(bytes) !== 'imagen') throw new Error('Lo que se quiere mejorar no es una imagen PNG, JPG o WebP.')
          datos = { image: bytes.toString('base64'), scale_factor: t.escala ?? 2 }
        } else if (t.tipo === 'mystic') {
          datos = { prompt: t.prompt, aspect_ratio: PROPORCIONES_MYSTIC[t.formato ?? '1:1'], resolution: '2k' }
        } else {
          t.estado = 'subiendo'
          const servido = await servirVideo(t.entrada!)
          enlace = servido
          datos = { video: servido.url, resolution: t.resolucion ?? '2k' }
        }
        t.tarea = tareaDe(await mandar(RUTAS[t.tipo], datos)).id
        if (!t.tarea) throw new Error('Magnific no dijo el número del pedido.')
      }
      t.estado = 'generando'
      apuntar()
      const generados = await esperarTarea(t)
      enlace?.cerrar()
      enlace = undefined
      t.estado = 'bajando'
      await bajar(generados[0], t.salida, t.tipo === 'video' ? 'video' : 'imagen')
      if (t.huella) guardar(`${t.salida}.huella`, t.huella)
      t.estado = 'lista'
      delete t.error
    } catch (e) {
      t.estado = 'error'
      t.error = mensaje(e)
    } finally {
      enlace?.cerrar()
      t.terminado = Date.now()
      apuntar()
      esperas.get(t.id)?.(t)
      esperas.delete(t.id)
    }
  }

  /** Arranca lo que haya en fila, sin pasar de `A_LA_VEZ` de cada clase. */
  function seguir() {
    for (const t of trabajos.values()) {
      if (t.estado !== 'en-fila' || corriendo.has(t.id)) continue
      if ([...corriendo].filter((id) => trabajos.get(id)?.tipo === t.tipo).length >= A_LA_VEZ[t.tipo]) continue
      corriendo.add(t.id)
      void correr(t).finally(() => {
        corriendo.delete(t.id)
        seguir()
      })
    }
  }

  /** Por qué no se puede pedir, o `null`. */
  function impide(p: Partial<Pedido>): string | null {
    if (!llave.leer()) return SIN_LLAVE
    if (p.tipo !== 'imagen' && p.tipo !== 'mystic' && p.tipo !== 'video') return 'El tipo es imagen, mystic o video.'
    if (typeof p.salida !== 'string' || !isAbsolute(p.salida)) return 'Pasa la ruta absoluta donde va el resultado (salida).'
    if (p.tipo === 'mystic') {
      if (typeof p.prompt !== 'string' || !p.prompt.trim() || p.prompt.length > 4000) return 'Pide la imagen con un prompt de hasta 4000 letras.'
      if (p.formato !== undefined && !Object.hasOwn(PROPORCIONES_MYSTIC, p.formato)) return `Esa proporción no está. Hay: ${Object.keys(PROPORCIONES_MYSTIC).join(', ')}.`
      return null
    }
    if (typeof p.entrada !== 'string' || !isAbsolute(p.entrada) || !existsSync(p.entrada)) return `No encuentro ${p.entrada ?? 'lo que se quiere mejorar'}: pasa su ruta absoluta (entrada).`
    if (p.tipo === 'imagen' && p.escala !== undefined && !(ESCALAS_MAGNIFIC as readonly number[]).includes(p.escala)) return `La escala es ${ESCALAS_MAGNIFIC.join(' o ')}.`
    if (p.tipo === 'video') {
      if (!/\.mp4$/i.test(p.entrada) || !/\.mp4$/i.test(p.salida)) return 'El video y su salida van en .mp4.'
      if (p.resolucion !== undefined && !RESOLUCIONES_VIDEO_MAGNIFIC.some((r) => r.value === p.resolucion))
        return `La resolución es ${RESOLUCIONES_VIDEO_MAGNIFIC.map((r) => r.value).join(', ')}.`
    }
    return null
  }

  function nuevo(p: Pedido, espera?: (t: TrabajoMagnific) => void): TrabajoMagnific {
    const t: TrabajoMagnific = {
      id: `${Date.now()}-${randomBytes(4).toString('hex')}`,
      tipo: p.tipo,
      estado: 'en-fila',
      salida: resolve(p.salida),
      creado: Date.now(),
      ...(p.entrada ? { entrada: resolve(p.entrada) } : {}),
      ...(p.huella ? { huella: p.huella } : {}),
      ...(p.tipo === 'imagen' ? { escala: p.escala ?? 2 } : {}),
      ...(p.tipo === 'mystic' ? { prompt: p.prompt!.trim(), formato: p.formato ?? '1:1' } : {}),
      ...(p.tipo === 'video' ? { resolucion: p.resolucion ?? '2k' } : {}),
      ...(p.hilo ? { hilo: p.hilo } : {})
    }
    trabajos.set(t.id, t)
    if (espera) esperas.set(t.id, espera)
    apuntar()
    seguir()
    return t
  }

  /** Pide y espera a que termine: lo usa el estudio de Imágenes. Falla con el motivo si no salió. */
  function hacer(p: Pedido): Promise<TrabajoMagnific> {
    const motivo = impide(p)
    if (motivo) return Promise.reject(new Error(motivo))
    return new Promise((ok, falla) => void nuevo(p, (t) => (t.estado === 'lista' ? ok(t) : falla(new Error(t.error ?? 'Magnific no terminó.')))))
  }

  function estado(): EstadoMagnific {
    const clave = llave.leer()
    return { conectada: !!clave, ...(clave ? { final: clave.slice(-4) } : {}) }
  }

  /** Prueba una llave sin gastar: la lista de sus pedidos de Precision V2. Solo la rechaza si Magnific dice que no vale. */
  async function probar(clave: string) {
    try {
      await llamar(RUTAS.imagen, undefined, clave)
    } catch (e) {
      if (e instanceof FalloMagnific && (e.estado === 401 || e.estado === 403)) throw new Error('Magnific no aceptó esa llave. Cópiala otra vez de magnific.com.')
      if (!(e instanceof FalloMagnific)) throw new Error(`No pude hablar con Magnific para probar la llave: ${mensaje(e)}`)
    }
  }

  /** El video de la Entrega y dónde va lo mejorado, si es un MP4 dentro de la carpeta del hilo. */
  function ubicar(sessionId: string, ruta: unknown) {
    const carpeta = d.carpeta?.(sessionId)
    if (!carpeta || typeof ruta !== 'string' || !ruta) return null
    const video = resolve(carpeta, ruta)
    if (!video.startsWith(resolve(carpeta) + sep) || !/\.mp4$/i.test(video) || !existsSync(video)) return null
    return { carpeta, video, dir: join(carpeta, CARPETA_MAGNIFIC) }
  }

  function vistaVideo(sessionId: string, l: NonNullable<ReturnType<typeof ubicar>>): VideoMagnific {
    const hechos = [...RESOLUCIONES_VIDEO_MAGNIFIC].reverse().flatMap(({ value }) => {
      const f = join(l.dir, nombreMejorado(basename(l.video), value))
      return existsSync(f) ? [{ resolucion: value, ruta: relative(l.carpeta, f).split(sep).join('/'), t: Math.round(statSync(f).mtimeMs) }] : []
    })
    const ultimo = [...trabajos.values()].filter((t) => t.hilo === sessionId && t.entrada === l.video).at(-1)
    const vale = ultimo && (activo(ultimo) || ultimo.estado === 'error')
    return {
      conectada: estado().conectada,
      hechos,
      ...(vale ? { trabajo: { id: ultimo.id, estado: ultimo.estado, resolucion: ultimo.resolucion, error: ultimo.error, creado: ultimo.creado } } : {})
    }
  }

  async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    if (VENTA) return false
    const path = url.pathname
    const metodo = req.method ?? 'GET'
    const entrega = /^\/api\/sessions\/([\w-]+)\/magnific$/.exec(path)
    if (entrega) {
      const datos = metodo === 'POST' ? await cuerpo<{ ruta?: unknown; resolucion?: ResolucionMagnific }>(req) : {}
      const l = ubicar(entrega[1], metodo === 'POST' ? datos.ruta : url.searchParams.get('ruta'))
      if (!l) return json(res, 404, { error: 'No encuentro ese video en la carpeta del hilo.' })
      if (metodo === 'GET') return json(res, 200, vistaVideo(entrega[1], l))
      if (metodo !== 'POST') return false
      const resolucion = datos.resolucion ?? '2k'
      const ya = [...trabajos.values()].find((t) => activo(t) && t.entrada === l.video)
      if (!ya) {
        const p: Pedido = { tipo: 'video', entrada: l.video, salida: join(l.dir, nombreMejorado(basename(l.video), resolucion)), resolucion, hilo: entrega[1] }
        const motivo = impide(p)
        if (motivo) return json(res, 400, { error: motivo })
        nuevo(p)
      }
      return json(res, 200, vistaVideo(entrega[1], l))
    }
    if (!path.startsWith('/api/magnific')) return false
    if (path === '/api/magnific' && metodo === 'GET') return json(res, 200, { ...estado(), trabajos: [...trabajos.values()].slice(-20).reverse() })
    if (path === '/api/magnific/llave' && metodo === 'POST') {
      const { llave: nueva } = await cuerpo<{ llave?: unknown }>(req)
      if (nueva === null) {
        llave.escribir(null)
        return json(res, 200, estado())
      }
      const clave = typeof nueva === 'string' ? nueva.trim() : ''
      if (!clave || clave.length > 200 || /\s/.test(clave)) return json(res, 400, { error: 'Pega la llave tal cual, sin espacios.' })
      try {
        await probar(clave)
      } catch (e) {
        return json(res, 400, { error: mensaje(e) })
      }
      llave.escribir(clave)
      return json(res, 200, estado())
    }
    if (path === '/api/magnific/trabajos' && metodo === 'POST') {
      const p = await cuerpo<Partial<Pedido>>(req)
      const motivo = impide(p)
      if (motivo) return json(res, 400, { error: motivo })
      return json(res, 200, nuevo({ tipo: p.tipo!, entrada: p.entrada, salida: p.salida!, escala: p.escala, prompt: p.prompt, formato: p.formato, resolucion: p.resolucion }))
    }
    const uno = /^\/api\/magnific\/trabajos\/([\w-]+)$/.exec(path)
    if (uno && metodo === 'GET') {
      const t = trabajos.get(uno[1])
      if (!t) return json(res, 404, { error: 'No conozco ese pedido de Magnific.' })
      const hasta = Date.now() + Math.min(50_000, Number(url.searchParams.get('esperar') ?? 0) * 1000)
      while (activo(t) && Date.now() < hasta) await dormir(500)
      return json(res, 200, t)
    }
    return false
  }

  seguir()
  return {
    api,
    hacer,
    conectada: () => estado().conectada,
    /** Por qué no se puede reiniciar el servidor: cortaría un pedido (y el enlace temporal de un video). */
    ocupado: () => ([...trabajos.values()].some(activo) ? 'Magnific está trabajando en un pedido. Espera a que termine.' : null)
  }
}

export type Magnific = ReturnType<typeof magnific>
