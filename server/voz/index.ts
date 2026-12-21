import { esperarEnPagina, observar, pasoDePagina } from '../actividad-medios.ts'
import { activo, cuentaBreve, type ActividadMedio } from '../../shared/actividad-medios.ts'
import { registroVoces, duracionGuardada, type Trabajo } from './registro.ts'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { McpStdioServerConfig } from '@anthropic-ai/claude-agent-sdk'
import type { Browser, Download, Locator, Page, Response as Respuesta } from 'playwright-core'
import { conectarCDP } from '../playwright.ts'
import { type EstadoVoz, type ProveedorVoz, NAVEGADOR_VOZ, type TrabajoVoz, type VozApi, type VozStudio } from '../../shared/types.ts'
import { VENTA } from '../../shared/venta.ts'
import { INTENTOS_STUDIO, juntarVoces, motivoDeStudio, MOTORES, motorDe, repetirStudio, segundosWav, textoParaVoz, vocesDeLista, vocesDelPanel, vozNegada } from '../../shared/voz.ts'
import { paginaNueva } from '../chromium.ts'
import { guardar } from '../disco.ts'
import { edgeDe, nombreNavegador as nombreEdge } from '../flow/cuentas.ts'
import { bytes, cuerpo } from '../http.ts'
import { integrado } from '../navegador-agente.ts'
import { arbolDe, hallar, type PasoCurable, por } from '../curar.ts'
import { avisarVigia } from '../vigia.ts'
import { esDeLaPagina } from '../../shared/vigia.ts'
import { etiquetaDeFallo } from '../../shared/flow.ts'
import { vozPorApi } from './apis.ts'
import { conRespaldo, vozLocal } from './local.ts'
import { enviarAudio, muestras } from './muestras.ts'
import { voicesCloning } from './voices-cloning.ts'

/**
 * La voz de los videos, generada en Google AI Studio («Generate speech», Gemini 3.8 Flash TTS) con la cuenta de Google
 * del usuario, como la generaría él a mano: sin llave de API (la gratis da unos 10 pedidos al día) y con la cuota de la
 * página. Los agentes la piden con el MCP `voz` (`mcp.mjs`, para Claude, Codex y OpenCode), que habla con la API de aquí;
 * la línea `Voz:` del primer mensaje (`shared/voz.ts`) dice cuál quiere el usuario.
 *
 * Se genera en la página `NAVEGADOR_VOZ` del navegador integrado (`electron/navegador.ts`), con su propio perfil: la
 * sesión de Google no la tiene ningún agente. Google no deja iniciar sesión dentro de una app, así que se entra en Edge
 * (Chrome en Mac) con su perfil, `data/voz/perfil`, y las cookies de Google pasan a la página (`copiarSesion`).
 * Si la página la pierde, se vuelven a pasar de Edge sin preguntar; solo si Edge también la perdió hay que volver a
 * entrar. Sin la ventana de Sloth (Sloth en Edge), se genera en ese Edge, sin ventana. Probado el 29 de octubre de 2026:
 * Google acepta en la app la sesión copiada, y una frase sale en unos 4 s; un guion de 6 minutos, en unos 100 s.
 *
 * Una voz a la vez, en fila: los videos de un lote no se pisan la página. El WAV (24 kHz, mono) lo baja el botón
 * Download de la página a una carpeta propia y se copia a donde lo pidió el agente (comprobado el 14 de diciembre de
 * 2026: en Edge 159 el `blob:null` de AI Studio ya no baja con `Browser.setDownloadBehavior` de CDP y se recibe con el
 * evento `download` de Playwright, `bajarWav`). Si el texto y la voz no cambiaron desde el último WAV de ese sitio
 * (`.huella`), no se pide nada.
 *
 * Los botones se buscan por su texto en inglés, que es como sale AI Studio en cualquier idioma de la cuenta (cambian
 * los de la cuenta, el de cerrar el panel y, desde el 16 de diciembre de 2026, el de bajar el audio, que se busca por su
 * clase). Si la página cambia, falla con una captura en `data/voz/error.png`.
 *
 * Desde noviembre de 2026 Google le niega la voz a muchas cuentas (403, a veces 404; su foro está lleno de casos): a
 * unas un rato y a otras hasta que las verifican en `VERIFICAR`. Se pide hasta `INTENTOS_STUDIO` veces, y si sigue,
 * el error dice lo que contestó Google y Opciones → Voz ofrece abrir esa página en Edge (`negada`).
 *
 * Las voces de Fish Audio y ElevenLabs (`fish:<id>`, `elevenlabs:<id>`) van por su API, con la llave de cada quien
 * (`apis.ts`): no pasan por la página ni esperan su fila, y dejan el WAV en el mismo sitio, con la misma huella. Igual
 * las de Voices Cloning (`vc:<id>`, `voices-cloning.ts`), el proveedor de Sloth, que van por el cobro con los créditos
 * que da Sloth, y la tuya clonada gratis en esta computadora (`local:<id>`, `local.ts`), que si no está instalada o
 * falla sale con su respaldo y lo dice en el `aviso` del trabajo.
 */

const URL_VOZ = 'https://aistudio.google.com/generate-speech'
/**
 * La bienvenida de AI Studio («Welcome to AI Studio»): la primera vez que una cuenta entra, la página la manda ahí a
 * aceptar sus términos, y hasta entonces no deja generar. Solo se aceptan a mano, en la ventana donde se entra.
 */
const BIENVENIDA = /^https:\/\/aistudio\.google\.com\/(onboarding|welcome)\b/
const SIN_BIENVENIDA = 'AI Studio te pide aceptar sus términos la primera vez. Pulsa «Conectar con Google» (Opciones → Voz) y acéptalos en la ventana que se abre: se cierra sola al terminar.'
const ENTRAR = `https://accounts.google.com/ServiceLogin?continue=${encodeURIComponent(URL_VOZ)}`
/** Donde AI Studio verifica una cuenta. Si no le hace falta, lo dice («No se requiere verificación»). */
const VERIFICAR = 'https://aistudio.google.com/verify-account'
/** El del script con que El Diff generaba antes la voz: si dejó abierto su Edge, con el mismo perfil, se usa ese. */
const PUERTO = 9336
/** Lo más que espera una petición a que acabe su voz: el MCP repite, y Codex corta una herramienta a los 60 s. */
const ESPERA_MAXIMA = 50_000
/** Lo más largo que se prueba una voz en el menú, en letras: una frase, no un guion. */
const PRUEBA_MAXIMA = 240
/** Cuántas pruebas se guardan en `data/voz/pruebas`. */
const PRUEBAS_GUARDADAS = 80

/**
 * El botón que baja el WAV: por su clase (desde el 16 de diciembre de 2026, que sale «Descargar» con la cuenta en español);
 * de respaldo, por su nombre o por su icono. Bajar no gasta: sin nada de eso, Haiku lo busca (`server/curar.ts`).
 */
const DESCARGAR_VOZ: PasoCurable = {
  servicio: 'aistudio',
  paso: 'descargar la voz',
  describe: 'el botón que descarga el audio generado (download, descargar)',
  formas: [
    por.css('button.download-button'),
    por.rol('button', /^(download|descargar)( audio)?$/i),
    por.css('button:has(.material-symbols-outlined:text-is("download"), mat-icon:text-is("download"), .google-symbols:text-is("download"))'),
    por.css('button[aria-label*="ownload" i], button[aria-label*="escargar" i]')
  ],
  ia: true
}

type Cookie = { name: string; value: string; domain: string; path: string; expires: number; httpOnly: boolean; secure: boolean; sameSite?: string; partitionKey?: unknown }

/**
 * Lo que el servidor monta: su API, si está generando y la configuración del MCP para los agentes. `socio`: con qué se
 * habla al cobro para Voices Cloning (tu cuenta o tu apoyo, o la llave del creador) y si esta es la computadora del creador.
 */
export function voz(app: string, socio: Parameters<typeof voicesCloning>[1]) {
  const carpeta = join(app, 'data', 'voz')
  const descargas = join(carpeta, 'descargas')
  // El perfil del Edge donde se entra con Google. El del script viejo de El Diff ya tiene la sesión: se usa mientras no
  // haya uno de Sloth.
  const nuevo = join(carpeta, 'perfil')
  const viejo = join(process.env.LOCALAPPDATA ?? join(homedir(), '.cache'), 'video-el-diff', 'aistudio')
  const perfil = () => (existsSync(nuevo) || !existsSync(viejo) ? nuevo : viejo)
  const archivoCuenta = join(carpeta, 'cuenta.json')

  let guardada: { correo?: string | null; voces?: VozStudio[] } = {}
  try {
    guardada = JSON.parse(readFileSync(archivoCuenta, 'utf8'))
  } catch {
    // Aún no se conectó.
  }
  let cuenta: string | null = guardada.correo ?? null
  let voces: VozStudio[] = guardada.voces ?? []
  let conectando = false
  let error: string | undefined
  /** Google le negó la voz a la cuenta en la última que se pidió: `error` dice qué hacer. */
  let negada = false
  const guardarCuenta = () => (mkdirSync(carpeta, { recursive: true }), guardar(archivoCuenta, JSON.stringify({ correo: cuenta, voces }, null, 1)))

  const apis = vozPorApi(carpeta)
  const vc = voicesCloning(carpeta, socio)
  const local = vozLocal(carpeta, app)
  /** ¿Se puede generar ya con esta voz? AI Studio con la cuenta, Voices Cloning si lo ofrece, las de llave con su llave. */
  const puede = (v: string) => {
    const { motor } = motorDe(v)
    return motor === 'ai-studio' ? !!cuenta : motor === 'vc' ? vc.puede() : motor === 'local' ? local.instalado() : apis.tieneLlave(motor)
  }
  /** La voz con que sale `nombre`: la tuya local cae a su respaldo si no está instalada (o si `motivo`, porque falló). */
  const resolver = (nombre: string, motivo?: string) => {
    const { motor, id } = motorDe(nombre)
    return motor === 'local' ? conRespaldo(nombre, local.instalado(), local.respaldo(id), puede, motivo) : { voz: nombre }
  }
  const huellaDe = (voz: string, texto: string) => createHash('sha1').update(`${voz.toLowerCase()}\n${texto}`).digest('hex')
  const deMuestra = muestras(carpeta)
  // Las frases con que se probaron voces en el menú, para oírlas otra vez sin gastar. Se quedan las últimas.
  const pruebas = join(carpeta, 'pruebas')
  const limpiarPruebas = () => {
    try {
      const viejas = readdirSync(pruebas)
        .filter((f) => f.endsWith('.wav'))
        .map((f) => ({ f, t: statSync(join(pruebas, f)).mtimeMs }))
        .sort((a, b) => b.t - a.t)
        .slice(PRUEBAS_GUARDADAS)
      for (const { f } of viejas) for (const x of [f, `${f}.huella`]) rmSync(join(pruebas, x), { force: true })
    } catch {
      // Aún no hay ninguna.
    }
  }
  /** Las que se están generando por API, que no hacen fila. */
  let porApi = 0

  const { trabajos, fila, guardarFila } = registroVoces(carpeta, cuenta)
  let trabajando = false
  /** Lo que usa la página va de uno en uno: generar, leer las voces o pasar la sesión. */
  let turno: Promise<unknown> = Promise.resolve()
  const enTurno = <T>(fn: () => Promise<T>): Promise<T> => {
    const r = turno.then(fn, fn)
    turno = r.catch(() => {})
    return r
  }

  // ── Edge, con el perfil donde se entra (`edgeDe` de `server/flow/cuentas.ts`) ─────────────────────────────────
  const edge = edgeDe(perfil, ENTRAR, PUERTO)
  const { responde, alNavegador, lanzar: lanzarEdge, cerrar: cerrarEdge } = edge
  /** ¿Le queda alguna ventana? En Mac, cerrar la ventana no cierra el navegador. */
  const conVentana = () => edge.paginas().then((l) => l.length > 0)
  /** ¿Ya volvió a AI Studio, y no a su bienvenida? Google pone la sesión antes de llegar ahí, y lo que falta al llegar. */
  const enAIStudio = () => edge.paginas().then((l) => l.some((t) => t.url.startsWith('https://aistudio.google.com/') && !BIENVENIDA.test(t.url)))
  /** El Edge sin ventana, con Playwright, para trabajar en él. */
  async function abrirEdge(): Promise<Browser> {
    await lanzarEdge(false)
    return edge.conectar()
  }

  /** Las cookies de Google del Edge, y si tienen la sesión. */
  async function cookiesDeEdge(): Promise<{ cookies: Cookie[]; sesion: boolean }> {
    const { cookies } = await alNavegador<{ cookies: Cookie[] }>('Storage.getCookies')
    const deGoogle = cookies.filter((c) => /(^|\.)google\.com$/.test(c.domain.replace(/^\./, '')) && !c.partitionKey)
    return { cookies: deGoogle, sesion: deGoogle.some((c) => c.name === 'SAPISID') }
  }

  /**
   * Pasa la sesión de Google del Edge a la página de la app (sin la ventana de Sloth, se queda en Edge, que es donde se
   * genera). `false` si Edge no la tiene. Antes abre AI Studio en Edge, para que Google renueve lo que haga falta.
   */
  async function copiarSesion(): Promise<boolean> {
    const b = await abrirEdge()
    let leidas: Awaited<ReturnType<typeof cookiesDeEdge>>
    try {
      const page = await paginaNueva(b)
      await page.goto(URL_VOZ, { waitUntil: 'domcontentloaded', timeout: 30_000 }).catch(() => {})
      await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {})
      leidas = await cookiesDeEdge()
    } finally {
      await cerrarEdge()
    }
    if (!leidas.sesion) return false
    const ventana = integrado()
    if (!ventana?.voz) return true
    const enApp = await conectarCDP(`ws://127.0.0.1:${ventana.puerto}/${ventana.secreto}/${NAVEGADOR_VOZ}`)
    try {
      // Las de un solo sitio van con su dirección: con `domain`, Chromium las haría de todo el dominio (y las `__Host-`
      // no se dejarían poner).
      await enApp.contexts()[0].addCookies(
        leidas.cookies.map((c) => ({
          name: c.name,
          value: c.value,
          ...(c.domain.startsWith('.') ? { domain: c.domain, path: c.path } : { url: `https://${c.domain}${c.path}` }),
          httpOnly: c.httpOnly,
          secure: c.secure,
          ...(c.sameSite === 'Strict' || c.sameSite === 'Lax' || c.sameSite === 'None' ? { sameSite: c.sameSite } : {}),
          ...(c.expires > 0 ? { expires: c.expires } : {})
        }))
      )
    } finally {
      await enApp.close().catch(() => {})
    }
    return true
  }

  // ── La página de AI Studio ──────────────────────────────────────────────────────────────────────────────────────

  /**
   * La página donde se trabaja: la del navegador integrado o, sin la ventana de Sloth, una pestaña del Edge sin ventana.
   * `bajarA` pone la carpeta de lo que baje; `soltar` la deja.
   */
  async function pagina(): Promise<{ page: Page; bajarA(carpeta: string): Promise<void>; soltar(): Promise<void> }> {
    const ventana = integrado()
    if (ventana?.voz) {
      const b = await conectarCDP(`ws://127.0.0.1:${ventana.puerto}/${ventana.secreto}/${NAVEGADOR_VOZ}`)
      const ctx = b.contexts()[0]
      const page = ctx.pages()[0] ?? (await ctx.waitForEvent('page'))
      // Playwright, al conectarse, la pone en tema claro: se deja como estaba.
      await page.emulateMedia({ colorScheme: null }).catch(() => {})
      return {
        page,
        // El relevo anota la carpeta antes de pasarle el comando a Electron, que puede no tenerlo: basta con eso.
        bajarA: async (c) => void (await (await b.newBrowserCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: c }).catch(() => {})),
        soltar: async () => {
          await page.goto('about:blank').catch(() => {})
          await b.close().catch(() => {})
        }
      }
    }
    const b = await abrirEdge()
    const page = await paginaNueva(b)
    return {
      page,
      // En Edge 159 (diciembre de 2026), `Browser.setDownloadBehavior` por CDP ya no guarda el `blob:null` de AI Studio
      // en disco; `bajarWav` recibe el WAV con el evento `download` de Playwright (`saveAs`), como hace Flow.
      bajarA: async () => {},
      soltar: async () => {
        await page.close().catch(() => {})
        if (!fila.length) await cerrarEdge()
      }
    }
  }

  /** El correo de la cuenta con que está la página, de su botón de cuenta («Cuenta de Google: Nombre (correo)»). */
  async function correoDe(page: Page): Promise<string | null> {
    const etiqueta = await page
      .locator('button[aria-label*="@"]')
      .first()
      .getAttribute('aria-label', { timeout: 15_000 })
      .catch(() => null)
    return etiqueta?.match(/\(([^()\s]+@[^()\s]+)\)/)?.[1] ?? null
  }

  /**
   * Abre AI Studio con un diálogo nuevo. Sin sesión, la vuelve a pasar de Edge una vez; si Edge tampoco la tiene, la
   * cuenta queda sin conectar.
   */
  async function abrirDialogo(page: Page) {
    for (let intento = 0; ; intento++) {
      await page.goto(URL_VOZ, { waitUntil: 'domcontentloaded', timeout: 60_000 })
      await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
      // Con la sesión, pero sin aceptar la bienvenida: pasarla otra vez no sirve.
      if (BIENVENIDA.test(page.url())) {
        cuenta = null
        guardarCuenta()
        throw new Error(SIN_BIENVENIDA)
      }
      const correo = page.url().startsWith('https://accounts.google.com/') ? null : await correoDe(page)
      if (correo) {
        if (correo !== cuenta) (cuenta = correo), guardarCuenta()
        break
      }
      // Sin la ventana de Sloth la página ya es la de Edge: no hay de dónde pasarla.
      if (intento === 0 && integrado()?.voz && (await copiarSesion().catch(() => false))) continue
      cuenta = null
      guardarCuenta()
      throw new Error('AI Studio ya no tiene tu sesión de Google. Conecta tu cuenta otra vez (Opciones → Voz).')
    }
    const caja = page.getByRole('textbox', { name: /^(Speech block text|Texto del bloque de voz|Texto del diálogo)$/i }).first()
    if (!(await caja.isVisible().catch(() => false))) await page.getByText(/^(Create new dialog|Crear (un )?nuevo diálogo)$/i).first().click({ timeout: 30_000 })
    await caja.waitFor({ timeout: 20_000 })
    return caja
  }

  const hablante = (page: Page) => page.locator('button:has-text("Speaker 1"), button:has-text("Hablante 1")').first()
  const vozPuesta = async (page: Page) => (await hablante(page).innerText()).match(/(?:Speaker|Hablante) 1\s*-\s*(\S+)/)?.[1] ?? ''

  /** Abre el panel de voces del hablante, hace `fn` con él y lo cierra. */
  async function conPanel<T>(page: Page, fn: (panel: ReturnType<Page['locator']>) => Promise<T>): Promise<T> {
    await hablante(page).click()
    const panel = page.locator('.cdk-overlay-pane').filter({ hasText: /Speaker settings|Ajustes del hablante|Configuración del hablante/i }).last()
    await panel.waitFor({ timeout: 15_000 })
    try {
      return await fn(panel)
    } finally {
      await page.keyboard.press('Escape').catch(() => {})
      await panel.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {})
    }
  }

  /** Pone la voz `nombre` (la busca en el panel). Devuelve su nombre como lo escribe AI Studio. */
  async function ponerVoz(page: Page, nombre: string): Promise<string> {
    if ((await vozPuesta(page)).toLowerCase() === nombre.toLowerCase()) return vozPuesta(page)
    await conPanel(page, async (panel) => {
      await panel.locator('input[aria-label="Search voices"], input[aria-label="Buscar voces"]').fill(nombre)
      const boton = panel.locator('button[aria-label]').filter({ hasText: new RegExp(`^\\s*${nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i') }).first()
      await boton.click({ timeout: 15_000 })
      await page.waitForTimeout(500)
    })
    const puesta = await vozPuesta(page)
    if (puesta.toLowerCase() !== nombre.toLowerCase()) throw new Error(`AI Studio no tiene la voz «${nombre}» (quedó «${puesta}»). Mira las que hay con la herramienta voces.`)
    return puesta
  }

  /** Lee las voces del panel y la cuenta. Va en su turno. */
  async function leerVoces() {
    const p = await pagina()
    try {
      await abrirDialogo(p.page)
      const leidas = await conPanel(p.page, async (panel) => {
        const grupos = vocesDelPanel(await panel.innerText())
        // Sin filtro, el panel solo enseña 3 de cada grupo; filtrado por género, todas. Si algo de esto cambia en la
        // página, se quedan las de los grupos.
        const porGenero: Parameters<typeof juntarVoces>[1] = {}
        const genero = (cual: string) => async () => {
          await panel.locator('button:has-text("arrow_drop_down")').nth(1).click({ timeout: 5000 })
          await p.page.locator('.cdk-overlay-pane').last().getByText(cual, { exact: true }).click({ timeout: 5000 })
          await p.page.waitForTimeout(1500)
        }
        try {
          for (const [g, cual] of [['mujer', 'Feminine'], ['hombre', 'Masculine']] as const) {
            await genero(cual)()
            porGenero[g] = vocesDeLista(await panel.innerText())
          }
        } catch {
          // Se quedan las de los grupos.
        } finally {
          // El filtro se queda puesto en la página: se quita, o `ponerVoz` no encontraría las del otro género.
          await genero('All genders')().catch(() => {})
        }
        return juntarVoces(grupos, porGenero)
      })
      if (leidas.length) voces = leidas
      guardarCuenta()
    } finally {
      await p.soltar()
    }
  }

  /**
   * El diagnóstico de AI Studio sin gastar (para el canario de la vigía, `server/vigia.ts`): la sesión, la caja del
   * texto, el hablante y su panel de voces, y que esté el botón de generar, que NUNCA se pulsa. Cada paso dice si salió;
   * tras uno que impide seguir, para. Va en su turno, como una voz.
   */
  async function diagnosticar(): Promise<{ paso: string; ok: boolean; detalle?: string }[]> {
    const pasos: { paso: string; ok: boolean; detalle?: string }[] = []
    const p = await pagina()
    const paso = async (nombre: string, fn: () => Promise<string>) => {
      try {
        pasos.push({ paso: nombre, ok: true, detalle: await fn() })
        return true
      } catch (e) {
        pasos.push({ paso: nombre, ok: false, detalle: String(e instanceof Error ? e.message : e).split('\n').slice(0, 3).join(' ') })
        return false
      }
    }
    try {
      if (!(await paso('sesión y caja del texto', async () => (await abrirDialogo(p.page), cuenta ?? 'con sesión')))) return pasos
      await paso('hablante y su panel de voces', async () => {
        const puesta = await vozPuesta(p.page)
        const hay = await conPanel(p.page, async (panel) => panel.locator('input[aria-label="Search voices"]').waitFor({ timeout: 10_000 }).then(() => 'con buscador'))
        return `${puesta || 'sin voz'}, ${hay}`
      })
      await paso('botón de generar (sin pulsarlo)', async () => {
        await p.page.locator('button:has-text("Run")').last().waitFor({ state: 'attached', timeout: 10_000 })
        return 'está'
      })
      return pasos
    } finally {
      await p.soltar()
    }
  }

  // ── Conectar la cuenta ─────────────────────────────────────────────────────────────────────────────────────────

  /**
   * Conecta la cuenta de Google: si el Edge del perfil ya la tiene, solo la pasa; si no, abre Edge con ventana para que
   * entres (hasta 10 minutos, o hasta que cierres la ventana) y luego la pasa. Al final lee tu correo y las voces.
   */
  async function conectar() {
    if (conectando) return
    conectando = true
    error = undefined
    negada = false
    try {
      // Una sesión vieja en el perfil también se copia, pero AI Studio no abre con ella: entonces se entra otra vez.
      const lista = (await enTurno(copiarSesion)) && (await enTurno(leerVoces).then(() => !!cuenta, () => false))
      if (!lista) {
        await lanzarEdge(true)
        // Se cierra cuando lleva unos 4 s en AI Studio con la sesión: a una cuenta nueva, AI Studio la abre y un momento
        // después la manda a su bienvenida, que hay que aceptar antes (cerrarla ahí la dejaba sin conectar). En esos
        // segundos Google pone lo que falta después de entrar.
        let sesion = false
        for (let i = 0, seguidas = 0; i < 400 && !sesion; i++) {
          await espera(1500)
          if (!(await conVentana())) break
          seguidas = (await enAIStudio()) && (await cookiesDeEdge().then((c) => c.sesion, () => false)) ? seguidas + 1 : 0
          sesion = seguidas >= 3
        }
        await cerrarEdge()
        if (!sesion) throw new Error(`No entraste con Google en ${nombreEdge()}. Vuelve a intentarlo.`)
        if (!(await enTurno(copiarSesion))) throw new Error(`${nombreEdge()} no guardó la sesión de Google. Vuelve a intentarlo.`)
        await enTurno(leerVoces)
      }
      if (!cuenta) throw new Error('AI Studio no abrió con tu cuenta de Google.')
    } catch (e) {
      error = mensaje(e)
    } finally {
      conectando = false
    }
  }

  /**
   * Quita la sesión de la página de la app y la de Edge: si la de Edge se quedaba, conectar otra vez entraba solo con la
   * misma cuenta y no había cómo elegir otra (con la cuota del día agotada, 5 de noviembre). El perfil del script viejo
   * de El Diff no se toca: se deja de usar y se empieza uno de Sloth, vacío.
   */
  async function desconectar() {
    const ventana = integrado()
    if (ventana?.voz)
      await enTurno(async () => {
        const b = await conectarCDP(`ws://127.0.0.1:${ventana.puerto}/${ventana.secreto}/${NAVEGADOR_VOZ}`)
        await b.contexts()[0].clearCookies().catch(() => {})
        await b.close().catch(() => {})
      })
    await enTurno(async () => {
      if (await responde()) await cerrarEdge()
      if (perfil() !== nuevo) return void mkdirSync(nuevo, { recursive: true })
      await lanzarEdge(false)
      await alNavegador('Storage.clearCookies').catch(() => {})
      await cerrarEdge()
    }).catch(() => {})
    cuenta = null
    guardarCuenta()
  }

  // ── Generar ────────────────────────────────────────────────────────────────────────────────────────────────────

  async function generar(t: Trabajo) {
    t.estado = 'generando'
    const bajada = join(descargas, t.id)
    // En qué paso va, para la vigía si falla.
    let paso = 'abrir AI Studio'
    let abierta: Awaited<ReturnType<typeof pagina>> | undefined
    let soltar: (() => void) | undefined
    try {
      t.paso = 'Abriendo el editor'
      t.cambio = Date.now()
      guardarFila()
      const p = abierta = await pagina()
      soltar = observar(t.id, 'AI Studio', p.page)
      const caja = await abrirDialogo(p.page)
      if (cuenta !== t.cuenta) throw new Error('Cambió la cuenta de Google. Revisa la voz antes de continuar.')
      await pasoDePagina(p.page, 'Eligiendo la voz')
      paso = 'elegir la voz'
      t.voz = await ponerVoz(p.page, t.voz)
      paso = 'escribir el texto'
      await caja.fill(t.texto)
      paso = 'generar'
      rmSync(bajada, { recursive: true, force: true })
      mkdirSync(bajada, { recursive: true })
      await p.bajarA(bajada)
      // Si Google la niega (403, 404) se repite: a muchas cuentas, al rato sí sale. Lo que dijo va en el error.
      let r: Respuesta | undefined
      for (let intento = 1; ; intento++) {
        await pasoDePagina(p.page, 'Preparando la narración')
        if (await caja.inputValue() !== t.texto.replace(/\r\n?/g, '\n') || await vozPuesta(p.page) !== t.voz) throw new Error('Cambió el texto o la voz. No se envió el guion.')
        t.enviado = true
        t.paso = 'Generando la voz'
        guardarFila()
        r = await ejecutarStudio(p.page)
        if (!r || r.status() === 200) break
        await p.page.waitForTimeout(1500)
        const motivo = motivoDeStudio(await r.text().catch(() => ''), await avisos(p.page))
        // Con la verificación, la página pone un diálogo encima de Run: repetir no serviría.
        if (intento < INTENTOS_STUDIO && repetirStudio(r.status()) && !/verif/i.test(motivo)) {
          await p.page.waitForTimeout(3000 * intento)
          continue
        }
        const { agente, usuario } = vozNegada(r.status(), motivo, intento)
        if (usuario) (error = usuario), (negada = true)
        throw new Error(agente)
      }
      if (negada) (negada = false), (error = undefined)
      // Llega por partes (la página ya reproduce el principio): Download baja lo que haya, así que se espera a que acabe.
      await pasoDePagina(p.page, 'Esperando la voz completa')
      const corte = r && await esperarEnPagina(p.page, 'Esperando la voz completa', r.finished())
      if (corte) throw new Error(`AI Studio cortó la voz a medias (${corte}). Vuelve a pedirla una vez; si se repite, pide la voz al usuario.`)
      // Su nombre sale en el idioma de la cuenta («Descargar» en español desde diciembre de 2026): va por su clase, y si
      // Google la cambia, por su nombre o su icono; sin nada de eso, Haiku lo busca (`server/curar.ts`).
      paso = 'descargar la voz'
      const bajar = await hallar(p.page, DESCARGAR_VOZ, 120_000).catch(async (e: unknown) => {
        const motivo = motivoDeStudio('', await avisos(p.page))
        throw new Error(`AI Studio no dio el audio${motivo ? `: ${motivo}` : ''}.`, { cause: e })
      })
      // El botón sale antes de que el audio esté listo, y ese primer clic no baja nada: se repite hasta que baje.
      await pasoDePagina(p.page, 'Descargando el audio')
      const wav = await bajarWav(p.page, bajar, bajada, () => completo(bajada))
      mkdirSync(dirname(t.salida), { recursive: true })
      guardar(t.salida, readFileSync(wav.ruta))
      guardar(`${t.salida}.huella`, t.huella)
      t.segundos = Math.round(wav.segundos * 10) / 10
      t.archivo = t.salida
      t.estado = 'lista'
    } catch (e) {
      t.estado = 'error'
      t.error = mensaje(e)
      const captura = join(carpeta, 'error.png')
      const hecha = abierta ? await abierta.page.screenshot({ path: captura }).then(() => true, () => false) : false
      // Si es de que la página cambió (no de Google, la cuota o la sesión), la vigía abre el hilo que lo arregla.
      const detalle = [e, e instanceof Error ? e.cause : undefined].filter(Boolean).map((x) => String(x instanceof Error ? x.message : x)).join('\n')
      if (abierta && !negada && esDeLaPagina(detalle)) {
        avisarVigia({ fuente: 'local', servicio: 'aistudio', paso, mensaje: t.error.split('\n')[0], detalle, etiqueta: etiquetaDeFallo(detalle), url: abierta.page.url(), ...(hecha ? { captura } : {}), arbol: await arbolDe(abierta.page).catch(() => undefined), cuando: Date.now() })
      }
    } finally {
      soltar?.()
      t.paso = undefined
      t.cambio = Date.now()
      await abierta?.soltar().catch(() => {})
      rmSync(bajada, { recursive: true, force: true })
      guardarFila()
    }
  }

  /** El primer WAV entero de la carpeta (Electron lo nombra a su modo, Edge con su `guid`). */
  function completo(dir: string): { ruta: string; segundos: number } | null {
    for (const f of readdirSync(dir)) {
      const ruta = join(dir, f)
      const segundos = statSync(ruta).size > 44 ? segundosWav(readFileSync(ruta)) : null
      if (segundos) return { ruta, segundos }
    }
    return null
  }

  async function seguir() {
    if (trabajando) return
    trabajando = true
    try {
      for (let t = fila.shift(); t; t = fila.shift()) {
        const actual = t
        await enTurno(() => generar(actual)).catch((e) => {
          if (actual.estado !== 'lista') Object.assign(actual, { estado: 'error', error: mensaje(e) })
          console.error('No se pudo cerrar el pedido de voz', mensaje(e))
        })
      }
    } finally {
      trabajando = false
    }
  }

  /** Una voz de Fish Audio, ElevenLabs, Voices Cloning o la tuya local: sin la página. */
  async function generarPorApi(t: Trabajo) {
    t.estado = 'generando'
    porApi++
    const { motor, id } = motorDe(t.voz)
    try {
      const { wav, segundos } = motor === 'vc' ? await vc.generar(id, t.texto) : motor === 'local' ? await local.generar(id, t.texto) : await apis.generar(t.voz, t.texto)
      mkdirSync(dirname(t.salida), { recursive: true })
      guardar(t.salida, wav)
      guardar(`${t.salida}.huella`, t.huella)
      t.segundos = Math.round(segundos * 10) / 10
      t.archivo = t.salida
      t.estado = 'lista'
    } catch (e) {
      // La tuya local que falla sale con su respaldo, que puede ser de AI Studio (y entonces hace su fila).
      const otra = motor === 'local' ? resolver(t.voz, mensaje(e)) : null
      if (otra && 'voz' in otra) {
        Object.assign(t, { voz: otra.voz, aviso: otra.aviso, huella: huellaDe(otra.voz, t.texto), estado: 'en-fila' })
        if (motorDe(otra.voz).motor === 'ai-studio') {
          // En la fila de AI Studio va con la cuenta de ahora, y queda en su registro como las demás.
          Object.assign(t, { cuenta: cuenta ?? undefined, creado: Date.now(), cambio: Date.now() })
          fila.push(t)
          guardarFila()
          void seguir()
        }
        else void generarPorApi(t)
        return
      }
      t.estado = 'error'
      t.error = otra && 'error' in otra ? otra.error : mensaje(e)
    } finally {
      porApi--
    }
  }

  function pedir(texto: string, pedida: string, salida: string, hilo?: string, nueva = false): Trabajo {
    // La tuya local sin instalar sale ya con su respaldo, y lo dice; la huella es la de la voz con que sale.
    const r = resolver(pedida)
    const nombre = 'voz' in r ? r.voz : pedida
    const huella = huellaDe(nombre, texto)
    const studio = motorDe(nombre).motor === 'ai-studio'
    const anterior = [...trabajos.values()].find((o) => o.salida === salida && activo(o))
    if (anterior) {
      if (anterior.huella !== huella) throw new Error('Ya hay otra voz en curso para ese archivo.')
      return anterior
    }
    // La tuya local guarda su hilo por si cae a un respaldo de AI Studio, que entra en la fila con él.
    const t: Trabajo = { id: randomBytes(6).toString('hex'), estado: 'en-fila', voz: nombre, palabras: texto.split(/\s+/).length, texto, salida, huella,
      ...('aviso' in r && r.aviso ? { aviso: r.aviso } : {}),
      ...(studio ? { hilo, cuenta: cuenta ?? undefined, creado: Date.now(), cambio: Date.now() } : hilo ? { hilo } : {}) }
    trabajos.set(t.id, t)
    for (const o of [...trabajos.values()].filter((o) => !activo(o)).slice(0, -100)) trabajos.delete(o.id)
    const segundos = !nueva && duracionGuardada(salida, huella)
    if (segundos) Object.assign(t, { estado: 'lista', archivo: salida, segundos: Math.round(segundos * 10) / 10 })
    if (studio) {
      try { guardarFila() } catch (e) { trabajos.delete(t.id); throw e }
      if (!segundos) { fila.push(t); void seguir() }
    } else if (!segundos) void generarPorApi(t)
    return t
  }

  const publico = ({ texto: _t, salida: _s, huella: _h, cuenta: _c, cambio: _a, creado: _inicio, enviado: _e, hilo: _i, paso: _p, ...t }: Trabajo): TrabajoVoz => t
  const estado = (): EstadoVoz => ({
    cuenta,
    conectando,
    navegador: nombreEdge(),
    voces,
    enFila: fila.length + (trabajando ? 1 : 0) + porApi,
    ...(error ? { error } : {}),
    ...(negada && cuenta ? { negada } : {}),
    motores: apis.estado(),
    vc: vc.estado(),
    local: local.estado()
  })

  // ── La API ─────────────────────────────────────────────────────────────────────────────────────────────────────

  async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    if (!path.startsWith('/api/voz')) return false
    const metodo = req.method ?? 'GET'
    const enviar = (status: number, datos: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(datos))
    }
    if (path === '/api/voz' && metodo === 'GET') {
      await apis.cargarFaltantes()
      return enviar(200, estado()), true
    }
    if (path === '/api/voz/conectar' && metodo === 'POST') {
      void conectar()
      return enviar(200, { ...estado(), conectando: true }), true
    }
    if (path === '/api/voz/desconectar' && metodo === 'POST') {
      await desconectar()
      return enviar(200, estado()), true
    }
    // Google le negó la voz: su página de verificación, en el Edge donde se entró con la cuenta. Va en su turno, que
    // puede estar ocupado con otra voz, así que no se espera.
    if (path === '/api/voz/verificar' && metodo === 'POST') {
      void enTurno(() => lanzarEdge(true, VERIFICAR)).catch((e) => void (error = mensaje(e)))
      return enviar(200, estado()), true
    }
    if (path === '/api/voz/diagnostico' && metodo === 'POST') {
      if (!cuenta) return enviar(409, { error: 'Sin cuenta de Google conectada.' }), true
      return enviar(200, { pasos: await enTurno(diagnosticar).catch((e: unknown) => [{ paso: 'abrir AI Studio', ok: false, detalle: mensaje(e) }]) }), true
    }
    if (path === '/api/voz/voces' && metodo === 'POST') {
      if (!cuenta) return enviar(409, { error: 'Sin cuenta de Google conectada.' }), true
      try {
        await enTurno(leerVoces)
        return enviar(200, estado()), true
      } catch (e) {
        return enviar(500, { error: mensaje(e) }), true
      }
    }
    if (path === '/api/voz/diagnostico' && metodo === 'POST') {
      try {
        await enTurno(async () => {
          const p = await pagina()
          try {
            await abrirDialogo(p.page)
            if (!await vozPuesta(p.page)) throw new Error('No se encontró el hablante.')
            await p.page.getByRole('button', { name: /^(Run|Ejecutar|Generar)(?:\s|$)/i }).last().waitFor({ timeout: 5000 })
          } finally { await p.soltar() }
        })
        return enviar(200, { aviso: 'Sesión, editor, voz y botón disponibles. No se generó audio.' }), true
      } catch (e) { return enviar(409, { error: mensaje(e) }), true }
    }
    if (path === '/api/voz/generar' && metodo === 'POST') {
      const d = await cuerpo<{ texto?: string; archivo?: string; voz?: string; salida?: string; hilo?: string; nueva?: boolean }>(req)
      let texto = d.texto?.trim()
      // Un guion en Markdown se narra como lo copia «Copiar»: sin títulos ni encabezados.
      if (!texto && d.archivo) {
        if (!isAbsolute(d.archivo) || !existsSync(d.archivo)) return enviar(400, { error: `No encuentro ${d.archivo}: pasa su ruta absoluta.` }), true
        const crudo = readFileSync(d.archivo, 'utf8')
        texto = (/\.md$/i.test(d.archivo) ? textoParaVoz(crudo) : crudo).trim()
      }
      if (!texto || !d.voz?.trim() || !d.salida || !isAbsolute(d.salida) || !/\.wav$/i.test(d.salida))
        return enviar(400, { error: 'Pide el texto (o el archivo con él), la voz y la ruta absoluta del .wav donde va.' }), true
      const { motor } = motorDe(d.voz)
      if (motor === 'vc' && !vc.puede()) await vc.refrescar()
      if (motor === 'vc' && !vc.puede())
        return enviar(409, { error: 'Las voces de Sloth no están disponibles en esta computadora (hace falta la cuenta de Sloth y créditos de voz). Mientras, pídele la voz al usuario.' }), true
      if (motor !== 'ai-studio' && motor !== 'vc' && motor !== 'local' && !apis.tieneLlave(motor))
        return enviar(409, { error: `No hay llave de ${MOTORES[motor]}: que el usuario la ponga en Opciones → Voz. Mientras, pídele la voz.` }), true
      if (motor === 'ai-studio' && !cuenta)
        return enviar(409, { error: 'No hay cuenta de Google conectada para AI Studio: que el usuario la conecte en Opciones → Voz (o en el selector Voz del compositor). Mientras, pídele la voz.' }), true
      const conQue = resolver(d.voz.trim())
      if ('error' in conQue) return enviar(409, { error: conQue.error }), true
      return enviar(200, publico(pedir(texto, d.voz.trim(), resolve(d.salida), d.hilo, d.nueva === true))), true
    }
    if (await deMuestra.api(req, res, path)) return true
    // Oír una voz con tu frase antes de elegirla (el menú «Voz»): sale una vez y se guarda, la segunda no gasta nada.
    if (path === '/api/voz/probar' && metodo === 'POST') {
      const d = await cuerpo<{ texto?: string; voz?: string }>(req)
      const texto = d.texto?.trim().slice(0, PRUEBA_MAXIMA)
      const nombre = d.voz?.trim()
      if (!texto || !nombre) return enviar(400, { error: 'Escribe una frase y elige una voz.' }), true
      const { motor } = motorDe(nombre)
      if (!puede(nombre)) return enviar(409, { error: motor === 'local' ? 'Para oír tu voz con tu frase, instala Chatterbox en Opciones → Voz e imágenes → Clonar tu voz gratis.' : 'Esa voz aún no está conectada.' }), true
      const huella = createHash('sha1').update(`${nombre.toLowerCase()}\n${texto}`).digest('hex').slice(0, 20)
      const t = pedir(texto, nombre, join(pruebas, `${huella}.wav`))
      const hasta = Date.now() + ESPERA_MAXIMA
      while ((t.estado === 'en-fila' || t.estado === 'generando') && Date.now() < hasta) await espera(300)
      limpiarPruebas()
      // El error de la fila está dicho para el agente; aquí lo lee quien prueba voces.
      const cuota = motor === 'ai-studio' && /\(429\b/.test(t.error ?? '')
      if (cuota) return enviar(429, { error: 'AI Studio llegó al límite de hoy con tu cuenta. Oye su muestra (sin tu frase) o prueba una voz de otro motor.' }), true
      if (motor === 'ai-studio' && negada && t.estado === 'error') return enviar(403, { error: `${error} En Opciones → Voz se abre la página para verificarla.` }), true
      if (t.estado !== 'lista') return enviar(t.estado === 'error' ? 500 : 202, { error: t.error ?? 'Sigue generándose: vuelve a pulsar en un momento.' }), true
      return enviar(200, { url: `/api/voz/prueba/${huella}.wav`, segundos: t.segundos }), true
    }
    const prueba = /^\/api\/voz\/prueba\/(\w+)\.wav$/.exec(path)
    if (prueba && metodo === 'GET') {
      const ruta = join(pruebas, `${prueba[1]}.wav`)
      if (!existsSync(ruta)) return enviar(404, { error: 'Ya no está: vuelve a probarla.' }), true
      enviarAudio(req, res, readFileSync(ruta), 'audio/wav', 86400)
      return true
    }
    // Buscar en toda la biblioteca de Fish Audio, y dejar en el menú la que eliges de ahí.
    if (path === '/api/voz/buscar' && metodo === 'GET') {
      const q = new URL(req.url ?? '', 'http://x').searchParams.get('q')?.trim() ?? ''
      return enviar(200, q.length < 2 ? [] : await apis.buscar(q)), true
    }
    const elegir = /^\/api\/voz\/(fish|elevenlabs)\/elegir$/.exec(path)
    if (elegir && metodo === 'POST') {
      const { voz: v } = await cuerpo<{ voz?: VozApi }>(req)
      if (!v?.id || !v.nombre) return enviar(400, { error: 'Falta la voz.' }), true
      apis.elegir(elegir[1] as ProveedorVoz, { id: v.id, nombre: v.nombre, descripcion: v.descripcion ?? '', propia: false, ...(v.muestra ? { muestra: v.muestra } : {}), ...(v.usos ? { usos: v.usos } : {}) })
      return enviar(200, estado()), true
    }
    // Quitar una voz tuya guardada en esta computadora (las que Fish no dejó crear sin saldo).
    const quitar = /^\/api\/voz\/(fish|elevenlabs)\/quitar$/.exec(path)
    if (quitar && metodo === 'POST') {
      try {
        const { id } = await cuerpo<{ id?: unknown }>(req)
        if (typeof id !== 'string') return enviar(400, { error: 'Falta la voz.' }), true
        apis.quitarTuya(quitar[1] as ProveedorVoz, id)
        return enviar(200, estado()), true
      } catch (e) {
        return enviar(400, { error: mensaje(e) }), true
      }
    }
    if (await vc.api(req, res, path, estado)) return true
    // Tu voz gratis en esta computadora (Chatterbox): instalarlo, quitarlo, clonar y quitar una voz tuya.
    const enLocal = /^\/api\/voz\/local\/(instalar|quitar|clonar|borrar|respaldo)$/.exec(path)
    if (enLocal && metodo === 'POST') {
      try {
        if (enLocal[1] === 'instalar') local.instalar()
        if (enLocal[1] === 'quitar') local.desinstalar()
        if (enLocal[1] === 'clonar') {
          const q = new URL(req.url ?? '', 'http://x').searchParams
          const audio = await bytes(req)
          if (audio.length < 1000) return enviar(400, { error: 'Elige una grabación de tu voz.' }), true
          if (audio.length > 25e6) return enviar(400, { error: 'La grabación pesa más de 25 MB: con un minuto basta.' }), true
          const respaldo = q.get('respaldo')?.trim()
          await local.clonar(q.get('nombre')?.trim() || 'Mi voz', audio, respaldo && motorDe(respaldo).motor !== 'local' ? respaldo : undefined)
        }
        if (enLocal[1] === 'borrar' || enLocal[1] === 'respaldo') {
          const { id, respaldo } = await cuerpo<{ id?: unknown; respaldo?: unknown }>(req)
          if (typeof id !== 'string') return enviar(400, { error: 'Falta la voz.' }), true
          if (enLocal[1] === 'borrar') local.borrar(id)
          else if (typeof respaldo === 'string' && respaldo) local.ponerRespaldo(id, respaldo)
        }
        return enviar(200, estado()), true
      } catch (e) {
        return enviar(400, { error: mensaje(e) }), true
      }
    }
    // Fish Audio y ElevenLabs: poner o quitar la llave, volver a leer sus voces y clonar la tuya.
    const m = /^\/api\/voz\/(fish|elevenlabs|vibi|groq)\/(llave|voces|clonar)$/.exec(path)
    if (m && metodo === 'POST') {
      const motor = m[1] as ProveedorVoz
      try {
        if (m[2] === 'llave') await apis.guardarLlave(motor, (await cuerpo<{ llave?: string | null }>(req)).llave || null)
        if (m[2] === 'voces') await apis.actualizar(motor)
        if (m[2] === 'clonar') {
          const q = new URL(req.url ?? '', 'http://x').searchParams
          const audio = await bytes(req)
          if (audio.length < 1000) return enviar(400, { error: 'Elige una grabación de tu voz.' }), true
          if (audio.length > 25e6) return enviar(400, { error: 'La grabación pesa más de 25 MB: con un minuto basta.' }), true
          await apis.clonar(motor, q.get('nombre')?.trim() || 'Mi voz', audio, String(req.headers['content-type'] ?? ''), q.get('archivo') || 'voz.wav')
        }
        return enviar(200, estado()), true
      } catch (e) {
        return enviar(400, { error: mensaje(e) }), true
      }
    }
    const t = /^\/api\/voz\/trabajos\/(\w+)$/.exec(path)
    if (t && metodo === 'GET') {
      const trabajo = trabajos.get(t[1])
      if (!trabajo) return enviar(404, { error: 'No conozco esa voz: Sloth se reinició. Vuelve a pedirla (si ya estaba hecha, sale al momento).' }), true
      const hasta = Date.now() + Math.min(ESPERA_MAXIMA, Number(new URL(req.url ?? '', 'http://x').searchParams.get('esperar') ?? 0) * 1000)
      while ((trabajo.estado === 'en-fila' || trabajo.estado === 'generando') && Date.now() < hasta) await espera(500)
      return enviar(200, publico(trabajo)), true
    }
    return false
  }

  if (fila.length) void seguir()
  return {
    api,
    vocesStudio: () => voces.map((v) => v.nombre),
    crearEscena(hilo: string, texto: string, voz: string, salida: string, nueva: boolean) {
      if (!cuenta || motorDe(voz).motor !== 'ai-studio' || !voces.some((v) => v.nombre === voz)) throw new Error('Conecta AI Studio y elige una voz de la lista.')
      return publico(pedir(texto, voz, salida, hilo, nueva))
    },
    actividad: (): ActividadMedio[] => [...trabajos.values()].filter((t) => t.cuenta).map((t) => ({
      id: t.id, nombre: 'Voz · ' + t.voz, estado: t.estado, hilo: t.hilo, creado: t.creado, cambio: t.cambio!, paso: t.paso,
      archivo: t.archivo, aviso: t.error, cuenta: cuentaBreve(t.cuenta), cancelar: fila.includes(t)
    })),
    cancelar(id: string) {
      const i = fila.findIndex((t) => t.id === id)
      if (i < 0) return false
      Object.assign(fila.splice(i, 1)[0], { estado: 'error', error: 'Cancelado antes del envío.', cambio: Date.now() })
      guardarFila()
      return true
    },
    /** La sección Administrador del creador (`/api/admin*`, `voices-cloning.ts`). */
    admin: vc.apiAdmin,
    /** Por qué no se puede reiniciar el servidor: cortaría una voz a medias. */
    ocupado: () => (trabajando || porApi ? 'Sloth está generando una voz. Espera a que termine.' : local.ocupado()),
    /** Lo que Flow (`server/flow/`) toma de aquí: la cuenta y el Edge con la sesión, en el turno de la voz (ver `enTurno`). */
    google: {
      cuenta: () => cuenta,
      enEdge: <T>(fn: (b: Browser) => Promise<T>) =>
        enTurno(async () => {
          const b = await abrirEdge()
          try {
            return await fn(b)
          } finally {
            await cerrarEdge()
          }
        }),
      abrirEnEdge: (url: string) => enTurno(() => lanzarEdge(true, url))
    }
  }
}

/** El MCP `voz` para los agentes (`mcp.mjs`): lo corre el Node de Sloth y habla con la API de este servidor. */
export function mcpVoz(hilo?: string): Record<string, McpStdioServerConfig> {
  const aqui = dirname(fileURLToPath(import.meta.url))
  // Compilada (`scripts/compilar.mjs`), el servidor va en un solo archivo, server/index.mjs, y el MCP a su lado.
  const script = VENTA ? join(aqui, 'voz', 'mcp.mjs') : join(aqui, 'mcp.mjs')
  if (!existsSync(script) || !process.env.SLOTH_URL) return {}
  return { voz: { type: 'stdio', command: process.execPath, args: [script], env: { SLOTH_URL: process.env.SLOTH_URL, ...(hilo ? { SLOTH_HILO: hilo } : {}) } } }
}

/**
 * Los avisos y diálogos que la página enseña, para decir por qué no generó (`motivoDeStudio`). Sin sus iconos: el de un
 * aviso es una palabra («error») y se leía como si fuera el aviso.
 */
async function avisos(page: Page): Promise<string[]> {
  return page
    .evaluate(() =>
      [...document.querySelectorAll('mat-snack-bar-container, mat-dialog-container, [role=alert], .error, .error-message')].map((d) => {
        const sin = d.cloneNode(true) as HTMLElement
        for (const icono of sin.querySelectorAll('mat-icon, .material-symbols-outlined, .material-icons')) icono.remove()
        return sin.textContent ?? ''
      })
    )
    .catch(() => [])
}

/**
 * Baja el WAV del botón Download de AI Studio a `carpeta` y devuelve su ruta y duración.
 *
 * El botón sale antes de que el audio esté listo, así que el primer clic puede no bajar nada y se repite. En Edge (sin
 * la ventana de Sloth), AI Studio entrega el WAV como `blob:null` y desde diciembre de 2026 Edge 159 ya no guarda esa
 * descarga con `Browser.setDownloadBehavior` de CDP: aquí se recibe con el evento `download` de Playwright (`saveAs`).
 * En la app de Electron, el `blob:null` de otro proceso no avisa por CDP y lo guarda `will-download` en `carpeta`, donde
 * lo recoge `leer`.
 */
export async function bajarWav(
  page: Pick<Page, 'mouse' | 'on' | 'off'>,
  bajar: Pick<Locator, 'click'>,
  carpeta: string,
  leer: () => { ruta: string; segundos: number } | null,
  pasoMs = 300
): Promise<{ ruta: string; segundos: number }> {
  let wav: { ruta: string; segundos: number } | null = null
  let enCurso: Promise<void> | null = null
  let fallo: string | null = null
  const alBajar = (d: Download) => {
    if (wav || enCurso) return void d.cancel().catch(() => {})
    enCurso = (async () => {
      const ruta = join(carpeta, 'playwright.wav')
      try {
        await d.saveAs(ruta)
        const f = await d.failure()
        if (f) {
          fallo = f
          rmSync(ruta, { force: true })
          return
        }
        const bytes = readFileSync(ruta)
        const segundos = bytes.length > 44 ? segundosWav(bytes) : null
        if (segundos) wav = { ruta, segundos }
        else rmSync(ruta, { force: true })
      } catch (e) {
        fallo = mensaje(e)
        rmSync(ruta, { force: true })
      } finally {
        enCurso = null
      }
    })()
  }
  page.on('download', alBajar)
  try {
    for (let i = 0; i < 10 && !wav; i++) {
      if (!enCurso) {
        await page.mouse.move(5, 5) // el aviso de Run tapa el botón
        await bajar.click({ force: true })
      }
      for (let k = 0; k < 10 && !wav; k++) {
        if (enCurso) await enCurso
        if (wav) return wav
        await espera(pasoMs)
        if (enCurso) await enCurso
        if (wav) return wav
        wav = leer()
      }
    }
    if (enCurso) await enCurso
    if (wav) return wav
    throw new Error(fallo ? `El WAV de AI Studio no bajó (${fallo}).` : 'El WAV de AI Studio no bajó.')
  } finally {
    page.off('download', alBajar)
  }
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))
const mensaje = (e: unknown) => String(e instanceof Error ? e.message : e).split('\n')[0]

/** Solo pulsa el botón del editor. Si cambia el nombre de la respuesta de la página, exige un
 * reproductor nuevo, con la pista completa cargada y el editor otra vez disponible. */
export async function ejecutarStudio(page: Page): Promise<Respuesta | undefined> {
  const boton = page.getByRole('button', { name: /^(Run|Ejecutar|Generar)(?:\s|$)/i }).last()
  const audios = page.locator('audio')
  const previos = await audios.evaluateAll((lista) => lista.map((a) => (a as HTMLAudioElement).currentSrc))
  let resultado: Respuesta | undefined
  const recibir = (r: Respuesta) => {
    if (r.url().includes('MakerSuiteService/GenerateContent')) resultado = r
  }
  page.on('response', recibir)
  try {
    await boton.click({ timeout: 15_000 })
    const fin = Date.now() + 15 * 60_000
    let ultimo = ''
    let estable = 0
    while (!resultado && Date.now() < fin) {
      await pasoDePagina(page, 'Generando la voz')
      await page.waitForTimeout(1000)
      if (resultado) break
      const nuevo = await audios.evaluateAll((lista, antes) => {
        for (const el of lista) {
          const a = el as HTMLAudioElement
          if (a.currentSrc && !antes.includes(a.currentSrc) && a.readyState === 4 && Number.isFinite(a.duration) &&
              a.duration > 0 && a.buffered.length && a.buffered.end(a.buffered.length - 1) >= a.duration - 0.05) return a.currentSrc + ' ' + a.duration
        }
        return ''
      }, previos)
      if (nuevo && nuevo === ultimo && await boton.isVisible() && await boton.isEnabled()) {
        if (++estable >= 3) return resultado
      } else estable = 0
      ultimo = nuevo
    }
    if (!resultado) throw new Error('AI Studio no confirmó una voz completa. Revisa el editor antes de repetir.')
    return resultado
  } finally {
    page.off('response', recibir)
  }
}
