/** Modelos 3D, voces, Google Flow, radar de noticias y analítica de nube. */
import type { Autor } from './comunidad.ts'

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
  /** Tu voz clonada gratis en esta computadora, con Chatterbox (`server/voz/local.ts`). */
  local: EstadoVozLocal
}

/** Los proveedores de voz con llave de API, además de AI Studio. */
export type ProveedorVoz = 'fish' | 'elevenlabs' | 'vibi' | 'groq'

/** Los motores de voz que no son AI Studio: los de llave, Voices Cloning (`vc:<id>`) y el local (`local:<id>`). */
export type FuenteVoz = ProveedorVoz | 'vc' | 'local'

/** Una voz tuya clonada en esta computadora. `respaldo`: con cuál sale si Chatterbox no está instalado o falla. */
export type VozLocal = VozApi & { respaldo?: string }

/**
 * Clonar tu voz gratis en esta computadora, con Chatterbox (opcional: no se baja con Sloth). `noSePuede`: por qué no en
 * esta computadora (Mac con Intel, Windows con ARM); sin él, sí se puede. `instalando`: si se baja ahora o espera su
 * turno, y `paso`, en qué va. `descarga`: lo que bajaría, en GB, con lo que ya hay. `dispositivo`: con qué genera.
 */
export interface EstadoVozLocal {
  noSePuede?: string
  instalado: boolean
  instalando?: 'instalando' | 'esperando'
  paso?: string
  error?: string
  descarga: number
  dispositivo: 'nvidia' | 'apple' | 'procesador'
  generando: boolean
  voces: VozLocal[]
}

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
  /** Salió con otra voz y por qué (la de tu computadora no estaba instalada o falló): el agente se lo dice al usuario. */
  aviso?: string
}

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
  /** Con qué calidad se bajan los clips (`CALIDADES_CLIP` de `shared/flow.ts`). */
  calidad: '720p' | '1080p'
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
  /** En un video de Flow ya bajado: su calidad de verdad (el lado corto del MP4, «1080p» o «720p»). */
  calidad?: string
  /** En uno ya hecho: algo que no salió como se pidió sin romperlo (se pidió 1080p y Flow dio 720p). */
  nota?: string
  /** Lo que dura un video de Google Vids (de 3 a 15 s); los de Flow duran 8. */
  segundos?: number
  /** La cuenta de Google con que se genera o se generó. */
  cuenta?: string
  archivo?: string
  creditos?: number
  /** En un video ya hecho: lo que les queda a las cuentas con su saldo al día (`EstadoFlow.quedan`). */
  quedan?: number
  error?: string
  /** En uno fallido solo porque Google pausó las cuentas: cuándo acaba la pausa. No gastó; desde entonces se puede pedir otra vez. */
  vuelve?: number
  /** En fila tras un fallo de la conexión: cuándo lo reintenta Sloth solo, sin gastar. */
  aviso?: string
}
