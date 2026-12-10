import type { Doc } from './base.ts'

/**
 * Lo que `rastrear.ts` saca de un texto que no controla: la fecha de una página o de un feed, y un post de X tal como lo da
 * FxTwitter. Aparte, para probarlo sin lanzar una pasada.
 */

/** Más allá de esto en el futuro, una fecha no es de publicación: un evento, o una zona horaria mal dicha. */
const FUTURO = 864e5

/** La fecha (ms) de un texto, o `null` si no se entiende o cae en el futuro. */
export function fechaDe(s: string | null | undefined, ahora = Date.now()): number | null {
  if (!s) return null
  const t = Date.parse(s.trim())
  return Number.isFinite(t) && t > 0 && t <= ahora + FUTURO ? t : null
}

export interface Post {
  url: string
  id: string
  text: string
  raw_text?: { facets?: Array<{ type: string; replacement?: string }> }
  author: { screen_name: string; name: string }
  created_timestamp: number
  likes?: number
  reposts?: number
  replies?: number
  views?: number
  bookmarks?: number
  quote?: Post
  replying_to?: { screen_name: string } | null
  reposted_by?: { screen_name: string } | null
}

const cifrasPost = (p: Post) =>
  [`${p.likes ?? 0} likes`, `${p.reposts ?? 0} reposts`, `${p.replies ?? 0} respuestas`, p.views ? `${p.views} vistas` : '', p.bookmarks ? `${p.bookmarks} guardados` : '']
    .filter(Boolean).join(' · ')

/**
 * El documento de un post, o `null` si es anterior a `desde` o le falta lo que lo hace un post (su enlace, su autor, su
 * fecha). Sin fecha, `new Date(NaN).toISOString()` lanzaba y se perdía la cuenta entera de esa pasada; sin el texto de la
 * cita, igual.
 */
export function docDePost(p: Post, fuente: string, desde: number): Doc | null {
  const fecha = Number(p?.created_timestamp) * 1000
  if (!p?.url || !p.author?.screen_name || !Number.isFinite(fecha) || fecha < desde) return null
  const fechaTexto = new Date(fecha).toISOString().slice(0, 16).replace('T', ' ')
  const q = p.quote
  const cita = q?.author?.screen_name ? `\n\n> Cita a @${q.author.screen_name} (${q.author.name ?? ''}): ${String(q.text ?? '').replace(/\n+/g, '\n> ')}\n> ${q.url ?? ''}` : ''
  const respuesta = p.replying_to?.screen_name ? `En respuesta a @${p.replying_to.screen_name}\n` : ''
  const texto = `@${p.author.screen_name} (${p.author.name ?? ''}) · ${fechaTexto} UTC · ${cifrasPost(p)}\n${p.url}\n\n${respuesta}${p.text ?? ''}${cita}`
  return {
    url: p.url,
    fuente,
    titulo: `Post de @${p.author.screen_name}`,
    fecha,
    visto: Date.now(),
    completo: false,
    extra: p.reposted_by?.screen_name ? `reposteado por @${p.reposted_by.screen_name}` : null,
    texto
  }
}
