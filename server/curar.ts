import { readFileSync } from 'node:fs'
import type { Locator, Page } from 'playwright-core'
import type { SenalVigia, ServicioVigia } from '../shared/vigia.ts'
import { guardar } from './disco.ts'

/**
 * La auto-curación de las páginas de Google (ADR 0037), como el `act` de Stagehand (Browserbase): cada cosa que Sloth
 * busca en Flow o AI Studio tiene varias `formas` de hallarla (la de hoy primero, luego las de respaldo: su icono, su
 * clase, su rol, su nombre en español o inglés). Si la de hoy ya no está y otra sí, el pedido sigue y la vigía se
 * entera (`alCurar`): Google cambió algo y conviene arreglarlo antes de que cambie lo demás.
 *
 * Si no queda ninguna y el paso no gasta (`ia`: bajar, cerrar un aviso, elegir la voz; nunca el botón de generar), Haiku
 * lee la lista de lo que se puede pulsar en la página y dice cuál es. Lo que eligió se comprueba (que sea uno solo y
 * visible) y se aprende como una forma más (`data/curar.json`): la siguiente vez sale sin preguntarle. Lo aprendido de
 * un paso se olvida a los `OLVIDO` días: para entonces el arreglo de verdad ya está en el código.
 *
 * Sin nada, falla como antes: un `TimeoutError` que dice qué esperaba (`etiquetaDeFallo` lo lee), y la vigía abre el
 * hilo que lo arregla.
 */

export interface Forma {
  /** Cómo se busca, en palabras o con su selector: sale en la señal y en el error. */
  como: string
  buscar: (raiz: Page | Locator) => Locator
}

export interface PasoCurable {
  servicio: ServicioVigia
  /** Su nombre, único en el servicio: «descargar la voz», «abrir el menú de la tarjeta»… */
  paso: string
  /** Lo que es, para Haiku: «el botón que descarga el audio generado». */
  describe: string
  formas: Forma[]
  /** Si Haiku puede buscarlo cuando no queda ninguna forma. Solo en pasos que no gastan créditos ni cuota. */
  ia?: boolean
}

/** Lo que Haiku ve de cada cosa que se puede pulsar. */
export interface Candidato {
  n: number
  etiqueta: string
  texto: string
  aria?: string
  titulo?: string
  icono?: string
  clases?: string
}

const OLVIDO = 21
const CADA = 400
/** Lo que se espera solo a la forma de hoy antes de mirar las de respaldo. */
const GRACIA = 3000
const ATRIBUTO = 'data-sloth-curar'

type Aprendidas = Record<string, { selector: string; cuando: number }>

/** Lo que pregunta a la IA: la descripción y la lista; devuelve el número elegido o `null`. */
export type Preguntar = (describe: string, candidatos: Candidato[]) => Promise<number | null>

export function curador(o: { archivo: string; alCurar: (s: SenalVigia) => void; preguntar?: Preguntar; ahora?: () => number }) {
  const ahora = o.ahora ?? Date.now
  let aprendidas: Aprendidas = {}
  try {
    aprendidas = JSON.parse(readFileSync(o.archivo, 'utf8'))
  } catch {
    // Aún no aprende nada.
  }
  /** Lo ya avisado en esta sesión: una señal por paso y forma, no una por pedido. */
  const avisadas = new Set<string>()
  const llave = (p: PasoCurable) => `${p.servicio}:${p.paso}`

  function avisar(p: PasoCurable, como: string, mensaje: string) {
    const k = `${llave(p)}|${como}`
    if (avisadas.has(k)) return
    avisadas.add(k)
    o.alCurar({ fuente: 'curada', servicio: p.servicio, paso: p.paso, mensaje, etiqueta: como, cuando: ahora() })
  }

  function formasDe(p: PasoCurable): Forma[] {
    const a = aprendidas[llave(p)]
    if (!a || ahora() - a.cuando > OLVIDO * 86_400_000) return p.formas
    return [...p.formas, { como: `${a.selector} (aprendida)`, buscar: (r) => r.locator(a.selector) }]
  }

  /**
   * La primera forma de `p` que se vea en `raiz` antes de `timeout`. Las mira todas a la vez, en su orden: con la de hoy
   * a la vista tarda lo mismo que antes.
   */
  async function hallar(raiz: Page | Locator, p: PasoCurable, timeout: number): Promise<Locator> {
    const formas = formasDe(p)
    const inicio = ahora()
    const fin = inicio + timeout
    for (;;) {
      // Al principio solo la de hoy: un menú que tarda en abrir no es que Google cambiara.
      const mirar = ahora() - inicio < Math.min(GRACIA, timeout / 3) ? formas.slice(0, 1) : formas
      for (const [i, f] of mirar.entries()) {
        const l = f.buscar(raiz).first()
        if (!(await l.isVisible().catch(() => false))) continue
        if (i > 0) avisar(p, f.como, `«${formas[0].como}» ya no está en la página; sirvió «${f.como}».`)
        return l
      }
      if (ahora() >= fin) break
      await new Promise((r) => setTimeout(r, CADA))
    }
    if (p.ia && o.preguntar) {
      const curada = await conIA(raiz, p).catch(() => null)
      if (curada) return curada
    }
    const e = new Error(`${p.paso}: Timeout ${timeout}ms exceeded.\n  - waiting for ${formas[0].como}`)
    e.name = 'TimeoutError'
    throw e
  }

  async function conIA(raiz: Page | Locator, p: PasoCurable): Promise<Locator | null> {
    const pagina = 'page' in raiz ? raiz.page() : raiz
    const candidatos = await marcar(raiz)
    if (!candidatos.length) return null
    const n = await o.preguntar!(p.describe, candidatos)
    const elegido = candidatos.find((c) => c.n === n)
    if (!elegido) return null
    const l = pagina.locator(`[${ATRIBUTO}="${elegido.n}"]`)
    if (!(await l.isVisible().catch(() => false))) return null
    // Se aprende un selector que no dependa de la marca de hoy, si lo hay y da con ese mismo y con ninguno más.
    const selector = selectorDe(elegido)
    if (selector && (await raiz.locator(selector).count().catch(() => 0)) === 1) {
      aprendidas = { ...aprendidas, [llave(p)]: { selector, cuando: ahora() } }
      guardar(o.archivo, JSON.stringify(aprendidas, null, 1))
    }
    avisar(p, selector ?? `#${elegido.n}`, `Ninguna forma conocida dio con ${p.describe}; Haiku lo halló${selector ? ` como ${selector}` : ''} y el pedido siguió.`)
    return l
  }

  return { hallar }
}

/** Marca cada cosa visible que se puede pulsar dentro de `raiz` con su número y la describe. */
export async function marcar(raiz: Page | Locator): Promise<Candidato[]> {
  const base = 'page' in raiz ? raiz : raiz.locator('body')
  return base
    .evaluate(
      (dentro, atributo) => {
        const doc = dentro.ownerDocument
        doc.querySelectorAll(`[${atributo}]`).forEach((x) => x.removeAttribute(atributo))
        const todos = [...dentro.querySelectorAll<HTMLElement>('button, a[href], [role=button], [role=menuitem], [role=menuitemcheckbox], [role=option], [role=tab], input, textarea, [contenteditable=true]')]
        const lista: { n: number; etiqueta: string; texto: string; aria?: string; titulo?: string; icono?: string; clases?: string }[] = []
        for (const x of todos) {
          const r = x.getBoundingClientRect()
          if (!r.width || !r.height || getComputedStyle(x).visibility === 'hidden') continue
          const n = lista.length
          x.setAttribute(atributo, String(n))
          const icono = x.querySelector('mat-icon, .material-icons, .material-symbols-outlined, .google-symbols')?.textContent?.trim()
          lista.push({
            n,
            etiqueta: x.tagName.toLowerCase(),
            texto: (x.innerText || (x as HTMLInputElement).placeholder || '').replace(/\s+/g, ' ').trim().slice(0, 60),
            aria: x.getAttribute('aria-label') ?? undefined,
            titulo: x.getAttribute('title') ?? undefined,
            icono: icono || undefined,
            clases: [...x.classList].filter((c) => !/^(ng-|cdk-|mat-mdc-|mdc-|_)/.test(c) && !/\d{3,}/.test(c)).slice(0, 4).join(' ') || undefined
          })
          if (lista.length >= 150) break
        }
        return lista
      },
      ATRIBUTO
    )
    .catch(() => [])
}

/**
 * Lo que el hilo que arregla necesita ver de la página al fallar: lo que se puede pulsar y su árbol accesible. Va al
 * expediente de la vigía junto a la captura.
 */
export async function arbolDe(page: Page): Promise<string> {
  const lista = listaParaIA(await marcar(page))
  const aria = await page.locator('body').ariaSnapshot({ timeout: 5000 }).catch(() => '')
  return sinCorreos(`URL: ${page.url()}\n\n## Lo que se puede pulsar\n${lista}\n\n## Árbol accesible\n${aria.slice(0, 80_000)}\n`)
}

/** Un selector estable para lo elegido: su clase propia, su nombre accesible o su icono. */
export function selectorDe(c: Candidato): string | null {
  const clase = c.clases?.split(' ').find((x) => /^[a-z][\w-]*$/i.test(x))
  if (clase) return `${c.etiqueta}.${clase}`
  if (c.aria) return `${c.etiqueta}[aria-label="${c.aria.replaceAll('"', '\\"')}"]`
  if (c.icono && /^[a-z_]+$/.test(c.icono)) return `${c.etiqueta}:has(mat-icon:text-is("${c.icono}"))`
  return null
}

/** Google pone el correo de la cuenta en su botón («Cuenta de Google: Nombre (correo)»): ni Haiku ni el expediente lo necesitan. */
const sinCorreos = (texto: string) => texto.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<correo>')

/** La lista que lee Haiku: una línea por candidato, con lo que lo distingue, sin correos. */
export function listaParaIA(candidatos: Candidato[]): string {
  return sinCorreos(candidatos
    .map((c) => {
      const partes = [`${c.n}. <${c.etiqueta}>`]
      if (c.texto) partes.push(`texto «${c.texto}»`)
      if (c.aria && c.aria !== c.texto) partes.push(`aria-label «${c.aria}»`)
      if (c.titulo && c.titulo !== c.aria) partes.push(`title «${c.titulo}»`)
      if (c.icono) partes.push(`icono ${c.icono}`)
      if (c.clases) partes.push(`clases ${c.clases}`)
      return partes.join(' · ')
    })
    .join('\n'))
}

/** El número que respondió la IA, si es de la lista. */
export function numeroDe(respuesta: string, candidatos: Candidato[]): number | null {
  const m = respuesta.trim().match(/^-?\d+/)
  const n = m ? Number(m[0]) : NaN
  return candidatos.some((c) => c.n === n) ? n : null
}

/**
 * El curador de este servidor. Nace sin IA ni vigía (en los tests y antes de arrancar), y `server/index.ts` le da las
 * dos con `configurarCuracion`: así Flow y la voz lo usan sin depender de Claude ni de la vigía.
 */
let activo = curador({ archivo: '', alCurar: () => {} })

export function configurarCuracion(o: Parameters<typeof curador>[0]) {
  activo = curador(o)
}

/** `hallar` del curador de este servidor. */
export const hallar = (raiz: Page | Locator, p: PasoCurable, timeout: number) => activo.hallar(raiz, p, timeout)

/** Atajos para las formas de siempre. */
export const por = {
  css: (selector: string): Forma => ({ como: selector, buscar: (r) => r.locator(selector) }),
  icono: (nombre: string, etiqueta = 'button'): Forma => ({ como: `${etiqueta} con el icono ${nombre}`, buscar: (r) => r.locator(`${etiqueta}:has(mat-icon:text-is("${nombre}"))`) }),
  rol: (rol: Parameters<Page['getByRole']>[0], nombre: RegExp): Forma => ({ como: `${rol} «${nombre.source}»`, buscar: (r) => r.getByRole(rol, { name: nombre }) })
}
