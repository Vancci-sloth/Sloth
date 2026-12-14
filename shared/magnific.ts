/**
 * Magnific (magnific.com) por su API, con la llave de cada quien (Opciones → Voz e imágenes → Magnific): subir la
 * resolución de una imagen (Precision V2) o de un video, y crear imágenes con Mystic, su modelo. Lo comparten la página,
 * el servidor (`server/magnific.ts`) y el script de las skills (`video-base/scripts/magnific.py`).
 */

/** La variable del usuario donde va la llave, para que también la lean los scripts. */
export const VARIABLE_MAGNIFIC = 'MAGNIFIC_API_KEY'
/** Donde se saca la llave (entrando como administrador de la organización). */
export const LLAVES_MAGNIFIC = 'https://www.magnific.com/user/organization/api-keys'

/** En el menú «Imágenes» del estudio: crear con Mystic. Solo crea; no edita una imagen. */
export const IMAGEN_MYSTIC = 'magnific-mystic'
/** En el editor de una imagen: subirle la resolución. Queda como una versión más, igual que «Quitar fondo». */
export const MODELO_MEJORA = 'magnific-mejora'
export const ESCALAS_MAGNIFIC = [2, 4] as const
export type EscalaMagnific = (typeof ESCALAS_MAGNIFIC)[number]
export const pedidoMejora = (escala: number) => `Mejorar la resolución ×${escala} con Magnific`
export const esMagnific = (modelo: string) => modelo === IMAGEN_MYSTIC || modelo === MODELO_MEJORA

/** La proporción de Mystic para cada formato del estudio (`FORMATOS_IMAGEN`). */
export const PROPORCIONES_MYSTIC: Record<string, string> = {
  '1:1': 'square_1_1',
  '9:16': 'social_story_9_16',
  '16:9': 'widescreen_16_9',
  '4:3': 'classic_4_3',
  '3:4': 'traditional_3_4'
}

/** A qué resolución sube un video. Magnific cobra por cuadro y cada una cuesta más que la anterior. */
export const RESOLUCIONES_VIDEO_MAGNIFIC = [
  { value: '1k', label: '1K', detalle: 'Full HD' },
  { value: '2k', label: '2K', detalle: 'La de siempre' },
  { value: '4k', label: '4K', detalle: 'La que más gasta' }
] as const
export type ResolucionMagnific = (typeof RESOLUCIONES_VIDEO_MAGNIFIC)[number]['value']

export type TipoMagnific = 'imagen' | 'mystic' | 'video'

/**
 * Un pedido a Magnific. `subiendo`: abriendo el enlace temporal con que Magnific baja el video. `generando`: ya lo
 * tiene Magnific (`tarea`), y lo que pase después ya pudo cobrarse.
 */
export interface TrabajoMagnific {
  id: string
  tipo: TipoMagnific
  estado: 'en-fila' | 'subiendo' | 'generando' | 'bajando' | 'lista' | 'error'
  /** Ruta absoluta de lo que se mejora (imagen o video). */
  entrada?: string
  /** Ruta absoluta donde queda el resultado. Con imágenes, tal cual la da Magnific: PNG o JPG. */
  salida: string
  /** Lo que se escribe en `<salida>.huella` al terminar (el estudio de Imágenes marca así las listas). */
  huella?: string
  escala?: EscalaMagnific
  prompt?: string
  formato?: string
  resolucion?: ResolucionMagnific
  /** El número del pedido en Magnific: tras un cierre, se le pregunta por él en vez de pedirlo otra vez. */
  tarea?: string
  /** El hilo del video (los de la Entrega). */
  hilo?: string
  error?: string
  creado: number
  terminado?: number
}

export interface EstadoMagnific {
  conectada: boolean
  /** Las últimas cuatro letras de la llave. */
  final?: string
}

/** Cómo va mejorar un video de la Entrega (`GET /api/sessions/<id>/magnific?ruta=…`). */
export interface VideoMagnific {
  conectada: boolean
  trabajo?: Pick<TrabajoMagnific, 'id' | 'estado' | 'resolucion' | 'error' | 'creado'>
  /** Los ya mejorados de ese video, de la más alta a la más baja: rutas relativas a la carpeta del video. */
  hechos: { resolucion: ResolucionMagnific; ruta: string; t: number }[]
}

/** La carpeta, dentro de la del video, con lo mejorado: fuera de `out/` para que no cuente como otro video. */
export const CARPETA_MAGNIFIC = 'magnific'
export const nombreMejorado = (video: string, resolucion: ResolucionMagnific) => `${video.replace(/\.mp4$/i, '')}-${resolucion}.mp4`
