import assert from 'node:assert/strict'
import { basename, join } from 'node:path'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { chromiumDelSistema } from './chromium.ts'
import { bajarClip } from './flow/pagina.ts'
import type { CalidadClip } from '../shared/flow.ts'

// La descarga en 1080p (`bajarClip`) con un Chromium de verdad y un menú como el de Flow, sin Google: el clic derecho en
// la tarjeta abre «Descargar» y sus calidades; cada opción baja un archivo con su nombre, para saber cuál se eligió.

const exe = chromiumDelSistema(false)
const sin = { skip: exe ? false : 'no hay Chromium en esta máquina', timeout: 60_000 }

interface Menu {
  /** Las calidades del submenú; vacío, «Descargar» baja directo la de siempre. */
  calidades: string[]
  /** Si el submenú sale al pasar por encima (Material) o solo al pulsar «Descargar». */
  alPasar?: boolean
  /** Si pulsar «Descargar» baja la de siempre aunque tenga submenú. */
  directo?: boolean
  /** Lo que pasa al elegir 1080p: tarda un poco y baja, o sale un aviso de que falló. */
  escala?: 'baja' | 'falla'
  texto?: string
}

function pagina(m: Menu) {
  const nombre = (c: string) => (/1080/.test(c) ? 'clip-1080.mp4' : /720/.test(c) ? 'clip-720.mp4' : /4k/i.test(c) ? 'clip-4k.mp4' : 'clip.gif')
  const opcion = (c: string) => `<button role="menuitem" class="mat-mdc-menu-item" data-archivo="${nombre(c)}"><span>${c}</span></button>`
  return `
    <flow-tile-container><flow-video-tile style="display:block;width:200px;height:300px">Perezoso</flow-video-tile></flow-tile-container>
    <div role="menu" id="menu" hidden style="position:absolute;top:10px;left:220px">
      <button role="menuitem" id="descargar"><mat-icon>download</mat-icon><span>${m.texto ?? 'Descargar'}</span></button>
    </div>
    <div role="menu" id="sub" hidden style="position:absolute;top:10px;left:420px">${m.calidades.map(opcion).join('')}</div>
    <script>
      function bajar(archivo) {
        const a = document.createElement('a')
        a.href = URL.createObjectURL(new Blob(['mp4 ' + archivo], { type: 'video/mp4' }))
        a.download = archivo
        document.body.append(a)
        a.click()
        a.remove()
        menu.hidden = sub.hidden = true
      }
      document.querySelector('flow-tile-container').addEventListener('contextmenu', (e) => { e.preventDefault(); menu.hidden = false })
      ${m.alPasar && m.calidades.length ? "descargar.addEventListener('mouseenter', () => { sub.hidden = false })" : ''}
      descargar.addEventListener('click', () => {
        if (${JSON.stringify(!m.calidades.length || !!m.directo)}) return bajar('clip-720.mp4')
        sub.hidden = false
      })
      sub.addEventListener('click', (e) => {
        const b = e.target.closest('button')
        if (!b) return
        if (!/1080/.test(b.dataset.archivo)) return bajar(b.dataset.archivo)
        menu.hidden = sub.hidden = true
        if (${JSON.stringify(m.escala === 'falla')}) {
          setTimeout(() => { const s = document.createElement('mat-snack-bar-container'); s.textContent = 'Upscaling failed. Try again later.'; document.body.append(s) }, 400)
        } else setTimeout(() => bajar(b.dataset.archivo), 1500)
      })
    </script>`
}

async function probar(m: Menu, calidad: CalidadClip = '1080p') {
  const b = await chromium.launch({ executablePath: exe, headless: true })
  const carpeta = join(tmpdir(), `sloth-flow-calidad-${process.pid}-${Math.random().toString(36).slice(2)}`)
  try {
    const page = await b.newPage()
    await page.setContent(pagina(m))
    const pedida = { calidad }
    const hecho = await bajarClip(page, page.locator('flow-tile-container').first(), carpeta, pedida)
    return { archivo: basename(hecho.ruta), nota: hecho.nota, despues: pedida.calidad }
  } finally {
    await b.close()
    await rm(carpeta, { recursive: true, force: true })
  }
}

test('en 1080p se elige «Mejorado (1080p)» del submenú, no el 4K que gasta créditos, y se espera a que Flow lo suba', sin, async () => {
  const r = await probar({ calidades: ['GIF animado (270p)', 'Tamaño original (720p)', 'Mejorado (1080p)', 'Mejorado (4K)'], alPasar: true, escala: 'baja' })
  assert.deepEqual(r, { archivo: 'clip-1080.mp4', nota: undefined, despues: '1080p' })
})

test('con la cuenta en inglés y el submenú solo al pulsar «Download», también se elige «Upscaled (1080p)»', sin, async () => {
  const r = await probar({ texto: 'Download', calidades: ['Animated GIF (270p)', 'Original size (720p)', 'Upscaled (1080p)'], escala: 'baja' })
  assert.equal(r.archivo, 'clip-1080.mp4')
})

test('una cuenta sin 1080p (sin plan de pago) baja «Original size (720p)» de ese menú y lo dice', sin, async () => {
  const r = await probar({ texto: 'Download', calidades: ['Animated GIF (270p)', 'Original size (720p)'], alPasar: true })
  assert.equal(r.archivo, 'clip-720.mp4')
  assert.match(r.nota ?? '', /no ofrece 1080p a esta cuenta.*plan de pago/)
})

test('si «Descargar» baja directo, sin calidades, se queda con esa y lo dice, sin bajarla dos veces', sin, async () => {
  const r = await probar({ calidades: [] })
  assert.equal(r.archivo, 'clip-720.mp4')
  assert.match(r.nota ?? '', /no ofreció 1080p/)
})

test('si Flow no pudo subirlo a 1080p, baja la de 720p como siempre, lo dice y los reintentos ya no piden 1080p', sin, async () => {
  const r = await probar({ calidades: ['Tamaño original (720p)', 'Mejorado (1080p)'], alPasar: true, directo: true, escala: 'falla' })
  assert.equal(r.archivo, 'clip-720.mp4')
  assert.match(r.nota ?? '', /no pudo subirlo a 1080p: Upscaling failed/)
  assert.equal(r.despues, '720p')
})

test('en 720p se baja como siempre, sin buscar calidades', sin, async () => {
  const r = await probar({ calidades: [] }, '720p')
  assert.deepEqual(r, { archivo: 'clip-720.mp4', nota: undefined, despues: '720p' })
})
