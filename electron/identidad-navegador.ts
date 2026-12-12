/**
 * Cómo se presenta el navegador integrado a los sitios (`navegador.ts`): como el Chrome que lleva dentro, sin el nombre de
 * la app ni `Electron/`, que muchos no dejan entrar. Sale del de T3 Code (`apps/desktop/src/preview/BrowserSession.ts`, MIT).
 */

/** El User-Agent reducido de Chrome sobre este motor: el de Electron sin la app ni `Electron/`, y solo la versión mayor. */
export const agenteChrome = (nativo: string, chrome: string): string =>
  nativo.replace(/\(KHTML, like Gecko\) .* Safari\/537\.36$/, `(KHTML, like Gecko) Chrome/${Number.parseInt(chrome, 10)}.0.0.0 Safari/537.36`)

const RELLENO = [' ', '(', ':', '-', '.', '/', ')', ';', '=', '?', '_']
const VERSIONES_RELLENO = ['8', '99', '24']

/**
 * Las marcas (`Sec-CH-UA`) que el motor ya manda en cada `fetch` de la página, para ponerlas también al abrirla: Electron
 * no las manda en las navegaciones, y hay sitios que rechazan una que llega sin ellas. Es la lista de Chromium sin marca
 * propia, como la arma Electron.
 */
export function marcasChrome(chrome: string, sistema: NodeJS.Platform): Record<string, string> {
  const mayor = Number.parseInt(chrome, 10)
  const relleno = `"Not${RELLENO[mayor % 11]}A${RELLENO[(mayor + 1) % 11]}Brand";v="${VERSIONES_RELLENO[mayor % 3]}"`
  const chromium = `"Chromium";v="${mayor}"`
  return {
    'sec-ch-ua': mayor % 2 === 0 ? `${relleno}, ${chromium}` : `${chromium}, ${relleno}`,
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': `"${sistema === 'darwin' ? 'macOS' : sistema === 'win32' ? 'Windows' : 'Linux'}"`
  }
}

/** Si a esa dirección el motor le mandaría las marcas: https o esta computadora. */
export function conMarcas(direccion: string): boolean {
  try {
    const { protocol, hostname } = new URL(direccion)
    if (protocol === 'https:') return true
    return protocol === 'http:' && (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(hostname))
  } catch {
    return false
  }
}

/**
 * Las cabeceras de una petición, con las marcas si es abrir una página o un marco y no las trae; `null`: van como están.
 */
export function cabecerasConMarcas(
  peticion: { url: string; resourceType: string; requestHeaders: Record<string, string> },
  marcas: Record<string, string>
): Record<string, string> | null {
  if (peticion.resourceType !== 'mainFrame' && peticion.resourceType !== 'subFrame') return null
  if (Object.keys(peticion.requestHeaders).some((n) => n.toLowerCase() === 'sec-ch-ua') || !conMarcas(peticion.url)) return null
  return { ...peticion.requestHeaders, ...marcas }
}
