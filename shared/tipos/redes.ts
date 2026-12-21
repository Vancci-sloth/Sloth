/** Redes sociales donde Sloth programa los videos verticales terminados (`server/redes/`). */

/** Las redes donde Sloth programa los videos verticales terminados (`server/redes/`). Cada una es un módulo. */
export type RedId = 'tiktok' | 'instagram' | 'youtube'

/**
 * La primera cuenta de cada red: la que ya estaba conectada antes de que hubiera varias. Conserva su sesión de siempre
 * (en TikTok, el perfil `persist:redes` y `data/redes/perfil`; en Instagram, el token de la nube), y lo que se programó
 * sin `cuenta` va a ella.
 */
export const PRINCIPAL = 'principal'

/** La página del navegador integrado donde publica una cuenta de TikTok: la principal, `redes`; las demás, `redes-<id>`. */
export const paginaRedes = (cuenta = PRINCIPAL) => (cuenta === PRINCIPAL ? 'redes' : `redes-${cuenta}`)
/** Es la página de una cuenta de las redes (`paginaRedes`), no la de un hilo. */
export const esPaginaRedes = (hilo: string) => hilo === 'redes' || /^redes-[a-z0-9]{1,24}$/.test(hilo)

/**
 * Una cuenta de una red. `nombre` es el que le pones tú (para reconocerla al programar); `cuenta`, con quién está la
 * sesión abierta (`@usuario`), o `null` si falta conectarla.
 */
export interface CuentaRed {
  id: string
  nombre: string
  cuenta: string | null
  /** Estaba conectada y la red cerró la sesión: lo de su cola espera a que se vuelva a conectar. */
  sinSesion?: boolean
  /** Cuándo caduca su token (`Date.now()`), si la red lo dijo; y por qué falló la última renovación, si falló. */
  caduca?: number
  renovacion?: string
}

/**
 * El ritmo de publicación: `porDia` videos cada `cadaDias` días (contados desde `inicio`, `'2026-10-27'`), el primero a
 * las `desde` (`'12:00'`) y cada uno `cadaMin` minutos después. Lo eliges en «Mis videos»; las cuentas, en `shared/ritmo.ts`.
 */
export interface Ritmo {
  porDia: number
  cadaDias: number
  inicio: string
  desde: string
  cadaMin: number
}

/** `GET /api/redes/ritmo` y `GET /api/youtube/ritmo`: el ritmo, y qué cambiaría «Pasar al ritmo nuevo». */
export interface EstadoRitmo {
  ritmo: Ritmo
  /** Hay una cuenta conectada: sin ella no hay nada que programar, y no se enseña. */
  conectada: boolean
  /** Las publicaciones que aún no salen y cambiarían de hora. */
  cambian: number
  /** Las que ya están en una red que no deja cambiar su hora (TikTok): se quedan como están. */
  fijas: number
}

/**
 * Una red en Opciones. `cuenta` es con quién está la sesión abierta, o `null` si falta conectarla. Con `token` se conecta
 * pegando un token de su API (Instagram); con `interruptor`, encendiéndola, porque va con el canal de Opciones → YouTube
 * (YouTube Shorts); si no, iniciando sesión en la ventana de Edge.
 */
export interface Red {
  id: RedId
  nombre: string
  /** Sus cuentas, la principal primero. `cuenta`, `sinSesion`, `caduca` y `renovacion` son los de la de por defecto. */
  cuentas: CuentaRed[]
  /** La cuenta donde va lo que programas si no eliges otra. */
  defecto: string
  /** Deja conectar más de una cuenta (YouTube Shorts va con el canal de Opciones → YouTube: una sola). */
  varias: boolean
  cuenta: string | null
  ritmo: Ritmo
  token: boolean
  interruptor?: boolean
  /** Estaba conectada y la red cerró la sesión: lo de su cola espera a que se vuelva a conectar. */
  sinSesion?: boolean
  /** Conectándola en la app, fuiste a entrar con Google: eso va en una ventana de Edge, y la sesión pasa sola a la app. */
  enEdge?: boolean
  /** Va por la nube (Instagram) y aún no hay una: primero se monta en tu cuenta de Cloudflare. */
  sinNube?: boolean
  /** Cuándo caduca su token (`Date.now()`), si la red lo dijo; y por qué falló la última renovación, si falló. */
  caduca?: number
  renovacion?: string
}

/** Lo que cada estilo pide al publicar: los hashtags que van siempre (sin `#`). */
export interface RedesDelEstilo {
  tags: string[]
}

/**
 * El texto de un video antes de programarlo: lo escribe Claude (u OpenCode, sin Claude) y se puede cambiar. Si ninguno
 * pudo, va vacío para escribirlo a mano, y `aviso` dice por qué.
 */
export interface Borrador {
  ruta: string
  texto: string
  tags: string[]
  aviso?: string
  /** Lo que YouTube pide declarar de cada video (en Shorts se marca al programar, como en los largos). */
  infantil?: boolean
  sintetico?: boolean
}

/**
 * Un video en una red: en `cola` espera su turno; `programado` sale solo a la hora `cuando` (`'2026-10-12 16:00'`), y
 * `publicado` es que la red dijo que ya salió. `descartado` es que lo quitaste (de la cola, o tras fallar): «Programar los
 * que faltan» no lo vuelve a poner hasta que lo deshagas. `ref` es el nombre que le da Sloth antes del primer intento (en
 * Instagram, el del video en la nube de Sloth), para reintentarlo sin subirlo otra vez. `huella` identifica el contenido
 * del video (ver `huella()` en `server/disco.ts`). `captura` es lo que se veía en la página de la red cuando falló
 * (`data/redes/fallos/<captura>`).
 */
export interface Publicacion extends Borrador {
  red: RedId
  /** La cuenta de la red donde va (`CuentaRed.id`). Sin ella, la principal: lo de antes de que hubiera varias. */
  cuenta?: string
  cardId?: string
  huella: string
  cuando?: string
  ref?: string
  /** El día del primer intento con esta `ref` (`'2026-10-16'`): un reintento busca en la red desde ese día, no solo hoy. */
  desde?: string
  estado: 'cola' | 'subiendo' | 'programado' | 'publicado' | 'error' | 'descartado'
  error?: string
  captura?: string
  t: number
}

/**
 * Las marcas de redes de unos videos: las rutas de los verticales y, por ruta, lo que ya se hizo con cada uno en cada red
 * (un video copiado en otra carpeta cuenta como el mismo). `redes` son las que tienen la sesión abierta. `otraVersion`:
 * los que se volvieron a exportar después de programar la versión de antes, que sigue en la red. `programados`: los que ya
 * están en todas las redes conectadas, cuyo archivo ya no hace falta. `calendario`: cómo va cada red conectada, día a día.
 */
export interface MarcasDeRedes {
  verticales: string[]
  publicaciones: Record<string, Publicacion[]>
  redes: RedId[]
  otraVersion: string[]
  programados: string[]
  calendario: CalendarioRed[]
  /** Las cuentas conectadas de cada red, para elegir en cuál va cada video. La primera es la de por defecto. */
  cuentas: Partial<Record<RedId, { id: string; nombre: string }[]>>
  /** Sloth sube algo ahora por el navegador de las redes (TikTok): Mis videos lo enseña mientras tanto. */
  enNavegador?: boolean
  /** La página del navegador integrado donde sube (`paginaRedes`), la de la cuenta que se está subiendo. */
  paginaNavegador?: string
}

/**
 * El calendario de una red, de hoy al último día con algo: los videos de cada día (`dia`, `'2026-10-12'`), cada uno con
 * su hora y cómo va, de los `porDia` del ritmo, y el primer hueco libre (`siguiente`, `'2026-10-16 16:00'`), donde va el
 * siguiente que programes.
 */
export interface CalendarioRed {
  red: RedId
  /** La cuenta de ese calendario: cada una tiene sus huecos. `nombre`, para distinguirlas si la red tiene varias. */
  cuenta: string
  nombre?: string
  porDia: number
  dias: { dia: string; videos: { cuando: string; estado: Publicacion['estado'] }[] }[]
  siguiente: string
}

/** `GET /api/redes/estilos/<id>`: sus ajustes y las marcas de redes de sus videos. */
export interface RedesEstilo extends MarcasDeRedes {
  ajustes: RedesDelEstilo
}

/**
 * Lo que pide atención en redes, para el aviso de la barra lateral: lo que falló, por estilo, las redes que perdieron la
 * sesión, y si `redes.json` está dañado. `sinVideo`: lo que falló o se reintenta en una red que guarda el video
 * (Instagram) y ya no está en el disco; no sale en la galería, así que se ve en Opciones → Redes.
 */
export interface AvisoRedes {
  fallos: { cardId: string; titulo: string; n: number }[]
  sinVideo: Publicacion[]
  sinSesion: RedId[]
  roto?: string
}

/**
 * Cómo quedó lo que mandaste a programar, cuando ya no trabaja ninguna cola, por video: `bien`, ya en todas sus redes;
 * `fallaron`, en alguna; `esperan`, siguen en la cola (fuera del calendario de su red, o con su sesión cerrada).
 */
export interface TandaRedes {
  bien: number
  fallaron: number
  esperan: number
  redes: RedId[]
}
