/**
 * La vigía de Google Flow y AI Studio (ADR 0037): lo que se sabe de un fallo, si es de que Google cambió su página (y
 * hay que arreglar Sloth) o de otra cosa (la cuota, la sesión, la red, un rechazo de Google), y lo que se le pide al
 * hilo de T3 Code que lo arregla. El servidor está en `server/vigia.ts`.
 */

export type ServicioVigia = 'flow' | 'aistudio'

/**
 * De dónde llegó la señal: `local`, un pedido de esta computadora que falló; `canario`, la revisión de cada rato;
 * `curada`, un paso que la auto-curación salvó (`server/curar.ts`: funcionó, pero Google cambió algo); `clientes`, las
 * Sloth de otros, por el cobro; `comunidad` y `whatsapp`, lo que dice la gente.
 */
export type FuenteVigia = 'local' | 'canario' | 'curada' | 'clientes' | 'comunidad' | 'whatsapp'

export interface SenalVigia {
  fuente: FuenteVigia
  servicio: ServicioVigia
  /** En qué paso: «descargar», «elegir la voz»… En lo que dice la gente, «reporte». */
  paso: string
  /** Lo que dijo el error (su primera línea), o lo que escribió la persona. */
  mensaje: string
  /** Lo que no se encontró: el selector, o la forma de respaldo que sí sirvió. */
  etiqueta?: string
  /** El texto entero del error (el registro de Playwright). Solo de esta computadora. */
  detalle?: string
  url?: string
  /** La captura de la página al fallar (su ruta en esta computadora). */
  captura?: string
  /**
   * Lo que tenía la página al fallar (`arbolDe` de `server/curar.ts`): al llegar es el texto; en el expediente, la ruta
   * del archivo donde quedó.
   */
  arbol?: string
  version?: string
  /** Quién lo dijo (comunidad, WhatsApp) y dónde se ve. */
  quien?: string
  enlace?: string
  /** De los clientes: en cuántas computadoras distintas y cuántas veces. */
  equipos?: number
  veces?: number
  cuando: number
}

export const NOMBRE_SERVICIO: Record<ServicioVigia, string> = { flow: 'Google Flow', aistudio: 'Google AI Studio' }

/**
 * Lo que no se arregla cambiando Sloth: Google que niega o pausa (403, cuota, «actividad inusual»), la sesión que se
 * fue, la red, lo que pidió el usuario (un tope, una voz o una foto que Google no acepta) o una cuenta sin pagar. Lo
 * demás de estos servicios es que la página cambió: un clic o una espera que vence, un botón que no aparece, un archivo
 * que no baja.
 */
const NO_ES_LA_PAGINA = [
  /sesi[oó]n|inicia(r)? sesi|vuelve a conectar|conecta tu cuenta/i,
  /actividad inusual|unusual activity|paus[oó]|frenad/i,
  /cuota|quota|\b(401|403|404|429)\b|permission|no tiene permiso|verific/i,
  /conexi[oó]n|net::ERR_|la red\b|sin internet|ECONN|ETIMEDOUT|ENOTFOUND/i,
  /cr[eé]ditos|el tope es|cuenta de pago|plan de pago/i,
  /no acept[oó] la foto|no tom[oó] la referencia|no tom[oó] el (primer|[uú]ltimo) fotograma/i,
  /no tiene la voz|no lo gener[oó]|rechaz/i,
  /t[eé]rminos|bienvenida|welcome/i,
  /cort[oó] la voz a medias|dej[oó] de bajar|no baj[oó] en \d+ minutos/i,
  /est[aá] generando|ocupad/i
]

/** Si un fallo de `servicio` con este mensaje es de que su página cambió: solo esos abren un hilo. */
export function esDeLaPagina(mensaje: string): boolean {
  const m = mensaje.trim()
  if (!m) return false
  // Un tiempo vencido de Playwright siempre es de la página, aunque el resto del texto nombre la red o la sesión.
  if (/Timeout \d+ms exceeded|no respondi[oó] al|tard[oó] de m[aá]s o cambi[oó]/i.test(m)) return true
  return !NO_ES_LA_PAGINA.some((r) => r.test(m))
}

/**
 * Lo que dice la gente y vale mirar: nombra Flow o la voz y una falla. No decide nada solo: hace correr el canario
 * enseguida, y lo que diga va al hilo como contexto.
 */
export function servicioDeQueja(texto: string): ServicioVigia | null {
  const t = texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const falla = /\b(falla|fallo|fallando|error|no (me |le |te |nos |les )?(sale|salen|baja|bajan|funciona|jala|genera|descarga|da|entrega)|se (traba|queda|atora|atasca)|atascad|trabad|ya no|dejo de)\b/.test(t)
  if (!falla) return null
  if (/\b(ai ?studio|aistudio|la voz|las voces|voz de google|gemini tts)\b/.test(t)) return 'aistudio'
  if (/\b(flow|veo|nano ?banana|omni|clips?|frutinovela)\b/.test(t)) return 'flow'
  return null
}

/** Una línea por señal, para el hilo: cuándo, de dónde, en qué paso y qué se vio. */
export function lineaDeSenal(s: SenalVigia, zona = 'America/Mexico_City'): string {
  const cuando = new Date(s.cuando).toLocaleString('es-MX', { timeZone: zona, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const de = {
    local: 'tu Sloth',
    canario: 'el canario',
    curada: 'la auto-curación (siguió funcionando)',
    clientes: `${s.equipos ?? 1} computadora(s) de clientes${s.veces && s.veces > (s.equipos ?? 1) ? `, ${s.veces} veces` : ''}`,
    comunidad: `la comunidad${s.quien ? ` (${s.quien})` : ''}`,
    whatsapp: `el grupo de WhatsApp${s.quien ? ` (${s.quien})` : ''}`
  }[s.fuente]
  const partes = [`${cuando} · ${de} · ${s.paso}: «${s.mensaje.replace(/\s+/g, ' ').slice(0, 300)}»`]
  if (s.etiqueta) partes.push(`buscaba ${s.etiqueta}`)
  if (s.version) partes.push(`versión ${s.version}`)
  if (s.enlace) partes.push(s.enlace)
  return `- ${partes.join(' · ')}`
}

/**
 * Lo que se le pide al hilo de T3 Code que arregla `servicio`. Va con las señales (la más nueva primero) y la carpeta
 * del expediente, donde están las capturas y la lista de elementos de la página.
 */
export function encargoDeArreglo(servicio: ServicioVigia, senales: SenalVigia[], expediente: string): string {
  const nombre = NOMBRE_SERVICIO[servicio]
  const orden = [...senales].sort((a, b) => b.cuando - a.cuando)
  const paso = orden.find((s) => s.fuente !== 'comunidad' && s.fuente !== 'whatsapp')?.paso
  return [
    `${nombre} cambió y Sloth falla${paso ? ` al ${paso}` : ''}. Esto lo abrió la vigía de Sloth sola (ADR 0037): arréglalo rápido, que hay gente esperando, y con pruebas reales contra Google.`,
    `Lo que se vio:\n${orden.slice(0, 12).map((s) => lineaDeSenal(s)).join('\n')}`,
    `El expediente está en ${expediente}: \`senales.json\` con el error entero, y por cada fallo de esta computadora su captura (\`*.png\`, la página al fallar) y la lista de los elementos de la página (\`*-arbol.txt\`).`,
    [
      'Cómo:',
      '1. Lee `docs/agents/vigia.md`: cómo reproducirlo con las cuentas de la Sloth instalada y cómo probar tu arreglo contra Google sin tocarle nada.',
      '2. Reprodúcelo de verdad antes de cambiar código. Si no es la página (cuota, sesión, 403, Google caído, la red), dilo y no cambies nada.',
      '3. Arregla buscando cada cosa por lo que no cambia con el idioma de la cuenta (iconos, clases, roles), y deja la forma de antes como respaldo en las `formas` de `hallar` (`server/curar.ts`). Revisa los demás pasos de esa página: Google suele cambiar varios a la vez.',
      '4. Comprueba el arreglo contra Google con tu código: el canario de tu worktree debe pasar entero, y lo que falló debe salir de punta a punta (una imagen de Nano Banana cuesta 0 créditos; un video solo si lo que falló viene después de generarlo). `npm run typecheck` y `npm test`.',
      '5. Haz commit en tu rama, diciendo qué cambió Google y «Comprobado el <fecha> con <navegador>…» como los arreglos anteriores, y el commit de la novedad de la versión express con `[para todos]` (`docs/agents/publicacion.md`). No publiques: dime qué pasaba, qué probaste y si lo publico.'
    ].join('\n')
  ].join('\n\n')
}

/** Lo que se le manda al hilo que ya está abierto cuando llega otra señal del mismo servicio. */
export function avisoDeSenal(senales: SenalVigia[]): string {
  return `La vigía vio más de lo mismo mientras trabajas:\n${senales.map((s) => lineaDeSenal(s)).join('\n')}`
}

/** Una rama nueva para el hilo: `t3/arreglar-flow-17dic-1032`. */
export function ramaDeArreglo(servicio: ServicioVigia, cuando: number, zona = 'America/Mexico_City'): string {
  const f = new Intl.DateTimeFormat('es-MX', { timeZone: zona, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(cuando))
  const de = (t: string) => f.find((p) => p.type === t)?.value ?? ''
  return `t3/arreglar-${servicio}-${de('day')}${de('month').replace(/\W/g, '').slice(0, 3)}-${de('hour')}${de('minute')}`
}

/** Lo que manda una Sloth de un cliente al cobro (`POST /vigia/senal`): sin capturas, rutas, correos ni texto de la página. */
export interface SenalDeCliente {
  servicio: ServicioVigia
  paso: string
  etiqueta?: string
  mensaje: string
  version: string
  so: string
}

/** Lo que el cobro le da al creador (`GET /vigia/senales?desde=`): una fila por servicio, paso y etiqueta. */
export interface SenalDeClientes extends SenalDeCliente {
  equipos: number
  veces: number
  primera: number
  ultima: number
}

/**
 * Quita de un mensaje lo que no debe salir de la computadora del cliente: correos, rutas y enlaces con datos. Lo que se
 * manda es el error de Sloth, que ya no lleva nada de eso, pero un aviso de Google puede traer el correo de la cuenta.
 */
export function limpiarParaCobro(texto: string, largo = 300): string {
  return texto
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<correo>')
    .replace(/[A-Za-z]:\\[^\s'"«»]+|\/(Users|home)\/[^\s'"«»]+/g, '<ruta>')
    .replace(/https?:\/\/\S+/g, (u) => u.replace(/[?#].*$/, ''))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, largo)
}
