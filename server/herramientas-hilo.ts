import { navegadorAgente } from './navegador-agente.ts'
import { mcpVoz } from './voz/index.ts'
import { mcpFlow } from './flow/index.ts'
import { mcpMeta } from './meta/index.ts'

/** Registro común. El hilo lo indica Sloth, nunca el texto que genera el modelo. */
export function herramientasHilo(lote?: boolean, hilo?: string) {
  return { ...navegadorAgente(lote, hilo), ...mcpVoz(hilo), ...mcpFlow(hilo), ...mcpMeta(hilo) }
}
