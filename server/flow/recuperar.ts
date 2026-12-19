import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import type { Page } from 'playwright-core'
import type { RegistroFlow } from '../../shared/flow.ts'
import { pasoDePagina } from '../actividad-medios.ts'

const ejecutar = promisify(execFile)
export const firma = (texto: string) => createHash('sha256').update(texto.trim().replace(/\s+/g, ' ')).digest('hex')
export type Candidata = { clave: string; textos: string[]; indice: number; video: boolean; lista: boolean }
type Referencia = Pick<RegistroFlow, 'tipo' | 'tarjeta' | 'indicacion' | 'anteriores'>

/** La dirección de una miniatura puede llevar una firma temporal. Solo se guarda la huella de la ruta. */
export async function tarjetas(page: Page): Promise<Candidata[]> {
  const items = await page.locator('flow-tile-container').evaluateAll((tiles) => tiles.slice(0, 100).map((tile, indice) => {
    const texto = (tile as HTMLElement).innerText
    const imagen = tile.querySelector('img')
    const ruta = tile.getAttribute('data-media-id') || tile.querySelector('a[href*="/edit/"]')?.getAttribute('href') || imagen?.getAttribute('src') || tile.querySelector('video')?.getAttribute('poster')
    let identidad = ruta?.split(/[?#]/)[0] || ''
    if (ruta?.includes('?')) {
      try {
        const url = new URL(ruta, location.href)
        for (const nombre of ['mediaId', 'assetId', 'name', 'id']) {
          const valor = url.searchParams.get(nombre)
          if (valor) { identidad += '?' + nombre + '=' + valor; break }
        }
      } catch { identidad = '' }
    }
    // Las miniaturas con URL temporal también pueden llevar el identificador en la imagen.
    if (!identidad || /^(blob|data):/.test(identidad)) identidad = imagen?.getAttribute('data-media-id') ?? ''
    const video = !!tile.querySelector('flow-video-tile, video') || /play_(?:arrow|circle)/.test(texto)
    const lista = !tile.querySelector('flow-pending-tile') && !/\d+\s*%/.test(texto) && (video || (!!imagen?.naturalWidth && !imagen.src.startsWith('data:')))
    const textos = [...texto.split('\n'), imagen?.alt, ...[...tile.querySelectorAll('[title], [aria-label]')].flatMap((e) => [e.getAttribute('title'), e.getAttribute('aria-label')])]
    return { ruta: identidad, textos: textos.filter((s): s is string => !!s), video, lista, indice }
  }))
  return items.map(({ ruta, textos, ...info }) => ({ ...info, textos: textos.map(firma), clave: ruta && !ruta.startsWith('blob:') ? firma(ruta) : '' }))
}

export function coincidentes(r: Referencia, lista: Candidata[]) {
  const posibles = lista.filter((x) => x.lista && x.video === (r.tipo === 'video') && x.clave && !r.anteriores?.includes(x.clave))
  const exactas = posibles.filter((x) => x.clave === r.tarjeta)
  if (r.tarjeta) return exactas
  return posibles.filter((x) => r.indicacion && x.textos.includes(r.indicacion))
}

/** Solo en la pestaña que hizo el envío. Flow carga más tarjetas al final mientras genera.
 * Si se conserva el comienzo anterior en el mismo orden, solo cuenta lo insertado delante. */
export function recienCreada(r: Referencia, lista: Candidata[]) {
  const exactas = coincidentes(r, lista)
  if (exactas.length) return exactas.length === 1 ? exactas[0] : undefined
  const primera = lista[0]
  const antes = r.anteriores ?? []
  if (!primera?.lista || !primera.clave || primera.video !== (r.tipo === 'video') || antes.includes(primera.clave)) return
  if (lista.slice(1).some((x) => x.clave === primera.clave)) return
  const inicio = antes.slice(0, 3)
  if (inicio.length >= 2 && inicio.every((clave, i) => lista[i + 1]?.clave === clave)) return primera
  if (!lista.slice(1).some((x) => x.clave && !antes.includes(x.clave))) return primera
}

export async function buscarResultado(page: Page, r: RegistroFlow, elegir?: string, automatica = false) {
  if (!r.proyecto || !/^https:\/\/flow\.google\.com\/(?:[^?#]*\/)?project\//.test(r.proyecto)) throw new Error('Este pedido no tiene proyecto guardado. Ábrelo en Flow.')
  await page.goto(r.proyecto, { waitUntil: 'domcontentloaded', timeout: 45_000 })
  await page.locator('flow-tile-container').first().waitFor({ timeout: 20_000 })
  // Las tarjetas aparecen antes de que termine de cargar la primera miniatura.
  await page.waitForFunction(() => {
    const tile = document.querySelector('flow-tile-container')
    return !!tile?.querySelector('flow-pending-tile, flow-video-tile, video') || !!tile?.querySelector('img')?.naturalWidth
  }, null, { timeout: 10_000 }).catch(() => {})
  await pasoDePagina(page, 'Buscando la creación')
  if (page.url().split(/[?#]/)[0] !== r.proyecto.split(/[?#]/)[0]) throw new Error('Cambió el proyecto de Flow.')
  const todas = await tarjetas(page)
  const seguras = coincidentes(r, todas)
  const candidatas = (seguras.length ? seguras : todas).filter((x) => x.lista && x.video === (r.tipo === 'video') && x.clave && todas.filter((y) => y.clave === x.clave).length === 1)
  const elegida = elegir ? candidatas.find((x) => x.clave === elegir) : seguras.length === 1 && candidatas.includes(seguras[0]) ? seguras[0] : undefined
  if (automatica && (!r.tarjeta || elegida?.clave !== r.tarjeta)) throw new Error('No se reconoce la creación original.')
  const tile = (i: number) => page.locator('flow-tile-container').nth(i)
  if (elegida) {
    const actual = (await tarjetas(page))[elegida.indice]
    if (actual?.clave !== elegida.clave || !actual.lista) throw new Error('Cambió la galería. Vuelve a buscar el archivo.')
    return { tarjeta: tile(elegida.indice), clave: elegida.clave }
  }
  const opciones = []
  for (const x of candidatas.slice(0, 6)) {
    const foto = await tile(x.indice).screenshot({ type: 'jpeg', quality: 45, timeout: 3000 }).catch(() => null)
    if (foto && (await tarjetas(page))[x.indice]?.clave === x.clave) opciones.push({ clave: x.clave, foto: 'data:image/jpeg;base64,' + foto.toString('base64') })
  }
  if (!opciones.length) throw new Error('No hay resultados que se puedan identificar. Comprueba el proyecto en Flow. No se volvió a generar.')
  return { opciones }
}

/** Solo se prueba el archivo local que ya bajó. Si falta FFmpeg se conserva el original. */
export async function revisarVideo(ruta: string, formato: string, segundos: number, resolucion?: string) {
  const opciones = { windowsHide: true, timeout: 45_000 }
  try {
    const { stdout } = await ejecutar('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height:format=duration', '-of', 'json', ruta], opciones)
    const info = JSON.parse(stdout) as { streams: { codec_type: string; width: number; height: number }[]; format: { duration: string } }
    const video = info.streams.find((s) => s.codec_type === 'video')
    if (!video || !(Number(info.format.duration) > 0)) throw new Error('El MP4 no tiene video o duración.')
    await ejecutar('ffmpeg', ['-nostdin', '-v', 'error', '-xerror', '-i', ruta, '-map', '0:v:0', '-map', '0:a?', '-f', 'null', '-'], opciones)
    const [w, h] = formato.split(':').map(Number)
    const avisos: string[] = []
    if (Math.abs(video.width / video.height - w/h) > 0.04) avisos.push('proporción diferente')
    if (Math.abs(Number(info.format.duration) - segundos) > 0.6) avisos.push('duración diferente')
    if (resolucion && Math.min(video.width, video.height) < parseInt(resolucion) - 8) avisos.push('menor resolución')
    if (!info.streams.some((s) => s.codec_type === 'audio')) avisos.push('sin pista de audio')
    return avisos.length ? 'Revisa el video: ' + avisos.join(', ') : undefined
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return 'Instala FFmpeg para comprobar el video descargado.'
    throw new Error('El video no pasó la comprobación local. Recupera la descarga sin volver a generar.')
  }
}
