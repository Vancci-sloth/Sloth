import type { AgentEvent } from './types.ts'

/**
 * Los eventos sin lo retirado (`retira`), para quien junta lo que dijo el agente a partir del historial. Un `retira`
 * solo alcanza a lo que va antes de él, como en la pantalla (`web/src/items.ts`).
 */
export function sinRetirados<T extends AgentEvent | null>(events: T[]): T[] {
  if (!events.some((e) => e?.t === 'retira')) return events
  const fuera = new Set<string>()
  const quedan: T[] = []
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]
    if (e?.t === 'retira') for (const id of e.ids) fuera.add(id)
    if (!((e?.t === 'text' || e?.t === 'thinking') && fuera.has(e.id))) quedan.push(e)
  }
  return quedan.reverse()
}
