/** Lo que comparten el servidor y la interfaz. */
import type { Proveedor } from './providers.ts'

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
}

/** Lo que pasa en una sesión, venga del proveedor que venga. La interfaz dibuja esta lista. */
export type AgentEvent =
  /** `images` son las rutas de las imágenes adjuntas, en `data/attachments`. */
  | { t: 'user'; text: string; at: number; images?: string[] }
  | { t: 'turn_start'; at: number }
  | { t: 'text'; id: string; delta: string; parent?: string }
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
  modelo3d?: import('./modelos3d.ts').TrabajoModelo3D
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
}

export interface Lote {
  id: string
  n: number
  de: number
  carpeta: string
  /** Por qué el lote dejó de lanzar videos (uno acabó con error). Solo lo llevan los que esperan. */
  pausa?: string
}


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

/** Las redes donde Sloth programa los videos verticales terminados (`server/redes/`). Cada una es un módulo. */
export type RedId = 'tiktok' | 'instagram' | 'youtube'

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
  cardId?: string
  huella: string
  cuando?: string
  ref?: string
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
  /** Sloth sube algo ahora por el navegador de las redes (TikTok): Mis videos lo enseña mientras tanto. */
  enNavegador?: boolean
}

/**
 * El calendario de una red, de hoy al último día con algo: los videos de cada día (`dia`, `'2026-10-12'`), cada uno con
 * su hora y cómo va, de los `porDia` del ritmo, y el primer hueco libre (`siguiente`, `'2026-10-16 16:00'`), donde va el
 * siguiente que programes.
 */
export interface CalendarioRed {
  red: RedId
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

/** `GET /api/modelos3d`: la biblioteca 3D, con sus tipos en el orden en que se enseñan (`para`: qué agrupa). */
export interface Biblioteca3D {
  categorias: { nombre: string; para: string }[]
  modelos: Modelo3D[]
}

/**
 * Un modelo de la biblioteca 3D (`skills/modelos-3d/modelos/<id>/modelo.json`). `resumen`, para qué sirve en pocas
 * palabras; `hace`, lo que puede hacer en un video; `exporta`, los componentes que da; `usa`, otros modelos que necesita;
 * `origen`, el video del que salió; `vista`, la URL de su foto (fondo transparente) y `giro`, la de su video con la
 * cámara que se mece.
 */
export interface Modelo3D {
  id: string
  nombre: string
  resumen?: string
  categoria?: string
  descripcion: string
  hace?: string[]
  etiquetas: string[]
  exporta: string[]
  usa: string[]
  origen?: string
  creado?: string
  actualizado?: string
  vista?: string
  giro?: string
  /** La vuelta entera de la cámara (`vuelta.webm`), si ya se sacó: se recorre arrastrando sobre la ficha. */
  vuelta?: string
  /** Su visor 3D (`visor/`, `modelos.py visor`), si ya está armado con él: la ficha lo gira de verdad. */
  visor?: string
  /** El de la comunidad: el modelo para girarlo en su ficha (`.glb`), si su publicación lo trae. */
  glb?: string
  /**
   * De dónde sale: un video (lo hizo una skill), lo creó el usuario en «Nuevo modelo», lo trajo de un archivo .glb, o lo
   * instaló de la comunidad (`server/modelos3d-comunidad.ts`: vive en la memoria de Sloth mientras apoya).
   */
  procedencia?: 'video' | 'creado' | 'importado' | 'comunidad'
  /** Si el usuario movió piezas a mano en el visor (`server/modelos3d-ediciones.ts`). */
  editado?: boolean
  /** El de la comunidad: su publicación y quién lo compartió. */
  comunidad?: { publicacion: string; autor: Autor }
}

/**
 * Lo que la comunidad ve de un modelo 3D compartido sin bajar su paquete, que es de quien apoya: su ficha (la de su
 * `modelo.json`, sin lo de la computadora de su autor). Va en el adjunto `modelo` de su publicación. `vuelta`: si el video
 * de la publicación es su vuelta entera (si no, es el vaivén de su cámara).
 */
export interface Ficha3DComunidad {
  id: string
  resumen?: string
  categoria?: string
  descripcion: string
  hace: string[]
  etiquetas: string[]
  exporta: string[]
  /** Los modelos que usa (vienen en su paquete, o son de la plantilla de toda Sloth). */
  usa?: string[]
  vuelta?: boolean
}

/** Un modelo de la sección Modelos 3D de la comunidad, como lo ve esta computadora (`GET /api/modelos3d/comunidad`). */
export interface Modelo3DComunidad extends Modelo3D {
  comunidad: { publicacion: string; autor: Autor }
  /** Ya está en tu biblioteca (en la memoria de Sloth, mientras apoyas). */
  instalado: boolean
  /** Lo compartiste tú: ya lo tienes en tu biblioteca. */
  suyo?: boolean
  /** Aún no lo aprueba el creador: solo lo ven tú (si es tuyo) y él. */
  porAprobar?: boolean
}

/** Lo que se usa de Cloudflare, de su analítica (`server/nube-costos.ts`). Hoy es el día UTC, como los topes del plan gratis. */
export interface UsoNube {
  peticiones?: { hoy: number; mes: number; porDia: { dia: string; n: number }[]; porWorker: { nombre: string; mes: number }[] }
  d1?: { leidasHoy: number; escritasHoy: number; leidasMes: number; escritasMes: number; bytes: number }
  r2?: { bytes: number; objetos: number; claseA: number; claseB: number; porBucket: { nombre: string; bytes: number; objetos: number }[] }
}

/** Un medidor del panel: lo usado frente a su tope (o a lo que se incluye gratis), en su periodo. */
export interface MedidorNube {
  nombre: string
  usado: number
  tope: number
  unidad: 'peticiones' | 'filas' | 'bytes' | 'operaciones'
  periodo: 'hoy' | 'mes' | 'total'
  /** Qué pasa al llegar al tope: en el plan gratis, se cae; si no, se cobra lo que pase. */
  alPasar: 'se cae' | 'se cobra'
}

/** Lo que cuesta un concepto este mes, y al cierre del mes al ritmo de hoy. En dólares. */
export interface CostoNube {
  concepto: string
  mes: number
  alCierre: number
}

/** `GET /api/admin/nube`: el panel de Cloudflare en Administrador → Nube. */
export interface NubeAdmin {
  configurado: boolean
  plan: 'gratis' | 'pago'
  cuenta?: string
  uso?: UsoNube
  medidores?: MedidorNube[]
  costos?: CostoNube[]
  /** La suma de `costos`. */
  mes?: number
  alCierre?: number
  almacen?: AlmacenR2
  /** Lo que no se pudo leer, por parte. */
  errores?: string[]
  leido?: string
}

/** Qué ocupa el almacenamiento de R2 del cobro, por tipo (`licencias/src/almacen.ts`). */
export interface AlmacenR2 {
  grupos: { nombre: string; objetos: number; bytes: number }[]
  objetos: number
  bytes: number
  /** Cuándo se contó (se cuenta a lo más cada 6 horas). */
  cuando: string
  /** `false` si había más archivos de los que se cuentan de una vez. */
  completo: boolean
}

/**
 * `GET /api/modelos3d/comunidad`: los modelos de la comunidad. `apoya`: si esta computadora los puede usar (los que
 * instaló se cierran al acabarse el apoyo y vuelven al apoyar). `cerrados`: cuántos instalaste que están cerrados.
 */
export interface Comunidad3D {
  apoya: boolean
  modelos: Modelo3DComunidad[]
  cerrados: number
  /** Los ids de tus modelos que ya están en la sección (los compartiste desde aquí): «Compartir todos» no los repite. */
  compartidos?: string[]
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
  /** `uso`, de 0 a 100; `reinicia`, la fecha ISO en que vuelve a cero. */
  ventanas: { nombre: string; uso: number; reinicia?: string }[]
  /** Se paga con la llave de API (`server/acceso.ts`): no hay plan ni límites que enseñar. */
  llave?: boolean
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
 * Ideas (`server/ideas/`): un canal es a quién le habla y desde dónde se investiga su nicho. Vive en
 * `trabajo/ideas/<id>/canal.json`, junto a todo lo que se investiga y se propone para él. Es de YouTube y videos largos,
 * o, con `formato: 'vertical'`, de TikTok e Instagram.
 */
export interface Canal {
  id: string
  nombre: string
  /** `'vertical'`: TikTok e Instagram, videos cortos, con la skill `ideas-vertical`. Sin él, YouTube y videos largos. */
  formato?: 'vertical'
  /**
   * `@tu_canal`: su canal en YouTube, para medir su propio piso; en un canal vertical, su cuenta de TikTok.
   * Opcional: un canal puede no existir aún.
   */
  handle?: string
  /** Solo en un canal vertical: su cuenta de Instagram, para medir su piso ahí. */
  instagram?: string
  /** Quién quieres que vea, y compre: la decisión que manda sobre todas las demás. */
  publico: string
  /** Para qué es el canal: vender un producto, la publicidad de YouTube, patrocinios… */
  meta: string
  /** Lo que se busca en YouTube: las palabras con que el público pide el tema. */
  semillas: string[]
  /** Nichos con la misma intención, de donde se toman las fórmulas de empaque. */
  vecinos: string[]
  /**
   * Canales que ya conoces (`@handle` o enlace): se leen enteros, como si los hubiera traído una búsqueda. En un canal
   * vertical, cuentas de TikTok (`@cuenta`) o de Instagram (`instagram.com/cuenta`): ver `redDeReferencia`.
   */
  referencias: string[]
  creado: number
}

/** De qué red es un video o una cuenta de un canal vertical. */
export type RedVertical = 'tiktok' | 'instagram'

/** Un video leído en la investigación. De YouTube, o de TikTok e Instagram si lleva `red`. */
export interface VideoYT {
  id: string
  /** El título; en TikTok e Instagram, la descripción, que no es el texto que se ve en el video. */
  titulo: string
  /** El nombre del canal; en TikTok e Instagram, `@usuario`. */
  canal: string
  canalId: string
  vistas: number
  segundos?: number
  /** Solo en un canal vertical: de qué red es. Sin él, es de YouTube. */
  red?: RedVertical
  /** La página del video, si no es de YouTube. */
  url?: string
  guardados?: number
  compartidos?: number
  /** Fijado arriba de su perfil: suele ser viejo y con muchas vistas, y no entra en la mediana de su cuenta. */
  fijado?: boolean
  /** En TikTok e Instagram: los comentarios con más likes de un outlier, para leer qué pide la gente. */
  destacados?: { texto: string; likes: number }[]
  /** En Instagram: es una colaboración pagada. Sus vistas no son demanda orgánica. */
  pagado?: boolean
  /**
   * Lo que se dice al principio, de su transcripción (`transcripciones/<id>.json`): los primeros 3 s en TikTok e
   * Instagram (hasta acabar la frase), los primeros 30 s en YouTube. Es el gancho dicho; el que se ve en pantalla no está.
   */
  gancho?: string
  /** Se transcribió y no tiene voz (música, solo texto en pantalla): su gancho está en la imagen, no en lo dicho. */
  sinVoz?: boolean
  /** Cuándo se transcribió. Sin él, aún no (o no se pudo). */
  transcrito?: number
  /**
   * En TikTok e Instagram: el idioma de su texto (`'es'`, `'en'`…). Lo da la búsqueda de TikTok; lo demás se deduce de
   * la descripción (`idiomaDe`). Sin él, no se sabe (solo hashtags, o muy poco texto).
   */
  idioma?: string
  /**
   * Sus vistas entre la mediana de los últimos videos largos de su canal, sin redondear: se redondea solo al pintarlo
   * (`veces`). Solo lo llevan los videos largos de un canal que se pudo medir.
   */
  x?: number
  /**
   * `'2026-09-14'`. Lo da la API de YouTube o, sin llave, la página del video, solo para los mejores. En TikTok e
   * Instagram viene siempre con el video.
   */
  fecha?: string
  likes?: number
  comentarios?: number
  /**
   * Cuándo se leyeron su fecha y comentarios. Con `leido` y sin `fecha`, YouTube ya no lo tiene (borrado o privado). En
   * TikTok e Instagram, cuándo se leyeron sus `destacados`.
   */
  leido?: number
  /**
   * Las búsquedas o referencias de donde salió: la búsqueda que lo dio, o la que trajo a su canal. Sin repetir. Una
   * referencia va como está en `canal.json`; el canal del usuario, `'tu canal'`. Lo de una que ya no está en el perfil
   * se guarda, pero no cuenta (`alPerfil`).
   */
  de: string[]
  visto: number
}

/** Un canal de YouTube, o una cuenta de TikTok o Instagram si lleva `red`. */
export interface CanalYT {
  id: string
  nombre: string
  url: string
  mediana: number
  /**
   * Cuántos videos largos, de los últimos que se leyeron, dan su mediana: el tamaño de la muestra. En TikTok e Instagram,
   * todos los videos leídos menos los fijados.
   */
  videos: number
  /** Suscriptores; en TikTok e Instagram, seguidores. */
  subs?: number
  red?: RedVertical
  /** En TikTok e Instagram, el `@usuario`. */
  usuario?: string
  /** En TikTok e Instagram: el idioma en que publica, el de la mayoría de sus videos. */
  idioma?: string
  /** Lo que lo trajo, como en `VideoYT.de`. */
  de: string
  /** Es el canal del usuario. */
  propio?: boolean
  visto: number
}

/** Una búsqueda: cuántos videos largos dio y la mediana de sus vistas, la medida más tosca de la demanda. */
export interface TerminoYT {
  termino: string
  /** Es un nicho vecino: de ahí salen fórmulas de empaque, no la demanda del tema. */
  vecino?: boolean
  /**
   * Una búsqueda en TikTok o en Instagram: cada frase de un canal vertical se busca en las dos, y cada red es su propia
   * búsqueda (se distinguen por `termino` y `red`). Sin él, en YouTube.
   */
  red?: RedVertical
  /**
   * En TikTok, el idioma de la frase (`idiomaDe`): una en inglés se busca pidiendo inglés y abre las cuentas que publican
   * en inglés. Sin él, español.
   */
  idioma?: 'en'
  /** Cuántos videos largos dio; en TikTok, cuántos videos. */
  largos: number
  mediana: number
  /** Los primeros resultados largos, en su orden: el feed contra el que compite una miniatura. */
  ids: string[]
  visto: number
  /**
   * No se abrieron todos los canales que trae (se llegó al tope de canales, uno falló o se detuvo): la vuelta siguiente
   * la repite aunque sea reciente.
   */
  cortado?: boolean
}

/**
 * `investigacion.json`: se va acumulando de una vuelta a otra. Junto a él, `resumen.json` (`server/ideas/resumen.ts`) es lo
 * que lee primero la skill.
 */
export interface Investigacion {
  terminos: TerminoYT[]
  canales: CanalYT[]
  /** Todos los videos leídos de cada canal, no solo los outliers: los que no funcionaron también son evidencia. */
  videos: VideoYT[]
  hecha?: number
}

/** Un paso de la investigación, como se enseña en la sección: qué hizo y qué encontró. */
export interface PasoYT {
  at: number
  tipo: 'buscar' | 'canal' | 'fecha' | 'comentarios' | 'transcribir' | 'temas' | 'pausa' | 'error' | 'info'
  texto: string
  detalle?: string
}

/** La investigación en curso, o la última. Sus pasos se guardan en `registro.json`. */
export interface TrabajoYT {
  canalId: string
  estado: 'trabajando' | 'listo' | 'error' | 'detenido'
  fase: string
  hecho: number
  total: number
  pasos: PasoYT[]
  empezo: number
  termino?: number
  error?: string
  /** La pidió «Proponer ideas» para lo que faltaba del perfil: al terminar bien, Claude propone. */
  proponer?: boolean
}

/**
 * `transcripciones/<id>.json` en la carpeta de un canal: lo que se dice en un video. En YouTube sale de sus subtítulos
 * (`fuente: 'subtitulos'`); en TikTok e Instagram, de su audio con el Whisper de Sloth. Se guarda entera: al preparar un
 * video, Claude lee completas las de su evidencia. Sin voz, `segmentos` va vacío.
 */
export interface Transcripcion {
  id: string
  red: 'youtube' | RedVertical
  fuente: 'subtitulos' | 'whisper'
  idioma?: string
  segmentos: { inicio: number; fin: number; texto: string }[]
  texto: string
  hecha: number
}

/**
 * `temas.json` (`server/ideas/vectores.ts`): los videos de la investigación agrupados por lo que dicen (su título o
 * descripción y su transcripción, convertidos en vectores con un modelo multilingüe local). Un tema junta videos que
 * hablan de lo mismo aunque usen otras palabras u otro idioma.
 */
export interface Tema {
  id: string
  /** Las palabras que más lo distinguen de los demás temas: «claude · editar · video». */
  nombre: string
  /** Los videos del tema. */
  ids: string[]
  /** Los más representativos (los más cerca de su centro). */
  ejemplos: string[]
}

export interface Temas {
  modelo: string
  hecho: number
  temas: Tema[]
  /**
   * De los outliers que no son en español, sus videos más parecidos en español: `[id, similitud de 0 a 1]`. Si no hay
   * ninguno cerca, lo que funciona en inglés aún no existe en español.
   */
  enEspanol: Record<string, [string, number][]>
}

/** Una idea que propuso Claude desde la investigación. La escribe la skill `ideas-youtube` en `ideas.json`. */
export interface Idea {
  id: string
  tema: string
  titulo: string
  titulos: { texto: string; formato: string; porque: string }[]
  miniatura: string
  /** Ids de videos de la investigación. */
  evidencia: string[]
  /** La búsqueda cuyo feed es la competencia directa. */
  termino?: string
  ejecucion: string
  gancho: { promesa: string; prueba: string; plan: string; persona: string }
  porque: string
  riesgo: string
  piso: number
  techo: number
  cta?: string
  /**
   * Solo en un canal vertical (skill `ideas-vertical`): el id de la card de Sloth con que conviene hacerlo (`cards.json`).
   * Ahí `titulo` es el texto del primer cuadro, y `miniatura`, lo que se ve en él.
   */
  estilo?: string
  /** Solo en un canal vertical: dónde conviene publicarla. */
  red?: RedVertical | 'ambas'
}

export interface Ideas {
  ideas: Idea[]
  terminosNuevos?: string[]
  generadas?: number
}

/** Lo que el usuario hizo con una idea, aparte de lo que escribe Claude. */
export interface IdeaElegida {
  estado: 'elegida' | 'descartada'
  en: number
  /** Los hilos que salieron de ella: puedes grabarla tú y además hacerla con uno o varios estilos. */
  hilos: HiloDeIdea[]
}

/** Un hilo que salió de una idea. */
export interface HiloDeIdea {
  /** La card con que se hace, o `'grabar'` para «Lo grabo yo». */
  cardId: string
  /** Sin `id`, «Hacer con…» abrió el borrador y el hilo aún no se manda. */
  id?: string
  en: number
}

/** Un hilo de la sección Ideas: el que propone ideas o el que prepara una para grabarla. */
export interface HiloIdeas {
  id: string
  title: string
  running: boolean
}

/**
 * Una vuelta anterior de «Proponer ideas»: antes de cada vuelta nueva, Sloth guarda la que había en
 * `anteriores/<vuelta>/`, para que ninguna idea se pierda.
 */
export interface VueltaAnterior {
  /** `'2026-10-09-1130'`, o `'2026-10-09-1130-2'` si ya había otra de ese minuto: el nombre de su carpeta. */
  vuelta: string
  en: number
  ideas: Idea[]
}

/** `GET /api/ideas/<id>/hilo`: qué hace ahora el hilo que propone ideas, sin abrirlo. */
export interface EnVivo {
  running: boolean
  /** Su última herramienta, dicha para el usuario, o «Pensando…». */
  ahora: string
  /** Cuándo empezó el turno en curso. */
  desde?: number
}

/** `GET /api/ideas/<id>`: todo lo de un canal. */
export interface CanalCompleto {
  canal: Canal
  carpeta: string
  investigacion: Investigacion | null
  trabajo: TrabajoYT | null
  ideas: Ideas | null
  /** Las vueltas anteriores, de la más nueva a la más vieja. */
  anteriores: VueltaAnterior[]
  elegidas: Record<string, IdeaElegida>
  /** El último hilo que propuso ideas. */
  hilo?: HiloIdeas
  /** La última entrevista que armó el perfil del canal con preguntas. */
  entrevista?: HiloIdeas
  /** El razonamiento de Claude, según va apareciendo, y el esquema de cada idea preparada para grabar. */
  demanda?: string
  formatos?: string
  esquemas: Record<string, string>
  /** Si está puesta la llave de la API de YouTube. */
  api: boolean
  /** Si se puede leer YouTube: hace falta yt-dlp (el Python de Sloth, o uno con yt-dlp instalado). */
  ytdlp: boolean
  /** Solo en un canal vertical: si está puesto el token de Meta, sin el que Instagram no se investiga. */
  meta?: boolean
  /** `temas.json`, si la investigación ya agrupó sus videos. */
  temas?: Temas | null
  /**
   * Cómo le fue a tus videos largos, si es un canal de YouTube y es el que conectaste para subir (`null` si aún no se
   * midió). Lleva ya puestos los números de Studio (`studio.json`).
   */
  rendimiento?: Rendimiento | null
  /** `diagnostico.md`: lo que Claude concluyó de esos números, el más nuevo arriba. */
  diagnostico?: string
  /** El último hilo que diagnosticó. */
  diagnosticoHilo?: HiloIdeas
}

/**
 * Un video largo tuyo y cómo le fue (`rendimiento.json`, `server/ideas/rendimiento.ts`). Lo de Analytics cuenta desde que
 * salió y tarda 2 o 3 días en llegar: sin él, falta el campo.
 */
export interface VideoPropio {
  id: string
  titulo: string
  fecha: string
  segundos: number
  privado?: boolean
  vistas: number
  likes?: number
  comentarios?: number
  minutos?: number
  /** Segundos que ve cada quien, en promedio, y qué parte del video es (%). */
  duracionMedia?: number
  visto?: number
  suscriptores?: number
  /** El % del público que sigue a los 30 s y al minuto. */
  a30?: number
  a60?: number
  /** De dónde llegaron (el tipo de YouTube: `YT_SEARCH`, `SUBSCRIBER`…) y qué buscaron, con sus vistas. */
  fuentes?: [string, number][]
  busquedas?: [string, number][]
  /** De Studio, que la API no los da: las veces que se vio la miniatura y el % que entró. */
  impresiones?: number
  ctr?: number
}

export interface Rendimiento {
  medido: number
  canal: { id: string; nombre: string; suscriptores: number }
  videos: VideoPropio[]
  /** Los últimos 28 días del canal: qué parte de las vistas es de suscriptores (%), y de dónde, qué edad y en qué te ven. */
  audiencia?: { deSuscriptores?: number; paises: [string, number][]; edades: [string, number][]; dispositivos: [string, number][] }
  /** Cuándo se leyó Studio (`studio.json`, «2026-10-20»). */
  studio?: string
}

/**
 * `GET /api/ideas/<id>/tiktok`: las cuentas de investigación, las que buscan y leen comentarios (nunca las que
 * publican), en el mismo navegador. `abierto`: si está abierto; `cuenta`: el `@usuario` de TikTok, o `null` sin sesión;
 * `instagram`: el de Instagram, o `null` sin sesión.
 */
export interface CuentaInvestigacion {
  abierto: boolean
  cuenta: string | null
  instagram?: string | null
}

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
  /** El creador de Sloth. */
  creador?: boolean
  /** Fundador (mientras tenga pagado el precio de Fundador), Donador PRO (`grande`) o Apoya, mientras apoya. */
  insignia?: 'fundador' | 'grande' | 'apoya'
  /** Solo en tu perfil: si sales en los créditos de sloth.vancci.org (los Fundadores que lo piden). */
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
   * Un estilo pre-aprobado por Sloth (ADR 0024): el creador le hizo la prueba, le completó lo que faltaba y le arregló sus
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
 * compartir o se aprueba. Sloth lo dice en el menú, en un aviso y en su estilo (`web/src/EstiloRevisado.tsx`).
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
   * `preaprobado`: Sloth lo probó, lo completó y lo arregló, y ya lo ve toda la comunidad.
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

/** `GET /api/comunidad`: quién eres, los números de la comunidad y una página del feed. */
/** La votación de qué sigue en el roadmap: cada meta con sus votos (el de un Fundador vale dos) y la que votaste. */
export interface RoadmapComunidad {
  metas: { id: string; titulo: string; votos: number }[]
  mio?: string
}

export interface FeedComunidad {
  /** Con lo que llevas hecho, para «Comienza aquí». */
  yo: Autor & { publicaciones: number; comentarios: number; /** Apoya a Sloth ahora: entra a los estilos de la comunidad. */ apoya?: boolean }
  /** Las licencias activas. */
  miembros: number
  /** Las que abrieron Sloth en las últimas 24 horas. */
  activos: number
  /** Tus avisos sin leer. */
  avisos: number
  roadmap: RoadmapComunidad
  publicaciones: PublicacionComunidad[]
  /** Hay otra página. */
  mas: boolean
}

/** Un premio de la rifa que ganaste y aún no ves en tu Sloth (`GET /api/comunidad/avisos?cuenta` y `/rifa`). */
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
  /** Si se lleva del fondo: su autor quiso participar (dio su Binance ID) y no es el creador de Sloth. */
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
  /** Si las voces de Sloth ya se abrieron a todos: sin eso no se rifan créditos. */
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

/**
 * Una fuente del radar (`server/radar/fuentes.ts`), como se guarda en `data/radar/fuentes.json`. `pagina` es una página
 * sin feed: se leen sus enlaces que cuadran con `enlaces`, un patrón de URL (RegExp) en texto.
 */
export type FuenteRadar =
  | { tipo: 'x'; cuenta: string }
  | { tipo: 'rss'; nombre: string; url: string }
  | { tipo: 'pagina'; nombre: string; url: string; enlaces: string }
  | { tipo: 'hn' }
  | { tipo: 'github' }

/**
 * `GET /api/radar/fuentes`: lo que lee el radar, cada fuente con su última lectura. `deSiempre`: no las has cambiado.
 * `recientes`: las noticias de las últimas 24 h que trajeron.
 */
export interface FuentesRadar {
  fuentes: Array<FuenteRadar & { id: string; ultima: number | null; error: string | null; docs: number }>
  deSiempre: boolean
  recientes: number
}

/** Una fuente probada antes de añadirla: si respondió y lo que trae («20 noticias»), o por qué no. */
export interface FuenteProbada {
  fuente: FuenteRadar
  id: string
  ok: boolean
  detalle: string
}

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
   * Con los nombres de Mercado Pago, también los de PayPal: `pending` (sin pagar), `authorized`, `paused` o `cancelled`;
   * `gratis`; o `pagado`, un año pagado de una vez que no se renueva solo.
   */
  estado?: string
  /** Hasta cuándo está pagada (ISO): el próximo cobro o, cancelada o pagada de una vez, cuando se cierra. */
  pagadaHasta?: string
  /** El folio de su cancelación, si la canceló. */
  folio?: string
  /** De las primeras personas que apoyaron: fundadora para siempre, aunque cancele. */
  fundador?: boolean
  /**
   * Su correo apoyó con una suscripción de PayPal, que Sloth ya no cobra: la app le pide en grande que la cancele allá
   * (`web/src/AvisoPaypal.tsx`). `hasta`: cuándo se acaba lo que pagó por PayPal.
   */
  cancelarPaypal?: { hasta?: string }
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

/** Una voz de AI Studio: su nombre allí (`Fola`), cómo suena y el grupo en que la pone la página (`Podcast`). */
export interface VozStudio {
  nombre: string
  descripcion: string
  grupo: string
  /** Un MP3 o WAV público con cómo suena, si AI Studio lo da: el menú lo oye sin gastar la cuota. */
  muestra?: string
  /** Como la filtra AI Studio (Feminine, Masculine). */
  genero?: 'mujer' | 'hombre'
}

/**
 * `GET /api/voz`: la cuenta de Google con que Sloth genera las voces (`null`: sin conectar), si está esperando a que
 * entres en Edge, las voces que ofrece la página y cuántas esperan su turno. `error`: lo último que falló al conectar.
 */
export interface EstadoVoz {
  cuenta: string | null
  conectando: boolean
  /** Donde se entra con Google: Edge, o Chrome en Mac. */
  navegador: string
  voces: VozStudio[]
  enFila: number
  error?: string
  /** Google le negó la voz de AI Studio a la cuenta en la última que se pidió (403): `error` dice qué hacer. */
  negada?: boolean
  /** Los proveedores que van con una llave de API (`server/voz/apis.ts`). */
  motores: Record<ProveedorVoz, EstadoProveedorVoz>
  /** Voices Cloning, el proveedor de Sloth (`server/voz/voices-cloning.ts`). */
  vc: EstadoVoicesCloning
}

/** Los proveedores de voz con llave de API, además de AI Studio. */
export type ProveedorVoz = 'fish' | 'elevenlabs' | 'vibi' | 'groq'

/** Los motores de voz que no son AI Studio: los de llave y Voices Cloning (`vc:<id>`). */
export type FuenteVoz = ProveedorVoz | 'vc'

/**
 * Voices Cloning, el proveedor de voz de Sloth: sin llave propia, con los créditos que da Sloth (su cobro guarda la del
 * socio, `licencias/src/voz.ts`). `disponible`: si se puede usar aquí (con cuenta de Sloth, la llave puesta y créditos, o
 * siendo el creador). `voces`: las que elegiste o clonaste en su ventana, para el menú. `error`: lo último que falló.
 */
export interface EstadoVoicesCloning {
  disponible: boolean
  creador: boolean
  creditos?: number
  usados?: number
  hoy?: number
  generaciones?: number
  /** `active` o `suspended`, como lo dice Voices Cloning. */
  estado?: string
  voces: VozApi[]
  error?: string
}

/**
 * Una voz de Fish Audio o ElevenLabs. `id`: el suyo allí (en Sloth va como `fish:<id>`, `shared/voz.ts`). `propia`: una
 * que clonaste o creaste tú; las demás son de su biblioteca.
 */
export interface VozApi {
  id: string
  nombre: string
  descripcion: string
  propia: boolean
  /** Un MP3 público con cómo suena (el `preview_url` de ElevenLabs, la muestra de Fish Audio): se oye sin gastar nada. */
  muestra?: string
  /** Cuántas veces la han usado en su biblioteca (Fish Audio), para ordenar las de todos. */
  usos?: number
  /** En Voices Cloning, de cuál de los suyos sale (`elevenlabs`, `edge`, `minimax`, `vbee`, `fishaudio`, `clone`). */
  de?: string
  /** Por qué tu plan no deja generar con ella (su muestra sí se oye): las de la biblioteca de ElevenLabs en el gratis. */
  bloqueo?: string
}

/**
 * El plan de tu cuenta en un proveedor (por ahora ElevenLabs, `/v1/user/subscription`): si es el gratis, si deja clonar
 * y cuántas letras del mes llevas de cuántas.
 */
export interface PlanVoz {
  gratis: boolean
  nombre: string
  clonar: boolean
  letras?: { usadas: number; limite: number }
}

/** Un proveedor con llave: los cuatro últimos de la llave (`null`: sin poner) y sus voces. `error`: lo último que falló. */
export interface EstadoProveedorVoz {
  llave: string | null
  voces: VozApi[]
  plan?: PlanVoz
  error?: string
}

/**
 * Una voz pedida (`POST /api/voz/generar`). `archivo`: el WAV ya en su sitio; `segundos`, lo que dura. `error`: por qué
 * no salió, dicho para el agente.
 */
export interface TrabajoVoz {
  id: string
  estado: 'en-fila' | 'generando' | 'lista' | 'error'
  voz: string
  palabras: number
  archivo?: string
  segundos?: number
  error?: string
}

/**
 * `GET /api/flow`: la cuenta de Google con que Sloth genera en Google Flow (la de la voz), cuántos pedidos esperan y si
 * deja que Google use lo generado («Ayudar a mejorar Flow», apagado salvo que lo enciendas). `derechos`: si confirmó que
 * tiene los derechos de lo que manda de referencia; sin eso, Flow solo recibe texto.
 */
/**
 * `GET /api/flow`. `cuentas`: las de Google con que genera, primero la de la voz; `agregando`, si hay una ventana abierta
 * para entrar con otra. `error`: por qué no se pudo agregar la última. `uso`: los videos hechos hoy y este mes, entre
 * todas. `quedan`: los créditos que les quedan a las que tienen su saldo al día. `leyendo`: si se está leyendo el saldo
 * de las cuentas (`POST /api/flow/saldos`).
 */
export interface EstadoFlow {
  cuentas: CuentaEnFlow[]
  uso: { hoy: GastoFlow; mes: GastoFlow }
  quedan: number
  leyendo: boolean
  agregando: boolean
  /** Donde se entra con Google: Edge, o Chrome en Mac. */
  navegador: string
  enFila: number
  aportar: boolean
  derechos: boolean
  error?: string
}

/**
 * Una cuenta de Google en Flow. `descansa`: hasta cuándo no genera (ms) y por qué (`Motivo` de `shared/flow.ts`).
 * `saldo`: lo que le quedaba al leerlo, sin él si aún no se leyó. `hoy`: sus videos de hoy.
 */
export interface CuentaEnFlow {
  correo: string
  deLaVoz: boolean
  generando: boolean
  descansa?: { hasta: number; motivo: 'creditos' | 'frenada' | 'sesion' }
  /** Lo mismo en Google Vids, que tiene su propio cupo: sin él, la cuenta sigue haciendo videos en Flow. */
  descansaVids?: { hasta: number; motivo: 'creditos' | 'frenada' | 'sesion' }
  saldo?: SaldoFlow
  hoy: GastoFlow
}

/**
 * Los créditos que le quedaban a una cuenta en Flow, cuándo se leyeron y, si se renuevan cada día, cuándo (todo en ms).
 * `delMes`: en una cuenta de pago, cuándo vuelven los de su plan; los 50 de cada día le llegan aparte (`Saldo`).
 * `maximo`: lo más que se le ha leído, para dibujar cuánto le queda (Flow no dice de cuánto).
 */
export interface SaldoFlow {
  creditos: number
  renueva?: number
  delMes?: number
  leido: number
  maximo?: number
}

/** Los videos que se hicieron en Flow y los créditos que gastaron. */
export interface GastoFlow {
  videos: number
  creditos: number
}

/**
 * Un pedido a Flow (`POST /api/flow/generar`). `archivo`: lo generado ya en su sitio; `creditos`, lo que gastó. `error`:
 * por qué no salió, dicho para el agente.
 */
export interface TrabajoFlow {
  id: string
  estado: 'en-fila' | 'generando' | 'lista' | 'error'
  tipo: 'imagen' | 'video'
  modelo: string
  /** La de Omni; Veo, siempre 720p. */
  resolucion?: string
  /** Lo que dura un video de Google Vids (de 3 a 15 s); los de Flow duran 8. */
  segundos?: number
  /** La cuenta de Google con que se genera o se generó. */
  cuenta?: string
  archivo?: string
  creditos?: number
  /** En un video ya hecho: lo que les queda a las cuentas con su saldo al día (`EstadoFlow.quedan`). */
  quedan?: number
  error?: string
  /** En fila tras un fallo de la conexión: cuándo lo reintenta Sloth solo, sin gastar. */
  aviso?: string
}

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
