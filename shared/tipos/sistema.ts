/** Sistema: opciones, agentes, requisitos, licencia, celular, navegador integrado, Electron, disco, equipo y WebSocket. */
import type { TrabajoYT } from './ideas.ts'
import type { AvisoRedes, TandaRedes } from './redes.ts'
import type { AgentEvent, AvanceCorto, Card, FileDraft, Model, SessionMeta } from './sesiones.ts'

/** Una dirección de esta computadora a la que puede llegar el celular: la red de la casa, Tailscale u otra. */
export interface DireccionCelular {
  ip: string
  /** El nombre de su red en el sistema («Wi-Fi», «Ethernet», «Tailscale»). */
  red: string
  tipo: 'casa' | 'tailscale' | 'otra'
  url: string
}

/** `GET /api/celular`: la puerta del celular (`server/celular.ts`, ADR 0025). `enlace` es lo que lleva el QR. */
export interface Celular {
  activo: boolean
  escuchando: boolean
  puerto: number
  llave: string
  direcciones: DireccionCelular[]
  enlace: string
  error?: string
}

/** Lo que enseña la pantalla de Opciones. De una llave solo viaja el final, para reconocerla. */
export interface Opciones {
  /** La de la API de YouTube (Data API v3), opcional: la sección Ideas saca con ella fechas y comentarios. */
  youtube: { final: string } | null
  /** Las de Pexels y Pixabay, gratis y opcionales: fotos y clips de stock en los videos (`video-base/scripts/stock.py`). */
  pexels: { final: string } | null
  pixabay: { final: string } | null
  /**
   * Un token de Meta (inicio de sesión con Facebook), opcional: Ideas lee con él los Reels de otras cuentas y los tuyos
   * (`server/ideas/instagram.ts`). `caduca`, si Meta lo dice. No es el token de la nube, que publica.
   */
  meta: { final: string; caduca?: number } | null
}

/**
 * El navegador de tu computadora donde se entra con Google, que no deja hacerlo dentro de la app (`server/chromium.ts`).
 * `elegido`: el programa del que elegiste en Opciones, o `null` si lo toma Sloth; `automatico`: el nombre del que toma
 * entonces, o `null` si no hay ninguno; `lista`: los instalados que sirven.
 */
export interface NavegadorDeFuera {
  elegido: string | null
  automatico: string | null
  lista: { exe: string; nombre: string }[]
}

/** La tarjeta de un enlace pegado en el inicio (`server/enlaces.ts`). Sin título, se enseña solo el sitio, o nada. */
export interface Enlace {
  url: string
  sitio: string
  titulo?: string
  imagen?: string
  autor?: string
}

/** `GET /api/claude/version` (y la de Codex y OpenCode): la versión que trae Sloth. `null` si no está instalado. */
export interface VersionClaude {
  instalada: string | null
}

/**
 * `GET /api/agentes/al-dia`: los agentes ya bajados que tienen versión nueva (`de` → `a`), mientras se ponen al día, en
 * cuál va (`actualizando`), y lo que falló la última vez. Lo enseña «Actualizar los agentes», arriba del hilo nuevo.
 */
export interface AgentesAlDia {
  nuevos: { id: string; nombre: string; de: string; a: string; pesa: string }[]
  actualizando?: string
  error?: string
}

/**
 * `GET /api/agentes`: si el programa de un agente ya se bajó (`server/agentes.ts`). Se baja la primera vez que alguien
 * lo elige; `pesa` lo dice antes.
 */
export interface EstadoAgente {
  nombre: string
  instalado: boolean
  instalando: boolean
  error?: string
  pesa: string
}

/**
 * `GET /api/requisitos`: algo que las skills necesitan fuera de Sloth (FFmpeg, Python…). `detalle` es la versión que se
 * encontró o lo que falta; `aMano`, cómo conseguirlo cuando Sloth no lo puede instalar.
 */
export interface Requisito {
  id: string
  nombre: string
  para: string
  listo: boolean
  /** Lo que se encontró (la versión) o lo que falta; mientras se instala, en qué va («Bajando torch (3,4 GB)»). */
  detalle?: string
  instalable: boolean
  aMano?: string
  /** Sin ella todo funciona, peor (la cuenta de ChatGPT): no cuenta como algo que falta. */
  opcional?: boolean
  estado?: 'esperando' | 'instalando'
  error?: string
}

/**
 * `GET /api/claude/cuenta`: con qué cuenta trabaja Claude Code en esta computadora. `conectando` es el inicio de sesión en
 * curso, con el enlace de respaldo por si el navegador no se abrió; `error`, por qué falló el último.
 */
export interface CuentaClaude {
  conectada: boolean
  /** El correo de la cuenta, o de dónde sale la llave de API. */
  quien?: string
  /** `pro`, `max`… */
  plan?: string
  /** `codigo`: el que OpenCode pide confirmar en su página al autorizar. `arranque`: el agente aún arranca (`Arranque.tsx`). */
  conectando?: { url?: string; codigo?: string; arranque?: { desde: number; dura: number } }
  error?: string
  /** La llave de API guardada, si la hay (`server/acceso.ts`); `activa`, si se paga con ella en vez de con la cuenta. */
  llave?: LlaveAgente
  /** OpenCode recuerda cada cuenta que se conectó, y trabaja con la activa: así se cambia de una a otra. */
  cuentas?: { id: string; quien: string; activa: boolean }[]
  /** Dónde se ven el saldo y el uso de la cuenta, en su página (OpenCode). */
  uso?: string
  /**
   * Pi: las llaves de API guardadas en Sloth (de Claude, ChatGPT, DeepSeek) que puede usar, y si se las da. Sin dárselas no
   * las ve (`server/acceso.ts`).
   */
  llavesSloth?: { usar: boolean; de: string[] }
}

export interface LlaveAgente {
  final: string
  activa: boolean
  /** Claude: la dirección compatible con la API de Anthropic adonde va la llave, si no es la de Anthropic. */
  direccion?: string
}

/**
 * `GET /api/claude/limites` y `/api/codex/limites`: cuánto va de cada límite del plan (sesión, semana, por modelo).
 * Sin ventanas si el proveedor no informa límites de plan (por ejemplo, con una llave de API).
 */
export interface LimitesClaude {
  /** `uso`, de 0 a 100; `reinicia`, la fecha ISO en que vuelve a cero; `dura`, los minutos de la ventana, si se saben (`shared/ritmo-limite.ts`). */
  ventanas: { nombre: string; uso: number; reinicia?: string; dura?: number }[]
  /** Se paga con la llave de API (`server/acceso.ts`): no hay plan ni límites que enseñar. */
  llave?: boolean
}

/** Lo que el servidor empuja por el WebSocket. */
export type ServerPush =
  | { type: 'events'; sessionId: string; from: number; events: AgentEvent[] }
  | { type: 'draft'; sessionId: string; draft: FileDraft }
  | { type: 'session'; session: SessionMeta }
  | { type: 'removed'; sessionId: string }
  | { type: 'cards'; cards: Card[] }
  /** El catálogo de modelos, cuando llega: `/api/state` no lo espera. */
  | { type: 'models'; models: Model[] }
  /** Panel de etapas: cambió algo de la carpeta de un hilo, y su avance se vuelve a pedir. */
  | { type: 'etapas'; sessionId: string }
  /** Barra lateral: el video de un hilo avanzó (o se miró por primera vez). */
  | { type: 'avance'; sessionId: string; avance: AvanceCorto }
  /** Ideas: con `trabajo`, un paso de la investigación; sin él, cambió un archivo de la carpeta del canal. */
  | { type: 'ideas'; canalId: string; trabajo?: TrabajoYT }
  /** Redes: cambió algo de lo programado (va cada vez que se guarda), con lo que pide atención; con `acabo`, al terminar lo que mandaste. */
  | { type: 'redes'; aviso: AvisoRedes; acabo?: TandaRedes }
  /** Comunidad: se publicó algo desde esta computadora fuera de la sección (desde un hilo, o el agente). */
  | { type: 'comunidad' }
  /** La máquina va muy cargada (`server/carga.ts`): el aviso para quien la usa, o `null` cuando vuelve a lo normal. */
  | { type: 'carga'; aviso: string | null }

/**
 * La clave de la app que se vende (`server/licencia.ts`), en `GET /api/licencia`: una cuenta gratis o un apoyo. Sin
 * `clave`, nunca creó cuenta ni apoyó en esta computadora; con `enlace`, espera el pago.
 */
export interface Licencia {
  activa: boolean
  clave?: string
  email?: string
  /**
   * `mensual`, `anual` (pagado de una vez, por `meses`) o `unico` (de una vez, vale un mes): un apoyo; `gratis`: uno de
   * los lugares gratis de por vida (de cuando Sloth se vendía); `cuenta`: una cuenta gratis.
   */
  plan?: 'mensual' | 'anual' | 'unico' | 'gratis' | 'cuenta'
  /**
   * Cuántos meses vale el anual: 12, o 6 el de 6 meses, que el cobro manda como `anual` para que la app de antes, que no
   * lo conoce, lo enseñe como un apoyo pagado de una vez. Un cobro de antes no lo dice: 12.
   */
  meses?: number
  /** Lo que se cobra cada mes o cada año, en la moneda con que empezó el apoyo. */
  monto?: number
  /**
   * `pending` (sin pagar), `authorized`, `paused` o `cancelled`;
   * `gratis`; o `pagado`, un año pagado de una vez que no se renueva solo.
   */
  estado?: string
  /** Hasta cuándo está pagada (ISO): el próximo cobro o, cancelada o pagada de una vez, cuando se cierra. */
  pagadaHasta?: string
  /** El folio de su cancelación, si la canceló. */
  folio?: string
  /** De las primeras personas que apoyaron: fundadora para siempre, aunque cancele. */
  fundador?: boolean
  error?: string
}

/** La versión de esta app y, si la hay, la nueva y cómo va su descarga (electron/main.ts). */
export interface ActualizacionSloth {
  actual: string
  nueva?: string
  /** Lo que trae la nueva, en un renglón: se ve al pasar el cursor sobre «Actualizar». */
  novedad?: string
  /** De 0 a 1 mientras baja; 1, ya bajó y Sloth se cierra para ponerla. */
  avance?: number
  /** Bajando, se fue el internet: sigue sola cuando vuelva. */
  sinRed?: boolean
  error?: string
  /** En Mac sin firma de Apple: «Actualizar» abre su descarga en el navegador, y se instala encima. */
  aMano?: boolean
}

/** Lo que la ventana de Sloth (electron/preload.ts) le da a la interfaz como `window.sloth`. En un navegador no está. */
export interface PuenteSloth {
  /** La de Mac con macOS 12 (Electron 43): al abrirla, el aviso de lo que puede no andar ahí (`AvisoMacViejo`). */
  macViejo?: boolean
  actualizacion(): Promise<ActualizacionSloth>
  /** Baja la versión nueva y la pone: Sloth se cierra y se vuelve a abrir. */
  actualizar(): Promise<ActualizacionSloth>
  /** La ventana al frente (al pulsar un aviso). */
  traer(): void
  /** La barra de título y el fondo de la ventana, del color del tema (`web/src/temas.ts`). No está en una ventana de antes. */
  pintar?(fondo: string, claro: boolean): void
  /**
   * Empieza a arrastrar fuera de Sloth un archivo de esta computadora, por su ruta entera (electron/arrastre.ts): se
   * llama desde `dragstart`, cancelando el arrastre de la página. No está en una ventana de antes.
   */
  arrastrar?(ruta: string): void
  /** Si Sloth está anclada a la barra de tareas; `null` donde no se puede ofrecer (fuera de la app instalada en Windows). */
  anclada(): Promise<boolean | null>
  /** Pide a Windows anclarla, que pregunta en su ventana. `windows`: Windows no dejó pedirlo. */
  anclar(): Promise<'anclada' | 'no' | 'windows'>
  /** El navegador integrado de cada hilo. No está en una ventana de antes de que existiera. */
  navegador?: PuenteNavegador
  /** Dónde está lo pesado y llevarlo a otro disco (electron/mudanza.ts). No está en una ventana de antes. */
  disco?: {
    /** La carpeta de tus videos; `null` fuera de la app instalada. */
    donde(): Promise<string | null>
    /** Pregunta dónde, lo lleva y vuelve a abrir Sloth. Devuelve por qué no se pudo, si fue antes de empezar. */
    llevar(): Promise<{ error?: string }>
  }
}

/**
 * La página del navegador integrado donde Sloth publica en TikTok (`server/redes/navegador.ts`), como si fuera otro
 * hilo. Tiene su propio perfil: la sesión de las redes no la tienen los agentes.
 */
export const NAVEGADOR_REDES = 'redes'

/**
 * La página del navegador integrado donde Sloth genera las voces en Google AI Studio (`server/voz/`), con la sesión de
 * Google del usuario en su propio perfil: tampoco la tienen los agentes.
 */
export const NAVEGADOR_VOZ = 'voz'

/**
 * La página de un hilo en el navegador integrado (electron/navegador.ts). `url` vacía: aún no abrió nada. `agente`: el
 * agente la está usando. `error`: por qué no abrió la última dirección. `zoom`: el de la página, 1 sin zoom. `icono`: el
 * de su sitio. Una pestaña más de un hilo es otra página, con `hilo` como `<hilo>~<n>` (`web/src/Navegador.tsx`).
 */
export interface EstadoNavegador {
  hilo: string
  url: string
  titulo: string
  cargando: boolean
  atras: boolean
  adelante: boolean
  agente: boolean
  zoom: number
  /** La silenciaste a mano; además, una página que no se ve nunca suena (`electron/audio-navegador.ts`). */
  silenciado?: boolean
  icono?: string
  /** Estás entrando con Google en este navegador (Edge o Chrome): Google no deja hacerlo dentro de la app. */
  google?: string
  error?: string
}

/** El tamaño fijo de una página, en sus píxeles: se dibuja encogido si no cabe en su caja. */
export interface PantallaNavegador {
  ancho: number
  alto: number
}

export type AccionNavegador = 'atras' | 'adelante' | 'recargar' | 'parar' | 'fuera' | 'acercar' | 'alejar' | 'zoomNormal' | 'menu' | 'cerrar' | 'silenciar'

export interface PuenteNavegador {
  /**
   * Pone la página del hilo en `caja` (en píxeles de la interfaz), encima de todo; sin hilo, la esconde. Con `pantalla`,
   * la página mide eso y se encoge a la caja; sin ella, mide lo que la caja.
   */
  ver(hilo: string | null, caja?: { x: number; y: number; width: number; height: number }, pantalla?: PantallaNavegador | null): void
  ir(hilo: string, url: string): void
  hacer(hilo: string, accion: AccionNavegador): void
  /** Cada cambio de cualquier página. Devuelve con qué dejar de oír. */
  oir(cb: (e: EstadoNavegador) => void): () => void
  /** Una página pide abrir una dirección en otra pestaña. Devuelve con qué dejar de oír. No está en una ventana de antes. */
  oirPestana?(cb: (hilo: string, url: string) => void): () => void
  /**
   * Con el foco en la página, Ctrl+L (`direccion`) o Ctrl+F (`buscar`): son del panel. Devuelve con qué dejar de oír.
   * Esto y lo de buscar no están en la web ni en una ventana de antes.
   */
  oirTecla?(cb: (hilo: string, tecla: 'direccion' | 'buscar') => void): () => void
  /** Busca en la página; vacío, deja de buscar. `seguir`: la siguiente (o la anterior, sin `adelante`) de lo ya buscado. */
  buscar?(hilo: string, texto: string, adelante?: boolean, seguir?: boolean): void
  /** En cuál va y cuántas veces está lo buscado. Devuelve con qué dejar de oír. */
  oirHallados?(cb: (hilo: string, va: number, hay: number) => void): () => void
  estados(): Promise<EstadoNavegador[]>
}

/**
 * Lo que la web le hace a la página de un hilo (ADR 0025, `server/navegador-remoto.ts`): ahí no hay vista nativa, así
 * que se ve en capturas y se usa con esto. `x` e `y`, en píxeles CSS de la página.
 */
export type EntradaNavegador =
  | { tipo: 'clic'; x: number; y: number }
  | { tipo: 'rueda'; x: number; y: number; dx: number; dy: number }
  | { tipo: 'texto'; texto: string }
  | { tipo: 'tecla'; tecla: TeclaNavegador }

/** Las teclas que no son texto y que la web manda una a una. */
export const TECLAS_NAVEGADOR = ['Enter', 'Backspace', 'Tab', 'Escape', 'Delete', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'] as const
export type TeclaNavegador = (typeof TECLAS_NAVEGADOR)[number]

/** Lo que se puede borrar sin perder nada tuyo, en Opciones → Espacio en disco (`server/espacio.ts`). */
export type IdEspacio = 'temporales' | 'renders' | 'modulos' | 'caches' | 'perfiles' | 'fuentes' | 'python' | 'adjuntos'

export interface GrupoEspacio {
  id: IdEspacio
  nombre: string
  /** Qué es y qué pasa si se borra, en una frase. */
  detalle: string
  bytes: number
  cuantos: number
  /** Si Sloth lo borra solo (cada 6 horas) y entra en «Liberar»: lo demás se borra uno por uno, con su botón. */
  seguro: boolean
}

/** Lo que ocupan en el disco las carpetas de un hilo (`server/espacio.ts`): lo que se iría con «Eliminar también sus videos». */
export interface HiloEnDisco {
  hilo: SessionMeta
  bytes: number
}

export interface EspacioHilos {
  /** Los que más ocupan, de mayor a menor. */
  hilos: HiloEnDisco[]
  /** Si la medida se cortó por tardar demasiado: faltan hilos, o alguno pesa más de lo que dice. */
  parcial?: boolean
}

export interface Espacio {
  /** Bytes libres y totales del disco de tus videos. */
  libre: number
  total: number
  grupos: GrupoEspacio[]
  /** Lo que se acaba de borrar, al liberar. */
  liberado?: number
}

/**
 * Con qué se transcribe la voz (`python/procesos/parakeet.py`): Whisper en una NVIDIA, o Parakeet en el procesador, con el
 * alineador de torch (`parakeet`) o sin torch (`parakeet-solo`, en los Mac con Intel).
 */
export type MotorVoz = 'whisper' | 'parakeet' | 'parakeet-solo'

/** Opciones → Tu equipo (`server/equipo.ts`): qué tiene esta computadora y cuánto tarda cada cosa en ella. */
export interface Equipo {
  procesador: string
  hilos: number
  /** Bytes. */
  memoria: number
  /** La tarjeta de video, si se supo cuál. */
  tarjeta?: string
  /** Con qué transcribe hoy la voz; null si aún no está el Python de Sloth. */
  motor: MotorVoz | null
  /** Si su Python de Sloth es el de CUDA: Whisper va en la tarjeta (si no, en el procesador, hasta bajar Parakeet). */
  nvidia: boolean
  /** Lo medido de la voz: segundos de trabajo por segundo de voz (`veces`) y de cargar el motor (`carga`). */
  voz?: { motor: MotorVoz; veces: number; carga: number; fecha: string }
  /** Lo medido del render final, a tamaño completo: cuadros por segundo. */
  render?: { cuadros: number; fecha: string }
  /** Con qué dibuja el 3D el Chrome del render; `software`, sin la tarjeta (muy lento). */
  tresD?: { nombre: string; software: boolean }
  /** Cuántos videos de un lote trabajan a la vez. */
  aLaVez: number
  /**
   * Si hay algo que la haría más rápida: Parakeet en una sin NVIDIA que aún transcribe con Whisper. Lo ofrece el aviso
   * del hilo nuevo; `estado`, `paso` y `error`, mientras se baja y si falló.
   */
  mejora?: { estado?: 'instalando' | 'esperando'; paso?: string; error?: string }
  midiendo: boolean
  /** Por qué no se pudo medir la última vez. */
  error?: string
}

/** Una llave guardada de un proveedor de video UGC (`shared/ugc.ts`, `server/ugc.ts`). Se pueden tener varias, como las cuentas de Claude. */
export interface LlaveUgc {
  /** Su hueco, de 1 a `LLAVES_UGC`. La 1 es la de siempre, la que leen las skills. */
  n: number
  /** Sus últimos cuatro, lo único de la llave que sale de la computadora. */
  final: string
  /** Lo que contó su API la última vez, en una línea. */
  estado?: string
  /** Lo mismo en números, para el bloque de cuenta y su barra de uso. */
  datos?: import('../ugc.ts').DatosUgc
}

/** Lo que Opciones ve de un proveedor UGC: sus llaves, cuál usa Sloth y si sabe probarlas contra su API. */
export interface CuentaUgc {
  llaves: LlaveUgc[]
  /** Con cuál trabaja Sloth ahora mismo. */
  activa?: number
  prueba: boolean
  /** Si este proveedor deja entrar con su cuenta además de con llave (`server/ugc-oauth.ts`). */
  oauth?: boolean
  /** Si ya hay una sesión suya abierta en esta computadora. */
  entrado?: boolean
}
