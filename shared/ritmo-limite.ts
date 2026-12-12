/**
 * El ritmo de un límite del plan, como en T3 Code (el de publicar en redes es `shared/ritmo.ts`). El porcentaje usado
 * dice cuánto queda, pero no si alcanza: con lo que dura la ventana y cuándo se restablece se sabe cuánto de ella ya
 * pasó, y de ahí si se va gastando más rápido de lo que aguanta («a este paso se acaba en 2 h») o con holgura. Lo usan
 * «Uso» del hilo (`web/src/LimitesContexto.tsx`), el aviso de límite de Claude y Opciones → Agentes.
 */

export interface RitmoLimite {
  /** `rapido`: a este paso se acaba antes de restablecerse; `holgado`: sobra; `justo`: va con la ventana. */
  paso: 'rapido' | 'justo' | 'holgado'
  /** Lo que falta por pasar de la ventana, de 0 a 100. */
  queda: number
  /** En cuántos ms se acabaría a este paso. Solo si es antes de que se restablezca. */
  seAcabaEn?: number
}

/** Cuánto puede adelantarse o atrasarse el uso respecto de la ventana sin dejar de ir «al ritmo», en puntos (T3 Code). */
const MARGEN = 5
/** Con menos de esto de la ventana pasado, lo usado aún no dice nada del ritmo: un mensaje largo al empezar no es ir rápido. */
const MUY_PRONTO = 0.03

/**
 * El ritmo de una ventana: `uso` de 0 a 100, `reinicia` en ISO y `dura` en minutos. Sin duración o sin fecha, ya vencida
 * o ya llena, no hay ritmo que decir (`undefined`).
 */
export function ritmoLimite(v: { uso: number; reinicia?: string; dura?: number }, ahora: number): RitmoLimite | undefined {
  const fin = v.reinicia ? Date.parse(v.reinicia) : NaN
  const dura = (v.dura ?? 0) * 60_000
  if (!Number.isFinite(fin) || !Number.isFinite(v.uso) || dura <= 0 || fin <= ahora || v.uso >= 100) return
  // Una fecha más lejana que la ventana (el reloj de la computadora atrasado) cuenta como recién empezada.
  const pasado = Math.max(0, Math.min(1, 1 - (fin - ahora) / dura))
  const queda = Math.round((1 - pasado) * 100)
  if (pasado < MUY_PRONTO) return { paso: 'justo', queda }
  const uso = Math.max(0, v.uso)
  const ventaja = uso - pasado * 100
  if (ventaja < -MARGEN) return { paso: 'holgado', queda }
  if (ventaja <= MARGEN) return { paso: 'justo', queda }
  // Lo que falta por usar, al paso que lleva: lo usado entre lo que tardó en usarlo.
  const seAcabaEn = ((100 - uso) * pasado * dura) / uso
  return { paso: 'rapido', queda, ...(seAcabaEn < fin - ahora ? { seAcabaEn } : {}) }
}

/** Un rato dicho en corto: «2 d 3 h», «1 h 20 min», «15 min». */
export function enCuanto(ms: number): string {
  const minutos = Math.max(1, Math.ceil(ms / 60_000))
  const dias = Math.floor(minutos / 1440)
  const horas = Math.floor((minutos % 1440) / 60)
  if (dias) return `${dias} d${horas ? ` ${horas} h` : ''}`
  if (horas) return `${horas} h${minutos % 60 ? ` ${minutos % 60} min` : ''}`
  return `${minutos} min`
}

/** El ritmo en una línea, para poner debajo de la barra. */
export function textoRitmo(r: RitmoLimite): string {
  const queda = `queda el ${r.queda} % de la ventana`
  if (r.paso === 'holgado') return `Vas holgado: ${queda}.`
  if (r.paso === 'justo') return `Vas al ritmo: ${queda}.`
  return r.seAcabaEn ? `Vas rápido: a este paso se acaba en ${enCuanto(r.seAcabaEn)}, y ${queda}.` : `Vas rápido: ${queda}.`
}
