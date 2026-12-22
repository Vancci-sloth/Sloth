/** Lo de la comunidad del celular que no toca el teléfono ni la red. Lo prueba `comunidadPuro.test.ts`. */
import type { ComentarioComunidad } from '../../shared/types'

/** Cuándo se leyó el feed y cuántas cosas llevabas mandadas (publicar, comentar, me gusta). */
export interface Lectura {
  cuando: number
  envios: number
}

/** Lo que dura una lectura del feed al volver a la pantalla. */
const DURA = 2 * 60_000

/** Al volver al feed solo se lee de nuevo si mandaste algo desde entonces o si ya pasó un rato. */
export const tocaLeer = (l: Lectura, ahora: number, envios: number) => envios !== l.envios || ahora - l.cuando > DURA

export interface Conversacion {
  primero: ComentarioComunidad
  respuestas: ComentarioComunidad[]
}

/** Cada comentario con sus respuestas, en el orden en que llegaron. */
export function conversaciones(comentarios: ComentarioComunidad[]): Conversacion[] {
  const de = new Map<string, Conversacion>()
  for (const x of comentarios) if (!x.responde) de.set(x.id, { primero: x, respuestas: [] })
  for (const x of comentarios) if (x.responde) de.get(x.responde)?.respuestas.push(x)
  return [...de.values()]
}
