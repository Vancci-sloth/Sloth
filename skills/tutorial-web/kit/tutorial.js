// El director del tutorial: de revision/plan.json (los pasos con sus segundos, que pone hacer.py) a cada cuadro, en un
// canvas 2D. Lo mismo de entrada da el mismo video: nada de azar ni relojes. Dibuja la ventana del navegador con su
// barra de la dirección, la página (las capturas de captura.mjs) con la cámara que se acerca a lo que se toca, el
// cursor, el recuadro o el subrayado de lo importante y el rótulo de cada paso. Sin círculos ni emojis.
//
//   const pelicula = montar(plan, medidas, ctx, material)   →   { duracion, dibujar(t) }

// La paleta de Sloth (web/src/styles.css).
const FONDO = '#0f0e0c'
const PANEL = '#171512'
const PANEL_2 = '#221f1b'
const LINEA = '#2e2a24'
const TEXTO = '#ede6d6'
const APAGADO = '#9a907f'
const AMBAR = '#e8a33d'
const LETRA = 'Titular'

const limitar = (x, a, b) => Math.min(b, Math.max(a, x))
const suave = (x) => {
  const p = limitar(x, 0, 1)
  return p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2
}
const avance = (t, t0, t1) => (t1 <= t0 ? (t >= t1 ? 1 : 0) : limitar((t - t0) / (t1 - t0), 0, 1))
const ultimo = (lista, t) => {
  let i = -1
  for (let k = 0; k < lista.length; k++) if (lista[k].t <= t) i = k
  return i
}

/**
 * Tramos que llevan un valor de uno a otro (la cámara, el cursor). Un tramo que empieza mientras el de antes aún va,
 * parte de donde iba aquel: así nunca salta.
 */
function tramos(inicial, lista, mezclar) {
  const ts = [...lista].sort((a, b) => a.t0 - b.t0)
  const valor = (t, hasta) => {
    let v = inicial
    for (let k = 0; k < hasta; k++) {
      const s = ts[k]
      if (s.t0 > t) break
      v = mezclar(s.desde, s.a, suave(avance(t, s.t0, s.t1)))
    }
    return v
  }
  ts.forEach((s, k) => (s.desde = valor(s.t0, k)))
  return (t) => valor(t, ts.length)
}

export function montar(plan, medidas, ctx, material) {
  const M = medidas[plan.formato]
  const W = plan.imagen.w
  const H = plan.imagen.h
  const P = { x: M.ventana.x, y: M.ventana.y + M.barra, w: M.ventana.w, h: M.ventana.h - M.barra }
  const b = P.w / W // de píxeles de la captura a píxeles del video, sin acercar
  const ZMAX = 1.9
  const acento = plan.color || AMBAR
  const pasos = plan.pasos
  const duracion = plan.duracion

  // La cámara: el punto de la captura que va en el centro de la página dibujada y cuánto se acerca (z ≥ 1).
  const base = { cx: W / 2, cy: H / 2, z: 1 }
  const enfocar = (caja) => {
    const s = M.seguro
    const sw = s.x1 - s.x0
    // Lo ancho (un campo de lado a lado) también se acerca un poco: se ve su parte izquierda, donde se escribe.
    const z = limitar(Math.min(ZMAX, ((s.y1 - s.y0) * 0.3) / (caja.h * b), Math.max(1.35, (sw * 0.9) / (caja.w * b))), 1, ZMAX)
    const vw = W / z
    const vh = H / z
    const x = caja.w * b * z > sw * 0.9 ? caja.x + (sw * 0.45) / (b * z) : caja.x + caja.w / 2
    const cx = x - (M.foco.x - (P.x + P.w / 2)) / (b * z)
    const cy = caja.y + caja.h / 2 - (M.foco.y - (P.y + P.h / 2)) / (b * z)
    return { cx: limitar(cx, vw / 2, W - vw / 2), cy: limitar(cy, vh / 2, H - vh / 2), z }
  }
  const mezclarCam = (a, c, p) => ({ cx: a.cx + (c.cx - a.cx) * p, cy: a.cy + (c.cy - a.cy) * p, z: Math.exp(Math.log(a.z) + (Math.log(c.z) - Math.log(a.z)) * p) })
  const mezclarPunto = (a, c, p) => ({ x: a.x + (c.x - a.x) * p, y: a.y + (c.y - a.y) * p })

  const segCam = []
  const segCursor = []
  const capas = [] // qué captura se ve desde cada segundo y cómo entra (corte, fundido o desplazamiento)
  const urls = []
  const marcas = []
  const rotulos = []
  let numero = 0
  let actual = null
  for (const [i, p] of pasos.entries()) {
    const sig = pasos[i + 1]?.t ?? duracion
    const poner = (t, img, como = 'corte', dur = 0, d = 0) => {
      if (img === actual && como !== 'scroll') return
      capas.push({ t, img, como, dur, d })
      actual = img
    }
    if (i === 0) poner(0, p.antes)
    // Un desplazamiento de más de una pantalla no se puede pegar con las dos capturas: entra fundido.
    else if (p.desplazo && Math.abs(p.desplazo) < H * 0.9) poner(p.t, p.antes, 'scroll', p.ds, p.desplazo)
    else poner(p.t, p.antes, 'fundido', 0.3)
    urls.push({ t: p.t, url: p.url_antes || p.url })
    if (p.accion === 'abrir' || (p.accion === 'bajar' && !p.caja)) segCam.push({ t0: p.t, t1: p.t + 0.6, a: base })
    if (p.caja) {
      const meta = p.zoom === false ? base : enfocar(p.caja)
      segCam.push({ t0: p.mov, t1: p.llega, a: meta })
      p.camara = meta
      const c = p.caja
      const punto = p.accion === 'escribir' ? { x: c.x + Math.min(c.w * 0.3, 90 * (W / P.w)), y: c.y + c.h / 2 } : p.accion === 'clic' ? { x: c.x + c.w / 2, y: c.y + c.h / 2 } : { x: c.x + c.w / 2, y: c.y + c.h + 4 }
      segCursor.push({ t0: p.mov + 0.05, t1: p.llega, a: punto })
      if (p.marca !== 'nada') marcas.push({ caja: c, tipo: p.marca || 'recuadro', t0: p.mov + 0.3, t1: p.mov + 0.75, fin: p.navego ? p.cambio + 0.05 : sig, sale: p.navego ? 0.2 : 0.12 })
    }
    for (const e of p.escribiendo || []) poner(e.t, e.img)
    if (p.despues !== p.antes) {
      poner(p.cambio, p.despues, 'fundido', p.navego ? 0.3 : 0.1)
      urls.push({ t: p.cambio, url: p.url })
    }
    if (p.navego && i > 0 && p.accion !== 'abrir') segCam.push({ t0: p.cambio + 0.2, t1: p.cambio + 0.9, a: base })
    if (p.rotulo) rotulos.push({ t: p.t, texto: p.rotulo, numero: p.accion === 'abrir' ? 0 : ++numero, abajo: p.camara ? (P.y + P.h / 2 + (p.caja.y + p.caja.h / 2 - p.camara.cy) * b * p.camara.z) : 0 })
  }
  // Al final, la página entera otra vez.
  segCam.push({ t0: Math.max(duracion - 1.3, (pasos.at(-1)?.listo ?? 0) + 0.3), t1: duracion - 0.3, a: base })
  const camara = tramos(base, segCam, mezclarCam)
  const cursor = tramos({ x: W * 0.62, y: H * 0.72 }, segCursor, mezclarPunto)
  const clics = pasos.filter((p) => p.clic).map((p) => p.clic)

  const aPantalla = (cam, x, y) => ({ x: P.x + P.w / 2 + (x - cam.cx) * b * cam.z, y: P.y + P.h / 2 + (y - cam.cy) * b * cam.z })

  function redondo(x, y, w, h, r) {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
  }

  function lineas(texto, ancho, tam) {
    ctx.font = `900 ${tam}px ${LETRA}`
    const salida = []
    let linea = ''
    for (const palabra of texto.split(/\s+/)) {
      const prueba = linea ? `${linea} ${palabra}` : palabra
      if (ctx.measureText(prueba).width > ancho && linea) {
        salida.push(linea)
        linea = palabra
      } else linea = prueba
    }
    if (linea) salida.push(linea)
    return salida
  }

  function ventana(t) {
    const v = M.ventana
    redondo(v.x, v.y, v.w, v.h, 22)
    ctx.fillStyle = PANEL
    ctx.fill()
    ctx.lineWidth = 2
    ctx.strokeStyle = LINEA
    ctx.stroke()
    // La barra de la dirección, con la de la página que se ve.
    const m = Math.round(M.barra * 0.18)
    redondo(v.x + m * 1.4, v.y + m, v.w - m * 2.8, M.barra - m * 2, 12)
    ctx.fillStyle = PANEL_2
    ctx.fill()
    const url = urls[Math.max(0, ultimo(urls, t))]?.url || ''
    let host = url
    let resto = ''
    try {
      const u = new URL(url)
      host = u.host.replace(/^www\./, '')
      resto = (u.pathname === '/' ? '' : u.pathname) + u.search
    } catch {}
    const tam = Math.round(M.barra * 0.4)
    ctx.font = `900 ${tam}px ${LETRA}`
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    const x0 = v.x + m * 1.4 + tam * 0.8
    const max = v.w - m * 2.8 - tam * 1.6
    ctx.fillStyle = TEXTO
    ctx.fillText(host, x0, v.y + M.barra / 2, max)
    const wh = ctx.measureText(host).width
    if (resto && wh < max - tam) {
      ctx.fillStyle = APAGADO
      let r = resto
      while (r.length > 1 && ctx.measureText(r).width > max - wh) r = r.slice(0, -2)
      ctx.fillText(r === resto ? r : r + '…', x0 + wh, v.y + M.barra / 2)
    }
  }

  function pagina(t, cam) {
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(P.x, P.y, P.w, P.h, [0, 0, 20, 20])
    ctx.clip()
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(P.x, P.y, P.w, P.h)
    const dibujar = (ruta, dy, alfa = 1) => {
      const img = material.listo(ruta)
      if (!img) return
      const o = aPantalla(cam, 0, dy)
      ctx.globalAlpha = alfa
      ctx.drawImage(img, o.x, o.y, W * b * cam.z, H * b * cam.z)
      ctx.globalAlpha = 1
    }
    const i = ultimo(capas, t)
    const c = capas[Math.max(0, i)]
    const antes = capas[i - 1]
    const e = c.dur ? suave(avance(t, c.t, c.t + c.dur)) : 1
    if (antes && e < 1 && c.como === 'scroll') {
      // Lo de antes sube y lo nuevo entra desde abajo, pegados: la página se desplaza.
      dibujar(antes.img, -e * c.d)
      dibujar(c.img, (1 - e) * c.d)
    } else if (antes && e < 1 && c.como === 'fundido') {
      dibujar(antes.img, 0)
      dibujar(c.img, 0, e)
    } else dibujar(c.img, 0)
    ctx.restore()
  }

  function marca(t, cam) {
    for (const m of marcas) {
      if (t < m.t0 || t > m.fin + m.sale) continue
      const a = aPantalla(cam, m.caja.x, m.caja.y)
      const z = aPantalla(cam, m.caja.x + m.caja.w, m.caja.y + m.caja.h)
      const pad = 10
      const x = limitar(a.x - pad, P.x + 4, P.x + P.w - 8)
      const y = limitar(a.y - pad, P.y + 4, P.y + P.h - 8)
      const x1 = limitar(z.x + pad, x + 8, P.x + P.w - 4)
      const y1 = limitar(z.y + pad, y + 8, P.y + P.h - 4)
      const e = suave(avance(t, m.t0, m.t1))
      ctx.save()
      ctx.globalAlpha = 1 - avance(t, m.fin, m.fin + m.sale)
      ctx.strokeStyle = acento
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.shadowColor = 'rgba(15,14,12,0.45)'
      ctx.shadowBlur = 10
      if (m.tipo === 'subrayado') {
        ctx.lineWidth = 9
        ctx.beginPath()
        ctx.moveTo(x + pad, y1 + 2)
        ctx.lineTo(x + pad + (x1 - x - pad * 2) * e, y1 + 2)
        ctx.stroke()
      } else {
        ctx.lineWidth = 6
        const largo = 2 * (x1 - x + y1 - y)
        ctx.setLineDash([largo * e, largo])
        redondo(x, y, x1 - x, y1 - y, 12)
        ctx.stroke()
      }
      ctx.restore()
    }
  }

  function flecha(t, cam) {
    const p = aPantalla(cam, ...Object.values(cursor(t)))
    let s = (M.ancho > M.alto ? 40 : 50) * (1 + (cam.z - 1) * 0.3)
    for (const c of clics) if (t >= c && t < c + 0.22) s *= 1 - 0.2 * Math.sin((Math.PI * (t - c)) / 0.22)
    // La flecha de siempre, con la punta en el punto: blanca con borde oscuro.
    const forma = [[0, 0], [0, 0.78], [0.2, 0.6], [0.34, 0.92], [0.46, 0.87], [0.32, 0.56], [0.58, 0.56]]
    ctx.save()
    ctx.translate(p.x, p.y)
    ctx.beginPath()
    forma.forEach(([x, y], k) => (k ? ctx.lineTo(x * s, y * s) : ctx.moveTo(x * s, y * s)))
    ctx.closePath()
    ctx.shadowColor = 'rgba(0,0,0,0.35)'
    ctx.shadowBlur = 8
    ctx.shadowOffsetY = 3
    ctx.fillStyle = '#ffffff'
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.lineWidth = Math.max(2.5, s * 0.06)
    ctx.lineJoin = 'round'
    ctx.strokeStyle = '#151311'
    ctx.stroke()
    ctx.restore()
  }

  function rotulo(t) {
    const i = ultimo(rotulos, t)
    if (i < 0) return
    const r = M.rotulo
    const dibujar = (ro, alfa, dy) => {
      if (!ro || alfa <= 0) return
      const tituloPaso = ro.numero ? `Paso ${ro.numero}` : ''
      let tam = r.letra
      let ls = lineas(ro.texto, r.w - (M.ancho > M.alto ? 56 : 0), tam)
      while (ls.length > 2 && tam > r.letra * 0.7) ls = lineas(ro.texto, r.w - (M.ancho > M.alto ? 56 : 0), (tam -= 4))
      const alto = (tituloPaso ? r.paso * 1.25 : 0) + ls.length * tam * 1.12
      ctx.save()
      ctx.globalAlpha = alfa
      ctx.textBaseline = 'top'
      if (M.ancho > M.alto) {
        // Horizontal: una caja en el tercio de abajo, o arriba si lo que se toca quedó abajo.
        ctx.font = `900 ${tam}px ${LETRA}`
        const w = Math.max(...ls.map((l) => ctx.measureText(l).width), tituloPaso ? r.paso * 4 : 0) + 56
        const y0 = (ro.abajo > M.seguro.y1 - 200 ? r.arriba : r.y + r.h - alto - 48) + dy
        redondo(r.x, y0, w, alto + 48, 12)
        ctx.fillStyle = 'rgba(23,21,18,0.94)'
        ctx.fill()
        ctx.lineWidth = 2
        ctx.strokeStyle = LINEA
        ctx.stroke()
        ctx.textAlign = 'left'
        let y = y0 + 24
        if (tituloPaso) {
          ctx.font = `900 ${r.paso}px ${LETRA}`
          ctx.fillStyle = acento
          ctx.fillText(tituloPaso, r.x + 28, y)
          y += r.paso * 1.25
        }
        ctx.font = `900 ${tam}px ${LETRA}`
        ctx.fillStyle = TEXTO
        for (const l of ls) {
          ctx.fillText(l, r.x + 28, y)
          y += tam * 1.12
        }
      } else {
        // Vertical: arriba de la ventana, centrado.
        ctx.textAlign = 'center'
        const cx = r.x + r.w / 2
        let y = r.y + (r.h - alto) / 2 + dy
        if (tituloPaso) {
          ctx.font = `900 ${r.paso}px ${LETRA}`
          ctx.fillStyle = acento
          ctx.fillText(tituloPaso, cx, y)
          y += r.paso * 1.25
        }
        ctx.font = `900 ${tam}px ${LETRA}`
        ctx.fillStyle = TEXTO
        for (const l of ls) {
          ctx.fillText(l, cx, y)
          y += tam * 1.12
        }
      }
      ctx.restore()
    }
    const e = i === 0 && rotulos[0].t <= 0.01 ? 1 : suave(avance(t, rotulos[i].t, rotulos[i].t + 0.28))
    dibujar(rotulos[i - 1], 1 - avance(t, rotulos[i].t, rotulos[i].t + 0.14), 0)
    dibujar(rotulos[i], e, (1 - e) * 18)
  }

  /** Las capturas que hacen falta en el segundo t (la que se ve y, si entra, la de antes). */
  const hacenFalta = (t) => {
    const i = ultimo(capas, t)
    return [capas[i - 1]?.img, capas[Math.max(0, i)]?.img].filter(Boolean)
  }

  return {
    duracion,
    async dibujar(t) {
      await material.pedir(hacenFalta(t))
      const cam = camara(t)
      ctx.fillStyle = FONDO
      ctx.fillRect(0, 0, M.ancho, M.alto)
      ventana(t)
      pagina(t, cam)
      marca(t, cam)
      flecha(t, cam)
      rotulo(t)
    },
  }
}
