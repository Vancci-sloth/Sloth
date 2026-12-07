/**
 * Modelos UGC: una foto tuya y una voz, y la persona de la foto habla. Lo que el estudio (`server/ugc-estudio.ts`,
 * `web/src/ModelosUgc.tsx`) guarda de cada trabajo, compartido entre el servidor y la página.
 */

import type { Card } from './types.ts'
import type { TramoUgc } from './ugc-audio.ts'

/**
 * Los hilos de «Modelos UGC»: su propia card, como la de Modelos 3D, que no sale en el inicio. Cada trabajo tiene su
 * carpeta (`server/ugc-estudio.ts`), así que no lleva `cwd`.
 */
export const MODELOUGC_CARD: Card = {
  id: 'modelo-ugc',
  title: 'Modelo UGC',
  description: 'Una foto y una voz, y esa persona habla o hace lo de tu video guía.',
  icon: 'personas',
  cwd: ''
}

/** Por dónde va. El orden es el de verdad: cada paso sucede después del anterior. */
export type EstadoUgc = 'borrador' | 'cola' | 'audio' | 'subiendo' | 'generando' | 'bajando' | 'listo' | 'error'

/** Lo que se enseña de cada estado mientras corre. */
export const AVISOS_UGC: Record<EstadoUgc, string> = {
  borrador: 'Sin empezar',
  cola: 'En cola',
  audio: 'Sacando la voz del video',
  subiendo: 'Mandando la foto y la voz',
  generando: 'El proveedor está generando',
  bajando: 'Bajando el video',
  listo: 'Listo',
  error: 'Falló'
}

export const FORMATOS_UGC = ['9:16', '1:1', '16:9', '4:3', '3:4'] as const
export type FormatoUgc = (typeof FORMATOS_UGC)[number]

export const RESOLUCIONES_UGC = ['540p', '720p', '1080p'] as const
export type ResolucionUgc = (typeof RESOLUCIONES_UGC)[number]

/**
 * Los estilos UGC: cómo habla o se mueve la persona. Lo que va en `indicacion` se le antepone a lo que escribiste antes
 * de mandarlo al proveedor (`server/ugc-estudio.ts`), así que cambiar el estilo no toca tu texto.
 *
 * El estilo no dice con qué se genera: eso es el **modo** (`MODOS_UGC`, `modoUgc`), que sale del proveedor. «Premium»
 * son los de pago (Hedra, Runway, Replicate: una voz o un video guía) y «Flow» es Google Flow (la foto y el texto, sin
 * video ni audio). Todos los estilos van en los dos modos. El de id `flow` se llama «Natural» (el id es el de antes,
 * por los trabajos guardados) y es el que lleva Google Flow si no se elige otro. `enFlow` es cómo se arma ese estilo
 * en un plano de Veo con la foto: se lo lee el modelo que escribe el prompt (`encargoPrompt` en `server/ugc-estudio.ts`).
 */
export const ESTILOS_UGC = [
  { id: 'testimonio', nombre: 'Testimonio', indicacion: 'Testimonio a cámara: cercano y honesto, mirando al lente, como quien recomienda algo a un amigo.', enFlow: 'Plano medio de selfi, sentada o de pie en un sitio cotidiano; mira al lente y habla como a un amigo, con gestos pequeños de una mano.' },
  { id: 'unboxing', nombre: 'Unboxing', indicacion: 'Unboxing: sostiene y muestra el producto con entusiasmo, reaccionando a lo que descubre.', enFlow: 'Sostiene con las dos manos, a la altura del pecho, el producto que describió el usuario (si no dijo cuál, una caja lisa sin marca ni texto), lo acerca al lente y reacciona al verlo.' },
  { id: 'resena', nombre: 'Reseña', indicacion: 'Reseña de producto: opina con franqueza, con gestos naturales, y dice pros y contras.', enFlow: 'Plano medio; con una mano enseña el producto que describió el usuario (sin marca ni texto visibles si no lo dijo) y con la otra gesticula mientras opina, con cara sincera.' },
  { id: 'tutorial', nombre: 'Tutorial', indicacion: 'Tutorial rápido: explica paso a paso y señala con las manos lo que hace.', enFlow: 'Plano medio frente a una mesa o encimera; hace una sola acción clara con las manos mientras la explica mirando al lente: en un clip no caben varios pasos.' },
  { id: 'vlog', nombre: 'Vlog', indicacion: 'Vlog espontáneo: como si grabara su día con el móvil, sin posar.', enFlow: 'Encuadre de selfi con el brazo estirado y un leve movimiento de mano, en la calle o en casa, con luz del sitio; habla sin posar, como a media actividad.' },
  { id: 'mascota', nombre: 'Mascota', indicacion: 'Mascota que habla a cámara: expresiva, con la boca y los gestos marcados, como una personalidad de marca.', enFlow: 'El protagonista es el animal o personaje de la foto, no una persona: conserva su especie, su pelaje o textura y sus colores; habla moviendo la boca con claridad, con gestos propios de lo que es (orejas, cabeza, patas).' },
  { id: 'flow', nombre: 'Natural', indicacion: 'Persona real a cámara, con luz natural y encuadre de creador, sin cambiar su cara ni su ropa.', enFlow: 'Plano medio de creador, con luz natural de ventana; habla a cámara con gestos tranquilos, tal como sale en la foto.' }
] as const
export type EstiloUgc = (typeof ESTILOS_UGC)[number]['id']
export const estiloDe = (id?: string | null) => ESTILOS_UGC.find((e) => e.id === id)
/** Los dos modos: con qué clase de proveedor se genera. No se guarda: sale del proveedor del trabajo (`modoUgc`). */
export const MODOS_UGC = [
  { id: 'premium', nombre: 'Premium', detalle: 'Hedra y los de pago: una voz o un video guía' },
  { id: 'flow', nombre: 'Flow', detalle: 'Google Flow: solo tu foto y tu texto' }
] as const
export type ModoUgc = (typeof MODOS_UGC)[number]['id']
/** Si el proveedor es Google Flow: el que genera solo con la foto y el texto. */
export const esFlowUgc = (p: { clase: ClaseUgc }) => p.clase === 'referencia'
export const modoUgc = (p: { clase: ClaseUgc }): ModoUgc => (esFlowUgc(p) ? 'flow' : 'premium')

/**
 * El idioma en que habla la persona cuando la voz la hace el proveedor (clase `referencia`: Google Flow). Sin decirlo,
 * Veo tiende al inglés aunque lo escrito esté en español. `indicacion` es la frase que va en el prompt.
 */
export const IDIOMAS_UGC = [
  { id: 'es', nombre: 'Español', indicacion: 'La persona habla en español latino, con pronunciación natural; no habla en inglés ni en otro idioma.' },
  { id: 'en', nombre: 'Inglés', indicacion: 'La persona habla en inglés, con pronunciación natural; no habla en otro idioma.' },
  { id: 'pt', nombre: 'Portugués', indicacion: 'La persona habla en portugués de Brasil, con pronunciación natural; no habla en inglés ni en otro idioma.' },
  { id: 'fr', nombre: 'Francés', indicacion: 'La persona habla en francés, con pronunciación natural; no habla en inglés ni en otro idioma.' },
  { id: 'it', nombre: 'Italiano', indicacion: 'La persona habla en italiano, con pronunciación natural; no habla en inglés ni en otro idioma.' },
  { id: 'de', nombre: 'Alemán', indicacion: 'La persona habla en alemán, con pronunciación natural; no habla en inglés ni en otro idioma.' }
] as const
export type IdiomaUgc = (typeof IDIOMAS_UGC)[number]['id']
export const IDIOMA_UGC_POR_DEFECTO: IdiomaUgc = 'es'
/** El idioma con ese id. Sin id (los trabajos de antes no lo traen) es el español; uno que no existe, nada. */
export const idiomaDe = (id?: string | null) => IDIOMAS_UGC.find((x) => x.id === (id ?? IDIOMA_UGC_POR_DEFECTO))

/**
 * Contra la barra de estado que Veo dibuja arriba (hora, wifi, batería) cuando la foto es una captura de pantalla.
 * Sin cifras: Veo las dibuja. De los subtítulos y el texto en pantalla ya se encarga `promptFlow`.
 */
const SIN_INTERFAZ_UGC = 'A pantalla completa, como grabado con la cámara: sin interfaz ni barra de estado de teléfono, sin marcos ni barras negras.'

/**
 * Las frases fijas de la clase `referencia`: el idioma en que habla y que no salga la interfaz de un teléfono. Las pone
 * siempre el código (`guionEnteroUgc`, `guionClipUgc` y, con orquestador, `conFijasUgc`), nunca el modelo que orquesta.
 */
export const fijasUgc = (t: Pick<TrabajoUgc, 'idioma'>) => `${(idiomaDe(t.idioma) ?? idiomaDe())!.indicacion} ${SIN_INTERFAZ_UGC}`

/** Lo que escribió el orquestador para un trabajo de un clip, con las frases fijas detrás si la clase es `referencia`. */
export const conFijasUgc = (prompt: string, t: Pick<TrabajoUgc, 'idioma'>, clase: ClaseUgc) => (clase === 'referencia' && prompt ? `${prompt} ${fijasUgc(t)}` : prompt)

/** Las piezas que el usuario pone. `guia` es el video del que se saca la voz; `voz`, un audio suyo. */
export type PiezaUgc = 'foto' | 'guia' | 'voz'
export const PIEZAS_UGC = ['foto', 'guia', 'voz'] as const satisfies readonly PiezaUgc[]

/** La forma del id de un trabajo: diez letras hexadecimales. Lo que no la tenga no es un trabajo. */
export const ID_UGC = /^[a-f0-9]{10}$/

/** Lo más largo que puede ser el guion. */
export const MAX_GUION_UGC = 4000

export interface TrabajoUgc {
  id: string
  creado: number
  titulo: string
  /** De quién es la API con que se genera (`shared/ugc.ts`). */
  proveedor: string
  formato: FormatoUgc
  resolucion: ResolucionUgc
  /** Cómo actúa: lo que se le dice al modelo además de la foto y la voz. */
  guion: string
  /** El estilo UGC (`ESTILOS_UGC`), si se eligió uno. */
  estilo?: EstiloUgc
  /**
   * El idioma en que habla (`IDIOMAS_UGC`). Solo cuenta con la clase `referencia`, donde la voz la hace el proveedor.
   * Los trabajos de antes no lo traen: es el español.
   */
  idioma?: IdiomaUgc
  /**
   * Un audio del Audio Studio puesto como adjunto: lo que dice, con sus pausas, va detrás de `guion` al generar y no se
   * escribe en él. Es una copia de cuando se adjuntó (`dice` es su `promptAudioUgc`): corregir o borrar el audio
   * después no cambia este trabajo. Solo cuenta con los proveedores de clase `referencia` (Google Flow), que hacen
   * ellos la voz; a los demás se les manda una voz de verdad.
   */
  audio?: { id: string; nombre: string; dice: string; segundos: number; /** Lo dicho, repartido en tramos de un clip (`tramosAudioUgc`). Los trabajos de antes no lo traen. */ tramos?: TramoUgc[] }
  /**
   * Cuando lo dicho no cabe en un clip y se encadenan varios (`clipsUgc`): uno por tramo, en orden. `prompt` es lo que
   * se le mandó (o se le va a mandar) al proveedor, fijado la primera vez para que un reintento no sea otro pedido;
   * `listo`, que ese clip ya está hecho y pagado, en `clip-N.mp4`. Se borra al cambiar el pedido o al empezar de cero.
   */
  clips?: { prompt?: string; conFoto?: boolean; listo?: boolean; costo?: string }[]
  /**
   * Quién escribe el prompt final (el id de un modelo de IA), como en Imágenes. Vacío es «Directo»: va lo que
   * escribiste, con el estilo delante y lo del audio detrás. Con uno elegido, ese modelo junta todo en un solo prompt
   * justo antes de generar, y lo que escribió queda en `promptPreparado`.
   */
  orquestador?: string
  /**
   * Hasta cuándo espera a que el proveedor levante su pausa (Google pausa una cuenta un rato por «actividad inusual»).
   * Mientras tanto está en `cola` sin nada mandado, y se manda solo al llegar la hora. Se quita al volver a correr.
   */
  pausaHasta?: number
  /** Esperas de este intento, para conservar su tope si el backend reinicia durante una pausa. */
  pausasSeguidas?: number
  /** El prompt que escribió el orquestador para el pedido de ahora. Se borra al cambiar el pedido. */
  promptPreparado?: string
  /**
   * El prompt tal como se le mandó al proveedor en el pedido de un clip, con las frases fijas de entonces. Quien
   * reconoce un pedido por su texto (Google Flow, por su huella) solo lo recoge sin gastar si al volver a pedirlo le
   * llega este mismo, aunque después cambien las frases fijas. Se borra al cambiar el pedido o al empezar de cero.
   * (Los encadenados lo guardan por clip, en `clips`.)
   */
  enviado?: string
  /**
   * Con qué idioma se generó el video que hay guardado (`idioma` es el ajuste para el siguiente). Los videos de antes
   * de que hubiera idioma no lo traen: no se sabe en cuál salieron.
   */
  idiomaVideo?: IdiomaUgc
  /** Qué piezas ya están subidas, con el nombre del archivo que puso el usuario. */
  piezas: Partial<Record<PiezaUgc, string>>
  estado: EstadoUgc
  /** Lo que está pasando ahora, con más detalle que `AVISOS_UGC`. Solo mientras corre. */
  aviso?: string
  error?: string
  /**
   * Algo que el usuario debe saber y que no es un fallo: el video salió pero no se le pudo devolver la voz, o lo
   * cancelaste cuando el proveedor ya lo tenía. Se enseña en cualquier estado, también con `listo`.
   */
  nota?: string
  /** Lo que dura la voz, en segundos. */
  segundos?: number
  /** Lo que costó (o lo que el proveedor dijo que costaría al aceptarlo). Es del último intento. */
  costo?: string
  /** Lo que costará, dicho antes de generar: una cantidad. Lo pone el servidor al servir la ficha; puede faltar. */
  estimado?: string
  terminado?: number
  /** El hilo donde el agente te ayuda con este trabajo, si lo abriste. */
  hilo?: string
  /**
   * El número del trabajo en el proveedor, desde que lo aceptó y hasta que se recoge el video. Con él se vuelve a
   * preguntar (tras un corte, un cierre o un «Reintentar») sin mandarlo ni pagarlo otra vez.
   */
  remoto?: string
  /** De qué proveedor es `remoto`: si el trabajo cambió de proveedor, ya no vale. */
  remotoDe?: string
  /** Si hay un video guardado, aunque el último intento fallara. Lo pone el servidor al servir la ficha. */
  hayVideo?: boolean
  /** Inicio de cada clip en el MP4 terminado, medido en segundos desde el primer cuadro. */
  cortesVideo?: number[]
}

/**
 * Qué clase de proveedor es, que cambia lo que hace falta y lo que sale:
 * - `habla`: la foto y una voz. Mueve la cara y la boca; el cuerpo se queda.
 * - `movimiento`: la foto y un video guía. Copia el cuerpo, la cara y los gestos de quien sale en el video.
 * - `referencia`: solo la foto, como modelo. El video y su audio los hace el proveedor desde el texto (Google Flow).
 */
export type ClaseUgc = 'habla' | 'movimiento' | 'referencia'

/**
 * Lo que un proveedor admite de verdad. Lo declara su adaptador (`server/ugc-adaptadores.ts`) y llega a la página y a
 * la skill en `estudioUgc()`, para no ofrecer lo que luego se ignora o se rechaza.
 */
export interface CapacidadesUgc {
  /** Los formatos que saca. Vacío: no se elige, el video sale con la forma del video guía. */
  formatos: readonly FormatoUgc[]
  /** Los niveles de detalle que saca, con lo que conviene saber de cada uno. Uno solo: no hay nada que elegir. */
  resoluciones: readonly { valor: ResolucionUgc; nota?: string }[]
  /** Si lo que escribes le llega. Sin esto el guion no hace falta (ni se pide). */
  usaGuion: boolean
  /** Si la indicación del estilo le llega. Sin esto el estilo solo ordena la galería. */
  usaEstilo: boolean
  /** Las piezas que usa. Las demás, aunque estén subidas, no se mandan. */
  piezas: readonly PiezaUgc[]
  /** Los estilos con los que va. `flow` es de Google Flow en exclusiva, y al revés. */
  estilos: readonly EstiloUgc[]
}

/** Un proveedor como lo sirve `estudioUgc()`. */
export interface ProveedorEstudioUgc extends CapacidadesUgc {
  id: string
  nombre: string
  clase: ClaseUgc
  /** Lo que hace, en una línea. */
  que: string
  limites?: { minSegundos?: number; maxSegundos?: number; mbGuia?: number }
  /** Lo que cobra, en una frase, cuando se sabe sin preguntar. */
  cobra?: string
  /** Si se le puede preguntar lo que costará antes de generar (`estimarUgc`). Sin esto no se ofrece calcularlo. */
  estima?: boolean
}

/** Lo que falta para poder generar, o nada si ya se puede. `usaGuion` es el del proveedor: a quien no lo usa no se le pide. */
export function faltaUgc(t: Pick<TrabajoUgc, 'piezas' | 'guion' | 'audio'>, clase: ClaseUgc = 'habla', usaGuion = true): string | undefined {
  if (!t.piezas.foto) return 'Falta la foto de la persona.'
  if (clase === 'referencia') {
    // Con la foto como modelo basta; el video lo hace el proveedor, con su propio audio.
  } else if (clase === 'movimiento') {
    if (!t.piezas.guia) return 'Falta el video guía: de ahí sale el movimiento, y un audio solo no vale.'
  } else if (!t.piezas.voz && !t.piezas.guia) {
    return 'Falta la voz: sube un video del que sacarla, o un audio.'
  }
  // Con un audio adjunto ya hay qué decir, aunque no se escriba nada: solo donde el audio se usa (`referencia`).
  if (usaGuion && !(t.guion ?? '').trim() && !(clase === 'referencia' && t.audio?.dice)) return 'Falta decir cómo actúa.'
  return undefined
}

/**
 * Lo que recibe el proveedor cuando nadie orquesta el prompt («Directo»): la indicación del estilo, lo que escribiste
 * y, donde el audio adjunto se usa (`referencia`), lo que dice con sus pausas y las frases fijas (`fijasUgc`: el idioma
 * y sin interfaz de teléfono). Vacío para quien no lee el guion. Con `fijas` en falso van sin las frases fijas: el
 * texto de los pedidos que se mandaron antes de que existieran.
 */
export function guionEnteroUgc(t: Pick<TrabajoUgc, 'guion' | 'estilo' | 'audio' | 'idioma'>, p: { clase: ClaseUgc; usaGuion: boolean; usaEstilo?: boolean }, fijas = true): string {
  if (!p.usaGuion) return ''
  const suyo = [p.usaEstilo ? estiloDe(t.estilo)?.indicacion : undefined, t.guion, p.clase === 'referencia' ? t.audio?.dice : undefined].filter(Boolean).join(' ')
  return fijas ? conFijasUgc(suyo, t, p.clase) : suyo
}

/**
 * Por qué ese estilo, formato y detalle no van con ese proveedor, diciendo qué cambiar; nada si van. No mira las
 * piezas ni el guion (eso es `faltaUgc`): sirve también antes de subir nada.
 */
export function combinacionUgc(p: ProveedorEstudioUgc, t: { estilo?: string | null; formato?: string; resolucion?: string }): string | undefined {
  if (t.estilo && !estiloDe(t.estilo)) return `Ese estilo no existe. Hay: ${ESTILOS_UGC.map((e) => e.id).join(', ')}.`
  if (t.estilo && !p.estilos.includes(t.estilo as EstiloUgc)) return `${p.nombre} no va con el estilo ${estiloDe(t.estilo)!.nombre}: elige ${p.estilos.map((e) => estiloDe(e)!.nombre).join(', ')}.`
  if (t.formato !== undefined) {
    if (!(FORMATOS_UGC as readonly string[]).includes(t.formato)) return `Ese formato no está. Hay: ${FORMATOS_UGC.join(', ')}.`
    if (p.formatos.length && !p.formatos.includes(t.formato as FormatoUgc)) return `${p.nombre} solo hace ${p.formatos.join(' o ')}: cambia el formato.`
  }
  if (t.resolucion !== undefined) {
    if (!(RESOLUCIONES_UGC as readonly string[]).includes(t.resolucion)) return `Ese detalle no está. Hay: ${RESOLUCIONES_UGC.join(', ')}.`
    // Con un solo nivel no hay nada que elegir: el servidor lo pone él, y lo que diga la ficha no estorba.
    if (p.resoluciones.length > 1 && !p.resoluciones.some((r) => r.valor === t.resolucion)) return `${p.nombre} solo saca ${p.resoluciones.map((r) => r.valor).join(' o ')}: cambia el detalle.`
  }
  return undefined
}

/**
 * Los tramos que se encadenan, uno por clip, o ninguno si el trabajo es de un solo clip. Solo con `referencia` (Google
 * Flow hace clips de unos 8 s y su voz), y solo si lo dicho en el audio adjunto no cabe en uno.
 */
export function clipsUgc(t: Pick<TrabajoUgc, 'audio'>, clase: ClaseUgc): TramoUgc[] {
  const tramos = clase === 'referencia' ? t.audio?.tramos ?? [] : []
  return tramos.length > 1 ? tramos : []
}

/** Lo que se le pide a cada clip además de lo suyo, para que encadenados parezcan una sola toma. Sin cifras: Veo las dibuja. */
const IDENTIDAD_UGC = 'La primera foto fija los rasgos, las proporciones del cuerpo, el peinado, la ropa y los accesorios durante toda la toma.'
const SIGUE_UGC = `Es la continuación de la misma toma. ${IDENTIDAD_UGC} Abre con la postura, la posición de las manos y la mirada de la segunda imagen. Continúa ese gesto desde el primer cuadro. Mantén la distancia de la cámara, el fondo y la luz. Sigue con la misma voz, sin saludar ni presentarse otra vez.`
const A_MEDIAS_UGC = 'Retoma la frase a la mitad, sin empezarla de nuevo.'
const UN_PLANO_UGC = `Un solo plano, con la cámara quieta. ${IDENTIDAD_UGC}`
const SIGUE_HABLANDO_UGC = 'Al terminar la frase mantiene el gesto en movimiento, como si siguiera hablando en la misma toma.'
const ACABA_UGC = 'Al terminar la última palabra acaba la toma de inmediato, sin despedida ni pose final.'

/**
 * El prompt del clip `i` de un trabajo encadenado. `cuerpo` es la escena y lo que dice ese tramo: por defecto, lo
 * mismo que en un trabajo de un clip (el estilo, lo escrito y el tramo); con orquestador, lo que escribió el modelo.
 * Alrededor van las frases que lo atan al clip anterior y lo dejan listo para el siguiente, y las fijas (`fijasUgc`: el
 * idioma y sin interfaz de teléfono, en cada clip), que pone siempre el código. Solo se encadena con `referencia`.
 */
export function guionClipUgc(t: Pick<TrabajoUgc, 'guion' | 'estilo' | 'audio' | 'idioma'>, p: { usaEstilo?: boolean }, i: number, cuerpo?: string): string {
  const tramos = t.audio?.tramos ?? []
  const tramo = tramos[i]
  const suyo = cuerpo ?? [p.usaEstilo ? estiloDe(t.estilo)?.indicacion : undefined, t.guion, tramo?.dice].filter(Boolean).join(' ')
  const antes = i ? `${SIGUE_UGC}${tramo && tramo.empieza !== 'frase' ? ` ${A_MEDIAS_UGC}` : ''}` : UN_PLANO_UGC
  const duraciones = ['un segundo', 'dos segundos', 'tres segundos', 'cuatro segundos', 'cinco segundos', 'seis segundos', 'siete segundos', 'ocho segundos']
  const duracion = duraciones[Math.min(8, Math.max(1, Math.round(tramo?.segundos ?? 0))) - 1]
  const ritmo = `Empieza a hablar en el primer gesto. Di el pasaje completo en aproximadamente ${duracion}, incluidas sus pausas escritas. Enlaza las palabras con la entonación de una conversación seguida. Evita los silencios de entrada, las respiraciones añadidas y las esperas para llenar el clip.`
  return [i ? antes : undefined, suyo, i ? undefined : antes, fijasUgc(t), ritmo, i < tramos.length - 1 ? SIGUE_HABLANDO_UGC : ACABA_UGC].filter(Boolean).join(' ')
}

/** Todo junto: lo que impide generar este trabajo con ese proveedor (la combinación, las piezas o el guion), o nada. */
export function impideUgc(t: Pick<TrabajoUgc, 'piezas' | 'guion' | 'audio' | 'formato' | 'resolucion'> & { estilo?: string | null }, p: ProveedorEstudioUgc): string | undefined {
  return combinacionUgc(p, t) ?? faltaUgc(t, p.clase, p.usaGuion)
}

export const CORRIENDO_UGC = (e: EstadoUgc) => e !== 'borrador' && e !== 'listo' && e !== 'error'

// ─── Lo que se puede subir ───────────────────────────────────────────────────

/** Lo más grande que se acepta de cada pieza, en bytes. */
export const PESOS_UGC: Record<PiezaUgc, number> = { foto: 10 * 1024 * 1024, guia: 200 * 1024 * 1024, voz: 100 * 1024 * 1024 }

/** Los tipos que se admiten de cada pieza, con la extensión con que se guardan. */
export const TIPOS_UGC: Record<PiezaUgc, Record<string, string>> = {
  foto: { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' },
  guia: { 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm' },
  voz: { 'audio/mpeg': '.mp3', 'audio/mp4': '.m4a', 'audio/wav': '.wav', 'audio/webm': '.weba', 'audio/aac': '.aac', 'audio/ogg': '.ogg' }
}

/** Los otros nombres con que los navegadores llaman a esos mismos tipos. */
const ALIAS_TIPOS: Record<string, string> = {
  'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg', 'image/x-png': 'image/png',
  'video/x-m4v': 'video/mp4', 'video/m4v': 'video/mp4',
  'audio/x-wav': 'audio/wav', 'audio/wave': 'audio/wav', 'audio/vnd.wave': 'audio/wav', 'audio/mp3': 'audio/mpeg', 'audio/x-mp3': 'audio/mpeg',
  'audio/x-m4a': 'audio/mp4', 'audio/m4a': 'audio/mp4', 'audio/x-aac': 'audio/aac', 'audio/vnd.dlna.adts': 'audio/aac', 'audio/x-ogg': 'audio/ogg', 'audio/opus': 'audio/ogg'
}

/** Por la extensión, cuando el navegador no dice el tipo o dice uno que no se conoce. */
const POR_EXTENSION: Record<PiezaUgc, Record<string, string>> = {
  foto: { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' },
  guia: { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm' },
  voz: { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.weba': 'audio/webm', '.webm': 'audio/webm', '.aac': 'audio/aac', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg' }
}

const LO_QUE_VALE: Record<PiezaUgc, string> = {
  foto: 'Ese archivo no sirve como foto. Sube un JPG, PNG o WEBP.',
  guia: 'Ese archivo no sirve como video. Sube un MP4, MOV o WEBM.',
  voz: 'Ese archivo no sirve como audio. Sube un MP3, M4A, WAV, OGG, AAC o WEBM.'
}

/**
 * El tipo de una pieza, ya limpio (sin `;codecs=…`, en minúsculas y con su nombre de siempre), o nada si no vale para
 * esa pieza. Si el tipo que dice el navegador no se conoce, decide la extensión del nombre.
 */
export function tipoPiezaUgc(que: PiezaUgc, tipo: string | undefined | null, nombre?: string | null): string | undefined {
  const limpio = String(tipo ?? '').split(';')[0].trim().toLowerCase()
  const suyo = ALIAS_TIPOS[limpio] ?? limpio
  if (TIPOS_UGC[que]?.[suyo]) return suyo
  // Los navegadores llaman `video/webm` a cualquier .webm, también a una nota de voz que solo trae audio.
  if (que === 'voz' && suyo === 'video/webm' && /\.(webm|weba)$/i.test(nombre ?? '')) return 'audio/webm'
  // Un tipo de otra clase (un video subido como voz) no se salva por la extensión: solo lo que el navegador no supo nombrar.
  if (/^(image|video|audio)\//.test(suyo) && !suyo.startsWith(que === 'foto' ? 'image/' : que === 'guia' ? 'video/' : 'audio/')) return undefined
  const punto = (nombre ?? '').lastIndexOf('.')
  const extension = punto >= 0 ? (nombre ?? '').slice(punto).toLowerCase() : ''
  return POR_EXTENSION[que]?.[extension]
}

/** Por qué ese archivo no se puede subir como esa pieza (el tipo o el peso), o nada si se puede. Vale antes de mandarlo. */
export function revisarPiezaUgc(que: PiezaUgc, tipo: string | undefined | null, peso: number, nombre?: string | null): string | undefined {
  if (!PESOS_UGC[que]) return 'No sé qué pieza es esa.'
  if (!tipoPiezaUgc(que, tipo, nombre)) return LO_QUE_VALE[que]
  if (peso > PESOS_UGC[que]) return `Pesa más de ${Math.round(PESOS_UGC[que] / 1024 / 1024)} MB, que es lo más que se admite${que === 'guia' ? ' de video guía' : que === 'voz' ? ' de audio' : ' de foto'}: recórtalo o comprímelo.`
  return undefined
}
