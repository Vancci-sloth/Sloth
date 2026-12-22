import assert from 'node:assert/strict'
import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { encontrados } from './glob.ts'

const RAROS = [
  ...['guion.md', 'GUION.md', './guion.md', 'guion.md/', 'guion.md/*', 'Guión final.md', 'no.md', 'no/x.md', 'out', 'out/', 'OUT/Final.mp4', 'out//a.mp4', 'out\\a.mp4', 'out/../guion.md', '../*', '..', '.', ''],
  ...['*', '*.md', '.*', '.git/*', 'out/*', 'out/*.mp4', 'OUT/*.MP4', './out/*.mp4', 'out/.*', 'out/!(_*|render*).mp4', 'out/[ab].mp4', 'out/?.mp4', 'out/+(a|b).mp4', 'out/a*', 'no/*.mp4', '*/a.mp4', '*/*.mp4'],
  ...['out/{a,final}.mp4', '{guion.md,out/*.mp4}', '**', '**/*.mp4', 'out/**', 'out/**.mp4', 'enlace/*.mp4', 'enlace/a.mp4', 'enlace', 'e*', 'out/[corchete].mp4', 'out/[[]corchete].mp4', 'out/#x.mp4', 'out/#*', '!*.md', '#*']
]

test('encuentra lo mismo que globSync, en el mismo orden', () => {
  // Un nivel más adentro: `../*` no debe ver los temporales de otras pruebas, que van y vienen.
  const base = mkdtempSync(join(tmpdir(), 'glob-'))
  const d = join(base, 'raiz')
  try {
    for (const c of ['out/sub', '.git', 'fuentes/material/dos', 'cuadros', 'clips', 'portada', 'revision', 'fuera']) mkdirSync(join(d, c), { recursive: true })
    for (const f of ['guion.md', 'Guión final.md', 'portada.png', 'material.md', '.git/x', 'out/final.mp4', 'out/a.mp4', 'out/b.MP4', 'out/_c.mp4', 'out/.d.mp4', 'out/render-1.mp4', 'out/reel-x.mp4', 'out/[corchete].mp4', 'out/#x.mp4', 'out/sub/e.mp4', 'cuadros/esc-1.jpg', 'cuadros/esc-10.jpg', 'cuadros/esc-2.jpg', 'clips/esc-1.mp4', 'portada/uno.png', 'fuentes/material/uno.png', 'fuentes/material/dos/tres.jpg', 'fuera/a.mp4', 'fuera/z.mp4'])
      writeFileSync(join(d, f), 'x')
    // Una carpeta enlazada a otro sitio (en Windows, una unión, que no pide permisos).
    symlinkSync(join(d, 'fuera'), join(d, 'enlace'), 'junction')
    // Los de las cards de verdad, y los de forma rara.
    const cards = JSON.parse(readFileSync(new URL('../cards.json', import.meta.url), 'utf8')) as { etapas?: { listo: string; muestra?: string }[] }[]
    const deCards = cards.flatMap((c) => (c.etapas ?? []).flatMap((e) => [e.listo, e.muestra])).filter((g): g is string => !!g)
    assert.ok(deCards.length > 20)
    for (const g of new Set([...RAROS, ...deCards])) {
      const antes = globSync(g, { cwd: d }).filter((r) => statSync(join(d, r), { throwIfNoEntry: false }))
      assert.deepEqual(encontrados(d, g).map((a) => a.ruta), antes.map((r) => r.replaceAll('\\', '/')), JSON.stringify(g))
    }
  } finally {
    rmSync(base, { recursive: true, force: true })
  }
})
