/**
 * Relojes para lo que un agente puede dejar colgado: una petición que nadie contesta, un «Detener» sin acuse. Los usan
 * Claude (`server/claude.ts`), Codex (`server/codex.ts`) y los de ACP (`server/acp.ts`).
 */

/** Cada cuánto se mira el reloj mientras se espera despierto. */
const TRAMO = 60_000
/** Lo que un tramo puede pasarse sin que sea una suspensión: el servidor ocupado, no la laptop cerrada. */
const HOLGURA = 10_000

/**
 * Llama a `alVencer` tras `plazo` ms con la computadora despierta. Se espera a tramos: si uno tarda mucho más de lo suyo,
 * la computadora estuvo suspendida, y ese rato no es silencio del agente: la cuenta empieza otra vez (la red aún tiene
 * que volver). Con un solo `setTimeout`, abrir la laptop cancelaba el turno. Devuelve cómo dejar de esperar.
 */
export function esperaDespierta(plazo: number, alVencer: () => void, tramo = TRAMO, ahora: () => number = Date.now): () => void {
  let falta = plazo
  let reloj: ReturnType<typeof setTimeout>
  const esperar = () => {
    const paso = Math.min(tramo, falta)
    const desde = ahora()
    reloj = setTimeout(() => {
      const real = ahora() - desde
      falta = real > paso + HOLGURA ? plazo : falta - Math.max(paso, real)
      if (falta <= 0) alVencer()
      else esperar()
    }, paso)
    reloj.unref?.()
  }
  esperar()
  return () => clearTimeout(reloj)
}

/** `true` si `promesa` acabó (bien o mal) antes de `ms`; `false` si no contestó a tiempo. Nunca rechaza. */
export function aTiempo(promesa: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise((listo) => {
    const reloj = setTimeout(() => listo(false), ms)
    reloj.unref?.()
    const llego = () => {
      clearTimeout(reloj)
      listo(true)
    }
    promesa.then(llego, llego)
  })
}
