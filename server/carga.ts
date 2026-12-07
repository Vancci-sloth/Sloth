import { cpus, freemem, totalmem } from 'node:os'
import { avisoDeCarga, cuantoAguanta, type Carga } from '../shared/limites.ts'

/**
 * La carga de la máquina (ADR 0011): cuántas cosas hace Sloth a la vez, sumando todas las secciones, y cómo están la
 * memoria y el procesador. De aquí sale el aviso de sobrecarga (`avisoDeCarga`, `shared/limites.ts`): antes de lanzar
 * otra cosa lo pregunta `index.ts`, y si ya se pasó lo dice el vigía de abajo. Avisa, no frena.
 */

/** Lo que cuenta cada sección: cuántas cosas suyas trabajan y cómo se dicen una y varias. */
export interface Seccion {
  cuantas(): number
  una: string
  varias: string
}

/** Cuánto trabajó el procesador entre dos lecturas de `os.cpus()`, de 0 a 1. */
export function usoDeCpu(antes: ReturnType<typeof cpus>, ahora: ReturnType<typeof cpus>): number {
  let ocupado = 0
  let total = 0
  for (let i = 0; i < ahora.length; i++) {
    const a = antes[i]?.times
    const b = ahora[i].times
    if (!a) continue
    const todo = b.user + b.nice + b.sys + b.irq + b.idle - (a.user + a.nice + a.sys + a.irq + a.idle)
    total += todo
    ocupado += todo - (b.idle - a.idle)
  }
  return total > 0 ? Math.min(1, Math.max(0, ocupado / total)) : 0
}

/**
 * El aviso antes de lanzar `nuevas` cosas más, solo para quien puede preguntar: la interfaz lo dice con la cabecera
 * `x-sloth-avisa`, y con `x-sloth-seguir` que ya dijeron que sí. Los scripts de las skills y los MCP no mandan
 * ninguna, y nunca se quedan sin hacer lo suyo por esto.
 */
export function avisoAlLanzar(cabeceras: Record<string, string | string[] | undefined>, carga: Carga, nuevas = 1): string | undefined {
  return cabeceras['x-sloth-avisa'] === '1' && cabeceras['x-sloth-seguir'] !== '1' ? avisoDeCarga(carga, nuevas) : undefined
}

/** Cada cuánto mira el vigía, y cuántas lecturas del procesador promedia (medio minuto). */
const CADA = 10_000
const LECTURAS = 3
/** Cuántas miradas seguidas pasadas hacen falta para avisar (un pico no cuenta) y cuánto se calla tras un aviso. */
const SEGUIDAS = 2
const CALLADO = 5 * 60_000

const MAQUINA = { cpus, freemem, totalmem, plataforma: process.platform as string, ahora: Date.now }

export function vigiaDeCarga(secciones: Seccion[], avisar: (aviso: string | null) => void, medir: typeof MAQUINA = MAQUINA) {
  let ultima = medir.cpus()
  const usos: number[] = []
  let pasadas = 0
  let avisado = false
  let ultimoAviso = -Infinity

  function carga(): Carga {
    const cuentas = secciones.map((s) => ({ n: s.cuantas(), s })).filter((x) => x.n > 0)
    const memoria = medir.totalmem()
    return {
      trabajando: cuentas.map(({ n, s }) => (n === 1 ? s.una : `${n} ${s.varias}`)),
      cuantas: cuentas.reduce((t, x) => t + x.n, 0),
      aguanta: cuantoAguanta(medir.cpus().length, memoria),
      // En Mac `freemem` no cuenta la caché y se queda baja siempre (docs/agents/rendimiento.md): ahí no se mira.
      ...(medir.plataforma === 'darwin' ? {} : { libre: medir.freemem() }),
      memoria,
      cpu: usos.length ? usos.reduce((a, b) => a + b, 0) / usos.length : 0
    }
  }

  /** Una mirada: apunta el procesador y, si la carga lleva pasada un rato, avisa una vez; al volver a lo normal, lo retira. */
  function mirar() {
    const ahora = medir.cpus()
    usos.push(usoDeCpu(ultima, ahora))
    if (usos.length > LECTURAS) usos.shift()
    ultima = ahora
    const aviso = avisoDeCarga(carga())
    pasadas = aviso ? pasadas + 1 : 0
    if (aviso && !avisado && pasadas >= SEGUIDAS && medir.ahora() - ultimoAviso >= CALLADO) {
      avisado = true
      ultimoAviso = medir.ahora()
      avisar(aviso)
    } else if (!aviso && avisado) {
      avisado = false
      avisar(null)
    }
  }

  const reloj = setInterval(mirar, CADA)
  reloj.unref()
  return { carga, mirar, parar: () => clearInterval(reloj) }
}
