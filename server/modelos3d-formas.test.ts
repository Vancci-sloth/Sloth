// Las formas orgánicas de los modelos 3D (skills/modelos-3d/formas.ts) usan `three`, que este repo no tiene: sus pruebas
// (formas.test.ts, al lado) corren en una carpeta temporal con un enlace a los módulos compartidos de los videos
// explicativos. Sin ellos (una máquina sin ningún video, la CI) se saltan. El enlace se quita con `rmdirSync`, que no
// borra lo de dentro.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmdirSync, rmSync, symlinkSync, unlinkSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const SKILL = fileURLToPath(new URL('../skills/modelos-3d/', import.meta.url))

/** Los node_modules compartidos de los videos explicativos que traen three (espacio.py de video-base). */
function modulos(): string | undefined {
  const casa = join(process.env.LOCALAPPDATA ?? join(homedir(), '.cache'), 'sloth-modulos')
  if (!existsSync(casa)) return undefined
  return readdirSync(casa)
    .filter((n) => n.startsWith('video-explicativo-'))
    .map((n) => join(casa, n, 'node_modules'))
    .find((nm) => existsSync(join(nm, 'three', 'package.json')))
}

test('formas.ts da mallas cerradas, hacia fuera, iguales cada vez y rápidas', (t) => {
  const nm = modulos()
  if (!nm) return t.skip('sin los módulos de los videos explicativos (three): los baja el primer video')
  const tmp = mkdtempSync(join(tmpdir(), 'formas-3d-'))
  const enlace = join(tmp, 'node_modules')
  try {
    for (const f of ['formas.ts', 'formas.test.ts']) copyFileSync(join(SKILL, f), join(tmp, f))
    symlinkSync(nm, enlace, 'junction')
    // Sin NODE_TEST_CONTEXT: con él, un `node --test` lanzado desde otra prueba no corre nada y sale bien.
    const { NODE_TEST_CONTEXT: _, ...env } = process.env
    const r = spawnSync(process.execPath, ['--import', import.meta.resolve('tsx'), '--test', 'formas.test.ts'], { cwd: tmp, encoding: 'utf8', env })
    assert.equal(r.status, 0, `${r.error ?? ''}\n${r.stdout}\n${r.stderr}`)
    assert.match(r.stdout, /pass [1-9]/, r.stdout)
    assert.match(r.stdout, /fail 0/, r.stdout)
  } finally {
    if (existsSync(enlace)) process.platform === 'win32' ? rmdirSync(enlace) : unlinkSync(enlace)
    rmSync(tmp, { recursive: true, force: true })
  }
})
