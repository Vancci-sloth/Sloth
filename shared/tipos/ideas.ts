/** Ideas (`server/ideas/`): canales, investigación de YouTube/vertical, transcripciones, temas, ideas y rendimiento. */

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
 * (`fuente: 'subtitulos'`); en TikTok e Instagram, de su audio con el Whisper de La Fábrica. Se guarda entera: al preparar un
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
   * Solo en un canal vertical (skill `ideas-vertical`): el id de la card de La Fábrica con que conviene hacerlo (`cards.json`).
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
 * Una vuelta anterior de «Proponer ideas»: antes de cada vuelta nueva, La Fábrica guarda la que había en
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
  /** Si se puede leer YouTube: hace falta yt-dlp (el Python de La Fábrica, o uno con yt-dlp instalado). */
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
