import { marked, type Tokens } from 'marked'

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
  const tokens = marked.lexer(texto)
  if (editorActual)
    marked.walkTokens(tokens, (t) => {
      if (t.type !== 'link' || t.text.trim().toLowerCase() !== 'abrir en el editor 3d') return
      if (URL.canParse(t.href, editorActual) && new URL(t.href, editorActual).href === editorActual) Object.assign(t, { type: 'text', text: '', tokens: [] })
    })
  imagenDelDisco = imagen
  try {
    // Cada bloque con las definiciones de enlaces del texto entero (`[uno][1]` … `[1]: https://…`).
    return tokens
      .flatMap((t) => (t.type === 'space' ? [] : [marked.parser(Object.assign([t], { links: tokens.links }))]))
      .filter((html) => !editorActual || html.trim() !== '<p></p>')
  } finally {
    imagenDelDisco = undefined
  }
}
