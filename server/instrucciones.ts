import { OPCIONES, UN_VIDEO_POR_HILO } from './claude.ts'
import { mcpVoz } from './voz/index.ts'
import { mcpFlow } from './flow/index.ts'
import { mcpMeta } from './meta/index.ts'
import { navegadorAgente, USA_EL_NAVEGADOR } from './navegador-agente.ts'
import { conSkill, SKILLS } from './skills.ts'
import { conSobreTi } from './sobre-ti.ts'

/**
 * Lo que La Fábrica le dice a los agentes que no son Claude (Codex lo recibe en `developerInstructions`; OpenCode, Grok,
 * Antigravity, Cursor, Muse y Pi, como instrucciones de su sesión o al principio del primer mensaje): los botones de las
 * respuestas, el español, sin preguntas interactivas, dónde están las skills de La Fábrica, un video por hilo, que el navegador
 * es el suyo y lo que el usuario contó de sí (`sobre-ti.ts`), que se lee al empezar cada hilo.
 */
export const instrucciones = () => conSobreTi(INSTRUCCIONES)
const INSTRUCCIONES = `${OPCIONES}
La interfaz y tus respuestas van en español, también lo que dices mientras trabajas (en una prueba con Big Pickle, las notas de avance salían en inglés). Haz las preguntas en mensajes normales, sin herramientas de preguntas interactivas. Las skills de La Fábrica están en ${SKILLS}. La skill invocada es siempre la de la ruta que da el mensaje (la de un estilo de la comunidad está fuera de esa carpeta): si ves otra con el mismo nombre, es una copia vieja y no se usa. Respeta la skill invocada y lee sus referencias cuando hagan falta.
${UN_VIDEO_POR_HILO}
${USA_EL_NAVEGADOR}`

/** El mensaje con la skill que invoca, por su ruta, como con Codex y OpenCode (`skills.ts`). */
export { conSkill }

/** El MCP de stdio, como lo dan `navegadorAgente` y `mcpVoz`. */
interface McpLocal {
  command: string
  args?: string[]
  env?: Record<string, string>
}

/**
 * Los MCP de La Fábrica para el agente de un hilo: su navegador, la voz de AI Studio y Google Flow. Las herramientas de Ideas corren
 * dentro del servidor de La Fábrica: como con Codex, solo llegan a Claude.
 */
export function mcpSloth(lote?: boolean, hilo?: string): Record<string, McpLocal> {
  const todos = { ...navegadorAgente(lote, hilo), ...mcpVoz(), ...mcpFlow(), ...mcpMeta() } as Record<string, { command: string; args?: string[]; env?: Record<string, string | undefined> }>
  return Object.fromEntries(
    Object.entries(todos).map(([nombre, s]) => [
      nombre,
      { command: s.command, args: s.args ?? [], env: Object.fromEntries(Object.entries(s.env ?? {}).filter((e): e is [string, string] => typeof e[1] === 'string')) }
    ])
  )
}
