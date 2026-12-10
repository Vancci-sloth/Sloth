// Qué skills y qué archivos de ellas van en la app que se vende (scripts/compilar.mjs): las de cada card y la base,
// y los procesos de Python, sin nada tuyo. Para ver la lista sin compilar nada:
//   node scripts/vender.mjs
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')
/** Además de las de cada card: la base común de los estilos y la biblioteca de modelos 3D. */
export const SKILLS_BASE = ['video-base', 'modelos-3d']
/** Lo que no se copia de las skills ni de los procesos de Python. */
const BASURA = new Set(['__pycache__', 'node_modules', '.git', '.cache'])
/**
 * Lo tuyo dentro de las skills, que se llena solo con los videos de cada cliente: tus huellas, tus poses y el banco de
 * temas de las series, que cada estilo guarda en su `series/banco`. Va aunque no haya git (abajo).
 */
const TUYO = ['video-explicativo/huellas', 'reel-collage/personaje']
/** Las llaves, como en .gitignore: nunca viajan, las ignore git o no. */
const LLAVES = /^(\.env(\..*)?|\.dev\.vars)$|\.(p12|p8|pfx|cer|pem|key|mobileprovision|provisionprofile|certSigningRequest)$/i

/** Las skills que se venden: la base y la de cada card. */
export function skillsQueSeVenden(repo = REPO) {
  const cards = JSON.parse(readFileSync(join(repo, 'cards.json'), 'utf8'))
  return [...new Set([...SKILLS_BASE, ...cards.flatMap((c) => (c.skill ? [c.skill] : []))])]
}

/**
 * Lo que .gitignore deja fuera del repo en las skills y en los procesos de Python: tus memes y referencias (la carpeta
 * img de la plantilla de El Diff), tus llaves y lo que cada estilo aprende de tus videos. En GitHub no existe, porque la
 * copia es limpia; en tu computadora sí, y sin esto se colaba lo que la lista de arriba no nombra. Sin git (una copia
 * sin .git), vacía: queda la lista.
 */
export function ignoradas(repo = REPO) {
  try {
    const salida = execFileSync('git', ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--', 'skills', 'python'], {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 256 * 1024 * 1024
    })
    return new Set(salida.split('\0').filter(Boolean).map((r) => join(repo, r)))
  } catch (error) {
    console.warn(`Sin git no sé qué deja fuera .gitignore: solo quito lo que nombra scripts/vender.mjs. (${error.message.split('\n')[0]})`)
    return new Set()
  }
}

/** El filtro de `cpSync`: si `ruta` (una carpeta o un archivo de las skills o de python/procesos) va en la app. */
export function filtroVenta(repo = REPO, fuera = ignoradas(repo)) {
  const tuyo = TUYO.map((r) => join(repo, 'skills', r))
  const m3d = join(repo, 'skills', 'modelos-3d')
  /**
   * Tus modelos 3D también son tuyos: cada cliente empieza con la biblioteca vacía y hace los suyos. La moneda que trae
   * de protagonista la plantilla del explicativo va aparte (`modelos-3d/plantilla`), sin enseñarse. Los que llevaban las
   * versiones de antes los quita la app al actualizarse (electron/modelos-viejos.ts).
   */
  const modelos = join(m3d, 'modelos')
  const esBanco = (ruta) => basename(ruta) === 'banco' && basename(dirname(ruta)) === 'series'
  /** Su visor 3D también (y lo que deja un armado a medias): se arma de la biblioteca de cada quien (`modelos.py visor`). */
  const esVisor = (ruta) => dirname(ruta) === m3d && /^visor($|\.nuevo-|\.viejo-)/.test(basename(ruta))
  return (ruta) =>
    !BASURA.has(basename(ruta)) &&
    !LLAVES.test(basename(ruta)) &&
    !tuyo.includes(ruta) &&
    !esBanco(ruta) &&
    dirname(ruta) !== modelos &&
    !esVisor(ruta) &&
    !fuera.has(ruta)
}

/** Las carpetas que se copian, como las copia `cpSync`: el filtro se aplica también a cada carpeta. */
export function archivosQueSeVenden(repo = REPO, limpio = filtroVenta(repo)) {
  const archivos = []
  const recorrer = (carpeta) => {
    for (const e of readdirSync(carpeta, { withFileTypes: true })) {
      const ruta = join(carpeta, e.name)
      if (!limpio(ruta)) continue
      if (e.isDirectory()) recorrer(ruta)
      else archivos.push(ruta)
    }
  }
  for (const s of skillsQueSeVenden(repo)) recorrer(join(repo, 'skills', s))
  recorrer(join(repo, 'python', 'procesos'))
  return archivos
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const archivos = archivosQueSeVenden()
  const bytes = archivos.reduce((n, f) => n + statSync(f).size, 0)
  for (const f of archivos) console.log(relative(REPO, f).replaceAll('\\', '/'))
  console.log(`\n${archivos.length} archivos, ${(bytes / 1024 ** 2).toFixed(1)} MB`)
}
