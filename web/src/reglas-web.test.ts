import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

/** Reglas de la interfaz que se cumplen solas (AGENTS.md y docs/agents/rendimiento.md), como `server/reglas-repo.test.ts`. */
const WEB = import.meta.dirname
/** Lo de la interfaz, sin los tests. */
const archivos = (filtro: RegExp, dir = WEB): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? e.name === 'node_modules' ? [] : archivos(filtro, join(dir, e.name))
      : filtro.test(e.name) && !e.name.includes('.test.') ? [join(dir, e.name)] : []
  )
const nombre = (ruta: string) => ruta.slice(WEB.length + 1).replaceAll('\\', '/')

test('lo que se anima sin fin va con steps(): una animación suave gasta CPU siempre', () => {
  for (const f of archivos(/\.(css|tsx?)$/)) {
    readFileSync(f, 'utf8')
      .split('\n')
      .forEach((linea, i) => {
        if (/\binfinite\b/.test(linea) && !/steps\(/.test(linea))
          assert.fail(`web/src/${nombre(f)}:${i + 1} anima sin fin sin steps(): ${linea.trim().slice(0, 120)}`)
      })
  }
})

test('el Markdown se dibuja solo con markdown.ts, que no deja pasar HTML', () => {
  for (const f of archivos(/\.tsx?$/).filter((f) => !f.endsWith('markdown.ts'))) {
    const src = readFileSync(f, 'utf8')
    assert.doesNotMatch(src, /from ['"]marked['"]|import\(['"]marked['"]\)/, `web/src/${nombre(f)} usa marked directo: usa markdown() de markdown.ts`)
    // El HTML que se pinta tal cual sale de markdown.ts; lo demás va como texto o se arma con el DOM.
    if (/dangerouslySetInnerHTML/.test(src))
      assert.match(src, /from ['"]\.\/markdown['"]/, `web/src/${nombre(f)} pinta HTML sin pasar por markdown.ts`)
  }
})
