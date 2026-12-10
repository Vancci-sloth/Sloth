import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

/**
 * Los hilos se guían por `docs/agents/*.md`: una ruta o un `npm run` que ya no existe los manda al lugar equivocado.
 * Se revisa lo que va entre comillas invertidas y empieza por una carpeta del repo (o por una skill, como
 * `video-base/scripts/chrome.mjs`). Un `scripts/…` suelto vale si está en la raíz o en alguna skill. Los ADR no entran:
 * son historia y pueden nombrar lo que ya se quitó.
 */
const REPO = join(import.meta.dirname, '..')
const DOCS = join(REPO, 'docs', 'agents')
const RAICES = ['server', 'web', 'shared', 'electron', 'scripts', 'licencias', 'movil', 'nube', 'skills', 'python', 'docs', '.github', '.devcontainer']
/** Rutas de otro repo (la página de venta vive en `Vancci-sloth/vancci-web`). */
const AJENAS = ['web/public/sloth']

const skills = readdirSync(join(REPO, 'skills'))
const existe = (ruta: string) =>
  existsSync(join(REPO, ruta)) || skills.some((s) => existsSync(join(REPO, 'skills', s, ruta))) || existsSync(join(REPO, 'movil', ruta))

function* citas() {
  for (const f of readdirSync(DOCS).filter((f) => f.endsWith('.md')))
    for (const [i, linea] of readFileSync(join(DOCS, f), 'utf8').split('\n').entries())
      for (const m of linea.matchAll(/`([^`\n]+)`/g)) yield { donde: `docs/agents/${f}:${i + 1}`, texto: m[1].trim() }
}

test('las rutas que nombran docs/agents/*.md existen', () => {
  const faltan: string[] = []
  for (const { donde, texto } of citas()) {
    if (/\s/.test(texto)) continue
    const ruta = texto.replace(/[:#?].*$/, '').replace(/\(.*$/, '').replace(/\/$/, '')
    if (!ruta.includes('/') || /[*<>{}$~…]|\.\.\./.test(ruta) || AJENAS.some((a) => ruta.startsWith(a))) continue
    const primero = ruta.split('/')[0]
    if (!RAICES.includes(primero) && !skills.includes(primero)) continue
    if (!(skills.includes(primero) ? existsSync(join(REPO, 'skills', ruta)) || existe(ruta) : existe(ruta))) faltan.push(`${donde} ${ruta}`)
  }
  assert.deepEqual(faltan, [], 'Rutas que ya no existen: corrige el doc o quita la mención')
})

test('los `npm run` que nombran docs/agents/*.md están en package.json', () => {
  const scripts = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8')).scripts
  const faltan = [...citas()].flatMap(({ donde, texto }) => {
    const m = /^npm run ([\w:-]+)/.exec(texto)
    return m && !scripts[m[1]] ? [`${donde} ${texto}`] : []
  })
  assert.deepEqual(faltan, [], 'Scripts de npm que no existen')
})
