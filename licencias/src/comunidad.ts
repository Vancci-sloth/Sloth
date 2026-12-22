/**
 * La comunidad de Sloth: lo que la gente hace con Sloth y cómo lo hace, en un feed como el de Skool
 * (`web/src/Comunidad.tsx`). Entra quien tiene una clave activa (una cuenta gratis o un apoyo) en una computadora que ya la usa (las cabeceras
 * `x-sloth-clave` y `x-sloth-equipo`, que pone `server/comunidad.ts`), y el creador, con su llave (`delCreador`): él fija,
 * borra lo de cualquiera, publica en Anuncios, dice cómo va cada mejora y revisa lo reportado. De cada miembro se ve su
 * `id`, su nombre y su foto, nunca su clave.
 *
 * Lo sospechoso se avisa por correo (`vigilar`, con copia a soporte): entrar sin la app (`DE_LA_APP`) o llegar al tope
 * del día. Para bloquear a alguien, el creador pone su licencia en `estado = 'vetada'` en D1: su correo ya no entra.
 *
 * En D1 (migración 0004): `miembros`, `publicaciones`, `comentarios` (con sus respuestas, de un solo nivel), los me gusta
 * de cada una (`likes`, `likes_comentarios`), los `reportes` y los `avisos` de cada miembro: te comentaron, te
 * respondieron, te dieron me gusta, cambió tu mejora, hay un anuncio. Lo que reportan `OCULTAR` personas deja de verse
 * (salvo para quien lo escribió y el creador) hasta que el creador lo revisa. Las imágenes y los videos van a R2
 * (`DESCARGAS`, bajo `comunidad/`) con un nombre al azar y quién los subió, y `GET /comunidad/archivo/<llave>` los sirve
 * sin preguntar quién eres, para que `<img>` y `<video>` los carguen directo. Solo se adjunta (y así se borra) lo que uno
 * subió (`soloSuyos`); lo que nada usa se borra a los dos días (`olvidarSueltos`).
 *
 * En Estilos, cada publicación lleva un estilo empaquetado (`server/estilos.ts`), que se instala desde ahí. Es código que
 * corre en la computadora de quien lo instala: uno nuevo, o uno al que le cambian el paquete, queda `aprobada = 0` y solo
 * lo ven quien lo compartió y el creador (le llega un aviso) hasta que lo aprueba (migración 0019). El creador también lo
 * pre-aprueba (`aprobada = 2`, ADR 0024): le hizo la prueba, lo completó y lo arregló él, y ya lo ve toda la comunidad;
 * su autor lo deja así (`/conforme`) o manda otro. Al que ya estaba a la vista y su autor le manda otro paquete, la
 * comunidad le sigue viendo el de antes (`publica`, migración 0035) hasta que se apruebe el nuevo (`armar`).
 * Va con lo que hace y su guía de uso (`shared/guia.ts`): sin la plantilla completa no se publica (`estiloEnSuSitio`).
 * Los estilos los ve cualquiera, con su video y sus números: se ven en la tienda, en el feed y en el buscador, y se
 * comentan. Instalarlos es de quien apoya (`apoya`): a los demás no se les entrega el paquete (402, `SOLO_APOYO`), y la
 * app les enseña entonces la invitación a apoyar. El suyo sí lo baja cada quien, que compartir un estilo es de cualquiera.
 * Los que ya instaló quien deja de apoyar los cierra su app, con lo que dice su licencia firmada (`apoyaHoy`, `index.ts`).
 *
 * En Modelos 3D, igual con un modelo de la biblioteca de su autor (`server/modelos3d-comunidad.ts`): su paquete
 * (`.modelo`), su ficha (que se ve sin bajarlo), su foto y el modelo para girarlo (`glb`, comprimido, que ve cualquiera;
 * los de antes traen su vuelta en video). También espera al creador, que lo aprueba a mano, y
 * su paquete solo lo baja quien apoya. La app que lo instala lo tiene en la memoria, no en el disco: al acabarse el apoyo
 * ya no está. `GET /comunidad/modelos` los da todos de una vez. En «Todo» no salen: son un catálogo, y quien comparte su
 * biblioteca entera taparía lo demás.
 *
 * - `GET /comunidad?categoria=&orden=&antes=`: quién eres, los números de la comunidad y una página del feed: las fijadas
 *   y luego lo que tuvo actividad más reciente, lo último publicado o, para el creador, lo que no ha contestado
 *   (`consultaFeed`).
 * - `POST /comunidad/publicar` `{categoria, titulo, texto, adjuntos}`.
 * - `GET /comunidad/p/<id>`: una, con sus comentarios. `POST /comunidad/p/<id>` `{categoria?, titulo?, texto?,
 *   adjuntos?, fijada?, estado?, aprobada?, llave?}` la cambia (`aprobada`, solo el creador: `true`, `false` o `2`,
 *   pre-aprobado; con `llave`, solo si su paquete sigue siendo ese); `/conforme`, su autor deja un pre-aprobado como
 *   está; `/borrar`, `/megusta`, `/comentar` `{texto, responde?, adjuntos?}` (sus
 *   imágenes, migración 0009), `/reportar`
 *   `{motivo}` y `/revisada` (el creador quita sus reportes).
 * - `POST /comunidad/c/<id>/borrar`, `/megusta`, `/reportar` y `/revisada`: lo mismo para un comentario.
 * - `GET /comunidad/avisos` (`?cuenta`: solo cuántos sin leer, y lo que ganaste en la rifa) y `POST /comunidad/avisos/leidos`.
 * - `/comunidad/rifa*`: la rifa del creador (`rifa.ts`).
 * - `GET /comunidad/fondo`: lo que este mes se lleva la comunidad, la mitad de los apoyos que cobra Stripe (`fondo.ts`).
 * - `GET /comunidad/estilos` y `POST /comunidad/estilos/uso`: la tienda de estilos y lo que se mide de cada uno (`tienda.ts`).
 * - `GET /comunidad/modelos`: la sección Modelos 3D entera (`seccionModelos`).
 * - `/comunidad/fondo/*`: participar en el fondo con tu Binance ID, y su reparto, que cierra y paga el creador (`reparto.ts`).
 * - `POST /comunidad/roadmap` `{meta}`: tu voto de qué sigue (uno por miembro; el de un Fundador vale dos). Da la votación.
 * - `POST /comunidad/perfil` `{nombre?, foto?, fotoAnimada?, banner?, bannerAnimado?, bio?, tema?, creditos?, redes?}`:
 *   `creditos`, solo un Fundador (sale en `GET /creditos`); `foto` y `banner`, la llave de una imagen que subió él
 *   (`null` la quita); `fotoAnimada` y `bannerAnimado`, la de su GIF, que va junto a su primer cuadro quieto en
 *   `foto` o `banner` (cambiar la quieta sin mandar la animada, la quita); `bio`, hasta `BIO` letras; `tema`, los dos
 *   colores de su tarjeta, el marco de su foto y cómo va su nombre: fuente, efecto y colores, de listas cerradas
 *   (`temaValido`; el estilo del nombre va además en cada `Autor`, para el feed); `redes`, su YouTube, TikTok, Instagram y X, que se guardan ya como la URL de cada perfil
 *   (`shared/redes-perfil.ts`). Todo en la migración 0040. Las insignias de un perfil las decide `insigniasDe`.
 * - `POST /comunidad/estado` `{estado}`: tu estado (`EstadoComunidad`: en línea, ausente, no molestar o invisible). Cómo
 *   te ven los demás (`presencia`, en cada `Autor`) sale de él y de la última vez que tu Sloth pasó por aquí
 *   (`miembros.visto`, que ya se anotaba): con más de `EN_LINEA` sin pasar, o invisible, sales sin conexión.
 * - `GET /comunidad/miembro/<id>?antes=`: el perfil público de alguien (`PerfilComunidad`): quién es, sus redes, lo que
 *   lleva y sus publicaciones que tú puedes ver, de la más nueva a la más vieja.
 * - `PUT /comunidad/archivo`, con el archivo de cuerpo y su `content-type`: una imagen o un video (sus primeros
 *   segundos, que recorta `server/comunidad.ts`; el entero se enlaza en el texto. El de un estilo llega entero,
 *   comprimido para caber). Da su llave.
 * - `GET /comunidad/liberar`, solo el creador: la última versión de cada sistema y si aún es solo de quien apoya.
 *   `POST` la da a todos ya (`liberar` en `index.ts`), cuando el chat de un live cumple su meta.
 */
import type { AdjuntoComunidad, Autor, AvisoComunidad, CategoriaComunidad, ComentarioComunidad, EstadoComunidad, FeedComunidad, Ficha3DComunidad, GuiaEstilo, InsigniaPerfil, OrdenComunidad, PerfilComunidad, Presencia, PublicacionComunidad, RifaGanada, RoadmapComunidad } from '../../shared/types.ts'
import { BIO_PERFIL, DECORACIONES, EFECTOS_PERFIL, FICHAS_BIENVENIDA, marcoDeSloth, NOMBRE_RED, normalizarRedes, redesValidas, temaValido, type ColeccionPerfil, type RedesPerfil, type TemaPerfil } from '../../shared/redes-perfil.ts'
import { acentosBien } from '../../shared/acentos.ts'
import { juntarPaquetes } from '../../shared/paquetes.ts'
import { AVISO_BINANCE, COMO_PONER_BINANCE } from '../../shared/fondo.ts'
import { faltaEnEstilo, guiaConSuPrueba, guiaDe, pruebaDe, TIPO_HILO } from '../../shared/guia.ts'
import { fondo } from './fondo.ts'
import { cerrar, mio, pagado, participar, reparto, salir } from './reparto.ts'
import { descartar, olvidarNumeros, pruebas, soloApoyo, tienda, TIENDA_GUARDADA, usos } from './tienda.ts'
import { ganada, rifa } from './rifa.ts'
import { guardado, olvidar } from './guardado.ts'
import { almacen } from './almacen.ts'
import { DE_APOYO } from './planes.ts'
import { BLOQUEADA, CLAVE, EQUIPO, cupo, delCreador, esFundador, type Env, type Fila, Rechazo, cuerpo, json, letras, liberar, servir, servirDirecto, vigencia, vigilar } from './index.ts'

export const CATEGORIAS: CategoriaComunidad[] = ['general', 'hice', 'ayuda', 'mejoras', 'estilos', 'modelos', 'anuncios']
/** Las secciones donde va un paquete que corre en la computadora de quien lo instala: esperan a que el creador las apruebe. */
export const conPaquete = (c: CategoriaComunidad) => c === 'estilos' || c === 'modelos'
const ORDENES = ['actividad', 'recientes', 'sin-contestar'] as const satisfies readonly OrdenComunidad[]

/** Las metas del roadmap que se votan: las mismas de sloth.vancci.org («Lo que viene»). Si cambian allá, cambian aquí. */
export const METAS = [
  { id: 'firma', titulo: 'Sloth firmada por Apple' },
  { id: 'youtube', titulo: 'Publicar en YouTube' },
  { id: 'meta', titulo: 'Publicar en Instagram y Facebook' },
  { id: 'tiktok', titulo: 'Publicar en TikTok' },
  { id: 'tienda', titulo: 'La tienda de estilos' }
]
/** La clave del creador en `miembros`. */
const CREADOR = 'admin'
const PAGINA = 20
const MAX_COMENTARIOS = 500
/** Las imágenes de un comentario, como las de un chat: unas pocas. */
const FOTOS_COMENTARIO = 4
/**
 * Lo más que pesa un archivo. Un video son sus primeros segundos, unos pocos MB, o el de un estilo, entero: hasta 45 MB
 * (`PESO_ENTERO` en `server/comunidad.ts`). Un estilo, lo que topa `server/estilos.ts`. El `.glb` de un modelo 3D llega
 * comprimido (ver `glbComprimido`): una ciudad entera son 18 MB, y así 1,5.
 */
const PESO = { imagen: 10 * 1024 * 1024, video: 50 * 1024 * 1024, estilo: 15 * 1024 * 1024, modelo: 10 * 1024 * 1024, glb: 25 * 1024 * 1024, hilo: 4 * 1024 * 1024 }
/** Lo que se sube y no es un adjunto por sí solo: el hilo de una prueba y el `.glb` de un modelo 3D, que van dentro del suyo. */
type Suelto = 'hilo' | 'glb'
const TIPOS: Record<string, { tipo: AdjuntoComunidad['tipo'] | Suelto; ext: string }> = {
  'application/x-sloth-estilo': { tipo: 'estilo', ext: 'estilo' },
  // Un modelo 3D de la biblioteca de su autor (`server/modelos3d-comunidad.ts`).
  'application/x-sloth-modelo': { tipo: 'modelo', ext: 'modelo' },
  // El modelo para girarlo en su publicación: lo exporta el visor de su autor, quieto en su foto. Solo datos, sin código.
  'model/gltf-binary': { tipo: 'glb', ext: 'glb' },
  // La evidencia de la prueba de un estilo: el hilo donde se hizo su video (`server/prueba-estilo.ts`).
  [TIPO_HILO]: { tipo: 'hilo', ext: 'hilo' },
  'image/png': { tipo: 'imagen', ext: 'png' },
  'image/jpeg': { tipo: 'imagen', ext: 'jpg' },
  'image/webp': { tipo: 'imagen', ext: 'webp' },
  'image/gif': { tipo: 'imagen', ext: 'gif' },
  'video/mp4': { tipo: 'video', ext: 'mp4' },
  'video/webm': { tipo: 'video', ext: 'webm' },
  'video/quicktime': { tipo: 'video', ext: 'mov' }
}
const LLAVE = /^[a-z0-9]{20}\.(png|jpg|webp|gif|mp4|webm|mov|estilo|modelo|hilo|glb)$/
const IMAGEN = /\.(png|jpg|webp|gif)$/
const ESTILO = /\.estilo$/
const MODELO = /\.modelo$/
const GLB = /\.glb$/
/** El id de un modelo 3D, como en su biblioteca (`modelos.py`). */
const ID_MODELO = /^[a-z0-9]+(-[a-z0-9]+)*$/
const HILO = /\.hilo$/
const ID = /^[a-z0-9]+$/
/**
 * Lo más que publica, comenta, reporta o sube cada miembro en un día (`cupo`): que un error o un abuso no llene la
 * comunidad ni la cuenta de R2. Un video pesa hasta 50 MB: van aparte, menos.
 */
const AL_DIA = { publicaciones: 10, comentarios: 100, reportes: 20, archivos: 60, videos: 10, usos: 30, binance: 3, perfil: 100, compras: 100, favoritas: 300 }
/** Lo subido con dueño que nada usa (una publicación que no se hizo, o un abuso) se borra pasado esto. */
const SUELTO = 2 * 24 * 3600_000
/** El identificador que manda la app (`server/licencia.ts`): el de la computadora resumido, o un UUID. Otro lo inventó alguien. */
export const DE_LA_APP = /^(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/

/**
 * Lo que más filas lee: buscar recorre las publicaciones y los comentarios enteros, el índice trae hasta 2.000 filas y
 * cada voto vuelve a contar el roadmap. La app pide el índice una vez por sesión y busca 250 ms después de teclear: estos
 * topes no los toca nadie que use Sloth, sí un script que vacíe D1. Llegar no deja vigilado a nadie.
 */
const LEER_AL_DIA = { buscar: 300, indice: 40, votos: 30 }
async function puedeLeer(env: Env, yo: Miembro, tipo: keyof typeof LEER_AL_DIA) {
  if (!esCreador(yo) && !(await cupo(env, yo.id, tipo, LEER_AL_DIA[tipo]))) throw new Rechazo(429, 'Por hoy ya fue mucho de esto. Vuelve a intentar mañana.')
}

/** El cupo del día de `yo`. Quien llega al tope queda vigilado: se le avisa por correo. */
export async function conCupo(env: Env, yo: Miembro, tipo: keyof typeof AL_DIA): Promise<boolean> {
  if (await cupo(env, yo.id, tipo, AL_DIA[tipo])) return true
  const email = (await env.DB.prepare('SELECT email FROM licencias WHERE clave = ?').bind(yo.clave).first<{ email: string }>())?.email
  if (email) await vigilar(env, email, `llegó al tope del día de ${tipo} (${AL_DIA[tipo]})`)
  return false
}
/** Con tantos reportes de personas distintas, una publicación o un comentario deja de verse hasta que el creador lo revise. */
export const OCULTAR = 3
/** Desde cuándo cuenta para ocultar el reporte de un miembro nuevo. */
const REPORTA_DESDE = 7 * 24 * 3600_000
/**
 * Cada cuánto se anota que alguien entró. La app pasa por aquí cada 2 minutos mientras se ve y cada 10 si no (sus
 * avisos): con esto, quien la tiene abierta lleva a lo más unos 10 minutos sin anotarse.
 */
const VISTO = 5 * 60_000
/** Con más de esto sin pasar por aquí, alguien sale sin conexión: lo de arriba, con margen. */
export const EN_LINEA = 12 * 60_000
const ESTADOS: EstadoComunidad[] = ['en-linea', 'ausente', 'no-molestar', 'invisible']

/** Cómo ven los demás a `m` ahora: su estado, si pasó por aquí hace poco y no eligió ser invisible. */
export function presenciaDe(m: { visto?: string | null; estado?: string | null }, ahora = Date.now()): Presencia {
  if (m.estado === 'invisible' || !m.visto || ahora - Date.parse(m.visto) > EN_LINEA) return 'desconectado'
  return m.estado === 'ausente' || m.estado === 'no-molestar' ? m.estado : 'en-linea'
}
/** El estado que eligió `m`; sin elegir, en línea. */
const estadoDe = (m: { estado?: string | null }): EstadoComunidad => ((ESTADOS as string[]).includes(m.estado ?? '') ? (m.estado as EstadoComunidad) : 'en-linea')
const DIA = 24 * 3600_000
/** Cuánto se guardan los avisos. */
const AVISOS = 60 * DIA


export interface Miembro {
  id: string
  clave: string
  nombre: string
  foto: string | null
  creado: string
  visto: string
  /** 1: un Fundador que quiere salir en los créditos de sloth.vancci.org. */
  creditos: number
  /** Sus redes, en JSON (`RedesPerfil`); sin ninguna, `null`. */
  redes?: string | null
  /** La llave de la imagen de su banner. */
  banner?: string | null
  /** Las llaves de su foto y su banner con movimiento (un GIF); `foto` y `banner` son su primer cuadro. */
  foto_animada?: string | null
  banner_animado?: string | null
  /** Su tema, en JSON (`TemaPerfil`); sin tema, `null`. */
  tema?: string | null
  /** El estado que eligió (`EstadoComunidad`); sin elegir (en línea), `null`. */
  estado?: string | null
  bio?: string | null
  /** No es columna: la calcula `insignia` al leerlo. */
  insignia?: Autor['insignia'] | null
}

export interface Guardada {
  id: string
  autor: string
  categoria: CategoriaComunidad
  titulo: string
  texto: string
  adjuntos: string
  fijada: number
  estado: 'haciendo' | 'hecha' | null
  creada: string
  editada: string | null
  actividad: string
  comentarios: number
  likes: number
  reportes: number
  ultimo_comentario: string | null
  /** 0: un estilo que el creador aún no aprueba; 1: aprobado; 2: pre-aprobado por Sloth (`PREAPROBADA`). */
  aprobada: number
  /** De un estilo con otro paquete en revisión, lo que sigue viendo la comunidad (`Publica`, en JSON). */
  publica?: string | null
}

/** Un estilo que el creador probó, completó y arregló él: ya lo ve la comunidad, y su autor aún no dice si así está bien. */
export const PREAPROBADA = 2

/** Lo que la comunidad sigue viendo de un estilo mientras se revisa el paquete nuevo que mandó su autor. */
type Publica = Pick<Guardada, 'titulo' | 'texto' | 'adjuntos' | 'aprobada'>
const publicaDe = (g: Pick<Guardada, 'publica'>): Publica | undefined => (g.publica ? (JSON.parse(g.publica) as Publica) : undefined)

/**
 * La condición en SQL de lo que ven todos de un estilo (`p`: el prefijo de la tabla): aprobado, pre-aprobado o con una
 * versión a la vista mientras se revisa otra. Lo demás de la comunidad siempre lleva `aprobada = 1`.
 */
export const aLaVista = (p = '') => `(${p}aprobada > 0 OR ${p}publica IS NOT NULL)`

interface ComentarioGuardado {
  id: string
  publicacion: string
  autor: string
  texto: string
  creada: string
  responde: string | null
  likes: number
  reportes: number
  adjuntos: string
}

/** Un adjunto como se guarda: sin URLs, que dependen de `ORIGEN`. */
type Adjunto = Pick<AdjuntoComunidad, 'tipo' | 'llave' | 'poster' | 'previa' | 'vertical' | 'nombre' | 'de' | 'guia' | 'prueba' | 'modelo' | 'glb'>

export async function comunidad(req: Request, env: Env, url: URL, ctx: ExecutionContext): Promise<Response> {
  const ruta = url.pathname
  // Lo único libre: las imágenes y los videos, que se piden por un nombre que no se adivina. El paquete de un estilo, no.
  const archivo = /^\/comunidad\/archivo\/([^/]+)$/.exec(ruta)
  if (archivo && (req.method === 'GET' || req.method === 'HEAD')) return servirArchivo(req, env, archivo[1])

  const yo = await quien(req, env)
  if (ruta === '/comunidad' && req.method === 'GET') return json(await feed(env, yo, url))
  if (ruta === '/comunidad/indice' && req.method === 'GET') {
    await puedeLeer(env, yo, 'indice')
    const { sql, valores } = consultaIndice({ id: yo.id, creador: esCreador(yo) })
    return json({ publicaciones: (await env.DB.prepare(sql).bind(...valores).all()).results })
  }
  if (ruta === '/comunidad/buscar' && req.method === 'GET') {
    const { sql, valores } = consultaBuscar({ id: yo.id, creador: esCreador(yo) }, url.searchParams.get('q') ?? '')
    if (sql) await puedeLeer(env, yo, 'buscar')
    const filas = sql ? ((await env.DB.prepare(sql).bind(...valores).all()).results as unknown as Guardada[]) : []
    return json({ publicaciones: await armar(env, yo, filas) })
  }
  if (ruta === '/comunidad/publicar' && req.method === 'POST') return json(await publicar(env, yo, await cuerpo(req)))
  if (ruta === '/comunidad/perfil' && req.method === 'POST') {
    await sinAbuso(env, yo, 'perfil')
    return json(await perfil(env, yo, await cuerpo(req)))
  }
  if (ruta === '/comunidad/decoraciones/favorita' && req.method === 'POST') {
    await sinAbuso(env, yo, 'favoritas')
    return json(await favorita(env, yo.id, await cuerpo(req)))
  }
  if (ruta === '/comunidad/estado' && req.method === 'POST') {
    const estado = String((await cuerpo(req)).estado ?? '') as EstadoComunidad
    if (!ESTADOS.includes(estado)) throw new Rechazo(400, 'Ese estado no existe.')
    await env.DB.prepare('UPDATE miembros SET estado = ? WHERE id = ?').bind(estado === 'en-linea' ? null : estado, yo.id).run()
    return json({ estado, presencia: presenciaDe({ visto: new Date().toISOString(), estado }) })
  }
  const deMiembro = /^\/comunidad\/miembro\/([a-z0-9]+)$/.exec(ruta)
  if (deMiembro && req.method === 'GET') return json(await perfilDe(env, yo, deMiembro[1], url.searchParams.get('antes') ?? ''))
  if (ruta === '/comunidad/roadmap' && req.method === 'POST') {
    const meta = String((await cuerpo(req)).meta ?? '')
    if (!METAS.some((m) => m.id === meta)) throw new Rechazo(400, 'Esa meta no está en el roadmap.')
    await puedeLeer(env, yo, 'votos')
    await env.DB.prepare('INSERT INTO votos (miembro, meta, creado) VALUES (?, ?, ?) ON CONFLICT (miembro) DO UPDATE SET meta = excluded.meta, creado = excluded.creado')
      .bind(yo.id, meta, new Date().toISOString())
      .run()
    // Quien vota ve su voto contado al momento.
    return json(await roadmap(env, yo, true))
  }
  if (ruta === '/comunidad/avisos' && req.method === 'GET') return json(await avisos(env, yo, url.searchParams.has('cuenta')))
  if (ruta === '/comunidad/avisos/leidos' && req.method === 'POST') {
    await env.DB.prepare('UPDATE avisos SET leido = 1 WHERE para = ? AND leido = 0').bind(yo.id).run()
    return json({ ok: true })
  }
  if (ruta === '/comunidad/archivo' && req.method === 'PUT') return json(await subir(req, env, yo))
  if (ruta === '/comunidad/fondo' && req.method === 'GET') return json(await fondo(env))
  if (ruta === '/comunidad/fondo/mio' && req.method === 'GET') return json(await mio(env, yo))
  if (ruta === '/comunidad/fondo/participar' && req.method === 'POST') return json(await participar(req, env, yo, await cuerpo(req)))
  if (ruta === '/comunidad/fondo/salir' && req.method === 'POST') return json(await salir(req, env, yo))
  if (ruta === '/comunidad/fondo/reparto' && req.method === 'GET') return json(await reparto(env, yo, url))
  if (ruta === '/comunidad/fondo/cerrar' && req.method === 'POST') return json(await cerrar(env, yo, await cuerpo(req)))
  if (ruta === '/comunidad/fondo/pagado' && req.method === 'POST') return json(await pagado(env, yo, await cuerpo(req)))
  if (ruta === '/comunidad/estilos' && req.method === 'GET') return json(url.searchParams.get('solo') === 'apoyo' ? await soloApoyo(env, yo) : await tienda(env, yo, url))
  if (ruta === '/comunidad/modelos' && req.method === 'GET') return json(await seccionModelos(env, yo))
  if (ruta === '/comunidad/modelos/paquetes' && req.method === 'POST') return paquetesDeModelos(env, yo, await cuerpo(req))
  if (ruta === '/comunidad/almacen' && req.method === 'GET') {
    if (!esCreador(yo)) throw new Rechazo(403, 'Eso solo lo ve el creador de Sloth.')
    return json(await almacen(env, url.searchParams.has('fresco')))
  }
  if (ruta === '/comunidad/tienda/temas' && req.method === 'GET') return json(await temasDeTienda(env, yo, undefined))
  if (ruta === '/comunidad/tienda/tema' && req.method === 'POST') return json(await temasDeTienda(env, yo, await cuerpo(req)))
  if (ruta === '/comunidad/decoraciones' && req.method === 'GET') return json(await coleccion(env, yo.id))
  if (ruta === '/comunidad/decoraciones' && req.method === 'POST') {
    await sinAbuso(env, yo, 'compras')
    const d = deLaTienda((await cuerpo(req)).articulo)
    if (d.precio === 0) return json(await coleccion(env, yo.id))
    await env.DB.prepare(`INSERT INTO compras_decoracion (miembro, articulo, precio)
      SELECT ?, ?, ? WHERE ? + (SELECT COALESCE(SUM(precio), 0) FROM compras_decoracion WHERE miembro = ?) <= ?
      ON CONFLICT(miembro, articulo) DO NOTHING`).bind(yo.id, d.id, d.precio, d.precio, yo.id, FICHAS_BIENVENIDA).run()
    const inventario = await coleccion(env, yo.id)
    if (!inventario.propias.includes(d.id)) throw new Rechazo(409, 'Te faltan fichas para esa decoración.')
    return json(inventario)
  }
  if (ruta === '/comunidad/estilos/uso' && req.method === 'POST') return json(await usos(req, env, yo))
  if (ruta === '/comunidad/estilos/pruebas' && req.method === 'GET') return json(await pruebas(env, yo, url))
  if (ruta === '/comunidad/estilos/descartar' && req.method === 'POST') return json(await descartar(req, env, yo))
  if (ruta === '/comunidad/rifa' || ruta.startsWith('/comunidad/rifa/')) return json(await rifa(req, env, ctx, { id: yo.id, clave: yo.clave, nombre: yo.nombre, creador: esCreador(yo) }, ruta))
  if (ruta === '/comunidad/liberar' && (req.method === 'GET' || req.method === 'POST')) {
    if (!esCreador(yo)) throw new Rechazo(403, 'Eso solo lo hace el creador de Sloth.')
    return json(await liberar(env, req.method === 'POST'))
  }

  const p = /^\/comunidad\/p\/([a-z0-9]+)(?:\/(borrar|megusta|comentar|reportar|revisada|conforme))?$/.exec(ruta)
  if (p && req.method === 'GET' && !p[2]) return json(await abrir(env, yo, p[1]))
  if (p && req.method === 'POST') {
    const pub = await env.DB.prepare('SELECT * FROM publicaciones WHERE id = ?').bind(p[1]).first<Guardada>()
    if (!pub || !laVe(pub, yo)) throw new Rechazo(404, 'Esa publicación ya no existe.')
    if (p[2] === 'megusta') return json(await megusta(env, yo, pub))
    if (p[2] === 'comentar') return json(await comentar(env, yo, pub, await cuerpo(req)))
    if (p[2] === 'borrar') return json(await borrar(env, yo, pub))
    if (p[2] === 'reportar') return json(await reportar(env, yo, 'publicaciones', pub, await cuerpo(req)))
    if (p[2] === 'revisada') return json(await revisada(env, yo, 'publicaciones', pub.id))
    if (p[2] === 'conforme') return json(await conforme(env, yo, pub))
    return json(await cambiar(env, yo, pub, await cuerpo(req)))
  }
  const c = /^\/comunidad\/c\/([a-z0-9]+)\/(borrar|megusta|reportar|revisada)$/.exec(ruta)
  if (c && req.method === 'POST') {
    const com = await env.DB.prepare('SELECT * FROM comentarios WHERE id = ?').bind(c[1]).first<ComentarioGuardado>()
    if (!com) throw new Rechazo(404, 'Ese comentario ya no existe.')
    if (c[2] === 'borrar') return json(await borrarComentario(env, yo, com))
    if (c[2] === 'megusta') return json(await megustaComentario(env, yo, com))
    if (c[2] === 'reportar') return json(await reportar(env, yo, 'comentarios', com, await cuerpo(req)))
    return json(await revisada(env, yo, 'comentarios', com.id))
  }
  throw new Rechazo(404, 'No existe')
}

/**
 * Quién pide: el creador, con su llave (`delCreador`), o una clave activa en una computadora que la usa. Quien entra por
 * primera vez queda como miembro, sin nombre: lo pone al publicar o comentar. Las claves de un mismo correo (su cuenta
 * gratis y la de su apoyo) son el mismo miembro.
 */
async function quien(req: Request, env: Env): Promise<Miembro> {
  const ahora = Date.now()
  let clave = CREADOR
  let m: Miembro | null = null
  if (!delCreador(req, env)) {
    clave = (req.headers.get('x-sloth-clave') ?? '').replace(/\s+/g, '').toUpperCase()
    const equipo = req.headers.get('x-sloth-equipo') ?? ''
    let fila: (Pick<Fila, 'estado' | 'pagado_hasta' | 'email'> & { vetada: number }) | undefined
    if (CLAVE.test(clave) && EQUIPO.test(equipo)) {
      // Su permiso y quién es, en un solo viaje a la base: va en cada petición. Quién es no se mira hasta que pasa lo de abajo.
      const [permiso, suyo] = await env.DB.batch([
        env.DB.prepare(
          "SELECT l.estado, l.pagado_hasta, l.email, EXISTS (SELECT 1 FROM licencias v WHERE v.email = l.email AND v.estado = 'vetada') AS vetada FROM licencias l JOIN equipos e ON e.clave = l.clave WHERE l.clave = ? AND e.equipo = ?"
        ).bind(clave, equipo),
        env.DB.prepare(`SELECT m.*, ${insignia(env)} FROM miembros m JOIN licencias l ON l.clave = m.clave WHERE l.email = (SELECT email FROM licencias WHERE clave = ?) ORDER BY m.creado LIMIT 1`).bind(clave)
      ])
      fila = (permiso.results as NonNullable<typeof fila>[])[0]
      m = (suyo.results as Miembro[])[0] ?? null
    }
    if (fila?.vetada) {
      await vigilar(env, fila.email, 'intentó entrar a la comunidad con su cuenta bloqueada', true)
      throw new Rechazo(403, BLOQUEADA)
    }
    if (!fila || !vigencia(fila, ahora).activa) throw new Rechazo(401, 'Para entrar a la comunidad, crea tu cuenta gratis de Sloth.')
    if (!DE_LA_APP.test(equipo)) {
      await vigilar(env, fila.email, 'entró a la comunidad sin la app de Sloth, con un identificador de computadora inventado')
      throw new Rechazo(403, 'Detectamos actividad sospechosa: esto no viene de la app de Sloth. Tu cuenta queda vigilada.')
    }
  }
  // El creador no lleva licencia, y quien entra por primera vez aún no es miembro: por su clave.
  m ??= await env.DB.prepare(`SELECT m.*, ${insignia(env)} FROM miembros m WHERE m.clave = ?`).bind(clave).first<Miembro>()
  if (m) {
    if (ahora - Date.parse(m.visto) > VISTO) {
      // Quien pide está aquí ahora: lo que se arme con él en esta misma petición ya lo dice.
      m.visto = new Date(ahora).toISOString()
      await env.DB.prepare('UPDATE miembros SET visto = ? WHERE id = ?').bind(m.visto, m.id).run()
    }
    return m
  }
  const hoy = new Date(ahora).toISOString()
  await env.DB.prepare('INSERT INTO miembros (id, clave, creado, visto) VALUES (?, ?, ?, ?) ON CONFLICT (clave) DO NOTHING').bind(nuevoId(), clave, hoy, hoy).run()
  return (await env.DB.prepare(`SELECT m.*, ${insignia(env)} FROM miembros m WHERE m.clave = ?`).bind(clave).first<Miembro>())!
}

/**
 * La insignia del miembro `m`, por el correo de su clave: `fundador` si un apoyo suyo entró entre los primeros y se
 * pagó, o si tiene un lugar gratis de por vida (`esFundador`); mientras tenga uno pagado y sin vencer,
 * `grande` si es de `APOYO_GRANDE` o más al mes (o de una vez) en `MONEDA`, o de `APOYO_GRANDE_MXN` en pesos, y si no,
 * `apoya`.
 */
const insignia = (env: Env) => `(SELECT CASE WHEN MAX(${esFundador('li')}) THEN 'fundador'
  WHEN MAX(julianday(li.pagado_hasta) > julianday('now') AND li.plan IN ('mensual', 'unico')
    AND ((li.moneda = '${env.MONEDA.replace(/[^A-Z]/g, '')}' AND li.monto >= ${Number(env.APOYO_GRANDE) || 30})
      OR (li.moneda = 'MXN' AND li.monto >= ${Number(env.APOYO_GRANDE_MXN) || 599}))) THEN 'grande'
  WHEN MAX(julianday(li.pagado_hasta) > julianday('now')) THEN 'apoya' END
  FROM licencias li WHERE li.plan IN (${DE_APOYO}, 'gratis') AND li.modo = 'produccion'
  AND li.email = (SELECT lc.email FROM licencias lc WHERE lc.clave = m.clave)) AS insignia`

const nuevoId = () => letras(12).toLowerCase()
export const urlDe = (env: Env, llave: string) => `${env.ORIGEN}/comunidad/archivo/${llave}`
/** Los adjuntos guardados (JSON), con sus URLs. */
const conUrls = (env: Env, adjuntos: string): AdjuntoComunidad[] =>
  (JSON.parse(adjuntos) as Adjunto[]).map((a) => ({
    ...a,
    url: urlDe(env, a.llave),
    ...(a.poster ? { posterUrl: urlDe(env, a.poster) } : {}),
    ...(a.previa ? { previaUrl: urlDe(env, a.previa) } : {}),
    ...(a.glb ? { glbUrl: urlDe(env, a.glb) } : {})
  }))
const autor = (env: Env, m: Pick<Miembro, 'id' | 'nombre' | 'foto' | 'clave' | 'insignia' | 'visto' | 'estado' | 'tema'>): Autor => ({
  id: m.id,
  nombre: m.nombre,
  presencia: presenciaDe(m),
  ...(temaGuardado(m.tema)?.nombre ? { estilo: temaGuardado(m.tema)!.nombre } : {}),
  ...(m.foto ? { foto: urlDe(env, m.foto) } : {}),
  ...(m.clave === CREADOR ? { creador: true } : m.insignia ? { insignia: m.insignia } : {})
})
export const esCreador = (m: Miembro) => m.clave === CREADOR
/** Lo más que mide lo que alguien cuenta de sí en su perfil. */
export const BIO = BIO_PERFIL

/**
 * Las insignias del perfil de `m`, de más a menos. Es el único sitio que decide quién lleva cuál: hoy, las que ya
 * existían (el creador, y `insignia`: Fundador, Donador PRO o Apoya). Las reglas nuevas van aquí.
 */
export function insigniasDe(m: Pick<Miembro, 'clave' | 'insignia'>): InsigniaPerfil[] {
  if (m.clave === CREADOR) return [{ id: 'creador', nombre: 'Creador', descripcion: 'Hizo Sloth.', icono: 'escudo', color: 'ambar' }]
  if (m.insignia === 'fundador') return [{ id: 'fundador', nombre: 'Fundador', descripcion: 'De las primeras personas que apoyaron a Sloth.', icono: 'corona', color: 'fundador' }]
  if (m.insignia === 'grande') return [{ id: 'grande', nombre: 'Donador PRO', descripcion: 'Apoya a Sloth con un apoyo grande.', icono: 'estrella', color: 'oro' }]
  if (m.insignia === 'apoya') return [{ id: 'apoya', nombre: 'Apoya', descripcion: 'Apoya a Sloth.', icono: 'regalo', color: 'verde' }]
  return []
}

/** Lo que se ve de alguien en su perfil: además de quién es, su banner, lo que cuenta de sí, sus redes y sus insignias. */
const enPerfil = (env: Env, m: Miembro): Autor => ({
  ...autor(env, m),
  ...(m.banner ? { banner: urlDe(env, m.banner) } : {}),
  ...(m.foto && m.foto_animada ? { fotoAnimada: urlDe(env, m.foto_animada) } : {}),
  ...(m.banner && m.banner_animado ? { bannerAnimado: urlDe(env, m.banner_animado) } : {}),
  ...(temaGuardado(m.tema) ? { tema: temaGuardado(m.tema)! } : {}),
  bio: m.bio ?? '',
  redes: redesGuardadas(m.redes),
  insignias: insigniasDe(m)
})

/** El tema de un miembro como se guardó, y solo lo que sigue valiendo (`temaValido`). */
export function temaGuardado(guardado: string | null | undefined): TemaPerfil | null {
  try {
    return temaValido(JSON.parse(guardado || 'null'))
  } catch {
    return null
  }
}

/** El GIF que acompaña a una foto o un banner: su llave si es un GIF de la comunidad; si no, ninguno. */
const GIF = /\.gif$/
export const animadaDe = (valor: unknown): string | null => (typeof valor === 'string' && LLAVE.test(valor) && GIF.test(valor) ? valor : null)

/** Lo que alguien cuenta de sí, limpio: recortado y sin más de dos saltos de línea seguidos. */
export const bioDe = (valor: unknown) => texto(valor, BIO * 2).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').slice(0, BIO).trim()
/** Quien apoya a Sloth ahora (su insignia: un apoyo pagado y sin vencer, o su lugar de por vida), y el creador. */
export const apoya = (m: Miembro) => esCreador(m) || !!m.insignia
/** Lo que oye quien quiere instalar un estilo sin apoyar: la app lo cambia por la invitación a apoyar. */
export const SOLO_APOYO = 'Instalar los estilos de la comunidad es para quienes apoyan a Sloth. Apoya y instala los que quieras.'
/** Lo mismo, de un modelo 3D. */
export const SOLO_APOYO_MODELO = 'Los modelos 3D de la comunidad son para quienes apoyan a Sloth. Apoya y usa los que quieras.'
/** Quién pide una consulta. */
export interface Quien {
  id: string
  creador: boolean
}
/**
 * Lo reportado por `OCULTAR` personas, y un estilo sin aprobar (sin una versión a la vista), solo lo ven quien lo
 * escribió y el creador.
 */
const laVe = (x: { autor: string; reportes: number; aprobada?: number; publica?: string | null }, yo: Miembro) =>
  (x.reportes < OCULTAR && (x.aprobada !== 0 || !!x.publica)) || x.autor === yo.id || esCreador(yo)

/**
 * Un aviso para `para` de lo que hizo `de`. Nadie se avisa a sí mismo. Con `unaVez`, no se repite (quitar y volver a
 * dar me gusta no avisa dos veces).
 */
function aviso(env: Env, para: string, de: Miembro, tipo: AvisoComunidad['tipo'], publicacion: string, extra: { comentario?: string; texto?: string; unaVez?: boolean } = {}): D1PreparedStatement[] {
  if (para === de.id) return []
  const valores = [nuevoId(), para, de.id, tipo, publicacion, extra.comentario ?? null, extra.texto ?? '', new Date().toISOString()]
  if (!extra.unaVez) return [env.DB.prepare('INSERT INTO avisos (id, para, de, tipo, publicacion, comentario, texto, creado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(...valores)]
  return [
    env.DB.prepare(
      'INSERT INTO avisos (id, para, de, tipo, publicacion, comentario, texto, creado) SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM avisos WHERE para = ? AND de = ? AND tipo = ? AND publicacion = ? AND comentario IS ?)'
    ).bind(...valores, para, de.id, tipo, publicacion, extra.comentario ?? null)
  ]
}

/**
 * La consulta de una página del feed. `orden`: `actividad` (las fijadas y luego lo último comentado), `recientes` (lo
 * último publicado, sin fijadas arriba) o `sin-contestar`, solo del creador: donde la última palabra (el último
 * comentario o, sin comentarios, la publicación) no es suya, por actividad. `antes` es la `actividad` (o la `creada`,
 * en `recientes`) de la última que ya tienes.
 */
export function consultaFeed(yo: Quien, p: { categoria: string; antes: string; orden: string; /** Solo lo de este miembro (su perfil). */ autor?: string }): { sql: string; valores: (string | number)[] } {
  const orden = (ORDENES as readonly string[]).includes(p.orden) ? (p.orden as OrdenComunidad) : p.orden ? null : 'actividad'
  if (!orden) throw new Rechazo(400, 'Ese orden no existe.')
  if (orden === 'sin-contestar' && !yo.creador) throw new Rechazo(403, 'Eso solo lo ve el creador de Sloth.')
  const donde: string[] = []
  const valores: (string | number)[] = []
  if (p.categoria) {
    if (!CATEGORIAS.includes(p.categoria as CategoriaComunidad)) throw new Rechazo(400, 'Esa sección no existe.')
    donde.push('categoria = ?')
    valores.push(p.categoria)
    // En «Todo», los modelos 3D no: son un catálogo, y una biblioteca compartida de golpe taparía lo demás. Lo que falta
    // contestar sí sale, de donde sea.
  } else if (orden !== 'sin-contestar') donde.push("categoria != 'modelos'")
  if (p.autor) donde.push('autor = ?'), valores.push(p.autor)
  if (!yo.creador) donde.push(`((reportes < ? AND ${aLaVista()}) OR autor = ?)`), valores.push(OCULTAR, yo.id)
  if (orden === 'sin-contestar')
    donde.push('COALESCE((SELECT c.autor FROM comentarios c WHERE c.publicacion = publicaciones.id ORDER BY c.creada DESC LIMIT 1), autor) != ?'), valores.push(yo.id)
  const columna = orden === 'recientes' ? 'creada' : 'actividad'
  // En `actividad`, las fijadas van solo en la primera página; las siguientes siguen por actividad.
  const fijadas = orden === 'actividad'
  if (p.antes) donde.push(`${fijadas ? 'fijada = 0 AND ' : ''}${columna} < ?`), valores.push(p.antes)
  const sql = `SELECT * FROM publicaciones${donde.length ? ` WHERE ${donde.join(' AND ')}` : ''} ORDER BY ${fijadas && !p.antes ? 'fijada DESC, ' : ''}${columna} DESC LIMIT ${PAGINA + 1}`
  return { sql, valores }
}

/** `col` en minúsculas y sin acentos, en SQL: así «robotica» encuentra «Robótica». */
export const sinAcentos = (col: string) =>
  [
    ...[...'áàâäãÁÀÂÄÃ'].map((c) => [c, 'a']),
    ...[...'éèêëÉÈÊË'].map((c) => [c, 'e']),
    ...[...'íìîïÍÌÎÏ'].map((c) => [c, 'i']),
    ...[...'óòôöõÓÒÔÖÕ'].map((c) => [c, 'o']),
    ...[...'úùûüÚÙÛÜ'].map((c) => [c, 'u']),
    ['ç', 'c'],
    ['Ç', 'c'],
    ['Ñ', 'ñ']
  ].reduce((e, [de, a]) => `REPLACE(${e}, '${de}', '${a}')`, `LOWER(${col})`)
/** Lo que se escribe en el buscador, como lo compara `sinAcentos`: sus palabras, sin acentos y en minúsculas. */
export const palabrasDe = (q: string) =>
  q
    .toLowerCase()
    .normalize('NFD')
    // Fuera los acentos y la diéresis; la tilde de la ñ (U+0303) se queda.
    .replace(/[\u0300-\u0302\u0304-\u036f]/g, '')
    .normalize('NFC')
    // La ã y la õ (portugués) llevan la misma marca que la ñ: van aparte.
    .replace(/ã/g, 'a')
    .replace(/õ/g, 'o')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .slice(0, 6)
/** Lo que más sale en una búsqueda. */
const RESULTADOS = 20

/**
 * La consulta del buscador: las publicaciones donde está cada palabra (en el título, el texto o algún comentario), lo
 * que `yo` puede ver; primero las que la tienen en el título y luego por actividad. Sin palabras, ninguna (`sql` vacío).
 */
export function consultaBuscar(yo: Quien, q: string): { sql: string; valores: (string | number)[] } {
  const palabras = palabrasDe(q)
  if (!palabras.length) return { sql: '', valores: [] }
  const valores: (string | number)[] = []
  // Las palabras solo llevan letras y números (`palabrasDe`): ni `%` ni `_` llegan al LIKE.
  const comoTexto = (p: string) => `%${p}%`
  // Un comentario oculto (reportado por `OCULTAR`) no cuenta, salvo el tuyo o para el creador: así no se adivina su texto.
  const comentarioVisible = yo.creador ? '' : ' AND (reportes < ? OR autor = ?)'
  // Cada palabra, en su tabla unida (`e0`, `e1`…): las publicaciones que la tienen en el título (`t` = 1), en el texto
  // o en un comentario. No va como `id IN (SELECT …)` dentro de la condición: D1 no acepta más de 100 niveles entre una
  // expresión y las de sus subconsultas, `sinAcentos` ya lleva la mitad y así el buscador fallaba siempre. Unida, cada
  // una cuenta por separado, y lo de afuera (qué ve `yo`, el orden) se queda sin `sinAcentos`.
  const encontradas = palabras.map((p, i) => {
    valores.push(comoTexto(p), comoTexto(p), comoTexto(p), comoTexto(p), ...(yo.creador ? [] : [OCULTAR, yo.id]))
    return `JOIN (SELECT id, MAX(t) AS t FROM (SELECT id, ${sinAcentos('titulo')} LIKE ? AS t FROM publicaciones WHERE ${sinAcentos('titulo')} LIKE ? OR ${sinAcentos('texto')} LIKE ? UNION ALL SELECT publicacion, 0 FROM comentarios WHERE ${sinAcentos('texto')} LIKE ?${comentarioVisible}) GROUP BY id) e${i} ON e${i}.id = p.id`
  })
  const donde: string[] = []
  if (!yo.creador) donde.push(`((p.reportes < ? AND ${aLaVista('p.')}) OR p.autor = ?)`), valores.push(OCULTAR, yo.id)
  const enTitulo = palabras.map((_, i) => `e${i}.t`).join(' AND ')
  return {
    sql: `SELECT p.* FROM publicaciones p ${encontradas.join(' ')}${donde.length ? ` WHERE ${donde.join(' AND ')}` : ''} ORDER BY (${enTitulo}) DESC, p.actividad DESC LIMIT ${RESULTADOS}`,
    valores
  }
}

/** Lo que más trae el índice del buscador. */
const EN_INDICE = 2000

/**
 * El índice del buscador de la app: de cada publicación que `yo` puede ver (las `EN_INDICE` más activas), su título, el
 * principio del texto, la sección, el nombre de quien la escribió y sus fechas. Con él, la app encuentra al instante lo
 * que está en un título; lo demás (el texto entero, los comentarios) lo busca `consultaBuscar`.
 */
export function consultaIndice(yo: Quien): { sql: string; valores: (string | number)[] } {
  const donde = yo.creador ? [] : [`((p.reportes < ? AND ${aLaVista('p.')}) OR p.autor = ?)`]
  return {
    sql: `SELECT p.id, p.titulo, substr(p.texto, 1, 300) AS texto, p.categoria, p.creada, p.actividad, COALESCE(m.nombre, '') AS autor FROM publicaciones p LEFT JOIN miembros m ON m.id = p.autor${donde.length ? ` WHERE ${donde.join(' AND ')}` : ''} ORDER BY p.actividad DESC LIMIT ${EN_INDICE}`,
    valores: yo.creador ? [] : [OCULTAR, yo.id]
  }
}

/** La página del feed, con quién eres y los números de la comunidad. */
async function feed(env: Env, yo: Miembro, url: URL): Promise<FeedComunidad> {
  const { sql, valores } = consultaFeed(
    { id: yo.id, creador: esCreador(yo) },
    { categoria: url.searchParams.get('categoria') ?? '', antes: url.searchParams.get('antes') ?? '', orden: url.searchParams.get('orden') ?? '' }
  )
  const ahora = Date.now()
  const [[pubs, cuentas], numeros, metas] = await Promise.all([
    env.DB.batch([
      env.DB.prepare(sql).bind(...valores),
      env.DB.prepare(
        `SELECT
          (SELECT COUNT(*) FROM publicaciones WHERE autor = ?) AS publicaciones,
          (SELECT COUNT(*) FROM comentarios WHERE autor = ?) AS comentarios,
          (SELECT COUNT(*) FROM avisos WHERE para = ? AND leido = 0) AS avisos`
      ).bind(yo.id, yo.id, yo.id)
    ]),
    // Los miembros y activos de hoy recorren `licencias` y `equipos` enteras.
    guardado(env, 'comunidad', async () =>
      (await env.DB.prepare(
        `SELECT
          (SELECT COUNT(*) FROM licencias WHERE estado IN ('authorized', 'gratis') OR pagado_hasta > ?) AS miembros,
          (SELECT COUNT(DISTINCT clave) FROM equipos WHERE visto > ?) AS activos`
      )
        .bind(new Date(ahora).toISOString(), new Date(ahora - DIA).toISOString())
        .first<{ miembros: number; activos: number }>())!
    ),
    roadmap(env, yo)
  ])
  const filas = pubs.results as unknown as Guardada[]
  const n = cuentas.results[0] as { publicaciones: number; comentarios: number; avisos: number }
  return {
    yo: { ...enPerfil(env, yo), desde: yo.creado, estado: estadoDe(yo), creditos: !!yo.creditos, apoya: apoya(yo), publicaciones: n.publicaciones, comentarios: n.comentarios },
    miembros: numeros.miembros,
    activos: numeros.activos,
    avisos: n.avisos,
    roadmap: metas,
    publicaciones: await armar(env, yo, filas.slice(0, PAGINA)),
    mas: filas.length > PAGINA
  }
}

/** Las publicaciones como las ve `yo`: con su autor, si le gustan y las caras de los últimos que comentaron. */
/** La guía de un estilo ya guardado, como se guardaría hoy (`adjuntosDe`). Sin guía, nada. */
function alDia(guia: unknown, prueba: unknown): { guia?: GuiaEstilo } {
  const g = guiaConSuPrueba(guiaDe(guia), pruebaDe(prueba))
  return g ? { guia: g } : {}
}

/**
 * Las publicaciones como las ve `yo`. De un estilo, a su autor y al creador les dice lo que le falta (`incompleto`). La
 * evidencia de su prueba (el resumen del hilo donde se hizo su video) solo va al abrirla (`entera`), y solo a ellos dos.
 * De uno con otro paquete en revisión, los demás ven lo que ya estaba a la vista (`publica`); su autor y el creador, lo
 * nuevo, y que la comunidad aún ve lo de antes (`publicaAun`).
 */
export async function armar(env: Env, yo: Miembro, filas: Guardada[], entera = false): Promise<PublicacionComunidad[]> {
  if (!filas.length) return []
  // D1 acepta hasta 100 valores por consulta: la tienda arma hasta 300 de una vez, así que van de 90 en 90.
  const partes: string[][] = []
  for (let i = 0; i < filas.length; i += 90) partes.push(filas.slice(i, i + 90).map((f) => f.id))
  const leidas = await env.DB.batch(
    partes.flatMap((ids) => {
      const marcas = ids.map(() => '?').join(', ')
      return [
        env.DB.prepare(`SELECT publicacion FROM likes WHERE miembro = ? AND publicacion IN (${marcas})`).bind(yo.id, ...ids),
        env.DB.prepare(
          `SELECT publicacion, autor FROM (
            SELECT publicacion, autor, ROW_NUMBER() OVER (PARTITION BY publicacion ORDER BY MAX(creada) DESC) AS n
            FROM comentarios WHERE publicacion IN (${marcas}) GROUP BY publicacion, autor
          ) WHERE n <= 5 ORDER BY publicacion, n`
        ).bind(...ids)
      ]
    })
  )
  const caras = leidas.filter((_, i) => i % 2).flatMap((r) => r.results as { publicacion: string; autor: string }[])
  const autores = await miembros(env, [...filas.map((f) => f.autor), ...caras.map((c) => c.autor)])
  const leGustan = new Set(leidas.filter((_, i) => !(i % 2)).flatMap((r) => (r.results as { publicacion: string }[]).map((g) => g.publicacion)))
  return filas.map((g) => {
    const suya = g.autor === yo.id || esCreador(yo)
    const publica = !g.aprobada ? publicaDe(g) : undefined
    const f = publica && !suya ? { ...g, ...publica } : g
    // Lo guardado antes de que Sloth arreglara esto sola sale ya arreglado: los acentos, y la guía con lo de su prueba.
    const adjuntos = conUrls(env, f.adjuntos).map((a) => (a.tipo === 'estilo' ? { ...a, ...(a.nombre ? { nombre: acentosBien(a.nombre) } : {}), ...alDia(a.guia, a.prueba) } : a))
    const falta = f.categoria === 'estilos' && suya ? faltaEnEstilo(adjuntos, f.texto) : []
    return {
    id: f.id,
    autor: autores.get(f.autor) ?? { id: f.autor, nombre: '' },
    categoria: f.categoria,
    titulo: acentosBien(f.titulo),
    texto: acentosBien(f.texto),
    adjuntos: entera && suya ? adjuntos : adjuntos.map((a) => (a.prueba ? { ...a, prueba: { ...a.prueba, hilo: undefined, evidencia: undefined } } : a)),
    fijada: !!f.fijada,
    ...(f.estado ? { estado: f.estado } : {}),
    creada: f.creada,
    ...(f.editada ? { editada: f.editada } : {}),
    actividad: f.actividad,
    likes: f.likes,
    megusta: leGustan.has(f.id),
    comentarios: f.comentarios,
    ...(f.ultimo_comentario ? { ultimoComentario: f.ultimo_comentario } : {}),
    comentaron: caras.filter((c) => c.publicacion === f.id).flatMap((c) => autores.get(c.autor) ?? []),
    ...(esCreador(yo) && f.reportes ? { reportes: f.reportes } : {}),
    ...(!f.aprobada ? { porAprobar: true as const } : {}),
    ...(f.aprobada === PREAPROBADA ? { preaprobada: true as const } : {}),
    ...(publica && suya ? { publicaAun: true as const } : {}),
    ...(falta.length ? { incompleto: falta } : {})
    }
  })
}

export async function miembros(env: Env, ids: string[]): Promise<Map<string, Autor>> {
  const unicos = [...new Set(ids)]
  const mapa = new Map<string, Autor>()
  // D1 acepta hasta 100 valores por consulta.
  for (let i = 0; i < unicos.length; i += 90) {
    const parte = unicos.slice(i, i + 90)
    const { results } = await env.DB.prepare(`SELECT m.id, m.clave, m.nombre, m.foto, m.visto, m.estado, m.tema, ${insignia(env)} FROM miembros m WHERE m.id IN (${parte.map(() => '?').join(', ')})`).bind(...parte).all<Miembro>()
    for (const m of results) mapa.set(m.id, autor(env, m))
  }
  return mapa
}

/** Las redes de un miembro como se guardaron, y solo las que siguen valiendo (`redesValidas`). */
export function redesGuardadas(guardadas: string | null | undefined): RedesPerfil {
  try {
    return redesValidas(JSON.parse(guardadas || '{}'))
  } catch {
    return {}
  }
}

/** Las redes que manda «Mi perfil», como se guardan: JSON con la URL de cada una, o `null` sin ninguna. */
export function redesDe(valor: unknown): string | null {
  const { redes, mala } = normalizarRedes(valor)
  if (mala) throw new Rechazo(400, `Ese no es un perfil de ${NOMBRE_RED[mala]}. Escribe solo tu @usuario, sin enlaces.`)
  return Object.keys(redes).length ? JSON.stringify(redes) : null
}

/**
 * Las dos consultas del perfil de `autor`, como lo ve `yo`: una página de sus publicaciones (`consultaFeed`, lo más
 * nuevo primero) y sus números. Los números son de lo que `yo` puede ver: lo oculto o sin aprobar no se delata ni contándolo.
 */
export function consultaPerfil(yo: Quien, autor: string, antes: string) {
  const pagina = consultaFeed(yo, { categoria: '', antes, orden: 'recientes', autor })
  const todas = consultaFeed(yo, { categoria: '', antes: '', orden: 'recientes', autor })
  return {
    pagina,
    cuentas: {
      // Sus estilos son los que están en la tienda: aprobados y a la vista. Cuántos son es público (`cerrada` en `tienda.ts`).
      sql: `SELECT (SELECT COUNT(*) FROM (${todas.sql.replace(/ ORDER BY .*$/, '')})) AS publicaciones, (SELECT COUNT(*) FROM comentarios WHERE autor = ?${yo.creador ? '' : ' AND (reportes < ? OR autor = ?)'}) AS comentarios, (SELECT COUNT(*) FROM publicaciones WHERE autor = ? AND categoria = 'estilos' AND ${aLaVista()} AND reportes < ?) AS estilos`,
      valores: [...todas.valores, autor, ...(yo.creador ? [] : [OCULTAR, yo.id]), autor, OCULTAR]
    }
  }
}

/** El perfil público de un miembro: lo que todos ven de él, y sus publicaciones que `yo` puede ver. */
async function perfilDe(env: Env, yo: Miembro, id: string, antes: string): Promise<PerfilComunidad> {
  const m = await env.DB.prepare(`SELECT m.*, ${insignia(env)} FROM miembros m WHERE m.id = ?`).bind(id).first<Miembro>()
  if (!m) throw new Rechazo(404, 'Ese miembro ya no está en la comunidad.')
  const { pagina, cuentas } = consultaPerfil({ id: yo.id, creador: esCreador(yo) }, id, antes)
  const [pubs, numeros] = await env.DB.batch([env.DB.prepare(pagina.sql).bind(...pagina.valores), env.DB.prepare(cuentas.sql).bind(...cuentas.valores)])
  const filas = pubs.results as unknown as Guardada[]
  const n = numeros.results[0] as { publicaciones: number; comentarios: number; estilos: number }
  return {
    miembro: { ...enPerfil(env, m), desde: m.creado, publicaciones: n.publicaciones, comentarios: n.comentarios, estilos: n.estilos },
    publicaciones: await armar(env, yo, filas.slice(0, PAGINA)),
    mas: filas.length > PAGINA
  }
}

/** Una publicación, con sus comentarios (del más viejo al más nuevo; las respuestas dicen a cuál responden). */
async function abrir(env: Env, yo: Miembro, id: string): Promise<{ publicacion: PublicacionComunidad; comentarios: ComentarioComunidad[] }> {
  const f = await env.DB.prepare('SELECT * FROM publicaciones WHERE id = ?').bind(id).first<Guardada>()
  if (!f || !laVe(f, yo)) throw new Rechazo(404, 'Esa publicación ya no existe.')
  const [todos, gustan] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM comentarios WHERE publicacion = ? ORDER BY creada LIMIT ${MAX_COMENTARIOS}`).bind(id),
    env.DB.prepare('SELECT l.comentario FROM likes_comentarios l JOIN comentarios c ON c.id = l.comentario WHERE c.publicacion = ? AND l.miembro = ?').bind(id, yo.id)
  ])
  const comentarios = (todos.results as unknown as ComentarioGuardado[]).filter((c) => laVe(c, yo))
  const leGustan = new Set((gustan.results as { comentario: string }[]).map((g) => g.comentario))
  const [autores, [publicacion]] = await Promise.all([miembros(env, comentarios.map((c) => c.autor)), armar(env, yo, [f], true)])
  return {
    publicacion,
    comentarios: comentarios
      // Las respuestas a un comentario que ya no se ve, tampoco.
      .filter((c) => !c.responde || comentarios.some((x) => x.id === c.responde))
      .map((c) => comentarioComo(env, yo, c, autores.get(c.autor), leGustan.has(c.id)))
  }
}

function comentarioComo(env: Env, yo: Miembro, c: ComentarioGuardado, a: Autor | undefined, megusta: boolean): ComentarioComunidad {
  return {
    id: c.id,
    autor: a ?? { id: c.autor, nombre: '' },
    texto: c.texto,
    creada: c.creada,
    ...(c.responde ? { responde: c.responde } : {}),
    ...(c.adjuntos !== '[]' ? { adjuntos: conUrls(env, c.adjuntos) } : {}),
    likes: c.likes,
    megusta,
    ...(esCreador(yo) && c.reportes ? { reportes: c.reportes } : {})
  }
}

/** Lo que se escribe, ya limpio y recortado, y con sus acentos bien si llegaron rotos (`shared/acentos.ts`). */
function texto(valor: unknown, max: number): string {
  return acentosBien(String(valor ?? '')).replace(/\r\n/g, '\n').trim().slice(0, max)
}

function categoriaDe(valor: unknown, yo: Miembro): CategoriaComunidad {
  const c = String(valor ?? '') as CategoriaComunidad
  if (!CATEGORIAS.includes(c)) throw new Rechazo(400, 'Elige en qué sección va.')
  if (c === 'anuncios' && !esCreador(yo)) throw new Rechazo(403, 'En Anuncios solo publica el creador de Sloth.')
  return c
}

/**
 * La ficha de un modelo 3D (`Ficha3DComunidad`), limpia y recortada: lo que se ve de él sin bajar su paquete. Sin su id
 * ni lo que es, no es una ficha.
 */
export function fichaDe(valor: unknown): Ficha3DComunidad | undefined {
  if (!valor || typeof valor !== 'object') return
  const f = valor as Record<string, unknown>
  const lista = (v: unknown, n: number) => (Array.isArray(v) ? v.map((x) => texto(x, 80)).filter(Boolean).slice(0, n) : [])
  const id = String(f.id ?? '')
  const descripcion = texto(f.descripcion, 600)
  if (!ID_MODELO.test(id) || id.length > 60 || !descripcion) return
  const resumen = texto(f.resumen, 60)
  const categoria = texto(f.categoria, 40)
  return {
    id,
    ...(resumen ? { resumen } : {}),
    ...(categoria ? { categoria } : {}),
    descripcion,
    hace: lista(f.hace, 20),
    etiquetas: lista(f.etiquetas, 40),
    exporta: lista(f.exporta, 20).filter((n) => /^\w+$/.test(n)),
    ...(Array.isArray(f.usa) ? { usa: lista(f.usa, 20).filter((u) => ID_MODELO.test(u)) } : {}),
    ...(f.vuelta === true ? { vuelta: true } : {})
  }
}

/** Los adjuntos que se pueden guardar: archivos de la comunidad, a lo más 10, un solo video, un solo estilo y un solo modelo 3D. */
export function adjuntosDe(valor: unknown): Adjunto[] {
  if (!Array.isArray(valor)) return []
  const lista = valor.flatMap((a): Adjunto[] => {
    if (!a || typeof a !== 'object') return []
    const { tipo, llave, poster, previa, vertical, nombre, de, guia, prueba, modelo, glb } = a as Record<string, unknown>
    if ((tipo !== 'imagen' && tipo !== 'video' && tipo !== 'estilo' && tipo !== 'modelo') || typeof llave !== 'string' || !LLAVE.test(llave)) return []
    // El hilo de una prueba no es un adjunto: va dentro de la prueba de su estilo.
    if ((tipo === 'imagen') !== IMAGEN.test(llave) || (tipo === 'estilo') !== ESTILO.test(llave) || (tipo === 'modelo') !== MODELO.test(llave) || HILO.test(llave)) return []
    if (tipo === 'modelo') {
      const ficha = fichaDe(modelo)
      const conGlb = typeof glb === 'string' && LLAVE.test(glb) && GLB.test(glb)
      return ficha ? [{ tipo, llave, nombre: texto(nombre, 80) || ficha.id, modelo: ficha, ...(conGlb ? { glb } : {}) }] : []
    }
    if (tipo === 'estilo') {
      const p = pruebaDe(prueba)
      // Lo que su prueba demuestra va en su guía: no se le devuelve a su autor para que lo marque.
      const g = guiaConSuPrueba(guiaDe(guia), p)
      return [{ tipo, llave, nombre: texto(nombre, 80) || 'Estilo', ...(typeof de === 'string' && ID.test(de) ? { de } : {}), ...(g ? { guia: g } : {}), ...(p ? { prueba: p } : {}) }]
    }
    return [
      {
        tipo,
        llave,
        ...(tipo === 'video' && typeof poster === 'string' && LLAVE.test(poster) && IMAGEN.test(poster) ? { poster } : {}),
        // El adelanto del video de un estilo, para el muro de la tienda: otro MP4.
        ...(tipo === 'video' && typeof previa === 'string' && LLAVE.test(previa) && /\.mp4$/.test(previa) ? { previa } : {}),
        ...(tipo === 'video' && typeof vertical === 'boolean' ? { vertical } : {})
      }
    ]
  })
  const video = lista.findIndex((a) => a.tipo === 'video')
  const estilo = lista.findIndex((a) => a.tipo === 'estilo')
  const modelo = lista.findIndex((a) => a.tipo === 'modelo')
  return lista.filter((a, i) => a.tipo === 'imagen' || i === video || i === estilo || i === modelo).slice(0, 10)
}

/**
 * Un estilo va en Estilos, y en Estilos va siempre uno, con lo que lleva todo estilo de la comunidad (`shared/guia.ts`,
 * igual para todos): lo que hace (`texto`), su guía de uso completa, un video entero hecho con él y la prueba de con qué
 * agente se hizo, cuánto costó y cuánto tardó. Los que ya estaban sin eso dejaron de verse (migración 0033) hasta que su
 * autor los complete.
 */
export function estiloEnSuSitio(categoria: CategoriaComunidad, adjuntos: Adjunto[], cuerpoTexto: string) {
  const estilo = adjuntos.find((a) => a.tipo === 'estilo')
  // Un modelo 3D va en Modelos 3D, con su foto (la vista de su biblioteca), y en Modelos 3D va siempre uno.
  const modelo = adjuntos.find((a) => a.tipo === 'modelo')
  if (categoria === 'modelos') {
    if (estilo) throw new Rechazo(400, 'Un estilo se comparte en la sección Estilos.')
    if (!modelo) throw new Rechazo(400, 'En Modelos 3D se comparte un modelo: usa «Compartir» en su ficha, en Modelos 3D.')
    if (!adjuntos.some((a) => a.tipo === 'imagen')) throw new Rechazo(400, 'Al modelo le falta su foto: vuelve a compartirlo desde su ficha, en Modelos 3D.')
    return
  }
  if (modelo) throw new Rechazo(400, 'Un modelo 3D se comparte en la sección Modelos 3D.')
  if (categoria !== 'estilos') {
    if (estilo) throw new Rechazo(400, 'Un estilo se comparte en la sección Estilos.')
    return
  }
  if (!estilo) throw new Rechazo(400, 'En Estilos se comparte un estilo: elígelo con «Estilo», o usa «Compartir» en su card.')
  const falta = faltaEnEstilo(adjuntos, cuerpoTexto)
  if (falta.length) throw new Rechazo(400, `Para compartir un estilo falta: ${falta.join('; ')}. Se llena con «Compartir» en su card; si tu Sloth no te lo pide, actualízala.`)
}

/**
 * Si a ese autor hay que decirle cómo poner su Binance ID (`shared/fondo.ts`): no lo ha puesto, no es el creador y no se
 * le ha dicho ya en ninguna publicación suya. Da una fila si sí. Lleva el autor y cómo empieza el aviso (`AVISO_BINANCE`).
 * Sin `LIKE`: D1 no acepta un patrón de más de 50 bytes («LIKE or GLOB pattern too complex»), y SQLite en las pruebas sí.
 */
export const FALTA_BINANCE = `SELECT 1 FROM miembros m WHERE m.id = ?1 AND m.binance IS NULL AND m.clave != 'admin'
  AND NOT EXISTS (SELECT 1 FROM comentarios c JOIN publicaciones p ON p.id = c.publicacion WHERE p.autor = ?1 AND substr(c.texto, 1, length(?2)) = ?2)`

/** El paquete de una publicación: su estilo o su modelo 3D. */
const llaveDelPaquete = (adjuntos: string) => (JSON.parse(adjuntos) as Adjunto[]).find((a) => a.tipo === 'estilo' || a.tipo === 'modelo')?.llave

/** Un aviso al creador: hay un estilo (o un modelo 3D, con `texto` «modelo») que aprobar. */
const porAprobar = (env: Env, de: Miembro, publicacion: string, categoria: CategoriaComunidad) =>
  env.DB.prepare("INSERT INTO avisos (id, para, de, tipo, publicacion, texto, creado) SELECT ?, id, ?, 'estilo', ?, ?, ? FROM miembros WHERE clave = ? AND id != ?").bind(
    nuevoId(),
    de.id,
    publicacion,
    categoria === 'modelos' ? 'modelo' : '',
    new Date().toISOString(),
    CREADOR,
    de.id
  )

/** Las imágenes de un comentario: archivos de la comunidad, sin video y a lo más `FOTOS_COMENTARIO`. */
export const fotosDeComentario = (valor: unknown): Adjunto[] => adjuntosDe(valor).filter((a) => a.tipo === 'imagen').slice(0, FOTOS_COMENTARIO)

/** Sin nombre no se publica ni se comenta: así nadie es «alguien». */
function sinNombre(yo: Miembro) {
  if (!yo.nombre) throw new Rechazo(400, 'Antes, dinos cómo te llamas: así te ven los demás.')
}

async function publicar(env: Env, yo: Miembro, c: Record<string, unknown>): Promise<PublicacionComunidad> {
  sinNombre(yo)
  const categoria = categoriaDe(c.categoria, yo)
  const titulo = texto(c.titulo, 140)
  const cuerpoTexto = texto(c.texto, 20_000)
  const adjuntos = adjuntosDe(c.adjuntos)
  if (!titulo && !cuerpoTexto && !adjuntos.length) throw new Rechazo(400, 'Escribe algo o agrega una imagen.')
  estiloEnSuSitio(categoria, adjuntos, cuerpoTexto)
  await soloSuyos(env, yo, llavesDe(JSON.stringify(adjuntos)))
  if (!esCreador(yo) && !(await conCupo(env, yo, 'publicaciones')))
    throw new Rechazo(429, `Ya publicaste ${AL_DIA.publicaciones} veces hoy. Mañana sigues.`)
  const ahora = new Date().toISOString()
  // Un estilo o un modelo 3D de alguien más espera a que el creador lo apruebe.
  const aprobada = conPaquete(categoria) && !esCreador(yo) ? 0 : 1
  const f: Guardada = { id: nuevoId(), autor: yo.id, categoria, titulo, texto: cuerpoTexto, adjuntos: JSON.stringify(adjuntos), fijada: 0, estado: null, creada: ahora, editada: null, actividad: ahora, comentarios: 0, likes: 0, reportes: 0, ultimo_comentario: null, aprobada }
  await env.DB.batch([
    env.DB.prepare('INSERT INTO publicaciones (id, autor, categoria, titulo, texto, adjuntos, creada, actividad, aprobada) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').bind(
      f.id,
      f.autor,
      f.categoria,
      f.titulo,
      f.texto,
      f.adjuntos,
      f.creada,
      f.actividad,
      f.aprobada
    ),
    ...(aprobada ? [] : [porAprobar(env, yo, f.id, categoria)]),
    // Un anuncio les llega a todos.
    ...(categoria === 'anuncios'
      ? [
          env.DB.prepare("INSERT INTO avisos (id, para, de, tipo, publicacion, creado) SELECT lower(hex(randomblob(6))), id, ?, 'anuncio', ?, ? FROM miembros WHERE id != ?").bind(
            yo.id,
            f.id,
            ahora,
            yo.id
          )
        ]
      : [])
  ])
  if (categoria === 'modelos') await olvidar(env, MODELOS_GUARDADOS)
  return (await armar(env, yo, [f]))[0]
}

/**
 * Quien la escribió cambia lo suyo; el creador, además, la fija, dice cómo va una mejora (y se le avisa a quien la pidió) y
 * aprueba o pre-aprueba un estilo (`aprobada: 2`: lo arregló él, y su autor dice si así está bien). Un estilo al que su
 * autor le cambia el paquete vuelve a esperar su aprobación; si ya estaba a la vista, la comunidad sigue viendo lo de antes
 * (`publica`) hasta que se apruebe el nuevo.
 */
async function cambiar(env: Env, yo: Miembro, f: Guardada, c: Record<string, unknown>): Promise<PublicacionComunidad> {
  const suya = f.autor === yo.id
  const creador = esCreador(yo)
  const contenido = c.titulo !== undefined || c.texto !== undefined || c.adjuntos !== undefined || c.categoria !== undefined
  if (contenido && !suya && !creador) throw new Rechazo(403, 'Solo quien la escribió puede cambiarla.')
  if ((c.fijada !== undefined || c.estado !== undefined || c.aprobada !== undefined) && !creador) throw new Rechazo(403, 'Eso solo lo hace el creador de Sloth.')
  const nueva: Guardada = { ...f }
  if (c.categoria !== undefined) nueva.categoria = categoriaDe(c.categoria, yo)
  if (c.titulo !== undefined) nueva.titulo = texto(c.titulo, 140)
  if (c.texto !== undefined) nueva.texto = texto(c.texto, 20_000)
  if (c.adjuntos !== undefined) {
    nueva.adjuntos = JSON.stringify(adjuntosDe(c.adjuntos))
    // Los que ya llevaba siguen; los nuevos, solo si los subió quien la escribe.
    await soloSuyos(env, yo, llavesDe(nueva.adjuntos), llavesDe(f.adjuntos))
  }
  if (contenido && !nueva.titulo && !nueva.texto && nueva.adjuntos === '[]') throw new Rechazo(400, 'No puede quedar vacía: bórrala.')
  if (contenido) nueva.editada = new Date().toISOString()
  if (c.fijada !== undefined) nueva.fijada = c.fijada ? 1 : 0
  if (c.estado !== undefined) nueva.estado = c.estado === 'haciendo' || c.estado === 'hecha' ? c.estado : null
  if (nueva.categoria !== 'mejoras') nueva.estado = null
  // Un estilo guardado con los acentos rotos, o sin lo de su prueba en su guía, queda bien en cuanto se toca: al aprobarlo, sobre todo.
  if (nueva.categoria === 'estilos') {
    nueva.titulo = acentosBien(nueva.titulo)
    nueva.texto = acentosBien(nueva.texto)
    nueva.adjuntos = JSON.stringify((JSON.parse(nueva.adjuntos) as Adjunto[]).map((a) => (a.tipo === 'estilo' ? { ...a, ...alDia(a.guia, a.prueba) } : a)))
  }
  if (contenido) estiloEnSuSitio(nueva.categoria, JSON.parse(nueva.adjuntos) as Adjunto[], nueva.texto)
  // Lo que se aprobó es ese paquete: otro (o el mismo, al pasar a Estilos o a Modelos 3D) vuelve a esperar.
  const otroPaquete = conPaquete(nueva.categoria) && (f.categoria !== nueva.categoria || llaveDelPaquete(nueva.adjuntos) !== llaveDelPaquete(f.adjuntos))
  if (otroPaquete && !creador) {
    // La primera vez, lo que ya veía la comunidad se guarda tal cual; si ya había uno esperando, lo de antes se queda.
    if (f.aprobada && !f.publica) nueva.publica = JSON.stringify({ titulo: f.titulo, texto: f.texto, adjuntos: f.adjuntos, aprobada: f.aprobada } satisfies Publica)
    nueva.aprobada = 0
  }
  // Se aprueba el paquete que se revisó (`llave`, la que manda la revisión automática): si su autor ya puso otro, no.
  if (c.aprobada && typeof c.llave === 'string' && llaveDelPaquete(nueva.adjuntos) !== c.llave) throw new Rechazo(409, 'El estilo cambió mientras se revisaba: se revisa de nuevo.')
  // Ni el creador aprueba uno de otro al que le falta lo que lleva todo estilo: no sale en la tienda hasta que lo complete.
  if (c.aprobada && nueva.categoria === 'estilos' && !suya) {
    const falta = faltaEnEstilo(JSON.parse(nueva.adjuntos) as Adjunto[], nueva.texto)
    if (falta.length) throw new Rechazo(409, `A este estilo le falta: ${falta.join('; ')}. Su autor lo completa con «Compartir», o tú, al pre-aprobarlo.`)
  }
  // Aprobado, pre-aprobado o quitado, ya no hay otra versión a la vista: queda esta, o ninguna.
  if (c.aprobada !== undefined) (nueva.aprobada = c.aprobada === PREAPROBADA ? PREAPROBADA : c.aprobada ? 1 : 0), (nueva.publica = null)
  if (!conPaquete(nueva.categoria)) (nueva.aprobada = 1), (nueva.publica = null)
  // Al aprobarse un estilo de alguien que no ha puesto su Binance ID, se le dice cómo: una vez por autor.
  const ahora = new Date().toISOString()
  const comoCobrar = nueva.aprobada && !f.aprobada && nueva.categoria === 'estilos' && !suya && !!(await env.DB.prepare(FALTA_BINANCE).bind(f.autor, AVISO_BINANCE).first()) ? nuevoId() : ''
  await env.DB.batch([
    env.DB.prepare('UPDATE publicaciones SET categoria = ?, titulo = ?, texto = ?, adjuntos = ?, fijada = ?, estado = ?, editada = ?, aprobada = ?, publica = ? WHERE id = ?').bind(
      nueva.categoria,
      nueva.titulo,
      nueva.texto,
      nueva.adjuntos,
      nueva.fijada,
      nueva.estado,
      nueva.editada,
      nueva.aprobada,
      nueva.publica ?? null,
      f.id
    ),
    ...(nueva.estado && nueva.estado !== f.estado ? aviso(env, f.autor, yo, 'estado', f.id, { texto: nueva.estado }) : []),
    ...(nueva.aprobada === 1 && !f.aprobada ? aviso(env, f.autor, yo, 'aprobado', f.id, nueva.categoria === 'modelos' ? { texto: 'modelo' } : {}) : []),
    ...(nueva.aprobada === PREAPROBADA && f.aprobada !== PREAPROBADA ? aviso(env, f.autor, yo, 'preaprobado', f.id) : []),
    ...(!nueva.aprobada && f.aprobada ? [porAprobar(env, yo, f.id, nueva.categoria)] : []),
    ...(comoCobrar
      ? [
          env.DB.prepare("INSERT INTO comentarios (id, publicacion, autor, texto, creada, responde, adjuntos) VALUES (?, ?, ?, ?, ?, NULL, '[]')").bind(comoCobrar, f.id, yo.id, COMO_PONER_BINANCE, ahora),
          env.DB.prepare('UPDATE publicaciones SET comentarios = comentarios + 1, actividad = ?, ultimo_comentario = ? WHERE id = ?').bind(ahora, ahora, f.id),
          ...aviso(env, f.autor, yo, 'comento', f.id, { comentario: comoCobrar })
        ]
      : [])
  ])
  // Un estilo que entra o sale de la tienda: sus números se vuelven a contar.
  if (nueva.aprobada !== f.aprobada || nueva.categoria !== f.categoria) await olvidarNumeros(env)
  // Y la sección Modelos 3D que se guarda para todos: que la siguiente visita la vuelva a armar.
  if (nueva.categoria === 'modelos' || f.categoria === 'modelos') await olvidar(env, MODELOS_GUARDADOS)
  // Lo que se quitó al editar ya no se usa: ni en lo nuevo ni en lo que sigue a la vista.
  const siguen = usadas(nueva)
  await quitarArchivos(env, usadas(f).filter((l) => !siguen.includes(l)))
  return (await armar(env, yo, [nueva]))[0]
}

/** Lo más que da `GET /comunidad/modelos` de una vez: los más nuevos. */
const MODELOS_DE_UNA = 500
/** Lo que se guarda de la sección Modelos 3D (`guardado`): lo que ve todo el mundo. Se olvida al publicar, cambiar o borrar uno. */
const MODELOS_GUARDADOS = 'modelos:publicos'
/**
 * Los paquetes que da `POST /comunidad/modelos/paquetes` de una vez. En el plan gratis, cada petición hace a lo más 50
 * subpeticiones (R2 y D1 cuentan): 40 paquetes y lo que se lee de quién eres caben.
 */
export const PAQUETES_DE_UNA = 40

/**
 * Un modelo de la sección como lo ve quien no es su autor (o, con `suya`, su autor y el creador): sin lo que la app no usa
 * (el texto, los me gusta de cada quien, quién comentó), que costaría leer más filas.
 */
function modeloComoSeVe(env: Env, g: Guardada, autores: Map<string, Autor>, suya: boolean): PublicacionComunidad {
  const publica = !g.aprobada ? publicaDe(g) : undefined
  const f = publica && !suya ? { ...g, ...publica } : g
  return {
    id: f.id,
    autor: autores.get(f.autor) ?? { id: f.autor, nombre: '' },
    categoria: f.categoria,
    titulo: acentosBien(f.titulo),
    texto: '',
    adjuntos: conUrls(env, f.adjuntos),
    fijada: false,
    creada: f.creada,
    ...(f.editada ? { editada: f.editada } : {}),
    actividad: f.actividad,
    likes: f.likes,
    megusta: false,
    comentarios: f.comentarios,
    comentaron: [],
    ...(!f.aprobada ? { porAprobar: true as const } : {})
  }
}

/**
 * `GET /comunidad/modelos`: la sección Modelos 3D entera, de una vez (la app la enseña junto a tu biblioteca y deja
 * «Instalar todos»): los que ve toda la comunidad y, de los demás, los tuyos; el creador los ve todos. `apoya`: si `yo`
 * puede bajar sus paquetes. Lo que ve todo el mundo es igual para todos: se arma una vez cada 10 minutos (`guardado`) y
 * cada quien solo suma los suyos, por su índice. Así cien personas abriendo «Modelos 3D» no leen cien veces la tabla.
 */
export async function seccionModelos(env: Env, yo: Miembro): Promise<{ publicaciones: PublicacionComunidad[]; apoya: boolean }> {
  const lista = async (sql: string, valores: (string | number)[], suya: boolean) => {
    const { results } = await env.DB.prepare(sql).bind(...valores).all<Guardada>()
    const autores = await miembros(env, results.map((g) => g.autor))
    return results.map((g) => modeloComoSeVe(env, g, autores, suya))
  }
  const todas = `SELECT * FROM publicaciones WHERE categoria = 'modelos'`
  if (esCreador(yo)) return { publicaciones: await lista(`${todas} ORDER BY creada DESC LIMIT ${MODELOS_DE_UNA}`, [], true), apoya: true }
  const [publicas, suyas] = await Promise.all([
    guardado(env, MODELOS_GUARDADOS, () => lista(`${todas} AND reportes < ? AND ${aLaVista()} ORDER BY creada DESC LIMIT ${MODELOS_DE_UNA}`, [OCULTAR], false)),
    lista(`SELECT * FROM publicaciones WHERE autor = ? AND categoria = 'modelos'`, [yo.id], true)
  ])
  const deYo = new Map(suyas.map((p) => [p.id, p]))
  return { publicaciones: [...suyas.filter((p) => !publicas.some((x) => x.id === p.id)), ...publicas.map((p) => deYo.get(p.id) ?? p)], apoya: apoya(yo) }
}

/**
 * `POST /comunidad/modelos/paquetes` `{llaves}`: hasta `PAQUETES_DE_UNA` paquetes de modelos, juntos (`shared/paquetes.ts`):
 * la app de quien apoya baja así los que usa, en una petición en vez de una por modelo. Solo quien apoya.
 */
async function paquetesDeModelos(env: Env, yo: Miembro, c: Record<string, unknown>): Promise<Response> {
  if (!apoya(yo)) throw new Rechazo(402, SOLO_APOYO_MODELO)
  const llaves = [...new Set((Array.isArray(c.llaves) ? c.llaves : []).filter((l): l is string => typeof l === 'string' && LLAVE.test(l) && MODELO.test(l)))].slice(0, PAQUETES_DE_UNA)
  const partes = await Promise.all(
    llaves.map(async (llave) => {
      const o = await env.DESCARGAS.get(`comunidad/${llave}`)
      return o ? { llave, bytes: new Uint8Array(await o.arrayBuffer()) } : null
    })
  )
  return new Response(juntarPaquetes(partes.filter((p) => !!p)), { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'private, no-store' } })
}

/** Los archivos de una publicación: los suyos y los de la versión que sigue a la vista. */
const usadas = (g: Pick<Guardada, 'adjuntos' | 'publica'>) => [...llavesDe(g.adjuntos), ...llavesDe(publicaDe(g)?.adjuntos ?? '[]')]

/** Su autor deja como está el estilo que pre-aprobó Sloth: pasa a aprobado. */
async function conforme(env: Env, yo: Miembro, f: Guardada): Promise<PublicacionComunidad> {
  if (f.autor !== yo.id) throw new Rechazo(403, 'Solo su autor dice si así está bien.')
  if (f.aprobada !== PREAPROBADA) throw new Rechazo(409, 'Este estilo ya no está pre-aprobado: recarga la publicación.')
  await env.DB.prepare('UPDATE publicaciones SET aprobada = 1 WHERE id = ? AND aprobada = ?').bind(f.id, PREAPROBADA).run()
  return (await armar(env, yo, [{ ...f, aprobada: 1 }]))[0]
}

async function borrar(env: Env, yo: Miembro, f: Guardada): Promise<{ ok: true }> {
  if (f.autor !== yo.id && !esCreador(yo)) throw new Rechazo(403, 'Solo quien la escribió puede borrarla.')
  const suyos = 'SELECT id FROM comentarios WHERE publicacion = ?'
  const fotos = await llavesDeComentarios(env, 'SELECT adjuntos FROM comentarios WHERE publicacion = ?', f.id)
  await env.DB.batch([
    env.DB.prepare('DELETE FROM likes WHERE publicacion = ?').bind(f.id),
    env.DB.prepare('DELETE FROM estilo_usos WHERE publicacion = ?').bind(f.id),
    env.DB.prepare(`DELETE FROM likes_comentarios WHERE comentario IN (${suyos})`).bind(f.id),
    env.DB.prepare(`DELETE FROM reportes WHERE objeto = ? OR objeto IN (${suyos})`).bind(f.id, f.id),
    env.DB.prepare('DELETE FROM avisos WHERE publicacion = ?').bind(f.id),
    env.DB.prepare('DELETE FROM comentarios WHERE publicacion = ?').bind(f.id),
    env.DB.prepare('DELETE FROM publicaciones WHERE id = ?').bind(f.id)
  ])
  if (f.categoria === 'estilos') await olvidarNumeros(env)
  if (f.categoria === 'modelos') await olvidar(env, MODELOS_GUARDADOS)
  await quitarArchivos(env, [...usadas(f), ...fotos])
  return { ok: true }
}

async function megusta(env: Env, yo: Miembro, f: Guardada): Promise<{ likes: number; megusta: boolean }> {
  const puesto = await env.DB.prepare('INSERT INTO likes (publicacion, miembro) VALUES (?, ?) ON CONFLICT DO NOTHING').bind(f.id, yo.id).run()
  const ahora = puesto.meta.changes > 0
  const [, r] = await env.DB.batch([
    ahora ? aviso(env, f.autor, yo, 'gusta', f.id, { unaVez: true })[0] ?? env.DB.prepare('SELECT 1') : env.DB.prepare('DELETE FROM likes WHERE publicacion = ? AND miembro = ?').bind(f.id, yo.id),
    env.DB.prepare('UPDATE publicaciones SET likes = (SELECT COUNT(*) FROM likes WHERE publicacion = ?) WHERE id = ? RETURNING likes').bind(f.id, f.id)
  ])
  return { likes: (r.results[0] as { likes: number } | undefined)?.likes ?? 0, megusta: ahora }
}

async function megustaComentario(env: Env, yo: Miembro, c: ComentarioGuardado): Promise<{ likes: number; megusta: boolean }> {
  const puesto = await env.DB.prepare('INSERT INTO likes_comentarios (comentario, miembro) VALUES (?, ?) ON CONFLICT DO NOTHING').bind(c.id, yo.id).run()
  const ahora = puesto.meta.changes > 0
  const [, r] = await env.DB.batch([
    ahora
      ? aviso(env, c.autor, yo, 'gustaComentario', c.publicacion, { comentario: c.id, unaVez: true })[0] ?? env.DB.prepare('SELECT 1')
      : env.DB.prepare('DELETE FROM likes_comentarios WHERE comentario = ? AND miembro = ?').bind(c.id, yo.id),
    env.DB.prepare('UPDATE comentarios SET likes = (SELECT COUNT(*) FROM likes_comentarios WHERE comentario = ?) WHERE id = ? RETURNING likes').bind(c.id, c.id)
  ])
  return { likes: (r.results[0] as { likes: number } | undefined)?.likes ?? 0, megusta: ahora }
}

/** Un comentario, o la respuesta a uno (siempre al de primer nivel). Se avisa a quien escribió la publicación y a quien respondes. */
async function comentar(env: Env, yo: Miembro, f: Guardada, c: Record<string, unknown>): Promise<ComentarioComunidad> {
  sinNombre(yo)
  const t = texto(c.texto, 5000)
  const fotos = fotosDeComentario(c.adjuntos)
  if (!t && !fotos.length) throw new Rechazo(400, 'Escribe tu comentario o agrega una imagen.')
  await soloSuyos(env, yo, llavesDe(JSON.stringify(fotos)))
  if (!esCreador(yo) && !(await conCupo(env, yo, 'comentarios'))) throw new Rechazo(429, 'Ya comentaste mucho hoy. Mañana sigues.')
  let padre: ComentarioGuardado | null = null
  if (c.responde) {
    padre = ID.test(String(c.responde)) ? await env.DB.prepare('SELECT * FROM comentarios WHERE id = ? AND publicacion = ?').bind(String(c.responde), f.id).first<ComentarioGuardado>() : null
    if (!padre) throw new Rechazo(404, 'El comentario al que respondes ya no existe.')
  }
  const ahora = new Date().toISOString()
  const id = nuevoId()
  const responde = padre ? (padre.responde ?? padre.id) : null
  await env.DB.batch([
    env.DB.prepare('INSERT INTO comentarios (id, publicacion, autor, texto, creada, responde, adjuntos) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(id, f.id, yo.id, t, ahora, responde, JSON.stringify(fotos)),
    env.DB.prepare('UPDATE publicaciones SET comentarios = comentarios + 1, actividad = ?, ultimo_comentario = ? WHERE id = ?').bind(ahora, ahora, f.id),
    ...(padre ? aviso(env, padre.autor, yo, 'respondio', f.id, { comentario: id }) : []),
    ...(padre?.autor !== f.autor ? aviso(env, f.autor, yo, 'comento', f.id, { comentario: id }) : [])
  ])
  const adjuntos = conUrls(env, JSON.stringify(fotos))
  return { id, autor: autor(env, yo), texto: t, creada: ahora, ...(responde ? { responde } : {}), ...(adjuntos.length ? { adjuntos } : {}), likes: 0, megusta: false }
}

/** Las llaves de las imágenes de los comentarios que da `sql` (con `adjuntos`), para borrarlas con ellos. */
async function llavesDeComentarios(env: Env, sql: string, ...valores: string[]): Promise<string[]> {
  const { results } = await env.DB.prepare(sql).bind(...valores).all<{ adjuntos: string }>()
  return results.flatMap((r) => llavesDe(r.adjuntos))
}

/** Un comentario y, si es de primer nivel, sus respuestas, con sus imágenes. */
async function borrarComentario(env: Env, yo: Miembro, c: ComentarioGuardado): Promise<{ ok: true }> {
  if (c.autor !== yo.id && !esCreador(yo)) throw new Rechazo(403, 'Solo quien lo escribió puede borrarlo.')
  // Con su publicación, que lleva índice: `responde` y el `comentario` de un aviso no, y se recorrían las tablas enteras.
  const suyos = 'publicacion = ? AND (id = ? OR responde = ?)'
  const ellos = `SELECT id FROM comentarios WHERE ${suyos}`
  const cuales = [c.publicacion, c.id, c.id]
  const fotos = await llavesDeComentarios(env, `SELECT adjuntos FROM comentarios WHERE ${suyos}`, ...cuales)
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM likes_comentarios WHERE comentario IN (${ellos})`).bind(...cuales),
    env.DB.prepare(`DELETE FROM reportes WHERE objeto IN (${ellos})`).bind(...cuales),
    env.DB.prepare(`DELETE FROM avisos WHERE publicacion = ? AND comentario IN (${ellos})`).bind(c.publicacion, ...cuales),
    env.DB.prepare(`DELETE FROM comentarios WHERE ${suyos}`).bind(...cuales),
    env.DB.prepare(
      'UPDATE publicaciones SET comentarios = (SELECT COUNT(*) FROM comentarios WHERE publicacion = ?), ultimo_comentario = (SELECT MAX(creada) FROM comentarios WHERE publicacion = ?) WHERE id = ?'
    ).bind(c.publicacion, c.publicacion, c.publicacion)
  ])
  await quitarArchivos(env, fotos)
  return { ok: true }
}

/** Reporta lo de otro, una vez por persona; se le avisa al creador. Con `OCULTAR` reportes deja de verse. */
async function reportar(env: Env, yo: Miembro, tabla: 'publicaciones' | 'comentarios', x: { id: string; autor: string; publicacion?: string }, c: Record<string, unknown>): Promise<{ ok: true }> {
  if (x.autor === yo.id) throw new Rechazo(400, 'No puedes reportar lo tuyo: bórralo.')
  const motivo = texto(c.motivo, 300)
  if (!motivo) throw new Rechazo(400, 'Dinos por qué lo reportas.')
  if (!(await conCupo(env, yo, 'reportes'))) throw new Rechazo(429, 'Ya reportaste mucho hoy. Si algo es grave, escríbele al creador.')
  const puesto = await env.DB.prepare('INSERT INTO reportes (objeto, miembro, motivo, creado) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING').bind(x.id, yo.id, motivo, new Date().toISOString()).run()
  if (!puesto.meta.changes) return { ok: true }
  const publicacion = x.publicacion ?? x.id
  // Para ocultar solo cuentan los reportes de quien ya lleva `REPORTA_DESDE` en la comunidad: tres cuentas gratis recién
  // hechas no esconden nada. Lo del creador y los estilos aprobados no se ocultan solos: le llega el aviso y él decide.
  const intocable = `autor IN (SELECT id FROM miembros WHERE clave = '${CREADOR}')${tabla === 'publicaciones' ? " OR (categoria IN ('estilos', 'modelos') AND aprobada != 0)" : ''}`
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE ${tabla} SET reportes = MIN(
        (SELECT COUNT(*) FROM reportes r JOIN miembros m ON m.id = r.miembro WHERE r.objeto = ?1 AND m.creado < ?2),
        CASE WHEN ${intocable} THEN ?3 ELSE 1000000 END
      ) WHERE id = ?1`
    ).bind(x.id, new Date(Date.now() - REPORTA_DESDE).toISOString(), OCULTAR - 1),
    env.DB.prepare(
      "INSERT INTO avisos (id, para, de, tipo, publicacion, comentario, texto, creado) SELECT ?, id, ?, 'reporte', ?, ?, ?, ? FROM miembros WHERE clave = ? AND id != ?"
    ).bind(nuevoId(), yo.id, publicacion, tabla === 'comentarios' ? x.id : null, motivo, new Date().toISOString(), CREADOR, yo.id)
  ])
  return { ok: true }
}

/** El creador la revisó y se queda: sus reportes se borran y vuelve a verse. */
async function revisada(env: Env, yo: Miembro, tabla: 'publicaciones' | 'comentarios', id: string): Promise<{ ok: true }> {
  if (!esCreador(yo)) throw new Rechazo(403, 'Eso solo lo hace el creador de Sloth.')
  await env.DB.batch([env.DB.prepare('DELETE FROM reportes WHERE objeto = ?').bind(id), env.DB.prepare(`UPDATE ${tabla} SET reportes = 0 WHERE id = ?`).bind(id)])
  return { ok: true }
}

/** Tus avisos, del más nuevo al más viejo, y cuántos sin leer. Con `soloCuenta`, solo cuántos (para la barra lateral). */
async function avisos(env: Env, yo: Miembro, soloCuenta: boolean): Promise<{ avisos?: AvisoComunidad[]; sinLeer: number; rifa?: RifaGanada }> {
  const cuenta = env.DB.prepare('SELECT COUNT(*) AS n FROM avisos WHERE para = ? AND leido = 0').bind(yo.id)
  // Con la cuenta va lo que ganaste en la rifa y aún no ves: la app lo pide cada dos minutos y saca su aviso.
  if (soloCuenta) {
    const [n, gane] = await Promise.all([cuenta.first<{ n: number }>(), ganada(env, yo.id)])
    return { sinLeer: n?.n ?? 0, ...(gane ? { rifa: gane } : {}) }
  }
  const [, filas, n] = await env.DB.batch([
    env.DB.prepare('DELETE FROM avisos WHERE para = ? AND creado < ?').bind(yo.id, new Date(Date.now() - AVISOS).toISOString()),
    env.DB.prepare(
      'SELECT a.*, p.titulo AS titulo, p.texto AS ptexto FROM avisos a LEFT JOIN publicaciones p ON p.id = a.publicacion WHERE a.para = ? ORDER BY a.creado DESC LIMIT 40'
    ).bind(yo.id),
    cuenta
  ])
  type Fila = { id: string; de: string; tipo: AvisoComunidad['tipo']; publicacion: string; comentario: string | null; texto: string; creado: string; leido: number; titulo: string | null; ptexto: string | null }
  const lista = filas.results as unknown as Fila[]
  const autores = await miembros(env, lista.map((a) => a.de))
  return {
    avisos: lista.map((a) => ({
      id: a.id,
      tipo: a.tipo,
      de: autores.get(a.de) ?? { id: a.de, nombre: '' },
      publicacion: a.publicacion,
      sobre: acentosBien(a.titulo || (a.ptexto ?? '').slice(0, 80)) || 'una publicación',
      ...(a.comentario ? { comentario: a.comentario } : {}),
      ...(a.texto ? { texto: a.texto } : {}),
      creado: a.creado,
      leido: !!a.leido
    })),
    sinLeer: (n.results[0] as { n: number }).n
  }
}

/** El tope del día de lo que escribe en su perfil: que un programa no lo golpee sin fin. */
async function sinAbuso(env: Env, yo: Miembro, tipo: 'perfil' | 'compras' | 'favoritas') {
  if (!esCreador(yo) && !(await conCupo(env, yo, tipo))) throw new Rechazo(429, 'Hiciste muchos cambios hoy. Mañana sigues.')
}

/** El artículo de la tienda que se pidió: uno de la lista, o nada. */
export function deLaTienda(articulo: unknown) {
  const d = [...DECORACIONES, ...EFECTOS_PERFIL].find((item) => item.id === articulo)
  if (!d) throw new Rechazo(400, 'Esa decoración no está en la tienda.')
  return d
}

/** Pone o quita una favorita de `id`, que es quien pide: nunca un miembro que diga la petición. */
export async function favorita(env: Env, id: string, c: Record<string, unknown>): Promise<ColeccionPerfil> {
  const d = deLaTienda(c.articulo)
  if (typeof c.favorita !== 'boolean') throw new Rechazo(400, 'Petición inválida.')
  await env.DB.prepare(c.favorita ? 'INSERT INTO favoritas_decoracion (miembro, articulo) VALUES (?, ?) ON CONFLICT DO NOTHING' : 'DELETE FROM favoritas_decoracion WHERE miembro = ? AND articulo = ?')
    .bind(id, d.id)
    .run()
  return coleccion(env, id)
}

async function coleccion(env: Env, id: string): Promise<ColeccionPerfil> {
  const [{ results: gustan }, { results }, cartel] = await Promise.all([
    env.DB.prepare('SELECT articulo FROM favoritas_decoracion WHERE miembro = ?').bind(id).all<{ articulo: ColeccionPerfil['propias'][number] }>(),
    env.DB.prepare('SELECT articulo, precio FROM compras_decoracion WHERE miembro = ?').bind(id).all<{ articulo: ColeccionPerfil['propias'][number]; precio: number }>(),
    cartelActivo(env)
  ])
  const incluidas = [...DECORACIONES, ...EFECTOS_PERFIL].filter(d => d.precio === 0).map(d => d.id)
  return {
    saldo: FICHAS_BIENVENIDA - results.reduce((total, compra) => total + compra.precio, 0),
    propias: [...new Set([...incluidas, ...results.map(compra => compra.articulo)])],
    favoritas: gustan.map((f) => f.articulo),
    ...cartel
  }
}

type Tema = { id: string; nombre: string; activo: number; desde: string | null; hasta: string | null; portada: string | null; portada_efectos: string | null }

/** Las imágenes del banner del tema activo hoy. Sin tema (o sin la tabla, si falta la migración 0044), nada: la app usa las suyas. */
async function cartelActivo(env: Env): Promise<Pick<ColeccionPerfil, 'portada' | 'portadaEfectos'>> {
  const ahora = new Date().toISOString()
  try {
    const t = await env.DB.prepare('SELECT portada, portada_efectos FROM tienda_temas WHERE activo = 1 AND (desde IS NULL OR desde <= ?) AND (hasta IS NULL OR hasta >= ?) ORDER BY coalesce(desde, \'\') DESC, id LIMIT 1')
      .bind(ahora, ahora)
      .first<Pick<Tema, 'portada' | 'portada_efectos'>>()
    return { ...(t?.portada ? { portada: t.portada } : {}), ...(t?.portada_efectos ? { portadaEfectos: t.portada_efectos } : {}) }
  } catch {
    return {}
  }
}

/**
 * Una imagen del banner: solo una subida a la comunidad (su llave, en R2). Una `data:image` iría dentro de cada respuesta
 * de la tienda, y una dirección de fuera la pediría el navegador de cada miembro a otro sitio.
 */
function imagenCartel(env: Env, valor: unknown): string | null {
  if (valor === undefined || valor === null || valor === '') return null
  if (typeof valor === 'string' && LLAVE.test(valor) && IMAGEN.test(valor)) return urlDe(env, valor)
  throw new Rechazo(400, 'La imagen del banner debe ser una imagen subida a la comunidad.')
}

/** Los temas del cartel de la tienda: solo el creador los ve y los cambia. Un tema no se borra: se desactiva. */
async function temasDeTienda(env: Env, yo: Miembro, c: Record<string, unknown> | undefined) {
  if (!esCreador(yo)) throw new Rechazo(403, 'Eso solo lo hace el creador de Sloth.')
  if (!c) return { temas: ((await env.DB.prepare('SELECT * FROM tienda_temas ORDER BY id').all<Tema>()).results ?? []) }
  const id = typeof c.id === 'string' && /^[a-z0-9-]{1,40}$/.test(c.id) ? c.id : ''
  if (!id) throw new Rechazo(400, 'El tema necesita un id (letras minúsculas, números y guiones).')
  const antes = await env.DB.prepare('SELECT * FROM tienda_temas WHERE id = ?').bind(id).first<Tema>()
  const fecha = (v: unknown, previa: string | null) => {
    if (v === undefined) return previa
    if (v === null || v === '') return null
    if (typeof v !== 'string' || Number.isNaN(Date.parse(v))) throw new Rechazo(400, 'La fecha no es válida (usa AAAA-MM-DD).')
    return new Date(v).toISOString()
  }
  const nombre = c.nombre === undefined ? (antes?.nombre ?? id) : texto(c.nombre, 60) || id
  const activo = c.activo === undefined ? (antes?.activo ?? 0) : c.activo === true ? 1 : 0
  const portada = c.portada === undefined ? (antes?.portada ?? null) : imagenCartel(env, c.portada)
  const portadaEfectos = c.portadaEfectos === undefined ? (antes?.portada_efectos ?? null) : imagenCartel(env, c.portadaEfectos)
  await env.DB.prepare(
    `INSERT INTO tienda_temas (id, nombre, activo, desde, hasta, portada, portada_efectos) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET nombre = excluded.nombre, activo = excluded.activo, desde = excluded.desde, hasta = excluded.hasta, portada = excluded.portada, portada_efectos = excluded.portada_efectos`
  )
    .bind(id, nombre, activo, fecha(c.desde, antes?.desde ?? null), fecha(c.hasta, antes?.hasta ?? null), portada, portadaEfectos)
    .run()
  return { tema: await env.DB.prepare('SELECT * FROM tienda_temas WHERE id = ?').bind(id).first<Tema>(), ...(await cartelActivo(env)) }
}

async function perfil(env: Env, yo: Miembro, c: Record<string, unknown>): Promise<Autor> {
  const nombre = c.nombre === undefined ? yo.nombre : texto(c.nombre, 40).replace(/\s+/g, ' ')
  if (!nombre) throw new Rechazo(400, 'Escribe tu nombre.')
  let foto = yo.foto
  if (c.foto !== undefined) {
    foto = typeof c.foto === 'string' && LLAVE.test(c.foto) && IMAGEN.test(c.foto) ? c.foto : null
    if (c.foto && !foto) throw new Rechazo(400, 'La foto debe ser una imagen.')
    if (foto) await soloSuyos(env, yo, [foto], yo.foto ? [yo.foto] : [])
  }
  let banner = yo.banner ?? null
  if (c.banner !== undefined) {
    banner = typeof c.banner === 'string' && LLAVE.test(c.banner) && IMAGEN.test(c.banner) ? c.banner : null
    if (c.banner && !banner) throw new Rechazo(400, 'El banner debe ser una imagen.')
    if (banner) await soloSuyos(env, yo, [banner], yo.banner ? [yo.banner] : [])
  }
  const bio = c.bio === undefined ? (yo.bio ?? '') : bioDe(c.bio)
  // El GIF va con su cuadro quieto: si la foto (o el banner) cambia o se quita y no llega otro GIF, el de antes se va.
  const animada = (mandada: unknown, quieta: string | null, cambia: boolean, antes: string | null) => (!quieta ? null : mandada !== undefined ? animadaDe(mandada) : cambia ? null : antes)
  const fotoAnimada = animada(c.fotoAnimada, foto, c.foto !== undefined, yo.foto_animada ?? null)
  const bannerAnimado = animada(c.bannerAnimado, banner, c.banner !== undefined, yo.banner_animado ?? null)
  const antes = [yo.foto, yo.banner, yo.foto_animada, yo.banner_animado].filter((l): l is string => !!l)
  await soloSuyos(env, yo, [fotoAnimada, bannerAnimado].filter((l): l is string => !!l), antes)
  const elegido = temaValido(c.tema)
  // Los marcos para quienes apoyan: solo al ponérselo; quien ya lo lleva puede seguir guardando lo demás.
  if (marcoDeSloth(elegido?.marco)?.apoyo && !yo.insignia && !esCreador(yo) && temaGuardado(yo.tema)?.marco !== elegido?.marco) throw new Rechazo(403, 'Ese marco es para quienes apoyan Sloth.')
  const puestos = [elegido?.decoracion, elegido?.efecto].filter((a) => !!a)
  if (puestos.length) {
    const { propias } = await coleccion(env, yo.id)
    if (puestos.some((a) => !propias.includes(a!))) throw new Rechazo(403, 'Cómpralo antes de ponértelo.')
  }
  const tema = c.tema === undefined ? (yo.tema ?? null) : elegido ? JSON.stringify(elegido) : null
  if (c.creditos === true && yo.insignia !== 'fundador') throw new Rechazo(403, 'Los créditos de la página son de los Fundadores.')
  const creditos = c.creditos === undefined ? yo.creditos : c.creditos === true ? 1 : 0
  const redes = c.redes === undefined ? (yo.redes ?? null) : redesDe(c.redes)
  await env.DB.prepare('UPDATE miembros SET nombre = ?, foto = ?, foto_animada = ?, banner = ?, banner_animado = ?, bio = ?, tema = ?, creditos = ?, redes = ? WHERE id = ?')
    .bind(nombre, foto, fotoAnimada, banner, bannerAnimado, bio, tema, creditos, redes, yo.id)
    .run()
  // La tienda de estilos, guardada para todos, dice cómo se llama cada autor.
  if (nombre !== yo.nombre) await olvidar(env, TIENDA_GUARDADA)
  // Las de antes que ya no usa nada.
  const siguen = [foto, banner, fotoAnimada, bannerAnimado]
  const viejas = antes.filter((l) => !siguen.includes(l))
  if (viejas.length) await quitarArchivos(env, viejas)
  return { ...enPerfil(env, { ...yo, nombre, foto, foto_animada: fotoAnimada, banner, banner_animado: bannerAnimado, bio, tema, redes }), creditos: !!creditos }
}

/**
 * La votación del roadmap, como la ve `yo`: los votos de cada meta (el de un Fundador vale dos) y el suyo. Contarlos
 * calcula la insignia de cada quien que votó: va guardado, y se recuenta cuando alguien vota (`recontar`).
 */
async function roadmap(env: Env, yo: Miembro, recontar = false): Promise<RoadmapComunidad> {
  const [mio, votos] = await Promise.all([
    env.DB.prepare('SELECT meta FROM votos WHERE miembro = ?').bind(yo.id).first<string>('meta'),
    guardado(
      env,
      'votos',
      async () => {
        const { results } = await env.DB.prepare(`SELECT v.meta, ${insignia(env)} FROM votos v JOIN miembros m ON m.id = v.miembro`).all<{ meta: string; insignia: string | null }>()
        const votos: Record<string, number> = {}
        for (const v of results) votos[v.meta] = (votos[v.meta] ?? 0) + (v.insignia === 'fundador' ? 2 : 1)
        return votos
      },
      recontar
    )
  ])
  return { metas: METAS.map((m) => ({ ...m, votos: votos[m.id] ?? 0 })), ...(mio ? { mio } : {}) }
}

/**
 * Los nombres de los Fundadores que pidieron salir en los créditos de sloth.vancci.org, del primero al último. Calcula
 * la insignia de cada uno: va guardado.
 */
export function creditos(env: Env): Promise<string[]> {
  return guardado(env, 'creditos', async () => {
    const { results } = await env.DB.prepare(`SELECT m.nombre, ${insignia(env)} FROM miembros m WHERE m.creditos = 1 AND m.nombre != '' ORDER BY m.creado`).all<Pick<Miembro, 'nombre' | 'insignia'>>()
    return results.filter((m) => m.insignia === 'fundador').map((m) => m.nombre)
  })
}

/** El tipo de un archivo y su llave nueva, si se acepta y no pesa de más. */
function aceptar(contentType: string, bytes: number): { tipo: AdjuntoComunidad['tipo'] | Suelto; llave: string; contentType: string } {
  const ct = contentType.split(';')[0].trim().toLowerCase()
  const t = TIPOS[ct]
  if (!t) throw new Rechazo(415, 'Solo se suben imágenes (PNG, JPG, WebP, GIF), videos (MP4, WebM, MOV), estilos y modelos 3D de Sloth.')
  if (!bytes) throw new Rechazo(411, 'Falta el tamaño del archivo.')
  const cual = { video: 'El video', estilo: 'El estilo', modelo: 'El modelo 3D', glb: 'El modelo 3D', hilo: 'El hilo de la prueba', imagen: 'La imagen' }[t.tipo]
  if (bytes > PESO[t.tipo]) throw new Rechazo(413, `${cual} pesa más de ${pesoLegible(PESO[t.tipo])}.`)
  return { tipo: t.tipo, llave: `${letras(20).toLowerCase()}.${t.ext}`, contentType: ct }
}
const pesoLegible = (b: number) => `${b / 1024 ** 2} MB`
const metadatos = (contentType: string, contentEncoding?: string) => ({ httpMetadata: { contentType, cacheControl: 'public, max-age=31536000, immutable', ...(contentEncoding ? { contentEncoding } : {}) } })

/** Si son los bytes de un gzip (su cabecera mide 10 y su cola 8). */
export const esGzip = (b: Uint8Array) => b.length > 18 && b[0] === 0x1f && b[1] === 0x8b

/**
 * El `.glb` de un modelo 3D llega comprimido con gzip (`web/src/exportarGlb.ts`) y así se guarda y se sirve, con su
 * `content-encoding`: el navegador lo descomprime al bajarlo. La geometría se comprime bien: de 3 a 12 veces menos.
 */
async function glbComprimido(req: Request): Promise<Uint8Array> {
  const b = new Uint8Array(await req.arrayBuffer())
  if (b.byteLength > PESO.glb) throw new Rechazo(413, `El modelo 3D pesa más de ${pesoLegible(PESO.glb)}.`)
  if (!esGzip(b)) throw new Rechazo(415, 'El modelo 3D tiene que llegar comprimido con gzip.')
  return b
}

/** Una imagen, un video o un estilo, con quién lo subió (`miembro`, ver `soloSuyos`), pocos al día. */
async function subir(req: Request, env: Env, yo: Miembro): Promise<{ llave: string; url: string }> {
  const bytes = Number(req.headers.get('content-length'))
  const a = aceptar(req.headers.get('content-type') ?? '', bytes)
  if (!req.body) throw new Rechazo(411, 'Falta el archivo.')
  if (!esCreador(yo) && !(await conCupo(env, yo, a.tipo === 'video' ? 'videos' : 'archivos')))
    throw new Rechazo(429, `Ya subiste muchos ${a.tipo === 'video' ? 'videos' : 'archivos'} hoy. Mañana sigues.`)
  const glb = a.tipo === 'glb'
  await env.DESCARGAS.put(`comunidad/${a.llave}`, glb ? await glbComprimido(req) : req.body, { ...metadatos(a.contentType, glb ? 'gzip' : undefined), customMetadata: { miembro: yo.id } })
  return { llave: a.llave, url: urlDe(env, a.llave) }
}

/**
 * Que cada llave nueva (las que no estén en `ya`) la haya subido `yo`: las llaves se ven en el feed, y con la de otro se
 * podría poner su archivo en lo tuyo y luego borrarlo al editar. El creador usa cualquiera.
 */
async function soloSuyos(env: Env, yo: Miembro, llaves: string[], ya: string[] = []) {
  if (esCreador(yo)) return
  for (const llave of new Set(llaves.filter((l) => !ya.includes(l)))) {
    const cabeza = await env.DESCARGAS.head(`comunidad/${llave}`)
    if (!cabeza) throw new Rechazo(400, 'Ese archivo ya no está: súbelo otra vez.')
    if (!esDe(cabeza.customMetadata, yo.id)) throw new Rechazo(400, 'Ese archivo no lo subiste tú: súbelo otra vez.')
  }
}

/** Si los metadatos de un archivo de R2 dicen que lo subió `miembro`. */
export const esDe = (metadatos: Record<string, string> | undefined, miembro: string) => metadatos?.miembro === miembro

/**
 * Cada mañana: lo subido con dueño (desde que se anota, ver `subir`) que pasado `SUELTO` nada usa (ni una publicación,
 * ni un comentario, ni una foto o un banner de perfil, ni la prueba de un video de un estilo) se borra.
 */
export async function olvidarSueltos(env: Env, ahora = Date.now()) {
  const viejos: string[] = []
  let cursor: string | undefined
  do {
    const r = await env.DESCARGAS.list({ prefix: 'comunidad/', cursor, include: ['customMetadata'] })
    for (const o of r.objects) if (o.customMetadata?.miembro && ahora - o.uploaded.getTime() > SUELTO) viejos.push(o.key.slice('comunidad/'.length))
    cursor = r.truncated ? r.cursor : undefined
  } while (cursor)
  if (!viejos.length) return
  const usadas = new Set<string>()
  for (const sql of [
    // Con la versión que sigue a la vista mientras se revisa otra.
    "SELECT coalesce(adjuntos, '') || ' ' || coalesce(texto, '') || ' ' || coalesce(publica, '') AS t FROM publicaciones",
    "SELECT coalesce(adjuntos, '') || ' ' || coalesce(texto, '') AS t FROM comentarios",
    'SELECT foto AS t FROM miembros WHERE foto IS NOT NULL',
    'SELECT banner AS t FROM miembros WHERE banner IS NOT NULL',
    "SELECT coalesce(foto_animada, '') || ' ' || coalesce(banner_animado, '') AS t FROM miembros WHERE foto_animada IS NOT NULL OR banner_animado IS NOT NULL",
    // Las portadas que prueban los videos de los estilos (`tienda.ts`).
    'SELECT prueba AS t FROM estilo_usos WHERE prueba IS NOT NULL'
  ]) {
    const { results } = await env.DB.prepare(sql).all<{ t: string }>()
    for (const r of results) for (const l of llavesEn(r.t)) usadas.add(l)
  }
  await quitarArchivos(env, sueltos(viejos, usadas))
}

/** Las llaves de la comunidad que aparecen en `texto` (un JSON de adjuntos, un texto con enlaces o una foto). */
export const llavesEn = (texto: string) => [...texto.matchAll(/[a-z0-9]{20}\.(?:png|jpg|webp|gif|mp4|webm|mov|estilo|modelo|glb|hilo)/g)].map((m) => m[0])

/** De `viejas`, las que nada usa. */
export const sueltos = (viejas: string[], usadas: Set<string>) => viejas.filter((l) => !usadas.has(l))

async function servirArchivo(req: Request, env: Env, llave: string): Promise<Response> {
  if (!LLAVE.test(llave)) throw new Rechazo(404, 'No existe')
  const estilo = ESTILO.test(llave) || MODELO.test(llave)
  const hilo = HILO.test(llave)
  const cabeceras = (o: R2Object) => ({
    // El modelo 3D de una publicación lo lee la app con fetch (desde su propia dirección): es libre, como sus fotos.
    ...(GLB.test(llave) ? { 'access-control-allow-origin': '*' } : {}),
    ...(o.httpMetadata?.contentEncoding ? { 'content-encoding': o.httpMetadata.contentEncoding } : {}),
    'content-type': hilo ? 'application/json' : (o.httpMetadata?.contentType ?? 'application/octet-stream'),
    'cache-control': estilo || hilo ? 'private, no-store' : 'public, max-age=31536000, immutable',
    // Lo subió un miembro: abierto directo en el navegador, que nunca corra como página de api.sloth.vancci.org.
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox"
  })
  // Una imagen o un video no pide permiso: sale con una sola lectura de R2. Lo de abajo mira antes de quién es.
  const directo = !estilo && !hilo && req.method === 'GET' ? await servirDirecto(req, env, `comunidad/${llave}`, cabeceras) : null
  if (directo) return directo
  const cabeza = await env.DESCARGAS.head(`comunidad/${llave}`)
  if (!cabeza) throw new Rechazo(404, 'No existe')
  // El paquete de un estilo no es libre como las imágenes ni como su publicación, que ve cualquiera: se pide con la
  // cuenta, y lo baja quien apoya o quien lo subió.
  // Su autor también baja el que Sloth le arregló al pre-aprobarlo, que subió el creador: está en su publicación.
  // El de un modelo 3D, igual: la app de quien apoya lo tiene en la memoria, y al acabarse el apoyo ya no lo vuelve a bajar.
  if (estilo) {
    const yo = await quien(req, env)
    if (!apoya(yo) && !esDe(cabeza.customMetadata, yo.id) && !(await enLoSuyo(env, yo, llave))) throw new Rechazo(402, MODELO.test(llave) ? SOLO_APOYO_MODELO : SOLO_APOYO)
  }
  // El hilo donde se hizo el video de una prueba es de quien lo subió: lo leen él y el creador, nadie más.
  if (hilo) {
    const yo = await quien(req, env)
    if (!esCreador(yo) && !esDe(cabeza.customMetadata, yo.id)) throw new Rechazo(404, 'No existe')
  }
  return servir(req, env, `comunidad/${llave}`, cabeza.size, cabeceras(cabeza))
}

/**
 * Si ese archivo es la `llave` de un adjunto en una publicación de `yo` (o en la versión suya que sigue a la vista).
 * Se mira el campo, no el texto entero: el nombre de un estilo lo escribe quien publica, y con la llave de otro ahí
 * bajaría el paquete ajeno sin apoyar.
 */
export const enLoSuyo = async (env: Env, yo: Pick<Miembro, 'id'>, llave: string) =>
  !!(await env.DB.prepare(
    `SELECT 1 FROM publicaciones p WHERE p.autor = ?1 AND (
      EXISTS (SELECT 1 FROM json_each(p.adjuntos) j WHERE json_extract(j.value, '$.llave') = ?2)
      OR EXISTS (SELECT 1 FROM json_each(coalesce(json_extract(p.publica, '$.adjuntos'), '[]')) j WHERE json_extract(j.value, '$.llave') = ?2)
    ) LIMIT 1`
  )
    .bind(yo.id, llave)
    .first())

function llavesDe(adjuntos: string): string[] {
  return (JSON.parse(adjuntos) as Adjunto[]).flatMap((a) => [a.llave, ...(a.poster ? [a.poster] : []), ...(a.previa ? [a.previa] : []), ...(a.glb ? [a.glb] : []), ...(a.prueba?.evidencia ? [a.prueba.evidencia] : [])])
}

async function quitarArchivos(env: Env, llaves: string[]) {
  // R2 borra hasta mil de una vez, y una publicación con muchos comentarios con imágenes puede pasar de eso.
  for (let i = 0; i < llaves.length; i += 1000) await env.DESCARGAS.delete(llaves.slice(i, i + 1000).map((l) => `comunidad/${l}`))
}
