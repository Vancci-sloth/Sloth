/**
 * Los planes del apoyo, sin depender de nada: los usan `index.ts` y los módulos que él importa (`aviso-correo.ts`,
 * `comunidad.ts`, `voz-mensual.ts`), algunos al cargarse, antes de que `index.ts` termine.
 *
 * `mensual`: cada mes (con cripto, un mes por pago); `anual` y `semestral`: 12 y 6 meses pagados de una vez, a su precio
 * fijo (desde el 28 de noviembre de 2026; antes solo había anual, de $100, que la página no enseñaba); `unico`: un apoyo
 * de una vez, que vale un mes.
 */

/** Los planes de un apoyo pagado, para las consultas (`plan IN (${DE_APOYO})`). */
export const DE_APOYO = "'mensual', 'anual', 'semestral', 'unico'"

/** Cuántos meses vale cada pago: el año, 12; el semestral, 6; el apoyo de una vez y el mensual con cripto, uno. */
export const mesesDe = (plan: string) => (plan === 'anual' ? 12 : plan === 'semestral' ? 6 : 1)

/** Los que se pagan de una vez por varios meses, a su precio fijo: no hacen Fundador ni van con otro monto. */
export const porMeses = (plan: string) => plan === 'anual' || plan === 'semestral'
