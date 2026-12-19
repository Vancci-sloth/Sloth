import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Page } from 'playwright-core'
import type { SenalVigia } from '../shared/vigia.ts'
import { type Candidato, curador, listaParaIA, numeroDe, type PasoCurable, por, selectorDe } from './curar.ts'

/** Una página de mentira: `visibles` son los selectores que se ven; `candidatos`, lo que da `marcar`. */
function pagina(visibles: Set<string>, candidatos: Candidato[] = []) {
  const locator = (sel: string): unknown => ({
    first: () => locator(sel),
    isVisible: async () => visibles.has(sel),
    count: async () => (visibles.has(sel) ? 1 : 0),
    evaluate: async () => candidatos,
    sel
  })
  return { locator, getByRole: (rol: string, o: { name: RegExp }) => locator(`rol:${rol}:${o.name.source}`) } as unknown as Page
}

const PASO: PasoCurable = { servicio: 'aistudio', paso: 'descargar la voz', describe: 'el botón que descarga el audio', formas: [por.css('button.download-button'), por.rol('button', /^descargar$/i)], ia: true }

test('hallar: con la forma de hoy a la vista, la da sin avisar', async () => {
  const avisos: SenalVigia[] = []
  const c = curador({ archivo: join(mkdtempSync(join(tmpdir(), 'curar-')), 'curar.json'), alCurar: (s) => avisos.push(s) })
  const l = (await c.hallar(pagina(new Set(['button.download-button'])), PASO, 1000)) as unknown as { sel: string }
  assert.equal(l.sel, 'button.download-button')
  assert.equal(avisos.length, 0)
})

test('hallar: si la de hoy ya no está y una de respaldo sí, sigue y avisa una sola vez', async () => {
  const avisos: SenalVigia[] = []
  const c = curador({ archivo: join(mkdtempSync(join(tmpdir(), 'curar-')), 'curar.json'), alCurar: (s) => avisos.push(s) })
  const p = pagina(new Set(['rol:button:^descargar$']))
  const l = (await c.hallar(p, PASO, 600)) as unknown as { sel: string }
  assert.equal(l.sel, 'rol:button:^descargar$')
  await c.hallar(p, PASO, 600)
  assert.equal(avisos.length, 1)
  assert.equal(avisos[0].fuente, 'curada')
  assert.equal(avisos[0].servicio, 'aistudio')
  assert.match(avisos[0].mensaje, /button\.download-button» ya no está/)
})

test('hallar: sin ninguna forma, Haiku elige; se aprende y la siguiente vez no se le pregunta', async () => {
  const archivo = join(mkdtempSync(join(tmpdir(), 'curar-')), 'curar.json')
  const avisos: SenalVigia[] = []
  let preguntas = 0
  const candidatos: Candidato[] = [
    { n: 0, etiqueta: 'button', texto: 'Ejecutar' },
    { n: 1, etiqueta: 'button', texto: 'Bajar audio', clases: 'audio-save' }
  ]
  const visibles = new Set(['[data-sloth-curar="1"]', 'button.audio-save'])
  const c = curador({ archivo, alCurar: (s) => avisos.push(s), preguntar: async (describe, lista) => (preguntas++, assert.equal(describe, PASO.describe), assert.equal(lista.length, 2), 1) })
  const l = (await c.hallar(pagina(visibles, candidatos), PASO, 300)) as unknown as { sel: string }
  assert.equal(l.sel, '[data-sloth-curar="1"]')
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(archivo, 'utf8'))), ['aistudio:descargar la voz'])
  assert.match(avisos[0].mensaje, /Haiku lo halló como button\.audio-save/)

  // Otro curador (Sloth reiniciado) lee lo aprendido.
  const otro = curador({ archivo, alCurar: () => {}, preguntar: async () => (preguntas++, null) })
  const l2 = (await otro.hallar(pagina(new Set(['button.audio-save'])), PASO, 600)) as unknown as { sel: string }
  assert.equal(l2.sel, 'button.audio-save')
  assert.equal(preguntas, 1)
})

test('hallar: sin nada, falla como un tiempo vencido que dice qué esperaba', async () => {
  const c = curador({ archivo: '', alCurar: () => {} })
  await assert.rejects(c.hallar(pagina(new Set()), { ...PASO, ia: false }, 200), (e: Error) => e.name === 'TimeoutError' && /waiting for button\.download-button/.test(e.message))
})

test('hallar: un paso que gasta no le pregunta a Haiku', async () => {
  let preguntas = 0
  const c = curador({ archivo: '', alCurar: () => {}, preguntar: async () => (preguntas++, 0) })
  await assert.rejects(c.hallar(pagina(new Set(), [{ n: 0, etiqueta: 'button', texto: 'Run' }]), { ...PASO, ia: false }, 200))
  assert.equal(preguntas, 0)
})

test('selectorDe, listaParaIA y numeroDe', () => {
  assert.equal(selectorDe({ n: 0, etiqueta: 'button', texto: '', clases: 'download-button extra' }), 'button.download-button')
  assert.equal(selectorDe({ n: 0, etiqueta: 'button', texto: '', aria: 'Descargar "audio"' }), 'button[aria-label="Descargar \\"audio\\""]')
  assert.equal(selectorDe({ n: 0, etiqueta: 'button', texto: '', icono: 'download' }), 'button:has(mat-icon:text-is("download"))')
  assert.equal(selectorDe({ n: 0, etiqueta: 'button', texto: 'Descargar' }), null)
  const lista: Candidato[] = [{ n: 0, etiqueta: 'button', texto: 'Run', icono: 'play_arrow' }, { n: 3, etiqueta: 'a', texto: 'Docs' }]
  assert.equal(listaParaIA(lista), '0. <button> · texto «Run» · icono play_arrow\n3. <a> · texto «Docs»')
  assert.equal(numeroDe('3', lista), 3)
  assert.equal(numeroDe(' 0.', lista), 0)
  assert.equal(numeroDe('-', lista), null)
  assert.equal(numeroDe('7', lista), null)
})

test('listaParaIA no lleva el correo de la cuenta', () => {
  const l = listaParaIA([{ n: 8, etiqueta: 'a', texto: '', aria: 'Cuenta de Google: Ana (ana.perez@gmail.com)' }])
  assert.equal(l, '8. <a> · aria-label «Cuenta de Google: Ana (<correo>)»')
})
