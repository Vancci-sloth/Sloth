import { marked, type Token, type Tokens, type TokensList } from 'marked'

/**
 * Markdown a HTML, sin HTML crudo. Lo que se dibuja lo escribe un agente que lee páginas de fuera (y en Ideas cita
 * comentarios de YouTube): un `<img onerror>` copiado tal cual correría en esta página, que puede usar la API de Sloth.
 * Por eso el HTML del texto sale escrito, salvo unas pocas etiquetas sin atributos, y los enlaces no pueden ejecutar nada.
 */
const escapar = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const INOFENSIVAS = /&lt;(\/?)(br|kbd|sub|sup|b|i|em|strong|u|s|mark|details|summary)\s*\/?&gt;/gi
/** Decodifica entidades HTML en un `href` antes de validar su esquema (`&#106;avascript:`, `&colon;`, etc.). */
const punto = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '')
const decodificarEntidades = (t: string) =>
  t
    .replace(/&#x([0-9a-f]+);?/gi, (_, h) => punto(parseInt(h, 16)))
    .replace(/&#(\d+);?/g, (_, d) => punto(parseInt(d, 10)))
    .replace(/&colon;?/gi, ':')
    .replace(/&tab;?/gi, '\t')
    .replace(/&newline;?/gi, '\n')
    .replace(/&amp;/gi, '&')
/** Sin esquema (relativa, `#ancla`), una letra de unidad (`C:\…`), web, correo o un archivo (el chat lo abre en su carpeta). */
const segura = (href: string) => {
  const limpia = decodificarEntidades(decodificarEntidades(href)).replace(/[\u0000-\u0020]/g, '').toLowerCase()
  return !/^[a-z][a-z0-9+.-]+:/.test(limpia) || /^(https?|mailto|file):/.test(limpia)
}
/**
 * La ruta del disco de una imagen (`C:\…`, `/Users/…` o `file:///…`); si no es del disco, vacía. Un `file://` es del
 * disco esté donde esté (en Mac, la carpeta temporal es `/var/folders/…`); el servidor solo da las de donde trabaja el hilo.
 */
const deDisco = (href: string) => {
  let ruta = href
  const archivo = /^file:\/\//i.test(href)
  try {
    if (archivo) ruta = decodeURIComponent(href.replace(/^file:\/\/\/?(?=[a-z]:)|^file:\/\//i, ''))
  } catch {
    // Un `%` suelto: se queda como venía.
  }
  return /^([A-Za-z]:[\\/]|\/(Users|home|Volumes|media|mnt|tmp)\/)/.test(ruta) || (archivo && ruta.startsWith('/')) ? ruta : ''
}
/** Cómo se pide al servidor una imagen del disco; solo durante `bloquesDeMarkdown` con hilo (el navegador no abre `C:\…`). */
let imagenDelDisco: ((ruta: string) => string) | undefined

marked.use({
  gfm: true,
  breaks: false,
  renderer: {
    html: ({ text }: Tokens.HTML | Tokens.Tag) => escapar(text).replace(INOFENSIVAS, '<$1$2>'),
    link(token: Tokens.Link) {
      return segura(token.href) ? false : this.parser.parseInline(token.tokens)
    },
    image(token: Tokens.Image) {
      const ruta = deDisco(token.href)
      if (ruta && imagenDelDisco) return `<img src="${escapar(imagenDelDisco(ruta))}" alt="${escapar(token.text)}">`
      return segura(token.href) && !ruta ? false : escapar(token.text)
    }
  }
})

/** El texto de un borrador del compositor: el campo lo lee tal cual, con sus saltos de línea. */
export const textoAHtml = (t: string) => t.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export const markdown = (texto: string) => marked.parse(texto, { async: false }) as string

/**
 * El mismo HTML que `markdown`, partido en sus bloques (párrafos, listas, código…). Un mensaje que el agente aún escribe
 * solo cambia en el último: el chat pinta cada bloque una vez y rehace solo ese (`Timeline.tsx`). Con `imagen`, una
 * imagen del disco se pide por esa URL.
 */
/** `editorActual`: en el editor 3D, el enlace «Abrir en el editor 3D» al mismo modelo que ya está abierto sobra y se quita. */
export function bloquesDeMarkdown(texto: string, imagen?: (ruta: string) => string, editorActual?: string): string[] {
  return dibujar(marked.lexer(texto), imagen, editorActual).flat()
}

/** El HTML de cada token, en su lugar: vacío si no pinta nada. */
function dibujar(tokens: TokensList, imagen?: (ruta: string) => string, editorActual?: string): string[][] {
  if (editorActual)
    marked.walkTokens(tokens, (t) => {
      if (t.type !== 'link' || t.text.trim().toLowerCase() !== 'abrir en el editor 3d') return
      if (URL.canParse(t.href, editorActual) && new URL(t.href, editorActual).href === editorActual) Object.assign(t, { type: 'text', text: '', tokens: [] })
    })
  imagenDelDisco = imagen
  try {
    // Cada bloque con las definiciones de enlaces del texto entero (`[uno][1]` … `[1]: https://…`).
    return tokens.map((t) => {
      if (t.type === 'space') return []
      const html = marked.parser(Object.assign([t], { links: tokens.links }))
      return editorActual && html.trim() === '<p></p>' ? [] : [html]
    })
  } finally {
    imagenDelDisco = undefined
  }
}

/** Una línea en blanco justo antes del bloque. */
const TRAS_BLANCO = /\n[ \t]*\n$/

/**
 * El primer token que lo que falte por llegar aún puede cambiar. Lo de antes de una línea en blanco ya está cerrado, salvo
 * una lista: sigue si lo nuevo resulta ser otro de sus puntos (un «2» suelto que acaba en «2. dos»). Sin línea en blanco,
 * tampoco es seguro: «texto⏎#» es un título hasta que llega «#etiqueta».
 */
function primeroAbierto(tokens: Token[]): number {
  let hasta = tokens.findLastIndex((t) => t.type !== 'space')
  for (; hasta > 0; hasta--) {
    const antes = tokens.slice(0, hasta).findLast((t) => t.type !== 'space')
    if (antes?.type !== 'list' && TRAS_BLANCO.test((tokens[hasta - 2]?.raw ?? '') + tokens[hasta - 1].raw)) break
  }
  return Math.max(0, hasta)
}

/**
 * `bloquesDeMarkdown` para un mensaje que se va escribiendo: da siempre lo mismo que ella con el texto entero, pero si el
 * texto solo creció, analiza desde el último bloque que aún puede cambiar. Analizarlo todo con cada trozo era casi todo
 * el trabajo de pintarlo (5 ms de 20 KB, hasta 20 veces por segundo).
 */
export function bloquesQueCrecen(imagen?: (ruta: string) => string, editorActual?: string): (texto: string) => string[] {
  let previo: string | undefined
  /** Los bloques ya cerrados y hasta qué letra del texto llegan. */
  let cerrados: string[] = []
  let desde = 0
  return (texto) => {
    const crecio = previo !== undefined && texto.startsWith(previo)
    previo = texto
    // Lo que se sale de su bloque obliga a leerlo todo: un `<a ` sin cerrar, y los saltos de línea de Windows, que cambian
    // las posiciones.
    if (!crecio || texto.includes('\r') || /<a\s/i.test(texto)) {
      cerrados = []
      desde = 0
      return bloquesDeMarkdown(texto, imagen, editorActual)
    }
    const cola = texto.slice(desde)
    const tokens = marked.lexer(cola)
    // Una definición (`[1]: https://…`) cambia también los bloques de antes.
    if (Object.keys(tokens.links).length) {
      const todo = desde === 0
      cerrados = []
      desde = 0
      return todo ? dibujar(tokens, imagen, editorActual).flat() : bloquesDeMarkdown(texto, imagen, editorActual)
    }
    // Antes de dibujar, que puede quitar un enlace.
    const n = tokens.map((t) => t.raw).join('') === cola ? primeroAbierto(tokens) : 0
    const largo = tokens.slice(0, n).reduce((s, t) => s + t.raw.length, 0)
    const html = dibujar(tokens, imagen, editorActual)
    const todos = [...cerrados, ...html.flat()]
    cerrados = [...cerrados, ...html.slice(0, n).flat()]
    desde += largo
    return todos
  }
}
