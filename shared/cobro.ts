/** El Worker de `licencias/`: el cobro y la comunidad. Lo usan el servidor (`server/licencia.ts`) y el celular sin computadora. */
export const COBRO = 'https://api.lafabrica.invalid'

/**
 * Si La Fábrica cobra algo. En `false`, todo es gratis: no sale el recordatorio de apoyar ni la sección Apoyo de
 * Opciones, ni el fondo de la comunidad, y lo instalado de la comunidad nunca se cierra por falta de apoyo. Va junto con
 * `TODO_GRATIS` del Worker (`licencias/wrangler.jsonc`), que abre lo que se decide en el servidor. Para cobrar extras
 * más adelante, ver docs/MONETIZACION.md.
 */
export const COBRAR = false
