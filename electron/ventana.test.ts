import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Carga un main.cjs con un `electron` de mentira: lo que da rutas da la carpeta de prueba, `whenReady` nunca termina y lo
 * demás es una función que no hace nada. Así corre todo lo de arriba de cada módulo, que es donde tronaba la 0.5.3
 * («The "path" argument must be of type string … Received undefined», antes de abrir ninguna ventana).
 */
const CARGAR = `
const Module = require('node:module')
const [archivo, carpeta] = process.argv.slice(2)
process.resourcesPath = carpeta
const textos = { getPath: carpeta, getAppPath: carpeta, getVersion: '0.0.0', getName: 'La Fábrica', getLocale: 'es-MX', getSystemLocale: 'es-MX' }
const hacer = (nombre) =>
  new Proxy(function () {}, {
    get: (_, p) => (p === 'then' ? undefined : p === Symbol.toPrimitive ? () => '' : typeof p === 'string' ? hacer(p) : undefined),
    apply: () => (nombre === 'whenReady' ? new Promise(() => {}) : nombre in textos ? textos[nombre] : /^(is|has|request)/.test(nombre) ? true : hacer('')),
    construct: () => hacer('')
  })
const original = Module._load
Module._load = function (pedido, ...resto) {
  return pedido === 'electron' ? hacer('electron') : original.call(this, pedido, ...resto)
}
const truena = (e) => {
  console.log('TRUENA: ' + String(e && e.stack))
  process.exit(1)
}
process.on('uncaughtException', truena)
process.on('unhandledRejection', truena)
try {
  require(archivo)
} catch (e) {
  truena(e)
}
setTimeout(() => (console.log('carga sin tronar'), process.exit(0)), 1000)
`

test('la ventana de Electron (main.cjs) se carga sin tronar, armada como en el instalador', () => {
  const carpeta = mkdtempSync(join(tmpdir(), 'sloth-ventana-'))
  try {
    const electron = pathToFileURL(join(REPO, 'scripts', 'electron.mjs')).href
    const armar = spawnSync(process.execPath, ['--input-type=module', '-e', `import { armarVentana } from ${JSON.stringify(electron)}; await armarVentana(${JSON.stringify(carpeta)})`], { encoding: 'utf8' })
    assert.equal(armar.status, 0, armar.stderr)
    writeFileSync(join(carpeta, 'cargar.cjs'), CARGAR)
    // Todo lo de esta computadora, en la carpeta de prueba: cargarla no toca La Fábrica instalada ni sus skills.
    const { ELECTRON_RUN_AS_NODE: _, ...env } = process.env
    const aparte = { ...env, APPDATA: carpeta, LOCALAPPDATA: carpeta, USERPROFILE: carpeta, HOME: carpeta, XDG_CONFIG_HOME: carpeta, SLOTH_APP: carpeta, PORT: '4999' }
    const r = spawnSync(process.execPath, [join(carpeta, 'cargar.cjs'), join(carpeta, 'main.cjs'), carpeta], { cwd: carpeta, env: aparte, encoding: 'utf8', timeout: 30_000 })
    assert.match(r.stdout, /carga sin tronar/, `${r.stdout}${r.stderr}`)
  } finally {
    rmSync(carpeta, { recursive: true, force: true })
  }
})
