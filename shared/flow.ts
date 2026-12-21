/**
 * Lo que comparten el servidor de Flow (`server/flow/`), el compositor y sus pruebas: los modelos que ofrece, lo más que
 * gasta un pedido sin permiso, cómo se leen el costo y lo que baja, las líneas `Imágenes:` y `Clips:` del primer mensaje y el reparto
 * de los pedidos entre las cuentas de Google.
 */
import type { TrabajoFlow } from './types.ts'

/**
 * Los Nano Banana del menú de Flow. Nano Banana 3 llegó el 8 de diciembre de 2026, sin créditos en todos los planes, y
 * reemplaza a Pro, que desde entonces solo ve Ultra y se retira el 22 (catálogo de useapi.net, 11 de diciembre).
 */
export const MODELOS_IMAGEN = ['Nano Banana 2.1', 'Nano Banana 3', 'Nano Banana 2 Lite']

/** Los modelos de imagen que Flow retiró, con el que hoy hace su trabajo: quien lo tenía elegido no se queda sin generar. */
const IMAGEN_RETIRADA: Record<string, string> = { 'Nano Banana Pro': 'Nano Banana 3' }
/** El modelo de imagen que se pide de verdad: el mismo, o el que reemplazó a uno retirado. */
export const modeloDeImagen = (modelo: string) => IMAGEN_RETIRADA[modelo] ?? modelo
/** Si lo generó un modelo de imagen de Flow, también uno ya retirado (los hilos viejos lo nombran): las imágenes no gastan. */
export const esImagenDeFlow = (modelo: string) => MODELOS_IMAGEN.includes(modeloDeImagen(modelo))

/**
 * Google Vids: Omni en el editor de Vids (`server/flow/vids.ts`), con las mismas cuentas y la misma fila que Flow. No
 * gasta créditos de Flow sino el cupo de video de Vids de cada cuenta, que es aparte y va por segundos al mes, según el
 * plan (useapi.net, 8 de diciembre de 2026): 60 en una cuenta personal y en Plus, 500 en Pro, y 2.500 o 10.000 en Ultra.
 * Vids no enseña cuánto le queda a una cuenta. Sale en 720p (1080p pide un plan de pago) y dura de 3 a 15 s.
 */
export const MODELO_VIDS = 'Google Vids · Omni'
export const esVids = (modelo: string) => modelo === MODELO_VIDS
export const SEGUNDOS_VIDS = { min: 3, max: 15, porDefecto: 8 }
/** Las imágenes que Vids toma como ingredientes («Imagen 1» a «Imagen 3» en el prompt): solo PNG y JPEG. */
export const INGREDIENTES_VIDS = 3

/** Flow retira Veo 3.1 Fast, Veo 3.1 Quality y Omni 1.1 Flash el 5 de diciembre de 2026: ya no se ofrecen. */
export const MODELOS_VIDEO = ['Veo 3.1 - Lite', 'Omni 1.2 Flash', MODELO_VIDS]

/** Las proporciones de cada tipo, con el icono de su botón en Flow (el texto cambia con el idioma; el icono, no). */
export const FORMATOS_VIDEO: Record<string, string> = { '9:16': 'crop_9_16', '16:9': 'crop_16_9' }
export const FORMATOS_IMAGEN: Record<string, string> = { ...FORMATOS_VIDEO, '1:1': 'crop_square', '4:3': 'crop_landscape', '3:4': 'crop_portrait' }

/** En el menú «Imágenes», ChatGPT (el `image_gen` de Codex). Lo demás que se elige ahí es un modelo de Flow. */
export const IMAGEN_CHATGPT = 'chatgpt'

/**
 * Con qué se generan las imágenes: lo elegido si se puede usar y, si no, ChatGPT o Flow, lo que esté conectado. Vacío si
 * no hay ninguno.
 */
export function imagenPosible(elegida: string, hay: { chatgpt: boolean; google: boolean }): string {
  elegida = modeloDeImagen(elegida)
  if (elegida === IMAGEN_CHATGPT ? hay.chatgpt : MODELOS_IMAGEN.includes(elegida) && hay.google) return elegida
  return hay.chatgpt ? IMAGEN_CHATGPT : hay.google ? MODELOS_IMAGEN[0] : ''
}

/** La línea del primer mensaje con lo elegido en el menú «Imágenes», que siguen las skills (`video-base/FLOW.md`). */
export function lineaImagenes(imagen: string): string {
  if (!imagen) return ''
  if (imagen === IMAGEN_CHATGPT) return 'Imágenes: con ChatGPT (Codex), no con Google Flow (video-base/FLOW.md).'
  return `Imágenes: genéralas en Google Flow con ${modeloDeImagen(imagen)}, no con ChatGPT (cómo, en video-base/FLOW.md).`
}

/** Los modelos de video en que Flow deja elegir la resolución y la duración (`SEGUNDOS_OMNI`): Veo sale siempre en 720p y 8 s. */
export const MODELOS_OMNI = ['Omni 1.2 Flash']
export const esOmni = (modelo: string) => MODELOS_OMNI.includes(modelo)
/** Las de Omni, la primera por defecto. Flow pone 360p si no se elige, y se ve borroso al lado de Veo. */
export const RESOLUCIONES_OMNI = ['720p', '360p']
/**
 * Lo que dura un clip de Omni 1.2 Flash en Flow: de 3 a 15 s (catálogo de useapi.net, 11 de diciembre de 2026). Más de
 * `gratis` pide una cuenta de pago, y con primer y último fotograma ese es también el máximo. Cuesta por segundo: 3
 * créditos en 720p y 1 en 360p hasta los 10 s, y el doble cada segundo de más. Veo dura siempre 8.
 */
export const SEGUNDOS_OMNI = { min: 3, max: 15, gratis: 10, porDefecto: 8 }
/** Las referencias («Ingredientes») que toma un video de Flow: Omni 1.2 Flash, hasta 10; Veo, 3. */
export const referenciasDeVideo = (modelo: string) => (esOmni(modelo) ? 10 : 3)

/**
 * Lo que se elige en el menú «Clips» (los estilos con `clips`) y lo que cuesta un clip de 8 s, del panel de Flow
 * (comprobado el 6 de noviembre de 2026, en una cuenta gratis).
 */
export const OPCIONES_CLIPS: Record<string, { modelo: string; resolucion?: string; creditos: number }> = {
  'Veo 3.1 - Lite': { modelo: 'Veo 3.1 - Lite', creditos: 10 },
  'Omni 1.2 Flash · 720p': { modelo: 'Omni 1.2 Flash', resolucion: '720p', creditos: 24 },
  'Omni 1.2 Flash · 360p': { modelo: 'Omni 1.2 Flash', resolucion: '360p', creditos: 8 },
  [MODELO_VIDS]: { modelo: MODELO_VIDS, creditos: 0 }
}

/** Lo que cuesta un clip de esa opción, para los menús: créditos de Flow, o el cupo de Vids. */
export const precioClip = (o: { modelo: string; creditos: number }) => (esVids(o.modelo) ? 'cupo de Vids, sin créditos' : `${o.creditos} créditos`)

/**
 * Meta Muse en el menú «Clips»: el `generar_video` del MCP `meta` (`server/meta/`, ADR 0028), con las cuentas de Meta
 * del usuario. No es de Flow, así que no va en `OPCIONES_CLIPS` (el celular no tiene esas cuentas): sale solo si hay alguna.
 */
export const CLIPS_META = 'Meta Muse'

/** Lo que se usará del menú «Clips»: lo elegido, o Veo 3.1 - Lite si ya no está (Meta Muse sin cuentas de Meta). */
export function clipsPosible(elegido: string, hayMeta: boolean): string {
  return OPCIONES_CLIPS[elegido] || (elegido === CLIPS_META && hayMeta) ? elegido : MODELOS_VIDEO[0]
}

/**
 * La línea del primer mensaje con lo elegido en el menú «Clips». Lo eligió el usuario, así que el tope es lo que cuesta.
 * Sin elección, la skill usa el suyo.
 */
export function lineaClips(opcion: string): string {
  if (opcion === CLIPS_META)
    return 'Clips: genéralos con Meta Muse, no con Google Flow: con el generar_video del MCP meta, de 10 s con sonido, que gasta el uso de la semana de las cuentas de Meta (video-base/FLOW.md).'
  const o = OPCIONES_CLIPS[opcion]
  if (!o) return ''
  if (esVids(o.modelo)) return `Clips: genéralos en Google Vids (Omni, 720p), que no gasta créditos de Flow (en generar_video, modelo "${MODELO_VIDS}"; video-base/FLOW.md).`
  const res = o.resolucion ? ` en ${o.resolucion}` : ''
  const params = `modelo "${o.modelo}"${o.resolucion ? `, resolucion "${o.resolucion}"` : ''} y tope ${o.creditos}`
  return `Clips: genéralos en Google Flow con ${o.modelo}${res}, ${o.creditos} créditos cada uno (en generar_video, ${params}; video-base/FLOW.md).`
}

/**
 * Con qué calidad se bajan los clips de Flow (Opciones → Google Flow; no Vids ni las imágenes). Flow genera en 720p y,
 * al bajarlo, ofrece subirlo a 1080p: tarda cerca de un minuto más, pide un plan de pago de Google (AI Pro o Ultra) y no
 * gasta créditos en clips de hasta 10 s; cada segundo de más, 1 crédito (ayuda de Flow, «Manage your Google Flow
 * credits», diciembre de 2026). Si la cuenta no la tiene, se baja la de 720p y se dice (`bajarClip` de `pagina.ts`).
 */
export const CALIDADES_CLIP = ['720p', '1080p'] as const
export type CalidadClip = (typeof CALIDADES_CLIP)[number]
export const esCalidadClip = (v: unknown): v is CalidadClip => CALIDADES_CLIP.includes(v as CalidadClip)
/** Lo que cobra Flow por subir a 1080p un clip de `segundos`: nada hasta los 10 s, 1 crédito cada uno de más. */
export const creditosDe1080 = (segundos = 8) => Math.max(0, Math.ceil(segundos) - 10)

/** Lo que no se pide nunca al bajar: 4K y 2K gastan créditos (solo en Ultra), y el GIF no es el clip. */
const OTRA_CALIDAD = /\b(?:4|2)\s*k\b|2160|1440|\bgif\b/i
/**
 * Cuál de las opciones del menú de descarga de Flow es la `calidad` pedida (su índice, o -1). Los textos cambian con el
 * idioma de la cuenta («Tamaño original (720p)» u «Original size (720p)», «Mejorado (1080p)» o «Upscaled (1080p)»), así
 * que manda la cifra; sin ella, las palabras en español o inglés.
 */
export function opcionDeCalidad(textos: string[], calidad: CalidadClip): number {
  const limpio = textos.map((t) => t.replace(/\s+/g, ' ').trim())
  const busca = (re: RegExp, no: RegExp) => limpio.findIndex((t) => re.test(t) && !no.test(t) && !OTRA_CALIDAD.test(t))
  if (calidad === '1080p') {
    const cifra = busca(/1080\s*p?/i, /^$/)
    return cifra >= 0 ? cifra : busca(/full\s*hd|upscal|mejorad|ampliad|aumentar(?: la)? resoluci|(?:mayor|m[aá]s|alta) resoluci/i, /720|480|360|270/)
  }
  const cifra = busca(/720\s*p?/i, /upscal|mejorad|ampliad|aumentar/i)
  return cifra >= 0 ? cifra : busca(/tama[ñn]o original|original size|^original/i, /1080/)
}

/**
 * El lado corto, en píxeles, del video de un MP4 (720 en un 720p, vertical u horizontal), de su caja `tkhd`; `null` si no
 * se halla. Así se sabe con qué calidad bajó de verdad, diga lo que diga el menú.
 */
export function ladoCortoDeMp4(b: Uint8Array): number | null {
  const vista = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let i = 4; i + 88 <= b.length; i++) {
    // 't' 'k' 'h' 'd'
    if (b[i] !== 0x74 || b[i + 1] !== 0x6b || b[i + 2] !== 0x68 || b[i + 3] !== 0x64) continue
    const ancho = b[i + 4] === 1 ? i + 92 : i + 80
    if (ancho + 8 > b.length) continue
    const w = vista.getUint32(ancho) / 65536
    const h = vista.getUint32(ancho + 4) / 65536
    // La pista de audio también trae `tkhd`, con 0 × 0.
    if (w > 0 && h > 0) return Math.round(Math.min(w, h))
  }
  return null
}

/** Lo más que gasta un pedido si no se dice otro tope: alcanza para un clip de Lite (10) y de Omni 1.2 en 720p (24). */
export const TOPE_CREDITOS = 24

/**
 * Cómo llama Flow a sus créditos en el panel, según el idioma de la cuenta: «créditos», o «puntos» en el español de
 * España («La generación consumirá 10 puntos», visto el 3 de noviembre de 2026).
 */
export const PALABRA_CREDITOS = /cr[eé]dit|puntos?\b|points?\b/i

/**
 * Los créditos que costará lo elegido, del panel de Flow («La generación usará 10 créditos», en el idioma de la cuenta).
 * `null` si no lo dice: sin saber el costo no se genera.
 */
export function creditosDe(texto: string): number | null {
  const renglon = texto.split('\n').filter((r) => /\d/.test(r) && PALABRA_CREDITOS.test(r)).at(-1)
  const n = renglon?.match(/\d+/)?.[0]
  return n === undefined ? null : Number(n)
}

/**
 * Lo que le queda a una cuenta, del menú de su cuenta en Flow: sus créditos (los de Google Flow más los de IA) y cuándo
 * vuelven (ms). `renueva`: los 50 de cada día, en una cuenta gratis. `delMes`: los de su plan, en una de pago (200 al
 * mes en Plus, 1.000 en Pro); a esa también le llegan los 50 de cada día, pero Flow no le dice a qué hora.
 */
export interface Saldo {
  creditos: number
  renueva?: number
  delMes?: number
}

/** Lo que puede separar la hora que dice Flow de la de ahora en una cuenta sin gastar (redondeo de minutos). */
const HOLGURA = 5 * 60_000

/** Los idiomas en que se busca la fecha de «Se restablece el 24 dic a las 15:55»: Flow la escribe con `Intl`, día y mes corto. */
const FECHAS = ['es', 'en', 'pt-BR', 'pt-PT', 'fr'].map((l) => new Intl.DateTimeFormat(l, { month: 'short', day: 'numeric' }))

/** El día que dice el renglón, de hoy a un año: el primero que, escrito como lo escribe Flow, está en él. */
function diaDe(renglon: string, ahora: number): Date | null {
  for (let i = 0; i <= 366; i++) {
    const d = new Date(ahora)
    d.setDate(d.getDate() + i)
    // Entero: «4 dic» no es el «24 dic».
    const esta = (f: Intl.DateTimeFormat) => new RegExp(`(?<!\\d)${f.format(d).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+')}(?!\\d)`, 'i').test(renglon)
    if (FECHAS.some(esta)) return d
  }
  return null
}

/**
 * El saldo, del texto de los renglones de créditos del menú de la cuenta. Son hasta dos, y se suman, porque Flow gasta
 * de los dos (así salen en su página el 26 de noviembre de 2026):
 * - Los de Google Flow: «20 créditos de Google Flow» y cuándo se renuevan. En una cuenta gratis, «Los créditos se
 *   actualizan todos los días a la(s) 12:02 p.m.» (los 50 de cada día): eso es `renueva`. Una de pago tiene esos 50 y
 *   los de su plan en un solo número, y debajo solo la fecha de los del plan: «238 puntos de Google Flow» y «Se
 *   restablece el 24 dic a las 15:55» (leído el 27 de noviembre de 2026 en una Plus, 50 al día más 200 al mes). Eso es
 *   `delMes`, y no dice cuándo vuelve a tener créditos: los de cada día le llegan antes.
 * - Los de IA, comprados: «120 créditos de IA» y «Se usan cuando te quedas sin créditos de Google Flow». Una cuenta de
 *   pago sin créditos de Flow solo tiene este renglón, con todo lo suyo.
 *
 * Va en el idioma de la cuenta: «50 puntos de Google Flow» y «…a diario a las 17:11» en el español de España, «50 Google
 * Flow credits» y «1,000 AI credits» en inglés (la palabra no va pegada al número), y los miles como los escribe cada
 * uno («1,000», «1.000», «1 000»). La hora es la del equipo, como la de Edge: `renueva` es la próxima vez que llega. Una
 * cuenta gratis que aún no gastó dice la hora de ahora (se leyó dos veces, y la hora cambió con el reloj): entonces no
 * hay `renueva`. `null` si no dice cuántos quedan.
 */
export function saldoDe(texto: string, ahora: number): Saldo | null {
  const renglones = texto.split('\n')
  // Un renglón que dice cuántos empieza con el número; los demás («Los créditos se actualizan…»), con una palabra.
  const cuantos = renglones.map((r) => (PALABRA_CREDITOS.test(r) ? r.match(/^\s*(\d[\d.,\s]*)/)?.[1] : undefined))
  const i = cuantos.findIndex((c) => c !== undefined)
  if (i < 0) return null
  const creditos = cuantos.reduce((n, c) => n + (c ? Number(c.replace(/\D/g, '')) : 0), 0)
  // Cuándo se renuevan va bajo el primer renglón, el de los de Flow: los de IA no se renuevan.
  const bajo = renglones.slice(i + 1, i + 3)
  const diario = bajo.find((r) => /d[ií]a|diari|daily|day|quotidien/i.test(r))
  const conFecha = diario ? undefined : bajo.map((r) => ({ r, dia: diaDe(r, ahora) })).find((x) => x.dia)
  const h = (diario ?? conFecha?.r)?.match(/(\d{1,2}):(\d{2})\s*(?:([ap])\.?\s*m\.?)?/i)
  if (!h) return { creditos }
  const hora = h[3] ? (Number(h[1]) % 12) + (h[3].toLowerCase() === 'p' ? 12 : 0) : Number(h[1])
  const d = new Date(conFecha?.dia ?? ahora)
  d.setHours(hora, Number(h[2]), 0, 0)
  if (conFecha) return d.getTime() > ahora ? { creditos, delMes: d.getTime() } : { creditos }
  if (d.getTime() <= ahora) d.setDate(d.getDate() + 1)
  const falta = d.getTime() - ahora
  return falta < HOLGURA || falta > 24 * 60 * 60_000 - HOLGURA ? { creditos } : { creditos, renueva: d.getTime() }
}

/** Lo menos que cuesta un video (Omni 1.2 Flash en 360p): con menos, la cuenta no hace ninguno hasta que se renueve. */
export const VIDEO_MAS_BARATO = 8

/**
 * Cuántas cuentas de Google puede tener Flow en Sloth, y cuántas generan a la vez (cada una abre su Edge). Eran tres, y el
 * 4 de noviembre de 2026 Flow rechazó tres clips de un lote por «actividad inusual»: todas salen de la misma conexión.
 */
export const MAX_CUENTAS = 50
export const A_LA_VEZ = 2

/**
 * El ritmo, para no pedir como una máquina: entre dos pedidos que empiezan, de `ENTRE_PEDIDOS` a su doble (al azar), y una
 * cuenta que acaba descansa `PAUSA_CUENTA` antes del siguiente. Tras una frenada, durante `CALMA` va uno a la vez y con
 * cuatro veces más espacio entre pedidos.
 */
export const ENTRE_PEDIDOS = 15_000
export const PAUSA_CUENTA = 30_000
export const CALMA = 60 * 60_000
/**
 * La calma tras un «actividad inusual» (`AVISO_INUSUAL`): más corta, porque la desconfianza es de esa cuenta, que ya
 * descansa por su lado, y no de la conexión.
 */
export const CALMA_INUSUAL = 20 * 60_000

/** Lo que espera el siguiente pedido para empezar, en ms. `azar` va de 0 a 1. */
export const espacioEntrePedidos = (calma: boolean, azar: number) => (calma ? 4 : 1) * ENTRE_PEDIDOS * (1 + azar)

/**
 * Por qué descansa una cuenta: Flow no empezó su pedido porque no le quedan créditos (las imágenes siguen, no gastan),
 * porque Google la pausó un rato (dice «actividad inusual» o que pide mucho, sin dar la causa: también pasa en el primer
 * pedido del día, ADR 0036), o porque perdió la sesión.
 */
export type Motivo = 'creditos' | 'frenada' | 'sesion'

/** Lo que descansa cada motivo. Volver a probar no gasta (Flow no empezó), solo tarda: por eso no se espera más. */
export const DESCANSO: Record<Motivo, number> = { creditos: 3 * 60 * 60_000, frenada: 30 * 60_000, sesion: 10 * 60_000 }

/** Lo más que descansa una cuenta frenada otra vez, y cuánto después de su descanso cuenta como «otra vez». */
const FRENADA_MAXIMA = 8 * 60 * 60_000
const RECUERDA_FRENADA = 6 * 60 * 60_000

/** Un descanso: hasta cuándo (ms), por qué y, si la frenaron, cuántas veces seguidas. */
export interface Descanso {
  hasta: number
  motivo: Motivo
  veces?: number
}

/**
 * El descanso que toca. Sin créditos, hasta que se renueven si se sabe cuándo. Frenada otra vez al poco de su descanso,
 * descansa el doble cada vez, hasta 8 h: si Google la sigue viendo rara, probar seguido lo empeora.
 */
export function descansoNuevo(motivo: Motivo, ahora: number, previo?: Descanso, renueva?: number): Descanso {
  const otraVez = motivo === 'frenada' && previo?.motivo === 'frenada' && ahora - previo.hasta < RECUERDA_FRENADA
  const veces = motivo === 'frenada' ? (otraVez ? (previo.veces ?? 1) + 1 : 1) : undefined
  const largo = motivo === 'frenada' ? Math.min(FRENADA_MAXIMA, DESCANSO.frenada * 2 ** (veces! - 1)) : DESCANSO[motivo]
  const hasta = motivo === 'creditos' && renueva && renueva > ahora ? renueva : ahora + largo
  return { hasta, motivo, ...(veces ? { veces } : {}) }
}

/** Lo que dice Flow cuando frena una cuenta: que pide mucho o que vio «actividad inusual» (en el idioma de la cuenta). */
export const AVISO_FRENADA = /demasiad|too many|m[aá]s tarde|try again later|inusual|unusual|throttl/i
/**
 * «Notamos actividad inusual»: Google no aceptó la comprobación (reCAPTCHA) que va con el pedido, antes de generar. Nunca
 * cobra (useapi.net, 26 de noviembre de 2026), así que el pedido puede ir a otra cuenta aunque no se pueda leer el saldo.
 */
export const AVISO_INUSUAL = /inusual|unusual/i

/**
 * Lo que gastó un video que Flow rechazó, comparando el saldo de antes de pedirlo con el de después. `null` si no se pudo
 * leer alguno o si subió (se renovó en medio): entonces no se sabe.
 */
export function gastoDeRechazo(antes: Saldo | null, despues: Saldo | null): number | null {
  if (!antes || !despues || despues.creditos > antes.creditos) return null
  return antes.creditos - despues.creditos
}

/**
 * El motivo, de lo que dijo Flow al no empezar (su aviso, en el idioma de la cuenta). Sin aviso que se entienda, un video
 * es casi siempre que no quedan créditos; una imagen, que no gasta, que la frenó.
 */
export function motivoDeAviso(aviso: string, tipo: 'imagen' | 'video'): Motivo {
  if (AVISO_FRENADA.test(aviso)) return 'frenada'
  if (PALABRA_CREDITOS.test(aviso) || /cuota|quota|l[ií]mite|limit|agot|insuficient|insufficient|upgrade|mejora tu plan/i.test(aviso)) return 'creditos'
  return tipo === 'video' ? 'creditos' : 'frenada'
}

/**
 * El motivo, de un aviso de Vids al pedir (en el idioma de la cuenta), o `null` si no es de cupo. Se vio en su página
 * (23 de noviembre de 2026): «Has alcanzado el límite de vídeos que puedes generar en Vids.» es el cupo, que se renueva
 * cada mes, y «Has alcanzado un límite provisional de generación de vídeos. Espera un minuto…», una frenada corta.
 */
export function motivoDeVids(aviso: string): Motivo | null {
  if (/provisional|temporar|un minuto|a minute/i.test(aviso)) return 'frenada'
  if (/l[ií]mite|limit|cuota|quota/i.test(aviso)) return 'creditos'
  return null
}

/**
 * El descanso de Vids, aparte del de Flow: sin cupo, hasta que se renueve (el día 1 a las 00:00 de California, unas 8:00
 * UTC; en verano es una hora antes, y probar de más solo tarda); frenada, 2 min, que es lo que pide su aviso.
 */
export function descansoVids(motivo: Motivo, ahora: number): Descanso {
  if (motivo === 'creditos') {
    const d = new Date(ahora)
    return { hasta: Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1, 8), motivo }
  }
  return { hasta: ahora + (motivo === 'frenada' ? 2 * 60_000 : DESCANSO.sesion), motivo }
}

/** Una cuenta para el reparto: si está generando, cuándo generó por última vez y si descansa (hasta cuándo, en ms). */
export interface UsoCuenta {
  correo: string
  ocupada: boolean
  usada: number
  descansa?: Descanso
}

/** Si la cuenta puede hacer ese tipo ahora: sin créditos, las imágenes sí, que no gastan. */
export const puede = (c: UsoCuenta, tipo: 'imagen' | 'video', ahora: number) => !c.descansa || c.descansa.hasta <= ahora || (c.descansa.motivo === 'creditos' && tipo === 'imagen')

/**
 * A qué cuenta va un pedido: entre las libres que pueden y que aún no lo probaron, la que lleva más sin generar, para que
 * los créditos se gasten parejo. `esperar` si solo están ocupadas las que podrían; `ninguna` si ninguna puede.
 */
export function elegirCuenta(cuentas: UsoCuenta[], tipo: 'imagen' | 'video', ahora: number, probadas: string[] = []): string | 'esperar' | 'ninguna' {
  const sirven = cuentas.filter((c) => puede(c, tipo, ahora) && !probadas.includes(c.correo))
  const libre = sirven.filter((c) => !c.ocupada).sort((a, b) => a.usada - b.usada)[0]
  return libre ? libre.correo : sirven.length ? 'esperar' : 'ninguna'
}

/** Lo que es un archivo bajado de Flow, por sus primeros bytes: una sesión vencida baja una página, no el medio. */
export function tipoDeArchivo(b: Uint8Array): 'imagen' | 'video' | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'imagen'
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'imagen'
  // WebP, el de Meta Muse.
  if (String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return 'imagen'
  if (String.fromCharCode(...b.subarray(4, 8)) === 'ftyp') return 'video'
  return null
}

/** Las herramientas del MCP `flow` (`server/flow/mcp.mjs`), como salen en los hilos de cualquier agente. */
export const HERRAMIENTA_FLOW = /^mcp__flow__(generar_video|generar_imagen|estado_flow)$/

/** Un pedido ya hecho, leído de lo que respondió el MCP (`contar`): para el chat, que no pregunta al servidor. */
export interface HechoFlow {
  archivo: string
  modelo: string
  creditos: number
  cuenta?: string
  /** El id del pedido: el mismo pedido puede salir dos veces (un `estado_flow` de más), y se cuenta una. */
  pedido?: string
  quedan?: number
}

/**
 * Lo hecho, de la salida de una herramienta de Flow: «Lista: <archivo> (<modelo>, 10 créditos gastados, con <cuenta>,
 * pedido <id>). Les quedan 60 créditos a las cuentas.». Codex la da como el JSON del MCP (`{"content":[…]}`), y Claude
 * como su texto. `null` si no es un pedido hecho.
 */
export function hechoDeFlow(salida: string): HechoFlow | null {
  let texto = salida.trim()
  if (texto.startsWith('{')) {
    try {
      texto = (JSON.parse(texto) as { content?: { text?: string }[] }).content?.map((c) => c.text ?? '').join('\n') ?? ''
    } catch {
      return null
    }
  }
  const m = /^Lista: (.+?) \(([^,()]+), (\d+) créditos gastados(?:, con ([^,()]+?))?(?:, pedido (\w+))?\)\.(?: Les quedan (\d+) créditos)?/.exec(texto)
  if (!m) return null
  return { archivo: m[1], modelo: m[2], creditos: Number(m[3]), ...(m[4] ? { cuenta: m[4] } : {}), ...(m[5] ? { pedido: m[5] } : {}), ...(m[6] ? { quedan: Number(m[6]) } : {}) }
}

/**
 * Si la página dice que la cuenta ya no tiene sesión en Flow: Google la manda a entrar o, si conserva la de Google pero
 * no la de Flow, a la página pública (`/about`, «Crear con Google Flow»). Esa página tiene su propio ⋮, y sin verla así
 * todo pedido fallaba con «locator.waitFor: Timeout 10000ms exceeded» en vez de pasar a otra cuenta (avisado desde una
 * Mac, 21 de noviembre de 2026).
 */
export const sinSesion = (url: string) => url.startsWith('https://accounts.google.com/') || /^https:\/\/flow\.google\.com\/about\b/.test(url)

/**
 * En qué va un pedido (#33). La raya que importa es `enviado`: hasta pulsar la flecha de Flow no se gasta nada; desde
 * ahí un video pudo cobrarse aunque no baje. `descargar`: la tarjeta ya acabó, así que se cobró.
 */
export type FaseFlow = 'turno' | 'configurar' | 'enviando' | 'enviado' | 'descargar'
/** Lo que se sabe del cobro de un pedido que no dejó su archivo: nada, cobrado (sin MP4) o sin poder demostrarlo. */
export type CargoFlow = 'ninguno' | 'cobrado' | 'incierto'
/** Dónde falló un pedido: la fase, lo que no se pudo pulsar o esperar (`etiqueta`), la página y su captura. */
export interface FalloFlow {
  fase: FaseFlow
  mensaje: string
  etiqueta?: string
  url?: string
  captura?: string
  cuando: number
}
/** Un pedido como lo dice la API (`/api/flow/trabajos/<id>`): con su fase, su cobro y su fallo, si los hay. */
export type TrabajoFlowPublico = TrabajoFlow & { fase?: FaseFlow; cargo?: CargoFlow; fallo?: FalloFlow; cuentaFija?: string }
/** Un pedido en el registro de disco (`data/flow/trabajos.json`), que sobrevive a un reinicio. */
export type RegistroFlow = TrabajoFlowPublico & {
  fase: FaseFlow; salida: string; huella: string; creado: number; cambio: number
  hilo?: string; proyecto?: string; indicacion?: string; tarjeta?: string; anteriores?: string[]
  formato?: string; reservado?: number; recuperado?: boolean
  pendiente?: { prompt: string; formato: string; tope: number; referencias: string[]; cuadros: string[]; desde?: number; pausas?: number; cuentas: string[] }
}

/** El cobro de un pedido que falló, por su fase. Las imágenes no gastan créditos. `gasto`: lo que bajó el saldo, si se leyó. */
export function cargoDeFallo(tipo: 'imagen' | 'video', fase: FaseFlow, gasto?: number | null): CargoFlow {
  if (tipo === 'imagen' || fase === 'turno' || fase === 'configurar') return 'ninguno'
  if (fase === 'descargar') return 'cobrado'
  return gasto === 0 ? 'ninguno' : gasto ? 'cobrado' : 'incierto'
}

/** Un video que pudo pagarse y no dejó su archivo: pedirlo igual otra vez lo pagaría dos veces. */
export const pagadoSinArchivo = (r: Pick<RegistroFlow, 'estado' | 'cargo'>) => r.estado === 'error' && (r.cargo === 'cobrado' || r.cargo === 'incierto')

/**
 * Lo que Playwright no pudo pulsar o esperar, de su error («locator.click: Timeout 15000ms exceeded. … waiting for
 * locator('…')»): para saber qué botón cambió Flow.
 */
export function etiquetaDeFallo(mensaje: string): string | undefined {
  const m = /waiting for ((?:locator|getBy\w+)\(.*)$/m.exec(mensaje) ?? /^((?:locator|page|frame)\.\w+): Timeout \d+ms/m.exec(mensaje)
  return m?.[1].trim().slice(0, 300)
}

const PROYECTO_SLOTH = 'Está en el proyecto de Flow de Sloth: el usuario lo baja en Opciones → Google Flow → Abrir Flow.'

/**
 * Un pedido que estaba en camino cuando Sloth se apagó. Si su archivo ya está (con su huella), está lista. Si no, falla
 * diciendo si se pudo cobrar: antes de `enviado`, no; después, un video queda `incierto` (o `cobrado`, si ya acabó) y no
 * se repite sin permiso (`pagadoSinArchivo`).
 */
export function alReiniciar(r: RegistroFlow, hecho: boolean, ahora: number): RegistroFlow {
  if (r.estado !== 'en-fila' && r.estado !== 'generando') return r
  const base = { ...r, cambio: ahora, aviso: undefined }
  if (hecho) return { ...base, estado: 'lista', archivo: r.salida }
  const enviado = r.estado === 'generando' && (r.fase === 'enviando' || r.fase === 'enviado' || r.fase === 'descargar' || esVids(r.modelo))
  const cargo: CargoFlow = !enviado || r.tipo === 'imagen' ? 'ninguno' : esVids(r.modelo) ? 'incierto' : cargoDeFallo(r.tipo, r.fase)
  const error = cargo === 'ninguno'
    ? `Sloth se reinició antes de acabarlo${enviado ? '' : ' y antes de pedirlo a Flow'}: no se gastó nada. Pídelo otra vez.`
    : `Sloth se reinició después de pedirlo a ${esVids(r.modelo) ? 'Google Vids' : 'Flow'}${r.cuenta ? ` con ${r.cuenta}` : ''}: ${cargo === 'cobrado' ? 'ya se cobró' : 'pudo cobrarse'} y no se bajó. ${PROYECTO_SLOTH} No lo pidas otra vez sin decírselo al usuario.`
  return { ...base, estado: 'error', cargo, error }
}
