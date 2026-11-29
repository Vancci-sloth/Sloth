import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Card } from '../shared/types.ts'
import { borrarSkill, carpetasDeEnlaces } from './skills.ts'

/**
 * Los estilos instalados de la comunidad (`origen.publicacion`) solo están en esta computadora mientras apoya a Sloth
 * (ADR 0030). Solo en la memoria no pueden vivir: los agentes y los scripts de un estilo (Python, Remotion) leen sus
 * archivos del disco. Lo que se hace:
 * - Al acabarse el apoyo (`sinApoyo` de `server/licencia.ts`), su skill se borra de `<app>/skills`, sin copia, con sus
 *   enlaces de Claude y Codex y lo que guardaron de ella en `data/skills-tuyas` las versiones de antes
 *   (`quitarDeLaComunidad`). Su card se queda, con candado (`Card.bloqueada`), y los videos hechos con él también. La de un
 *   estilo con un hilo trabajando espera a que acabe.
 * - Mientras apoya, la que falta (`faltan`) se baja otra vez de su publicación, que el cobro solo le da a quien apoya: al
 *   saberse que apoya y antes de un hilo con ese estilo (`server/index.ts`).
 * - No sale de aquí: ni como archivo (`/api/estilos/<card>/archivo`) ni en la copia de `server/respaldo.ts`, y al
 *   actualizarlo o borrarlo no se guarda la de antes. Tampoco se enlaza en ~/.claude/skills ni en Codex
 *   (`skillsDeLaTienda`): el Claude Code de cada quien no la encuentra fuera de Sloth, y Sloth le da su ruta al agente.
 * Mientras apoya, quien quiera puede copiar su carpeta: eso no lo frena ningún programa.
 */

/** Si la card es de un estilo instalado de la comunidad. */
export const deLaComunidad = (c: Pick<Card, 'tuya' | 'origen'>): boolean => !!c.tuya && !!c.origen?.publicacion

/** Las skills de los estilos de la comunidad, con sus cards (una duplicada comparte la suya). No cuenta la que usa otra card. */
function skillsDe(cards: Card[]): Map<string, Card[]> {
  const otras = new Set(cards.filter((c) => !deLaComunidad(c)).flatMap((c) => (c.skill ? [c.skill] : [])))
  const skills = new Map<string, Card[]>()
  for (const c of cards) if (deLaComunidad(c) && c.skill && !otras.has(c.skill)) skills.set(c.skill, [...(skills.get(c.skill) ?? []), c])
  return skills
}

/** Las cards de la comunidad cuya skill no está en `<app>/skills`, una por skill: mientras apoya, se baja otra vez. */
export const faltan = (app: string, cards: Card[]): Card[] =>
  [...skillsDe(cards)].filter(([s]) => !existsSync(join(app, 'skills', s, 'SKILL.md'))).map(([, suyas]) => suyas[0])

/**
 * Borra las skills de los estilos de la comunidad, menos la de una card con un hilo trabajando (`enUso`), con sus enlaces
 * y sus copias de `data/skills-tuyas`. Da las que borró.
 */
export function quitarDeLaComunidad(o: { app: string; cards: Card[]; enUso(cardId: string): boolean; enlaces?: string[] }): string[] {
  const quitadas: string[] = []
  const skills = skillsDe(o.cards)
  if (!skills.size) return quitadas
  const tuyas = join(o.app, 'data', 'skills-tuyas')
  const copias = existsSync(tuyas) ? readdirSync(tuyas) : []
  for (const [skill, suyas] of skills) {
    if (suyas.some((c) => o.enUso(c.id))) continue
    for (const c of copias) if (c.endsWith(` antes de actualizar ${skill}`) || c.endsWith(` estilo borrado ${skill}`)) rmSync(join(tuyas, c), { recursive: true, force: true })
    const habia = existsSync(join(o.app, 'skills', skill))
    if (borrarSkill(o.app, skill, o.enlaces ?? carpetasDeEnlaces()) && habia) quitadas.push(skill)
  }
  return quitadas
}
