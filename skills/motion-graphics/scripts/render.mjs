// Dibuja el video en Chrome sin ventana: abre kit/pagina.html con el plan y pasa los cuadros a FFmpeg (`render-kit.mjs`).
const USO = `
Uso:
  node render.mjs <raíz> --plan revision/plan.json --salida revision/_imagen.mp4 [--fps 30]
  node render.mjs <raíz> --plan revision/plan.json --portada revision/portada-estilo.png
  node render.mjs <raíz> --plan revision/plan.json --fotos 0,1.9,3.8 --carpeta revision/fotos
  node render.mjs <raíz> --plan revision/plan.json --semillas 4:7.46,7:13.1   material/semilla-<n>.jpg

<raíz>       la carpeta del video: el plan se lee de ahí.
--fps        30 si no se dice (el plan manda).
--fotos      solo esos segundos, en JPG: para mirar un encuadre sin el render entero.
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
const plan = JSON.parse(readFileSync(join(raiz, o.plan || 'revision/plan.json'), 'utf8'))

await renderizarKit({
  skill: SKILL,
  raiz,
  ancho: plan.ancho,
  alto: plan.alto,
  fps: Number(o.fps || plan.fps || 30),
  consulta: new URLSearchParams({ plan: '/p/' + (o.plan || 'revision/plan.json').replaceAll('\\', '/') }),
  opciones: o,
  async extra({ chrome, dura }) {
    if (o.portada) {
      await chrome.evaluar('window.portada()')
      const { imagen } = await chrome.capturar('png')
      const destino = resolve(raiz, o.portada)
      mkdirSync(dirname(destino), { recursive: true })
      writeFileSync(destino, await imagen)
      console.log(`✓ portada del estilo en ${o.portada}`)
      return true
    }
    if (o.semillas) {
      // El cuadro del que arranca un clip: Flow lo anima desde ahí y la pieza no salta al entrar al material.
      const carpeta = resolve(raiz, 'material')
      mkdirSync(carpeta, { recursive: true })
      for (const par of String(o.semillas).split(',')) {
        const [n, t] = par.split(':')
        await chrome.evaluar(`semilla(${Math.min(Number(t), dura)})`)
        const { imagen } = await chrome.capturar('jpeg', 95)
        writeFileSync(join(carpeta, `semilla-${n}.jpg`), await imagen)
      }
      console.log(`✓ ${String(o.semillas).split(',').length} semilla(s) en material/`)
      return true
    }
    return false
  },
  sinAccion: () => uso({ _: [] }, 1, USO)
})
