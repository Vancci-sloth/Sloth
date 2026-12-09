import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

// skills.ts fija ~/.claude/skills al cargarse: el inicio va a una carpeta de prueba antes de importarlo.
const casa = mkdtempSync(join(tmpdir(), 'sloth-skills-'))
process.env.HOME = casa
process.env.USERPROFILE = casa
// Y las skills como las trae La Fábrica, que `guardarSkillTuya` no toca.
const originales = mkdtempSync(join(tmpdir(), 'sloth-originales-'))
mkdirSync(join(originales, 'video-base'))
process.env.SLOTH_SKILLS_ORIGINALES = originales
const { enlazarSkills, enlazarSkillsCodex, guardarSkillTuya, marcasDe } = await import('./skills.ts')

test('Codex lee las mismas skills que Claude, y una copia vieja sale de sus carpetas', (t) => {
  t.after(() => rmSync(casa, { recursive: true, force: true }))
  const app = join(casa, 'app')
  for (const s of ['video-el-diff', 'reel-collage', 'otra']) {
    mkdirSync(join(app, 'skills', s), { recursive: true })
    writeFileSync(join(app, 'skills', s, 'SKILL.md'), `# ${s} de ahora`)
  }
  mkdirSync(join(app, 'skills', 'video-base'))
  writeFileSync(join(app, 'skills', 'LEEME.md'), '')
  enlazarSkills(app)
  const codex = join(casa, '.codex')
  const agents = join(casa, '.agents')
  // Una copia vieja suelta en cada carpeta, un enlace a otro sitio y una skill propia de Codex con otro nombre.
  for (const base of [codex, agents]) {
    mkdirSync(join(base, 'skills', 'video-el-diff'), { recursive: true })
    writeFileSync(join(base, 'skills', 'video-el-diff', 'SKILL.md'), '# vieja')
  }
  mkdirSync(join(casa, 'otro-sitio'))
  writeFileSync(join(casa, 'otro-sitio', 'SKILL.md'), '# de otro sitio')
  symlinkSync(join(casa, 'otro-sitio'), join(codex, 'skills', 'reel-collage'), 'junction')
  mkdirSync(join(codex, 'skills', 'propia'))

  enlazarSkillsCodex(app, [codex, agents])
  enlazarSkillsCodex(app, [codex, agents])

  for (const base of [codex, agents]) {
    for (const s of ['video-el-diff', 'reel-collage', 'otra']) {
      assert.equal(realpathSync(join(base, 'skills', s)), realpathSync(join(app, 'skills', s)))
      assert.equal(readFileSync(join(base, 'skills', s, 'SKILL.md'), 'utf8'), `# ${s} de ahora`)
    }
    assert.equal(realpathSync(join(base, 'skills', 'video-base')), realpathSync(join(app, 'skills', 'video-base')))
    assert.ok(!existsSync(join(base, 'skills', 'LEEME.md')))
    const viejas = readdirSync(join(base, 'skills-viejas'))
    assert.equal(viejas.length, 1)
    assert.equal(readFileSync(join(base, 'skills-viejas', viejas[0], 'SKILL.md'), 'utf8'), '# vieja')
  }
  assert.ok(existsSync(join(codex, 'skills', 'propia')))
  assert.ok(existsSync(join(casa, 'otro-sitio', 'SKILL.md')))
})

test('borrar un estilo tuyo guarda su skill en una copia y quita sus enlaces, sin tocar las de La Fábrica', (t) => {
  const raiz = mkdtempSync(join(tmpdir(), 'sloth-tuya-'))
  t.after(() => rmSync(raiz, { recursive: true, force: true }))
  t.after(() => rmSync(originales, { recursive: true, force: true }))
  const app = join(raiz, 'app')
  for (const s of ['mio', 'video-base']) {
    mkdirSync(join(app, 'skills', s), { recursive: true })
    writeFileSync(join(app, 'skills', s, 'SKILL.md'), `# ${s}`)
  }
  const enlaces = join(raiz, 'enlaces')
  mkdirSync(enlaces)
  for (const s of ['mio', 'video-base']) symlinkSync(join(app, 'skills', s), join(enlaces, s), 'junction')

  const copia = guardarSkillTuya(app, 'mio', join(app, 'data'), [enlaces])
  assert.ok(copia && /estilo borrado mio$/.test(copia))
  assert.equal(readFileSync(join(copia, 'mio', 'SKILL.md'), 'utf8'), '# mio')
  assert.ok(!existsSync(join(app, 'skills', 'mio')))
  assert.ok(!readdirSync(enlaces).includes('mio'))

  assert.equal(guardarSkillTuya(app, 'video-base', join(app, 'data'), [enlaces]), undefined)
  assert.ok(existsSync(join(app, 'skills', 'video-base', 'SKILL.md')))
  assert.ok(existsSync(join(enlaces, 'video-base', 'SKILL.md')))
})

test('las marcas de una card: la de siempre (marca.json) y una por canal en marcas/', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'sloth-marcas-'))
  assert.deepEqual(marcasDe(cwd), { base: undefined, otras: [] })
  writeFileSync(join(cwd, 'marca.json'), JSON.stringify({ cierre: { nombre: '@tech' } }))
  assert.deepEqual(marcasDe(cwd), { base: '@tech', otras: [] })
  mkdirSync(join(cwd, 'marcas'))
  writeFileSync(join(cwd, 'marcas', 'Cocina.json'), '{}')
  writeFileSync(join(cwd, 'marcas', 'Autos.json'), '{}')
  writeFileSync(join(cwd, 'marcas', 'notas.txt'), '')
  assert.deepEqual(marcasDe(cwd), { base: '@tech', otras: ['Autos', 'Cocina'] })
  rmSync(cwd, { recursive: true })
})

test('un estilo de la tienda no se enlaza donde lo buscan Claude y Codex, y se le quita el enlace que ya tenía', (t) => {
  t.after(() => rmSync(casa, { recursive: true, force: true }))
  const app = join(casa, 'app-tienda')
  for (const s of ['de-tienda', 'mio']) {
    mkdirSync(join(app, 'skills', s), { recursive: true })
    writeFileSync(join(app, 'skills', s, 'SKILL.md'), `# ${s}`)
  }
  const claude = join(casa, '.claude', 'skills')
  const codex = join(casa, '.codex-tienda')
  // Lo que dejó una versión de antes, que sí lo enlazaba.
  enlazarSkills(app)
  enlazarSkillsCodex(app, [codex])
  assert.ok(existsSync(join(claude, 'de-tienda', 'SKILL.md')) && existsSync(join(codex, 'skills', 'de-tienda', 'SKILL.md')))

  mkdirSync(join(app, 'data'), { recursive: true })
  writeFileSync(join(app, 'data', 'tus-cards.json'), JSON.stringify([{ id: 'de-tienda', skill: 'de-tienda', origen: { publicacion: 'abc', sloth: '0.5.0' } }, { id: 'mio', origen: { sloth: '0.5.0' } }]))
  enlazarSkills(app)
  enlazarSkillsCodex(app, [codex])
  assert.ok(!existsSync(join(claude, 'de-tienda')) && !existsSync(join(codex, 'skills', 'de-tienda')))
  assert.ok(existsSync(join(claude, 'mio', 'SKILL.md')) && existsSync(join(codex, 'skills', 'mio', 'SKILL.md')))
  assert.ok(existsSync(join(app, 'skills', 'de-tienda', 'SKILL.md')), 'la skill se queda en la app')
})
