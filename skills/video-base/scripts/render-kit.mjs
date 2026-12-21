// Dibuja un kit HTML (`kit/pagina.html` con `seek(t)` y `window.DURATION`) en Chrome sin ventana y lo pasa a FFmpeg.
// Lo comparten `motion-graphics`, `video-low-poly` y `video-anime` (ver sus `scripts/render.mjs`).
import { createServer } from 'node:http'
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, extname, join, resolve, sep } from 'node:path'
import { abrirChrome } from './chrome.mjs'
import { ajustesH264, codificadorH264, escribir, ffmpegTubo } from './ffmpeg.mjs'

const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2' }

/**
 * Arranca un servidor local de solo lectura (`/kit/` → `kit`, `/p/` → `raiz`), abre Chrome sin ventana en
 * `/kit/pagina.html?<consulta>`, espera `window.listo`, y ejecuta `--fotos`, `--salida` o el manejador `antes`/`extra`.
 */
export async function renderizarKit({ skill, raiz, ancho, alto, fps, consulta, opciones: o, espera = 150, mensajeEspera = 'la página no cargó en 30 s', antes, extra, sinAccion }) {
  const servidor = createServer((req, res) => {
    const ruta = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    const [, zona, ...resto] = ruta.split('/')
    const base = zona === 'kit' ? join(skill, 'kit') : zona === 'p' ? raiz : null
    const archivo = base && resolve(base, ...resto)
    if (!archivo || !(archivo + sep).startsWith(base + sep) || !existsSync(archivo) || !statSync(archivo).isFile()) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, { 'content-type': TIPOS[extname(archivo)] || 'application/octet-stream', 'cache-control': 'no-store' })
    createReadStream(archivo).pipe(res)
  })
  await new Promise((r) => servidor.listen(0, '127.0.0.1', r))
  const puerto = servidor.address().port

  const inicio = Date.now()
  const chrome = await abrirChrome({ ancho, alto, gpu: 'si-hay' })
  let salida = 0
  try {
    await chrome.enviar('Page.navigate', { url: `http://127.0.0.1:${puerto}/kit/pagina.html?${consulta}` })
    for (let i = 0; ; i++) {
      const estado = await chrome.evaluar('window.listo ? "listo" : window.fallo || ""').catch(() => '')
      if (estado === 'listo') break
      if (estado) throw new Error('la página falló:\n' + estado)
      if (i > espera) throw new Error(mensajeEspera)
      await new Promise((r) => setTimeout(r, 200))
    }
    const dura = await chrome.evaluar('window.DURATION')
    const sufijo = (await antes?.({ chrome, dura })) || ''

    if (await extra?.({ chrome, dura })) {
      // Manejado por la skill (p. ej. --portada o --semillas).
    } else if (o.fotos) {
      const carpeta = resolve(raiz, o.carpeta || 'revision/fotos')
      mkdirSync(carpeta, { recursive: true })
      for (const t of String(o.fotos).split(',').map(Number)) {
        await chrome.evaluar(`seek(${Math.min(t, dura)})`)
        const { imagen } = await chrome.capturar('jpeg', 92)
        writeFileSync(join(carpeta, `t${t.toFixed(2).padStart(6, '0')}.jpg`), await imagen)
      }
      console.log(`✓ ${String(o.fotos).split(',').length} fotos en ${carpeta} (${((Date.now() - inicio) / 1000).toFixed(0)} s)`)
    } else if (o.salida) {
      const n = Math.round(dura * fps)
      const destino = resolve(raiz, o.salida)
      mkdirSync(dirname(destino), { recursive: true })
      const cod = codificadorH264()
      const { p, fin } = ffmpegTubo(['-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-', ...ajustesH264(cod, 14),
        '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', destino])
      // La captura de un cuadro se comprime mientras la página ya dibuja el siguiente.
      let antesImg = null
      let avisado = Date.now()
      for (let i = 0; i < n; i++) {
        await chrome.evaluar(`seek(${i / fps})`)
        const { imagen } = await chrome.capturar('jpeg', 95)
        if (antesImg) await escribir(p, await antesImg)
        antesImg = imagen
        if (Date.now() - avisado > 15000) {
          avisado = Date.now()
          const s = (Date.now() - inicio) / 1000
          console.log(`  render: cuadro ${i + 1} de ${n} (${s.toFixed(0)} s; faltan ~${((s / (i + 1)) * (n - i - 1)).toFixed(0)} s)`)
        }
      }
      if (antesImg) await escribir(p, await antesImg)
      p.stdin.end()
      await fin
      console.log(`✓ ${n} cuadros (${dura.toFixed(2)} s) en ${((Date.now() - inicio) / 1000).toFixed(0)} s${sufijo}`)
    } else {
      sinAccion?.()
    }
  } catch (e) {
    console.error('✗ render: ' + (e.message || e))
    salida = 1
  } finally {
    await chrome.cerrar()
    servidor.close()
  }
  process.exit(salida)
}
