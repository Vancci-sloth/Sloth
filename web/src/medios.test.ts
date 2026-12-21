import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { chromium } from 'playwright-core'
import { chromiumDelSistema } from '../../server/chromium.ts'

const exe = chromiumDelSistema(false)
test('Medios: el agente solo prepara el borrador, se pueden corregir tomas y el envío usa el hilo', { skip: !exe, timeout: 60_000 }, async (t) => {
  const app = await build({
    stdin: {
      contents: `import {createRoot} from 'react-dom/client'
        import {BotonMedios} from './Medios'
        createRoot(document.body).render(<BotonMedios hilo="hilo" agente="Local" />)`,
      loader: 'tsx', resolveDir: import.meta.dirname
    },
    bundle: true, write: false, jsx: 'automatic', outdir: 'dist', define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'silent'
  })
  const b = await chromium.launch({ executablePath: exe, headless: true })
  t.after(() => b.close())
  const p = await b.newPage({ viewport: { width: 390, height: 780 } })
  p.setDefaultTimeout(6000)
  const errores: string[] = []
  const pedidos: { hilo: string; escenas: { texto: string; voz: string }[] }[] = []
  p.on('pageerror', (e) => errores.push(e.message))
  await p.route('**/*', (r) => {
    const ruta = new URL(r.request().url()).pathname
    if (ruta === '/') return r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body></body></html>' })
    if (ruta === '/api/medios/actividad') return r.fulfill({ json: { pedidos: [], presupuesto: { gastado: 0, pendiente: 0 }, voces: ['Fola', 'Riko'] } })
    if (ruta === '/api/medios/redactar') return r.fulfill({ json: { escenas: ['Uno', 'Dos'] } })
    if (ruta === '/api/medios/generar') {
      pedidos.push(r.request().postDataJSON())
      return r.fulfill({ json: { pedidos: [{ id: 'a', numero: 1 }, { id: 'b', numero: 2 }] } })
    }
    return r.abort()
  })
  await p.goto('http://localhost/')
  for (const f of app.outputFiles) {
    if (f.path.endsWith('.css')) await p.addStyleTag({ content: f.text })
    if (f.path.endsWith('.js')) await p.addScriptTag({ content: f.text })
  }
  assert.deepEqual(errores, [])
  const boton = (name: string) => p.getByRole('button', { name, exact: true })
  await boton('Medios').click()
  await boton('Preparar escenas').click()
  await p.getByPlaceholder(/Describe el trabajo/).fill('Guion')
  await boton('Redactar con Local').click()
  await p.getByLabel('Texto de escena 2').fill('Dos corregido')
  assert.equal(pedidos.length, 0)
  await boton('Generar las 2 escenas').click()
  await p.getByText(/Pedido registrado/).waitFor()
  assert.equal(pedidos.length, 1)
  assert.equal(pedidos[0].hilo, 'hilo')
  assert.equal(pedidos[0].escenas[1].texto, 'Dos corregido')
  assert.equal(pedidos[0].escenas[1].voz, 'Fola')
  assert.deepEqual(errores, [])
})
