import type { Page } from 'playwright-core'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { cuerpo, json } from './http.ts'
import type { ActividadMedio } from '../shared/actividad-medios.ts'

/** Solo la página de generación. Nunca se expone el navegador, su puerto ni una pestaña de acceso. */
type Sitio = 'Flow' | 'AI Studio' | 'Vids' | 'Meta'
const origen: Record<Sitio, string> = {
  Flow: 'https://flow.google.com', 'AI Studio': 'https://aistudio.google.com', Vids: 'https://docs.google.com', Meta: 'https://muse.ai'
}
interface Vista {
  id: string
  sitio: Sitio
  page: Page
  paso: string
  pausa: boolean
  manual: boolean
  detener: boolean
  continuar?: () => void
  cambio: number
}
const vistas = new Map<string, Vista>()
const porPagina = new WeakMap<Page, Vista>()

export class EsperaDetenida extends Error {}

export function observar(id: string, sitio: Sitio, page: Page) {
  const v: Vista = { id, sitio, page, paso: 'Preparando', pausa: false, manual: false, detener: false, cambio: Date.now() }
  vistas.set(id, v)
  porPagina.set(page, v)
  return () => {
    v.continuar?.()
    vistas.delete(id)
    porPagina.delete(page)
  }
}

/** Entrega el control entre pasos, nunca en mitad de un clic o con una descarga en curso. */
export async function pasoDePagina(page: Page, paso: string) {
  const v = porPagina.get(page)
  if (!v) return
  v.paso = paso
  if (v.pausa && !v.detener) {
    v.manual = true
    await new Promise<void>((ok) => {
      const reloj = setTimeout(() => { v.detener = true; v.continuar?.() }, 10 * 60_000)
      v.continuar = () => { clearTimeout(reloj); v.manual = v.pausa = false; v.continuar = undefined; ok() }
    })
  }
  if (v.detener) throw new EsperaDetenida('Se detuvo la espera local. Lo ya enviado puede seguir en la página.')
}

export function actividadMedios(lista: ActividadMedio[]) {
  const todos = new Map(lista.map((t) => [t.id, t]))
  for (const v of vistas.values()) {
    const t = todos.get(v.id) ?? { id: v.id, nombre: v.sitio, estado: 'generando' as const, cambio: v.cambio }
    todos.set(v.id, { ...t, paso: v.paso, vista: v.manual ? 'manual' : v.pausa ? 'pausando' : 'activa' })
  }
  return [...todos.values()].sort((a,b) => Number(!!b.vista) - Number(!!a.vista) || b.cambio - a.cambio)
}

/** Mantener el control entre pasos mientras se espera una respuesta larga del editor. */
export async function esperarEnPagina<T>(page: Page, paso: string, tarea: Promise<T>): Promise<T> {
  let lista = false
  const fin = tarea.then(() => { lista = true }, () => { lista = true })
  while (!lista) {
    await pasoDePagina(page, paso)
    await Promise.race([fin, new Promise((ok) => setTimeout(ok, 1000))])
  }
  return tarea
}

const permitido = /^(close|cerrar|cancelar|cancel|más|more|more_vert|play_arrow|play_circle|pause|pausa|reproducir|images|imágenes|videos|settings|configuración|expand_more|arrow_drop_down)$/i
const botones = 'button, [role=tab], [role=radio]'
const excluir = 'form, [role=dialog], mat-dialog-container, .header-user-button, [disabled], [aria-disabled=true]'
const editor: Record<Sitio, RegExp> = {
  Flow: /\/project\/[^/]+/, 'AI Studio': /\/generate-speech(?:\/|$)/, Vids: /^\/videos\//, Meta: /^\/thread\//
}
export const ocultarCuenta = '.header-user-button, [aria-label*="Google Account"], [aria-label*="Cuenta de Google"], input[type=password], input[type=email], iframe'
export function esEditor(sitio: Sitio, direccion: string) {
  try {
    const url = new URL(direccion)
    return url.origin === origen[sitio] && editor[sitio].test(url.pathname) && !/\/(?:login|signin|verify|onboarding|welcome|challenge)(?:\/|$)/i.test(url.pathname)
  } catch { return false }
}
const permitida = (v: Vista) => esEditor(v.sitio, v.page.url())

export async function controlarMedio(req: IncomingMessage, res: ServerResponse) {
  const { id, accion, x, y } = await cuerpo<{id: string; accion: string; x?: number; y?: number}>(req)
  const v = vistas.get(id)
  if (!v) return json(res, 409, { error: 'La página de ese pedido ya se cerró.' })
  try {
    if (accion === 'continuar' || accion === 'detener') {
      v.detener ||= accion === 'detener'
      v.pausa = false
      v.continuar?.()
      return json(res, 200, {})
    }
    if (accion === 'pausar') {
      v.pausa = true
      return json(res, 200, {})
    }
    if (!permitida(v)) return json(res, 409, { error: 'Esperando a que se abra el editor.' })
    const page = v.page
    if (accion === 'ver') {
      const url = page.url()
      // Las pistas se calculan en la página local. El clic vuelve a validar el elemento bajo el puntero.
      const pistas = v.manual ? await page.evaluate(({ botones, excluir, nombres }) => {
        const seguro = new RegExp(nombres, 'i')
        return [...document.querySelectorAll<HTMLElement>(botones)].flatMap((el) => {
          if (el.closest(excluir) || !seguro.test((el.getAttribute('aria-label') || el.innerText).trim())) return []
          const { x, y, width, height } = el.getBoundingClientRect()
          if (!width || !height || !el.contains(document.elementFromPoint(x + width/2, y + height/2))) return []
          return [{ x: x/innerWidth, y: y/innerHeight, w: width/innerWidth, h: height/innerHeight }]
        }).slice(0, 50)
      }, { botones, excluir, nombres: permitido.source }) : []
      const foto = await page.screenshot({ type: 'jpeg', quality: 65, timeout: 4000, mask: [page.locator(ocultarCuenta)] })
      if (url !== page.url() || !permitida(v)) throw new Error('La página está cambiando.')
      res.setHeader('cache-control', 'no-store')
      return json(res, 200, { pistas, foto: 'data:image/jpeg;base64,' + foto.toString('base64') })
    }
    if (!v.manual) return json(res, 409, { error: 'Espera a que Sloth te entregue el control.' })
    if (accion === 'cerrar') await page.keyboard.press('Escape')
    else if (accion === 'arriba' || accion === 'abajo') await page.mouse.wheel(0, accion === 'arriba' ? -420 : 420)
    else if (accion === 'pulsar' && typeof x === 'number' && typeof y === 'number' && x >= 0 && x <= 1 && y >= 0 && y <= 1) {
      // No se pueden aceptar permisos, cambiar la cuenta o mandar un pedido desde la captura.
      const ok = await page.evaluate(({ x, y, sitio, botones, excluir, nombres }) => {
        if (location.origin !== sitio) return false
        const el = document.elementFromPoint(x * innerWidth, y * innerHeight)?.closest<HTMLElement>(botones)
        if (!el || el.closest(excluir)) return false
        const nombre = (el.getAttribute('aria-label') || el.innerText).trim()
        if (!new RegExp(nombres, 'i').test(nombre)) return false
        el.click()
        return true
      }, { x, y, sitio: origen[v.sitio], botones, excluir, nombres: permitido.source })
      if (!ok) return json(res, 409, { error: 'Solo puedes explorar, reproducir o cerrar menús. Las confirmaciones se hacen en el navegador de la cuenta.' })
    } else return json(res, 400, { error: 'Acción desconocida.' })
    return json(res, 200, {})
  } catch {
    return json(res, 409, { error: 'La página cambió. Vuelve a abrir la vista.' })
  }
}
