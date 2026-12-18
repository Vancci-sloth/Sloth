/** Cards, estilos de video, estudio, sesiones, modelos, eventos y borradores. */
import type { Proveedor } from '../providers.ts'
import type { MarcasDeRedes } from './redes.ts'

/** Una card de la pantalla de inicio. Si trae `skill`, el primer mensaje de cada sesión la invoca. */
export interface Card {
  id: string
  title: string
  description: string
  /** Nombre de la carpeta de la skill en `SKILLS` (`server/skills.ts`). */
  skill?: string
  /**
   * La versión del estilo, a la vista bajo su título: así quien lo usa sabe cuál tiene. Al cambiar la skill sube el
   * segundo número si se nota en los videos (2.0 → 2.1), y el primero si cambia a fondo, con su `cambio` (2.1 → 3.0).
   */
  version?: string
  /** Carpeta donde trabaja el agente. `{app}` es la carpeta de Sloth. Si falta, es `<trabajo>/<id>` (`carpetaTrabajo`). */
  cwd: string
  icon?: string
  /** Con varios enlaces, un video por enlace, cada uno en su hilo. */
  lote?: LoteConf
  /** Los pasos de su trabajo. Si dicen su `fase`, el hilo se ve en el estudio de video (`Estudio.tsx`). */
  etapas?: Etapa[]
  /** Si arma el video por escenas: la fase Video del estudio es entonces un editor de escenas, y estos son sus archivos. */
  editor?: EditorConf
  /** Los modelos del modo «Optimizado»: lo que medimos como mejor en cada tarea. */
  modelos?: ModelosConf
  /** Un estilo que hiciste con «Nuevo estilo» (`data/tus-cards.json`): lo pone el servidor. Se borra también en la venta. */
  tuya?: boolean
  /**
   * La voz del video. Sin esto, un estilo (con `etapas`) deja elegir en el compositor entre mandarla tú o que el agente la
   * genere en AI Studio (`shared/voz.ts`). `false`: no hay qué elegir, la voz es tu grabación a cámara o la de cada clip
   * de Veo (la frutinovela). `propia`: cómo la
   * hace el estilo si no eliges AI Studio, cuando no es mandándola tú.
   */
  voz?: false | { propia: string }
  /** Hace sus clips con `generar_video` en Google Flow: el compositor deja elegir el modelo (menú «Clips», `lineaClips`). */
  clips?: true
  /**
   * Sabe ponerle música de fondo bajo la voz (`video-base/scripts/musica.py`): el menú «Voz» deja encenderla y manda la
   * línea `Música: de fondo` (`lineaMusica`). Apagada si no la eliges; la card recuerda la última elección.
   */
  musica?: true
  /**
   * El estilo de Sloth del que partió uno tuyo (lo copió «Nuevo estilo»): pide los paquetes de Python de ese
   * (`server/requisitos.ts`) y es con el que se compara al compartirlo (`server/estilos.ts`).
   */
  basadoEn?: string
  /** Un estilo que instalaste de otro: de dónde vino. Al volver a instalarlo de ahí, se pone al día. */
  origen?: OrigenEstilo
  /**
   * Un estilo instalado de la comunidad (`origen.publicacion`) en una computadora que ya no apoya a Sloth: lo pone el
   * servidor. Lleva su candado y no hace videos hasta volver a apoyar (`web/src/SinApoyo.tsx`); los ya hechos se quedan.
   */
  bloqueada?: true
  /**
   * Un estilo tuyo que salió de uno de la comunidad (lo copió «Nuevo estilo» de uno instalado): la publicación de aquel.
   * Al compartirlo, cuenta como su variante (`licencias/src/tienda.ts`).
   */
  deComunidad?: string
  /**
   * Cómo se usa, para quien lo instala: la plantilla que se llena al compartirlo (`shared/guia.ts`). La escribe «Nuevo
   * estilo» al hacerlo y llega con uno instalado de la comunidad. Se ve bajo su nombre (`web/src/Guia.tsx`).
   */
  guia?: GuiaEstilo
  /**
   * Lo que el agente de Claude de esta card no ve: herramientas (`NotebookEdit`, `mcp__21st__bookmark`) o servidores MCP
   * enteros (`mcp__openseo`), también los del usuario. Sale de lo que sus hilos nunca usaron (`medidor economizar`, en
   * sloth-medidor): menos herramientas ofrecidas, menos contexto en cada mensaje.
   */
  sinHerramientas?: string[]
  /**
   * Una versión de Sloth cambió este estilo a fondo: quien ya lo usaba puede quedarse también con el de antes
   * (`server/anteriores.ts`).
   */
  cambio?: CambioEstilo
}

/** Lo que dice la card de un estilo de Sloth que cambió a fondo (`Card.cambio`). */
export interface CambioEstilo {
  /** El día del cambio, `AAAA-MM-DD`: lo distingue de otro y nombra el de antes («hasta el 7 nov 2026»). */
  fecha: string
  /** Qué cambió, en un párrafo y en palabras de quien hace videos: más rápido, más barato, qué se ve distinto. */
  texto: string
  /** El titular del aviso, en una línea («Sale en 5 minutos y gasta 46 veces menos»). Si falta, «Pasó a la versión N». */
  titulo?: string
  /** Dónde ver los dos lado a lado, fuera de Sloth. */
  compara?: string
  /** El mismo video hecho con el de antes y con el nuevo, que el aviso enseña lado a lado. */
  comparacion?: Comparacion
  /** Lo de la card de antes que ya no es igual (las etapas, por ejemplo); `null` quita un campo. */
  antes?: Partial<Record<keyof Card, unknown>>
}

/**
 * Los dos videos de un `cambio`, con lo mismo de entrada (pedido, guion, voz). Sus archivos van en
 * `web/public/cambios/<card>/`, ligeros (540 px de ancho): viajan dentro de la app.
 */
export interface Comparacion {
  /** Qué tuvieron igual, para que la comparación se crea. */
  nota: string
  /** Lo que mejoró, en grande: `{ valor: '10,7×', texto: 'más rápido' }`. */
  resumen?: { valor: string; texto: string }[]
  antes: LadoComparado
  ahora: LadoComparado
}

export interface LadoComparado {
  /** Ruta de la app, como `/cambios/video-explicativo/antes.mp4`. */
  video: string
  portada?: string
  /** Con qué se hizo, en pocas palabras («Opus, esfuerzo alto»). */
  detalle?: string
  /** Lo que se midió, en el mismo orden en los dos: `{ nombre: 'Tardó', valor: '53,6 min' }`. */
  cifras: { nombre: string; valor: string }[]
}

/** El aviso de una card cuyo estilo cambió y del que hay guardado el de antes (`GET /api/cards/<id>/anterior`). */
export interface EstiloAnterior {
  fecha: string
  texto: string
  compara?: string
  /** Cómo se llamará entre los tuyos si lo guardas. */
  titulo: string
  /** Si este usuario tenía el de antes y está guardado. Si no (instaló de cero), el aviso solo pide leerlo. */
  guardado: boolean
}

/** La guía de uso de un estilo compartido: los campos de su plantilla (`CAMPOS_GUIA` en `shared/guia.ts`). */
export interface GuiaEstilo {
  /** Lo que pone cada vez quien lo usa: un tema, un enlace, su grabación… */
  das: string
  /** Lo que sale: qué video, de cuánto y en qué formato. */
  entrega: string
  /** Un mensaje de ejemplo, listo para mandar. */
  ejemplo: string
  /** Lo que hace falta aparte de Sloth (cuentas, material propio), si algo. */
  necesita?: string
  /** Con qué de Sloth hace el video (`HERRAMIENTAS` en `shared/guia.ts`): solo código, Google Flow, voz generada… */
  herramientas?: string[]
  /** Los agentes con que se probó y da buen resultado. */
  agentes?: Proveedor[]
}

/**
 * La prueba de un estilo compartido: lo que costó hacer el video con que se enseña, medido en el hilo donde se hizo
 * (`server/prueba-estilo.ts`). Los números se ven en la tienda; `hilo`, su evidencia, solo su autor y el creador.
 */
export interface PruebaEstilo {
  /** El agente que hizo el video y su modelo, como lo llama su proveedor. */
  agente: Proveedor
  modelo: string
  /** Lo que costó el hilo hasta ese video, en dólares a precio de la API (con una suscripción no se cobra aparte). */
  costo: number
  /** Los segundos que trabajó el agente hasta dejarlo terminado, sin lo que esperó a quien lo usa. */
  segundos: number
  /** Cuánto dura el video. */
  video?: number
  /** El hilo, resumido: lo que se le pidió, cada turno con lo que tardó y costó, y lo que usó de Sloth. Sin sus archivos. */
  hilo?: { pedido: string; turnos: { segundos: number; costo: number; herramientas: number }[]; usa: string[] }
  /** La llave del hilo completo (`EvidenciaEstilo`), un archivo de la comunidad que solo bajan su autor y el creador. */
  evidencia?: string
}

/**
 * El hilo completo donde se hizo el video de una prueba, como lo guardó Sloth: lo que se le pidió al agente, lo que
 * contestó y lo que hizo en cada turno, hasta el video terminado. Es la evidencia de la prueba: «Ver la evidencia», en
 * la publicación del estilo, la enseña a su autor y al creador (`web/src/Evidencia.tsx`).
 */
export interface EvidenciaEstilo {
  version: 1
  titulo: string
  modelo: string
  pasos: PasoEvidencia[]
}

export type PasoEvidencia =
  | { t: 'usuario'; texto: string }
  | { t: 'agente'; texto: string }
  /** `entrada` y `salida`, recortadas: lo que se le pasó a la herramienta y lo que devolvió. */
  | { t: 'herramienta'; nombre: string; entrada: string; salida?: string; error?: true }
  | { t: 'turno'; segundos: number; costo: number; ok: boolean; error?: string }

/** De dónde vino un estilo instalado: de un archivo (sin `publicacion`) o de la comunidad, y de qué versión de Sloth. */
export interface OrigenEstilo {
  /** La publicación de la sección Estilos y la llave de su paquete. */
  publicacion?: string
  llave?: string
  /** Quién lo compartió, como se llama en la comunidad. */
  autor?: string
  /** La versión de Sloth donde se hizo. */
  sloth: string
}

/** Un modelo con su esfuerzo. `medido` dice dónde se midió; sin él, es el de por defecto. */
export interface ModeloTarea {
  model: string
  effort: string
  medido?: string
}

/**
 * `principal` es el del hilo (un id del catálogo, como `claude-opus-5-5`). `tareas` son sus subagentes, con el nombre
 * con que la skill los conoce y el modelo como lo pide la herramienta Agent (`opus`, `sonnet`, `haiku`): Sloth se los
 * pasa en la línea `Subagentes:` del primer mensaje.
 */
export interface ModelosConf {
  principal?: ModeloTarea
  tareas?: (ModeloTarea & { nombre: string; para: string })[]
  /** Lo medido con cada modelo y esfuerzo que se probó en el estilo: el hilo nuevo lo enseña junto a cada modelo. */
  porMinuto?: PorMinuto[]
}

/**
 * Lo que cuesta (a precio de la API) y tarda un minuto de video con un modelo y un esfuerzo, de lo medido: lo que costó
 * y tardó el video entre lo que dura. `medido` dice cuándo y con qué video.
 */
export interface PorMinuto {
  model: string
  effort: string
  usd: number
  minutos: number
  medido: string
}

/** Un video terminado de un estilo. Con `sessionId`, el hilo que lo hizo; sin él, es de una carpeta de fuera. */
export interface VideoHecho {
  src: string
  titulo: string
  archivo: string
  /** La ruta completa del archivo, que es como lo conocen las redes. */
  ruta: string
  t: number
  sessionId?: string
  /** El estilo (la card) del que es. */
  cardId: string
  /** Si es vertical (TikTok, Instagram) u horizontal (YouTube); sin él, no se pudo leer. */
  vertical?: boolean
  /** Cuánto dura, leído de su cabecera; sin él, no se pudo leer. */
  segundos?: number
}

/**
 * `GET /api/videos`, para «Mis videos»: los videos terminados de todos los estilos, del más nuevo al más viejo, con sus
 * marcas de redes. Sin `redes` si no hay redes, o si su archivo está dañado.
 */
export interface VideosDeTodos {
  videos: VideoHecho[]
  redes?: MarcasDeRedes
}

/** La previa de la card de un estilo: un clip mudo de pocos segundos de su último video y su primer cuadro. */
export interface Previa {
  video: string
  cuadro: string
}

/**
 * Un lote: el compositor manda cada enlace a su propio hilo, con su carpeta ya nombrada. `prefijo` va delante del nombre
 * de la carpeta de cada video, de un lote o suelto (el reel la quiere `reel-…`).
 */
export interface LoteConf {
  prefijo?: string
}

/**
 * El editor de escenas: en la fase Video del estudio, el monitor y, en todas las fases, una línea de tiempo con los
 * párrafos, las escenas y la voz. Las rutas son relativas a la carpeta de la sesión; `cuadros` lleva `{id}` donde va el
 * id de cada escena.
 */
export interface EditorConf {
  /** Las escenas: `{ parrafos: [{ id, beats: [{ id, say, v }] }] }`. */
  guion: string
  /** Los tiempos: `{ duracion, parrafos: [{ inicio }], beats: [{ id, inicio, fin, palabras: [{ t, s, e }] }] }`. */
  linea?: string
  /** El video final, el render que se ve en el monitor. */
  video?: string
  /** El cuadro renderizado de cada escena: su miniatura en la línea de tiempo. */
  cuadros?: string
  /**
   * La vista en vivo: una página que reproduce el video sin renderizarlo, en el monitor. Habla con el estudio por
   * `postMessage`: recibe `{ vivo: 'ir', t }`, `{ vivo: 'play' }` y `{ vivo: 'pausa' }`; manda `{ vivo: 'listo',
   * duracion? }` al cargar y `{ vivo: 'tiempo', t, playing }` cuando cambia. Sin ella, el monitor enseña el render o nada.
   */
  vivo?: string
  /**
   * Lo que entra en el video final (`["guion.json", "src/**", "public/**"]`): si algo de aquí cambió después del render,
   * el final quedó viejo. Los que empiezan por `!` se quitan (lo que el propio final deja dentro de una entrada). Sin
   * `entradas`, solo cuenta el guion.
   */
  entradas?: string[]
}

/**
 * Una serie de video (`skills/video-base/series/<id>.md`, o de la skill): un formato fijo del canal, que elige solo su
 * tema. `GET /api/cards/<id>/series`; el nombre es el título del archivo.
 */
export interface Serie {
  id: string
  nombre: string
  /** Su archivo, desde la carpeta de las skills (`video-base/series/mitos.md`). */
  archivo: string
}

/**
 * Las marcas guardadas en la carpeta de trabajo de una card (una por canal): `marca.json`, la de siempre, y cada
 * `marcas/<nombre>.json`. `GET /api/cards/<id>/marcas`; el compositor deja elegir una si hay dos o más.
 */
export interface Marcas {
  /** Si existe `marca.json`: su nombre (el del noticiero o la cuenta del cierre), o '' si no trae. */
  base?: string
  /** Los nombres de `marcas/*.json`, que el compositor manda en la línea `Marca:`. */
  otras: string[]
}

/** Un archivo de una skill que ya no es como lo trae Sloth (`server/originales.ts`): cambiado o, con `borrado`, quitado. */
export interface CambioSkill {
  skill: string
  archivo: string
  borrado?: boolean
}

/**
 * `GET /api/cards/<id>/cambios`: lo que cambiaste en la skill de la card y en las bases que lee (video-base), y la copia
 * más nueva de lo que tenías antes de volver a la original o de actualizar, si hay. Sin la original a mano (en el repo),
 * `null`.
 */
export interface CambiosCard {
  cambios: CambioSkill[]
  copia?: string
}

/**
 * Una carpeta de video dentro del `cwd` de una card, para elegir a mano dónde trabaja un hilo. `hilo`: el título del que
 * la tiene, si se sabe.
 */
export interface CarpetaDeVideo {
  nombre: string
  hilo?: string
}

/** Panel de etapas: un paso del trabajo de una card. Las rutas son globs relativos a la carpeta de la sesión. */
export interface Etapa {
  nombre: string
  /** La etapa está hecha cuando algo coincide con este glob. */
  listo: string
  /** Lo que el estudio enseña de ella: texto, imágenes, video o audio. Si cards.json no lo dice, lo de `listo`. */
  muestra?: string
  /** Si la etapa espera al usuario, lo que tiene que hacer. */
  espera?: string
  /** Su texto se lee en voz alta: el estudio le pone «Copiar», que lo copia sin el título ni los encabezados. */
  copiar?: boolean
  /**
   * En qué fase del estudio va: todos los estilos de video comparten las mismas cinco, en este orden, y cada uno reparte
   * en ellas sus etapas. Así cualquier video, de cualquier estilo (también los que vengan), se ve igual.
   */
  fase?: Fase
}

/** Las fases del estudio de video, en su orden. */
export const FASES = [
  { id: 'idea', nombre: 'Idea' },
  { id: 'guion', nombre: 'Guion' },
  { id: 'sonido', nombre: 'Sonido y voz' },
  { id: 'video', nombre: 'Video' },
  { id: 'entrega', nombre: 'Entrega' }
] as const
export type Fase = (typeof FASES)[number]['id']

export type Archivo = { ruta: string; t: number }

/** Lo que devuelve `/api/sessions/<id>/etapas`: el avance del hilo para el estudio. Los archivos van del más viejo al más nuevo. */
export interface Avance {
  carpeta: string
  /** `hechaEn`: cuándo nació lo primero que la dio por hecha. */
  etapas: (Etapa & { hecha: boolean; hechaEn?: number; archivos: Archivo[] })[]
  /** Los archivos de la línea de tiempo del editor de escenas que ya existen; `cuadros` va por id de escena. */
  editor?: { guion?: Archivo; linea?: Archivo; cuadros: Record<string, Archivo> }
  /**
   * El monitor de la fase Video, el mismo para todos los estilos. `motor`: el motor en vivo de Sloth (`server/motor.ts`),
   * el video sin renderizar de cualquier proyecto de Remotion; `v` sube con cada versión y `armando` dice que viene otra.
   * `vivo`: la página en vivo que arma la propia skill (la de El Diff), para cuando el motor no puede (sin `node_modules`);
   * `t` es el de su entrada más nueva. Las dos hablan con el monitor por `postMessage` (`listo`, `tiempo`, `ir`, `play`,
   * `pausa`). `renders`: los videos renderizados de la fase Video, del más avanzado al primero.
   */
  monitor?: { motor?: { url: string; v: number; armando: boolean; error?: string }; vivo?: { url: string; t: number }; renders: Render[] }
  /** Los videos terminados del hilo, los que se descargan. */
  finales?: VideoFinal[]
}

/**
 * Cómo va el video de un hilo, para la barra lateral (`server/avances.ts`): la fase y la etapa en las que va (sin ellas,
 * terminó), cuántas etapas lleva (las saltadas cuentan) de cuántas, y si la que toca espera algo del usuario.
 */
export interface AvanceCorto {
  fase?: Fase
  etapa?: string
  hechas: number
  total: number
  espera?: boolean
}

/**
 * Un video terminado de un hilo. `nombre`: con el que se descarga y se copia, su carpeta de video y su archivo
 * (`t-rex-naciendo - video-vertical.mp4`). No depende del título del hilo: renombrarlo no duplica las copias.
 */
export type VideoFinal = Archivo & { nombre: string }

/** Un video renderizado. `viejo`: la entrada del video que cambió después de él, la más nueva; sin ella, está al día. `vertical`, su forma. */
export type Render = Archivo & { viejo?: Archivo; vertical?: boolean }

/** Un modelo del catálogo de Claude Code o Codex. Los ids de Codex llevan `codex:`. */
export interface Model {
  id: string
  label: string
  efforts: string[]
  defaultEffort?: string
  /** Los de OpenCode y Pi que no son gratis: lo que cuestan, en dólares por millón de tokens. OpenCode lo cobra del saldo de la cuenta. */
  precio?: string
  /** Los del plan (`server/extras.ts`): su marca, que es su grupo en el menú, con su logo y una nota que la resume. */
  marca?: { id: string; nombre: string; logo: string; nota: string }
  /** Los del plan: lo que le cabe y lo que cuesta, en una línea (`1M · $2 / $10`, o `… · gratis`). */
  ficha?: string
}

/** Lo que pasa en una sesión, venga del proveedor que venga. La interfaz dibuja esta lista. */
export type AgentEvent =
  /** `images` son las rutas de las imágenes adjuntas, en `data/attachments`. */
  | { t: 'user'; text: string; at: number; images?: string[] }
  | { t: 'turn_start'; at: number }
  | { t: 'text'; id: string; delta: string; parent?: string }
  /** Textos y pensamientos (sus `id`) de una respuesta que se cortó y se volvió a pedir: ya no cuentan. */
  | { t: 'retira'; ids: string[] }
  /** `at`: cuándo lo guardó el servidor. */
  | { t: 'thinking'; id: string; delta: string; parent?: string; at?: number }
  | { t: 'tool'; id: string; name: string; input: unknown; parent?: string }
  | { t: 'tool_update'; id: string; output?: string; delta?: string; done?: boolean; error?: boolean; largo?: number }
  /**
   * `caida`: no lo cerró el modelo, se cayó el proceso del agente o el servidor. `costUsd` y `tokens` son lo que gastó el
   * turno según el SDK, con los subagentes (con Codex, a precio de la API: server/precios.ts); faltan si no se
   * sabe (se cortó antes de que el SDK lo diera, es el primer turno tras retomar la sesión o el modelo no tiene precio).
   */
  /**
   * `relevo`: la sesión del agente ya no sirve; el hilo sigue en otra con un resumen, sola (`sigue`) o con el siguiente
   * mensaje. `agente`: de un turno que falló, quién lo llevaba (el hilo puede pasar luego a otro).
   */
  | { t: 'turn_end'; at: number; ok: boolean; error?: string; costUsd?: number; tokens?: Tokens; caida?: boolean; relevo?: 'sigue' | 'espera'; agente?: Proveedor; model?: string }
  | { t: 'info'; text: string }
  /** El agente tarda en arrancar: `dura`, lo que se espera en ms, desde `desde`. `listo`: ya arrancó. El fin del turno también lo acaba. */
  | { t: 'arranque'; nombre: string; desde: number; dura: number; listo?: boolean }
  /** Cuánto ocupa la conversación en la ventana del modelo, en tokens. Reemplaza al anterior. */
  | { t: 'context'; used: number; max: number }
  /** Lo que sigue corriendo en segundo plano (subagentes, comandos), aunque el turno ya haya terminado. Reemplaza al anterior. */
  | { t: 'background'; tasks: string[] }
  /**
   * Un subagente empieza o termina. `id` es el de la herramienta `Agent` que lo lanzó, el `parent` de sus eventos. Si se
   * cae el proceso no llega el fin: el subagente se cortó con él.
   */
  | { t: 'subagent'; id: string; status: 'running' | 'completed' | 'failed' | 'stopped'; at: number }
  /**
   * Claude Code pide permiso para algo (`server/permisos.ts`): el hilo enseña la tarjeta hasta que llega su
   * `permiso_fin`. `titulo` es la frase de Claude Code («Claude quiere leer…»); `sinSiempre`, que no se ofrece «siempre».
   */
  | { t: 'permiso'; id: string; herramienta: string; titulo?: string; detalle: string; motivo?: string; sinSiempre?: boolean; at: number }
  | { t: 'permiso_fin'; id: string; decision: 'permitido' | 'siempre' | 'todo' | 'negado' | 'vencido' }

export interface Tokens {
  input: number
  output: number
  cacheRead: number
}

export interface SessionMeta {
  /** El nombre de partida, mientras su agente no le ponga uno corto (`server/titulos.ts`). Renombrarlo lo quita. */
  tituloPendiente?: string
  id: string
  cardId: string
  title: string
  model: string
  effort?: string
  cwd: string
  createdAt: number
  updatedAt: number
  /** El id del hilo en su proveedor, para retomarlo tras reiniciar. */
  providerSessionId?: string
  /** Con qué cuenta de Claude o de ChatGPT trabaja (`server/perfiles-agentes.ts`); sin ella, la original. */
  perfilClaude?: string
  perfilCodex?: string
  /**
   * Codex: el hilo empezó con la llave de API, no con la cuenta de ChatGPT, y sigue con ella (`server/acceso.ts`). Codex le
   * reenvía al modelo su razonamiento, cifrado para lo que lo hizo.
   */
  conLlave?: boolean
  running: boolean
  /** Fuera de la lista de la barra lateral, sin borrarse. */
  archived?: boolean
  /** La carpeta de «Proyectos» donde va en la barra lateral, por su nombre. Sin ella, va por fecha. */
  proyecto?: string
  /** El chat de una imagen del estudio (`server/flow/hilo-imagen.ts`), por su imagen de partida: no se le escribe. */
  imagenEstudio?: string
  /** Las tareas en segundo plano que siguen vivas, por su descripción. */
  background?: string[]
  /** Si es un video de un lote: cuál es, de cuántos, y la carpeta que le tocó dentro de `cwd`. */
  lote?: Lote
  /**
   * Panel de etapas: la carpeta de un hilo suelto dentro de `cwd`. La de un video nuevo la nombra Sloth al crearlo, y la
   * skill la lee en la línea `Carpeta:` del primer mensaje; la de un video que sigue, la elige el usuario. La de un video
   * de un lote va en `lote`. Si el usuario la cambia desde el panel, manda sobre las dos. Los hilos de antes de que Sloth
   * la nombrara no tienen.
   */
  carpeta?: string
  /**
   * Las carpetas que Sloth creó para este hilo (la de su video, la de cada «Otra versión»): al eliminarlo con sus
   * archivos, son las únicas que se borran (`server/borrar-hilo.ts`). Un hilo de antes no las tiene.
   */
  carpetasGeneradas?: string[]
  /** Un chat de «Modelos 3D»: el modelo que entrega y, si edita uno, cuál. Se abre en su editor (`web/src/Modelos3D.tsx`). */
  modelo3d?: import('../modelos3d.ts').TrabajoModelo3D
  /** Cuántas caídas seguidas se retomaron solas (ver `retomar` en sessions.ts). Vuelve a cero cuando un turno acaba bien. */
  retomas?: number
  /** Si su último turno acabó bien: `false` si falló o se cortó. Falta si aún no acabó ninguno. Lo mira el archivado automático. */
  acaboBien?: boolean
  /** La sesión del agente se cambió por otra: la siguiente que se abra empieza con el resumen del hilo (`relevar` en sessions.ts). */
  resumir?: boolean
  /** Con `resumir`: el hilo pasó de este agente a otro (`setModel`), y el resumen se lo dice al nuevo. */
  vieneDe?: Proveedor
  /**
   * La skill que invoca el primer mensaje. Mientras el agente no haya respondido (sin `providerSessionId`), cada turno la
   * vuelve a pedir: un hilo que se cayó antes de la primera respuesta no la olvida al retomarse.
   */
  skill?: string
  /** El primer mensaje de un video del lote que aún no empieza: espera a que haya sitio en la máquina. */
  pendiente?: { text: string; images?: string[] }
  /** Un video suelto puesto en la cola (el aviso de más de dos a la vez): arranca cuando trabajen menos de dos. */
  enCola?: boolean
  /**
   * Paró por el límite del plan y Sloth lo sigue sola a esa hora (`a`), cuando se reinicia, salvo que le digas que no
   * (`esperarLimite` en sessions.ts). `cierre`: el turno que falló; `pausa`: la pausa que le puso a su lote.
   */
  sigueA?: { a: number; cierre: number; pausa?: string }
}

export interface Lote {
  id: string
  n: number
  de: number
  carpeta: string
  /** Por qué el lote dejó de lanzar videos (uno acabó con error). Solo lo llevan los que esperan. */
  pausa?: string
}

/**
 * Un archivo que el agente está escribiendo (`Write`, o un heredoc en `Bash`), tal como va saliendo del modelo. No se guarda: solo viaja por el
 * WebSocket para que el estudio lo enseñe mientras se escribe. `id` es el de la herramienta; `at`, el último trozo.
 */
export interface FileDraft {
  id: string
  path: string
  text: string
  at: number
}

/**
 * Lo que propone «Afinar» en el hilo nuevo (`POST /api/afinar`, `server/afinar.ts`): el pedido reescrito para el estilo,
 * con `{{1}}`, `{{2}}`… donde va lo que solo decide quien lo pide. Cada uno es el hueco de ese número (empieza en 1).
 */
export interface Afinado {
  texto: string
  huecos: Hueco[]
}

/** Un hueco del pedido afinado: se ve como `etiqueta` en el campo y, al pulsarlo, pregunta y ofrece sus opciones. */
export interface Hueco {
  /** Lo que se ve en el campo, corto y en forma de pregunta: «¿qué ciudad?». */
  etiqueta: string
  /** La pregunta entera, arriba de las opciones. */
  pregunta: string
  opciones: string[]
}
