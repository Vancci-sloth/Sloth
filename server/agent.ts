import type { AgentEvent, FileDraft } from '../shared/types.ts'

/** La carpeta, junto a donde trabaja el hilo, de las imágenes que le dibujó ChatGPT (`server/codex.ts`): se borra con él. */
export const carpetaImagenes = (hilo?: string) => (hilo ? `imagenes-chatgpt-${hilo}` : 'imagenes-chatgpt')

/** Una sesión viva con el agente: Claude o Codex, con los mismos eventos para la interfaz. */
export interface AgentRun {
  /** Manda un mensaje del usuario, con sus imágenes (rutas). Abre un turno. */
  send(text: string, skill?: SkillRef, images?: string[]): void
  /** Mete un mensaje en el turno que está en curso, sin abrir otro: el agente lo lee entre una herramienta y la siguiente. */
  steer(text: string, images?: string[]): void
  /** Compacta el historial del proveedor, sin mandar un mensaje al modelo. */
  compact?(): void
  /** Corta el turno en curso. */
  interrupt(): Promise<void>
  /** Cierra el proceso del agente. */
  close(): void
}

/** La skill que invoca el mensaje (`/<name>`), por el nombre de su carpeta en `SKILLS` (`skills.ts`). */
export interface SkillRef {
  name: string
  path?: string
}

export interface AgentOptions {
  cwd: string
  model: string
  effort?: string
  /** Para retomar una sesión que ya existía. */
  resume?: string
  /** Claude: el nombre del hilo, para una sesión nueva. Con él, Claude Code no gasta una petición en ponerle uno. */
  titulo?: string
  /** La carpeta de la cuenta de Claude o de ChatGPT del hilo, si no es la original (`server/perfiles-agentes.ts`). */
  configClaude?: string
  configCodex?: string
  /** Un video de un lote: nadie lo mira mientras trabaja (su navegador va sin ventana y con un perfil limpio). */
  lote?: boolean
  /** El hilo: su agente usa la página del hilo en el navegador integrado. */
  hilo?: string
  /** Codex: si trabaja con la llave de API o con la cuenta de ChatGPT. Sin él, lo que esté elegido en Opciones. */
  conLlave?: boolean
  /** Claude: las herramientas y los MCP que no se le ofrecen (`Card.sinHerramientas`). */
  sinHerramientas?: string[]
  /**
   * Lee algo ajeno (un estilo de la comunidad por aprobar, `server/estilos-revision.ts`): solo lee archivos, sin
   * escribir, ejecutar ni conectarse a nada. Solo lo cumple Claude Code (`SOLO_LEER` en `server/claude.ts`); con otro
   * agente, el hilo no arranca.
   */
  soloLeer?: boolean
  onEvent(event: AgentEvent): void
  onProviderSession(id: string): void
  /** Lo que lleva escrito un `Write` antes de terminar. Opcional: no todo proveedor lo da. */
  onDraft?(draft: FileDraft): void
  /**
   * El proceso del agente ya no está: lo que se le mande se perdería, el siguiente mensaje abre otro. Con `caida`, se cayó
   * (no lo cerró Sloth), y `turno` dice si cortó un turno a la mitad.
   */
  onExit?(caida?: { error: string; turno: boolean }): void
}

/**
 * Los trozos de texto y de pensamiento llegan de ~11 caracteres, uno por mensaje del agente, y cada evento es una línea en
 * disco, un mensaje por el WebSocket y un redibujado de la app. Se juntan los seguidos del mismo bloque y salen cada
 * 100 ms, o antes si llega cualquier otro evento (o con `soltar`): así nada se adelanta al texto que iba antes.
 */
export function juntarTrozos(onEvent: (event: AgentEvent) => void) {
  let trozo: Extract<AgentEvent, { t: 'text' | 'thinking' }> | null = null
  let reloj: ReturnType<typeof setTimeout> | undefined
  const soltar = () => {
    clearTimeout(reloj)
    const listo = trozo
    trozo = null
    if (listo) onEvent(listo)
  }
  const emitir = (event: AgentEvent) => {
    if ((event.t === 'text' || event.t === 'thinking') && trozo?.t === event.t && trozo.id === event.id && trozo.parent === event.parent) {
      trozo.delta += event.delta
      return
    }
    soltar()
    if (event.t !== 'text' && event.t !== 'thinking') return onEvent(event)
    trozo = { ...event }
    reloj = setTimeout(soltar, 100)
  }
  return Object.assign(emitir, { soltar })
}

/** Las opciones de un agente que no junta sus trozos él mismo (todos menos Claude), para que salgan juntos. */
export function conTrozosJuntos(opts: AgentOptions): AgentOptions {
  const onEvent = juntarTrozos((e) => opts.onEvent(e))
  return {
    ...opts,
    onEvent,
    onExit(caida) {
      onEvent.soltar()
      opts.onExit?.(caida)
    }
  }
}

/**
 * Un agente que no puede arrancar (falta la cuenta o la llave): cada mensaje acaba su turno con `error`, sin mandar nada,
 * y el siguiente vuelve a intentarlo con un agente nuevo.
 */
export function sinArrancar(opts: AgentOptions, error: string): AgentRun {
  return {
    send() {
      opts.onEvent({ t: 'turn_end', at: Date.now(), ok: false, error })
      opts.onExit?.()
    },
    steer() {},
    compact() {
      this.send('')
    },
    async interrupt() {},
    close() {}
  }
}

/** Las imágenes que se pueden adjuntar, por extensión. */
export const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' }

/**
 * El tipo de una imagen por sus primeros bytes, no por su extensión: un `.png` que en realidad es JPEG o WebP (una
 * captura renombrada, lo que guarda WhatsApp) da un error 400 en la API si se manda con el tipo de su nombre. Si no se
 * reconoce, `undefined`: vale el de la extensión.
 */
export function tipoImagen(bytes: Uint8Array): string | undefined {
  const empieza = (firma: number[], desde = 0) => firma.every((b, i) => bytes[desde + i] === b)
  if (empieza([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (empieza([0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (empieza([0x47, 0x49, 0x46, 0x38])) return 'image/gif'
  if (empieza([0x52, 0x49, 0x46, 0x46]) && empieza([0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp'
}

/**
 * El nombre con que se guarda un adjunto: sin acentos, espacios, comillas ni paréntesis («WhatsApp Image 10.46 PM (1).jpeg»
 * pasa a `WhatsApp-Image-10.46-PM-1.jpeg`). Así el agente lo usa en la shell, en Python o en Remotion sin pelearse con
 * las comillas.
 */
export function nombreAdjunto(nombre: string): string {
  const limpio = nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\w.-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/-+(?=\.|$)|^[-.]+/g, '')
  return limpio || 'archivo'
}

/**
 * Lo que va tras las rutas: la imagen es lo que el usuario pidió, y manda sobre lo guardado (biblioteca, poses, estilos,
 * fichas). Un modelo sin visión (algunos de los de otra API) la decía ilegible y decidía por una ficha de texto.
 */
export const REGLA_IMAGEN = '(Es la referencia del usuario: ábrela con Read antes de decidir y trabaja desde ella, no desde lo guardado. Si no puedes verla, dilo una sola vez y sigue con lo que sí puedes medir; no cambies de sujeto.)'

/**
 * El texto que le llega al agente, con la ruta de cada imagen al final. La imagen va aparte y el modelo la ve, pero sin
 * su ruta no puede copiarla al proyecto: se ponía a buscarla y a corregir rutas.
 */
export function conRutas(text: string, images: string[]): string {
  return images.length ? `${text}\n\n${images.map((p) => `Imagen adjunta: ${p}`).join('\n')}\n${REGLA_IMAGEN}` : text
}

/** Una cola que se lee con `for await`: los mensajes del usuario entran aquí y el agente los va tomando. */
export class Inbox<T> implements AsyncIterable<T> {
  private items: T[] = []
  private waiting: ((r: IteratorResult<T>) => void) | null = null
  private ended = false

  push(item: T) {
    if (this.waiting) {
      this.waiting({ value: item, done: false })
      this.waiting = null
    } else this.items.push(item)
  }

  end() {
    this.ended = true
    this.waiting?.({ value: undefined, done: true })
  }

  [Symbol.asyncIterator](): AsyncIterator<T> {
    return {
      next: () => {
        const item = this.items.shift()
        if (item !== undefined) return Promise.resolve({ value: item, done: false })
        if (this.ended) return Promise.resolve({ value: undefined, done: true })
        return new Promise((resolve) => (this.waiting = resolve))
      }
    }
  }
}

export function stringify(value: unknown): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value)) {
    return value
      .map((part) => (part && typeof part === 'object' && 'text' in part ? String(part.text) : part?.type === 'image' ? '[imagen]' : JSON.stringify(part)))
      .join('\n')
  }
  return JSON.stringify(value, null, 2)
}
