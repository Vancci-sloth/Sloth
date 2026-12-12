import assert from 'node:assert/strict'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

// Las piezas van a una carpeta de prueba: `agentes.ts` la lee al importarse.
const appdata = mkdtempSync(join(tmpdir(), 'sloth-agentes-'))
process.env.APPDATA = appdata
const { cabe, descartarRoto, masNueva, rutaAgente, versionVisible, entornoInstalacionNpm } = await import('./agentes.ts')
const { correr } = await import('./version.ts')
test('el instalador de agentes descarta la política de scripts heredada de npm start', () => {
  const env = { npm_config_allow_scripts: 'opencode-ai', NPM_CONFIG_ALLOW_SCRIPTS: 'otro', npm_config_registry: 'https://registro.example', PATH: 'bin' }
  const limpio = { ...env, ...entornoInstalacionNpm(env) }
  assert.equal(limpio.npm_config_allow_scripts, undefined)
  assert.equal(limpio.NPM_CONFIG_ALLOW_SCRIPTS, undefined)
  assert.equal(limpio.npm_config_registry, env.npm_config_registry)
  assert.equal(limpio.PATH, env.PATH)
  assert.equal(env.npm_config_allow_scripts, 'opencode-ai')
})
test('npm instala una pieza local sin EALLOWSCRIPTS con la política heredada saneada', async () => {
  const origen = join(appdata, 'pieza-local')
  const destino = join(appdata, 'instalacion-local')
  mkdirSync(origen, { recursive: true })
  mkdirSync(destino, { recursive: true })
  writeFileSync(join(origen, 'package.json'), JSON.stringify({ name: 'sloth-pieza-prueba', version: '1.0.0' }))
  const heredado = { ...process.env, npm_config_allow_scripts: 'opencode-ai' }
  await correr(`npm install --prefix "${destino}" --no-save --no-audit --no-fund --ignore-scripts --offline --install-links --package-lock=false "${origen}"`, destino, { ...heredado, ...entornoInstalacionNpm(heredado) })
  assert.ok(existsSync(join(destino, 'node_modules', 'sloth-pieza-prueba', 'package.json')))
})
test.after(() => rmSync(appdata, { recursive: true, force: true }))

// Grok no viene en la app: solo se busca en lo bajado.
const plataforma = `${process.platform}-${process.arch}`
const arm = process.platform === 'darwin' && process.arch === 'arm64'
const raiz = join(appdata, 'sloth', 'piezas', arm ? 'agentes-arm64' : 'agentes', 'grok')
const carpeta = join(raiz, '1.0.106')
const exe = join(carpeta, 'node_modules', '@xai-official', `grok-${plataforma}`, 'bin', process.platform === 'win32' ? 'grok.exe' : 'grok')

function bajado() {
  rmSync(raiz, { recursive: true, force: true })
  mkdirSync(join(exe, '..'), { recursive: true })
  writeFileSync(exe, 'a medias')
}

test('lo que se cortó a media descarga no cuenta como bajado', () => {
  bajado()
  assert.equal(rutaAgente('grok'), exe)
  writeFileSync(join(carpeta, '.bajando'), '')
  assert.equal(rutaAgente('grok'), null)
})

test('un programa que no arranca por no ser programa se borra; otro error, no', () => {
  bajado()
  assert.equal(descartarRoto('grok', Object.assign(new Error('spawn EBUSY'), { code: 'EBUSY' })), false)
  assert.equal(rutaAgente('grok'), exe)
  assert.equal(descartarRoto('grok', Object.assign(new Error('spawn EFTYPE'), { code: 'EFTYPE' })), true)
  assert.equal(existsSync(raiz), false)
  assert.equal(rutaAgente('grok'), null)
})

test('«Actualizar los agentes» solo sube dentro de las cifras que fija Sloth', () => {
  assert.equal(cabe('0.3.317', '0.3.311', 2), true)
  assert.equal(cabe('0.4.0', '0.3.311', 2), false)
  assert.equal(cabe('0.166.0', '0.164.0', 1), true)
  assert.equal(cabe('0.3.311', '0.3.311', 2), false)
  // Una de prueba no se ofrece: con ella puesta, la 0.3.318 de verdad ya no contaría como más nueva.
  assert.equal(cabe('0.3.318-beta.1', '0.3.311', 2), false)
  assert.equal(cabe('0.167.0-alpha.3', '0.164.0', 1), false)
  assert.equal(masNueva('0.3.10', '0.3.9'), true)
  assert.equal(masNueva('', '0.3.9'), false)
  assert.equal(masNueva('0.3.9', ''), true)
})

test('de Muse va el programa más nuevo por cifras: la 1.10 después de la 1.9', () => {
  const dir = join(appdata, 'sloth', 'piezas', arm ? 'agentes-arm64' : 'agentes', 'muse', 'muse')
  mkdirSync(dir, { recursive: true })
  const ext = process.platform === 'win32' ? '.exe' : ''
  for (const v of ['1.9.0-R2', '1.10.0-R1']) writeFileSync(join(dir, `muse-bin-${v}${ext}`), '')
  assert.equal(rutaAgente('muse'), join(dir, `muse-bin-1.10.0-R1${ext}`))
  rmSync(join(dir, '..'), { recursive: true, force: true })
})

test('de Claude Code va el más nuevo: el de la app o el que se actualizó', () => {
  const versiones = join(appdata, 'sloth', 'piezas', arm ? 'agentes-arm64' : 'agentes', 'claude', 'versiones')
  const bajar = (v: string) => {
    const dir = join(versiones, v)
    const paquete = join(dir, 'node_modules', '@anthropic-ai', `claude-agent-sdk-${plataforma}`)
    mkdirSync(paquete, { recursive: true })
    writeFileSync(join(paquete, 'package.json'), JSON.stringify({ version: v }))
    writeFileSync(join(paquete, process.platform === 'win32' ? 'claude.exe' : 'claude'), '')
    writeFileSync(join(dir, 'version.txt'), `2.${v}`)
    return join(paquete, process.platform === 'win32' ? 'claude.exe' : 'claude')
  }
  const app = rutaAgente('claude')
  // Una más vieja que la de la app no la tapa.
  bajar('0.0.1')
  assert.equal(rutaAgente('claude'), app)
  const nueva = bajar('99.0.0')
  assert.equal(rutaAgente('claude'), nueva)
  assert.equal(versionVisible('claude'), '2.99.0.0')
  rmSync(versiones, { recursive: true, force: true })
})

test('una actualización cortada (con .bajando de hace más de una hora) se borra; la reciente no', async () => {
  const { soltarViejas, BAJANDO_VIEJA } = await import('./agentes.ts')
  const versiones = join(appdata, 'sloth', 'piezas', arm ? 'agentes-arm64' : 'agentes', 'claude', 'versiones')
  const cortada = join(versiones, '0.0.7')
  const reciente = join(versiones, '0.0.8')
  for (const dir of [cortada, reciente]) {
    mkdirSync(join(dir, 'node_modules'), { recursive: true })
    writeFileSync(join(dir, '.bajando'), '')
  }
  const antes = new Date(Date.now() - BAJANDO_VIEJA - 60_000)
  utimesSync(join(cortada, '.bajando'), antes, antes)
  soltarViejas('claude')
  assert.equal(existsSync(cortada), false)
  // Otra Sloth que comparte la carpeta puede estar bajándola.
  assert.equal(existsSync(reciente), true)
  rmSync(versiones, { recursive: true, force: true })
})

test('omp: el que se instala con Sloth abierta se ve sin reiniciar, y manda sobre el que bajaría Sloth', async () => {
  const { buscarOmpDelSistema } = await import('./agentes.ts')
  const bin = join(appdata, 'bin-omp')
  mkdirSync(bin, { recursive: true })
  const antes = process.env.PATH
  process.env.PATH = [bin, antes].join(process.platform === 'win32' ? ';' : ':')
  try {
    const falso = join(bin, process.platform === 'win32' ? 'omp.exe' : 'omp')
    assert.notEqual(await buscarOmpDelSistema(), falso)
    // Uno que no arranca no cuenta; uno que dice su versión, sí (en Windows, el Node de las pruebas hace de omp).
    writeFileSync(falso, 'no soy un programa', { mode: 0o755 })
    assert.notEqual(await buscarOmpDelSistema(), falso)
    if (process.platform === 'win32') copyFileSync(process.execPath, falso)
    else writeFileSync(falso, '#!/bin/sh\necho omp/19.0.0\n', { mode: 0o755 })
    assert.equal(await buscarOmpDelSistema(), falso)
    assert.equal(rutaAgente('omp'), falso)
  } finally {
    process.env.PATH = antes
  }
})
