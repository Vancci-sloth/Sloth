// Lo que va de las skills en la app que se vende (scripts/vender.mjs): nada de lo que .gitignore guarda solo en tu
// copia (poses, huellas, modelos 3D, memes, llaves) aunque esté en la carpeta al compilar en tu computadora.
//   node --import tsx --test scripts/vender.test.mjs
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import test from 'node:test'
import { archivosQueSeVenden, filtroVenta, REPO } from './vender.mjs'

/** Un repo de mentira con el .gitignore de verdad, dos cards y lo tuyo regado en sus skills. */
function repoDePrueba() {
  const raiz = mkdtempSync(join(tmpdir(), 'sloth-vender-'))
  const escribir = (ruta, texto = 'x') => {
    mkdirSync(dirname(join(raiz, ruta)), { recursive: true })
    writeFileSync(join(raiz, ruta), texto)
  }
  cpSync(join(REPO, '.gitignore'), join(raiz, '.gitignore'))
  escribir('cards.json', JSON.stringify([{ skill: 'video-el-diff' }, { skill: 'video-explicativo' }, { skill: 'reel-collage' }, {}]))
  const van = [
    'skills/video-el-diff/SKILL.md',
    'skills/video-el-diff/plantilla/public/img/grano.png',
    'skills/video-el-diff/plantilla/public/img/LEEME.md',
    'skills/video-explicativo/scripts/hacer.py',
    'skills/video-base/LEEME.md',
    'skills/modelos-3d/plantilla/moneda/moneda.tsx',
    'python/procesos/transcribir.py'
  ]
  const tuyos = [
    'skills/video-el-diff/plantilla/public/img/meme-del-dueno.png',
    'skills/video-explicativo/huellas/registro.jsonl',
    'skills/video-explicativo/huellas/hojas/video.jpg',
    'skills/video-explicativo/huellas/otra-cosa.json',
    'skills/video-explicativo/series/banco/temas.json',
    'skills/reel-collage/personaje/pose.png',
    'skills/modelos-3d/modelos/silla/silla.tsx',
    'skills/modelos-3d/visor/index.html',
    'skills/video-base/.env',
    'skills/video-base/scripts/llave.pem',
    'skills/video-base/scripts/__pycache__/x.pyc',
    'skills/no-es-de-card/SKILL.md'
  ]
  for (const r of [...van, ...tuyos]) escribir(r)
  execFileSync('git', ['init', '-q'], { cwd: raiz })
  return { raiz, van, tuyos }
}

test('la app no lleva nada de lo que .gitignore guarda solo en tu copia', (t) => {
  const { raiz, van } = repoDePrueba()
  t.after(() => rmSync(raiz, { recursive: true, force: true }))
  const lista = archivosQueSeVenden(raiz).map((f) => relative(raiz, f).replaceAll('\\', '/'))
  assert.deepEqual(lista.sort(), [...van].sort())
})

test('sin git, lo tuyo de la lista y las llaves tampoco van', (t) => {
  const { raiz, tuyos } = repoDePrueba()
  t.after(() => rmSync(raiz, { recursive: true, force: true }))
  const limpio = filtroVenta(raiz, new Set())
  // Lo que solo nombra .gitignore (los memes de El Diff) necesita git; lo demás sale igual.
  const sinGit = tuyos.filter((r) => !r.includes('/img/') && !r.includes('no-es-de-card') && !r.includes('/huellas/'))
  for (const r of sinGit) {
    const partes = r.split('/')
    const alguna = partes.some((_, i) => !limpio(join(raiz, ...partes.slice(0, i + 1))))
    assert.ok(alguna, `${r} iría en la app`)
  }
  assert.ok(!limpio(join(raiz, 'skills', 'video-explicativo', 'huellas')), 'la carpeta de huellas iría en la app')
})
