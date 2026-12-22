/**
 * Abre el servidor de la app que se vende con la caché de compilación de Node: su código ya leído queda en
 * `data/cache-node` de un arranque a otro (13 % menos procesador hasta quedar listo). `scripts/compilar.mjs` lo copia tal
 * cual y lo corre `scripts/start.mjs`; el repo va con tsx.
 */
import { readdirSync, readFileSync, rmSync } from 'node:fs'
import { enableCompileCache, flushCompileCache } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const APP = join(dirname(fileURLToPath(import.meta.url)), '..')
const CACHE = join(APP, 'data', 'cache-node')
const { version } = JSON.parse(readFileSync(join(APP, 'package.json'), 'utf8'))
enableCompileCache(join(CACHE, version))

await import('./index.mjs')

// Node la guarda al salir, y a Sloth se le cierra de golpe: se guarda ya abierta. La de otra versión no sirve.
setTimeout(() => {
  try {
    flushCompileCache()
    for (const v of readdirSync(CACHE)) if (v !== version) rmSync(join(CACHE, v), { recursive: true, force: true })
  } catch {
    // Es solo un atajo: sin ella, el servidor arranca como siempre.
  }
}, 20_000).unref()
