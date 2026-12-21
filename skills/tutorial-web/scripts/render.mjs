// Dibuja el tutorial en Chrome sin ventana: abre kit/pagina.html con el plan y pasa los cuadros a FFmpeg
// (`render-kit.mjs` de video-base, el mismo de Low-Poly y Motion Graphics).
const USO = `
Uso:
  node render.mjs <raíz> --plan revision/plan.json --salida revision/_imagen.mp4 [--fps 30]
  node render.mjs <raíz> --plan revision/plan.json --fotos 0,1.5,3 --carpeta revision/fotos

<raíz>   la carpeta del video: el plan y las capturas se leen de ahí.
--fotos  solo esos segundos, en JPG: para mirar un paso sin el render entero.
`
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const SKILL = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const BASE = process.env.SLOTH_SKILLS ? join(process.env.SLOTH_SKILLS, 'video-base', 'scripts') : join(SKILL, '..', 'video-base', 'scripts')
const { opciones, uso } = await import(pathToFileURL(join(BASE, 'ffmpeg.mjs')).href)
const { renderizarKit } = await import(pathToFileURL(join(BASE, 'render-kit.mjs')).href)

const o = opciones()
uso(o, 1, USO)
const raiz = resolve(o._[0])
const ruta = (o.plan || 'revision/plan.json').replaceAll('\\', '/')
const plan = JSON.parse(readFileSync(join(raiz, ruta), 'utf8'))
const medidas = JSON.parse(readFileSync(join(SKILL, 'kit', 'medidas.json'), 'utf8'))[plan.formato]

await renderizarKit({
  skill: SKILL,
  raiz,
  ancho: medidas.ancho,
  alto: medidas.alto,
  fps: Number(o.fps || 30),
  consulta: new URLSearchParams({ plan: '/p/' + ruta }),
  opciones: o,
  sinAccion: () => uso({ _: [] }, 1, USO)
})
