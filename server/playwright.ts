import type { Browser } from 'playwright-core'

/**
 * Se conecta por CDP a un navegador. Playwright se carga aquí, la primera vez que hace falta: importarlo al arrancar
 * costaba casi 400 ms de cada apertura de Sloth, aunque ese día no se publicara ni se generara ninguna voz.
 *
 * Al conectarse, Playwright manda `Browser.setDownloadBehavior` para preparar sus descargas; algunos navegadores
 * Chromium (o entornos sin gestión de contextos en CDP) responden «Browser context management is not supported.» y
 * tumban la conexión entera. Si pasa eso, se reintenta con `noDefaults: true` para omitir ese paso y conectar igual.
 */
export async function conectarCDP(direccion: string): Promise<Browser> {
  const { chromium } = await import('playwright-core')
  try {
    return await chromium.connectOverCDP(direccion)
  } catch (e) {
    if (!esErrorDeDescargaCDP(e)) throw e
    // `noDefaults` es opción interna de Playwright (la usa su propio MCP) que omite `Browser.setDownloadBehavior`.
    return chromium.connectOverCDP(direccion, { noDefaults: true } as Record<string, unknown>)
  }
}

export const esErrorDeDescargaCDP = (e: unknown) =>
  e instanceof Error && /Browser\.setDownloadBehavior/i.test(e.message)
