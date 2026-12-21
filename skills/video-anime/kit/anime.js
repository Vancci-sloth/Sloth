// El director de Anime: dibuja cada cuadro desde revision/plan.json (lo escribe hacer.py). Lo que no se decide en cada
// video va aquí y sale igual siempre: la cámara sobre el cuadro pintado, los efectos de anime (líneas de acción, golpe,
// brillos, lluvia, pétalos, nieve) animados «de dos en dos» (12 dibujos por segundo, como la animación limitada), los
// cortes, los subtítulos palabra a palabra, la tarjeta del final y la portada de respaldo. Determinista: el mismo plan
// da el mismo video.

const DIBUJOS = 12 // los efectos cambian 12 veces por segundo, no 30: así se ven dibujados a mano
const AMARILLO = '#FFD84A' // la palabra que se dice
const TINTA = '#16121F' // el contorno de la letra
const ROSA = '#FF5C8A' // la sombra del título de la portada

const t01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x)
const suave = (x) => 0.5 - Math.cos(Math.PI * t01(x)) / 2
const salida = (x) => 1 - (1 - t01(x)) ** 3

/** Números al azar que salen siempre iguales con la misma semilla (mulberry32). */
function rng(semilla) {
  let a = semilla >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Las líneas de un texto que caben en `ancho` con la letra ya puesta en `ctx`. */
function partir(ctx, palabras, ancho) {
  const lineas = [[]]
  for (const p of palabras) {
    const linea = lineas.at(-1)
    const prueba = [...linea.map((x) => x.w), p.w].join(' ')
    if (linea.length && ctx.measureText(prueba).width > ancho) lineas.push([p])
    else linea.push(p)
  }
  return lineas
}

/** El tamaño de letra más grande con que `palabras` cabe en `ancho` y en `maxLineas`. */
function encajar(ctx, palabras, ancho, maxLineas, tope, familia = 'Titular') {
  for (let px = tope; px > 24; px -= 4) {
    ctx.font = `900 ${px}px ${familia}`
    const lineas = partir(ctx, palabras, ancho)
    if (lineas.length <= maxLineas && lineas.every((l) => ctx.measureText(l.map((x) => x.w).join(' ')).width <= ancho)) return { px, lineas }
  }
  ctx.font = `900 24px ${familia}`
  return { px: 24, lineas: partir(ctx, palabras, ancho) }
}

export function montar(plan, ctx, material) {
  const { ancho: W, alto: H, escenas, fps } = plan
  const vertical = H > W
  const duracion = plan.duracion
  const diag = Math.hypot(W, H)

  const fuente = (e, u) => {
    if (e.cuadros && e.n_cuadros) {
      const k = Math.min(e.n_cuadros, Math.floor(u * fps) + 1)
      return `${e.cuadros}/f${String(k).padStart(4, '0')}.jpg`
    }
    return e.imagen
  }

  function escenaEn(t) {
    let i = 0
    while (i + 1 < escenas.length && t >= escenas[i + 1].desde) i++
    return i
  }

  // ── La cámara sobre el cuadro ─────────────────────────────────────────────────────────────────────────────────
  /** Zoom y desplazamiento (en partes de lo que sobra del cuadro, de −1 a 1) en la parte `p` del momento. */
  function camara(e, p) {
    const q = suave(p)
    const clip = !!e.cuadros
    switch (e.camara) {
      case 'acerca': return { z: 1.04 + 0.11 * q, x: 0, y: 0 }
      case 'aleja': return { z: 1.15 - 0.11 * q, x: 0, y: 0 }
      case 'izquierda': return { z: 1.16, x: -0.9 + 1.8 * q, y: 0 }
      case 'derecha': return { z: 1.16, x: 0.9 - 1.8 * q, y: 0 }
      case 'sube': return { z: 1.16, x: 0, y: -0.9 + 1.8 * q }
      case 'baja': return { z: 1.16, x: 0, y: 0.9 - 1.8 * q }
      case 'temblor': return { z: 1.1, x: 0, y: 0, tiembla: 0.35 }
      default: return { z: clip ? 1 + 0.02 * q : 1.04 + 0.025 * q, x: 0, y: 0 }
    }
  }

  function cuadro(e, u) {
    const img = material.listo(fuente(e, u))
    ctx.fillStyle = '#0E0B16'
    ctx.fillRect(0, 0, W, H)
    if (!img) return
    const p = e.dura > 0 ? u / e.dura : 0
    const c = camara(e, p)
    const s = Math.max(W / img.naturalWidth, H / img.naturalHeight) * c.z
    const w = img.naturalWidth * s
    const h = img.naturalHeight * s
    let x = (W - w) / 2 + ((w - W) / 2) * c.x
    let y = (H - h) / 2 + ((h - H) / 2) * c.y
    // El temblor: de dos en dos, como un golpe dibujado. El de «impacto» se apaga en medio segundo.
    const golpe = e.efecto === 'impacto' ? 1 - t01(u / 0.5) : 0
    const fuerza = Math.max(golpe, c.tiembla || 0)
    if (fuerza > 0) {
      const r = rng(e.semilla + Math.floor(u * DIBUJOS) * 7919)
      const amp = Math.min(W, H) * 0.024 * fuerza
      x += (r() * 2 - 1) * amp
      y += (r() * 2 - 1) * amp
    }
    ctx.drawImage(img, x, y, w, h)
  }

  // ── Los efectos, por encima del cuadro ────────────────────────────────────────────────────────────────────────
  function lineas(e, u, fuerza = 1) {
    const dibujo = Math.floor(u * DIBUJOS)
    const r = rng(e.semilla + dibujo * 104729)
    const cx = W / 2
    const cy = vertical ? H * 0.45 : H / 2
    const hueco = Math.min(W, H) * 0.36
    ctx.save()
    ctx.globalAlpha = 0.85 * fuerza * t01(u / 0.12)
    ctx.fillStyle = '#FFFFFF'
    ctx.beginPath()
    for (let i = 0; i < 110; i++) {
      const a = (i / 110) * Math.PI * 2 + r() * 0.05
      const ancho = 0.004 + r() * 0.012
      const r0 = hueco * (1 + r() * 0.6)
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0)
      ctx.lineTo(cx + Math.cos(a - ancho) * diag, cy + Math.sin(a - ancho) * diag)
      ctx.lineTo(cx + Math.cos(a + ancho) * diag, cy + Math.sin(a + ancho) * diag)
      ctx.closePath()
    }
    ctx.fill()
    ctx.restore()
  }

  function brillos(e, u) {
    const dibujo = Math.floor(u * DIBUJOS)
    const r = rng(e.semilla)
    ctx.save()
    ctx.fillStyle = '#FFFFFF'
    for (let i = 0; i < 26; i++) {
      const x = r() * W
      const y = r() * H * (vertical ? 0.7 : 0.9) + H * 0.05
      const fase = r() * 6
      const tam = (0.008 + r() * 0.016) * Math.min(W, H) * Math.max(0, Math.sin(dibujo * 0.9 + fase))
      if (tam < 1) continue
      ctx.globalAlpha = 0.9
      ctx.beginPath()
      ctx.moveTo(x, y - tam)
      ctx.quadraticCurveTo(x, y, x + tam, y)
      ctx.quadraticCurveTo(x, y, x, y + tam)
      ctx.quadraticCurveTo(x, y, x - tam, y)
      ctx.quadraticCurveTo(x, y, x, y - tam)
      ctx.fill()
    }
    ctx.restore()
  }

  /** Lluvia, pétalos o nieve: cada partícula cae por su carril y se redibuja de dos en dos. */
  function particulas(e, u, tipo) {
    const t = Math.floor(u * DIBUJOS) / DIBUJOS
    const r = rng(e.semilla + 31)
    const n = tipo === 'lluvia' ? 150 : tipo === 'nieve' ? 90 : 42
    const min = Math.min(W, H)
    ctx.save()
    for (let i = 0; i < n; i++) {
      const x0 = r() * W * 1.3 - W * 0.15
      const vel = tipo === 'lluvia' ? H * (1.6 + r()) : H * (0.08 + r() * 0.1)
      const y = ((r() * H + vel * t) % (H * 1.1)) - H * 0.05
      if (tipo === 'lluvia') {
        const x = x0 - (y / H) * W * 0.12
        ctx.strokeStyle = 'rgba(220,232,255,0.55)'
        ctx.lineWidth = min * 0.0025
        ctx.beginPath()
        ctx.moveTo(x, y)
        ctx.lineTo(x - min * 0.012, y + min * 0.06)
        ctx.stroke()
      } else {
        const vaiven = Math.sin(t * (1 + r()) * 2 + i) * min * 0.03
        const x = x0 + vaiven + t * W * 0.04
        const tam = min * (tipo === 'nieve' ? 0.004 + r() * 0.006 : 0.009 + r() * 0.008)
        ctx.fillStyle = tipo === 'nieve' ? 'rgba(255,255,255,0.85)' : i % 3 ? 'rgba(255,183,203,0.92)' : 'rgba(255,240,245,0.95)'
        ctx.beginPath()
        if (tipo === 'nieve') ctx.arc(x, y, tam, 0, Math.PI * 2)
        else ctx.ellipse(x, y, tam, tam * 0.55, t * 2 + i, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.restore()
  }

  function efectos(e, u) {
    if (e.efecto === 'lineas') lineas(e, u)
    else if (e.efecto === 'impacto') {
      if (u < 0.6) lineas(e, u, 1 - t01((u - 0.3) / 0.3))
    } else if (e.efecto === 'brillo') brillos(e, u)
    else if (e.efecto) particulas(e, u, e.efecto)
    // Un viñeteado suave: la mirada al centro, como la luz de un fondo pintado.
    const v = ctx.createRadialGradient(W / 2, H * 0.46, Math.min(W, H) * 0.45, W / 2, H * 0.46, diag * 0.62)
    v.addColorStop(0, 'rgba(10,6,20,0)')
    v.addColorStop(1, 'rgba(10,6,20,0.34)')
    ctx.fillStyle = v
    ctx.fillRect(0, 0, W, H)
    // Los cortes: un destello blanco (y el golpe de «impacto»), o salir del negro.
    let blanco = 0
    if (e.efecto === 'impacto') blanco = u < 2 / fps ? 1 : 0
    if (e.corte === 'blanco') blanco = Math.max(blanco, 1 - t01(u / 0.22))
    if (blanco > 0) {
      ctx.fillStyle = `rgba(255,255,255,${blanco})`
      ctx.fillRect(0, 0, W, H)
    }
    if (e.corte === 'negro' && u < 0.4) {
      ctx.fillStyle = `rgba(0,0,0,${1 - salida(u / 0.4)})`
      ctx.fillRect(0, 0, W, H)
    }
  }

  // ── Los subtítulos ────────────────────────────────────────────────────────────────────────────────────────────
  const zonaSub = vertical
    ? { cx: W * 0.47, y: H * 0.64, ancho: W * 0.68, tope: 74 }
    : { cx: W / 2, y: H * 0.85, ancho: W * 0.7, tope: 64 }

  function subtitulos(t) {
    const s = plan.subtitulos.find((x) => t >= x.desde && t < x.hasta)
    if (!s) return
    const { px, lineas: ls } = encajar(ctx, s.palabras, zonaSub.ancho, 2, zonaSub.tope)
    const entra = salida((t - s.desde) / 0.12)
    ctx.save()
    ctx.translate(zonaSub.cx, zonaSub.y)
    ctx.scale(0.9 + 0.1 * entra, 0.9 + 0.1 * entra)
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.lineWidth = px * 0.2
    ctx.strokeStyle = TINTA
    const alto = px * 1.12
    ls.forEach((linea, k) => {
      const y = (k - (ls.length - 1) / 2) * alto
      const total = ctx.measureText(linea.map((x) => x.w).join(' ')).width
      let x = -total / 2
      linea.forEach((p, j) => {
        const txt = (j ? ' ' : '') + p.w
        const ancho = ctx.measureText(txt).width
        const actual = t >= p.s && !s.palabras.some((o) => o.s > p.s && t >= o.s)
        ctx.strokeText(txt, x, y)
        ctx.fillStyle = actual ? AMARILLO : '#FFFFFF'
        ctx.fillText(txt, x, y)
        x += ancho
      })
    })
    ctx.restore()
  }

  // ── El final: el último cuadro congelado y la tarjeta ─────────────────────────────────────────────────────────
  function tarjetaFinal(t) {
    const u = t - plan.final.desde
    ctx.save()
    ctx.fillStyle = `rgba(14,8,26,${0.45 * salida(u / 0.3)})`
    ctx.fillRect(0, 0, W, H)
    const palabras = plan.final.texto.split(/\s+/).map((w) => ({ w }))
    const { px, lineas: ls } = encajar(ctx, palabras, W * (vertical ? 0.62 : 0.4), 2, vertical ? 110 : 120)
    const x = W * (vertical ? 0.84 : 0.9) + (1 - salida(u / 0.25)) * W * 0.5
    const y0 = vertical ? H * 0.6 : H * 0.78
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.setTransform(1, 0, -0.18, 1, 0, 0)
    ls.forEach((l, k) => {
      const txt = l.map((p) => p.w).join(' ')
      const y = y0 + k * px * 1.1
      ctx.lineWidth = px * 0.22
      ctx.strokeStyle = TINTA
      ctx.strokeText(txt, x + y * 0.18, y)
      ctx.fillStyle = '#FFFFFF'
      ctx.fillText(txt, x + y * 0.18, y)
    })
    ctx.restore()
  }

  // ── La portada de respaldo (si la de IA no salió): su primer plano y el título enorme ───────────────────────────
  function titulo() {
    const palabras = plan.titulo.toUpperCase().split(/\s+/).map((w) => ({ w }))
    const caja = vertical ? { cx: W * 0.455, y: H * 0.27, ancho: W * 0.62 } : { cx: W * 0.26, y: H * 0.5, ancho: W * 0.4 }
    const { px, lineas: ls } = encajar(ctx, palabras, caja.ancho, 3, vertical ? 190 : 200)
    const fondo = ctx.createLinearGradient(0, vertical ? 0 : 0, vertical ? 0 : W * 0.55, vertical ? H * 0.5 : 0)
    fondo.addColorStop(0, 'rgba(14,8,26,0.65)')
    fondo.addColorStop(1, 'rgba(14,8,26,0)')
    ctx.fillStyle = fondo
    ctx.fillRect(0, 0, W, H)
    ctx.save()
    ctx.translate(caja.cx, caja.y)
    ctx.rotate(-0.05)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ls.forEach((l, k) => {
      const txt = l.map((p) => p.w).join(' ')
      const y = (k - (ls.length - 1) / 2) * px * 1.02
      ctx.fillStyle = ROSA
      ctx.fillText(txt, px * 0.06, y + px * 0.07)
      ctx.lineWidth = px * 0.16
      ctx.strokeStyle = TINTA
      ctx.strokeText(txt, 0, y)
      ctx.fillStyle = '#FFFFFF'
      ctx.fillText(txt, 0, y)
    })
    ctx.restore()
  }

  async function preparar(rutas) {
    await material.pedir(rutas.filter(Boolean))
  }

  return {
    duracion,
    async dibujar(t) {
      const enFinal = plan.final && t >= plan.final.desde
      const i = enFinal ? escenas.length - 1 : escenaEn(t)
      const e = escenas[i]
      const u = enFinal ? Math.max(0, plan.final.desde - e.desde - 1 / fps) : Math.max(0, t - e.desde)
      const siguiente = escenas[i + 1]
      await preparar([fuente(e, u), siguiente && fuente(siguiente, 0)])
      cuadro(e, u)
      efectos(e, u)
      if (enFinal) tarjetaFinal(t)
      else subtitulos(t)
    },
    async portada() {
      const e = escenas[plan.portada] || escenas[0]
      const u = e.dura * 0.6
      await preparar([fuente(e, u)])
      cuadro({ ...e, efecto: null, corte: 'corte', camara: 'quieta' }, u)
      titulo()
    },
  }
}
