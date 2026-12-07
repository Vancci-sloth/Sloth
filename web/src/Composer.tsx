import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { consultaBarra, filtrarBarra, type OpcionBarra } from './menu-estilos'
import type { Afinado, GastoFlow, Hueco, Model } from '../../shared/types'
import { proveedorDe, type Proveedor } from '../../shared/providers'
import { coincideModelo, gruposModelos, marcaDelPlan } from '../../shared/modelos'
import { imageUrl, Thumbs, type Attached } from './Images'
import { esIcono, Icono } from './Iconos'
import { FlowEnUso, LimitesContexto } from './LimitesContexto'
import { Dictado } from './Dictado'
import { Logo } from './Logos'
import { Segmento } from './Segmento'
import { VistaAyuda } from './Ayuda'
import type { Resumen } from './eventos'
import { compact } from './items'
import { invocacion, LINK, LINK_ICON, linkParts, QUOTE_EVENT, QUOTE_ICON, quoteRef, THREAD, THREAD_ICON, threadIconOf } from './etiquetas'
import { subir } from './web'
import { recordar, trasSubir } from './compositor'
import { nombreMarcada } from './anotaciones'

/**
 * El aviso con el que el inicio le pasa al compositor lo que se soltó fuera de él (`Soltar.tsx`): los archivos y el texto
 * (un enlace). Le pasa lo mismo que si se hubiera soltado encima.
 */
export const SOLTAR_EVENT = 'sloth:soltar'
export type Soltado = { files: File[]; texto: string }

/**
 * Si lo que se arrastra salió de esta misma página (un texto del campo, la imagen de una card): eso no se adjunta. Solo
 * lo de esta página dispara `dragstart`. Se olvida con `dragend` o, si lo arrastrado ya no está en la página para
 * avisarlo, después de soltarlo.
 */
let deAqui = false
addEventListener(
  'dragstart',
  (e) => {
    deAqui = true
    // Uno que la página cancela (el que sale de Sloth con un arrastre del sistema, `arrastre.ts`) no dispara `dragend`.
    setTimeout(() => e.defaultPrevented && (deAqui = false))
  },
  true
)
addEventListener('dragend', () => (deAqui = false), true)
addEventListener('drop', () => setTimeout(() => (deAqui = false)), true)
export const desdeFuera = () => !deAqui

/** Lo que trae algo soltado: sus archivos o, si no trae, el enlace o el texto. Se lee durante el `drop`, después ya no está. */
export function soltado(dt: DataTransfer): Soltado {
  const files = Array.from(dt.files)
  // `text/uri-list` lleva un enlace por línea, y comentarios con `#`.
  const enlaces = dt.getData('text/uri-list').split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('#'))
  return { files, texto: files.length ? '' : enlaces.join(' ') || dt.getData('text/plain') }
}

/** Lo escrito en el campo sin mandar: el HTML con sus etiquetas, el texto que saldría y las imágenes subidas. */
export interface Draft {
  html: string
  text: string
  images: (Attached & { chip: boolean })[]
}

export type { Choice } from '../../shared/modelos'
import type { Choice } from '../../shared/modelos'
export { gruposModelos }

/** Desde cuántas opciones un desplegable con `buscar` enseña su buscador (`Picker`). */
const BUSCAR_DESDE = 20

/** Las que Claude sabe leer. */
const IMAGE = /^image\/(png|jpeg|gif|webp)$/

function size(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`
}


/** El icono de una card: una imagen (`/icon.svg`), el nombre de un icono de trazo (`Iconos.tsx`) o un emoji de las de antes. */
export const Icon = ({ icon }: { icon: string }) =>
  icon.startsWith('/') ? <img className="icon-img" src={icon} alt="" /> : esIcono(icon) ? <Icono de={icon} className="icon-trazo" /> : <>{icon}</>

/**
 * El texto del campo, sin las etiquetas de imagen: las imágenes viajan aparte. La etiqueta de un archivo se vuelve su
 * ruta entre comillas, para que el agente la abra aunque tenga espacios; la de un hilo, su referencia entera.
 */
function read(el: Node): string {
  let out = ''
  el.childNodes.forEach((n) => {
    if (n.nodeType === Node.TEXT_NODE) out += n.textContent
    else if (n instanceof HTMLElement && n.dataset.path !== undefined) out += `"${n.dataset.path}"`
    else if (n instanceof HTMLElement && n.dataset.ref !== undefined) out += n.dataset.ref
    else if (n instanceof HTMLElement && !n.dataset.src) {
      if (n.tagName === 'BR') out += '\n'
      else out += (n.tagName === 'DIV' && out && !out.endsWith('\n') ? '\n' : '') + read(n)
    }
  })
  return out
}

/** Marca la invocación sin cambiar el texto enviado ni perder el cursor al seguir escribiendo. */
function etiquetarInvocacion(el: HTMLElement) {
  const sel = getSelection()
  const rango = sel?.rangeCount ? sel.getRangeAt(0) : undefined
  const dentro = rango && el.contains(rango.startContainer) && el.contains(rango.endContainer)
  const posicion = (node: Node, offset: number) => {
    const r = document.createRange()
    r.selectNodeContents(el)
    r.setEnd(node, offset)
    return r.toString().length
  }
  const cursor = dentro ? [posicion(rango.startContainer, rango.startOffset), posicion(rango.endContainer, rango.endOffset)] : undefined

  // Chromium puede conservar el estilo de una etiqueta borrada como <font>/<span style>. El campo sigue siendo plano.
  el.querySelectorAll<HTMLElement>('font, span[style], b').forEach((n) => {
    if (!n.closest('.chip')) n.replaceWith(...n.childNodes)
  })
  el.normalize()
  const anterior = el.querySelector<HTMLElement>('.invocacion-chip')
  const primero = el.firstChild
  const texto = primero?.textContent ?? ''
  const comando = invocacion(texto)
  if (anterior === primero && comando?.nombre === texto && anterior?.dataset.tipo === comando.tipo) return
  if (anterior) anterior.replaceWith(...anterior.childNodes)
  el.normalize()
  const nodo = el.firstChild
  const actual = nodo?.nodeType === Node.TEXT_NODE ? invocacion(nodo.textContent ?? '') : undefined
  if (actual && nodo) {
    const r = document.createRange()
    r.setStart(nodo, actual.inicio)
    r.setEnd(nodo, actual.inicio + actual.nombre.length)
    const etiqueta = document.createElement('span')
    etiqueta.className = 'chip invocacion-chip'
    etiqueta.dataset.tipo = actual.tipo
    etiqueta.title = `${actual.tipo}: ${actual.nombre}`
    r.surroundContents(etiqueta)
    // surroundContents deja un nodo vacío delante si la invocación empieza en el primer carácter.
    if (!el.firstChild?.textContent) el.firstChild?.remove()
  }

  // El cursor se repone solo con el campo enfocado: reponerlo al perder el foco se lo devolvía, y lo que se escribía en
  // el buscador de modelos caía en el mensaje.
  if (cursor && sel && document.activeElement === el) {
    const r = document.createRange()
    r.selectNodeContents(el)
    r.collapse(true)
    for (const [i, offset] of cursor.entries()) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
      let restante = offset
      let n = walker.nextNode()
      while (n && restante > (n.textContent?.length ?? 0)) {
        restante -= n.textContent?.length ?? 0
        n = walker.nextNode()
      }
      if (n) {
        if (i === 0) r.setStart(n, restante)
        else r.setEnd(n, restante)
      }
    }
    sel.removeAllRanges()
    sel.addRange(r)
  }
}

/** La etiqueta de una imagen dentro del texto, como en T3 Code: miniatura, nombre y peso. Se borra como una letra. */
function chip(file: File, src: string): HTMLElement {
  const el = document.createElement('span')
  el.className = 'chip'
  el.contentEditable = 'false'
  el.dataset.src = src
  const img = document.createElement('img')
  img.src = src
  const small = document.createElement('small')
  small.textContent = size(file.size)
  el.append(img, file.name || 'imagen.png', small)
  return el
}

/** La etiqueta de cualquier otro archivo: extensión, nombre y peso. Su ruta se pone al terminar de subir. */
function fileChip(file: File): HTMLElement {
  const el = document.createElement('span')
  el.className = 'chip'
  el.contentEditable = 'false'
  el.dataset.path = ''
  const ext = document.createElement('b')
  ext.className = 'ext'
  ext.textContent = (/\.(\w{1,5})$/.exec(file.name)?.[1] ?? 'archivo').toUpperCase()
  const small = document.createElement('small')
  small.textContent = size(file.size)
  el.append(ext, file.name, small)
  return el
}

/** La etiqueta de un hilo pegado: icono de su card y título. Guarda la referencia entera, que es lo que se manda. */
function threadChip(ref: string, title: string): HTMLElement {
  const el = document.createElement('span')
  el.className = 'chip'
  el.contentEditable = 'false'
  el.dataset.ref = ref
  el.title = ref
  const icon = threadIconOf(ref)
  el.innerHTML = `${icon ? '<span class="chip-emoji"></span>' : `<svg class="chip-icon" viewBox="0 0 24 24"><path d="${THREAD_ICON}"/></svg>`}<span class="chip-name"></span>`
  if (icon?.startsWith('/')) {
    const img = document.createElement('img')
    img.className = 'icon-img'
    img.src = icon
    img.alt = ''
    el.querySelector('.chip-emoji')!.append(img)
  } else if (icon) el.querySelector('.chip-emoji')!.textContent = icon
  el.querySelector('.chip-name')!.textContent = title
  return el
}

/** La etiqueta de un enlace pegado: eslabón, sitio y ruta. Guarda el enlace entero, que es lo que se manda. */
function linkChip(url: string): HTMLElement {
  const el = document.createElement('span')
  el.className = 'chip link-chip'
  el.contentEditable = 'false'
  el.dataset.ref = url
  el.title = url
  el.innerHTML = `<svg class="chip-icon" viewBox="0 0 24 24"><path d="${LINK_ICON}"/></svg><span class="chip-name"><span></span><small></small></span>`
  const [host, rest] = linkParts(url)
  el.querySelector('.chip-name span')!.textContent = host
  el.querySelector('.chip-name small')!.textContent = rest
  return el
}

/** La etiqueta de una cita: comillas y el texto en una línea. Guarda el bloque `>` entero, que es lo que se manda. */
function quoteChip(text: string): HTMLElement {
  const el = document.createElement('span')
  el.className = 'chip quote-chip'
  el.contentEditable = 'false'
  el.dataset.ref = quoteRef(text)
  el.title = text
  el.innerHTML = `<svg class="chip-icon" viewBox="0 0 24 24"><path d="${QUOTE_ICON}"/></svg><span class="chip-name"></span>`
  el.querySelector('.chip-name')!.textContent = text.trim().replace(/\s+/g, ' ')
  return el
}

/** El texto pegado, con cada referencia a un hilo y cada enlace vueltos etiqueta. Sin ninguno, nada: pega el navegador. */
function withChips(text: string): Node[] {
  if (!new RegExp(THREAD).test(text) && !LINK.test(text)) return []
  // `split` con un grupo deja: texto, título, texto, título…; la referencia entera se recupera con `match`.
  const refs = text.match(new RegExp(THREAD, 'g')) ?? []
  return text.split(new RegExp(THREAD, 'g')).flatMap((part, i) =>
    i % 2 === 0 ? withLinks(part) : [threadChip(refs[(i - 1) / 2], part), document.createTextNode(' ')],
  )
}

function withLinks(text: string): Node[] {
  const links = text.match(new RegExp(LINK, 'g')) ?? []
  const parts = text.split(new RegExp(LINK, 'g'))
  return parts.flatMap((part, i) => [
    ...(part ? [document.createTextNode(part)] : []),
    // Un espacio tras la etiqueta solo si cierra lo pegado: ahí hace falta para que el cursor quede después.
    ...(i < links.length ? [linkChip(links[i]), ...(parts[i + 1] ? [] : [document.createTextNode(' ')])] : []),
  ])
}

/**
 * Un hueco del pedido afinado: lo que solo decide quien pide el video. Se ve como su pregunta corta, subrayada; al
 * agente, si nadie lo llena, le llega como «decídelo tú». Guarda su pregunta y sus opciones, que siguen en el borrador.
 */
function huecoChip(h: Hueco): HTMLElement {
  const el = document.createElement('span')
  el.className = 'chip hueco-chip'
  el.contentEditable = 'false'
  el.dataset.ref = `[${h.pregunta} Decídelo tú.]`
  el.dataset.pregunta = h.pregunta
  el.dataset.opciones = JSON.stringify(h.opciones)
  el.title = h.pregunta
  el.innerHTML = '<span class="chip-name"></span><svg class="hueco-flecha" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>'
  el.querySelector('.chip-name')!.textContent = h.etiqueta
  return el
}

/** El pedido afinado para el campo: su texto (con enlaces y hilos vueltos etiqueta) y sus huecos en su sitio. */
function conHuecos(a: Afinado): Node[] {
  return a.texto.split(/\{\{(\d+)\}\}/).flatMap((parte, i) => {
    if (i % 2) {
      const h = a.huecos[Number(parte) - 1]
      return h ? [huecoChip(h)] : []
    }
    if (!parte) return []
    const nodos = withChips(parte)
    return nodos.length ? nodos : [document.createTextNode(parte)]
  })
}

/** Las opciones de un hueco, encima de él, y una respuesta propia. Lo elegido entra al campo como texto. */
function MenuHueco({ hueco, onElegir, onCerrar }: { hueco: HTMLElement; onElegir(texto: string): void; onCerrar(): void }) {
  const menu = useRef<HTMLDivElement>(null)
  const [otra, setOtra] = useState('')
  const [lugar, setLugar] = useState({ left: 12, bottom: 0 })
  const opciones = JSON.parse(hueco.dataset.opciones ?? '[]') as string[]
  const ancho = Math.min(300, innerWidth - 24)
  useLayoutEffect(() => {
    const r = hueco.getBoundingClientRect()
    setLugar({ left: Math.max(12, Math.min(r.left - 8, innerWidth - ancho - 12)), bottom: innerHeight - r.top + 8 })
    hueco.classList.add('abierto')
    menu.current?.showPopover()
    menu.current?.querySelector<HTMLElement>('.picker-option')?.focus({ preventScroll: true })
    return () => hueco.classList.remove('abierto')
  }, [hueco])
  useEffect(() => {
    const fuera = (e: PointerEvent) => !menu.current?.contains(e.target as Node) && !hueco.contains(e.target as Node) && onCerrar()
    addEventListener('pointerdown', fuera, true)
    return () => removeEventListener('pointerdown', fuera, true)
  }, [hueco, onCerrar])
  return (
    <div
      ref={menu}
      popover="manual"
      className="picker-menu picker-flotante hueco-menu"
      style={{ left: lugar.left, bottom: lugar.bottom, top: 'auto', width: ancho }}
      role="listbox"
      aria-label={hueco.dataset.pregunta}
      onKeyDown={(e) => {
        if (e.key === 'Escape') return e.preventDefault(), e.stopPropagation(), onCerrar()
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        e.preventDefault()
        const lista = Array.from(menu.current!.querySelectorAll<HTMLElement>('.picker-option, .hueco-otra'))
        const i = lista.indexOf(document.activeElement as HTMLElement)
        lista[(i + (e.key === 'ArrowDown' ? 1 : lista.length - 1)) % lista.length]?.focus()
      }}
    >
      <span className="picker-label">{hueco.dataset.pregunta}</span>
      {opciones.map((o) => (
        <button key={o} type="button" role="option" aria-selected={false} className="picker-option" onClick={() => onElegir(o)}>
          {o}
        </button>
      ))}
      <input
        className="hueco-otra"
        placeholder="Otra respuesta…"
        aria-label="Otra respuesta"
        value={otra}
        onChange={(e) => setOtra(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && otra.trim() && (e.preventDefault(), onElegir(otra.trim()))}
      />
    </div>
  )
}

/**
 * «Uso»: cuánto le queda al agente para recordar este chat y cuánto queda de tu plan, a un clic. Antes era un círculo con
 * un % junto a Enviar, y se leía como el avance del video. Todo se mide en lo que queda. Con el chat casi lleno sale un
 * punto ámbar y se puede resumir ya (lo mismo que escribir /compact); si no, el agente lo resume solo al llenarse. El plan
 * se consulta solo con la tarjeta abierta: pedirlo abre Claude Code o Codex. Debajo, los tokens que lleva el chat
 * (`TokensDelChat`).
 */
function Uso({ used, max, proveedor, flow, gasto, onCompactar }: { used: number; max: number; proveedor: Proveedor; flow?: GastoFlow; gasto?: Resumen; onCompactar?(): Promise<unknown> }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const root = useRef<HTMLSpanElement>(null)
  const queda = Math.max(0, 1 - used / max)
  const pct = Math.round(queda * 100)
  const full = queda < 0.15

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      root.current?.querySelector('button')?.focus()
    }
    addEventListener('pointerdown', away)
    addEventListener('keydown', esc)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', esc)
    }
  }, [open])

  return (
    <span ref={root} className={`uso ${full ? 'full' : ''} ${open ? 'open' : ''}`}>
      <button className="picker-trigger" aria-expanded={open} title="Memoria de este chat y tu plan" onClick={() => (setError(''), setOpen(!open))}>
        {full && <span className="punto" aria-label="Chat casi lleno" />}
        Uso
      </button>
      {open && (
        <span className="context-card" role="dialog" aria-label="Uso">
          <span className="picker-label">Memoria de este chat</span>
          <span className="context-figure">{full ? 'Casi llena' : `Queda ${pct} %`}</span>
          <span className="context-bar">
            <span style={{ width: `${queda * 100}%` }} />
          </span>
          <span className="context-nota">Es lo que el agente recuerda de esta conversación. Si se llena, resume lo antiguo solo y sigue trabajando.</span>
          {full && onCompactar && (
            <button className="context-resumir" onClick={() => onCompactar().then(() => setOpen(false), (e) => setError(e instanceof Error ? e.message : String(e)))}>
              Resumir ahora
            </button>
          )}
          {error && <span className="bad small">{error}</span>}
          {gasto && <TokensDelChat g={gasto} />}
          <LimitesContexto proveedor={proveedor} />
          <FlowEnUso delChat={flow} />
        </span>
      )}
    </span>
  )
}

const dolares = (usd: number) => `$${usd < 0.01 && usd > 0 ? usd.toFixed(3) : usd.toFixed(2)}`

/**
 * Los tokens del chat, en «Uso»: cuánto se leyó de la caché, cuánto nuevo y cuánto escribió el agente, en una barra y en
 * cifras, con los turnos y el último. Lo de la caché va aparte porque es casi todo lo leído y cuesta mucho menos: sin
 * eso, «12 M leídos» asusta más de lo que cobra. Sin ningún turno acabado, nada.
 */
function TokensDelChat({ g }: { g: Resumen }) {
  if (!g.turnos) return null
  const total = g.read + g.out
  const partes = [
    { clase: 'cache', nombre: 'Leídos de la caché', n: g.cache },
    { clase: 'nuevos', nombre: 'Leídos nuevos', n: g.nuevos },
    { clase: 'escritos', nombre: 'Escritos', n: g.out },
  ]
  const pctCache = g.read ? Math.round((g.cache / g.read) * 100) : 0
  const costo = g.cost > 0 ? `${g.sinCosto ? '≥ ' : ''}${dolares(g.cost)}` : ''
  return (
    <span className="context-limits">
      <span className="picker-label">Tokens de este chat</span>
      <span className="context-figure">
        {compact(total)} tokens{costo && ` · ${costo}`}
      </span>
      {total > 0 && (
        <span className="context-tokens" aria-hidden>
          {partes.map((p) => p.n > 0 && <span key={p.clase} className={p.clase} style={{ flexGrow: p.n }} />)}
        </span>
      )}
      {partes.map((p) => (
        <span className="context-limit-heading" key={p.clase}>
          <span><i className={`context-muestra ${p.clase}`} />{p.nombre}</span>
          <b>{compact(p.n)}{p.clase === 'cache' && g.read ? ` · ${pctCache} %` : ''}</b>
        </span>
      ))}
      <span className="context-limit-heading">
        <span>Turnos</span>
        <b>{g.turnos}</b>
      </span>
      {g.ultimo && (
        <span className="context-limit-heading">
          <span>Último turno</span>
          <b>{compact(g.ultimo.tokens)} tokens{g.ultimo.usd ? ` · ${dolares(g.ultimo.usd)}` : ''}</b>
        </span>
      )}
      <span className="context-nota">
        En cada turno el agente vuelve a leer la conversación entera. Lo que ya había leído sale de la caché, que cuesta una fracción (en Claude, la décima parte); lo que escribe es lo más caro por token.
        {g.sinCosto ? ` El costo no cuenta ${g.sinCosto === 1 ? 'un turno' : `${g.sinCosto} turnos`} que no lo informaron.` : ''}
      </span>
    </span>
  )
}

/** Dónde va la lista de un `Picker`. Con `junto` (el panel que lo contiene), a su lado, a ras de su borde de abajo: a
 * la derecha y, si no cabe, a la izquierda; sin sitio, como siempre. */
function lugarMenu(r: DOMRect, abajo: boolean | undefined, ancho: number | undefined, junto?: DOMRect) {
  if (junto) {
    const derecha = innerWidth - junto.right - 20
    const hueco = derecha >= 300 ? derecha : junto.left - 20
    if (hueco >= 300) {
      const width = Math.min(ancho ?? 280, hueco)
      const edge = Math.max(8, innerHeight - junto.bottom)
      return { down: false, max: Math.min(520, innerHeight - edge - 8), left: derecha >= 300 ? junto.right + 8 : junto.left - width - 8, edge, width }
    }
  }
  const above = r.top - 16
  const below = innerHeight - r.bottom - 16
  const down = abajo ? below >= 220 || below > above : above < 360 && below > above
  const width = Math.min(ancho ?? (abajo ? Math.max(220, r.width) : 280), innerWidth - 24)
  return { down, max: Math.max(0, Math.min(360, down ? below : above)), left: Math.max(12, Math.min(r.left, innerWidth - width - 12)), edge: down ? r.bottom + 8 : innerHeight - r.top + 8, width }
}

/**
 * Un desplegable con la cara de la app, en vez del nativo: el del sistema no se deja pintar. Se abre hacia arriba
 * (el compositor suele vivir abajo), salvo que arriba no quepa: en «Nuevo chat» el compositor está cerca del borde.
 * Se cierra al elegir, al hacer clic fuera o con Escape. También lo usa Opciones → Redes. Donde antes iba un
 * `<select>`, se usa a través de `Desplegable.tsx`, que le pone el valor elegido de etiqueta. Con `buscar` y una lista
 * larga (los modelos, con el catálogo de OpenRouter) lleva arriba un buscador: lo escrito filtra por nombre y por grupo.
 */
export function Picker(props: {
  label: ReactNode
  className?: string
  menuClassName?: string
  menuWidth?: number
  /** Dentro de otro menú: sube la lista a la capa superior para que no la recorte su contenedor. */
  flotante?: boolean
  /** Con `flotante`: el selector CSS del panel que lo contiene, para abrir la lista a su lado y no taparlo. */
  alLado?: string
  /** Con `flotante`: sigue al botón si su panel se desplaza, en vez de cerrarse. */
  seguirAncla?: boolean
  value: string
  disabled?: boolean
  /** En una página, no en el compositor: se abre hacia abajo si cabe, y su lista es al menos tan ancha como el botón. */
  abajo?: boolean
  /** Qué se elige, para quien no ve; y la ayuda al pasar el ratón. */
  nombre?: string
  titulo?: string
  /** Con más de `BUSCAR_DESDE` opciones, un buscador arriba de la lista; si es texto, ese es su ejemplo. */
  buscar?: boolean | string
  /**
   * `detalle` va a la derecha de la opción, apagado (lo que cuesta y tarda cada modelo). Con `proveedor`, su logo; con
   * `logo`, el de esa opción (en el grupo, el de su encabezado). Las marcas del plan traen su color (`marca`) y una línea
   * bajo el nombre (`nota`).
   */
  groups: { label: string; proveedor?: string; logo?: string; marca?: string; nota?: string; options: { value: string; label: ReactNode; detalle?: string; logo?: string; busca?: string }[] }[]
  /** Lo mismo que `nombre`, para quien no ve. */
  etiqueta?: string
  /**
   * Una ayuda por opción (las operaciones del editor 3D): un botón de información a su lado que, al pasar el ratón o al
   * enfocarlo, enseña `vista` junto a la lista (`Ayuda.tsx`). Con `alPasar`, también al pasar por la fila entera.
   */
  ayuda?: { etiqueta(value: string): string | undefined; vista(value: string): ReactNode; alPasar?: boolean }
  onChange(value: string): void
}) {
  const [open, setOpen] = useState(false)
  const [vista, setVista] = useState<{ valor: string; ancla: HTMLButtonElement }>()
  const esperaVista = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const idVista = useId()
  const mantenerVista = () => clearTimeout(esperaVista.current)
  const mostrarVista = (valor: string, ancla: HTMLButtonElement) => {
    mantenerVista()
    setVista((actual) => (actual?.ancla === ancla ? actual : { valor, ancla }))
  }
  const ocultarVista = () => {
    mantenerVista()
    esperaVista.current = setTimeout(() => setVista(undefined), 180)
  }
  useEffect(() => {
    if (!open) setVista(undefined)
    return () => clearTimeout(esperaVista.current)
  }, [open])
  // Hacia dónde se abre y cuánto alto le cabe; se mide al abrir.
  const [place, setPlace] = useState({ down: false, max: 360, left: 0, edge: 0, width: 280 })
  const root = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [busca, setBusca] = useState('')
  const largo = !!props.buscar && props.groups.reduce((n, g) => n + g.options.length, 0) > BUSCAR_DESDE
  const buscado = largo ? busca.trim() : ''
  // Con buscador y modelos del plan entre los demás: dos pestañas, para no enterrarlos bajo cientos. Buscando salen todos.
  const dePlan = (g: { proveedor?: string }) => g.proveedor === 'sloth'
  const mixto = largo && props.groups.some(dePlan) && props.groups.some((g) => g.proveedor && !dePlan(g))
  const [enPlan, setEnPlan] = useState(false)
  const groups = buscado
    ? props.groups.map((g) => ({ ...g, options: g.options.filter((o) => {
      const nombre = typeof o.label === 'string' ? o.label : ''
      return coincideModelo(buscado, o.busca ?? `${g.label} ${nombre} ${o.detalle ?? ''}`, nombre)
    }) })).filter((g) => g.options.length)
    // Lo que no es de ningún proveedor («Directo») sale en las dos.
    : mixto ? props.groups.filter((g) => !g.proveedor || dePlan(g) === enPlan) : props.groups
  const lugar = (r: DOMRect) => lugarMenu(r, props.abajo, props.menuWidth, props.alLado ? root.current?.closest(props.alLado)?.getBoundingClientRect() : undefined)

  const toggle = () => {
    if (!open) setBusca('')
    if (!open && root.current) {
      setEnPlan(props.groups.some((g) => dePlan(g) && g.options.some((o) => o.value === props.value)))
      setPlace(lugar(root.current.getBoundingClientRect()))
    }
    setOpen(!open)
  }

  useLayoutEffect(() => {
    if (open && props.flotante) menu.current?.showPopover()
  }, [open, props.flotante])

  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      root.current?.querySelector<HTMLButtonElement>('.picker-trigger')?.focus()
    }
    addEventListener('pointerdown', away)
    addEventListener('keydown', esc)
    // Que se vea la opción elegida aunque la lista sea larga.
    const elegido = menu.current?.querySelector<HTMLButtonElement>('.picker-option.on')
    elegido?.scrollIntoView({ block: 'nearest' })
    // Con buscador, el foco va a él para escribir: aquí y no con `autoFocus`, que en la capa superior llega antes de que se vea.
    if (largo) menu.current?.querySelector<HTMLInputElement>('.picker-buscar')?.focus({ preventScroll: true })
    else if (props.flotante) (elegido ?? menu.current?.querySelector<HTMLButtonElement>('.picker-option'))?.focus({ preventScroll: true })
    const mover = (e: Event) => {
      if (menu.current?.contains(e.target as Node)) return setVista(undefined)
      if (!props.flotante || root.current?.contains(e.target as Node)) return
      const r = props.seguirAncla && root.current?.getBoundingClientRect()
      if (r && r.bottom > 0 && r.top < innerHeight) setPlace(lugar(r))
      else setOpen(false)
    }
    addEventListener('resize', mover)
    addEventListener('scroll', mover, true)
    return () => {
      removeEventListener('pointerdown', away)
      removeEventListener('keydown', esc)
      removeEventListener('resize', mover)
      removeEventListener('scroll', mover, true)
    }
  }, [open, props.flotante, props.seguirAncla, props.menuWidth, props.alLado])

  return (
    <div ref={root} className={`picker ${props.className ?? ''} ${open ? 'open' : ''}`}>
      <button type="button" className="picker-trigger" disabled={props.disabled} aria-label={props.nombre ?? props.etiqueta} title={props.titulo} aria-haspopup="listbox" aria-expanded={open} onClick={toggle} onKeyDown={(e) => {
        if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); toggle() }
      }}>
        {props.label}
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div ref={menu} popover={props.flotante ? 'manual' : undefined} className={`picker-menu ${props.menuClassName ?? ''} ${props.flotante ? 'picker-flotante' : ''} ${place.down ? 'down' : ''}`} style={{ maxHeight: place.max, ...(props.flotante ? { left: place.left, width: place.width, top: place.down ? place.edge : 'auto', bottom: place.down ? 'auto' : place.edge } : {}) }} role="listbox" onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            setOpen(false)
            root.current?.querySelector<HTMLButtonElement>('.picker-trigger')?.focus()
            return
          }
          if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
          // En el buscador, Inicio y Fin mueven el cursor por lo escrito.
          if (e.target instanceof HTMLInputElement && (e.key === 'Home' || e.key === 'End')) return
          e.preventDefault()
          const opciones = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('.picker-option, .picker-info') ?? [])
          const actual = opciones.indexOf(document.activeElement as HTMLButtonElement)
          const siguiente = e.key === 'Home' ? 0 : e.key === 'End' ? opciones.length - 1 : (actual + (e.key === 'ArrowDown' ? 1 : -1) + opciones.length) % opciones.length
          opciones[siguiente]?.focus()
        }}>
          {largo && (
            <input
              className="picker-buscar"
              placeholder={typeof props.buscar === 'string' ? props.buscar : 'Buscar'}
              aria-label="Buscar en la lista"
              value={busca}
              onChange={(e) => {
                setBusca(e.target.value)
                // La lista guarda el alto con que se abrió: si encogiera, la caja donde escribes se iría moviendo.
                if (menu.current) menu.current.style.minHeight ||= `${menu.current.offsetHeight}px`
              }}
              onKeyDown={(e) => e.key === 'Enter' && menu.current?.querySelector<HTMLButtonElement>('.picker-option')?.click()}
            />
          )}
          {mixto && !buscado && (
            <Segmento<string>
              label="Qué modelos"
              valor={enPlan ? 'plan' : 'propios'}
              opciones={[{ id: 'propios', texto: 'Modelos' }, { id: 'plan', texto: 'Premium', title: 'Los modelos del plan' }]}
              onCambio={(id) => {
                setEnPlan(id === 'plan')
                if (!menu.current) return
                menu.current.style.minHeight ||= `${menu.current.offsetHeight}px`
                menu.current.scrollTop = 0
              }}
            />
          )}
          {largo && !groups.length && <span className="picker-label">Nada con ese nombre</span>}
          {groups.map((g) => (
            <div key={g.label} className="picker-group" data-proveedor={g.proveedor} data-marca={g.marca}>
              <span className="picker-label">
                {(g.logo ?? g.proveedor) && <Logo de={(g.logo ?? g.proveedor)!} chico />}
                {g.nota ? <span className="picker-marca">{g.label}<small>{g.nota}</small></span> : g.label}
              </span>
              {g.options.map((o) => {
                const opcion = (
                  <button
                    type="button"
                    key={o.value}
                    role="option"
                    aria-selected={o.value === props.value}
                    className={`picker-option ${o.value === props.value ? 'on' : ''}`}
                    onClick={() => {
                      setOpen(false)
                      if (o.value !== props.value) props.onChange(o.value)
                    }}
                  >
                    {o.logo ? <span className="picker-modelo-logo"><Logo de={o.logo} chico />{o.label}</span> : o.label}
                    {o.detalle && <span className="picker-detalle">{o.detalle}</span>}
                    {o.value === props.value && (
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M20 6 9 17l-5-5" />
                      </svg>
                    )}
                  </button>
                )
                const ayuda = props.ayuda?.etiqueta(o.value)
                if (!ayuda) return opcion
                return (
                  <div
                    className="picker-fila-info"
                    key={o.value}
                    onPointerEnter={props.ayuda?.alPasar ? (e) => {
                      const info = e.currentTarget.querySelector<HTMLButtonElement>('.picker-info')
                      if (info && e.pointerType !== 'touch') mostrarVista(o.value, info)
                    } : undefined}
                    onPointerLeave={props.ayuda?.alPasar ? ocultarVista : undefined}
                  >
                    {opcion}
                    <button
                      type="button"
                      className="picker-info"
                      aria-label={`Información: ${ayuda}`}
                      aria-describedby={vista?.valor === o.value ? idVista : undefined}
                      onPointerEnter={(e) => e.pointerType !== 'touch' && mostrarVista(o.value, e.currentTarget)}
                      onPointerLeave={ocultarVista}
                      onFocus={(e) => e.currentTarget.matches(':focus-visible') && mostrarVista(o.value, e.currentTarget)}
                      onBlur={ocultarVista}
                      onClick={(e) => mostrarVista(o.value, e.currentTarget)}
                    >
                      <Icono de="informacion" />
                    </button>
                  </div>
                )
              })}
            </div>
          ))}
        </div>
      )}
      {open && vista && menu.current && props.ayuda && (
        <VistaAyuda id={idVista} ancla={vista.ancla} menu={menu.current} mantener={mantenerVista} ocultar={ocultarVista}>
          {props.ayuda.vista(vista.valor)}
        </VistaAyuda>
      )}
    </div>
  )
}

/**
 * El campo de texto y el modelo. Enter manda, Shift+Enter baja de línea. Una imagen pegada o soltada se adjunta (se ve
 * en miniatura y, si ya hay texto, como etiqueta donde está el cursor); cualquier otro archivo entra como etiqueta y
 * le llega al agente como su ruta. Un enlace pegado también se ve como etiqueta. El clip abre el explorador y hace lo mismo con lo que elijas.
 *
 * Se puede mandar con los adjuntos aún subiendo: el mensaje espera a que acaben y sale solo (`enEspera`). Con el campo
 * vacío, ↑ trae lo último que mandaste en el hilo (`enviados`). Y sobre una imagen adjunta se puede dibujar antes de
 * mandarla (el lápiz de su miniatura, `Anotar.tsx`).
 */
export function Composer(props: {
  models: Model[]
  initial?: Choice
  /** Si llega, manda sobre lo que el compositor eligió: el inicio lo usa para que la card cambie el modelo. */
  choice?: Choice
  running?: boolean
  /** Sigue algo corriendo en segundo plano (subagentes, comandos): Detener lo para aunque el turno haya acabado. */
  background?: boolean
  /** Cambiar de modelo cierra el agente, y con él lo que corre en segundo plano. */
  lockModel?: boolean
  autoFocus?: boolean
  /** Lo que ocupa la conversación en la ventana del modelo. Sin él no sale «Uso». */
  context?: { used: number; max: number }
  /** Los videos de Google Flow de este chat y sus créditos, para «Uso». */
  flow?: GastoFlow
  /** Lo que lleva gastado el chat (tokens, turnos, costo), para «Uso». */
  gasto?: Resumen
  /** «Resumir ahora» en «Uso», con el chat casi lleno: lo mismo que escribir /compact. */
  onCompactar?(): Promise<unknown>
  /** Lo que la card añade a la barra, junto al modelo (la serie, la carpeta, el lote…). */
  extra?: ReactNode
  /** Se puede mandar sin escribir nada: lo que se pide ya va en la barra (una serie, que elige sola su tema). */
  vacio?: boolean
  /** En vez de elegir modelo y esfuerzo aquí: el hilo nuevo trae su propio selector («Optimizado» o «Avanzado»). */
  modelos?: ReactNode
  placeholder: string
  /** Por qué aún no se puede mandar (falta la cuenta…): el botón de enviar lo dice y no manda. */
  bloqueo?: string
  /** Lo que había escrito, para retomar un borrador. Solo cuenta al montarse. */
  draft?: Draft
  /** Cada cambio del campo, para guardarlo como borrador. */
  onDraft?(draft: Draft): void
  /** En el inicio: `/` y unas letras al principio del campo abren el menú para cambiar de estilo (`menu-estilos.ts`). */
  estilos?: OpcionBarra[]
  onEstilo?(id: string): void
  /**
   * En el hilo nuevo de un estilo, «Afinar»: el agente reescribe el pedido para `para` (`server/afinar.ts`) y lo que solo
   * tú decides queda como hueco en el campo, con sus opciones. «Deshacer» vuelve a lo que escribiste.
   */
  afinar?: { para: string; pedir(texto: string, choice: Choice): Promise<Afinado> }
  /** Con el agente trabajando, le llega ya, en mitad del turno. */
  onSend(text: string, choice: Choice, images: string[]): Promise<unknown>
  /** Si falla, el modelo vuelve al de antes y el error sale en la barra, como los de mandar. Lo mismo al detener. */
  onChoice?(choice: Choice): Promise<unknown> | void
  onStop?(): Promise<unknown> | void
  /** Lo que ya mandaste en este hilo, del más viejo al más nuevo: con el campo vacío, ↑ lo trae. Se pide al pulsar. */
  enviados?(): string[]
}) {
  const [text, setText] = useState(props.draft?.text ?? '')
  const [images, setImages] = useState(props.draft?.images ?? [])
  const [uploading, setUploading] = useState(0)
  // «Enviar» con adjuntos subiendo: el mensaje espera a que acaben. Si una subida falla mientras, ya no se manda.
  const [enEspera, setEnEspera] = useState(false)
  const falloSubida = useRef(false)
  // El mensaje ya enviado que ↑ puso en el campo, mientras siga sin tocar: ↑ y ↓ se mueven desde él.
  const recuerdo = useRef<{ indice: number; texto: string } | null>(null)
  // Con el micrófono abierto no se afina: lo dictado aún está llegando.
  const [microfono, setMicrofono] = useState(false)
  const [own, setChoice] = useState<Choice | undefined>(props.initial)
  const choice = props.choice ?? own
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  // Las vistas previas `blob:` que creó este campo: se sueltan al quitar la imagen, al enviar y al cerrarse.
  const blobs = useRef(new Set<string>())
  function liberar(src: string) {
    if (blobs.current.delete(src)) URL.revokeObjectURL(src)
  }
  useEffect(() => () => blobs.current.forEach((src) => URL.revokeObjectURL(src)), [])
  // «Afinar»: lo que había antes (para deshacer y verlo), los huecos que quedan y el que tiene su menú abierto.
  const [afinando, setAfinando] = useState(false)
  const [afinado, setAfinado] = useState<{ antes: string; escrito: string } | null>(null)
  const [verEscrito, setVerEscrito] = useState(false)
  const [huecos, setHuecos] = useState(0)
  const [abierto, setAbierto] = useState<HTMLElement | null>(null)
  // Otro estilo: lo afinado era para el de antes.
  useEffect(() => setAfinado(null), [props.afinar?.para])

  useEffect(() => {
    if (!own && props.initial) setChoice(props.initial)
  }, [props.initial, own])

  useEffect(() => {
    if (!props.draft) return
    box.current!.innerHTML = props.draft.html
    etiquetarInvocacion(box.current!)
    if (!props.autoFocus) return
    // El cursor al final, para seguir escribiendo donde se dejó.
    box.current!.focus()
    getSelection()?.selectAllChildren(box.current!)
    getSelection()?.collapseToEnd()
  }, [])

  useEffect(() => {
    if (props.autoFocus && !props.draft) box.current?.focus()
  }, [props.autoFocus])

  // Las vistas previas `blob:` mueren con la página: el borrador guarda la URL del servidor de cada imagen.
  useEffect(() => {
    if (!props.onDraft) return
    let html = box.current!.innerHTML
    const saved = images.map((i) => {
      const src = i.src.startsWith('blob:') ? imageUrl(i.path) : i.src
      html = html.replaceAll(i.src, src)
      return { ...i, src }
    })
    props.onDraft({ html, text, images: saved })
  }, [text, images])

  /** Lee el campo tras cada cambio. Borrar una etiqueta quita su imagen. */
  function sync() {
    const el = box.current!
    etiquetarInvocacion(el)
    const leido = read(el)
    setText(leido)
    const shown = new Set(Array.from(el.querySelectorAll<HTMLElement>('[data-src]'), (c) => c.dataset.src))
    setImages((list) =>
      list.filter((i) => {
        const queda = !i.chip || shown.has(i.src)
        if (!queda) liberar(i.src)
        return queda
      }),
    )
    setHuecos(el.querySelectorAll('.hueco-chip').length)
    if (!leido.trim()) setAfinado(null)
  }

  /** El agente reescribe lo escrito; las imágenes del texto se quedan, al final. Se abre el primer hueco. */
  async function afinarPedido() {
    const el = box.current!
    if (!props.afinar || !choice || afinando || !text.trim()) return
    setAfinando(true)
    setError('')
    setAbierto(null)
    try {
      const a = await props.afinar.pedir(text.trim(), choice)
      const antes = el.innerHTML
      const imagenes = Array.from(el.querySelectorAll<HTMLElement>('[data-src]'))
      el.replaceChildren(...conHuecos(a), ...imagenes.flatMap((n) => [document.createTextNode(' '), n]))
      // Afinar otra vez lo ya afinado: deshacer vuelve a lo que escribiste tú.
      setAfinado((ya) => ya ?? { antes, escrito: text.trim() })
      sync()
      el.focus()
      getSelection()?.selectAllChildren(el)
      getSelection()?.collapseToEnd()
      setAbierto(el.querySelector<HTMLElement>('.hueco-chip'))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setAfinando(false)
    }
  }

  function deshacer() {
    const el = box.current!
    el.innerHTML = afinado!.antes
    setAfinado(null)
    setAbierto(null)
    sync()
    el.focus()
    getSelection()?.selectAllChildren(el)
    getSelection()?.collapseToEnd()
  }

  /** Lo elegido en un hueco entra como texto, y el cursor queda detrás. */
  function llenarHueco(hueco: HTMLElement, respuesta: string) {
    const nodo = document.createTextNode(respuesta)
    hueco.replaceWith(nodo)
    setAbierto(null)
    // El cursor antes de `sync`: al juntar el texto, `nodo` deja de existir, y el cursor se conserva por su posición.
    box.current!.focus()
    const r = document.createRange()
    r.setStartAfter(nodo)
    r.collapse(true)
    getSelection()?.removeAllRanges()
    getSelection()?.addRange(r)
    sync()
  }

  /**
   * Lo dictado (`Dictado.tsx`) entra al final del campo, en un solo trozo provisional que Deepgram corrige mientras
   * hablas; al confirmarlo, el siguiente empieza otro. No sigue al cursor: reemplazar el texto provisional lo movería.
   */
  const dictando = useRef<HTMLSpanElement | null>(null)
  function textoDictado(texto: string, final: boolean) {
    const campo = box.current
    if (!campo) return
    let trozo = dictando.current
    if (trozo && !campo.contains(trozo)) trozo = dictando.current = null
    if (!trozo && texto) {
      trozo = document.createElement('span')
      campo.append(document.createTextNode(read(campo).trim() ? ' ' : ''), trozo)
      dictando.current = trozo
    }
    if (!trozo) return
    trozo.textContent = texto
    if (final) dictando.current = null
    sync()
  }

  /** Pone algo donde está el cursor, o al final si el cursor no está en el campo. */
  function insert(...nodes: Node[]) {
    const el = box.current!
    if (!nodes.length) return
    const sel = getSelection()
    let range = sel?.rangeCount ? sel.getRangeAt(0) : null
    if (!range || !el.contains(range.commonAncestorContainer)) {
      range = document.createRange()
      range.selectNodeContents(el)
      range.collapse(false)
    }
    range.deleteContents()
    for (const n of [...nodes].reverse()) range.insertNode(n)
    range.setStartAfter(nodes[nodes.length - 1])
    range.collapse(true)
    sel?.removeAllRanges()
    sel?.addRange(range)
    sync()
  }

  // Una cita elegida en la conversación entra al final del campo, y el cursor queda detrás para comentarla.
  useEffect(() => {
    const quote = (e: Event) => {
      insert(quoteChip((e as CustomEvent<string>).detail), document.createTextNode(' '))
      box.current?.focus()
    }
    addEventListener(QUOTE_EVENT, quote)
    return () => removeEventListener(QUOTE_EVENT, quote)
  }, [])

  /** Lo soltado, aquí o en cualquier parte del inicio: los archivos se adjuntan; un enlace entra como etiqueta, como al pegarlo. */
  function soltar({ files, texto }: Soltado) {
    const el = box.current!
    const sel = getSelection()
    const dentro = !!sel?.rangeCount && el.contains(sel.getRangeAt(0).commonAncestorContainer)
    el.focus()
    // Si el cursor no estaba en el campo, va al final: ahí entra lo soltado.
    if (!dentro) (sel?.selectAllChildren(el), sel?.collapseToEnd())
    if (files.length) return void attach(files)
    if (!texto.trim()) return
    const nodes = withChips(texto)
    insert(...(nodes.length ? nodes : [document.createTextNode(texto)]))
  }
  const alSoltar = useRef(soltar)
  alSoltar.current = soltar
  useEffect(() => {
    const oir = (e: Event) => alSoltar.current((e as CustomEvent<Soltado>).detail)
    addEventListener(SOLTAR_EVENT, oir)
    return () => removeEventListener(SOLTAR_EVENT, oir)
  }, [])

  const model = props.models.find((m) => m.id === choice?.model)

  // Una imagen que aún sube todavía no está en `images`, pero ya es algo que mandar.
  const empty = !props.vacio && !text.trim() && !images.length && !uploading
  const trabajando = props.running || props.background

  // El menú de «/»: sale mientras el campo es solo `/` y unas letras. Escape lo cierra hasta que cambie lo escrito.
  const idMenu = useId()
  const consulta = props.estilos && !images.length ? consultaBarra(text) : undefined
  const [menuCerrado, setMenuCerrado] = useState(false)
  const [activa, setActiva] = useState(0)
  const enMenu = consulta === undefined || menuCerrado ? [] : filtrarBarra(props.estilos!, consulta)
  const opcionActiva = enMenu[Math.min(activa, enMenu.length - 1)]
  useEffect(() => {
    setActiva(0)
    setMenuCerrado(false)
  }, [consulta])
  /** Cambia de estilo y deja el campo vacío, con el cursor: para escribir el pedido ya. */
  function elegirEstilo(o: OpcionBarra) {
    box.current!.replaceChildren()
    sync()
    props.onEstilo?.(o.id)
    box.current!.focus()
  }

  function submit() {
    if (empty || !choice || busy || enEspera || props.bloqueo) return
    // Con adjuntos subiendo no se manda a medias: espera a que acaben y sale solo (el efecto de abajo).
    if (uploading) {
      falloSubida.current = false
      setError('')
      return setEnEspera(true)
    }
    void mandar()
  }

  async function mandar() {
    if (empty || !choice || busy || props.bloqueo) return
    setBusy(true)
    setError('')
    try {
      await props.onSend(text.trim(), choice, images.map((i) => i.path))
      recuerdo.current = null
      box.current!.replaceChildren()
      setText('')
      images.forEach((i) => liberar(i.src))
      setImages([])
      setAfinado(null)
      setAbierto(null)
      setHuecos(0)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (!enEspera) return
    const que = trasSubir(uploading, falloSubida.current)
    if (que === 'esperar') return
    setEnEspera(false)
    if (que === 'mandar') void mandar()
    else setError((e) => `${e || 'No se pudo subir un adjunto.'} Tu mensaje no se mandó: sigue en el campo.`)
  }, [enEspera, uploading])

  /** Pone en el campo un mensaje ya enviado (o lo vacía), con el cursor al final. */
  function poner(texto: string, indice: number | null) {
    const el = box.current!
    el.replaceChildren(...(texto ? [document.createTextNode(texto)] : []))
    sync()
    // Lo que se lee del campo, no lo que se puso: es con lo que se compara para saber si sigue sin tocar.
    recuerdo.current = indice === null ? null : { indice, texto: read(el) }
    el.focus()
    getSelection()?.selectAllChildren(el)
    getSelection()?.collapseToEnd()
  }

  /** La imagen marcada (`Anotar.tsx`) se sube y ocupa el lugar de la que había, en las miniaturas y en su etiqueta. */
  async function reemplazar(image: Attached, marcada: Blob) {
    const nombre = nombreMarcada(image.path, marcada.type)
    const res = await subir(`/api/upload?name=${encodeURIComponent(nombre)}`, marcada)
    const { path, error } = await res.json().catch(() => ({}))
    if (!res.ok || typeof path !== 'string') throw new Error(`No se pudo subir la imagen marcada: ${error ?? `el servidor respondió ${res.status}`}`)
    const src = URL.createObjectURL(marcada)
    blobs.current.add(src)
    const etiqueta = box.current?.querySelector<HTMLElement>(`[data-src="${image.src}"]`)
    if (etiqueta) {
      etiqueta.dataset.src = src
      etiqueta.querySelector('img')?.setAttribute('src', src)
    }
    setImages((list) => list.map((i) => (i.path === image.path ? { ...i, path, src } : i)))
    liberar(image.src)
  }

  /** El modelo cambia a la vista al elegirlo; si el servidor no lo acepta, vuelve al de antes y dice por qué. */
  async function pick(next: Choice) {
    const antes = own
    setChoice(next)
    setError('')
    try {
      await props.onChoice?.(next)
    } catch (e) {
      setChoice(antes)
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  async function stop() {
    setError('')
    try {
      await props.onStop?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  async function attach(files: File[]) {
    setUploading((n) => n + files.length)
    // Como en T3: sin texto escrito, la imagen solo sale arriba en miniatura; con texto, además lleva su etiqueta. Las
    // etiquetas entran ya, donde está el cursor; la vista previa sale del archivo mismo y no espera al servidor.
    const chipped = !!read(box.current!).trim()
    // Los demás archivos siempre llevan etiqueta: es lo que el agente recibe como ruta.
    const srcs = files.map((f) => (IMAGE.test(f.type) ? URL.createObjectURL(f) : ''))
    for (const src of srcs) if (src) blobs.current.add(src)
    const chips = files.map((f, i) => (srcs[i] ? (chipped ? chip(f, srcs[i]) : null) : fileChip(f)))
    insert(...chips.flatMap((c) => (c ? [c, document.createTextNode(' ')] : [])))
    for (const [i, file] of files.entries()) {
      const src = srcs[i]
      try {
        const res = await subir(`/api/upload?name=${encodeURIComponent(file.name || 'imagen.png')}`, file)
        // Si el servidor no la guardó, no hay ruta: adjuntarla le mandaría al agente "undefined".
        const { path, error } = await res.json().catch(() => ({}))
        if (!res.ok || typeof path !== 'string') throw new Error(`No se pudo subir «${file.name || 'imagen.png'}»: ${error ?? `el servidor respondió ${res.status}`}`)
        const chip = chipped && !!src
        // Si borraron la etiqueta mientras subía, la imagen ya no va.
        if (chip && !box.current?.querySelector(`[data-src="${src}"]`)) {
          liberar(src)
          continue
        }
        if (src) setImages((list) => [...list, { path, src, chip }])
        else {
          chips[i]!.dataset.path = path
          sync()
        }
      } catch (e) {
        // Su etiqueta se va también: a la vista no queda nada que no vaya a llegar.
        chips[i]?.remove()
        if (src) liberar(src)
        sync()
        falloSubida.current = true
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setUploading((n) => n - 1)
      }
    }
  }

  return (
    <>
      {afinado && props.afinar && (
        <div className="afinado">
          <span className="afinado-quien">
            <Icono de="lapiz" className="icon-trazo" />
            Afinado para {props.afinar.para}
          </span>
          {huecos > 0 && <span className="afinado-falta">{huecos === 1 ? 'Falta 1 hueco: si lo dejas, lo decide el agente' : `Faltan ${huecos} huecos: si los dejas, los decide el agente`}</span>}
          <span className="spacer" />
          <button type="button" aria-expanded={verEscrito} onClick={() => setVerEscrito((v) => !v)}>
            {verEscrito ? 'Ocultar lo que escribiste' : 'Ver lo que escribiste'}
          </button>
          <button type="button" onClick={deshacer}>
            <Icono de="reabrir" className="icon-trazo" />
            Deshacer
          </button>
        </div>
      )}
      {afinado && verEscrito && <p className="afinado-escrito">{afinado.escrito}</p>}
      {abierto && box.current?.contains(abierto) && (
        <MenuHueco
          hueco={abierto}
          onElegir={(t) => llenarHueco(abierto, t)}
          onCerrar={() => {
            setAbierto(null)
            box.current?.focus()
          }}
        />
      )}
    <div
      className={`composer ${dragging ? 'dragging' : ''}`}
      // De qué agente es el modelo elegido: los temas le dan su color (`temas/`).
      data-proveedor={choice?.model ? proveedorDe(choice.model) : undefined}
      data-marca={marcaDelPlan(choice?.model)}
      onDragOver={(e) => (e.preventDefault(), setDragging(true))}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        if (desdeFuera()) soltar(soltado(e.dataTransfer))
      }}
    >
      <Thumbs
        images={images}
        onRemove={(image) => {
          box.current?.querySelector(`[data-src="${image.src}"]`)?.remove()
          setImages((list) => list.filter((i) => i !== image))
          liberar(image.src)
          sync()
        }}
        onAnotar={reemplazar}
      />
      {opcionActiva && (
        <div className="barra-menu">
          <span className="barra-titulo">Cambiar de estilo</span>
          <div role="listbox" id={idMenu} aria-label="Estilos">
            {enMenu.map((o) => (
              <div
                key={o.id}
                id={`${idMenu}-${o.id}`}
                role="option"
                aria-selected={o === opcionActiva}
                className={`barra-opcion${o === opcionActiva ? ' activa' : ''}`}
                // Se elige con el clic (al soltar, y con el dedo sin elegir al desplazar); al apretar, el campo no
                // pierde el foco.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => elegirEstilo(o)}
                onPointerMove={() => o !== opcionActiva && setActiva(enMenu.indexOf(o))}
                ref={o === opcionActiva ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
              >
                {o.icono && (
                  <span className="barra-icono">
                    <Icon icon={o.icono} />
                  </span>
                )}
                <span className="barra-nombre">{o.titulo}</span>
                {o.detalle && <span className="barra-detalle">{o.detalle}</span>}
              </div>
            ))}
          </div>
          <span className="barra-pie">
            <kbd>↑</kbd> <kbd>↓</kbd> para moverte, <kbd>Enter</kbd> para elegir, <kbd>Esc</kbd> para cerrar
          </span>
        </div>
      )}
      <div className="editor">
        {!text && !images.some((i) => i.chip) && (
          <span className="placeholder">{props.running ? 'Enter le llega ya, en mitad del turno' : props.placeholder}</span>
        )}
        <div
          ref={box}
          className="field"
          // Mientras afina, lo escrito no cambia: la respuesta lo reemplaza.
          contentEditable={afinando ? 'false' : 'plaintext-only'}
          aria-busy={afinando}
          role="textbox"
          aria-multiline
          aria-label={props.placeholder.replace(/…$/, '').replace(/… /g, ', ')}
          aria-controls={opcionActiva ? idMenu : undefined}
          aria-activedescendant={opcionActiva ? `${idMenu}-${opcionActiva.id}` : undefined}
          onInput={sync}
          onClick={(e) => {
            const hueco = (e.target as HTMLElement).closest<HTMLElement>('.hueco-chip')
            if (hueco) setAbierto(hueco === abierto ? null : hueco)
          }}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files)
            if (files.length) {
              e.preventDefault()
              attach(files)
              return
            }
            const nodes = withChips(e.clipboardData.getData('text/plain'))
            if (!nodes.length) return
            e.preventDefault()
            insert(...nodes)
          }}
          onKeyDown={(e) => {
            if (opcionActiva) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault()
                const n = enMenu.length
                return setActiva((enMenu.indexOf(opcionActiva) + (e.key === 'ArrowDown' ? 1 : n - 1)) % n)
              }
              if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') return e.preventDefault(), elegirEstilo(opcionActiva)
              if (e.key === 'Escape') return e.preventDefault(), e.stopPropagation(), setMenuCerrado(true)
            }
            // Tab abre el primer hueco que queda.
            const hueco = e.key === 'Tab' && !e.shiftKey ? box.current!.querySelector<HTMLElement>('.hueco-chip') : null
            if (hueco) return e.preventDefault(), setAbierto(hueco)
            // Con el campo vacío, ↑ trae lo último que mandaste; mientras no lo toques, ↑ y ↓ siguen por lo enviado.
            if (props.enviados && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !e.nativeEvent.isComposing) {
              const escrito = read(box.current!)
              const desde = recuerdo.current && escrito === recuerdo.current.texto ? recuerdo.current.indice : null
              // Con una imagen ya puesta en el campo no: traer lo recordado la quitaría.
              const r = desde !== null || (!escrito.trim() && !box.current!.querySelector('[data-src]')) ? recordar(props.enviados(), desde, e.key) : undefined
              if (r) return e.preventDefault(), poner(r.texto, r.indice)
            }
            // Escape suelta el mensaje que esperaba a sus adjuntos.
            if (e.key === 'Escape' && enEspera) return e.preventDefault(), setEnEspera(false)
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
          }}
        />
      </div>
      <div className="composer-bar">
        <button className="attach" title="Adjuntar archivos" onClick={() => picker.current?.click()}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m21.4 11.6-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5" />
          </svg>
        </button>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            attach(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
        {props.modelos ?? (
          <>
        <Picker
          buscar="Buscar modelo…"
          label={model?.label ?? choice?.model ?? 'Modelo'}
          disabled={props.running || props.lockModel}
          groups={gruposModelos(props.models)}
          value={model?.id ?? choice?.model ?? ''}
          onChange={(id) => {
            const m = props.models.find((x) => x.id === id)!
            pick({ model: id, effort: m.efforts.includes(choice?.effort ?? '') ? choice?.effort : m.defaultEffort })
          }}
        />
        {model && model.efforts.length > 0 && (
          <Picker
            label={choice?.effort ?? ''}
            disabled={props.running || props.lockModel}
            groups={[{ label: 'Esfuerzo', options: model.efforts.map((e) => ({ value: e, label: e })) }]}
            value={choice?.effort ?? ''}
            onChange={(effort) => pick({ ...choice!, effort })}
          />
        )}
          </>
        )}
        {props.extra}
        <span className="spacer" />
        {props.context && <Uso {...props.context} proveedor={proveedorDe(choice?.model ?? '')} flow={props.flow} gasto={props.gasto} onCompactar={props.onCompactar} />}
        {enEspera ? (
          <span className="en-espera small" role="status">
            Se manda al terminar de subir
            <button type="button" onClick={() => setEnEspera(false)}>
              Cancelar
            </button>
          </span>
        ) : (
          uploading > 0 && <span className="muted small">Subiendo…</span>
        )}
        {error && <span className="bad small">{error}</span>}
        {props.afinar && !props.running && (!!text.trim() || afinando) && (
          <button
            type="button"
            className="afinar"
            title={`Reescribe tu pedido como lo necesita ${props.afinar.para}; lo que solo tú decides queda como hueco`}
            disabled={afinando || busy || uploading > 0 || microfono}
            onClick={() => void afinarPedido()}
          >
            <Icono de="lapiz" className="icon-trazo" />
            {afinando ? 'Afinando…' : 'Afinar'}
          </button>
        )}
        {!afinando && <Dictado onTexto={textoDictado} onFin={() => (dictando.current = null)} onActivo={setMicrofono} />}
        {(!trabajando || !empty) && (
          <button
            className="send"
            title={props.bloqueo ?? (uploading > 0 ? 'Enviar en cuanto acaben de subir tus adjuntos (Enter)' : props.running ? 'Enviar ya, en mitad del turno (Enter)' : 'Enviar (Enter)')}
            disabled={empty || busy || enEspera || !!props.bloqueo}
            onClick={() => submit()}
          >
            ↑
          </button>
        )}
        {trabajando && (
          <button className="send stop" title={props.running ? 'Detener' : 'Detener lo que corre en segundo plano'} onClick={stop}>
            ■
          </button>
        )}
      </div>
    </div>
    </>
  )
}
