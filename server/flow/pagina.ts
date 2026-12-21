import { firma, tarjetas, recienCreada } from './recuperar.ts'
import { EsperaDetenida, pasoDePagina } from '../actividad-medios.ts'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { Browser, Download, Locator, Page, Request } from 'playwright-core'
import { paginaNueva } from '../chromium.ts'
import { hallar, type PasoCurable, por } from '../curar.ts'
import { type CalidadClip, creditosDe, creditosDe1080, FORMATOS_IMAGEN, FORMATOS_VIDEO, gastoDeRechazo, opcionDeCalidad, PALABRA_CREDITOS, type Saldo, saldoDe, SEGUNDOS_OMNI, sinSesion } from '../../shared/flow.ts'

/**
 * Lo que se hace en la página de Google Flow. Se usan los iconos (el nombre de cada `mat-icon`), no los textos: Flow sale
 * en el idioma de la cuenta y los iconos son iguales en todos. Comprobado el 1 de noviembre de 2026 en `flow.google.com`,
 * con el Edge sin ventana: una imagen tarda unos 60 s por el agente de Flow y un video Lite de 8 s, unos 50 s.
 *
 * Con la ventana angosta Flow enseña su compositor directo, que dice qué se genera y cuánto cuesta. Con la ancha enseña
 * un chat con un agente, que decide por su cuenta y no da el costo: por eso `ANCHO`.
 *
 * Un video se hace en uno de dos modos del panel: «Ingredientes» (texto y, si hay, referencias: los personajes) o
 * «Fotogramas» (empieza en una imagen y, si se pide, acaba en otra). Los dos aceptan todos los modelos y cuestan igual
 * (comprobado el 3 de diciembre de 2026, sin generar: Lite 10, Omni 1.2 Flash 24 en 720p y 8 en 360p; las imágenes, 0;
 * Veo sale siempre en 720p y Omni, si no se elige, en 360p). Los huecos de los fotogramas se vacían al recargar el
 * proyecto, y cada pedido lo recarga.
 *
 * La proporción de una imagen es un menú desde el 4 de diciembre de 2026 (`elegirFormato`); la de un video, botones.
 * Comprobado el 5 de diciembre con una cuenta gratis: las cinco proporciones en los tres Nano Banana, una imagen hasta
 * bajarla, otra con referencia y un video con su primer fotograma (estos dos, sin generar).
 *
 * Comprobado otra vez el 12 de diciembre, con Edge 159: el diagnóstico de video (Lite), imagen (Nano Banana 2.1) y
 * fotogramas (Omni 1.2) sin generar, y una imagen con referencia hasta bajarla. Lo único que cambió fue la descarga
 * (`bajar`).
 *
 * Comprobado el 15 de diciembre: en la vista `fluid` de las tarjetas (`<flow-video-tile>`), Flow cambió el icono del
 * video terminado de `play_arrow` a `play_circle`. `esperar` solo buscaba `play_arrow`, así que todo video terminado
 * parecía rechazado tras 2 minutos y quedaba como cobrado sin MP4. Ahora acepta ambos iconos y el botón de descarga
 * propio de `<flow-video-tile>`, y `bajar` cierra antes el fondo de `flow-mobile-long-press-menu` si quedó abierto.
 * Generando un video de punta a punta (15 de diciembre, de noche): la tarjeta que aún genera también enseña
 * `play_circle`, dentro de `<flow-pending-tile>` y a veces aún sin su %. `esperar` la daba por terminada al segundo de
 * pedirla y `bajar` insistía sobre una tarjeta sin archivo; si Flow tardaba más que `ENLACE_MAXIMO`, o lo rechazaba,
 * quedaba «cobrado sin MP4». Ahora una tarjeta con `<flow-pending-tile>` nunca está lista.
 */

/** Flow no empezó a generar, así que no gastó: el pedido puede ir a otra cuenta. `aviso` es lo que dijo, si dijo algo. */
export class SinEmpezar extends Error {
  constructor(
    mensaje: string,
    readonly aviso: string,
    readonly sesion = false
  ) {
    super(mensaje)
  }
}

/**
 * La conexión con Flow no dio (una subida que no acabó, una página que no cargó, una espera que venció sin que la red
 * callara) y aún no se había pedido nada: no gastó. El pedido puede reintentarse en la misma cuenta, que no tiene la
 * culpa; `index.ts` lo espera y lo reintenta, cada vez más espaciado.
 */
export class SinConexion extends Error {}

/**
 * Esta cuenta no tiene el modelo pedido en su menú (Google los reparte por plan y los va soltando por cuentas): no se
 * pidió nada. El pedido puede ir a otra cuenta, y esta no descansa, porque lo demás lo sigue haciendo.
 */
export class SinModelo extends Error {}

/**
 * Flow empezó el pedido y lo rechazó en su tarjeta (por ejemplo, «Notamos actividad inusual»). `aviso` es lo que dice la
 * tarjeta; `gasto`, lo que bajó el saldo de la cuenta (0 si nada), o `null` si no se supo; `saldo`, el de después.
 */
export class Rechazado extends Error {
  constructor(
    mensaje: string,
    readonly aviso: string,
    readonly gasto: number | null = null,
    readonly saldo: Saldo | null = null
  ) {
    super(mensaje)
  }
}

/**
 * La página de Flow no atendió un clic o una espera a tiempo (tardó de más, o Google la cambió). El mensaje dice en qué
 * paso y si gastó; `detalle` es lo que dijo Playwright, con el selector: va a `error.txt`, no a quien mira.
 */
export class Atascado extends Error {
  constructor(
    mensaje: string,
    readonly detalle: string
  ) {
    super(mensaje)
  }
}

const agotado = (e: unknown): e is Error => e instanceof Error && e.name === 'TimeoutError'

/** Para el `catch` de un paso: un tiempo agotado sale dicho en claro (`que` es el paso; `nota`, si gastó); lo demás pasa igual. */
export const atascado = (que: string, nota = 'No se generó ni se gastó nada: se puede reintentar.') => (e: unknown): never => {
  if (!agotado(e)) throw e
  throw new Atascado(`Google Flow no respondió al ${que}: su página tardó de más o cambió. ${nota}`, e.message)
}

export const URL_FLOW = 'https://flow.google.com/'
const ANCHO = 800
const ALTO = 1000
/**
 * Lo que espera una subida: mientras la página siga mandando algo a Google, hasta `SUBIDA_MAXIMA`; sin mandar nada,
 * `SUBIDA_QUIETA`. Con mala conexión una imagen tarda más de un minuto en entrar, y cortarla a los 60 s la perdía.
 */
const SUBIDA_QUIETA = 90_000
const SUBIDA_MAXIMA = 6 * 60_000
/** Lo que se espera a que avance una descarga: lo generado ya se pagó, y con mala conexión baja despacio. */
const BAJADA_QUIETA = 90_000
const BAJADA_MAXIMA = 15 * 60_000
/**
 * Lo que se sigue intentando bajar un video ya pagado desde que falla la primera vez, y lo que se espera entre un intento
 * y el siguiente. Google limita por conexión el servicio que da los enlaces de descarga: un video hecho y cobrado puede
 * quedarse de minutos a horas sin el suyo (useapi.net, 25 de noviembre de 2026, que reintenta con un minuto o más entre
 * intentos). Tres intentos en 15 s lo daban por perdido casi siempre; más de esto sería tener ocupada la cuenta.
 */
const ENLACE_MAXIMO = 12 * 60_000
/** Lo que se espera a la versión en 1080p desde que se pide: Flow la sube en sus servidores (cerca de un minuto) y la trae. */
const ESCALA_MAXIMA = 6 * 60_000
/** Lo que se espera a que el menú de descarga enseñe sus calidades. */
const MENU_CALIDAD = 3000
const ENTRE_BAJADAS = 60_000
/**
 * Lo que espera a que salga la tarjeta del pedido; mientras la página siga mandando el pedido, hasta `APARECE_MAXIMO`.
 * Si no sale, antes de darlo por no empezado se comprueba recargando (`comprobarSiEmpezo`): con mala conexión la tarjeta
 * tarda, y darlo por no empezado mandaba el mismo video a otra cuenta, que lo cobraba otra vez.
 */
const APARECE = 45_000
const APARECE_MAXIMO = 3 * 60_000
/** Sin ver el % de la tarjeta este rato, se recarga para ver si sigue; si tras recargar tampoco avanza, la rechazó. */
const SIN_AVANCE = 60_000
const TERMINA = 10 * 60_000
/** Lo que tarda el interruptor en enseñar lo guardado: al abrir el menú dibuja `false` aunque esté encendido. */
const ASIENTA = 3500

export interface PedidoFlow {
  reservar?(creditos: number, anteriores: string[]): void
  identificar?(clave: string): void
  tipo: 'imagen' | 'video'
  prompt: string
  formato: string
  modelo: string
  /** Solo en Omni (`RESOLUCIONES_OMNI`): Veo no deja elegirla. */
  resolucion?: string
  /** Solo en Omni (`SEGUNDOS_OMNI`); sin ellos, 8 como Veo. */
  segundos?: number
  /** Lo más que puede costar: si cuesta más, no se genera. */
  tope: number
  /** Las imágenes de referencia, en rutas absolutas. Quien las pide ya confirmó sus derechos (ver `subir`). */
  referencias?: string[]
  /** Un video que empieza en la primera imagen y, si hay segunda, acaba en ella («Fotogramas»). Sin referencias. */
  cuadros?: string[]
  /** Con qué calidad se baja un video (Opciones → Google Flow); sin ella, 720p, como sale. */
  calidad?: CalidadClip
}

export const paginaFlow = (b: Browser): Promise<Page> => paginaNueva(b, { ancho: ANCHO, alto: ALTO })

/** Lo que espera, tras cargar, a que Flow enseñe sus novedades. */
const NOVEDADES = 2500

/**
 * Abre `url` sin el aviso de novedades de Flow encima. Ese aviso («A faster, easier-to-reach Flow Agent», 20 de noviembre
 * de 2026) tapa toda la página, no se cierra con Escape y su botón de cerrar se apaga hasta pasar sus hojas; todo clic
 * fallaba con «locator.click: Timeout». Sale una vez por cuenta: al recargar ya no está (puede haber otro en cola).
 */
export async function ir(page: Page, url: string) {
  for (let i = 0; i < 3; i++) {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {})
    // Google a veces pasa por su página de cuentas para renovar la sesión, sin pedir nada: se espera a que vuelva.
    if (page.url().startsWith('https://accounts.google.com/')) await page.waitForURL((u) => u.hostname !== 'accounts.google.com', { timeout: 12_000, waitUntil: 'domcontentloaded' }).catch(() => {})
    if (sinSesion(page.url())) throw new SinEmpezar('Flow ya no tiene la sesión de esta cuenta de Google: vuelve a conectarla (la de la voz en Opciones → Voz; las demás, agregándola otra vez en Opciones → Google Flow).', '', true)
    if (!(await page.locator('mat-dialog-container').first().waitFor({ timeout: NOVEDADES }).then(() => true, () => false))) return
  }
}

const icono = (page: Page | Locator, nombre: string) => page.locator(`button:has(mat-icon:text-is("${nombre}"))`)

/** Lo que dice el aviso de Flow, si enseña uno, para explicar por qué no generó. */
async function avisos(page: Page): Promise<string> {
  const texto = await page.evaluate(() => [...document.querySelectorAll('[role=alert], [role=status], mat-snack-bar-container')].map((d) => (d as HTMLElement).innerText.trim()).filter(Boolean).join(' · ')).catch(() => '')
  return texto ? `: ${texto}` : ''
}

/**
 * Enciende o apaga «Ayudar a mejorar Flow» (que Google use lo que generas para mejorar sus productos), en el menú
 * principal. Lee lo guardado con calma, y al acabar recarga y vuelve a leer: si no quedó como se pidió, falla. Es lo
 * primero que abre Flow en el primer pedido de cada cuenta: sin red, falla aquí, antes de pedir nada (`SinConexion`).
 */
export function ponerAportar(page: Page, quiere: boolean) {
  return aportar(page, quiere).catch((e: unknown) => {
    throw esDeRed(e) ? new SinConexion(`La conexión con Flow falló antes de pedirlo (${primeraLinea(e)}). No se gastó nada.`) : e
  })
}

async function aportar(page: Page, quiere: boolean) {
  const leer = async () => {
    await ir(page, URL_FLOW)
    await icono(page, 'more_vert').first().click({ timeout: 20_000 })
    const opcion = page.getByRole('menuitemcheckbox').first()
    await opcion.waitFor({ timeout: 10_000 })
    await page.waitForTimeout(ASIENTA)
    return { opcion, puesto: (await opcion.getAttribute('aria-checked')) === 'true' }
  }
  const { opcion, puesto } = await leer()
  if (puesto === quiere) return page.keyboard.press('Escape')
  await opcion.click({ timeout: 10_000 })
  // Al apagarlo pide confirmar, y sin eso no se guarda. Confirmar es el último botón del diálogo.
  const confirmar = page.locator('[role=dialog] button, [role=alertdialog] button, mat-dialog-container button').last()
  await confirmar.click({ timeout: 4000 }).catch(() => {})
  await page.waitForTimeout(3000)
  if ((await leer()).puesto !== quiere) throw new Error('No pude cambiar «Ayudar a mejorar Flow». No se generó nada.')
  await page.keyboard.press('Escape')
}

/**
 * Lo que le queda a la cuenta, del menú que abre su botón arriba a la derecha («Detalles de la cuenta»), en la página que
 * esté (el inicio o un proyecto). Son hasta dos renglones, cada uno con su icono: los créditos de Google Flow
 * (`movie_filter_auto`) y los de IA (la ficha, una imagen `credit-token-img`), que solo sale en la cuenta que los tiene.
 * Se leen los dos, y `saldoDe` los suma: con solo el primero, una cuenta con más que los 50 de cada día parecía tener
 * 50, y una de pago sin créditos de Flow (solo la ficha) no se leía. `null` si no lo dice.
 */
export async function leerSaldo(page: Page): Promise<Saldo | null> {
  await page.locator('.header-user-button').first().click({ timeout: 15_000 })
  const suyo = page.locator('mat-icon:text-is("movie_filter_auto"), img.credit-token-img').first()
  if (!(await suyo.waitFor({ timeout: 10_000 }).then(() => true, () => false))) {
    await page.keyboard.press('Escape').catch(() => {})
    return null
  }
  const texto = await suyo.evaluate((d) => {
    // Los iconos del mismo menú, y de cada uno su renglón: sube hasta dar con el número.
    const menu = d.closest('[role=dialog]') ?? document.body
    const iconos = [...menu.querySelectorAll<HTMLElement>('mat-icon, img.credit-token-img')].filter((i) => i.tagName === 'IMG' || i.textContent?.trim() === 'movie_filter_auto')
    const renglones = new Set<HTMLElement>()
    for (const icono of iconos) {
      let e = icono
      for (let i = 0; i < 2 && e.parentElement && !/\d/.test(e.innerText); i++) e = e.parentElement
      renglones.add(e)
    }
    return [...renglones].map((e) => e.innerText).join('\n')
  })
  await page.keyboard.press('Escape').catch(() => {})
  return saldoDe(texto, Date.now())
}

/** El saldo sin generar nada: en el inicio de Flow. */
export async function saldoEnFlow(page: Page): Promise<Saldo | null> {
  await ir(page, URL_FLOW)
  return leerSaldo(page)
}

/** Entra al proyecto de Sloth en Flow; si no hay (o se borró), crea uno. Devuelve su dirección. */
async function entrar(page: Page, proyecto: string | undefined): Promise<string> {
  const caja = page.locator('.base-prompt-box [role=textbox]').first()
  if (proyecto) {
    await ir(page, proyecto)
    if (await caja.waitFor({ timeout: 15_000 }).then(() => true, () => false)) return proyecto
  }
  await ir(page, URL_FLOW)
  await icono(page, 'add').last().click({ timeout: 20_000 }).catch(() => {
    throw new Error('Flow no dejó crear un proyecto. Si es la primera vez, ábrelo una vez con esta cuenta (Opciones → Google Flow → Abrir Flow) y acepta su aviso.')
  })
  await page.waitForURL(/\/project\//, { timeout: 30_000 })
  await caja.waitFor({ timeout: 30_000 })
  // El recorrido de bienvenida del primer proyecto.
  await page.keyboard.press('Escape').catch(() => {})
  return page.url().split('?')[0]
}

/**
 * Mueve la barra de la duración con las flechas hasta que diga `segundos`. Se lee lo que enseña («8 s»), no su valor: la
 * barra va de 0 a 7 y no dice qué duración es cada paso.
 */
async function ponerSegundos(page: Page, segundos: number) {
  const barra = page.getByRole('slider').first()
  const dice = () =>
    barra.evaluate((d) => {
      let e = d as HTMLElement
      while (e.parentElement && !/\d+\s*s\b/.test(e.innerText)) e = e.parentElement
      return Number(e.innerText.match(/(\d+)\s*s\b/)?.[1] ?? NaN)
    })
  await barra.focus({ timeout: 5000 })
  // De un extremo al otro son 12 pasos (de 3 a 15 s), más la lectura del final.
  for (let i = 0; i <= SEGUNDOS_OMNI.max - SEGUNDOS_OMNI.min + 1; i++) {
    const ahora = await dice()
    if (ahora === segundos) return
    if (Number.isNaN(ahora)) break
    await page.keyboard.press(ahora < segundos ? 'ArrowRight' : 'ArrowLeft')
    await page.waitForTimeout(150)
  }
  throw new Error(`No pude poner el video en ${segundos} s en Flow${segundos > SEGUNDOS_OMNI.gratis ? ` (más de ${SEGUNDOS_OMNI.gratis} s pide una cuenta de pago)` : ''}. No se generó nada.`)
}

/**
 * Elige `modelo` en el menú de modelos ya abierto. Si Flow ya no lo tiene (el 5 de diciembre de 2026 quita Veo 3.1 Fast,
 * Quality y Omni 1.1) o esta cuenta no lo ve, falla con `SinModelo` diciendo cuáles hay: si no, el clic vencía, parecía
 * la red y se reintentaba en vano.
 */
export async function elegirModelo(page: Page, modelo: string) {
  const opciones = page.getByRole('menuitem')
  await opciones.first().waitFor({ timeout: 10_000 })
  const suya = opciones.filter({ hasText: modelo }).first()
  if (await suya.count()) return suya.click({ timeout: 10_000 })
  // Cada opción es su nombre y, debajo, un aviso («Dejará de estar disponible…»); el 🍌 de Nano Banana va antes.
  const hay = (await opciones.allInnerTexts()).map((t) => t.trim().split('\n')[0].replace(/^[^\p{L}\p{N}]+/u, '').trim())
  await page.keyboard.press('Escape')
  throw new SinModelo(`Flow ya no tiene ${modelo}. Hoy tiene: ${hay.join(', ')}. No se generó nada.`)
}

/** El botón que abre el menú de proporciones de una imagen: lleva la misma flecha que el de los modelos. */
const MENU_FORMATO = 'flow-aspect-ratio-menu button, button.aspect-ratio-menu-trigger'
/** El botón que abre el menú de modelos: el de la flecha que no es el de las proporciones, que en Imagen va antes. */
export const botonModelos = (page: Page) => page.locator(`button:has(mat-icon:text-is("arrow_drop_down")):not(${MENU_FORMATO})`).first()

/**
 * Elige la proporción en el panel ya abierto, en lo que la página enseñe. En Vídeo son botones con su icono. En Imagen,
 * desde el 4 de diciembre de 2026, es un menú con 14 proporciones («9:16 Historias», «1:1 Perfil»…) y el botón del icono
 * ya no está: su clic vencía, parecía la red y cada imagen se reintentaba varios minutos sin salir. Cada opción lleva su
 * proporción en números, igual en todos los idiomas. Si no está la pedida, falla diciendo cuáles hay.
 */
export async function elegirFormato(page: Page, tipo: PedidoFlow['tipo'], formato: string) {
  const boton = page.locator(`[role=radio]:has(mat-icon:text-is("${(tipo === 'video' ? FORMATOS_VIDEO : FORMATOS_IMAGEN)[formato]}"))`)
  const menu = page.locator(MENU_FORMATO).first()
  await boton.or(menu).first().waitFor({ timeout: 10_000 })
  if (!(await menu.count())) return boton.click({ timeout: 10_000 })
  // «1:1» no es «21:1» ni «1:16»: la proporción entera.
  const suya = new RegExp(`(?<![\\d:])${formato}(?![\\d:])`)
  const puesta = () => menu.innerText().then((t) => suya.test(t), () => false)
  if (await puesta()) return
  await menu.click({ timeout: 10_000 })
  const opciones = page.getByRole('menuitemradio')
  await opciones.first().waitFor({ timeout: 10_000 })
  const opcion = opciones.filter({ hasText: suya }).first()
  if (!(await opcion.count())) {
    const hay = (await opciones.allInnerTexts()).map((t) => t.match(/\d+:\d+/)?.[0]).filter(Boolean)
    await page.keyboard.press('Escape')
    throw new Error(`Flow ya no hace ${tipo === 'video' ? 'videos' : 'imágenes'} en ${formato}. Hoy tiene: ${hay.join(', ')}. No se generó nada.`)
  }
  await opcion.click({ timeout: 10_000 })
  // Al elegir, el menú se cierra y su botón dice lo elegido: si no lo dice, no se genera en otra proporción.
  for (let i = 0; i < 20 && !(await puesta()); i++) await page.waitForTimeout(250)
  if (!(await puesta())) throw new Error(`No pude poner la proporción ${formato} en Flow. No se generó nada.`)
}

/** Elige en el panel del compositor lo pedido y devuelve lo que cuesta. Cierra el panel. */
async function elegir(page: Page, p: PedidoFlow): Promise<number> {
  // El botón que lo abre enseña el icono de la proporción puesta, que con las nuevas de Imagen puede no ser `crop_`.
  await page.locator('.base-prompt-box button.settings-trigger-button, .base-prompt-box button:has(mat-icon:text-matches("^crop_"))').first().click({ timeout: 15_000 })
  const radio = (icon: string) => page.locator(`[role=radio]:has(mat-icon:text-is("${icon}"))`)
  await radio(p.tipo === 'video' ? 'videocam' : 'image').click({ timeout: 10_000 })
  // Fotogramas o Ingredientes: sin elegirlo, queda el de la última vez.
  if (p.tipo === 'video') await radio(p.cuadros?.length ? 'crop_free' : 'chrome_extension').click({ timeout: 10_000 })
  await page.getByRole('radio', { name: 'x1', exact: true }).click({ timeout: 10_000 })
  await botonModelos(page).click({ timeout: 10_000 })
  await elegirModelo(page, p.modelo)
  // Después del modelo: las proporciones que hay son las de ese modelo.
  await elegirFormato(page, p.tipo, p.formato)
  // Omni enseña además la resolución (sin elegirla, 360p) y la duración, una barra de 3 a 15 s (hasta 10 en una cuenta
  // gratis): se eligen siempre, y sin pedir otra, 8 s como Veo.
  if (p.resolucion) {
    await page.getByRole('radio', { name: p.resolucion, exact: true }).click({ timeout: 10_000 })
    await ponerSegundos(page, p.segundos ?? SEGUNDOS_OMNI.porDefecto)
  }
  return leerCosto(page)
}

async function leerCosto(page: Page) {
  // El costo se rehace tras elegir: se lee cuando dos lecturas seguidas coinciden.
  const panel = () =>
    page.locator('[role=radio]').first().evaluate((d, palabra) => {
      let e = d as HTMLElement
      while (e.parentElement && !new RegExp(palabra, 'i').test(e.innerText)) e = e.parentElement
      return e.innerText
    }, PALABRA_CREDITOS.source)
  let estable = false
  let costo = creditosDe(await panel())
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(500)
    const otro = creditosDe(await panel())
    if (i && otro !== null && otro === costo) { estable = true; break }
    costo = otro
  }
  await page.keyboard.press('Escape')
  await page.waitForTimeout(500)
  if (!estable || costo === null) throw new Error('Flow no confirmó un precio estable. No se generó nada.')
  return costo
}

const fotos = (page: Page) => page.locator('.base-prompt-box .prompt-top-row img')

/**
 * Las peticiones que la página tiene en vuelo y que mandan algo (no `GET`): mientras haya alguna, una subida avanza.
 * `quieta` dice cuánto lleva sin ninguna; así se distingue una conexión lenta (sigue mandando) de una caída (ya no manda).
 */
export function mirarEnvios(page: Page) {
  const enVuelo = new Set<unknown>()
  let ultima = Date.now()
  const empieza = (r: Request) => {
    if (r.method() === 'GET' || !['fetch', 'xhr'].includes(r.resourceType())) return
    enVuelo.add(r)
    ultima = Date.now()
  }
  const acaba = (r: Request) => {
    if (enVuelo.delete(r)) ultima = Date.now()
  }
  page.on('request', empieza)
  page.on('requestfinished', acaba)
  page.on('requestfailed', acaba)
  return {
    quieta: () => (enVuelo.size ? 0 : Date.now() - ultima),
    soltar: () => {
      page.off('request', empieza)
      page.off('requestfinished', acaba)
      page.off('requestfailed', acaba)
    }
  }
}

/**
 * Sube una imagen en el panel que abre `hueco` (el + de las referencias o un hueco de fotograma) y la elige. Va con un
 * nombre propio, para reconocerla en la lista, y al subir Flow puede pedir aceptar «Derechos para usar esta imagen»: eso
 * lo declaró el usuario en Sloth (`server/flow/index.ts`), y por eso aquí se acepta. `false` si no subió.
 */
async function subir(page: Page, hueco: Locator, ruta: string): Promise<boolean> {
  // Desde antes de poner el archivo: la subida sale al ponerlo, y una petición que ya iba en camino no contaría.
  const envios = mirarEnvios(page)
  const ext = extname(ruta).toLowerCase()
  const bytes = readFileSync(ruta)
  const nombre = 'sloth-' + createHash('sha256').update(page.url().split('?')[0]).update(bytes).digest('hex').slice(0, 24) + ext
  // El panel suele ser un `.cdk-overlay-pane`, pero Flow lo ha cambiado de contenedor: si ahí no aparece, valen el
  // último botón de subir y la lista de toda la página (el nombre del archivo es único).
  let item = page.locator('[role=option]').filter({ hasText: nombre })
  let visto = false
  try {
    await hueco.click({ timeout: 10_000 })
    const flotante = page.locator('.cdk-overlay-pane').filter({ has: page.locator('mat-icon:text-is("upload")') }).last()
    const panel = (await flotante.waitFor({ timeout: 5000 }).then(() => true, () => false)) ? flotante : page.locator('body')
    item = panel.locator('[role=option]').filter({ hasText: nombre })
    // Solo reutilizar una coincidencia única en el selector del proyecto actual.
    if (await item.first().isVisible() && await item.count() === 1 && !await item.locator('[role=progressbar]').count()) {
      await item.click({ timeout: 5000 })
      return true
    }
    const [selector] = await Promise.all([page.waitForEvent('filechooser', { timeout: 15_000 }), panel.locator('button:has(mat-icon:text-is("upload"))').last().click({ timeout: 10_000 })])
    await selector.setFiles({ name: nombre, mimeType: ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg', buffer: bytes })
    const derechos = page.locator('mat-dialog-container').filter({ hasText: /derechos para usar|rights to use|derechos de (?:la|esta) imagen/i })
    await derechos.getByRole('button', { name: /acept|confirm|agree|continue|continuar|entiendo|understand/i }).last().click({ timeout: 3000 }).catch(() => {})
    // Elegirla mientras sube la deja marcada sin entrar al compositor. Subiendo, su renglón lleva una rueda (antes, una
    // miniatura suya); al acabar, un icono: la miniatura de Flow ya no llega hasta recargar la lista (18 de noviembre de
    // 2026), y esperarla dejó a todos sin referencias ni fotogramas. Con mala conexión una imagen tarda más de un minuto
    // en subir: se espera mientras la página siga mandando datos, hasta `SUBIDA_MAXIMA`. Si la rueda no se va (deja de
    // mandar `SUBIDA_QUIETA`, o Flow cambió su lista), se elige igual: quien llama mira si entró al compositor, y si no
    // entró, es la red (`SinConexion`).
    const yaSubio = item.filter({ hasNot: page.locator('[role=progressbar], img:not([src^="https://"])') }).first()
    const desde = Date.now()
    while (!(await yaSubio.count())) {
      const hay = (await item.count()) > 0
      // Estaba en la lista y ya no: Flow la quitó (abajo se dice por qué).
      if (visto && !hay) break
      visto ||= hay
      if (envios.quieta() > SUBIDA_QUIETA || Date.now() - desde > SUBIDA_MAXIMA) break
      await page.waitForTimeout(1000)
    }
  } finally {
    envios.soltar()
  }
  // La imagen que Flow no acepta (piel o pose sugerente, una cara conocida, un menor) sale en la lista mientras sube y
  // desaparece al acabar, con un aviso que dura poco: se lee ya, y se dice eso en vez de esperar un clic imposible.
  if (visto) {
    await page.waitForTimeout(1500)
    if (!(await item.first().isVisible().catch(() => false))) {
      const aviso = await avisos(page)
    throw new Error(`Google Flow no aceptó la foto: la subió y la quitó de su lista${aviso || ', sin decir por qué. Suele pasar con fotos con mucha piel o una pose sugerente, con caras conocidas y con menores'}. Cambia la foto por otra y pulsa Reintentar. No se generó ni se gastó nada.`)
    }
  }
  return item.first().click({ timeout: 10_000 }).then(() => true, () => false)
}

/** Pone las referencias en el compositor («Ingredientes»), tras quitar las que hubiera. */
async function adjuntar(page: Page, rutas: string[]) {
  for (let i = await fotos(page).count(); i > 0; i--) {
    await page.locator('.base-prompt-box button:has(mat-icon:text-is("cancel"))').first().click({ timeout: 5000 })
    await page.waitForTimeout(300)
  }
  const mas = page.locator('.base-prompt-box button:has(mat-icon:text-is("add"))')
  for (const [i, ruta] of rutas.entries()) {
    // Pasadas las 3 de Veo, si el + ya no está es que el modelo no toma más: no es la red, y reintentar no lo arregla.
    if (i >= 3 && !(await mas.count())) throw new Error(`Flow no deja poner más de ${i} referencias con este modelo. No se generó nada.`)
    const subida = await subir(page, mas.first(), ruta)
    if (!subida || !(await fotos(page).nth(i).waitFor({ timeout: 30_000 }).then(() => true, () => false))) throw new SinConexion(`Flow no tomó la referencia ${ruta}${await avisos(page)}. No se gastó nada.`)
  }
}

/**
 * Pone el primer fotograma y, si hay, el último («Fotogramas»). Sus huecos son dos botones vacíos («Iniciar» y
 * «Finalizar», en el idioma de la cuenta): el primero vacío es siempre el que toca, y al llenarse deja de estar vacío.
 */
async function ponerCuadros(page: Page, rutas: string[]) {
  const vacios = page.locator('.base-prompt-box button.empty-chip')
  if ((await vacios.count()) !== 2) throw new Error('Flow no enseñó los huecos de los fotogramas. No se generó nada.')
  for (const [i, ruta] of rutas.entries()) {
    const subida = await subir(page, vacios.first(), ruta)
    const puesta = subida && (await page.waitForFunction((n) => document.querySelectorAll('.base-prompt-box button.empty-chip').length === n, 1 - i, { timeout: 30_000 }).then(() => true, () => false))
    if (!puesta) throw new SinConexion(`Flow no tomó el ${i ? 'último' : 'primer'} fotograma, ${ruta}${await avisos(page)}. No se gastó nada.`)
  }
}

const firmaDe = (tarjeta: Locator) => tarjeta.evaluate((d) => `${(d as HTMLElement).innerText} ${d.querySelector('img')?.src ?? ''}`).catch(() => '')
/** Solo el texto: tras recargar, la miniatura de la misma tarjeta vuelve con otra dirección. */
const textoDe = (tarjeta: Locator) => tarjeta.evaluate((d) => (d as HTMLElement).innerText).catch(() => '')

/**
 * Espera a que salga la tarjeta del pedido (cambia la primera del proyecto). Mientras la página siga mandando algo, el
 * pedido aún va de camino, así que no se da por perdido hasta `APARECE_MAXIMO`. `false` si no salió. `pedir` lo manda:
 * se mira la red desde antes, porque el pedido sale al pulsar la flecha y una petición que ya iba en camino no contaría.
 */
async function aparece(page: Page, tarjeta: Locator, antes: string, pedir: () => Promise<void>): Promise<boolean> {
  const envios = mirarEnvios(page)
  try {
    await pedir()
    const desde = Date.now()
    while ((await firmaDe(tarjeta)) === antes) {
      await pasoDePagina(page, 'Esperando la tarjeta')
      const pasado = Date.now() - desde
      if (pasado > APARECE_MAXIMO || (pasado > APARECE && envios.quieta() > APARECE)) return false
      await page.waitForTimeout(1000)
    }
    return true
  } finally {
    envios.soltar()
  }
}

/**
 * La tarjeta no salió: se recarga el proyecto y se mira si el pedido está y, en un video, si bajó el saldo. Vuelve si
 * empezó (y entonces se espera como siempre). Si no, dice por qué sin culpar a la cuenta de lo que fue la red:
 * - Flow dijo algo (un aviso): `SinEmpezar` con él, como antes.
 * - Un video que cobró sin tarjeta: `Rechazado` con lo gastado (no se pide otra vez).
 * - Sin aviso, sin cobrar y con créditos: la red (`SinConexion`), que se reintenta en la misma cuenta sin castigarla.
 * - Sin créditos para lo que cuesta: `SinEmpezar`, y la cuenta descansa hasta que se renueven.
 * - Un video del que no se pudo leer el saldo: no se sabe si gastó, así que falla sin pasarlo a otra cuenta.
 */
async function comprobarSiEmpezo(page: Page, tarjeta: Locator, p: PedidoFlow, antesTexto: string, saldoAntes: Saldo | null, creditos: number): Promise<void> {
  const aviso = await avisos(page)
  if (aviso) throw new SinEmpezar(`Flow no empezó a generar${aviso}.`, aviso)
  // Un video ya pedido que no se pudo comprobar (la página no recargó o se fue la sesión) no pasa a otra cuenta: pudo cobrarse.
  await ir(page, page.url()).catch((e: unknown) => {
    if (p.tipo === 'video') throw new Error(`Flow no enseñó el video y no pude recargar el proyecto para ver si lo cobró (${primeraLinea(e)}). No lo pidas otra vez sin decírselo al usuario.`)
    throw esDeRed(e) ? new SinConexion(`La tarjeta de la imagen no salió y Flow no recargó (${primeraLinea(e)}). No se gastó nada.`) : e
  })
  await tarjeta.waitFor({ timeout: 20_000 }).catch(() => {})
  const ahora = await textoDe(tarjeta)
  if (ahora && ahora !== antesTexto) return
  if (p.tipo === 'imagen') throw new SinConexion('La tarjeta de la imagen no salió en Flow (la conexión no dio). No se gastó nada.')
  const despues = await leerSaldo(page).catch(() => null)
  const gasto = gastoDeRechazo(saldoAntes, despues)
  if (gasto) throw new Rechazado(`Flow cobró ${gasto} créditos pero no enseña el video.`, '', gasto, despues)
  if (gasto === 0 && despues && despues.creditos < creditos) throw new SinEmpezar(`Flow no empezó a generar: le quedan ${despues.creditos} créditos y cuesta ${creditos}.`, 'sin créditos')
  if (gasto === 0) throw new Error('Flow no mostró la tarjeta. El saldo no cambió todavía. Revisa el proyecto antes de repetir.')
  throw new Error('Flow no enseñó el video y no pude leer el saldo para saber si lo cobró. No lo pidas otra vez sin decírselo al usuario.')
}

/**
 * Espera a que acabe la tarjeta del pedido: mientras va enseña su % y, al acabar, su imagen o su botón de reproducir.
 * Sin % un rato (`SIN_AVANCE`), puede ser que la página dejó de refrescarse con mala conexión: se recarga y se mira otra
 * vez. Solo si tras recargar tampoco avanza, Flow lo rechazó y deja la tarjeta con su motivo. Una tarjeta fallida
 * («No se ha podido generar») no vuelve al recargar: si la primera es otra vez `antesTexto`, la de antes del pedido, se
 * rechaza con lo que decía, y no se baja la de otro pedido como si fuera esta.
 */
export async function esperar(page: Page, tarjeta: Locator, tipo: PedidoFlow['tipo'], antesTexto: string) {
  const fin = Date.now() + TERMINA
  let sinAvance = Date.now()
  let recargada = false
  const rechazo = (texto: string) => {
    const aviso = texto.replace(/\s+/g, ' ').trim().slice(0, 200)
    return new Rechazado(`Flow no lo generó: ${aviso}`, aviso)
  }
  while (Date.now() < fin) {
    await pasoDePagina(page, 'Esperando el resultado')
    const e = await tarjeta
      .evaluate((d, video) => {
        const texto = (d as HTMLElement).innerText
        const img = d.querySelector('img')
        // La que aún genera (`flow-pending-tile`) también trae `play_circle`: sin esto se bajaba antes de acabar.
        const pendiente = !!d.querySelector('flow-pending-tile')
        const videoListo = /play_(?:arrow|circle)\w*/.test(texto) || !!d.querySelector('flow-video-tile .download-button, flow-video-tile video')
        // Flow ya muestra una imagen borrosa mientras termina. También puede tener naturalWidth.
        const imagenLista = !!img?.complete && img.naturalWidth > 0 && !img.src.startsWith('data:')
        const avanza = /\d+\s*%/.test(texto)
        return { avanza, lista: !pendiente && !avanza && (video ? videoListo : imagenLista), texto }
      }, tipo === 'video')
      .catch(() => ({ avanza: false, lista: false, texto: '' }))
    if (e.lista) return
    if (e.avanza) {
      sinAvance = Date.now()
      recargada = false
    } else if (Date.now() - sinAvance > SIN_AVANCE) {
      // Sin % un rato: puede ser la conexión (la página dejó de refrescarse). Se recarga una vez y se vuelve a mirar;
      // solo si tras recargar sigue sin avanzar, Flow lo rechazó.
      if (!recargada) {
        await ir(page, page.url()).catch(() => {})
        await tarjeta.waitFor({ timeout: 20_000 }).catch(() => {})
        if (antesTexto && (await textoDe(tarjeta)) === antesTexto) throw rechazo(e.texto)
        recargada = true
        sinAvance = Date.now()
        continue
      }
      throw rechazo(e.texto)
    }
    await page.waitForTimeout(2000)
  }
  throw new Error(`Flow no acabó en ${TERMINA / 60_000} minutos.`)
}

/** Lo que tiene a mano quien pide la descarga (`recibir`): cambiar el plazo, fallar antes y saber si ya llegó. */
interface Recibo {
  plazo(quieta: number, maxima: number): void
  fallar(e: Error): void
  llego(): boolean
  alAcabar(fn: () => void): void
}

/**
 * Recibe la descarga que dispara `pedir`, a `carpeta`. Devuelve la ruta.
 *
 * Desde diciembre de 2026 Flow trae el archivo a la página y lo da como `blob:`: la descarga que Sloth le pedía a Edge por
 * CDP (`Browser.setDownloadBehavior`) salía cancelada al momento, con lo generado ya pagado (comprobado el 12 de
 * diciembre, en imágenes y videos). Se recibe con la descarga de Playwright, que sí lo baja entero.
 *
 * Lo lento con mala conexión es que la página traiga el archivo, antes de la descarga: un tope fijo cortaba lo ya pagado.
 * Mientras sigan llegando bytes a la página se espera, hasta `BAJADA_MAXIMA`; solo falla si pasan `BAJADA_QUIETA` sin
 * recibir nada. `pedir` puede cambiar ese plazo (`plazo`): la de 1080p espera a que Flow la suba.
 */
async function recibir(page: Page, carpeta: string, pedir: (r: Recibo) => Promise<void>): Promise<string> {
  mkdirSync(carpeta, { recursive: true })
  const cdp = await page.context().newCDPSession(page)
  let reloj: NodeJS.Timeout | undefined
  let soltar = () => {}
  let llego = false
  const alAcabar: (() => void)[] = []
  let quieta = BAJADA_QUIETA
  let tope = Date.now() + BAJADA_MAXIMA
  let maxima = BAJADA_MAXIMA
  let fallar: (e: Error) => void = () => {}
  let vigilar = () => {}
  try {
    const descarga = new Promise<Download>((ok, mal) => {
      fallar = mal
      vigilar = () => {
        clearTimeout(reloj)
        const falta = tope - Date.now()
        reloj = setTimeout(() => mal(new Error(falta <= quieta ? `Lo generado no bajó en ${maxima / 60_000} minutos.` : `Lo generado dejó de bajar (${quieta / 1000} s sin llegar nada).`)), Math.max(0, Math.min(quieta, falta))).unref()
      }
      vigilar()
      cdp.on('Network.dataReceived', vigilar)
      const recibida = (d: Download) => {
        llego = true
        ok(d)
      }
      page.once('download', recibida)
      soltar = () => page.off('download', recibida)
    })
    // Si `pedir` falla, la descarga ya no llega: que su rechazo no quede suelto.
    descarga.catch(() => {})
    await cdp.send('Network.enable').catch(() => {})
    await pedir({
      plazo: (q, m) => {
        quieta = q
        maxima = m
        tope = Date.now() + m
        vigilar()
      },
      fallar: (e) => fallar(e),
      llego: () => llego,
      alAcabar: (fn) => void alAcabar.push(fn)
    })
    const d = await descarga
    const ruta = join(carpeta, basename(d.suggestedFilename()) || 'descarga')
    await d.saveAs(ruta)
    const fallo = await d.failure()
    if (fallo) throw new Error(`Edge no bajó lo generado (${fallo}).`)
    return ruta
  } finally {
    clearTimeout(reloj)
    for (const fn of alAcabar) fn()
    soltar()
    await cdp.detach().catch(() => {})
  }
}

/** Abre el menú de la tarjeta (clic derecho). */
async function abrirMenu(page: Page, tarjeta: Locator) {
  // En ventana angosta, el clic derecho abre `flow-mobile-long-press-menu`, que no se cierra con Escape: si quedó de un intento anterior, tapa la tarjeta.
  const fondo = page.locator('flow-mobile-long-press-menu .backdrop')
  if (typeof fondo?.count === 'function' && (await fondo.count().catch(() => 0))) await fondo.first().click({ force: true, timeout: 2000 }).catch(() => {})
  await tarjeta.click({ button: 'right', timeout: 15_000 })
}

/** Baja lo de la tarjeta, con la opción de su menú, a `carpeta`, como sale de Flow (un video, en 720p). Devuelve la ruta. */
export async function bajar(page: Page, tarjeta: Locator, carpeta: string): Promise<string> {
  return recibir(page, carpeta, async () => {
    await abrirMenu(page, tarjeta)
    await (await hallar(page, DESCARGAR, 10_000)).click({ timeout: 10_000 })
  })
}

/** Lo que es una opción de un menú de Flow: el de la tarjeta, su submenú de descarga o el de la vista angosta. */
const OPCIONES_MENU = '[role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=option], .mat-mdc-menu-item, flow-mobile-long-press-menu button'

/**
 * El índice, entre `OPCIONES_MENU`, de la opción visible de esa calidad (`opcionDeCalidad`), esperándola hasta `espera`
 * ms; -1 si no salió o si antes pasó `parar` (ya llegó la descarga).
 */
async function opcionVisible(page: Page, calidad: CalidadClip, espera: number, parar = () => false): Promise<number> {
  const fin = Date.now() + espera
  for (;;) {
    const textos = await page
      .locator(OPCIONES_MENU)
      .evaluateAll((els) => els.map((e) => {
        const r = e.getBoundingClientRect()
        return r.width > 0 && r.height > 0 ? (e as HTMLElement).innerText : ''
      }))
      .catch(() => [] as string[])
    const i = opcionDeCalidad(textos, calidad)
    if (i >= 0 || parar() || Date.now() >= fin) return i
    await page.waitForTimeout(250)
  }
}

/** Lo que dice Flow cuando no pudo subirlo a 1080p («Upscaling failed», «No se pudo mejorar»), en su aviso de abajo. */
const ESCALA_FALLIDA = /fail|fall[oó]|no se (?:pudo|ha podido)|could not|couldn.t|error/i

/** No hubo 1080p: ni la opción ni la de 720p en su lugar. Se baja como siempre (`bajar`). */
class Sin1080 extends Error {}

/**
 * Baja el video en 1080p: en el menú de la tarjeta, «Descargar» abre sus calidades (al pasar por encima o al pulsarlo) y
 * se elige la de 1080p, que Flow sube en sus servidores antes de darla (`ESCALA_MAXIMA`). Si la cuenta no la tiene (Flow
 * la da solo con un plan de pago), se queda con la de 720p de ese mismo menú, o con lo que bajó el clic si «Descargar» no
 * tenía calidades, y lo dice en `nota`.
 */
async function bajarEn1080(page: Page, tarjeta: Locator, carpeta: string): Promise<{ ruta: string; nota?: string }> {
  let nota: string | undefined
  const ruta = await recibir(page, carpeta, async (r) => {
    await abrirMenu(page, tarjeta)
    const descargar = await hallar(page, DESCARGAR, 10_000)
    await descargar.hover({ timeout: 5000 }).catch(() => {})
    let i = await opcionVisible(page, '1080p', MENU_CALIDAD)
    if (i < 0) {
      await descargar.click({ timeout: 10_000 })
      i = await opcionVisible(page, '1080p', MENU_CALIDAD, r.llego)
      if (i < 0 && r.llego()) {
        nota = 'Flow no ofreció 1080p en su menú de descarga y bajó la de siempre.'
        return
      }
    }
    if (i < 0) {
      const j = await opcionVisible(page, '720p', 1000)
      if (j < 0) throw new Sin1080('Flow no enseñó la opción de 1080p al bajarlo.')
      nota = 'Flow no ofrece 1080p a esta cuenta (la da con un plan de pago de Google, AI Pro o Ultra).'
      await page.locator(OPCIONES_MENU).nth(j).click({ timeout: 10_000 })
      return
    }
    await page.locator(OPCIONES_MENU).nth(i).click({ timeout: 10_000 })
    // Desde aquí Flow lo sube a 1080p: no llegan bytes un rato, y si falla lo dice en un aviso.
    r.plazo(ESCALA_MAXIMA, ESCALA_MAXIMA)
    const aviso = setInterval(() => {
      void page
        .locator('mat-snack-bar-container, [role=alert]')
        .evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText).join(' '))
        .then((texto) => {
          if (ESCALA_FALLIDA.test(texto)) r.fallar(new Sin1080(`Flow no pudo subirlo a 1080p: ${texto.replace(/\s+/g, ' ').trim().slice(0, 160)}`))
        }, () => {})
    }, 2000)
    aviso.unref?.()
    r.alAcabar(() => clearInterval(aviso))
  })
  return { ruta, nota }
}

/**
 * Baja el video de la tarjeta en la `calidad` pedida. En 1080p, si Flow no la da (la cuenta no tiene el plan, la página
 * cambió, falló al subirla o tardó más de `ESCALA_MAXIMA`), baja la de 720p y lo dice en `nota`: el video no se rompe por
 * eso. `calidad` vuelve en 720p si la de 1080p ya falló, para que los reintentos de `bajarLoHecho` no la esperen otra vez.
 */
export async function bajarClip(page: Page, tarjeta: Locator, carpeta: string, pedida: { calidad: CalidadClip }): Promise<{ ruta: string; nota?: string }> {
  if (pedida.calidad !== '1080p') return { ruta: await bajar(page, tarjeta, carpeta) }
  try {
    return await bajarEn1080(page, tarjeta, carpeta)
  } catch (e) {
    pedida.calidad = '720p'
    const por = primeraLinea(e).replace(/\.$/, '')
    await page.keyboard.press('Escape').catch(() => {})
    const ruta = await bajar(page, tarjeta, carpeta)
    return { ruta, nota: `${e instanceof Sin1080 ? por : `No bajó en 1080p (${por})`}.` }
  }
}

/**
 * La opción de bajar del menú de la tarjeta (clic derecho). Respaldos: el botón de descarga propio de la tarjeta de video
 * (`flow-video-tile`) y la opción por su nombre. Bajar no gasta: si nada de eso está, Haiku la busca (`server/curar.ts`).
 */
const DESCARGAR: PasoCurable = {
  servicio: 'flow',
  paso: 'descargar',
  describe: 'la opción o el botón que descarga la imagen o el video generado (en el menú que abre el clic derecho sobre la tarjeta)',
  formas: [
    { como: 'menuitem con el icono download', buscar: (r) => r.getByRole('menuitem').filter({ has: r.locator('mat-icon:text-is("download")') }) },
    por.css('flow-video-tile .download-button'),
    por.rol('menuitem', /^(descargar|download)/i),
    por.css('[role=menuitem]:has(.google-symbols:text-is("download"), .material-symbols-outlined:text-is("download"))')
  ],
  ia: true
}

/** Un fallo de la red o una página que tardó, no algo que Flow dijo: antes de pedir nada, se puede reintentar. */
const esDeRed = (e: unknown) => e instanceof Error && (e.name === 'TimeoutError' || /net::ERR_|Timeout \d+ms exceeded/i.test(e.message))
const primeraLinea = (e: unknown) => String(e instanceof Error ? e.message : e).split('\n')[0]

/**
 * Deja el compositor listo para generar, sin generar: entra al proyecto, elige lo pedido, comprueba el costo y pone las
 * imágenes. Devuelve lo que costará.
 */
export async function prepararEnFlow(page: Page, proyecto: string | undefined, p: PedidoFlow, alEntrar: (proyecto: string) => void): Promise<number> {
  alEntrar(await entrar(page, proyecto))
  const creditos = await elegir(page, p)
  if (creditos > p.tope) throw new Error(`Cuesta ${creditos} créditos y el tope es ${p.tope}. No se generó nada.`)
  if (p.cuadros?.length) await ponerCuadros(page, p.cuadros)
  else await adjuntar(page, p.referencias ?? [])
  return creditos
}

/** Un paso del diagnóstico de una cuenta: si salió y qué se vio (o por qué no). */
export interface PasoDiagnostico {
  paso: string
  ok: boolean
  detalle?: string
}

/**
 * El diagnóstico de una cuenta sin generar nada (#33): la sesión y el saldo, el proyecto y su editor, los avisos que
 * tapan la página, el modo (texto o fotogramas), el modelo, la proporción, el costo y que esté el botón de generar,
 * que NUNCA se pulsa. Cada paso dice si salió; tras uno que impide seguir (sin sesión, sin editor), para.
 */
export async function diagnosticarEnFlow(page: Page, proyecto: string | undefined, p: Omit<PedidoFlow, 'tope' | 'referencias'>, alEntrar: (proyecto: string) => void): Promise<PasoDiagnostico[]> {
  const pasos: PasoDiagnostico[] = []
  const paso = async (nombre: string, fn: () => Promise<string>) => {
    try {
      pasos.push({ paso: nombre, ok: true, detalle: await fn() })
      return true
    } catch (e) {
      const texto = String(e instanceof Error ? e.message : e)
      pasos.push({ paso: nombre, ok: false, detalle: `${primeraLinea(e)}${/waiting for/.test(texto) ? ` (${texto.match(/waiting for (.*)$/m)?.[1]})` : ''}` })
      return false
    }
  }
  const fotogramas = p.tipo === 'video' && !!p.cuadros?.length
  if (!(await paso('sesión y saldo', async () => {
    const s = await saldoEnFlow(page)
    return s ? `${s.creditos} créditos` : 'no se pudo leer el saldo'
  }))) return pasos
  if (!(await paso('proyecto y editor', async () => {
    const url = await entrar(page, proyecto)
    alEntrar(url)
    return url
  }))) return pasos
  await paso('avisos encima', async () => {
    const n = await page.locator('mat-dialog-container').count()
    if (n) throw new Error(`Hay ${n} aviso(s) de Flow tapando la página.`)
    return 'ninguno'
  })
  await paso(`${p.tipo === 'video' ? (fotogramas ? 'fotogramas' : 'texto a video') : 'imagen'}, ${p.modelo} en ${p.formato}, y su costo`, async () => `cuesta ${await elegir(page, { ...p, tope: Infinity })} créditos`)
  if (fotogramas) await paso('huecos de los fotogramas', async () => {
    const n = await page.locator('.base-prompt-box button.empty-chip').count()
    if (n !== 2) throw new Error(`Flow enseña ${n} huecos y se esperaban 2.`)
    return '2 huecos vacíos'
  })
  await paso('botón de generar (sin pulsarlo)', async () => {
    await icono(page, 'arrow_forward').last().waitFor({ state: 'attached', timeout: 10_000 })
    return 'está'
  })
  return pasos
}

/**
 * Genera lo pedido en el proyecto de Sloth y lo baja a `carpeta`. Si cuesta más que `tope`, no genera. Los pedidos van de
 * uno en uno: la tarjeta nueva es la primera del proyecto. `alEntrar` recibe el proyecto en cuanto se sabe, para no crear
 * otro si lo demás falla.
 *
 * Un video lee el saldo justo antes de pedirlo: si Flow lo rechaza, se lee otra vez y `Rechazado` dice si gastó. Así se
 * sabe si se puede pedir de nuevo sin pagarlo dos veces.
 */
/** `alAvanzar`: en qué paso va, para el estudio de Imágenes (`PASOS_IMAGEN`). */
export async function generarEnFlow(b: Browser, page: Page, proyecto: string | undefined, p: PedidoFlow, carpeta: string, alEntrar: (proyecto: string) => void, alAvanzar?: (paso: 'configurar' | 'generar' | 'descargar') => void): Promise<{ creditos: number; archivo: string; nota?: string }> {
  // El saldo, antes de entrar al proyecto: el menú de la cuenta no siempre se cierra con Escape, y abierto tapa el
  // compositor (el clic en la caja del prompt fallaba). Entrar al proyecto recarga la página y lo cierra.
  const saldoAntes = p.tipo === 'video' ? await saldoEnFlow(page).catch(() => null) : null
  await pasoDePagina(page, 'Configurando Flow')
  alAvanzar?.('configurar')
  // Hasta pulsar la flecha no se gasta nada. Si la página se atasca al prepararlo (un panel que no abre, una subida que
  // no arranca), se entra otra vez al proyecto, que la recarga, y se prepara de nuevo, una sola vez; si vuelve a fallar
  // así, o se corta la red, se puede reintentar (`SinConexion`).
  let suyo = proyecto
  const preparar = () => prepararEnFlow(page, suyo, p, (entro) => { suyo = entro; alEntrar(entro) })
  const creditos = await preparar()
    .catch((e: unknown) => { if (!agotado(e)) throw e; return preparar() })
    .catch((e: unknown) => {
      throw esDeRed(e) ? new SinConexion(`La conexión con Flow falló antes de pedirlo (${primeraLinea(e)}). No se gastó nada.`) : e
    })
  // Después de preparar: cada imagen subida también es una tarjeta del proyecto, y se queda en su «100 %» un momento
  // más. Se espera a que acabe: si cambia después, parecería la tarjeta del pedido.
  await page.waitForFunction(() => !/\d+\s*%/.test(document.querySelector<HTMLElement>('flow-tile-container')?.innerText ?? ''), null, { timeout: 15_000 }).catch(() => {})
  await pasoDePagina(page, 'Comprobando el precio y los adjuntos')
  await page.locator('.base-prompt-box button.settings-trigger-button, .base-prompt-box button:has(mat-icon:text-matches("^crop_"))').first().click({ timeout: 10_000 })
  const cantidad = page.getByRole('radio', { name: 'x1', exact: true })
  if (await cantidad.getAttribute('aria-checked') === 'false' || await leerCosto(page) !== creditos) throw new Error('Cambió la cantidad o el costo. No se generó nada.')
  if (p.cuadros?.length ? await page.locator('.base-prompt-box button.empty-chip').count() !== 2 - p.cuadros.length : await fotos(page).count() !== (p.referencias?.length ?? 0)) throw new Error('Cambiaron los adjuntos. No se generó nada.')
  const anteriores = (await tarjetas(page)).map((x) => x.clave).filter(Boolean)
  const tarjeta = page.locator('flow-tile-container').first()
  const hay = (await tarjeta.count()) > 0
  const antes = hay ? await firmaDe(tarjeta) : ''
  const antesTexto = hay ? await textoDe(tarjeta) : ''
  const salio = await aparece(page, tarjeta, antes, async () => {
    const editor = page.locator('.base-prompt-box [role=textbox]').first()
    const texto = p.prompt.trim().replace(/\s+/g, ' ')
    await editor.click({ timeout: 10_000 }).catch(atascado('escribir el texto'))
    await editor.press('ControlOrMeta+A')
    await page.keyboard.insertText(texto)
    await page.waitForTimeout(500)
    const escrito = await editor.evaluate((el) => (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement ? el.value : (el as HTMLElement).innerText).trim().replace(/\s+/g, ' '))
    if (escrito !== texto || page.url().split(/[?#]/)[0] !== suyo?.split(/[?#]/)[0]) throw new Error('Cambió el texto o el proyecto. No se generó nada.')
    p.reservar?.(creditos, anteriores)
    await icono(page, 'arrow_forward').last().click({ timeout: 10_000 })
    alAvanzar?.('generar')
  })
  try {
    // Si la tarjeta no sale, antes de darlo por no empezado se comprueba recargando: con mala conexión tarda, y darlo por
    // no empezado mandaba el mismo video a otra cuenta, que lo cobraba de nuevo.
    if (!salio) await comprobarSiEmpezo(page, tarjeta, p, antesTexto, saldoAntes, creditos)
    await esperar(page, tarjeta, p.tipo, antesTexto)
  } catch (e) {
    if (!(e instanceof Rechazado)) throw e
    if (p.tipo === 'imagen') throw new Rechazado(e.message, e.aviso, 0)
    // Si Flow devuelve los créditos, que alcance a verse: se espera un poco y se recarga.
    await page.waitForTimeout(5000)
    const despues = await ir(page, page.url())
      .then(() => leerSaldo(page))
      .catch(() => null)
    throw new Rechazado(e.message, e.aviso, gastoDeRechazo(saldoAntes, despues), despues)
  }
  await pasoDePagina(page, 'Identificando la creación')
  const referencia = { tipo: p.tipo, indicacion: firma(p.prompt), anteriores }
  let lista = await tarjetas(page)
  let hecha = recienCreada(referencia, lista)
  // La miniatura, el identificador y las tarjetas vecinas no siempre cambian al mismo tiempo.
  for (let intento = 0; !hecha && intento < 12; intento++) {
    await pasoDePagina(page, 'Identificando la creación')
    await page.waitForTimeout(1000)
    lista = await tarjetas(page)
    hecha = recienCreada(referencia, lista)
  }
  if (!hecha && (lista[0]?.clave || !lista[0]?.lista || !lista[0].textos.includes(referencia.indicacion))) throw new Error('No se distingue la creación. Usa Recuperar para elegirla sin pagar otra vez.')
  if (hecha) p.identificar?.(hecha.clave)
  alAvanzar?.('descargar')
  // Subirlo a 1080p cobra los segundos de más de 10: si con eso pasa del tope, se baja en 720p.
  const extra = p.tipo === 'video' && p.calidad === '1080p' ? creditosDe1080(p.segundos) : 0
  const pedida: { calidad: CalidadClip } = { calidad: p.tipo === 'video' && p.calidad === '1080p' && creditos + extra <= p.tope ? '1080p' : '720p' }
  let nota = p.tipo === 'video' && p.calidad === '1080p' && pedida.calidad === '720p' ? `Bajó en 720p: subirlo a 1080p cuesta ${extra} créditos más y pasaba del tope (${p.tope}).` : undefined
  const bajarDe = async (de: Locator) => {
    const hecho = await bajarClip(page, de, carpeta, pedida)
    nota = hecho.nota ?? nota
    return hecho.ruta
  }
  const archivo = await bajarLoHecho(page, p.tipo, async () => {
    await pasoDePagina(page, 'Descargando')
    if (!hecha) {
      const posibles = (await tarjetas(page)).filter((x) => x.lista && x.video === (p.tipo === 'video') && x.textos.includes(firma(p.prompt)))
      if (posibles.length !== 1 || posibles[0].indice !== 0) throw new Error('No se reconoce la creación original.')
      return bajarDe(tarjeta)
    }
    const matches = (await tarjetas(page)).filter((x) => x.clave === hecha.clave && x.lista)
    if (matches.length !== 1) throw new Error('El resultado se movió en la galería.')
    return bajarDe(page.locator('flow-tile-container').nth(matches[0].indice))
  }, async () => {
    await ir(page, page.url()).catch(() => {})
    await tarjeta.waitFor({ timeout: 20_000 }).catch(() => {})
  })
  return { creditos, archivo, nota }
}

/**
 * Baja lo ya hecho con `bajarUna`, insistiendo: pedirlo de nuevo lo pagaría dos veces. Una imagen (gratis) se intenta
 * tres veces seguidas. Un video se sigue intentando `ENLACE_MAXIMO` desde el primer fallo, con `ENTRE_BAJADAS` entre
 * intentos y recargando el proyecto (`recargar`), porque Google puede tardar en dar su enlace. Si no baja, lo dice:
 * queda en el proyecto de Flow.
 */
export async function bajarLoHecho(page: Pick<Page, 'keyboard' | 'waitForTimeout'>, tipo: PedidoFlow['tipo'], bajarUna: () => Promise<string>, recargar: () => Promise<void>): Promise<string> {
  let primerFallo = 0
  for (let intento = 1; ; intento++) {
    try {
      return await bajarUna()
    } catch (e) {
      if (e instanceof EsperaDetenida) throw e
      primerFallo ||= Date.now()
      const rendirse = tipo === 'video' ? Date.now() - primerFallo >= ENLACE_MAXIMO : intento >= 3
      if (rendirse) throw new Error(`${primeraLinea(e)} Ya se hizo${tipo === 'video' ? ' (y se pagó)' : ''} en el proyecto de Flow de Sloth: no lo pidas otra vez; el usuario lo baja en Opciones → Google Flow → Abrir Flow.`)
      await page.keyboard.press('Escape').catch(() => {})
      // El primer fallo puede ser del menú: se reintenta pronto. Los siguientes, de Google, que tarda en dar el enlace.
      await page.waitForTimeout(intento === 1 ? 5000 : tipo === 'video' ? ENTRE_BAJADAS : 10_000)
      if (intento > 1) await recargar()
    }
  }
}
