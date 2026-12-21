import { mkdirSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Browser, BrowserContext, Page } from 'playwright-core'
import { chromiumDelSistema, lanzarChromium, SIN_CHROMIUM } from '../chromium.ts'
import { conectarCDP } from '../playwright.ts'
import { paginaRedes, PRINCIPAL } from '../../shared/types.ts'
import { integrado } from '../navegador-agente.ts'

/**
 * El navegador de las redes, donde viven las sesiones de TikTok y de las redes que vengan. Sloth lo maneja por CDP,
 * como lo harías tú a mano. TikTok no tiene API abierta para publicar en público sin una auditoría (ver `docs/adr/`),
 * así que se usa su página web. Instagram sí la tiene y no lo usa.
 *
 * Con la ventana de Sloth abierta, es su página `NAVEGADOR_REDES` del navegador integrado (`electron/navegador.ts`), con
 * su propio perfil: no abre otra ventana, y se ve en Opciones → Redes. Es una sola página: `pestana` la da y `cerrar` la
 * deja en blanco. Sin la ventana (Sloth en Edge), un Edge con su propio perfil (`data/redes/perfil`).
 *
 * Google no deja iniciar sesión dentro de una app («el navegador no es seguro»): si la página de la app va a Google, ese
 * paso se da en Edge (`conGoogle`), y la sesión de la red pasa a la app al entrar (`pasarDeEdge`).
 *
 * Cada cuenta de una red tiene su perfil, separado de los demás (`server/redes/cuentas.ts`): en la app, su página
 * (`paginaRedes`: `redes` la principal, `redes-<id>` las otras, cada una con su perfil `persist:<página>`); en Edge, su
 * carpeta (`data/redes/perfil` la principal, `data/redes/perfiles/<id>` las otras). Edge abre un perfil a la vez, en el
 * mismo puerto: pedir otro cierra el que estaba.
 */

const PUERTO = 9334

/**
 * La red cerró la sesión. No es un fallo del video: lo que espera en la cola de esa red se queda ahí hasta que se vuelva a
 * conectar, y la barra lateral lo avisa.
 */
export class SinSesion extends Error {}

/** Lo conectado, por cuenta: en la app, la página de cada una; en Edge, el mismo Edge para la cuenta de su perfil. */
const conexiones = new Map<string, Browser>()
/** Lo de ahora es el navegador integrado. */
let enLaApp = false
/** De qué cuenta es el perfil del Edge que abrió Sloth. Tras un reinicio no se sabe: el de siempre, el de la principal. */
let perfilEdge: string | null = null
const conectadoDe = (cuenta: string) => {
  const b = conexiones.get(cuenta)
  return b?.isConnected() ? b : null
}
const hayConexion = () => [...conexiones.values()].some((b) => b.isConnected())
/** La carpeta del perfil de Edge de una cuenta. */
const perfilDe = (app: string, cuenta: string) => (cuenta === PRINCIPAL ? join(app, 'data', 'redes', 'perfil') : join(app, 'data', 'redes', 'perfiles', cuenta))

const responde = () =>
  fetch(`http://127.0.0.1:${PUERTO}/json/version`).then(
    (r) => r.ok,
    () => false
  )

/**
 * ¿Está abierto el de esa cuenta? Para saber de su sesión sin abrir una ventana. El de la app siempre: no abre ninguna.
 * Edge, solo si tiene abierto el perfil de esa cuenta.
 */
export const abierto = async (cuenta = PRINCIPAL) => !!conectadoDe(cuenta) || !!integrado()?.redes || ((perfilEdge ?? PRINCIPAL) === cuenta && (await responde()))

/**
 * El navegador de una cuenta, abriéndolo si hace falta. `url` es la página con la que se abre (por ejemplo, la de iniciar
 * sesión).
 */
export async function navegador(app: string, url = 'about:blank', cuenta = PRINCIPAL): Promise<BrowserContext> {
  const ya = conectadoDe(cuenta)
  if (ya) return ya.contexts()[0]
  const ventana = integrado()
  if (ventana?.redes) {
    const b = await conectarCDP(`ws://127.0.0.1:${ventana.puerto}/${ventana.secreto}/${paginaRedes(cuenta)}`)
    conexiones.set(cuenta, b)
    enLaApp = true
    // Playwright, al conectarse, pone la página en tema claro; se deja en el de la app, que es el que tenía.
    await Promise.all(b.contexts()[0].pages().map((p) => p.emulateMedia({ colorScheme: null })))
    return b.contexts()[0]
  }
  enLaApp = false
  const b = await abrirEdge(app, url, cuenta)
  conexiones.set(cuenta, b)
  return b.contexts()[0]
}

/** Edge con el perfil de esa cuenta, abriéndolo con `url` si no estaba. Si tenía abierto el de otra, lo cierra antes. */
async function abrirEdge(app: string, url: string, cuenta: string): Promise<Browser> {
  if ((perfilEdge ?? PRINCIPAL) !== cuenta && (await responde())) await cerrarEdge()
  if (!(await responde())) {
    // Edge si está y, si no (lo normal en Mac y Linux), Chrome u otro Chromium: Google deja entrar en todos.
    const edge = chromiumDelSistema(false)
    if (!edge) throw new Error(SIN_CHROMIUM)
    const perfil = perfilDe(app, cuenta)
    mkdirSync(perfil, { recursive: true })
    lanzarChromium(edge, [`--remote-debugging-port=${PUERTO}`, `--user-data-dir=${perfil}`, '--no-first-run', '--no-default-browser-check', url], true)
    perfilEdge = cuenta
    for (let i = 0; i < 40 && !(await responde()); i++) await new Promise((r) => setTimeout(r, 500))
  }
  return conectarCDP(`http://127.0.0.1:${PUERTO}`)
}

/** Cierra el Edge de las redes, sea del perfil que sea, y espera a que se vaya del todo. */
async function cerrarEdge() {
  const b = await conectarCDP(`http://127.0.0.1:${PUERTO}`).catch(() => null)
  if (b) await (await b.newBrowserCDPSession()).send('Browser.close').catch(() => {})
  if (!enLaApp) conexiones.clear()
  for (let i = 0; i < 20 && (await responde()); i++) await new Promise((r) => setTimeout(r, 250))
}

/**
 * Borra de esta computadora la sesión de una cuenta que quitas: en la app, las cookies y lo guardado de su página; y la
 * carpeta de su perfil de Edge (el de la app usa Edge para entrar con Google), cerrándolo antes si es el que está abierto.
 */
export async function olvidarPerfil(app: string, cuenta: string) {
  if (cuenta === PRINCIPAL) return
  if (integrado()?.redes) {
    const ctx = await navegador(app, 'about:blank', cuenta)
    await ctx.clearCookies().catch(() => {})
    const page = ctx.pages()[0]
    const cdp = page && (await ctx.newCDPSession(page).catch(() => null))
    for (const origin of ['https://www.tiktok.com', 'https://www.instagram.com'])
      await cdp?.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' }).catch(() => {})
    await desconectar(cuenta)
  }
  if (perfilEdge === cuenta && !enGoogle() && (await responde())) await cerrarEdge()
  if (!enLaApp) conexiones.delete(cuenta)
  if (perfilEdge !== cuenta || !(await responde())) await rm(perfilDe(app, cuenta), { recursive: true, force: true }).catch(() => {})
}

/** La página va a iniciar sesión con Google, que no lo deja hacer dentro de la app. */
export const deGoogle = (url: string) => url.startsWith('https://accounts.google.com/')

/** El Edge donde inicias sesión con Google mientras conectas una red en la app, y desde cuándo. */
let google: { edge: Browser; desde: number } | null = null
/** ¿Hay un Edge de Google abierto? Pasados 15 minutos sin entrar, ya no cuenta (el servidor puede reiniciarse). */
export const enGoogle = () => !!google?.edge.isConnected() && Date.now() - google.desde < 15 * 60_000

/**
 * Abre en Edge, con el perfil de esa cuenta, la página de iniciar sesión de la red (`login`), para entrar con Google ahí.
 * Al cerrarlo, se olvida.
 */
export async function conGoogle(app: string, login: string, cuenta = PRINCIPAL) {
  if (enGoogle()) return
  const edge = await abrirEdge(app, login, cuenta)
  const ctx = edge.contexts()[0]
  if (!ctx.pages().some((p) => p.url().startsWith(login))) await (await ctx.newPage()).goto(login, { waitUntil: 'commit' })
  google = { edge, desde: Date.now() }
  edge.on('disconnected', () => google?.edge === edge && (google = null))
}

/** El contexto del Edge de Google, para mirar ahí si ya entraste. */
export const contextoDeGoogle = () => google!.edge.contexts()[0]

/**
 * Ya entraste en Edge: las cookies de la red (las de su dominio, `login`) pasan a la página de esa cuenta en el navegador
 * de la app, y Edge se cierra.
 */
export async function pasarDeEdge(app: string, login: string, cuenta = PRINCIPAL) {
  if (!google) return
  const nombre = new URL(login).hostname.split('.').slice(-2)[0]
  const cookies = (await google.edge.contexts()[0].cookies()).filter((c) => c.domain.includes(nombre))
  const ctx = await navegador(app, 'about:blank', cuenta)
  await ctx.addCookies(cookies)
  const { edge } = google
  google = null
  const cdp = await edge.newBrowserCDPSession()
  await cdp.send('Browser.close').catch(() => {})
  const page = ctx.pages()[0]
  if (page) await sinAviso(page).then(() => page.reload({ waitUntil: 'commit' })).catch(() => {})
}

/** Va en la página del navegador integrado: lo que se abre en él se ve en la app, no en otra ventana. */
export const deLaApp = () => (hayConexion() ? enLaApp : !!integrado()?.redes)

/** Una pestaña para trabajar: en el navegador integrado, su única página. */
export async function pestana(ctx: BrowserContext) {
  if (!enLaApp) return ctx.newPage()
  const page = ctx.pages()[0] ?? (await ctx.waitForEvent('page'))
  await sinAviso(page)
  return page
}

/**
 * Quita el «¿Salir del sitio?» de la página (TikTok Studio lo pone): en la app nadie lo contesta, y la ventana cancela
 * cualquier navegación. Va antes de llevarla a otra; las ventanas nuevas ya no lo hacen (`electron/navegador.ts`).
 */
export const sinAviso = (page: Page) =>
  page.evaluate("onbeforeunload = null; addEventListener('beforeunload', (e) => e.stopImmediatePropagation(), true)").catch(() => {})

/**
 * Cierra el navegador de esa cuenta cuando ya no hace falta, al acabar la cola. Edge, solo si le quedan pestañas en
 * blanco: con otra página abierta (la de iniciar sesión, o una tuya) se queda. La sesión de cada cuenta vive en su perfil
 * y sigue al volver a abrirlo. Del navegador integrado solo se desconecta, con su página en blanco: se cierra sola cuando
 * nadie la ve. Las páginas de las otras cuentas no se tocan (puedes estar iniciando sesión en una).
 */
export async function soltar(cuenta = PRINCIPAL) {
  const b = conectadoDe(cuenta)
  if (enLaApp) {
    const page = b?.contexts()[0]?.pages()[0]
    if (page) await sinAviso(page).then(() => page.goto('about:blank')).catch(() => {})
    return desconectar(cuenta)
  }
  if (!b || b.contexts().some((c) => c.pages().some((p) => p.url() !== 'about:blank'))) return
  // Hasta que se va del todo: si algo lo pide justo ahora, abre uno nuevo en vez de conectarse al que se está cerrando.
  await cerrarEdge()
}

/**
 * Suelta el navegador de la app sin tocar su página (puedes estar iniciando sesión en ella): sin nadie conectado ni
 * mirándola, se cierra sola. Sin `cuenta`, el de todas. Con Edge, nada.
 */
export async function desconectar(cuenta?: string) {
  if (!enLaApp) return
  for (const [c, b] of [...conexiones]) {
    if (cuenta !== undefined && c !== cuenta) continue
    conexiones.delete(c)
    await b.close().catch(() => {})
  }
}

/**
 * Cierra una pestaña sin dejar Edge vacío: si fuera la última, Edge se cerraría entero. La del navegador integrado no se
 * cierra: queda en blanco.
 */
export async function cerrar(page: Page) {
  const b = page.context().browser()
  if (enLaApp && b && [...conexiones.values()].includes(b)) return void (await sinAviso(page).then(() => page.goto('about:blank')).catch(() => {}))
  const ctx = page.context()
  if (ctx.pages().length < 2) await ctx.newPage()
  await page.close({ runBeforeUnload: false }).catch(() => {})
}

/**
 * Elige un archivo en un `<input type=file>` pasándole la ruta por CDP. Playwright, conectado a un navegador que no
 * lanzó él, no manda archivos de más de 50 MB.
 */
export async function elegirArchivo(page: Page, selector: string, archivo: string) {
  const cdp = await page.context().newCDPSession(page)
  const { result } = await cdp.send('Runtime.evaluate', { expression: `document.querySelector(${JSON.stringify(selector)})` })
  if (!result.objectId) throw new Error('No encontré dónde elegir el archivo.')
  await cdp.send('DOM.setFileInputFiles', { files: [archivo], objectId: result.objectId })
  await cdp.detach()
}
