// Abre la página del tutorial en un Chrome limpio (un perfil nuevo cada vez: sin las cuentas ni lo guardado del usuario),
// hace cada paso de momentos.json y guarda lo que se ve antes y después de cada uno, con la caja de lo que se toca. Lo
// corre hacer.py; con --mirar sirve para ver la página antes de escribir los pasos.
const USO = `
Uso:
  node captura.mjs <raíz>                  todos los pasos: capturas/pasos.json y una imagen por paso
  node captura.mjs <raíz> --mirar [--hasta N]
                                           la página tras \`preparar\` (o tras el paso N): capturas/mirar.png y la
                                           lista de lo que se puede tocar, con su texto

<raíz> es la carpeta del video, con su momentos.json.
`
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SKILL = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BASE = process.env.SLOTH_SKILLS ? join(process.env.SLOTH_SKILLS, 'video-base', 'scripts') : join(SKILL, '..', 'video-base', 'scripts')
const { abrirChrome } = await import(pathToFileURL(join(BASE, 'chrome.mjs')).href)
const { opciones, uso } = await import(pathToFileURL(join(BASE, 'ffmpeg.mjs')).href)

const esperar = (ms) => new Promise((r) => setTimeout(r, ms).unref())
const CALIDAD = 92
/** La contraseña que se escribe siempre en un campo de contraseña, diga lo que diga momentos.json: se ven puntos. */
export const CLAVE_DE_EJEMPLO = 'Ejemplo1234'

/** El tamaño de la página que se abre (en píxeles CSS) y su escala, para que la imagen llene la ventana dibujada con el doble de nitidez. */
export function vistaDe(medidas, formato, vista) {
  const M = medidas[formato]
  const cssW = M.vistas[vista]
  if (!cssW) throw new Error(`en ${formato} no hay vista «${vista}»; son ${Object.keys(M.vistas).join(', ')}`)
  const pagina = { w: M.ventana.w, h: M.ventana.h - M.barra }
  const k = pagina.w / cssW
  return { cssW, cssH: Math.round(pagina.h / k), dpr: k * medidas.nitidez, movil: vista === 'celular' }
}

// Lo que corre dentro de la página, siempre con sus datos como argumento (JSON), nunca pegados al código.
const AYUDA = String.raw`(() => {
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[\u2018\u2019\u201c\u201d"']/g, '').replace(/\s+/g, ' ').trim()
  const INTERACTIVO = 'a[href],button,input,textarea,select,label,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=option],[role=switch],[role=combobox],[role=searchbox],[role=textbox],[onclick],[tabindex]:not([tabindex="-1"]),[contenteditable=true]'
  const seve = (e) => {
    const r = e.getBoundingClientRect()
    if (r.width < 2 || r.height < 2) return false
    const s = getComputedStyle(e)
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05
  }
  const enVentana = (e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth }
  const etiqueta = (e) => (e.labels && e.labels[0] && e.labels[0].innerText) || ''
  const textoDe = (e) => {
    const tag = e.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT')
      return [e.getAttribute('aria-label'), e.placeholder, etiqueta(e), e.type === 'submit' || e.type === 'button' ? e.value : '', e.name, e.id].filter(Boolean).join(' · ')
    if (tag === 'IMG') return e.alt || e.title || ''
    return e.getAttribute('aria-label') || e.innerText || e.title || ''
  }
  const campo = (e) => {
    if (!e) return null
    if (e.matches('input,textarea,select,[contenteditable=true],[role=textbox],[role=searchbox],[role=combobox]')) return e
    if (e.control) return e.control
    return e.querySelector('input:not([type=hidden]),textarea,[contenteditable=true]')
  }
  const puntos = (texto, q) => {
    const t = norm(texto)
    if (!t) return 0
    if (t === q) return 3
    if (t.split(' · ').some((p) => p === q)) return 3
    if (t.startsWith(q)) return 2
    return t.includes(q) ? 1 : 0
  }
  function buscar({ en, css, cual, escribir, mirar }) {
    let lista
    if (css) lista = [...document.querySelectorAll(css)].filter(seve)
    else {
      const q = norm(en)
      let mejor = 0
      const vistos = []
      for (const e of document.querySelectorAll('body *')) {
        if (!seve(e) || ['SCRIPT', 'STYLE', 'NOSCRIPT', 'HTML', 'BODY'].includes(e.tagName)) continue
        if (escribir && !campo(e)) continue
        let p = puntos(textoDe(e), q)
        if (!p) continue
        // Para tocar, gana lo que se toca; para señalar, no. Y, a la par, lo que ya se ve.
        if (!mirar && e.matches(INTERACTIVO)) p += 0.5
        if (enVentana(e)) p += 0.25
        if (p > mejor) { mejor = p; vistos.length = 0 }
        if (p === mejor) vistos.push(e)
      }
      // De los que empatan, el de más adentro (no el div que lo envuelve), salvo que el de fuera sea el que se toca.
      lista = vistos.filter((e) => !vistos.some((o) => o !== e && e.contains(o) && (o.matches(INTERACTIVO) || !e.matches(INTERACTIVO))))
    }
    lista.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    let e = lista[(cual || 1) - 1] || null
    if (e && escribir) e = campo(e)
    return e
  }
  function caja(e) {
    const r = e.getBoundingClientRect()
    return { x: r.left, y: r.top, w: r.width, h: r.height }
  }
  function tipo(e) {
    const t = e.tagName
    if (t === 'A') return 'enlace'
    if (t === 'BUTTON' || e.getAttribute('role') === 'button' || (t === 'INPUT' && /^(submit|button|reset)$/.test(e.type))) return 'botón'
    if (t === 'INPUT' && /^(checkbox|radio)$/.test(e.type)) return 'casilla'
    if (t === 'INPUT' || t === 'TEXTAREA' || e.isContentEditable) return 'campo'
    if (t === 'SELECT') return 'lista'
    return e.getAttribute('role') || 'tocable'
  }
  return { norm, seve, enVentana, textoDe, campo, buscar, caja, tipo, INTERACTIVO }
})()`

/** Corre `fn(ayuda, args)` dentro de la página. */
const enPagina = (c, fn, args = {}) => c.evaluar(`(${fn})(${AYUDA}, ${JSON.stringify(args)})`)

// Cuándo la página está quieta: el DOM sin cambios desde hace 700 ms, sus fuentes y hojas de estilo cargadas y las
// imágenes de la ventana enteras. La red se mira aparte (`quieta`).
const VIGILAR = `window.__cambio = performance.now(); new MutationObserver(() => { window.__cambio = performance.now() }).observe(document, { childList: true, subtree: true, attributes: true });
window.open = (u) => { if (u) location.href = u; return null }`
const ENTERA = `(() => {
  if (document.readyState === 'loading' || document.fonts.status !== 'loaded') return false
  if (performance.now() - (window.__cambio || 0) < 700) return false
  for (const l of document.querySelectorAll('link[rel=stylesheet]')) if (l.href && !l.sheet && !l.disabled) return false
  for (const i of document.images) { const r = i.getBoundingClientRect(); if (!i.complete && r.width > 0 && r.bottom > 0 && r.top < innerHeight) return false }
  return true
})()`

function vigilarRed(c) {
  const vivos = new Map()
  let ultimo = Date.now()
  c.alEvento('Network.requestWillBeSent', (e) => {
    if (/^(Media|WebSocket|EventSource|Ping)$/.test(e.type) || !/^https?:/.test(e.request.url)) return
    vivos.set(e.requestId, Date.now())
    ultimo = Date.now()
  })
  const sale = (e) => { if (vivos.delete(e.requestId)) ultimo = Date.now() }
  c.alEvento('Network.loadingFinished', sale)
  c.alEvento('Network.loadingFailed', sale)
  // Sin pasar de `tope`: un anuncio o un pedido que no acaba no la retiene (los de más de 5 s abiertos no cuentan).
  return async (tope = 15000) => {
    const t0 = Date.now()
    await esperar(400)
    while (Date.now() - t0 < tope) {
      const ahora = Date.now()
      if (ahora - ultimo > 600 && [...vivos.values()].every((t) => ahora - t > 5000) && (await c.evaluar(ENTERA).catch(() => false))) return true
      await esperar(150)
    }
    return false
  }
}

async function abrirNavegador(medidas, formato, vista) {
  const v = vistaDe(medidas, formato, vista)
  // Sin HTTP/3 (por QUIC algunas webs tardaban segundos en dar el primer byte) y sin la marca de navegador automatizado.
  const c = await abrirChrome({ extra: ['--disable-quic', '--disable-blink-features=AutomationControlled', '--lang=es-MX'] })
  c.vista = v
  c.quieta = vigilarRed(c)
  await c.enviar('Network.enable')
  await c.enviar('Page.addScriptToEvaluateOnNewDocument', { source: VIGILAR })
  // El agente de usuario de un Chrome normal: con el de HeadlessChrome hay webs que contestan con un error.
  const { product } = await c.enviar('Browser.getVersion').catch(() => ({ product: 'Chrome/140.0.0.0' }))
  const version = (/\/([\d.]+)/.exec(product) || [, '140.0.0.0'])[1]
  const sistema = process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7' : process.platform === 'win32' ? 'Windows NT 10.0; Win64; x64' : 'X11; Linux x86_64'
  const agente = v.movil
    ? `Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Mobile Safari/537.36`
    : `Mozilla/5.0 (${sistema}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`
  await c.enviar('Emulation.setUserAgentOverride', { userAgent: agente, acceptLanguage: 'es-MX,es;q=0.9,en;q=0.6' })
  await c.enviar('Emulation.setDeviceMetricsOverride', { width: v.cssW, height: v.cssH, deviceScaleFactor: v.dpr, mobile: v.movil })
  if (v.movil) await c.enviar('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await c.enviar('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }, { name: 'prefers-reduced-motion', value: 'reduce' }] })
  return c
}

async function ir(c, url) {
  const cargada = new Promise((r) => c.alEvento('Page.domContentEventFired', r))
  const r = await c.enviar('Page.navigate', { url })
  if (r.errorText) throw new Error(`no abre ${url} (${r.errorText}): ¿la dirección está bien y hay internet?`)
  await Promise.race([cargada, esperar(30000)])
  if (!(await c.quieta(25000))) console.log(`⚠ ${url} no se quedó quieta en 25 s: mira que las capturas estén enteras`)
}

async function foto(c, carpeta, nombre) {
  const { imagen } = await c.capturar('jpeg', CALIDAD)
  writeFileSync(join(carpeta, nombre), await imagen)
  return nombre
}

const scrollDe = (c) => c.evaluar('[scrollX, scrollY]')

/** Lo que se ve y se puede tocar, para --mirar y para cuando un paso no encuentra lo suyo. */
async function loQueSeVe(c, tope = 60) {
  return enPagina(c, (a, { tope }) => {
    const fuera = new Set()
    const filas = []
    const abajo = []
    for (const e of document.querySelectorAll(a.INTERACTIVO)) {
      if (!a.seve(e) || fuera.has(e)) continue
      const texto = a.textoDe(e).replace(/\s+/g, ' ').trim().slice(0, 70)
      if (!texto) continue
      for (const d of e.querySelectorAll('*')) fuera.add(d)
      const fila = `[${a.tipo(e)}${e.type === 'password' ? ', contraseña' : ''}] ${texto}`
      // Lo de más abajo también se puede tocar: el paso baja solo hasta ahí.
      if (a.enVentana(e)) filas.push(fila)
      else if (e.getBoundingClientRect().top >= innerHeight) abajo.push(fila + ' (más abajo)')
      if (filas.length + abajo.length >= tope) break
    }
    return [...filas, ...abajo]
  }, { tope })
}

async function hallar(c, mo, que, escribir = false) {
  const hallado = await enPagina(c, (a, q) => {
    const e = a.buscar(q)
    if (!e) return null
    document.querySelectorAll('[data-sloth-tutorial]').forEach((x) => x.removeAttribute('data-sloth-tutorial'))
    e.setAttribute('data-sloth-tutorial', '1')
    return { tag: e.tagName }
  }, { en: mo.en, css: mo.css, cual: mo.cual, escribir, mirar: mo.accion === 'mirar' })
  if (!hallado) {
    const ve = await loQueSeVe(c, 40)
    throw new Error(`${que}: no encuentro ${mo.css ? `«${mo.css}» (css)` : `«${mo.en}»`}${escribir ? ' (un campo para escribir)' : ''} en la página. Lo que se ve y se puede tocar:\n  ${ve.join('\n  ') || '(nada)'}`)
  }
}

/** Lleva lo marcado a la vista si no se ve entero y dice cuánto se movió la página (en píxeles CSS) y dónde quedó. */
async function aLaVista(c) {
  return enPagina(c, (a) => {
    const e = document.querySelector('[data-sloth-tutorial]')
    const antes = e.getBoundingClientRect()
    const margen = Math.min(80, innerHeight * 0.12)
    if (antes.top < margen || antes.bottom > innerHeight - margen || antes.left < 0 || antes.right > innerWidth) e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
    const r = e.getBoundingClientRect()
    return { desplazo: antes.top - r.top, caja: a.caja(e) }
  })
}

/** Dónde se toca: el centro de lo marcado, dentro de la ventana. */
const centro = (c, caja) => ({ x: Math.min(c.vista.cssW - 2, Math.max(2, caja.x + caja.w / 2)), y: Math.min(c.vista.cssH - 2, Math.max(2, caja.y + caja.h / 2)) })

async function tocar(c, p) {
  if (c.vista.movil) {
    await c.enviar('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] })
    await esperar(60)
    await c.enviar('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    return
  }
  await c.enviar('Input.dispatchMouseEvent', { type: 'mouseMoved', x: p.x, y: p.y })
  await esperar(80)
  await c.enviar('Input.dispatchMouseEvent', { type: 'mousePressed', x: p.x, y: p.y, button: 'left', clickCount: 1 })
  await esperar(60)
  await c.enviar('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p.x, y: p.y, button: 'left', clickCount: 1 })
}

/** Si tocar lo marcado (o dar Enter en él) mandaría un formulario con datos de cuenta (correo, contraseña, teléfono, tarjeta). */
const mandaDatos = (c, enter = false) =>
  enPagina(c, (a, { enter }) => {
    const e = document.querySelector('[data-sloth-tutorial]')
    const boton = e.closest('button,input[type=submit],input[type=image],[role=button]')
    const form = e.form || e.closest('form')
    if (!form) return false
    const envia = enter || (boton && (boton.type === 'submit' || (boton.tagName === 'BUTTON' && !boton.getAttribute('type'))))
    if (!envia) return false
    return [...form.querySelectorAll('input')].some((i) => i.value && (/^(password|email|tel)$/.test(i.type) || /^(cc-|email|tel|name|given-name|family-name|street|postal|bday)/.test(i.autocomplete || '')))
  }, { enter })

async function paso(c, mo, n, carpeta, previo) {
  const que = `paso ${n} (${mo.accion}${mo.palabra ? ` en «${mo.palabra}»` : ''})`
  const nn = String(n).padStart(2, '0')
  const r = { n, accion: mo.accion, desplazo: 0, caja: null, navego: false, escribiendo: [] }
  const urlAntes = await c.evaluar('location.href').catch(() => '')
  if (mo.accion === 'abrir') {
    await ir(c, mo.url)
    r.antes = r.despues = await foto(c, carpeta, `${nn}.jpg`)
    r.navego = true
    r.url = await c.evaluar('location.href')
    return r
  }
  if (mo.accion === 'bajar' && !mo.en && !mo.css) {
    const cuanto = Number(mo.cuanto ?? 0.7)
    const movido = await c.evaluar(`(() => {
      const y0 = scrollY; scrollBy({ top: ${cuanto} * innerHeight, behavior: 'instant' })
      if (scrollY !== y0) return scrollY - y0
      // La página se desplaza dentro de una caja y no la ventana: la más grande que se puede bajar.
      const cajas = [...document.querySelectorAll('body *')].filter((e) => e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY))
      cajas.sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)
      const e = cajas[0]; if (!e) return 0
      const t0 = e.scrollTop; e.scrollTop += ${cuanto} * e.clientHeight; return e.scrollTop - t0
    })()`)
    if (!movido) console.log(`⚠ ${que}: la página ya no baja más (está al final o no se desplaza)`)
    await c.quieta(6000)
    r.desplazo = Math.round(movido * c.vista.dpr)
    r.antes = r.despues = await foto(c, carpeta, `${nn}.jpg`)
    r.url = await c.evaluar('location.href')
    return r
  }
  await hallar(c, mo, que, mo.accion === 'escribir')
  const vista = await aLaVista(c)
  if (vista.desplazo) await esperar(250)
  const { caja } = await aLaVista(c)
  r.desplazo = Math.round(vista.desplazo * c.vista.dpr)
  r.caja = Object.fromEntries(Object.entries(caja).map(([k, v]) => [k, Math.round(v * c.vista.dpr)]))
  r.antes = await foto(c, carpeta, `${nn}-antes.jpg`)
  if (mo.accion === 'mirar' || mo.accion === 'bajar') {
    r.despues = r.antes
    r.url = urlAntes
    return r
  }
  if (mo.accion === 'clic') {
    if (await mandaDatos(c)) {
      // Mandar el formulario crearía una cuenta o un pedido de verdad con los datos de ejemplo: se enseña el clic y ahí para.
      r.sinEnviar = true
      r.despues = r.antes
      r.url = urlAntes
      console.log(`· ${que}: no mandé el formulario (lleva datos de cuenta de ejemplo): el video enseña dónde se da clic y se queda ahí`)
      return r
    }
    await enPagina(c, () => { const a = document.querySelector('[data-sloth-tutorial]').closest('a'); if (a) a.removeAttribute('target') })
    await tocar(c, centro(c, caja))
    await esperar(300)
    await c.quieta(20000)
  } else if (mo.accion === 'escribir') {
    const info = await enPagina(c, () => {
      const e = document.querySelector('[data-sloth-tutorial]')
      const pago = /^cc-/.test(e.autocomplete || '') || /(card|tarjeta|cvv|cvc|ccnum|iban|clabe)/i.test(`${e.name} ${e.id} ${e.placeholder}`)
      return { clave: e.type === 'password', pago }
    })
    if (info.pago) throw new Error(`${que}: es un campo de pago (tarjeta, cuenta): eso no se escribe ni con datos de ejemplo. Enséñalo con «accion": "mirar"» y que el rótulo diga qué va ahí`)
    const texto = info.clave ? CLAVE_DE_EJEMPLO : String(mo.texto)
    await tocar(c, centro(c, caja))
    await esperar(200)
    await enPagina(c, () => { const e = document.querySelector('[data-sloth-tutorial]'); e.focus(); if ('value' in e && e.value) e.select?.() })
    const trozos = Math.max(1, Math.min(6, texto.length))
    let hecho = 0
    for (let i = 1; i <= trozos; i++) {
      const hasta = Math.round((texto.length * i) / trozos)
      await c.enviar('Input.insertText', { text: texto.slice(hecho, hasta) })
      hecho = hasta
      await esperar(120)
      if (i < trozos) r.escribiendo.push(await foto(c, carpeta, `${nn}-escribe-${i}.jpg`))
    }
    r.texto = info.clave ? '•'.repeat(texto.length) : texto
    if (mo.enter) {
      if (await mandaDatos(c, true)) {
        r.sinEnviar = true
        console.log(`· ${que}: no di Enter (mandaría el formulario con datos de cuenta de ejemplo)`)
      } else {
        await c.enviar('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' })
        await c.enviar('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
        await esperar(300)
        await c.quieta(20000)
      }
    } else await esperar(250)
  }
  r.url = await c.evaluar('location.href').catch(() => urlAntes)
  r.navego = r.url !== urlAntes && r.url.split('#')[0] !== urlAntes.split('#')[0]
  r.despues = await foto(c, carpeta, `${nn}-despues.jpg`)
  return r
}

async function main() {
  const o = opciones()
  uso(o, 1, USO)
  const raiz = resolve(o._[0])
  const m = JSON.parse(readFileSync(join(raiz, 'momentos.json'), 'utf8'))
  const medidas = JSON.parse(readFileSync(join(SKILL, 'kit', 'medidas.json'), 'utf8'))
  const formato = m.formato || 'vertical'
  const vista = m.vista || (formato === 'vertical' ? 'celular' : 'computadora')
  const momentos = m.momentos.map((mo, i) => (i === 0 && mo.accion === 'abrir' ? { ...mo, url: mo.url || m.url } : mo))
  const carpeta = join(raiz, 'capturas')
  const c = await abrirNavegador(medidas, formato, vista)
  let salida = 0
  try {
    const hasta = o.mirar ? Number(o.hasta ?? 0) : momentos.length
    // Lo que se hace antes de grabar (cerrar el aviso de cookies, elegir el idioma), sin que salga en el video.
    const previos = async () => {
      for (const [i, p] of (m.preparar || []).entries()) {
        await hallar(c, p, `preparar ${i + 1}`)
        await aLaVista(c)
        const { caja } = await aLaVista(c)
        await tocar(c, centro(c, caja))
        await esperar(300)
        await c.quieta(10000)
      }
    }
    if (o.mirar) {
      mkdirSync(carpeta, { recursive: true })
      const tmp = join(carpeta, '_mirar')
      mkdirSync(tmp, { recursive: true })
      await ir(c, momentos[0].url)
      await previos()
      for (let i = 1; i < Math.min(hasta, momentos.length); i++) await paso(c, momentos[i], i + 1, tmp, null)
      rmSync(tmp, { recursive: true, force: true })
      await foto(c, carpeta, 'mirar.png')
      const filas = await loQueSeVe(c)
      const titulo = await c.evaluar('document.title')
      writeFileSync(join(carpeta, 'mirar.txt'), filas.join('\n') + '\n')
      console.log(`✓ ${await c.evaluar('location.href')} («${titulo}»), en ${vista} (${c.vista.cssW}×${c.vista.cssH}).\n  Mira capturas/mirar.png. Lo que se ve y se puede tocar ([tipo] su texto, el que va en \`en\`):\n  ${filas.join('\n  ') || '(nada: ¿pide iniciar sesión o es una imagen?)'}`)
      return
    }
    rmSync(carpeta, { recursive: true, force: true })
    mkdirSync(carpeta, { recursive: true })
    const pasos = []
    for (const [i, mo] of momentos.entries()) {
      pasos.push(await paso(c, mo, i + 1, carpeta, pasos.at(-1)))
      if (i === 0) {
        await previos()
        if (m.preparar?.length) pasos[0].antes = pasos[0].despues = await foto(c, carpeta, '01.jpg')
      }
      console.log(`  paso ${i + 1} de ${momentos.length}: ${mo.accion}${pasos.at(-1).navego && i ? ' (cambió de página)' : ''}`)
    }
    const { cssW, cssH, dpr } = c.vista
    writeFileSync(join(carpeta, 'pasos.json'), JSON.stringify({ formato, vista, css: { w: cssW, h: cssH }, dpr, imagen: { w: Math.round(cssW * dpr), h: Math.round(cssH * dpr) }, clave: o.clave || '', pasos }, null, 1) + '\n')
    console.log(`✓ ${pasos.length} pasos capturados en capturas/`)
  } catch (e) {
    console.error('✗ captura: ' + (e.message || e))
    salida = 1
  } finally {
    await c.cerrar()
  }
  process.exit(salida)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main()
