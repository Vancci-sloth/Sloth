// Arma la ventana de La Fábrica (electron/): main.cjs y preload.cjs, con esbuild. Lo usan `npm run compilar` (para la app que
// se vende) y `npm start` (para abrir el repo en esa misma ventana, con `abrirVentana`).
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Deja en `salida` main.cjs y preload.cjs. `macFirmada`: la de Mac va firmada por Apple y se actualiza sola. `mac12`: es
 * la de macOS 12, con su propia última versión y su aviso al abrirla.
 */
export async function armarVentana(salida, { macFirmada = false, mac12 = false } = {}) {
  const comun = {
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node24',
    external: ['electron', 'koffi', 'bufferutil', 'utf-8-validate'],
    define: { __MAC_FIRMADA__: String(macFirmada), __MAC12__: String(mac12) },
    logLevel: 'warning'
  }
  const hechos = await Promise.all([
    build({ ...comun, entryPoints: [join(REPO, 'electron', 'main.ts')], outfile: join(salida, 'main.cjs') }),
    build({ ...comun, entryPoints: [join(REPO, 'electron', 'preload.ts')], outfile: join(salida, 'preload.cjs') })
  ])
  // En CJS `import.meta` es `{}`: un módulo del servidor que calcula su carpeta con `import.meta.url` al cargarse tumba la
  // ventana al abrir («The "path" argument must be of type string», la 0.5.3). esbuild solo lo avisa; aquí no pasa.
  const malos = [...new Set(hechos.flatMap((r) => r.warnings).filter((w) => /import\.meta/.test(w.text)).map((w) => w.location?.file ?? '?'))]
  if (malos.length)
    throw new Error(`La ventana de Electron trae módulos que usan import.meta, que en CJS no existe y la tumba al abrir: ${malos.join(', ')}. Que electron/ no los importe, ni de paso.`)
}

const salida = join(REPO, 'node_modules', '.cache', 'sloth-ventana')
let preparada
/** Se prepara junto al servidor; abrir la ventana no vuelve a compilarla. */
export function prepararVentana() {
  return preparada ??= armarVentana(salida).catch((error) => {
    preparada = undefined
    throw error
  })
}

/**
 * Abre la interfaz del repo (`url`) en la ventana de La Fábrica. `false` si Electron no está (falta `npm install`): quien llama
 * abre Edge, como antes.
 */
export async function abrirVentana(url) {
  let electron
  try {
    electron = createRequire(import.meta.url)('electron')
  } catch {
    return false
  }
  await prepararVentana()
  // Si quien lanza La Fábrica corre dentro de otra app de Electron (un editor), esto haría de electron.exe un Node.
  const { ELECTRON_RUN_AS_NODE, ...env } = process.env
  const ventana = spawn(electron, [join(salida, 'main.cjs')], { detached: true, stdio: ['ignore', 'ignore', 'inherit'], env: { ...env, SLOTH_VENTANA: url, SLOTH_APP: REPO } })
  await new Promise((ok, fallo) => {
    ventana.once('spawn', ok)
    ventana.once('error', fallo)
  })
  ventana.on('error', (error) => console.error(`No se pudo mantener la ventana de La Fábrica: ${error.message}`))
  ventana.on('exit', (codigo) => {
    if (codigo) console.error(`La ventana de La Fábrica se cerró con código ${codigo}. Puedes abrir ${url} en el navegador.`)
  })
  ventana.unref()
  return true
}
