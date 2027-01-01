/** Rutas HTTP de sesiones, lotes, subida/descarga de adjuntos y apertura de archivos (`server/index.ts`). */
import { spawn } from 'node:child_process'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { pipeline } from 'node:stream'
import { pipeline as pipelineP } from 'node:stream/promises'
import { paraMandar, salidaDe, sinSalidasLargas } from '../shared/historial.ts'
import { avisoDeVideos } from '../shared/limites.ts'
import { proveedorDe } from '../shared/providers.ts'
import { PUBLICACIONES_CARD } from '../shared/publicaciones.ts'
import type { Card } from '../shared/types.ts'
import { IMAGE_TYPES, nombreAdjunto } from './agent.ts'
import { carpetasDelHilo, dentroDe, moverProyectos, rutaReal } from './borrar-hilo.ts'
import { tituloCorto } from './claude.ts'
import { folderOf, mismaCwd } from './etapas.ts'
import { cuerpo as body, json as send } from './http.ts'
import type { Sessions } from './sessions.ts'
import { skillRef } from './skills.ts'
import { responderPermiso, type Decision } from './permisos.ts'
import { pedidoParaTitulo, tituloInicial } from './titulos.ts'
import { carpetaTrabajo } from './trabajo.ts'

const ATTACHMENT_TYPES: Record<string, string> = { ...IMAGE_TYPES, '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.webm': 'video/webm' }
/** Lo que se dice al pedir un video y no dice de qué va: no entra en el nombre de su carpeta. */
const RELLENO = new Set(
  'a al ayudame como con crea de del el en es esta este esto haz hazme hacer hola la las lo los me mi oye para por porfavor favor puedas puedes que quiero rapido se sobre su un una unos video videos y ya'.split(' ')
)

export interface CtxSesiones {
  app: string
  attachments: string
  sinApoyo: string
  cards(): Card[]
  sessions: Sessions
  conEtapas(id: string): boolean
  conSuSkill(card: Card | undefined): Promise<string | undefined>
  rutasEnCola(): string[]
  archivosDeImagen(imagenEstudio: string): { archivos: string[] } & Record<string, unknown>
  moverImagenesDelHilo(imagenes: any): ReturnType<typeof moverProyectos>
  anotarPorBorrar(rutas: string[]): void
  reintentarBorrado(): void
  /** El aviso de sobrecarga de la máquina (`server/carga.ts`) antes de lanzar `nuevas` cosas más; nada si no hace falta. */
  avisoDeCarga(req: IncomingMessage, nuevas: number): string | undefined
  /** Su título en la confirmación. */
  tituloCarga: string
}

/** El audio en WAV, junto al original, con FFmpeg. `null` si no se pudo. */
function aWav(file: string): Promise<string | null> {
  const wav = `${file.slice(0, file.length - extname(file).length)}.wav`
  return new Promise((ok) => {
    const ffmpeg = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', file, '-vn', '-c:a', 'pcm_s16le', wav], { windowsHide: true })
    ffmpeg.on('error', () => ok(null))
    ffmpeg.on('exit', (codigo) => ok(codigo === 0 ? wav : null))
  })
}

export function rutasSesiones(ctx: CtxSesiones) {
  const { app, attachments, sinApoyo, cards, sessions, conEtapas, conSuSkill } = ctx

  /** Las carpetas de un lote: `lote-1007-1530-01`, `-02`…, con el prefijo de la card delante. */
  function carpetasDeLote(card: Card, n: number): string[] {
    const dos = (x: number) => String(x).padStart(2, '0')
    const d = new Date()
    const base = `${card.lote?.prefijo ?? ''}lote-${dos(d.getMonth() + 1)}${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}`
    const usadas = [...readdirSync(card.cwd), ...sessions.list().flatMap((s) => (mismaCwd(s.cwd, card.cwd) && s.lote ? [s.lote.carpeta] : []))]
    let nombre = base
    for (let k = 2; usadas.some((u) => u.startsWith(`${nombre}-`)); k++) nombre = `${base}-${k}`
    return Array.from({ length: n }, (_, i) => `${nombre}-${String(i + 1).padStart(Math.max(2, String(n).length), '0')}`)
  }

  /** La carpeta de un video suelto, con unas palabras de su título y sin chocar con otras carpetas o hilos. */
  function carpetaDeVideo(card: Card, title: string): string {
    const palabras = title
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/\b\d+\s*(segundos?|minutos?)\b/gi, ' ')
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((p) => p && !RELLENO.has(p))
    const dos = (x: number) => String(x).padStart(2, '0')
    const d = new Date()
    const base = `${card.lote?.prefijo ?? ''}${palabras.slice(0, 4).join('-') || `video-${dos(d.getMonth() + 1)}${dos(d.getDate())}-${dos(d.getHours())}${dos(d.getMinutes())}`}`
    const usadas = new Set(
      [...readdirSync(card.cwd), ...sessions.list().flatMap((s) => (mismaCwd(s.cwd, card.cwd) ? [s.carpeta ?? '', s.lote?.carpeta ?? ''] : []))].map((u) => u.toLowerCase())
    )
    let nombre = base
    for (let k = 2; usadas.has(nombre); k++) nombre = `${base}-${k}`
    return nombre
  }

  /**
   * Si arrancar `nuevos` hilos pasa de lo que va sin aviso y no lo han confirmado: contesta 409 con confirmación. Con
   * `video`, primero el aviso de los videos (que puede ponerse en cola); si ese no sale, el de la carga de toda la máquina.
   */
  function pideConfirmar(req: IncomingMessage, res: ServerResponse, confirmado: boolean | undefined, nuevos = 1, video = true, cola = false): boolean {
    if (confirmado) return false
    const deVideos = video ? avisoDeVideos(sessions.videosTrabajando(), nuevos) : undefined
    const aviso = deVideos ?? ctx.avisoDeCarga(req, nuevos)
    if (aviso) send(res, 409, { confirmar: true, error: aviso, ...(deVideos ? (cola ? { cola: true } : {}) : { titulo: ctx.tituloCarga }) })
    return !!aviso
  }
  /** Un hilo quieto que se pone a trabajar otra vez. */
  const quieto = (meta: { running?: boolean; background?: unknown[] }) => !meta.running && !meta.background?.length

  /** Lo que quedó de subidas por trozos que no acabaron, de hace más de un día. */
  function olvidarSubidas() {
    try {
      for (const f of readdirSync(attachments)) {
        const r = join(attachments, f)
        if (f.startsWith('.subida-') && Date.now() - statSync(r).mtimeMs > 24 * 3600_000) rmSync(r, { force: true })
      }
    } catch {}
  }

  /** La ruta de un archivo que se pide abrir. Una relativa es de donde trabaja su hilo, o de la carpeta de su video. */
  function rutaPedida(ruta: string, sessionId?: string): string {
    const meta = sessionId ? sessions.meta(sessionId) : undefined
    const bases = meta ? [meta.cwd, folderOf(meta)] : []
    return bases.map((b) => resolve(b, ruta)).find((r) => existsSync(r)) ?? (bases[0] ? resolve(bases[0], ruta) : ruta)
  }

  /** Creación de hilos/lotes y guardias previas a las rutas de etapas/videos (`/version`, estilos bloqueados). */
  async function inicio(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname
    const method = req.method ?? 'GET'

    if (path === '/api/sessions' && method === 'POST') {
      const input = await body<{ cardId: string; model: string; effort?: string; text: string; images?: string[]; masDeDos?: boolean; enCola?: boolean }>(req)
      // «Organizar en chat» (revisión de YouTube) abre un chat de una card que no sale en el inicio.
      const card = input.cardId === PUBLICACIONES_CARD.id ? { ...PUBLICACIONES_CARD, cwd: join(carpetaTrabajo(app), PUBLICACIONES_CARD.id) } : cards().find((c) => c.id === input.cardId)
      if (!card) return send(res, 404, { error: 'No existe esa card' }), true
      if (card.bloqueada) return send(res, 402, { error: sinApoyo }), true
      if (pideConfirmar(req, res, input.masDeDos, 1, !!card.etapas?.some((e) => e.fase), true)) return true
      const sinSkill = await conSuSkill(card)
      if (sinSkill) return send(res, 502, { error: sinSkill }), true
      mkdirSync(card.cwd, { recursive: true })
      const titulo = /^Título: (.+)$/m.exec(input.text)?.[1].trim()
      const title = titulo?.slice(0, 80) || tituloInicial(input.text, input.images?.length ? 'Imagen' : card.title)
      const nueva = card.etapas?.length ? carpetaDeVideo(card, title) : undefined // panel de etapas
      const pedido = pedidoParaTitulo(input.text)
      const claude = proveedorDe(input.model) === 'claude'
      const meta = sessions.create({ cardId: card.id, title, model: input.model, effort: input.effort, cwd: card.cwd, carpeta: nueva, carpetasGeneradas: nueva ? [nueva] : undefined, generarTitulo: !titulo && !!pedido && !claude && !card.sinHerramientas })
      const text = [input.text, nueva && `Carpeta: ${nueva}`].filter(Boolean).join('\n\n')
      if (input.enCola) sessions.encolar(meta.id, text, card.skill ? skillRef(card.skill) : undefined, input.images)
      else sessions.send(meta.id, text, card.skill ? skillRef(card.skill) : undefined, input.images)
      if (!titulo && pedido && claude)
        void tituloCorto(pedido)
          .then((corto) => corto && sessions.meta(meta.id)?.title === title && sessions.rename(meta.id, corto))
          .catch((e) => console.error('Título corto:', e instanceof Error ? e.message : e))
      send(res, 200, meta)
      return true
    }

    // Un lote: un hilo por enlace, cada uno con su carpeta ya nombrada. Esperan su turno en `sessions`.
    if (path === '/api/lotes' && method === 'POST') {
      const input = await body<{ cardId: string; model: string; effort?: string; text: string; enlaces: string[]; images?: string[]; masDeDos?: boolean }>(req)
      const card = cards().find((c) => c.id === input.cardId)
      if (!card?.lote) return send(res, 404, { error: 'Esa card no hace lotes' }), true
      if (card.bloqueada) return send(res, 402, { error: sinApoyo }), true
      const n = input.enlaces.length
      if (n < 2) return send(res, 400, { error: 'Un lote lleva al menos dos enlaces' }), true
      if (pideConfirmar(req, res, input.masDeDos, n)) return true
      const sinSkill = await conSuSkill(card)
      if (sinSkill) return send(res, 502, { error: sinSkill }), true
      mkdirSync(card.cwd, { recursive: true })
      const videos = carpetasDeLote(card, n).map((carpeta, i) => ({
        carpeta,
        title: `${i + 1}/${n} · ${input.enlaces[i].replace(/^https?:\/\/(www\.)?/, '')}`.slice(0, 80),
        text: [input.text, `Enlace: ${input.enlaces[i]}`, `Lote: video ${i + 1} de ${n}. Carpeta: ${carpeta}`].filter(Boolean).join('\n\n')
      }))
      const { cardId, model, effort } = input
      const metas = sessions.crearLote({ cardId, model, effort, cwd: card.cwd }, videos, card.skill ? skillRef(card.skill) : undefined, input.images)
      send(res, 200, metas)
      return true
    }

    // «No seguir»: el hilo que esperaba a que volviera su límite ya no sigue solo.
    const ns = /^\/api\/sessions\/([\w-]+)\/no-seguir$/.exec(path)
    if (ns && method === 'POST') {
      sessions.noSeguir(ns[1])
      send(res, 200, { ok: true })
      return true
    }

    const l = /^\/api\/lotes\/([\w-]+)\/seguir$/.exec(path)
    if (l && method === 'POST') {
      sessions.seguirLote(l[1])
      send(res, 200, { ok: true })
      return true
    }

    // Un hilo de un estilo de la comunidad que se cerró (`bloqueada`) no sigue: ni mensajes, ni otra versión, ni su turno del lote.
    const sigue = method === 'POST' && /^\/api\/sessions\/([\w-]+)\/(send|empezar|version)$/.exec(path)
    const deSuHilo = sigue ? cards().find((c) => c.id === sessions.meta(sigue[1])?.cardId) : undefined
    if (deSuHilo?.bloqueada) return send(res, 402, { error: sinApoyo }), true
    const sinSuSkill = await conSuSkill(deSuHilo)
    if (sinSuSkill) return send(res, 502, { error: sinSuSkill }), true
    // «Haz otra versión» pone a trabajar otra vez un video que estaba quieto.
    const otra = method === 'POST' && /^\/api\/sessions\/([\w-]+)\/version$/.exec(path)
    if (otra) {
      const meta = sessions.meta(otra[1])
      const { masDeDos } = await body<{ masDeDos?: boolean }>(req)
      if (meta && quieto(meta) && pideConfirmar(req, res, masDeDos, 1, sessions.sumaVideo(meta))) return true
    }

    return false
  }

  /** Acciones sobre una sesión existente, adjuntos, descargas y apertura de archivos. */
  async function resto(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname
    const method = req.method ?? 'GET'

    const m = /^\/api\/sessions\/([\w-]+)(?:\/(\w+))?$/.exec(path)
    if (m) {
      const [, id, action] = m
      if (action === 'historial' && method === 'GET') {
        const found = await sessions.historial(id)
        send(res, found ? 200 : 404, found ? { ...found, events: paraMandar(sinSalidasLargas(found.events)) } : { error: 'No existe' })
      } else if (action === 'salida' && method === 'GET') {
        const found = await sessions.historial(id)
        send(res, found ? 200 : 404, found ? { output: salidaDe(found.events, url.searchParams.get('tool') ?? '') } : { error: 'No existe' })
      } else if (!action && method === 'GET') {
        const found = sessions.get(id)
        send(res, found ? 200 : 404, found ?? { error: 'No existe' })
      } else if (action === 'archive' && method === 'POST') {
        const { archived } = await body<{ archived: boolean }>(req)
        sessions.archive(id, archived)
        send(res, 200, { ok: true })
      } else if (action === 'proyecto' && method === 'POST') {
        const { proyecto } = await body<{ proyecto?: string | null }>(req)
        sessions.aProyecto(id, String(proyecto ?? '').replace(/\s+/g, ' ').trim().slice(0, 40))
        send(res, 200, { ok: true })
      } else if (action === 'rename' && method === 'POST') {
        const { title } = await body<{ title?: string }>(req)
        const limpio = String(title ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
        if (limpio) sessions.rename(id, limpio)
        send(res, limpio ? 200 : 400, limpio ? { ok: true } : { error: 'Escribe un nombre.' })
      } else if ((action === 'borrado' && (method === 'GET' || method === 'POST')) || (action === 'delete' && method === 'POST')) {
        let movidas: ReturnType<typeof moverProyectos> | undefined
        try {
          const conArchivos = action === 'borrado' && method === 'POST'
          const hilo = sessions.meta(id)
          if (!hilo) return send(res, method === 'POST' ? 200 : 404, method === 'POST' ? { ok: true } : { error: 'Este chat ya se eliminó.' }), true
          const mirar = conArchivos || method === 'GET'
          const imagenes = mirar && hilo.imagenEstudio ? ctx.archivosDeImagen(hilo.imagenEstudio) : undefined
          const videos = mirar && !imagenes && conEtapas(id) ? carpetasDelHilo(hilo, sessions.list(), hilo.carpetasGeneradas ? undefined : sessions.primerUsuario(id)?.text) : []
          if (method === 'GET') return send(res, 200, { tipo: imagenes?.archivos.length ? 'imagen' : videos.length ? 'video' : null }), true
          sessions.remove(id, () => {
            if (!conArchivos) return
            if (videos.length) {
              const enCola = ctx.rutasEnCola()
              if (enCola.some((ruta) => videos.some((carpeta) => dentroDe(carpeta, join(rutaReal(dirname(ruta)) ?? dirname(ruta), basename(ruta))))))
                throw new Error('Hay un video en cola de publicación. Retíralo de la cola antes de eliminar sus archivos.')
              movidas = moverProyectos(videos)
            } else if (imagenes) movidas = ctx.moverImagenesDelHilo(imagenes)
          })
        } catch (error) {
          movidas?.restaurar()
          return send(res, 409, { error: error instanceof Error ? error.message : String(error) }), true
        }
        const quedan = (await movidas?.limpiar()) ?? []
        ctx.anotarPorBorrar(quedan)
        ctx.reintentarBorrado()
        send(res, 200, quedan.length ? { ok: true, aviso: 'El chat se eliminó. Algunos archivos estaban en uso: se borran solos en cuanto se suelten.' } : { ok: true })
      } else if (action === 'compactar' && method === 'POST') {
        try {
          sessions.compactar(id)
          send(res, 200, { ok: true })
        } catch (error) {
          send(res, 409, { error: error instanceof Error ? error.message : String(error) })
        }
      } else if (action === 'send' && method === 'POST') {
        const input = await body<{ text: string; images?: string[]; masDeDos?: boolean }>(req)
        const meta = sessions.meta(id)
        if (meta && quieto(meta) && pideConfirmar(req, res, input.masDeDos, 1, sessions.sumaVideo(meta))) return true
        try {
          sessions.steer(id, input.text, input.images)
          send(res, 200, { ok: true })
        } catch (error) {
          send(res, 409, { error: error instanceof Error ? error.message : String(error) })
        }
      } else if (action === 'empezar' && method === 'POST') {
        const input = await body<{ masDeDos?: boolean }>(req)
        const meta = sessions.meta(id)
        if (meta && quieto(meta) && pideConfirmar(req, res, input.masDeDos, 1, sessions.sumaVideo(meta))) return true
        sessions.empezarYa(id)
        send(res, 200, { ok: true })
      } else if (action === 'permiso' && method === 'POST') {
        // La respuesta a una tarjeta «Sloth pide permiso» del hilo (`server/permisos.ts`).
        const input = await body<{ id: string; decision: Decision }>(req)
        if (!['permitido', 'siempre', 'todo', 'negado'].includes(input.decision)) return send(res, 400, { error: 'Respuesta no válida.' }), true
        send(res, responderPermiso(id, String(input.id), input.decision) ? 200 : 409, { ok: true })
      } else if (action === 'stop' && method === 'POST') {
        await sessions.interrupt(id)
        send(res, 200, { ok: true })
      } else if (action === 'model' && method === 'POST') {
        const { model, effort } = await body<{ model: string; effort?: string }>(req)
        try {
          sessions.setModel(id, model, effort)
        } catch (error) {
          return send(res, 400, { error: error instanceof Error ? error.message : String(error) }), true
        }
        send(res, 200, { ok: true })
      } else return false
      return true
    }

    if (path === '/api/upload' && method === 'POST') {
      mkdirSync(attachments, { recursive: true })
      const subida = url.searchParams.get('subida')
      if (subida !== null) {
        const desde = Number(url.searchParams.get('desde'))
        if (!/^[\w-]{8,40}$/.test(subida) || !Number.isInteger(desde) || desde < 0) return send(res, 400, { error: 'Trozo inválido.' }), true
        const temporal = join(attachments, `.subida-${subida}`)
        if (desde === 0) olvidarSubidas()
        const tiene = existsSync(temporal) ? statSync(temporal).size : 0
        if (desde !== tiene) return send(res, 409, { error: 'La subida se cortó: vuelve a intentarlo.' }), true
        try {
          await pipelineP(req, createWriteStream(temporal, { flags: desde === 0 ? 'w' : 'a' }))
        } catch {
          rmSync(temporal, { force: true })
          return true
        }
        if (!url.searchParams.has('fin')) return send(res, 200, { ok: true }), true
        const file = join(attachments, `${Date.now()}-${nombreAdjunto(basename(url.searchParams.get('name') ?? 'archivo'))}`)
        renameSync(temporal, file)
        const wav = url.searchParams.has('wav') && extname(file).toLowerCase() !== '.wav' ? await aWav(file) : null
        return send(res, 200, { path: wav ?? file }), true
      }
      const file = join(attachments, `${Date.now()}-${nombreAdjunto(basename(url.searchParams.get('name') ?? 'archivo'))}`)
      await new Promise((ok, fail) => req.pipe(createWriteStream(file)).on('finish', ok).on('error', fail))
      const wav = url.searchParams.has('wav') && extname(file).toLowerCase() !== '.wav' ? await aWav(file) : null
      send(res, 200, { path: wav ?? file })
      return true
    }

    const a = /^\/api\/attachments\/([^/]+)$/.exec(path)
    if (a && method === 'GET') {
      const file = join(attachments, basename(decodeURIComponent(a[1])))
      if (!existsSync(file)) return send(res, 404, { error: 'No existe' }), true
      res.writeHead(200, { 'content-type': ATTACHMENT_TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream', 'content-length': statSync(file).size, 'cache-control': 'max-age=31536000, immutable' })
      pipeline(createReadStream(file), res, () => {})
      return true
    }

    if (path === '/api/open' && method === 'POST') {
      const pedido = await body<{ path: string; sessionId?: string }>(req)
      const target = rutaPedida(pedido.path, pedido.sessionId)
      const [programa, ...args] =
        process.platform === 'win32' ? ['explorer.exe', `/select,"${target.replaceAll('"', '')}"`] : process.platform === 'darwin' ? ['open', '-R', target] : ['xdg-open', existsSync(target) && statSync(target).isDirectory() ? target : dirname(target)]
      spawn(programa, args, { detached: true, stdio: 'ignore', windowsVerbatimArguments: process.platform === 'win32' }).on('error', () => {}).unref()
      send(res, 200, { ok: true })
      return true
    }

    if (path === '/api/web/archivo' && method === 'GET') {
      const target = rutaPedida(url.searchParams.get('ruta') ?? '', url.searchParams.get('sesion') ?? undefined)
      if (!existsSync(target)) return send(res, 404, { error: 'Ese archivo ya no está en tu computadora.' }), true
      const st = statSync(target)
      if (st.isDirectory()) return send(res, 400, { error: `Es una carpeta de tu computadora: ${target}`, carpeta: true }), true
      const nombre = basename(target)
      if (url.searchParams.has('mirar')) return send(res, 200, { nombre, bytes: st.size }), true
      res.writeHead(200, {
        'content-type': ATTACHMENT_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream',
        'content-length': st.size,
        'content-disposition': `attachment; filename="${nombre.replace(/[^ -~]|"/g, '_')}"; filename*=UTF-8''${encodeURIComponent(nombre)}`,
        'cache-control': 'no-store'
      })
      pipeline(createReadStream(target), res, () => {})
      return true
    }

    return false
  }

  return { inicio, resto, carpetasDeLote }
}
