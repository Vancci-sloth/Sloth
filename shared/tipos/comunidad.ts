/** Comunidad, tienda de estilos, fondo, reparto, rifas, dictado y mejoras. */
import type { Ficha3DComunidad } from './medios.ts'
import type { GuiaEstilo, PruebaEstilo } from './sesiones.ts'

/** De dónde sale una mejora pedida desde un hilo (el símbolo de su agente): el hilo y lo que pasó (lo que elegiste, o el error). */
export interface OrigenMejora {
  hilo: string
  titulo: string
  cita?: string
}

/** Lo que el agente del hilo (o Claude, sin hilo) propone al ayudarte a decir algo (`POST /api/comunidad/redactar`). */
export interface AyudaMejora {
  /** Lo que entendió que pasó o que quieres, en llano. */
  entendi: string
  /** El texto propuesto. */
  mejora: string
  /** Lo que le falta saber para decirlo bien (0 a 2). */
  preguntas: string[]
}

/**
 * Las secciones de la comunidad (`licencias/src/comunidad.ts`). En Anuncios solo publica el creador. En Estilos va un
 * estilo empaquetado y en Modelos 3D, un modelo: los dos esperan a que el creador los apruebe.
 */
export type CategoriaComunidad = 'general' | 'hice' | 'ayuda' | 'mejoras' | 'estilos' | 'modelos' | 'anuncios'
/** Cómo se ordena el feed: por actividad, lo último publicado o, solo el creador, lo que no ha contestado. */
export type OrdenComunidad = 'actividad' | 'recientes' | 'sin-contestar'

/** Lo que los demás ven de un miembro de la comunidad. */
export interface Autor {
  id: string
  nombre: string
  /** La URL de su foto. */
  foto?: string
  /** El creador de La Fábrica. */
  creador?: boolean
  /** Fundador (mientras tenga pagado el precio de Fundador), Donador PRO (`grande`) o Apoya, mientras apoya. */
  insignia?: 'fundador' | 'grande' | 'apoya'
  /** Solo en tu perfil: si sales en los créditos de lafabrica.invalid (los Fundadores que lo piden). */
  creditos?: boolean
}

/** Una imagen o un video de una publicación. `llave` es su nombre en la comunidad y `url`, de donde se carga. */
export interface AdjuntoComunidad {
  /**
   * `estilo`: un estilo tuyo empaquetado (`server/estilos.ts`), solo en la sección Estilos. `modelo`: un modelo 3D de tu
   * biblioteca empaquetado (`server/modelos3d-comunidad.ts`), solo en Modelos 3D.
   */
  tipo: 'imagen' | 'video' | 'estilo' | 'modelo'
  llave: string
  url: string
  /** El nombre del estilo o del modelo. */
  nombre?: string
  /** Del modelo: su ficha, que se ve sin bajar su paquete. */
  modelo?: Ficha3DComunidad
  /** El estilo de la comunidad del que salió este (su publicación): así cuenta como su variante (`licencias/src/tienda.ts`). */
  de?: string
  /** Cómo se usa el estilo: en Estilos no se publica sin ella (`shared/guia.ts`). */
  guia?: GuiaEstilo
  /** Lo que costó hacer el video con que se enseña: en Estilos no se publica sin ella (`shared/guia.ts`). */
  prueba?: PruebaEstilo
  /** La portada de un video: su llave y su URL. */
  poster?: string
  posterUrl?: string
  /**
   * El adelanto del video de un estilo: mudo, chico y de unos segundos, con tramos de todo el video. Es lo que se mueve
   * en el muro de la tienda (`web/src/Tienda.tsx`); sin él, se mueve el principio del video.
   */
  previa?: string
  previaUrl?: string
  vertical?: boolean
  /**
   * Del modelo 3D: el modelo quieto en su foto, para girarlo en su publicación (`.glb`, que exporta el visor de su autor
   * al compartirlo). Su llave y su URL. Los compartidos antes traen su vuelta en video.
   */
  glb?: string
  glbUrl?: string
}

/** Una publicación de la comunidad. Las fechas, en ISO. */
export interface PublicacionComunidad {
  id: string
  autor: Autor
  categoria: CategoriaComunidad
  titulo: string
  texto: string
  adjuntos: AdjuntoComunidad[]
  fijada: boolean
  /** Solo en Mejoras: cómo va, según el creador. */
  estado?: 'haciendo' | 'hecha'
  creada: string
  editada?: string
  /** Lo último que pasó en ella: se publicó o se comentó. Ordena el feed. */
  actividad: string
  likes: number
  /** Si te gusta a ti. */
  megusta: boolean
  comentarios: number
  ultimoComentario?: string
  /** Los últimos que comentaron (hasta 5), el más reciente primero, para enseñar sus caras. */
  comentaron: Autor[]
  /** Cuántos la reportaron. Solo lo ve el creador; con 3 o más, los demás ya no la ven hasta que la revise. */
  reportes?: number
  /** Un estilo o un modelo 3D que aún no se aprueba: solo lo ven quien lo compartió y el creador. */
  porAprobar?: true
  /**
   * Un estilo pre-aprobado por La Fábrica (ADR 0024): el creador le hizo la prueba, le completó lo que faltaba y le arregló sus
   * errores. Ya lo ve toda la comunidad; su autor lo deja así («Así está bien») o manda otra versión.
   */
  preaprobada?: true
  /**
   * Solo a su autor y al creador, de un estilo en revisión: la comunidad sigue viendo la versión de antes, que ya estaba a
   * la vista, hasta que se apruebe esta.
   */
  publicaAun?: true
  /**
   * Un estilo al que le falta algo de lo que lleva todo estilo de la comunidad (`faltaEnEstilo` en `shared/guia.ts`): no
   * sale en la tienda hasta que su autor lo complete. Solo lo ven él, en rojo, y el creador.
   */
  incompleto?: string[]
}

export interface ComentarioComunidad {
  id: string
  autor: Autor
  texto: string
  creada: string
  /** El comentario al que responde, siempre uno de primer nivel. */
  responde?: string
  /** Sus imágenes, si las lleva. */
  adjuntos?: AdjuntoComunidad[]
  likes: number
  megusta: boolean
  /** Como en `PublicacionComunidad`. */
  reportes?: number
}

/**
 * Un estilo tuyo que la revisión de la comunidad ya leyó y no aprobó, con lo que te contestó de la versión que mandaste
 * (`GET /api/comunidad/estilo/revisados`, `revisadoDe` en `server/comunidad.ts`). Deja de serlo cuando lo vuelves a
 * compartir o se aprueba. La Fábrica lo dice en el menú, en un aviso y en su estilo (`web/src/EstiloRevisado.tsx`).
 */
export interface EstiloRevisado {
  /** Su card en esta computadora. Sin ella (se compartió desde otra, o ya la borraste) se abre su publicación. */
  cardId?: string
  titulo: string
  publicacion: string
  /** El comentario con la respuesta: por él se recuerda que ya viste el aviso. */
  comentario: string
  cuando: string
  /** Lo que tiene que arreglar para aprobarse, cada cosa como la dijo la revisión. */
  falta: string[]
  /** Lo que lo mejoraría y no lo frena. */
  sugerencias: string[]
}

/** Lo que le pasó a lo tuyo en la comunidad: te comentaron, te respondieron, te dieron me gusta… */
export interface AvisoComunidad {
  id: string
  /**
   * `incompleto`: a un estilo tuyo le falta algo de lo que lleva todo estilo, y no sale en la tienda hasta que lo completes.
   * `preaprobado`: La Fábrica lo probó, lo completó y lo arregló, y ya lo ve toda la comunidad.
   */
  tipo: 'comento' | 'respondio' | 'gusta' | 'gustaComentario' | 'estado' | 'reporte' | 'anuncio' | 'estilo' | 'aprobado' | 'preaprobado' | 'incompleto'
  de: Autor
  publicacion: string
  /** El título de la publicación, o el principio de su texto. */
  sobre: string
  comentario?: string
  /** El estado nuevo de una mejora, o el motivo de un reporte. */
  texto?: string
  creado: string
  leido: boolean
}

/** La votación de qué sigue en el roadmap: cada meta con sus votos (el de un Fundador vale dos) y la que votaste. */
export interface RoadmapComunidad {
  metas: { id: string; titulo: string; votos: number }[]
  mio?: string
}

/** `GET /api/comunidad`: quién eres, los números de la comunidad y una página del feed. */
export interface FeedComunidad {
  /** Con lo que llevas hecho, para «Comienza aquí». */
  yo: Autor & { publicaciones: number; comentarios: number; /** Apoya a La Fábrica ahora: entra a los estilos de la comunidad. */ apoya?: boolean }
  /** Las licencias activas. */
  miembros: number
  /** Las que abrieron La Fábrica en las últimas 24 horas. */
  activos: number
  /** Tus avisos sin leer. */
  avisos: number
  roadmap: RoadmapComunidad
  publicaciones: PublicacionComunidad[]
  /** Hay otra página. */
  mas: boolean
}

/** Un premio de la rifa que ganaste y aún no ves en tu Fábrica (`GET /api/comunidad/avisos?cuenta` y `/rifa`). */
export interface RifaGanada {
  rifa: string
  premio: string
  /** Los créditos de voz que te llevas; 0, un premio que el creador te da a mano. */
  creditos: number
  /** Ya están en tu cuenta. */
  entregados: boolean
}

/** El fondo de la comunidad (`licencias/src/fondo.ts`): `GET /api/comunidad/fondo`. */
export interface FondoComunidad {
  /** El periodo que se reparte junto: un mes ('2027-01'); el primero junta del 15 de noviembre al fin de diciembre de 2026. */
  periodo: string
  /** «enero de 2027»; el primero, «noviembre y diciembre de 2026». */
  mes: string
  /** El primer reparto, el 1 de enero de 2027: hay tiempo para prepararse. */
  primero?: true
  /** En el primero, desde cuándo cuenta lo que entra, en ISO: lo cobrado antes no es del fondo. */
  desde?: string
  /** Lo que se lleva la comunidad este mes, por moneda, en unidades y del mayor al menor. Vacío: aún nada. */
  montos: { moneda: string; monto: number }[]
  /**
   * Las cuentas de cada moneda, ya hechas: lo cobrado con tarjeta, lo que se quedó Stripe, lo devuelto y el IVA; lo que
   * queda (`neto`) y la mitad para la comunidad. En unidades, todo positivo.
   */
  cuentas: { moneda: string; cobrado: number; comision: number; devuelto: number; impuesto: number; neto: number; comunidad: number }[]
  /** Cuándo cierra el periodo y se reparte (00:00 del día 1 siguiente en Ciudad de México), en ISO. */
  cierra: string
}

/** Lo tuyo en el fondo de la comunidad (`licencias/src/reparto.ts`): `GET /api/comunidad/fondo/mio`. */
export interface MiFondo {
  /** Participas: pusiste tu Binance ID, adonde se te paga. */
  participa: boolean
  /** Tu Binance ID, tapado: «••••1234». */
  binance?: string
  /** Los puntos de tus estilos en este periodo. */
  puntos: number
  /** Lo que llevas si el periodo cerrara ahora; si no participas, lo que llevarías. */
  estimado: FondoComunidad['montos']
  /** Tus partes de los periodos ya cerrados, del último al primero. */
  partes: { periodo: string; mes: string; montos: FondoComunidad['montos']; pagado?: string }[]
}

/** La parte de una persona en el reparto de un periodo. Solo la ve el creador. */
export interface ParteReparto {
  miembro: Autor
  correo: string
  /** Adónde se le paga: entero. */
  binance: string
  puntos: number
  montos: FondoComunidad['montos']
  /** De qué estilos salen sus puntos, y cuántas personas hicieron videos con cada uno. */
  estilos: { id: string; titulo: string; puntos: number; personas: number }[]
  /** Lo que conviene mirar antes de pagarle. */
  avisos: string[]
  /** Cuándo se marcó como pagada, y con qué referencia. */
  pagado?: string
  referencia?: string
}

/** El reparto del fondo de un periodo, para el creador: `GET /api/comunidad/fondo/reparto?periodo=`. */
export interface RepartoFondo {
  periodo: string
  mes: string
  /** Los periodos que hay, del primero al de hoy. */
  periodos: { id: string; mes: string }[]
  /** Ya terminó: se puede cerrar. */
  termino: boolean
  /** Cuándo se cerró. Sin él, lo demás va en vivo. */
  cerrado?: string
  /** Las cuentas del fondo; sin ellas, si Stripe no contestó. */
  fondo: FondoComunidad | null
  /** Los puntos entre los que se reparte. */
  puntos: number
  partes: ParteReparto[]
  /** Quienes tienen puntos pero no participan (no dieron su Binance ID): no se llevan nada. */
  fuera: { miembro: Autor; puntos: number }[]
}

/** Cómo se ordena la tienda de estilos: los favoritos (más me gusta), los más usados, descargados, lo que más gana este mes o lo nuevo. */
export type OrdenTienda = 'favoritos' | 'usados' | 'descargas' | 'ganando' | 'nuevos'

/** Un estilo de la tienda (`licencias/src/tienda.ts`), con sus números, que son públicos. */
export interface EstiloTienda {
  publicacion: PublicacionComunidad
  /** De siempre: computadoras que lo instalaron, videos que otras personas terminaron con él, cuántas personas y variantes. */
  descargas: number
  videos: number
  personas: number
  variantes: number
  /** Este mes, lo que cuenta para el fondo: los videos, con su tope por persona. */
  mes: { personas: number; videos: number; variantes: number; puntos: number }
  /** Si se lleva del fondo: su autor quiso participar (dio su Binance ID) y no es el creador de La Fábrica. */
  participa: boolean
  /** Lo que se llevaría del fondo si el periodo cerrara ahora; vacío si no participa. */
  estimado: FondoComunidad['montos']
  /** El estilo de la comunidad del que salió. */
  basadoEn?: { id: string; titulo: string }
}

/** `GET /api/comunidad/estilos`. */
export interface TiendaEstilos {
  estilos: EstiloTienda[]
  /** El fondo de este mes; sin él, si Stripe no contestó. */
  fondo: FondoComunidad | null
  /** Los puntos de los estilos que se llevan del fondo en este periodo. */
  puntos: number
  /** A quien no apoya: ve la tienda entera, pero no instala; y cuántos estilos hay, para la invitación a apoyar. */
  sinApoyo?: { estilos: number }
  /** Cuánto vale cada cosa, y los días que tiene que llevar una cuenta para que sus videos sumen. */
  reglas: { persona: number; video: number; tope: number; variante: number; dias: number }
}

/** Solo el creador: las pruebas de los videos de un estilo en un mes (`GET /api/comunidad/estilos/pruebas`). */
export interface PruebasEstilo {
  periodo: string
  videos: {
    equipo: string
    huella: string
    /** El número de persona (las computadoras y conexiones que se tocan son una). */
    persona: number
    autor: Autor
    /** La URL de su portada. */
    prueba?: string
    descartado: boolean
    creado: string
  }[]
}

/** La rifa de la comunidad (`licencias/src/rifa.ts`), como la ve cada quien: `GET /api/comunidad/rifa`. */
export interface RifaComunidad {
  /**
   * La abierta: sin qué se rifa, que el creador elige en cada sorteo. Sigue abierta entre sorteos hasta que la cierra;
   * `ganadores`, los nombres de quienes ya ganaron en ella.
   */
  abierta?: { id: string; creada: string; participantes: number; ganadores: string[] }
  /** Ya participas en la abierta. */
  participo: boolean
  /** Ya ganaste en la abierta: lo que te llevaste (nadie gana dos veces en una rifa). */
  ganaste?: string
  /** Por qué no puedes participar (quien ya recibe los créditos de cada mes o es Fundador); sin él, puedes. */
  fuera?: string
  /** Tu correo, adonde llega el aviso si ganas. */
  correo?: string
  /** La última que se cerró con ganadores, mientras es reciente: quién ganó qué. */
  ultima?: { ganadores: { nombre: string; premio: string }[]; terminada: string }
  gane?: RifaGanada
}

/** Un ganador, como lo ve el creador en Administrador. */
export interface GanadorRifa {
  rifa: string
  externo: string
  nombre: string
  email: string
  premio: string
  creditos: number
  /** Cuándo ganó. */
  cuando: string
  estado: 'pendiente' | 'preparando' | 'enviando' | 'entregado' | 'revisar' | 'a-mano'
  correo: string | null
  visto: string | null
  error: string | null
}

/** `GET /api/comunidad/rifa/admin`, solo el creador. */
export interface RifaAdmin {
  /** Si las voces de La Fábrica ya se abrieron a todos: sin eso no se rifan créditos. */
  vozAbierta: boolean
  /** La abierta, con quién participa y, de quien ya ganó en ella, qué (`gano`). */
  abierta?: RifaComunidad['abierta'] & { lista: { externo: string; nombre: string; email: string; desde: string; fuera?: string; gano?: string }[] }
  /** Los ganadores de las últimas rifas, del más nuevo al más viejo. */
  ganadores: GanadorRifa[]
}

/** `POST /api/comunidad/rifa/sortear`: quiénes entraron a este sorteo (para la ruleta: los que aún no ganan) y quiénes ganaron qué, en orden (el premio mayor primero). */
export interface SorteoRifa {
  participantes: { externo: string; nombre: string }[]
  ganadores: { externo: string; nombre: string; premio: string }[]
}

/** `GET /api/admin/dictado`, solo el creador: cuánto se dicta con Deepgram (`licencias/src/dictado.ts`), de los últimos 30 días (UTC). */
export interface PanelDictado {
  /** El tope de cada quien al día, en minutos (el creador no tiene). */
  tope: number
  /** El primer día del periodo y hoy (`YYYY-MM-DD`). */
  desde: string
  hoy: string
  /** Los dictados abiertos ahora mismo. */
  enCurso: number
  /** Cada llave: su saldo en dólares, desde cuándo está agotada y lo que Deepgram cuenta en el periodo; `null` si no se pudo leer. */
  llaves: { nombre: string; fin: string; saldo: number | null; agotada: string | null; segundos: number | null; peticiones: number | null }[]
  /** Los días con algo dictado, del más nuevo al más viejo. */
  dias: { dia: string; segundos: number; personas: number }[]
  /** Quien dictó, de quien más a quien menos; el creador es `creador`, sin correo. */
  personas: { externo: string; email: string | null; segundos: number; hoy: number; dias: number; ultimo: string }[]
}

/** `/api/comunidad/liberar`, solo del creador: la última versión de un sistema y, mientras es solo de quien apoya, desde cuándo será de todos. */
export interface VersionLiberable {
  so: 'windows' | 'mac' | 'mac-arm64' | 'mac12' | 'linux'
  version: string
  todos?: string
}
