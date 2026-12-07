// Dibuja un video Low-Poly en Chrome sin ventana: abre kit/pagina.html y pasa los cuadros a FFmpeg (`render-kit.mjs`).
const USO = `
Uso:
  node render.mjs <raíz> --plan revision/plan.json --salida revision/_imagen.mp4 [--sonido revision/_efectos.wav] [--voz]
  node render.mjs <raíz> --plan revision/plan.json --fotos 0,2.5,6 --carpeta revision/fotos [--muestras 8]
  node render.mjs <raíz> --estilo ref.js ...      un estilo suelto (la referencia tal cual), en vez del plan

<raíz>       la carpeta del proyecto: el plan y el estilo se leen de ahí.
--ancho/--alto  el cuadro (sin ellos, los del plan, o 1920×1080).
--muestras   sub-render por cuadro (sin él, los del estilo). --fps, 30.
--sonido     además, el sonido del estilo en un WAV; con --voz, en su mezcla para ir bajo una voz.
--fotos      solo esos segundos, en JPG, a --carpeta: para mirar el encuadre sin el render entero.
`
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SKILL = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BASE = process.env.SLOTH_SKILLS ? join(process.env.SLOTH_SKILLS, 'video-base', 'scripts') : join(SKILL, '..', 'video-base', 'scripts')
const url = (p) => 'file://' + p.replaceAll('\\', '/')
const { opciones, uso } = await import(url(join(BASE, 'ffmpeg.mjs')))
const { renderizarKit } = await import(url(join(BASE, 'render-kit.mjs')))

const o = opciones()
uso(o, 1, USO)
const raiz = resolve(o._[0])
const plan = o.plan ? JSON.parse(readFileSync(join(raiz, o.plan), 'utf8')) : null
const ancho = Number(o.ancho || plan?.ancho || 1920)
const alto = Number(o.alto || plan?.alto || 1080)
const consulta = new URLSearchParams({ ancho: String(ancho), alto: String(alto) })
if (o.plan) consulta.set('plan', '/p/' + o.plan.replaceAll('\\', '/'))
else if (o.estilo) consulta.set('estilo', '/p/' + o.estilo.replaceAll('\\', '/'))
else uso({ _: [] }, 1, USO)
if (o.muestras) consulta.set('muestras', o.muestras)

await renderizarKit({
  skill: SKILL,
  raiz,
  ancho,
  alto,
  fps: Number(o.fps || 30),
  consulta,
  opciones: o,
  espera: 600,
  mensajeEspera: 'la página no terminó de construir el mundo en 2 min',
  async antes({ chrome }) {
    const renderer = await chrome.evaluar('(() => { const g = document.createElement("canvas").getContext("webgl2"); const d = g && g.getExtension("WEBGL_debug_renderer_info"); return d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : "?" })()')
    for (const a of await chrome.evaluar('window.avisos')) console.log('⚠ ' + a)
    if (/SwiftShader|WARP|Basic Render/i.test(renderer)) console.log(`⚠ Chrome dibuja sin la tarjeta (${renderer}): va a tardar mucho más.`)
    if (o.sonido) {
      const b64 = await chrome.evaluar(`window.sonido(${o.voz ? 'true' : 'false'})`)
      mkdirSync(dirname(resolve(raiz, o.sonido)), { recursive: true })
      writeFileSync(resolve(raiz, o.sonido), Buffer.from(b64, 'base64'))
    }
    return ` con ${renderer}`
  }
})
