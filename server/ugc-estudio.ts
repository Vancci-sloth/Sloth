import { spawn } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { Readable } from 'node:stream'
import { finished, pipeline } from 'node:stream/promises'
import { once } from 'node:events'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { tmpdir } from 'node:os'
import {
  AVISOS_UGC, clipsUgc, combinacionUgc, conFijasUgc, CORRIENDO_UGC, esFlowUgc, ESTILOS_UGC, estiloDe, FORMATOS_UGC, guionClipUgc, guionEnteroUgc, ID_UGC, IDIOMA_UGC_POR_DEFECTO, idiomaDe, IDIOMAS_UGC, impideUgc, MAX_GUION_UGC, PESOS_UGC, PIEZAS_UGC, RESOLUCIONES_UGC,
  revisarPiezaUgc, TIPOS_UGC, tipoPiezaUgc,
  type EstiloUgc, type FormatoUgc, type IdiomaUgc, type PiezaUgc, type ProveedorEstudioUgc, type ResolucionUgc, type TrabajoUgc
} from '../shared/ugc-estudio.ts'
import { promptAudioUgc, tramosAudioUgc, type TramoUgc } from '../shared/ugc-audio.ts'
import { audioUgcListo } from './ugc-audios.ts'
import { PROVEEDORES_UGC } from '../shared/ugc.ts'
import { adaptadorDe, ADAPTADORES, deLlave, ErrorProveedor, pasajero, SALIDA_FLOW, type Adaptador, type PedidoUgc } from './ugc-adaptadores.ts'
import { credencialUgc } from './ugc.ts'
import { guardar } from './disco.ts'
import { carpetaSkill } from './skills.ts'

/**
 * Modelos UGC: el estudio donde una foto y una voz se vuelven un video de alguien hablando. Es su propia sección
 * (`web/src/ModelosUgc.tsx`), aparte de Modelos 3D, y no toca nada de aquella.
 *
 * Cada trabajo es una carpeta en `data/modelos-ugc/<id>`: su ficha (`trabajo.json`), lo que subiste (`foto.*`,
 * `guia.*`, `voz.*`), la voz sacada del guía (`voz-guia.m4a`) y el video que salió (`resultado.mp4`). La voz se saca
 * con FFmpeg aquí, en tu computadora. Qué se le manda al proveedor depende de su clase: a los de hablar, la foto y la
 * voz; a los de movimiento, la foto y el video guía; a Google Flow, solo la foto y el texto.
 *
 * Quién genera, cómo y qué admite está en `server/ugc-adaptadores.ts`; aquí no hay ninguna marca. La llave sale de
 * `credencialUgc` (`server/ugc.ts`), que da tu sesión si entraste con tu cuenta y, si no, la llave que tengas en uso.
 *
 * Uno a la vez: generar tira de la red y del proveedor, y hacer dos no termina antes. Los demás esperan en cola.
 *
 * Lo ya pagado no se pierde. En cuanto el proveedor acepta el trabajo, su número queda en la ficha (`remoto`): un corte
 * de red, un cierre de Sloth o un «Reintentar» vuelven a preguntar por ese mismo trabajo en vez de mandarlo otra
 * vez. El video nuevo se baja a un archivo aparte y solo reemplaza al anterior cuando está entero, y lo que viene
 * después de bajarlo (devolverle la voz) nunca lo marca como fallido: deja una `nota`.
 */

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')
/** Dónde viven los trabajos. La variable es para las pruebas, que no tocan los tuyos. */
const CASA = process.env.SLOTH_UGC_CASA || join(APP, 'data', 'modelos-ugc')
const carpeta = (id: string) => join(CASA, id)
const ficha = (id: string) => join(carpeta(id), 'trabajo.json')
const resultadoDe = (id: string) => join(carpeta(id), 'resultado.mp4')
/** La voz sacada del video guía. No empieza por `voz.`, así que nunca se confunde con el audio que subió el usuario. */
const vozDelGuia = (id: string) => join(carpeta(id), 'voz-guia.m4a')

/** Lo que dura como mucho un trabajo generándose en el proveedor, antes de dejar de esperarlo. */
const TOPE = 25 * 60_000
/** Lo que se espera, en total, a un proveedor con fila propia que no deja cancelar (Flow): su fila puede ir lenta. */
const TOPE_FILA = 3 * 60 * 60_000
/** Cada cuánto se le pregunta al proveedor. La variable es para las pruebas. */
const LATIDO = Number(process.env.SLOTH_UGC_LATIDO) || 5_000
/** Cuántas veces seguidas puede fallar la pregunta (red, 429, 5xx) antes de rendirse. Al minuto, más o menos. */
const FALLOS = 12
/** Cuántas veces seguidas se aguanta un estado que el adaptador no conoce: medio minuto, no los 25 del tope. */
const RAROS = 6
/** Cuántas veces se intenta bajar el video. */
const BAJADAS = 3
/** Cada cuánto se vuelve a pedir la llave mientras se espera: una sesión puede caducar a media generación. */
const RENOVAR = 5 * 60_000

const leerFicha = (id: unknown): TrabajoUgc | undefined => {
  // Un id que no tiene su forma no es un trabajo: ni `..`, ni otra carpeta, ni algo que no sea texto.
  if (typeof id !== 'string' || !ID_UGC.test(id)) return undefined
  try {
    const { size, mtimeMs } = statSync(ficha(id))
    let leida = leidas.get(id)
    if (leida?.size !== size || leida.mtimeMs !== mtimeMs) leidas.set(id, (leida = { size, mtimeMs, texto: readFileSync(ficha(id), 'utf8') }))
    const t = JSON.parse(leida.texto) as TrabajoUgc
    return t && t.id === id ? t : undefined
  } catch {
    leidas.delete(id)
    return undefined
  }
}
/**
 * El texto de cada ficha, mientras su archivo no cambie: la página las pide todas a cada rato, y abrir cien archivos se
 * llevaba 200 ms. El texto y no el trabajo: quien lo pide lo cambia antes de guardarlo.
 */
const leidas = new Map<string, { size: number; mtimeMs: number; texto: string }>()

function escribirFicha(t: TrabajoUgc) {
  mkdirSync(carpeta(t.id), { recursive: true })
  // `hayVideo` es de servir: se calcula al leer, no se guarda.
  const { hayVideo: _h, ...resto } = t
  leidas.delete(t.id)
  guardar(ficha(t.id), JSON.stringify(resto, null, 2))
}

/** Todos los trabajos, del más nuevo al más viejo. */
export function trabajosUgc(): TrabajoUgc[] {
  if (!existsSync(CASA)) return []
  return readdirSync(CASA)
    .flatMap((d) => leerFicha(d) ?? [])
    .sort((a, b) => b.creado - a.creado)
}

/** El archivo de una pieza (o del resultado), si está. */
export function archivoUgc(id: string, que: PiezaUgc | 'resultado'): string | undefined {
  if (que !== 'resultado' && !(PIEZAS_UGC as readonly string[]).includes(que)) return undefined
  const t = leerFicha(id)
  if (!t) return undefined
  if (que === 'resultado') {
    const r = resultadoDe(id)
    return existsSync(r) ? r : undefined
  }
  const nombre = guardadoComo(id, que)
  return nombre && existsSync(nombre) ? nombre : undefined
}

/** Cómo se llama en disco la pieza de un trabajo: siempre `foto.*`, `guia.*` o `voz.*`. */
function guardadoComo(id: string, que: PiezaUgc): string | undefined {
  if (!existsSync(carpeta(id))) return undefined
  const f = readdirSync(carpeta(id)).find((x) => x.startsWith(`${que}.`))
  return f && join(carpeta(id), f)
}

const nombreDe = (a: Adaptador) => a.nombre ?? PROVEEDORES_UGC.find((p) => p.id === a.id)?.nombre ?? a.id

/** Un adaptador como lo ven la página y la skill: quién es y qué admite. */
export const proveedorEstudio = (a: Adaptador): ProveedorEstudioUgc => ({
  id: a.id, nombre: nombreDe(a), clase: a.clase, que: a.que, limites: a.limites, cobra: a.cobra,
  formatos: a.formatos, resoluciones: a.resoluciones, usaGuion: a.usaGuion, usaEstilo: a.usaEstilo, piezas: a.piezas, estilos: a.estilos,
  estima: !!a.estimar
})

/** Google Flow: el de modo Flow que lleva el estilo de id «flow» (Natural), el suyo cuando no se elige otro. */
const soloFlow = (a: Adaptador) => esFlowUgc(a) && a.estilos.includes('flow')

/** El guion que llegó, comprobado: texto y con tope. */
function guionDe(guion: unknown): string {
  if (typeof guion !== 'string') throw new Error('El guion tiene que ser texto.')
  const limpio = guion.trim()
  if (limpio.length > MAX_GUION_UGC) throw new Error(`El guion pasa de ${MAX_GUION_UGC} caracteres (tiene ${limpio.length}): acórtalo.`)
  return limpio
}

/**
 * El audio del Audio Studio que se adjunta: su id, o vacío (o «ninguno») para quitarlo. Se guarda una copia de lo que
 * dice ahora, con sus pausas: lo que se corrija o se borre allí después no cambia este trabajo.
 */
function audioPedido(audio: unknown): TrabajoUgc['audio'] {
  if (audio === null || audio === '' || audio === 'ninguno') return undefined
  const a = audioUgcListo(audio)
  const dice = promptAudioUgc(a)
  if (!dice) throw new Error('Ese audio no tiene nada dicho: corrígelo en el Audio Studio.')
  // Los tramos se calculan ahora, con sus palabras medidas: después el audio puede corregirse o borrarse.
  return { id: a.id, nombre: a.nombre, dice, segundos: a.segundos, tramos: tramosAudioUgc(a) }
}

/** Quién escribe el prompt: el id de un modelo de IA, o vacío (o «directo») para que vaya lo que escribiste. */
function orquestadorPedido(orquestador: unknown): string | undefined {
  if (orquestador === null || orquestador === '' || orquestador === 'directo') return undefined
  if (typeof orquestador !== 'string' || orquestador.length > 160) throw new Error('Elige de la lista quién escribe el prompt.')
  return orquestador
}

/** El idioma en que habla: uno de la lista, o vacío para el de siempre (el español). */
function idiomaPedido(idioma: unknown): IdiomaUgc | undefined {
  if (idioma === null || idioma === '') return undefined
  const i = typeof idioma === 'string' ? IDIOMAS_UGC.find((x) => x.id === idioma) : undefined
  if (!i) throw new Error(`Ese idioma no está. Hay: ${IDIOMAS_UGC.map((x) => `${x.id} (${x.nombre})`).join(', ')}.`)
  return i.id
}

/** Lo escrito y lo del audio viajan juntos: entre los dos no pueden pasar del tope. Nunca se corta: se dice. */
function cabeGuion(t: Pick<TrabajoUgc, 'guion' | 'audio'>) {
  // Repartido en clips, a cada uno le va su tramo: cuenta el más largo.
  const dicho = t.audio?.tramos?.length ? Math.max(...t.audio.tramos.map((x) => x.dice.length)) : t.audio?.dice.length ?? 0
  const largo = t.guion.length + (t.audio ? dicho + 1 : 0)
  if (t.audio && largo > MAX_GUION_UGC) throw new Error(`Entre lo que escribiste y lo que dice el audio pasan de ${MAX_GUION_UGC} caracteres (son ${largo}): acorta el texto, o el audio en el Audio Studio.`)
}

/**
 * Quien escribe el prompt cuando se elige un orquestador: recibe el id del modelo, el encargo y la carpeta del trabajo,
 * y devuelve el prompt final. Lo pone el servidor al arrancar (un turno del agente, como en Imágenes); las pruebas
 * ponen uno de mentira.
 */
export type PreparadorUgc = (modelo: string, encargo: string, cwd: string) => Promise<string>
let preparador: PreparadorUgc | undefined
export const preparadorUgc = (p: PreparadorUgc | undefined) => void (preparador = p)

/**
 * Lo que devolvió el orquestador, sin lo que le ponen alrededor los modelos: saltos, marcas de Markdown, un «Aquí
 * tienes el prompt:» delante o unas comillas rectas envolviéndolo todo (dentro de comillas el generador lo diría en voz
 * alta). Unas «…» que lo envuelvan no se tocan: pueden ser lo dicho.
 */
export function promptLimpio(texto: string): string {
  let p = texto.replace(/```[a-z]*/gi, ' ').replace(/\*\*/g, '').split(/\s+/).join(' ').trim()
  p = p.replace(/^(?:aquí (?:tienes|está)[^:]*|(?:el )?prompt(?: final)?)\s*:\s*/i, '').trim()
  const envuelto = /^"([^"]*)"$/.exec(p) ?? /^“([^”]*)”$/.exec(p)
  return envuelto ? envuelto[1].trim() : p
}

/**
 * Por qué ese prompt no se puede mandar, o nada si vale. Con un audio (`dice`), cada tramo que se dice tiene que
 * seguir ahí, letra por letra y en su orden: un modelo que resume, traduce o recorta lo dicho no pasa.
 */
export function promptMalo(prompt: string, dice?: string): string | undefined {
  if (!prompt || prompt.length > MAX_GUION_UGC || /^(?:listo|hecho|ready)[.!]?$/i.test(prompt)) return `El modelo no devolvió un prompt de hasta ${MAX_GUION_UGC} caracteres`
  let desde = 0
  for (const [, tramo] of (dice ?? '').matchAll(/«([^»]*)»/g)) {
    const limpio = tramo.split(/\s+/).join(' ').trim()
    if (!limpio) continue
    const i = prompt.indexOf(limpio, desde)
    if (i < 0) return 'El modelo cambió o recortó lo que dice el audio'
    desde = i + limpio.length
  }
  return undefined
}

/** El encargo para el orquestador: qué tiene que escribir, para quién, y todo lo que hay que juntar. */
function encargoPrompt(t: TrabajoUgc, adaptador: Adaptador, tramo?: TramoUgc): string {
  const estilo = adaptador.usaEstilo ? estiloDe(t.estilo)?.indicacion : undefined
  // Encadenado, a cada clip se le encarga solo su tramo; la continuidad con el anterior la pone el código alrededor.
  const audio = adaptador.clase === 'referencia' && t.audio ? (tramo ? { ...t.audio, dice: tramo.dice, segundos: tramo.segundos } : t.audio) : undefined
  return [
    `Escribe el prompt final para ${nombreDe(adaptador)}, que genera un video UGC a partir de la foto de una persona${adaptador.clase === 'referencia' ? ' y de este texto: el video entero, con su voz, lo hace él' : adaptador.clase === 'habla' ? ' y de una voz ya grabada: el texto solo le dice cómo actúa mientras habla, no lo que dice' : ' y de un video guía del que copia el movimiento: el texto describe la escena'}.`,
    'Un solo párrafo, en prosa, sin listas ni títulos ni saltos de línea: primero quién es y la escena (encuadre, luz, gestos), luego lo que hace y, si habla, lo que dice.',
    // Con Google Flow el estilo no lo pone un video guía ni una voz: hay que armarlo con la foto y el texto, y eso lo hace quien escribe.
    ...(adaptador.clase === 'referencia'
      ? [
          'La foto adjunta en el generador es el protagonista (una persona, una mascota o un personaje): no describas su cara, su ropa ni sus rasgos, que salen de la foto; di solo «la persona de la foto» o «la mascota de la foto» y describe lo demás.',
          'Arma el estilo en UN solo plano continuo de unos 8 segundos, con la cámara quieta o en mano, que se pueda hacer partiendo de esa foto: di el sitio, el encuadre, la luz, qué hace con las manos y el cuerpo, y con qué ánimo habla. Sin cortes, sin cambios de escena ni de ropa, sin varios pasos.',
          'Si el usuario escribió poco o de forma vaga, completa tú la escena para que encaje con el estilo; si nombró un producto o un objeto, que aparezca como lo describió. Nada de logos ni letras legibles.',
          ...(estiloDe(t.estilo)?.enFlow ? [`Cómo se ve este estilo con la foto: ${estiloDe(t.estilo)!.enFlow}`] : [])
        ]
      : []),
    ...(audio
      ? [`Lo que dice el audio va TAL CUAL, palabra por palabra y en su idioma, cada tramo entre comillas «…» y en el mismo orden; entre tramo y tramo deja su pausa como viene, entre paréntesis y fuera de las comillas, por ejemplo (pausa de 0,8 s, respira); nunca como reloj tipo 0:03. Dentro de «…» solo va lo que se dice. No añadas, quites ni cambies ninguna palabra del audio.${audio.segundos > 8 ? ` El audio dura ${audio.segundos} s y el clip sale corto: no recortes lo dicho por tu cuenta.` : ''}`]
      : []),
    `Si el usuario puso algo entre comillas, eso se dice tal cual: no lo cambies.${audio ? ' Va antes que lo del audio.' : ''}`,
    'Conserva la intención del usuario y no inventes productos, marcas ni datos. No describas texto en pantalla ni subtítulos.',
    // El idioma: el modelo escribe lo dicho en él, y la frase que lo fija (y la de la interfaz) la pone el código detrás.
    ...(adaptador.clase === 'referencia'
      ? [`La persona habla en ${idiomaDe(t.idioma)?.nombre.toLowerCase() ?? 'español'}: lo que escribas que diga va en ese idioma, aunque el usuario lo haya descrito en otro. Lo que venga entre comillas${audio ? ' y lo del audio' : ''} no se traduce. No añadas tú la frase del idioma ni nada sobre la interfaz o la pantalla de un teléfono: eso se pone después.`]
      : []),
    `Responde solo con el prompt final, hasta ${MAX_GUION_UGC} caracteres. No uses herramientas ni escribas archivos.`,
    '',
    `Formato: ${t.formato}.`,
    ...(estilo ? [`Estilo: ${estilo}`] : []),
    `Lo que escribió el usuario: ${t.guion || '(nada: solo adjuntó el audio)'}`,
    ...(audio ? [`Lo que dice, con sus pausas (audio «${audio.nombre}»): ${audio.dice}`] : [])
  ].join('\n')
}

/** El estilo que llegó: uno de la lista, o ninguno si viene vacío. */
function estiloPedido(estilo: unknown): EstiloUgc | undefined {
  if (estilo === null || estilo === '' || estilo === 'ninguno') return undefined
  const e = typeof estilo === 'string' ? estiloDe(estilo) : undefined
  if (!e) throw new Error(`Ese estilo no existe. Hay: ${ESTILOS_UGC.map((x) => x.id).join(', ')} (o «ninguno»).`)
  return e.id
}

/** El detalle con que queda: el pedido si el proveedor lo saca, y si no (o no hay nada que elegir), el suyo. */
function detalleDe(a: Adaptador, pedido: ResolucionUgc | undefined, obligar: boolean): ResolucionUgc {
  if (a.resoluciones.length === 1) return a.resoluciones[0].valor
  if (pedido && (obligar || !a.resoluciones.length || a.resoluciones.some((r) => r.valor === pedido))) return pedido
  return a.resoluciones.find((r) => r.valor === '720p')?.valor ?? a.resoluciones[0]?.valor ?? '720p'
}

export function crearUgc(datos: { titulo?: unknown; proveedor?: unknown; formato?: unknown; resolucion?: unknown; guion?: unknown; estilo?: unknown; audio?: unknown; orquestador?: unknown; idioma?: unknown }): TrabajoUgc {
  datos = datos ?? {}
  const estilo = datos.estilo === undefined ? undefined : estiloPedido(datos.estilo)
  const idioma = datos.idioma === undefined ? undefined : idiomaPedido(datos.idioma)
  const audio = datos.audio === undefined ? undefined : audioPedido(datos.audio)
  const orquestador = datos.orquestador === undefined ? undefined : orquestadorPedido(datos.orquestador)
  let adaptador: Adaptador | undefined
  if (datos.proveedor !== undefined && datos.proveedor !== '') {
    adaptador = typeof datos.proveedor === 'string' ? adaptadorDe(datos.proveedor) : undefined
    if (!adaptador) throw new Error(`Con ese proveedor Sloth no sabe generar. Hay: ${ADAPTADORES.map((a) => a.id).join(', ')}.`)
  } else {
    // Sin proveedor, el modo Premium (el primero de pago); con el estilo de id «flow», Google Flow, como antes.
    adaptador = estilo === 'flow' ? ADAPTADORES.find(soloFlow) : ADAPTADORES.find((a) => !soloFlow(a))
  }
  if (!adaptador) throw new Error('Sloth todavía no sabe generar con ningún proveedor.')
  if (datos.formato !== undefined && !(FORMATOS_UGC as readonly unknown[]).includes(datos.formato)) throw new Error(`Ese formato no está. Hay: ${FORMATOS_UGC.join(', ')}.`)
  if (datos.resolucion !== undefined && !(RESOLUCIONES_UGC as readonly unknown[]).includes(datos.resolucion)) throw new Error(`Ese detalle no está. Hay: ${RESOLUCIONES_UGC.join(', ')}.`)
  const formato = (datos.formato as FormatoUgc | undefined) ?? (!adaptador.formatos.length || adaptador.formatos.includes('9:16') ? '9:16' : adaptador.formatos[0])
  const t: TrabajoUgc = {
    id: randomBytes(5).toString('hex'),
    creado: Date.now(),
    // Sin título y sin nada escrito, pero con un audio: se llama como el audio.
    titulo: (typeof datos.titulo === 'string' ? datos.titulo : '').trim().slice(0, 120) || audio?.nombre.slice(0, 120) || 'Sin título',
    proveedor: adaptador.id,
    formato,
    resolucion: detalleDe(adaptador, datos.resolucion as ResolucionUgc | undefined, true),
    guion: datos.guion === undefined ? '' : guionDe(datos.guion),
    // Con Google Flow, sin decir el estilo va el suyo de siempre («flow», Natural).
    estilo: estilo ?? (datos.estilo === undefined && soloFlow(adaptador) ? 'flow' : undefined),
    ...(audio ? { audio } : {}),
    ...(orquestador ? { orquestador } : {}),
    ...(idioma ? { idioma } : {}),
    piezas: {},
    estado: 'borrador'
  }
  const mal = combinacionUgc(proveedorEstudio(adaptador), t)
  if (mal) throw new Error(mal)
  cabeGuion(t)
  escribirFicha(t)
  return servida(t)
}

/** Lo que cambia el pedido: tocarlo deja sin valer el error de antes y el trabajo que el proveedor tuviera a medias. */
const DEL_PEDIDO = ['proveedor', 'formato', 'resolucion', 'guion', 'estilo', 'audio', 'orquestador', 'idioma'] as const
/** Con qué se compara cada cosa del pedido: el audio es un objeto, y lo que cuenta de él es lo que dice. */
const valorPedido = (t: TrabajoUgc, k: (typeof DEL_PEDIDO)[number]) =>
  // Del audio cuenta lo que dice y cómo se reparte en clips: el mismo audio vuelto a adjuntar puede salir ahora en varios.
  k === 'audio' ? t.audio && JSON.stringify([t.audio.dice, (t.audio.tramos?.length ?? 0) > 1 ? t.audio.tramos!.map((x) => x.dice) : []])
  // Sin idioma (los trabajos de antes) es el español: ponérselo no es un cambio.
  : k === 'idioma' ? t.idioma ?? IDIOMA_UGC_POR_DEFECTO : t[k]

/**
 * Si un proveedor con fila propia y sin cancelación (Flow) tiene todavía este pedido, en fila o haciéndose. Mientras
 * sea así no se borra ni se cambia: lo haría igual, y lo siguiente sería otro pedido que gasta otra vez.
 */
async function sigueEnFila(t: TrabajoUgc): Promise<Adaptador | undefined> {
  const adaptador = adaptadorDe(t.proveedor)
  if (!t.remoto || t.remotoDe !== t.proveedor || !adaptador?.repideGratis) return undefined
  const r = await adaptador.mirar('', t.remoto, { yaMismo: true }).catch(() => undefined)
  return r && !r.listo && !r.error ? adaptador : undefined
}

/** Para antes de tocar el pedido: lanza si el proveedor lo tiene todavía en su fila. Devuelve la ficha, releída. */
async function sinPedidoEnFila(t: TrabajoUgc): Promise<TrabajoUgc> {
  const tiene = await sigueEnFila(t)
  if (tiene) throw new Error(`${nombreDe(tiene)} todavía tiene este pedido y no deja cancelarlo: si lo cambias ahora lo hará igual, y generar después sería otro pedido que gasta otra vez. Recógelo con Reintentar, o cámbialo cuando termine.`)
  // Mientras se preguntaba pudo pasar de todo: que lo borraran o que lo pusieran a generar.
  const ahora = pedirTrabajo(t.id)
  if (vivo(t.id)) throw new Error('Ese trabajo está corriendo: cancélalo o espera a que termine.')
  return ahora
}

/** Cambia lo que se puede cambiar de un trabajo que no está corriendo. `estilo` vacío (o «ninguno») lo quita. */
export async function editarUgc(id: string, datos: { titulo?: unknown; proveedor?: unknown; formato?: unknown; resolucion?: unknown; guion?: unknown; estilo?: unknown; audio?: unknown; orquestador?: unknown; idioma?: unknown }): Promise<TrabajoUgc> {
  const t = pedirTrabajo(id)
  datos = datos ?? {}
  if (vivo(id)) throw new Error('Ese trabajo está corriendo: cancélalo o espera a que termine.')
  if (datos.proveedor !== undefined && (typeof datos.proveedor !== 'string' || !adaptadorDe(datos.proveedor)))
    throw new Error(`Con ese proveedor Sloth no sabe generar. Hay: ${ADAPTADORES.map((a) => a.id).join(', ')}.`)
  if (datos.formato !== undefined && !(FORMATOS_UGC as readonly unknown[]).includes(datos.formato)) throw new Error(`Ese formato no está. Hay: ${FORMATOS_UGC.join(', ')}.`)
  if (datos.resolucion !== undefined && !(RESOLUCIONES_UGC as readonly unknown[]).includes(datos.resolucion)) throw new Error(`Ese detalle no está. Hay: ${RESOLUCIONES_UGC.join(', ')}.`)
  const proveedor = (datos.proveedor as string | undefined) ?? t.proveedor
  const adaptador = adaptadorDe(proveedor)
  const otro = proveedor !== t.proveedor
  let estilo = datos.estilo === undefined ? t.estilo : estiloPedido(datos.estilo)
  // Al cambiar de proveedor sin decir el estilo, el que ya no fuera se cambiaría por uno suyo (hoy todos admiten todos).
  if (adaptador && otro && datos.estilo === undefined && (!estilo || !adaptador.estilos.includes(estilo))) estilo = soloFlow(adaptador) ? 'flow' : estilo === 'flow' ? adaptador.estilos[0] : estilo
  // Con Google Flow siempre hay estilo: sin ninguno, el suyo de siempre («flow», Natural), como al generar.
  if (adaptador && soloFlow(adaptador) && datos.estilo === undefined && !(estilo && adaptador.estilos.includes(estilo))) estilo = 'flow'
  const pedida = (datos.resolucion as ResolucionUgc | undefined) ?? t.resolucion
  const nuevo: TrabajoUgc = {
    ...t,
    titulo: (typeof datos.titulo === 'string' ? datos.titulo.trim().slice(0, 120) : '') || t.titulo,
    proveedor,
    formato: (datos.formato as FormatoUgc | undefined) ?? t.formato,
    // El detalle que el proveedor nuevo no saca se pasa al suyo; el que se pide a propósito se comprueba abajo.
    resolucion: adaptador ? detalleDe(adaptador, pedida, datos.resolucion !== undefined) : pedida,
    guion: datos.guion === undefined ? t.guion : guionDe(datos.guion),
    estilo,
    // El mismo id otra vez vuelve a copiar lo que el audio dice ahora: así se «actualiza» tras corregirlo.
    audio: datos.audio === undefined ? t.audio : audioPedido(datos.audio),
    orquestador: datos.orquestador === undefined ? t.orquestador : orquestadorPedido(datos.orquestador),
    idioma: datos.idioma === undefined ? t.idioma : idiomaPedido(datos.idioma)
  }
  // Solo cuenta lo que se pidió cambiar (y el estilo que arrastra un cambio de proveedor): renombrar un trabajo viejo
  // con una combinación que ya no vale tiene que poderse, y lo que aquí se normaliza solo no es un cambio del pedido.
  // El audio y el idioma solo son del pedido donde se usan (`referencia`): tocarlos en otro proveedor no toca lo ya pagado.
  const usaAudio = adaptador?.clase === 'referencia' || adaptadorDe(t.proveedor)?.clase === 'referencia'
  const cambio = DEL_PEDIDO.some((k) => ((k !== 'audio' && k !== 'idioma') || usaAudio) &&(datos[k] !== undefined || (k === 'estilo' && otro)) && valorPedido(nuevo, k) !== valorPedido(t, k))
  if (cambio && adaptador) {
    const mal = combinacionUgc(proveedorEstudio(adaptador), nuevo)
    if (mal) throw new Error(mal)
  }
  if (cambio && (datos.guion !== undefined || datos.audio !== undefined)) cabeGuion(nuevo)
  if (cambio) await sinPedidoEnFila(t)
  // Al tocar el pedido, el error de antes ya no cuenta, ni lo que el proveedor tuviera de él, ni el prompt que el
  // orquestador escribió para el pedido de antes. Cambiar el título no toca nada.
  if (cambio) Object.assign(nuevo, { estado: t.estado === 'error' ? 'borrador' : t.estado, error: undefined, nota: undefined, remoto: undefined, remotoDe: undefined, estimado: undefined, promptPreparado: undefined, enviado: undefined, clips: undefined })
  // Los clips que hubiera a medias eran de otro pedido: ya no valen.
  if (cambio) olvidarClips(id)
  escribirFicha(nuevo)
  return servida(nuevo)
}

function pedirTrabajo(id: string): TrabajoUgc {
  const t = leerFicha(id)
  if (!t) throw new Error('Ese trabajo ya no está.')
  return t
}

/** El archivo pesa más de lo que se admite. La ruta lo contesta con 413. */
export class DemasiadoPeso extends Error {}

/**
 * Si esa pieza se puede subir a ese trabajo, antes de leer un solo byte: que exista, que no corra, que el tipo valga y
 * que no pese de más. Devuelve el tipo ya limpio. `peso` es lo que anuncia quien sube (0 si no lo dice).
 */
export function puedeSubirUgc(id: string, que: PiezaUgc, tipo: string, peso: number, nombre?: string): string {
  if (!(PIEZAS_UGC as readonly string[]).includes(que)) throw new Error('No sé qué pieza es esa.')
  pedirTrabajo(id)
  if (vivo(id)) throw new Error('Ese trabajo está corriendo: cancélalo o espera a que termine.')
  const mal = revisarPiezaUgc(que, tipo, peso, nombre)
  if (mal) throw peso > PESOS_UGC[que] && tipoPiezaUgc(que, tipo, nombre) ? new DemasiadoPeso(mal) : new Error(mal)
  return tipoPiezaUgc(que, tipo, nombre)!
}

/**
 * Guarda una pieza que subió el usuario. Los datos pueden venir enteros o a trozos (la petición misma): a trozos van
 * directos al disco, sin juntarse en memoria, y lo que pasa del tope se descarta sin guardarlo. La pieza de antes no
 * se toca hasta que la nueva está entera.
 */
export async function subirUgc(id: string, que: PiezaUgc, tipo: string, datos: Buffer | AsyncIterable<Uint8Array>, nombre?: string): Promise<TrabajoUgc> {
  const limpio = puedeSubirUgc(id, que, tipo, Buffer.isBuffer(datos) ? datos.length : 0, nombre)
  await sinPedidoEnFila(pedirTrabajo(id))
  const tope = PESOS_UGC[que]
  mkdirSync(carpeta(id), { recursive: true })
  const parcial = join(carpeta(id), `subiendo-${que}-${randomBytes(3).toString('hex')}.parcial`)
  const salida = createWriteStream(parcial)
  let fallo: Error | undefined
  salida.on('error', (e) => (fallo = e))
  let peso = 0
  try {
    for await (const trozo of Buffer.isBuffer(datos) ? [datos] : datos) {
      peso += trozo.length
      // Lo que sobra se deja pasar sin guardarlo: cortar aquí cerraría la conexión y el navegador no leería el motivo.
      if (peso > tope || fallo) continue
      if (!salida.write(trozo)) await once(salida, 'drain')
    }
    salida.end()
    await finished(salida)
    if (fallo) throw fallo
    if (peso > tope) throw new DemasiadoPeso(revisarPiezaUgc(que, limpio, peso, nombre) ?? 'Pesa demasiado.')
    if (!peso) throw new Error('El archivo llegó vacío.')
    // Mientras subía pudo pasar de todo: que lo borraran o que lo pusieran a generar.
    const t = pedirTrabajo(id)
    if (vivo(id)) throw new Error('Ese trabajo se puso a generar mientras subía el archivo: súbelo cuando termine.')
    const viejo = guardadoComo(id, que)
    if (viejo) rmSync(viejo, { force: true })
    renameSync(parcial, join(carpeta(id), `${que}${TIPOS_UGC[que][limpio] || extname(nombre ?? '').toLowerCase() || '.bin'}`))
    // Una guía nueva deja sin valer la voz que se sacó de la anterior: se borra y se vuelve a sacar al generar. Una voz
    // que subió el usuario no se toca nunca, porque esa la puso él.
    if (que === 'guia') {
      rmSync(vozDelGuia(id), { force: true })
      // La que las versiones de antes dejaban como `voz.m4a` sin que nadie la subiera.
      const sobra = !t.piezas.voz && guardadoComo(id, 'voz')
      if (sobra) rmSync(sobra, { force: true })
    }
    const delPedido = adaptadorDe(t.proveedor)?.piezas.includes(que) ?? true
    const nuevo: TrabajoUgc = {
      ...t,
      piezas: { ...t.piezas, [que]: (nombre || que).slice(0, 200) },
      estado: t.estado === 'error' ? 'borrador' : t.estado,
      error: undefined, nota: undefined, remoto: undefined, remotoDe: undefined, enviado: undefined, estimado: undefined,
      // Con otra pieza de las que el proveedor usa es otro pedido: los clips encadenados a medias ya no valen. Una
      // voz o un guía que este proveedor no manda no los toca: están pagados.
      ...(delPedido ? { clips: undefined } : {}),
      // Lo que dura el video que ya hay no cambia por subir otra pieza: se vuelve a medir al generar.
      segundos: que === 'foto' || t.estado === 'listo' ? t.segundos : undefined
    }
    if (delPedido) olvidarClips(id)
    escribirFicha(nuevo)
    return servida(nuevo)
  } catch (e) {
    salida.destroy()
    rmSync(parcial, { force: true })
    throw e
  }
}

/** Quita una pieza subida: el archivo y su sitio en la ficha. Sin esto, una voz o un guía puestos por error no tenían salida. */
export async function quitarUgc(id: string, que: PiezaUgc): Promise<TrabajoUgc> {
  if (!(PIEZAS_UGC as readonly string[]).includes(que)) throw new Error('No sé qué pieza es esa.')
  const t = await sinPedidoEnFila(pedirTrabajo(id))
  for (let f = guardadoComo(id, que); f; f = guardadoComo(id, que)) rmSync(f, { force: true })
  if (que === 'guia') rmSync(vozDelGuia(id), { force: true })
  const { [que]: _fuera, ...piezas } = t.piezas
  const delPedido = adaptadorDe(t.proveedor)?.piezas.includes(que) ?? true
  const nuevo: TrabajoUgc = {
    ...t, piezas,
    estado: t.estado === 'error' ? 'borrador' : t.estado,
    error: undefined, nota: undefined, remoto: undefined, remotoDe: undefined, enviado: undefined, estimado: undefined,
    ...(delPedido ? { clips: undefined } : {}),
    segundos: que === 'foto' || t.estado === 'listo' ? t.segundos : undefined
  }
  if (delPedido) olvidarClips(id)
  escribirFicha(nuevo)
  return servida(nuevo)
}

/**
 * Borra un trabajo con todo lo suyo. El que se está generando no se borra: se cancela primero. Y el que un proveedor
 * sin cancelación (Flow) tiene todavía en su fila, tampoco: lo haría igual, y gastaría sin dejarte el video.
 */
export async function borrarUgc(id: string): Promise<void> {
  const t = pedirTrabajo(id)
  if (corriendo === id) throw new Error('Ese trabajo se está generando: cancélalo primero y bórralo después.')
  const tiene = await sigueEnFila(t)
  if (tiene) throw new Error(`${nombreDe(tiene)} todavía tiene este pedido en su fila y no deja cancelarlo: si lo borras ahora, lo hará igual y gastará sus créditos sin dejarte el video. Bórralo cuando termine.`)
  // Mientras se preguntaba pudo ponerse a generar.
  if (corriendo === id) throw new Error('Ese trabajo se está generando: cancélalo primero y bórralo después.')
  const i = cola.indexOf(id)
  if (i >= 0) cola.splice(i, 1)
  // Si esperaba una pausa del proveedor, deja de esperar: no hay nada mandado.
  soltarPausa(id)
  rmSync(carpeta(id), { recursive: true, force: true })
}

// ─── FFmpeg, en esta computadora ─────────────────────────────────────────────

function correr(programa: string, args: string[], env?: NodeJS.ProcessEnv): Promise<{ codigo: number; salida: string }> {
  return new Promise((listo) => {
    let salida = ''
    const p = spawn(programa, args, { windowsHide: true, ...(env ? { env: { ...process.env, ...env } } : {}) })
    p.stdout.on('data', (d) => (salida += d))
    p.stderr.on('data', (d) => (salida += d))
    p.on('error', () => listo({ codigo: -1, salida: 'no se pudo abrir' }))
    p.on('close', (c) => listo({ codigo: c ?? -1, salida }))
  })
}

const SIN_FFMPEG = 'Falta FFmpeg, que es quien saca la voz del video. Instálalo en Opciones → Requisitos y vuelve a intentarlo.'

/** Lo último que dijo FFmpeg, que es donde está el motivo. */
const ultimaLinea = (salida: string) => salida.trim().split('\n').slice(-1)[0] ?? ''

/** Exporta una copia local. El navegador encaja la portada en un JPEG con las dimensiones del video. */
export async function exportarMontajeUgc(id: string, entrada: number, salida: number, cuerpo: AsyncIterable<Buffer>) {
  const video = archivoUgc(id, 'resultado')
  if (!video) throw new Error('No se encontró el video del montaje.')
  if (![entrada, salida].every(n => Number.isFinite(n) && n >= 0 && n <= 5)) throw new Error('Los fundidos admiten de 0 a 5 segundos.')
  const trozos: Buffer[] = []
  let peso = 0
  for await (const trozo of cuerpo) {
    peso += trozo.length
    if (peso > 12 * 1024 * 1024) throw new DemasiadoPeso('La portada supera los 12 MB.')
    trozos.push(trozo)
  }
  const jpeg = Buffer.concat(trozos)
  if (peso && (jpeg[0] !== 255 || jpeg[1] !== 216 || jpeg[2] !== 255)) throw new Error('La portada debe ser una imagen JPEG.')
  const carpetaTemporal = mkdtempSync(join(tmpdir(), 'sloth-montaje-'))
  const limpiar = () => rmSync(carpetaTemporal, { force: true, recursive: true })
  const archivo = join(carpetaTemporal, 'montaje.mp4')
  try {
    const args = ['-nostdin', '-v', 'error', '-i', video]
    if (peso) {
      const portada = join(carpetaTemporal, 'portada.jpg')
      guardar(portada, jpeg)
      args.push('-f', 'image2', '-pattern_type', 'none', '-c:v', 'mjpeg', '-i', portada,
        '-filter_complex', "[0:v:0][1:v:0]overlay=enable='eq(n,0)':eof_action=repeat[v]", '-map', '[v]', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p')
    } else args.push('-map', '0:v:0', '-c:v', 'copy')
    args.push('-map', '0:a:0?')
    if (entrada || salida) {
      const segundos = await duracion(video, false)
      if (!segundos || !await traeSonido(video)) throw new Error('Para aplicar fundidos, el video necesita una pista de audio.')
      const filtros: string[] = []
      if (entrada) filtros.push(`afade=t=in:d=${Math.min(entrada, segundos / 2)}`)
      if (salida) {
        const d = Math.min(salida, segundos / 2)
        filtros.push(`afade=t=out:st=${segundos - d}:d=${d}`)
      }
      args.push('-af', filtros.join(','), '-c:a', 'aac', '-b:a', '192k')
    } else args.push('-c:a', 'copy')
    const r = await correr('ffmpeg', [...args, '-movflags', '+faststart', archivo])
    if (r.codigo !== 0) throw new Error(r.codigo === -1 ? 'Instala FFmpeg en Opciones → Requisitos.' : `No se pudo exportar el montaje. ${ultimaLinea(r.salida)}`)
    return { archivo, limpiar }
  } catch (e) { limpiar(); throw e }
}

/** Saca la voz del video guía a su .m4a (`voz-guia.m4a`), sin tocar el video ni el audio que haya subido el usuario. */
async function sacarVoz(id: string, guia: string): Promise<string> {
  const voz = vozDelGuia(id)
  rmSync(voz, { force: true })
  const r = await correr('ffmpeg', ['-nostdin', '-y', '-v', 'error', '-i', guia, '-vn', '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '128k', voz])
  if (r.codigo === -1) throw new Error(SIN_FFMPEG)
  if (r.codigo !== 0 || !existsSync(voz)) {
    rmSync(voz, { force: true })
    throw new Error(`Ese video no trae voz, o FFmpeg no pudo sacarla: ${ultimaLinea(r.salida)}`)
  }
  return voz
}

/**
 * Si un video trae pista de sonido. Los que copian el movimiento suelen devolverlo mudo. `undefined` es que no se pudo
 * saber (no está ffprobe): entonces el video no se toca.
 */
async function traeSonido(video: string): Promise<boolean | undefined> {
  const r = await correr('ffprobe', ['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', video])
  return r.codigo === 0 ? r.salida.includes('audio') : undefined
}

/** Le pone el audio al video sin volver a comprimir la imagen: copia el video y mete la voz al lado. */
async function ponerVoz(video: string, voz: string): Promise<void> {
  const con = `${video.slice(0, -4)}-con-voz.mp4`
  const r = await correr('ffmpeg', ['-nostdin', '-y', '-v', 'error', '-i', video, '-i', voz, '-map', '0:v:0', '-map', '1:a:0', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', con])
  if (r.codigo !== 0 || !existsSync(con)) {
    rmSync(con, { force: true })
    throw new Error(r.codigo === -1 ? 'falta FFmpeg' : ultimaLinea(r.salida) || 'FFmpeg no dijo por qué')
  }
  reemplazar(con, video)
}

/** Lo que dura un audio, en segundos. */
async function duracion(archivo: string, redondear = true): Promise<number | undefined> {
  const r = await correr('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', archivo])
  const n = Number(r.salida.trim())
  if (r.codigo !== 0 || !Number.isFinite(n)) return undefined
  return redondear ? Math.round(n) : n
}

/** Pone un archivo en el sitio de otro. En Windows el de antes puede estar abierto (se está viendo): se insiste un poco. */
export function reemplazar(nuevo: string, destino: string, mover: typeof renameSync = renameSync) {
  // Sin el nuevo no se toca el de antes: es lo único que hay.
  if (!existsSync(nuevo)) throw new Error('El video nuevo no está donde debía.')
  // El de antes se aparta, no se borra: si el que no se deja mover es el nuevo (lo tiene OneDrive, el antivirus u otro
  // FFmpeg), vuelve a su sitio. Antes se borraba y, si el nuevo seguía tomado, no quedaba ninguno.
  const apartado = `${destino}.de-antes`
  for (let intento = 0; ; intento++) {
    try {
      mover(nuevo, destino)
      return rmSync(apartado, { force: true })
    } catch (e) {
      if (intento >= 4) {
        if (!existsSync(destino) && existsSync(apartado)) renameSync(apartado, destino)
        throw e
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200)
      try {
        if (existsSync(destino)) (rmSync(apartado, { force: true }), renameSync(destino, apartado))
      } catch { /* Sigue tomado: se insiste en la vuelta siguiente. */ }
    }
  }
}

const DEVOLVER = 'Instala FFmpeg en Opciones → Requisitos y pulsa «Devolver la voz»: no vuelve a costar.'

/**
 * El último paso, de mejor esfuerzo: si el video salió mudo, se le pega la voz del guía. Nunca lanza, porque el video
 * ya está pagado y bajado: lo que no se pudo hacer vuelve como nota.
 */
async function devolverVoz(video: string, voz: string | undefined, sinVoz: string | undefined): Promise<string | undefined> {
  const suena = await traeSonido(video)
  if (suena) return undefined
  if (suena === undefined) return `No se pudo comprobar si el video trae sonido, porque falta FFmpeg. Si salió mudo: ${DEVOLVER[0].toLowerCase()}${DEVOLVER.slice(1)}`
  if (!voz) return `El video salió sin sonido y no había voz que devolverle: ${sinVoz ?? 'el video guía no trae audio.'}`
  try {
    await ponerVoz(video, voz)
    return undefined
  } catch (e) {
    return `El video salió sin sonido y no se le pudo devolver la voz (${mensajeDe(e)}). ${DEVOLVER}`
  }
}

const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e))

// ─── La cola ─────────────────────────────────────────────────────────────────

/** Los que esperan, en orden, y el que corre ahora. Es lo único que dice qué corre: la ficha puede venir de otro arranque. */
const cola: string[] = []
let corriendo: string | undefined
/** Con qué se corta al que corre: la marca que mira el bucle, y cómo despertarlo si está esperando. */
let corte: { cancelado: boolean; soltar?: () => void } | undefined

/** Si un trabajo corre o espera en este proceso. Las guardas miran esto, no el estado de la ficha. */
const vivo = (id: string) => corriendo === id || cola.includes(id) || pausados.has(id)

/** Cuántos modelos UGC se generan o esperan su turno ahora (los que esperan una pausa de Google no): para el aviso de carga. */
export const cargaUgc = () => cola.length + (corriendo ? 1 : 0)

export const ocupadoUgc = () => (corriendo || cola.length ? `Se está generando un modelo UGC. Cancélalo o espera a que termine.` : null)

function anotar(id: string, cambios: Partial<TrabajoUgc>) {
  const t = leerFicha(id)
  if (t) escribirFicha({ ...t, ...cambios })
}

/** Lo cancelaron. El mensaje dice qué pasó con el dinero. */
class Cancelado extends Error {}

/** Espera, pero se despierta enseguida si cancelan. */
const dormir = (ms: number) =>
  new Promise<void>((listo) => {
    const t = setTimeout(listo, ms)
    if (corte) corte.soltar = () => (clearTimeout(t), listo())
  })

/** Cuántas veces seguidas se espera a que acabe una pausa del proveedor antes de dejarlo en fallo, y lo más que se espera cada vez. */
const PAUSAS = 3
const PAUSA_MAXIMA = 2 * 60 * 60_000
/** La hora como la dice Flow en Opciones («12:38 p.m.»), para que la misma pausa no salga con dos relojes. */
const aLas = (ms: number) => new Date(ms).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })

/**
 * Los que esperan a que acabe una pausa del proveedor, con su temporizador. No ocupan el turno ni impiden reiniciar:
 * no hay nada mandado. Y cuántas pausas seguidas lleva cada uno en este intento.
 */
const pausados = new Map<string, ReturnType<typeof setTimeout>>()
const pausasDe = new Map<string, number>()
/** La señal con que `hacer` deja el turno para esperar la pausa: `siguiente` la convierte en un temporizador. */
class EnPausa extends Error {
  constructor(readonly hasta: number) { super('en pausa') }
}
const soltarPausa = (id: string) => {
  clearTimeout(pausados.get(id))
  pausados.delete(id)
  pausasDe.delete(id)
}

/** El reloj y el botón comparten la misma salida de la pausa. Solo el primero devuelve el trabajo a la cola. */
function volverDePausa(id: string) {
  if (!pausados.has(id)) return
  clearTimeout(pausados.get(id))
  pausados.delete(id)
  if (!leerFicha(id)) return void pausasDe.delete(id)
  anotar(id, { pausaHasta: undefined, pausasSeguidas: undefined, aviso: AVISOS_UGC.cola })
  cola.push(id)
  void siguiente()
}

function programarVuelta(id: string, hasta: number) {
  const reloj = setTimeout(() => volverDePausa(id), Math.max(0, hasta - Date.now()))
  reloj.unref?.()
  pausados.set(id, reloj)
}

/** Continúa el intento que el usuario estaba viendo, aunque el reloj venza mientras revisa la cuenta. */
export async function continuarUgc(id: string, intento: number, comprobarCuenta: () => Promise<void>): Promise<TrabajoUgc> {
  const pendiente = (t: TrabajoUgc) => typeof intento === 'number' && (
    (pausados.has(id) && t.pausaHasta === intento) || (t.estado === 'error' && t.terminado === intento)
  )
  let t = pedirTrabajo(id)
  if (!pendiente(t)) return servida(t)
  await comprobarCuenta()
  t = pedirTrabajo(id)
  if (!pendiente(t)) return servida(t)
  if (t.estado === 'error') return generarUgc(id)
  volverDePausa(id)
  return servida(pedirTrabajo(id))
}

/**
 * El proveedor está en pausa (Google pausa una cuenta un rato por «actividad inusual») y ese pedido no gastó nada: en
 * vez de fallar y que el usuario tenga que volver a pulsar, el trabajo deja el turno (lanza `EnPausa`) y vuelve a la
 * cola él solo cuando acabe. Si no merece esperar (la pausa es muy larga, o ya van varias seguidas) vuelve sin más, y
 * quien llama lanza el fallo de siempre. `hechos` son los clips ya pagados de un encadenado, para no decir que no se gastó.
 */
function esperarPausa(id: string, vuelveA: number, marca: string, que = 'el video', hechos = 0): void {
  const veces = (pausasDe.get(id) ?? 0) + 1
  if (veces > PAUSAS || vuelveA - Date.now() > PAUSA_MAXIMA) return
  pausasDe.set(id, veces)
  // Unos segundos de más: el reloj de quien pausa no es exactamente este. La hora que se dice es la suya.
  const hasta = vuelveA + 20_000
  anotar(id, {
    estado: 'cola', remoto: undefined, remotoDe: undefined, pausaHasta: hasta, pausasSeguidas: veces,
    // La hora va delante: es lo que importa, y así no se pierde donde el aviso se recorta.
    aviso: `En pausa hasta las ${aLas(vuelveA)}: ${marca} pausó la cuenta un rato y ${que} se manda solo. ${hechos ? 'Este clip no gastó nada' : 'No se gastó nada'}`
  })
  throw new EnPausa(hasta)
}

/** La llave con que se habla con ese proveedor, o el motivo por el que no se puede. */
async function llaveDe(a: Adaptador): Promise<string> {
  if (a.sinLlave) return ''
  // La variable es para las pruebas, que no tienen (ni tocan) tus llaves.
  const llave = process.env.SLOTH_UGC_LLAVE || ((await credencialUgc(a.id)) ?? '')
  if (!llave) throw new Error(`Conecta ${nombreDe(a)} en Opciones → Agentes de IA → Proveedores UGC: sin su llave no se puede generar.`)
  return llave
}

/**
 * Pone un trabajo a generar. Si hay otro, espera su turno. Si el proveedor ya tenía este mismo trabajo (se cortó, se
 * cerró Sloth, lo cancelaste aquí), se retoma preguntando por él, sin mandarlo ni pagarlo otra vez; `nuevo` lo
 * manda de cero pase lo que pase. Sobre uno ya listo es una toma nueva, salvo que conserve un trabajo a medias en el
 * proveedor (`remoto`, de una toma nueva que se cortó o se canceló): entonces se recoge ese. El video de ahora se
 * conserva hasta que el otro está entero.
 */
export async function generarUgc(id: string, opciones: { nuevo?: boolean } = {}): Promise<TrabajoUgc> {
  const t = pedirTrabajo(id)
  if (vivo(id)) return servida(t)
  const adaptador = adaptadorDe(t.proveedor)
  if (!adaptador) throw new Error('Con ese proveedor Sloth ya no sabe generar: cambia el proveedor.')
  // Con Google Flow siempre hay estilo: sin ninguno, el suyo de siempre («flow», Natural).
  if (soloFlow(adaptador) && !(t.estilo && adaptador.estilos.includes(t.estilo))) {
    t.estilo = 'flow'
    anotar(id, { estilo: 'flow' })
  }
  const impide = impideUgc(t, proveedorEstudio(adaptador))
  if (impide) throw new Error(impide)
  // Sin llave no hay nada que esperar en la cola: se dice ahora y no veinte minutos después.
  await llaveDe(adaptador)
  if (vivo(id)) return servida(pedirTrabajo(id))
  // De cero con un orquestador es otro texto, y para un proveedor que no deja cancelar (Flow) otro pedido: si todavía
  // tiene el de antes en su fila, haría y cobraría los dos. Se espera a que lo suelte.
  // (En un encadenado pasa igual sin orquestador: los clips siguientes salen de otro fotograma, que es otro pedido.)
  if (opciones.nuevo === true && (t.orquestador || clipsUgc(t, adaptador.clase).length)) {
    const tiene = await sigueEnFila(t)
    if (tiene) throw new Error(`${nombreDe(tiene)} todavía tiene este pedido y no deja cancelarlo: empezar de cero ahora sería otro pedido, y cobraría los dos. Recógelo con Reintentar, o empieza de cero cuando termine.`)
    if (vivo(id)) return servida(pedirTrabajo(id))
  }
  // De cero: porque se pide, o porque es otra toma de uno ya listo. Tras un fallo no: ahí se recoge lo que haya.
  // Tampoco si es una toma encadenada que se canceló a medias sobre un video de antes (queda «listo» por ese video):
  // sus clips hechos están pagados y se sigue desde ahí. Una toma que acabó bien ya no tiene archivos de clips.
  const aMedias = !!t.clips?.some((c, i) => c.listo && existsSync(archivoClip(id, i)))
  const deCero = opciones.nuevo === true || (t.estado === 'listo' && !t.remoto && !aMedias)
  if (deCero) {
    // Lo que Flow dejó sin recoger ya no se quiere: sin su huella, vuelve a generar de verdad.
    rmSync(join(carpeta(id), SALIDA_FLOW), { force: true })
    rmSync(join(carpeta(id), `${SALIDA_FLOW}.huella`), { force: true })
    olvidarClips(id)
  }
  // El número de otro proveedor (se cambió después) tampoco vale.
  const sinRemoto = deCero || t.remotoDe !== t.proveedor
  // El costo es del trabajo que el proveedor aceptó: al retomarlo se conserva, que algunos solo lo dicen al aceptarlo.
  anotar(id, { estado: 'cola', aviso: AVISOS_UGC.cola, error: undefined, nota: undefined, terminado: undefined, ...(sinRemoto ? { costo: undefined, remoto: undefined, remotoDe: undefined } : {}),
    // Otra toma se escribe de nuevo; tras un fallo o un corte se conserva el prompt ya hecho, que es el del pedido,
    // y los clips ya hechos de un trabajo encadenado, que están pagados.
    ...(deCero ? { promptPreparado: undefined, enviado: undefined, clips: undefined } : {}) })
  cola.push(id)
  void siguiente()
  return servida(pedirTrabajo(id))
}

/** En qué queda un trabajo que deja de correr sin terminar: con su video de antes si lo tenía, o en borrador. */
const enReposo = (id: string): Partial<TrabajoUgc> => {
  const r = resultadoDe(id)
  return existsSync(r) ? { estado: 'listo', terminado: Math.round(statSync(r).mtimeMs) } : { estado: 'borrador', terminado: undefined }
}

/**
 * Cancela un trabajo: lo saca de la cola, o corta al que corre. Lo que el proveedor ya recibió no se puede deshacer
 * desde aquí: la nota lo dice, y su número se queda en la ficha para recogerlo sin pagar otra vez.
 */
export function pararUgc(id: string): TrabajoUgc {
  const t = pedirTrabajo(id)
  const i = cola.indexOf(id)
  if (i >= 0) {
    cola.splice(i, 1)
    anotar(id, { ...enReposo(id), aviso: undefined, error: undefined, nota: t.remoto ? undefined : 'Lo sacaste de la cola: no se mandó nada.' })
  } else if (pausados.has(id)) {
    // Esperaba a que acabara una pausa del proveedor: no hay nada en vuelo. Los clips ya hechos se quedan.
    soltarPausa(id)
    const ya = (t.clips ?? []).filter((c) => c.listo).length
    anotar(id, {
      ...enReposo(id), aviso: undefined, error: undefined, pausaHasta: undefined, pausasSeguidas: undefined,
      nota: ya ? `Dejaste de esperar la pausa. Los ${ya} clips ya hechos quedan guardados y no se vuelven a pagar: Generar sigue desde el ${ya + 1}.` : 'Dejaste de esperar la pausa: no se gastó nada.'
    })
  } else if (corriendo === id && corte) {
    corte.cancelado = true
    anotar(id, { aviso: 'Cancelando' })
    corte.soltar?.()
  } else if (CORRIENDO_UGC(t.estado)) {
    // Dice que corre y no corre: una ficha de otro arranque. Se deja como cancelada.
    anotar(id, { ...enReposo(id), aviso: undefined, error: undefined })
  } else throw new Error('Ese trabajo no está corriendo.')
  return servida(pedirTrabajo(id))
}

async function siguiente() {
  if (corriendo) return
  const id = cola.shift()
  if (!id) return
  corriendo = id
  corte = { cancelado: false }
  try {
    anotar(id, { pausaHasta: undefined })
    await hacer(id)
    pausasDe.delete(id)
  } catch (e) {
    if (e instanceof EnPausa && corte?.cancelado) {
      // Lo cancelaron mientras llegaba la pausa: sin esto volvía a la cola él solo y se mandaba (y gastaba) después.
      pausasDe.delete(id)
      anotar(id, { ...enReposo(id), aviso: undefined, error: undefined, pausaHasta: undefined, pausasSeguidas: undefined, nota: 'Lo cancelaste justo cuando el proveedor pausó la cuenta: no se gastó nada.' })
    } else if (e instanceof EnPausa) {
      // Deja el turno a los demás y vuelve a la cola él solo cuando acabe la pausa. Si lo borraron, no vuelve.
      programarVuelta(id, e.hasta)
    } else {
      pausasDe.delete(id)
      if (e instanceof Cancelado) anotar(id, { ...enReposo(id), aviso: undefined, error: undefined, nota: e.message, pausaHasta: undefined })
      else anotar(id, { estado: 'error', aviso: undefined, error: mensajeDe(e), terminado: Date.now(), pausaHasta: undefined })
    }
  } finally {
    corriendo = undefined
    corte = undefined
    void siguiente()
  }
}

/** La voz de un trabajo, para mandarla o para devolvérsela al video. `sinVoz` es por qué no la hay, cuando no la hay. */
async function vozDe(id: string, t: TrabajoUgc, adaptador: Adaptador, guia: string | undefined, sacar: boolean): Promise<{ voz?: string; sinVoz?: string }> {
  if (adaptador.clase === 'referencia') return {}
  if (adaptador.clase === 'movimiento') {
    // Siempre la del propio guía: un audio que se subió antes, con otro proveedor, es de otra cosa y recortaría el video.
    if (!guia) return { sinVoz: 'no hay video guía.' }
    if (!sacar && existsSync(vozDelGuia(id))) return { voz: vozDelGuia(id) }
    // Un video sin voz no impide copiar el movimiento; para hablar, sí.
    return sacarVoz(id, guia).then((voz) => ({ voz }), (e) => ({ sinVoz: mensajeDe(e) }))
  }
  // Para hablar: el audio que subió el usuario manda solo si figura en la ficha; si no, la voz del video.
  const subida = t.piezas.voz ? guardadoComo(id, 'voz') : undefined
  if (subida) return { voz: subida }
  if (guia) return { voz: await sacarVoz(id, guia) }
  throw new Error('No hay ni voz ni video del que sacarla.')
}

// ─── Clips encadenados ───────────────────────────────────────────────────────
//
// Google Flow hace clips de unos 8 s. Cuando lo dicho en el audio adjunto no cabe en uno, se reparte en tramos
// (`tramosAudioUgc`) y se hace un clip por tramo, en serie: el primero sale de la foto y cada uno de los siguientes
// empieza en el último fotograma del anterior. Al final se unen en `resultado.mp4`. Cada clip queda en `clip-N.mp4` y
// apuntado en la ficha (`clips`) en cuanto está: un corte, un fallo o cancelar no hacen pagar de nuevo los ya hechos.

const archivoClip = (id: string, i: number) => join(carpeta(id), `clip-${i + 1}.mp4`)
/** El último fotograma del clip `i`: donde empieza el siguiente. Se saca una vez: otro distinto sería, para Flow, otro pedido. */
const cuadroDe = (id: string, i: number) => join(carpeta(id), `cuadro-${i + 1}.png`)

/** Borra los clips, sus huellas y sus fotogramas: al cambiar el pedido, al empezar de cero o al acabar de unirlos. */
function olvidarClips(id: string) {
  if (!existsSync(carpeta(id))) return
  for (const f of readdirSync(carpeta(id))) if (/^(?:clip-\d+\.mp4(?:\.huella)?|cuadro-\d+\.png|clips\.parcial\.mp4)$/.test(f)) rmSync(join(carpeta(id), f), { force: true })
}

/** Apunta algo de un clip sin pisar los demás: se relee la ficha, que pudo cambiar mientras tanto. */
function anotarClip(id: string, i: number, cambios: NonNullable<TrabajoUgc['clips']>[number]) {
  const t = leerFicha(id)
  if (!t) return
  const clips = Array.from({ length: Math.max(i + 1, t.clips?.length ?? 0) }, (_, k) => t.clips?.[k] ?? {})
  clips[i] = { ...clips[i], ...cambios }
  escribirFicha({ ...t, clips })
}

/** El último fotograma de un video, a PNG (sin otra compresión en cada eslabón). Lanza si no sale. */
export async function ultimoCuadro(clip: string, png: string, pausaSiguiente?: number, pausaAntes = 0): Promise<void> {
  // Un segundo desde el final y cada cuadro pisa al anterior: queda el último. Con menos margen puede no caer ninguno,
  // porque el sonido de Flow dura unos milisegundos más que la imagen.
  const dura = pausaSiguiente === undefined ? undefined : await duraImagen(clip)
  const borde = dura ? await bordesClip(clip, dura, pausaAntes, pausaSiguiente ?? 0) : undefined
  const buscar = borde && dura && borde.fin < dura ? ['-ss', instanteAnterior(borde.fin)] : ['-sseof', '-1']
  const temporal = png + '.parcial.png'
  const r = await correr('ffmpeg', ['-nostdin', '-y', '-v', 'error', ...buscar, '-i', clip, '-map', '0:v:0', '-an', ...(buscar[0] === '-ss' ? ['-frames:v', '1'] : []), '-fps_mode', 'passthrough', '-update', '1', '-pix_fmt', 'rgb24', temporal])
  if (r.codigo !== 0 || !existsSync(temporal) || !statSync(temporal).size) {
    rmSync(temporal, { force: true })
    throw new Error(r.codigo === -1 ? 'falta FFmpeg: instálalo en Opciones → Requisitos' : ultimaLinea(r.salida) || 'FFmpeg no sacó el fotograma')
  }
  reemplazar(temporal, png)
}

/** Lo que dura la imagen de un video, con decimales. El archivo dura un poco más: su sonido se pasa unos milisegundos. */
async function duraImagen(clip: string): Promise<number | undefined> {
  const r = await correr('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=duration', '-of', 'csv=p=0', clip])
  const n = Number(r.salida.trim().split(/\s+/)[0])
  return r.codigo === 0 && Number.isFinite(n) && n > 0 ? n : undefined
}

const CUADRO = 1 / 24
const instanteAnterior = (fin: number) => (Math.max(0, Math.ceil(fin / CUADRO - 0.001) - 1) * CUADRO).toFixed(6)

/** La guía para generar la siguiente toma y el montaje usan el mismo final, incluido el aire del guion. */
async function bordesClip(clip: string, dura: number, pausaAntes: number, pausaDespues: number) {
  const lectura = await correr('ffmpeg', ['-nostdin', '-hide_banner', '-nostats', '-i', clip, '-vn', '-af', 'highpass=f=180,lowpass=f=3500,silencedetect=noise=-30dB:d=0.2', '-f', 'null', '-'])
  const silencios = lectura.codigo === 0 ? [...lectura.salida.matchAll(/silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/g)].map((m) => ({ fin: Number(m[1]), inicio: Number(m[1]) - Number(m[2]) })) : []
  const primero = silencios[0], ultimo = silencios.at(-1)
  const aire = (pausa: number) => Math.max(0.15, pausa / 2)
  const inicio = primero && primero.inicio < 0.04 ? Math.max(0, primero.fin - aire(pausaAntes)) : 0
  const fin = ultimo && ultimo.fin >= dura - 0.04 ? Math.min(dura, ultimo.inicio + aire(pausaDespues)) : dura
  if (fin - inicio <= 0.5 || (primero && primero === ultimo && primero.inicio < 0.04 && primero.fin >= dura - 0.04)) return { inicio: 0, fin: dura }
  return { inicio: Math.floor(inicio / CUADRO) * CUADRO, fin: Math.min(dura, Math.ceil(fin / CUADRO) * CUADRO) }
}

/** Entre los cuadros aún silenciosos, busca el encuadre más parecido al que se acaba de ver. */
async function afinarEntrada(anterior: string, fin: number, clip: string, inicio: number) {
  if (inicio < 2 * CUADRO) return inicio
  const desde = inicio - 2 * CUADRO
  const vista = 'fps=24,scale=96:96,format=gray,crop=64:80'
  const filtro = `[0:v]${vista},trim=end_frame=1,setpts=PTS-STARTPTS[ref];[1:v]${vista},trim=end_frame=5,setpts=PTS-STARTPTS[c];[c][ref]blend=all_mode=difference,signalstats,metadata=mode=print:key=lavfi.signalstats.YAVG:file=-`
  const r = await correr('ffmpeg', ['-nostdin', '-v', 'error', '-ss', instanteAnterior(fin), '-i', anterior, '-ss', desde.toFixed(6), '-i', clip, '-filter_complex', filtro, '-an', '-f', 'null', '-'])
  const contraste = [...r.salida.matchAll(/lavfi.signalstats.YAVG=([\d.]+)/g)].map((m) => Number(m[1]))
  if (r.codigo || contraste.length !== 5) return inicio
  const minimo = Math.min(...contraste)
  return minimo < contraste[2] * 0.93 ? desde + contraste.indexOf(minimo) * CUADRO : inicio
}

/**
 * Quita las esperas en los extremos de cada toma. Si aún sobra tiempo, ajusta imagen y voz al mismo ritmo
 * para acercarse a la duración del audio adjunto. Cada junta cae en un fotograma entero.
 */
export async function unirClips(clips: string[], destino: string, pausas: number[] = [], segundosAudio?: number): Promise<number[] | void> {
  const cortes: number[] = []
  const datos = await Promise.all(clips.map(async (c) => ({ dura: await duraImagen(c), suena: await traeSonido(c) })))
  let r: { codigo: number; salida: string }
  if (datos.every((d) => d.dura && d.suena)) {
    const bordes: { inicio: number; fin: number }[] = []
    for (const [i, clip] of clips.entries()) {
      const borde = await bordesClip(clip, datos[i].dura!, pausas[i] ?? 0, pausas[i + 1] ?? 0)
      if (i) borde.inicio = await afinarEntrada(clips[i - 1], bordes[i - 1].fin, clip, borde.inicio)
      bordes.push(borde)
    }
    const total = bordes.reduce((s, b) => s + b.fin - b.inicio, 0)
    // Un texto editado puede ser mucho más largo que la grabación. Protege la dicción en ese caso.
    const ritmo = segundosAudio && Number.isFinite(segundosAudio) && segundosAudio > 0 ? Math.min(1.35, Math.max(1, total / segundosAudio)) : 1
    let acumulado = 0
    let cuadros = 0
    const filtros = clips.flatMap((_, i) => {
      const { inicio, fin: hasta } = bordes[i]
      acumulado += (hasta - inicio) / ritmo
      const nuevos = Math.max(1, Math.round(acumulado / CUADRO) - cuadros)
      cortes.push(cuadros * CUADRO)
      cuadros += nuevos
      const largo = (nuevos * CUADRO).toFixed(6)
      const corte = `start=${inicio.toFixed(6)}:end=${hasta.toFixed(6)}`
      const fin = i < clips.length - 1 ? `afade=t=out:st=${Math.max(0, Number(largo) - 0.015).toFixed(3)}:d=0.015,` : ''
      return [
        `[${i}:v]trim=${corte},settb=AVTB,setpts=(PTS-STARTPTS)/${ritmo},fps=24,tpad=stop_mode=clone:stop_duration=0.1,trim=end_frame=${nuevos},format=yuv420p,setsar=1[v${i}]`,
        `[${i}:a]atrim=${corte},asetpts=PTS-STARTPTS,atempo=${ritmo},apad,atrim=duration=${largo},${i ? 'afade=t=in:d=0.015,' : ''}${fin}aresample=48000,aformat=channel_layouts=stereo[a${i}]`
      ]
    })
    filtros.push(`${clips.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${clips.length}:v=1:a=1[v][a]`)
    r = await correr('ffmpeg', ['-nostdin', '-y', '-v', 'error', ...clips.flatMap((c) => ['-i', c]), '-filter_complex', filtros.join(';'), '-map', '[v]', '-map', '[a]',
      '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', destino])
  } else {
    const lista = `${destino}.txt`
    guardar(lista, clips.map((c) => `file '${c.replace(/\\/g, '/').replace(/'/g, `'\\''`)}'`).join('\n'))
    r = await correr('ffmpeg', ['-nostdin', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', lista, '-c', 'copy', '-movflags', '+faststart', destino])
    rmSync(lista, { force: true })
  }
  if (r.codigo !== 0 || !existsSync(destino) || !statSync(destino).size) {
    rmSync(destino, { force: true })
    throw new Error(r.codigo === -1 ? 'falta FFmpeg: instálalo en Opciones → Requisitos' : ultimaLinea(r.salida) || 'FFmpeg no dijo por qué')
  }
  if (cortes.length) return cortes
}

/** Con qué se saca el fotograma y se unen los clips. Las pruebas ponen los suyos, que no necesitan FFmpeg. */
export type VideoUgc = { ultimoCuadro: typeof ultimoCuadro; unir: typeof unirClips }
let video: VideoUgc = { ultimoCuadro, unir: unirClips }
export const herramientasVideoUgc = (v?: Partial<VideoUgc>) => void (video = { ultimoCuadro, unir: unirClips, ...v })

/** Los créditos que dice un costo («10 créditos de Google Flow (…), quedan 1030»), o 0 si no los dice. */
const creditosDe = (costo?: string) => Number(/^(\d+) crédito/.exec(costo ?? '')?.[1] ?? 0)

/** El trabajo cuando son varios clips encadenados. Retoma donde se quedó: los clips hechos no se piden otra vez. */
async function hacerEncadenado(id: string, t: TrabajoUgc, adaptador: Adaptador, foto: string, tramos: NonNullable<NonNullable<TrabajoUgc['audio']>['tramos']>) {
  const marca = nombreDe(adaptador)
  const n = tramos.length
  // El número que haya en la ficha es del clip que estaba en vuelo: el primero que falta.
  let remoto = t.remoto && t.remotoDe === t.proveedor ? t.remoto : undefined
  const hechos = () => (leerFicha(id)?.clips ?? []).filter((c, i) => c.listo && existsSync(archivoClip(id, i))).length
  let va = 0

  const revisar = () => {
    if (!corte?.cancelado) return
    const ya = hechos()
    if (ya === n) throw new Cancelado(`Lo cancelaste antes de unirlos. Los ${n} clips están hechos y pagados: Generar solo los une, sin gastar.`)
    const guardados = ya ? ` Los ${ya} clips ya hechos quedan guardados y no se vuelven a pagar: Generar sigue desde el ${ya + 1}.` : ''
    throw new Cancelado(
      remoto
        ? `Lo cancelaste aquí, pero ${marca} no deja cancelar un pedido ya mandado: el clip ${va + 1} sigue en su fila y gastará sus créditos cuando lo haga. Si pulsas Generar sin cambiar nada, se recoge sin gastar otra vez.${guardados}`
        : ya ? `Lo cancelaste entre un clip y otro.${guardados}` : 'Lo cancelaste antes de mandarlo: no se gastó nada.'
    )
  }
  /** Lo que se le añade a un fallo a medias, para que se sepa que lo hecho no se pierde. */
  const aMedias = (motivo: string) => {
    const ya = hechos()
    return new Error(`Clip ${va + 1} de ${n}: ${motivo}${ya ? ` Los ${ya} clips ya hechos quedan guardados: Reintentar sigue desde este, sin volver a pagarlos.` : ''}`)
  }

  for (va = 0; va < n; va++) {
    const i = va
    const salida = archivoClip(id, i)
    const antes = leerFicha(id)
    if (!antes) return // lo borraron mientras tanto
    if (antes.clips?.[i]?.listo && existsSync(salida)) continue
    revisar()

    // El prompt de este clip, fijado la primera vez: otro texto sería, para el proveedor, otro pedido que gasta otra vez.
    let prompt = antes.clips?.[i]?.prompt
    const conFoto = prompt ? antes.clips?.[i]?.conFoto === true : true
    if (!prompt) {
      let cuerpo: string | undefined
      if (adaptador.usaGuion && t.orquestador) {
        if (!preparador) throw new Error('Los agentes todavía no están listos para escribir el prompt: reinicia el backend, o elige «Prompt: Directo».')
        anotar(id, { estado: 'audio', aviso: `Clip ${i + 1} de ${n}: preparando el prompt` })
        const cortada = new Promise<undefined>((ok) => { if (corte) corte.soltar = () => ok(undefined) })
        let texto: string | undefined
        try {
          texto = await Promise.race([preparador(t.orquestador, encargoPrompt(t, adaptador, tramos[i]), carpeta(id)), cortada])
        } catch (e) {
          revisar()
          throw aMedias(`no se pudo preparar el prompt, y no se mandó nada (${mensajeDe(e)}). Reinténtalo, o elige «Prompt: Directo».`)
        } finally {
          if (corte) corte.soltar = undefined
        }
        revisar()
        cuerpo = promptLimpio(texto ?? '')
        const mal = promptMalo(cuerpo, tramos[i].dice)
        if (mal) throw aMedias(`${mal[0].toLowerCase()}${mal.slice(1)}, y no se mandó nada. Reinténtalo, o elige «Prompt: Directo».`)
      }
      prompt = guionClipUgc(t, adaptador, i, cuerpo)
      anotarClip(id, i, { prompt, conFoto })
    }

    // Del segundo en adelante, empieza donde acabó el anterior.
    const desde = i ? cuadroDe(id, i - 1) : undefined
    if (desde && !existsSync(desde)) {
      anotar(id, { aviso: `Clip ${i + 1} de ${n}: tomando el último fotograma del anterior` })
      await video.ultimoCuadro(archivoClip(id, i - 1), desde, conFoto ? tramos[i].pausaAntes : undefined, tramos[i - 1].pausaAntes).catch((e) => { throw aMedias(`no se pudo sacar el último fotograma del clip anterior (${mensajeDe(e)}).`) })
    }
    const pedido: PedidoUgc = {
      foto: { ruta: foto, tipo: tipoDe(foto) }, carpeta: carpeta(id), salida: `clip-${i + 1}.mp4`, ...(desde ? { desde: { ruta: desde, tipo: 'image/png' } } : {}),
      guion: prompt, conFoto, formato: t.formato, resolucion: t.resolucion, seguir: revisar
    }
    const llave = await llaveDe(adaptador)
    const mandar = async () => {
      anotar(id, { estado: 'subiendo', aviso: `Clip ${i + 1} de ${n}: mandándolo a ${marca}` })
      const r = await adaptador.empezar(llave, pedido)
      remoto = r.trabajo
      anotar(id, { remoto, remotoDe: t.proveedor })
    }
    const retomado = !!remoto
    if (!remoto) await mandar()
    revisar()

    anotar(id, { estado: 'generando', aviso: `Clip ${i + 1} de ${n}: ${retomado ? `preguntando a ${marca} por el que ya tenía` : `${marca} lo está generando`}` })
    const empezo = Date.now()
    let hasta = empezo + TOPE
    const limite = empezo + (adaptador.repideGratis ? TOPE_FILA : TOPE)
    let fallos = 0
    let repedidos = 0
    let costo: string | undefined
    for (let primera = true; ; primera = false) {
      if (!primera) await dormir(LATIDO)
      if (!leerFicha(id)) return
      revisar()
      if (Date.now() > Math.min(hasta, limite)) throw aMedias(`${marca} sigue con él después de ${Math.round((Date.now() - empezo) / 60_000)} min, y no deja cancelarlo. Pulsa Reintentar sin cambiar nada: lo recoge cuando esté, sin gastar otra vez.`)
      let r
      try {
        r = await adaptador.mirar(llave, remoto!)
        fallos = 0
      } catch (e) {
        // Flow guarda sus pedidos en memoria y los olvida al reiniciarse: si el clip ya está en la carpeta, pedirlo otra
        // vez lo recoge por su huella sin gastar; si no, pedirlo gasta, y eso lo decide el usuario.
        if (e instanceof ErrorProveedor && e.estado === 404 && adaptador.repideGratis) {
          if (existsSync(salida) && repedidos++ < 2) {
            await mandar()
            continue
          }
          anotar(id, { remoto: undefined, remotoDe: undefined })
          throw aMedias(perdidoEn(marca))
        }
        if (!pasajero(e)) {
          if (e instanceof ErrorProveedor && (e.estado === 404 || e.estado === 410)) anotar(id, { remoto: undefined, remotoDe: undefined })
          throw aMedias(mensajeDe(e))
        }
        if (++fallos >= FALLOS) throw aMedias(`${mensajeDe(e)} Puede haber salido en ${marca}: al reintentar se vuelve a preguntar por él, sin pagar de nuevo.`)
        anotar(id, { aviso: `Clip ${i + 1} de ${n}: sin respuesta de ${marca}, reintentando` })
        continue
      }
      if (r.error) {
        // El proveedor lo dio por perdido: ese pedido ya no se retoma, pero los clips de antes siguen ahí.
        anotar(id, { remoto: undefined, remotoDe: undefined })
        remoto = undefined
        // Salvo que solo esté en pausa y no haya gastado: se espera a que acabe y se manda otra vez este clip.
        // (Al volver, `hacer` corre de nuevo desde la ficha: sin número, manda este clip con su mismo prompt y fotograma.)
        if (r.vuelveA) esperarPausa(id, r.vuelveA, marca, `el clip ${i + 1} de ${n}`, hechos())
        throw aMedias(r.error)
      }
      if (r.enFila) hasta = Date.now() + TOPE
      if (r.costo) costo = r.costo
      if (r.listo) break
      if (r.aviso) anotar(id, { aviso: `Clip ${i + 1} de ${n}: ${r.aviso[0].toLowerCase()}${r.aviso.slice(1)}` })
    }
    if (!existsSync(salida)) throw aMedias(`${marca} dijo que estaba hecho, pero el video no llegó a la carpeta.`)
    // Hecho y pagado: se apunta antes que nada, y el número del pedido se suelta para el clip siguiente.
    // «Nada: ya lo tenía hecho» no es lo que costó: ese clip se cobró en el pedido que se perdió. Sin cifra no se apunta.
    anotarClip(id, i, { listo: true, ...(creditosDe(costo) ? { costo } : {}) })
    anotar(id, { remoto: undefined, remotoDe: undefined, costo: costoDeClips(id, n) })
    remoto = undefined
  }

  // Todos hechos: se unen. Si esto falla no se pierde nada: los clips siguen ahí y reintentar solo vuelve a unirlos.
  va = n - 1
  revisar()
  anotar(id, { estado: 'bajando', aviso: `Uniendo los ${n} clips` })
  const parcial = join(carpeta(id), 'clips.parcial.mp4')
  const destino = resultadoDe(id)
  let cortes: number[] | void
  try {
    cortes = await video.unir(tramos.map((_, i) => archivoClip(id, i)), parcial, tramos.map((tramo) => tramo.pausaAntes), t.audio?.segundos)
    reemplazar(parcial, destino)
  } catch (e) {
    rmSync(parcial, { force: true })
    throw new Error(`Los ${n} clips están hechos y pagados, pero no se pudieron unir (${mensajeDe(e)}). Pulsa Reintentar: solo vuelve a unirlos, sin gastar.`)
  }
  rmSync(`${destino}.huella`, { force: true })
  const quedan = /quedan \d+/.exec((leerFicha(id)?.clips ?? []).at(-1)?.costo ?? '')?.[0]
  const costo = costoDeClips(id, n, marca)
  const segundos = await duracion(destino).catch(() => undefined)
  // Primero queda apuntado como listo, y solo entonces se borran los clips: si algo se corta en medio, sobran
  // archivos, pero nunca queda una ficha «a medias» sin sus clips, que al reintentar los pediría (y pagaría) otra vez.
  anotar(id, {
    estado: 'listo', aviso: undefined, error: undefined, nota: undefined, terminado: Date.now(), remoto: undefined, remotoDe: undefined, clips: undefined,
    idiomaVideo: idiomaVideoDe(t, adaptador, leerFicha(id)?.clips?.[0]?.prompt),
    segundos, cortesVideo: cortes || undefined, ...(costo ? { costo: `${costo}${quedan ? `, ${quedan}` : ''}` } : {})
  })
  olvidarClips(id)
}

/** Lo gastado hasta ahora en los clips hechos, dicho de una vez; los recogidos sin cifra (ya cobrados antes) se cuentan aparte. */
function costoDeClips(id: string, n: number, marca?: string): string | undefined {
  const hechos = (leerFicha(id)?.clips ?? []).filter((c) => c.listo)
  const gastado = hechos.reduce((s, c) => s + creditosDe(c.costo), 0)
  const sinCifra = hechos.filter((c) => !creditosDe(c.costo)).length
  if (!gastado && !sinCifra) return undefined
  const cuantos = marca ? `en ${n} clips` : `en ${hechos.length} de ${n} clips`
  return `${gastado} créditos${marca ? ` de ${marca}` : ''} ${cuantos}${sinCifra ? ` (${sinCifra} ya ${sinCifra === 1 ? 'estaba cobrado' : 'estaban cobrados'} de antes)` : ''}`
}

/** El trabajo entero: la voz, la subida, la generación y la bajada. O, si el proveedor ya lo tenía, desde preguntar por él. */
async function hacer(id: string) {
  const t = pedirTrabajo(id)
  const adaptador = adaptadorDe(t.proveedor)
  if (!adaptador) throw new Error('Con ese proveedor Sloth ya no sabe generar: cambia el proveedor.')
  const marca = nombreDe(adaptador)
  const referencia = adaptador.clase === 'referencia'
  const usa = (p: PiezaUgc) => adaptador.piezas.includes(p)

  const foto = guardadoComo(id, 'foto')
  if (!foto) throw new Error('Falta la foto.')
  // Lo dicho no cabe en un clip: van varios, encadenados.
  const tramos = clipsUgc(t, adaptador.clase)
  if (tramos.length) return hacerEncadenado(id, t, adaptador, foto, tramos)
  // Lo que el proveedor no usa no se mira, aunque esté subido: un guía de antes no estorba a Google Flow.
  const guia = usa('guia') ? guardadoComo(id, 'guia') : undefined
  let remoto = t.remoto && t.remotoDe === t.proveedor ? t.remoto : undefined
  const retomado = !!remoto

  /** Para si lo cancelaron, diciendo qué pasa con lo que el proveedor ya tenga. */
  const revisar = () => {
    if (!corte?.cancelado) return
    throw new Cancelado(
      !remoto
        ? 'Lo cancelaste antes de mandarlo: no se gastó nada.'
        : adaptador.repideGratis
          ? `Lo cancelaste aquí, pero ${marca} no deja cancelar un pedido ya mandado: sigue en su fila y gastará sus créditos cuando lo haga. Si pulsas Generar sin cambiar nada, se recoge sin gastar otra vez.`
          : `Lo cancelaste aquí, pero ${marca} ya lo había recibido y puede cobrarlo. Si pulsas Generar sin cambiar nada, se recoge lo que haya hecho sin pagar otra vez.`
    )
  }

  // 1. La voz, aquí en tu computadora. Los de hablar la mandan; a los de movimiento se les devuelve al video al final,
  //    porque suelen entregarlo mudo. Los de `referencia` (Flow) no tienen voz ni guía: el audio lo hace el proveedor.
  let voz: string | undefined
  let sinVoz: string | undefined
  let segundos = retomado ? t.segundos : undefined
  // Al retomar, la voz solo hace falta para devolvérsela al video: los de hablar ya la mandaron.
  if (!referencia && !(retomado && adaptador.clase === 'habla')) {
    if (!retomado) anotar(id, { estado: 'audio', aviso: AVISOS_UGC.audio })
    ;({ voz, sinVoz } = await vozDe(id, t, adaptador, guia, !retomado))
  }
  if (!retomado) {
    // Lo que mide es lo que manda la duración del video: la voz para hablar, el guía para el movimiento.
    const medida = adaptador.clase === 'movimiento' ? guia : adaptador.clase === 'habla' ? voz : undefined
    segundos = medida ? await duracion(medida) : undefined
    const minimo = adaptador.limites?.minSegundos ?? 1
    const maximo = adaptador.limites?.maxSegundos ?? 600
    const que = adaptador.clase === 'movimiento' ? 'El video guía' : 'La voz'
    if (segundos !== undefined && segundos < minimo) throw new Error(`${que} dura ${segundos} s y ${marca} pide al menos ${minimo}.`)
    if (segundos !== undefined && segundos > maximo) throw new Error(`${que} dura ${segundos} s y ${marca} admite ${maximo} como mucho. Recórtalo.`)
    const mbGuia = adaptador.limites?.mbGuia
    if (mbGuia && guia && statSync(guia).size > mbGuia * 1024 * 1024) throw new Error(`El video guía pesa más de ${mbGuia} MB, que es el tope de ${marca}.`)
    anotar(id, { segundos })
  }
  revisar()

  // El prompt. «Directo»: el estilo, lo escrito y lo del audio, en ese orden. Con orquestador, ese modelo lo junta
  // todo en uno, una sola vez por pedido: lo que escribió queda en la ficha, y un reintento (o retomar lo que el
  // proveedor ya tiene) usa ese mismo, porque otro texto sería para el proveedor otro pedido, que gasta otra vez.
  // Si no lo consigue, se para aquí, antes de mandar nada: no se gastó nada.
  let guion = guionEnteroUgc(t, adaptador)
  if (adaptador.usaGuion && t.orquestador) {
    let preparado = t.promptPreparado
    if (!preparado && !retomado) {
      if (!preparador) throw new Error('Los agentes todavía no están listos para escribir el prompt: reinicia el backend, o elige «Prompt: Directo».')
      anotar(id, { estado: 'audio', aviso: 'Preparando el prompt' })
      // Cancelar suelta la espera al momento: el turno del modelo no se puede cortar, pero la cola no se queda parada.
      const cortada = new Promise<undefined>((ok) => { if (corte) corte.soltar = () => ok(undefined) })
      let texto: string | undefined
      try {
        texto = await Promise.race([preparador(t.orquestador, encargoPrompt(t, adaptador), carpeta(id)), cortada])
      } catch (e) {
        revisar()
        throw new Error(`No se pudo preparar el prompt, y no se mandó nada: ${e instanceof Error ? e.message : String(e)} Reinténtalo, o elige «Prompt: Directo».`)
      } finally {
        if (corte) corte.soltar = undefined
      }
      revisar()
      preparado = promptLimpio(texto ?? '')
      // Lo que no pasa no se guarda: así el reintento se lo vuelve a pedir al modelo en vez de mandar lo mismo.
      const mal = promptMalo(preparado, adaptador.clase === 'referencia' ? t.audio?.dice : undefined)
      if (mal) throw new Error(`${mal}, y no se mandó nada. Reinténtalo, o elige «Prompt: Directo».`)
      anotar(id, { promptPreparado: preparado })
    }
    // En la ficha queda lo que escribió el modelo; el idioma y lo de la interfaz (`referencia`) los pone el código detrás.
    if (preparado) guion = conFijasUgc(preparado, t, adaptador.clase)
  }
  // Lo ya mandado se vuelve a pedir con su mismo texto: quien reconoce el pedido por él (la huella de Flow) solo así
  // lo recoge sin gastar, aunque las frases fijas hayan cambiado desde entonces. Un pedido con número y sin texto
  // guardado es de antes de que existieran esas frases: se mandó sin ellas.
  if (t.enviado !== undefined) guion = t.enviado
  else if (retomado && referencia) guion = t.orquestador && t.promptPreparado ? t.promptPreparado : guionEnteroUgc(t, adaptador, false)

  // Flow va con la cuenta de Google que ya está conectada (su propio servidor la usa); los demás, con su llave.
  let llave = await llaveDe(adaptador)
  let pedida = Date.now()

  const pedido: PedidoUgc = {
    foto: { ruta: foto, tipo: tipoDe(foto) },
    ...(voz && usa('voz') ? { voz: { ruta: voz, tipo: tipoDe(voz) } } : {}),
    ...(guia ? { guia: { ruta: guia, tipo: tipoDe(guia) } } : {}),
    carpeta: carpeta(id),
    guion,
    formato: t.formato,
    resolucion: t.resolucion,
    segundos,
    // Cancelar mientras suben los archivos corta antes de crear el trabajo: todavía no se gastó nada.
    seguir: revisar
  }

  // 2. A su API. Subir y mandar van juntos en el adaptador, porque hay proveedores cuyas URLs de subida caducan.
  //    En cuanto lo acepta, su número va a la ficha: desde aquí, todo lo que falle se retoma sin volver a mandarlo.
  const mandar = async () => {
    const piezas = [usa('foto') && 'la foto', pedido.voz && 'la voz', pedido.guia && 'el video guía'].filter(Boolean).join(' y ')
    anotar(id, { estado: 'subiendo', aviso: `Mandando ${piezas} a ${marca}` })
    const r = await adaptador.empezar(llave, pedido)
    remoto = r.trabajo
    anotar(id, { remoto, remotoDe: t.proveedor, enviado: guion, ...(r.costo ? { costo: r.costo } : {}) })
  }
  if (!remoto) await mandar()
  revisar()

  // 3. Esperarlo.
  anotar(id, { estado: 'generando', aviso: retomado ? `Preguntando a ${marca} por el video que ya tenía` : `${marca} lo está generando` })
  const empezo = Date.now()
  // Con fila propia y sin cancelación (Flow), el tope corre desde que deja la fila; y en total, mucho más.
  let hasta = empezo + TOPE
  const limite = empezo + (adaptador.repideGratis ? TOPE_FILA : TOPE)
  let listo: { video?: string; archivo?: string } | undefined
  let fallos = 0
  let raros = 0
  let repedidos = 0
  let primera = true
  while (!listo) {
    if (!primera) await dormir(LATIDO)
    primera = false
    if (!leerFicha(id)) return // lo borraron mientras tanto
    revisar()
    if (Date.now() > Math.min(hasta, limite)) {
      const minutos = Math.round((Date.now() - empezo) / 60_000)
      throw new Error(
        adaptador.repideGratis
          ? `${marca} sigue con este pedido después de ${minutos} min, y no deja cancelarlo. Pulsa Reintentar sin cambiar nada: lo recoge cuando esté, sin gastar otra vez. No cambies el texto ni la foto mientras tanto, o se pediría (y gastaría) otro.`
          : `${marca} lleva ${minutos} min sin terminarlo (trabajo ${remoto}). Pulsa Reintentar: se vuelve a preguntar por ese mismo trabajo, sin pagar otra vez. Si en su panel ves que no va a salir, mándalo de cero.`
      )
    }
    if (!adaptador.sinLlave && Date.now() - pedida > RENOVAR) {
      llave = await llaveDe(adaptador).catch(() => llave)
      pedida = Date.now()
    }
    let r
    try {
      r = await adaptador.mirar(llave, remoto!)
      fallos = 0
    } catch (e) {
      // Un proveedor que guarda sus pedidos en memoria (Flow) los olvida al reiniciarse. Si lo hecho ya está en la
      // carpeta, se pide otra vez y su huella lo recoge sin gastar; si no, pedirlo otra vez gasta: lo decide el usuario.
      if (e instanceof ErrorProveedor && e.estado === 404 && adaptador.repideGratis) {
        if (hechoSinRecoger(id) && repedidos++ < 2) {
          await mandar()
          anotar(id, { estado: 'generando', aviso: `${marca} lo está generando` })
          continue
        }
        anotar(id, { remoto: undefined, remotoDe: undefined })
        throw new Error(perdidoEn(marca))
      }
      // La llave caducó a media espera: con otra recién pedida suele valer.
      if (deLlave(e) && !adaptador.sinLlave && ++fallos <= 3) {
        llave = await llaveDe(adaptador).catch(() => llave)
        pedida = Date.now()
        continue
      }
      if (!pasajero(e)) {
        // Lo que el proveedor ya no conoce no se va a recoger nunca: se olvida, y el siguiente intento empieza de cero.
        if (e instanceof ErrorProveedor && (e.estado === 404 || e.estado === 410)) anotar(id, { remoto: undefined, remotoDe: undefined })
        throw e
      }
      if (++fallos >= FALLOS) throw new Error(`${mensajeDe(e)} El video puede haber salido en ${marca}: al reintentar se vuelve a preguntar por él, sin pagar de nuevo.`)
      anotar(id, { aviso: `Sin respuesta de ${marca}, reintentando` })
      continue
    }
    if (r.error) {
      // El proveedor lo dio por perdido: ese trabajo ya no se retoma.
      anotar(id, { remoto: undefined, remotoDe: undefined })
      // Salvo que solo esté en pausa y no haya gastado: se espera a que acabe y se manda otra vez, sin molestar.
      // (Al volver, `hacer` corre de nuevo desde la ficha: sin número, lo manda otra vez con el mismo prompt.)
      if (r.vuelveA) esperarPausa(id, r.vuelveA, marca)
      throw new Error(r.error)
    }
    if (r.raro) {
      if (++raros >= RAROS) throw new Error(`${marca} dejó el trabajo en un estado que Sloth no conoce («${r.raro}»). Mira en su panel si salió; al reintentar se vuelve a preguntar por ese mismo trabajo, sin pagar otra vez.`)
    } else raros = 0
    if (r.enFila) hasta = Date.now() + TOPE
    if (r.costo) anotar(id, { costo: r.costo })
    if (r.listo) listo = { video: r.video, archivo: r.archivo }
    else if (r.aviso) {
      const minutos = Math.round((Date.now() - empezo) / 60_000)
      anotar(id, { aviso: adaptador.repideGratis && minutos >= 20 ? `${r.aviso} (lleva ${minutos} min: su fila la comparte con Imágenes y con los agentes)` : r.aviso })
    }
  }

  // 4. Bajarlo. Las URLs de los proveedores están firmadas y caducan, así que el video se queda aquí. Va a un archivo
  //    aparte y solo al final ocupa el sitio del resultado: si la bajada se corta, el video de antes sigue entero.
  anotar(id, { estado: 'bajando', aviso: AVISOS_UGC.bajando })
  const destino = resultadoDe(id)
  if (listo.archivo) {
    // El que ya quedó en disco (Flow lo guarda él mismo en la carpeta) se mueve. Al moverlo se va también su huella:
    // así «Generar otra vez» genera de verdad, y lo que Flow hizo y nadie recogió sigue saliendo sin gastar.
    if (resolve(listo.archivo) !== resolve(destino)) {
      reemplazar(listo.archivo, destino)
      rmSync(`${listo.archivo}.huella`, { force: true })
    }
  } else {
    const parcial = join(carpeta(id), 'resultado.parcial.mp4')
    let url = listo.video!
    for (let intento = 1; ; intento++) {
      try {
        const res = await fetch(url, { headers: adaptador.bajadaCon?.(llave), signal: AbortSignal.timeout(10 * 60_000) })
        if (!res.ok || !res.body) throw new Error(`respondió ${res.status}`)
        await pipeline(Readable.fromWeb(res.body as any), createWriteStream(parcial))
        if (!statSync(parcial).size) throw new Error('llegó vacío')
        break
      } catch (e) {
        rmSync(parcial, { force: true })
        if (intento >= BAJADAS) throw new Error(`No se pudo bajar el video de ${marca} (${mensajeDe(e)}). El video está hecho: pulsa Reintentar y se baja sin pagar otra vez.`)
        anotar(id, { aviso: `La bajada se cortó, reintentando (${intento + 1} de ${BAJADAS})` })
        await dormir(LATIDO)
        revisar()
        // La URL firmada pudo caducar, y la llave también: se piden las dos de nuevo.
        if (!adaptador.sinLlave) llave = await llaveDe(adaptador).catch(() => llave)
        const otra = await adaptador.mirar(llave, remoto!).catch(() => undefined)
        if (otra?.listo && otra.video) url = otra.video
      }
    }
    reemplazar(parcial, destino)
  }
  // La huella que las versiones de antes dejaban junto al resultado ya no dice nada.
  rmSync(`${destino}.huella`, { force: true })

  // 5. La voz de vuelta, de mejor esfuerzo. Los que copian el movimiento entregan el video mudo: se le pega el audio
  //    del guía, sin volver a comprimir la imagen. Si ya venía con sonido, no se toca; los de hablar y Flow ya lo
  //    traen. Desde aquí nada marca el trabajo como fallido: el video está pagado y en disco.
  let nota: string | undefined
  if (adaptador.clase === 'movimiento') {
    anotar(id, { aviso: 'Comprobando el sonido del video' })
    nota = await devolverVoz(destino, voz, sinVoz).catch((e) => `El video está guardado, pero no se pudo comprobar su sonido: ${mensajeDe(e)}`)
  }
  // El idioma con que salió queda con el video: el ajuste puede cambiar después sin que el video cambie.
  anotar(id, { estado: 'listo', aviso: undefined, error: undefined, nota, cortesVideo: [0], terminado: Date.now(), remoto: undefined, remotoDe: undefined, enviado: undefined, idiomaVideo: idiomaVideoDe(t, adaptador, guion) })
}

/**
 * En qué idioma se pidió el video que acaba de salir: solo se sabe donde la voz la hace el proveedor (`referencia`) y
 * si en lo que se mandó iba la frase del idioma (un pedido de antes, recogido ahora, no la llevaba).
 */
const idiomaVideoDe = (t: TrabajoUgc, adaptador: Adaptador, mandado?: string): IdiomaUgc | undefined => {
  if (adaptador.clase !== 'referencia') return undefined
  const idioma = idiomaDe(t.idioma) ?? idiomaDe()!
  return mandado === undefined || mandado.includes(idioma.indicacion) ? idioma.id : undefined
}

/**
 * Le devuelve la voz a un video ya hecho que salió mudo, sin generar nada: para cuando faltaba FFmpeg al terminar.
 * Solo tiene sentido con los que copian el movimiento.
 */
export async function vozUgc(id: string): Promise<TrabajoUgc> {
  const t = pedirTrabajo(id)
  if (vivo(id)) throw new Error('Ese trabajo está corriendo: espera a que termine.')
  const video = resultadoDe(id)
  if (!existsSync(video)) throw new Error('Ese trabajo todavía no tiene video.')
  const guia = guardadoComo(id, 'guia')
  if (!guia) throw new Error('No hay video guía del que sacar la voz.')
  const suena = await traeSonido(video)
  if (suena === undefined) throw new Error(SIN_FFMPEG)
  if (!suena) {
    const voz = existsSync(vozDelGuia(id)) ? vozDelGuia(id) : await sacarVoz(id, guia)
    await ponerVoz(video, voz).catch((e) => {
      throw new Error(`No se pudo devolverle la voz al video: ${mensajeDe(e)}`)
    })
  }
  // El archivo cambió: con otra fecha, la página lo vuelve a cargar en vez de seguir con el mudo que ya tenía.
  anotar(id, { nota: undefined, ...(suena ? {} : { terminado: Date.now() }) })
  return servida(pedirTrabajo(id))
}

/**
 * Lo que costará, preguntado antes de generar. No gasta: lo que se sabe sin red sale al momento, y lo que hay que
 * preguntarle al proveedor (Hedra) sube la foto y la voz, por eso es una orden aparte y no va en cada lectura.
 */
export async function estimarUgc(id: string): Promise<TrabajoUgc> {
  const t = pedirTrabajo(id)
  if (vivo(id)) throw new Error('Ese trabajo está corriendo: espera a que termine.')
  const adaptador = adaptadorDe(t.proveedor)
  if (!adaptador) throw new Error('Con ese proveedor Sloth ya no sabe generar: cambia el proveedor.')
  const impide = impideUgc(t, proveedorEstudio(adaptador))
  if (impide) throw new Error(impide)
  let estimado = adaptador.antes?.(t)
  if (!estimado && adaptador.estimar) {
    const foto = guardadoComo(id, 'foto')
    if (!foto) throw new Error('Falta la foto.')
    const guia = adaptador.piezas.includes('guia') ? guardadoComo(id, 'guia') : undefined
    const { voz } = await vozDe(id, t, adaptador, guia, false)
    const llave = await llaveDe(adaptador)
    estimado = await adaptador.estimar(llave, {
      foto: { ruta: foto, tipo: tipoDe(foto) },
      ...(voz ? { voz: { ruta: voz, tipo: tipoDe(voz) } } : {}),
      ...(guia ? { guia: { ruta: guia, tipo: tipoDe(guia) } } : {}),
      guion: t.promptPreparado ?? guionEnteroUgc(t, adaptador), formato: t.formato, resolucion: t.resolucion, segundos: t.segundos
    })
  }
  if (!estimado) throw new Error(`${nombreDe(adaptador)} no dice lo que cuesta antes de generar.${adaptador.cobra ? ` ${adaptador.cobra}` : ''}`)
  // Mientras se preguntaba pudo cambiar: solo se apunta si sigue ahí y quieto.
  if (!vivo(id)) anotar(id, { estimado })
  return servida(pedirTrabajo(id))
}

/** De qué tipo es un archivo del estudio, por su extensión: la misma tabla con que se guardó. */
export const tipoDe = (ruta: string) => {
  const extension = extname(ruta).toLowerCase()
  if (extension === '.mp4') return 'video/mp4'
  for (const tipos of Object.values(TIPOS_UGC)) for (const [tipo, e] of Object.entries(tipos)) if (e === extension) return tipo
  return 'application/octet-stream'
}

/** Qué pide cada clase de proveedor, dicho para el agente. */
const PIDE: Record<Adaptador['clase'], string> = {
  habla: 'la foto y una voz (un audio, o un video del que sacarla)',
  movimiento: 'la foto y un video guía, del que copia el movimiento',
  referencia: 'solo la foto y el texto: sin video ni audio, el video entero lo hace el proveedor'
}

/**
 * Abre (o retoma) el hilo donde el agente ayuda con este trabajo: escribe el guion, cambia los ajustes y pulsa
 * generar por ti, con la skill `modelos-ugc`. Trabaja en la carpeta del trabajo; el script (`ugc.mjs`) no está ahí
 * sino junto a la skill, y por eso el mensaje lleva su ruta entera. Si el hilo guardado ya no existe (`existe`), se
 * abre otro.
 */
export function chatUgc(id: string, abrir: (t: TrabajoUgc, cwd: string, mensaje: string) => string, existe: (hilo: string) => boolean = () => true): TrabajoUgc {
  const t = pedirTrabajo(id)
  if (t.hilo && existe(t.hilo)) return servida(t)
  const adaptador = adaptadorDe(t.proveedor)
  const nombre = adaptador ? nombreDe(adaptador) : (PROVEEDORES_UGC.find((x) => x.id === t.proveedor)?.nombre ?? t.proveedor)
  const tiene = Object.entries(t.piezas).map(([k, v]) => `${k} (${v})`).join(', ') || 'nada todavía'
  const skill = carpetaSkill('modelos-ugc')
  const script = skill && existsSync(join(skill, 'ugc.mjs')) ? join(skill, 'ugc.mjs') : undefined
  const estilo = estiloDe(t.estilo)
  const mensaje = [
    script
      ? `Ayúdame con este modelo UGC de Sloth. Sigue la skill modelos-ugc. Su script no está en esta carpeta: es «${script}», llámalo con esa ruta.`
      : `Ayúdame con este modelo UGC de Sloth. Sigue la skill modelos-ugc; su script, ugc.mjs, está junto a su SKILL.md, no en esta carpeta.`,
    ``,
    `Id del trabajo: ${id}`,
    `Se llama: «${t.titulo}»`,
    `Tiene subido: ${tiene}`,
    `Estilo: ${estilo ? `${estilo.nombre} (${estilo.id})${adaptador?.usaEstilo === false ? '; este proveedor no lo lee' : '; su indicación ya va delante del guion al generar, no la repitas ni la contradigas'}` : 'ninguno'}`,
    `Guion de ahora: ${t.guion || '(vacío)'}`,
    ...(t.audio ? [`Audio adjunto: «${t.audio.nombre}» (${t.audio.segundos} s). Lo que dice, con sus pausas, va detrás del guion al generar: no lo copies en el guion.`] : []),
    ...(t.orquestador ? [`El prompt final lo escribe un modelo (${t.orquestador}) justo antes de generar, juntando el estilo, el guion y el audio.`] : []),
    `Se va a generar con ${nombre}, de clase ${adaptador?.clase ?? '?'}${adaptador ? `: pide ${PIDE[adaptador.clase]}` : ''}. Formato ${t.formato}, detalle ${t.resolucion}.`,
    ...(adaptador && !adaptador.usaGuion ? [`${nombre} no lee el guion: copia el video guía tal cual.`] : []),
    ...(adaptador?.clase === 'referencia' ? ['Con esta clase el guion es el prompt entero: la escena y lo que dice la persona, para un clip corto.'] : []),
    ...(adaptador?.clase === 'referencia' ? [`Habla en ${idiomaDe(t.idioma)?.nombre.toLowerCase() ?? 'español'} (${t.idioma ?? IDIOMA_UGC_POR_DEFECTO}): la frase que lo fija se añade sola al prompt, no la escribas en el guion.`] : []),
    ``,
    `Empieza por «node "${script ?? 'ugc.mjs'}" ver ${id}», que te dirá lo de verdad, y dime qué harías. No generes sin que te lo pida: cuesta dinero.`
  ].join('\n')
  const hilo = abrir(t, carpeta(id), mensaje)
  // Se relee: abrir el hilo tarda, y la ficha pudo cambiar mientras tanto.
  escribirFicha({ ...pedirTrabajo(id), hilo })
  return servida(pedirTrabajo(id))
}

/** Una ficha como se sirve: con si tiene video guardado y, cuando se sabe sin preguntar, lo que costará. */
function servida(t: TrabajoUgc): TrabajoUgc {
  const adaptador = adaptadorDe(t.proveedor)
  const estimado = t.estimado ?? adaptador?.antes?.(t)
  return { ...t, hayVideo: existsSync(resultadoDe(t.id)), ...(estimado ? { estimado } : {}) }
}

/**
 * Lo que la página y la skill necesitan saber para pintarse: los trabajos, con qué proveedores se puede generar y qué
 * admite cada uno, y las listas y los topes con que el servidor comprueba lo que llega.
 */
export const estudioUgc = () => ({
  trabajos: trabajosUgc().map(servida),
  proveedores: ADAPTADORES.map(proveedorEstudio),
  estilos: ESTILOS_UGC,
  idiomas: IDIOMAS_UGC,
  formatos: FORMATOS_UGC,
  resoluciones: RESOLUCIONES_UGC,
  topes: { guion: MAX_GUION_UGC, pesos: PESOS_UGC },
  /** Los que corren o esperan en este momento, en orden: el primero es el que se está generando. */
  cola: [...(corriendo ? [corriendo] : []), ...cola]
})

// ─── Al arrancar ─────────────────────────────────────────────────────────────

/** Lo que se espera antes de retomar: que el servidor (y el de Flow, que va dentro) ya esté escuchando. */
const ARRANQUE = 4_000

/** Si lo que Flow hizo está en la carpeta sin recoger, con su huella: lo único que se recoge sin gastar tras un reinicio. */
const hechoSinRecoger = (id: string, archivo = join(carpeta(id), SALIDA_FLOW)) => existsSync(archivo) && existsSync(`${archivo}.huella`)

/** Lo que se dice de un pedido que el proveedor tenía en memoria y perdió al reiniciarse Sloth. */
const perdidoEn = (marca: string) =>
  `Sloth se cerró mientras ${marca} tenía este pedido, y se perdió: si ya lo estaba generando, sus créditos se gastaron igual. Reintentar lo pide otra vez y gasta créditos.`

/**
 * Repasa las fichas que dicen estar corriendo y no corren: son de un arranque anterior (se cerró Sloth, se cayó o
 * se reinició). La que ya tenía número en el proveedor se retoma preguntando por él, sin volver a pagar; la que no,
 * queda como fallida diciendo que no se mandó nada. Con un proveedor que guarda sus pedidos en memoria (Flow) solo se
 * retoma si lo hecho ya está en la carpeta: lo demás se perdió, y volver a pedirlo gasta, así que lo decide el usuario.
 * Sin esto se quedaban «corriendo» para siempre, sin poder borrarse. Devuelve cuántas retomó.
 */
export function recuperarUgc(espera = ARRANQUE): number {
  let retomadas = 0
  for (const t of trabajosUgc()) {
    if (!CORRIENDO_UGC(t.estado) || vivo(t.id)) continue
    // Una ficha que no se deja escribir (disco, antivirus, sincronización) no impide repasar las demás.
    try {
      const adaptador = adaptadorDe(t.proveedor)
      const marca = adaptador ? nombreDe(adaptador) : t.proveedor
      const tenia = !!adaptador && !!t.remoto && t.remotoDe === t.proveedor
      // Si el reintento aún estaba programado, conserva su hora, incluso en fichas de antes de guardar el contador.
      if (adaptador && t.estado === 'cola' && !t.remoto && t.pausaHasta && t.pausaHasta > Date.now()) {
        pausasDe.set(t.id, t.pausasSeguidas ?? 1)
        programarVuelta(t.id, t.pausaHasta)
        retomadas++
        continue
      }
      // Encadenado: el pedido en vuelo es el del primer clip que falta, y su archivo es clip-N.mp4, no flow.mp4.
      const hechos = adaptador && clipsUgc(t, adaptador.clase).length ? (t.clips ?? []).filter((c, i) => c.listo && existsSync(archivoClip(t.id, i))).length : 0
      const enVuelo = adaptador && clipsUgc(t, adaptador.clase).length ? archivoClip(t.id, hechos) : undefined
      const guardados = hechos ? ` Los ${hechos} clips ya hechos siguen guardados: Reintentar sigue desde el ${hechos + 1}, sin volver a pagarlos.` : ''
      const perdido = tenia && !!adaptador.repideGratis && !hechoSinRecoger(t.id, enVuelo)
      if (tenia && !perdido) {
        anotar(t.id, { estado: 'cola', aviso: `Sloth se cerró a medias: se retoma preguntando a ${marca} por el video, sin pagar otra vez`, error: undefined })
        cola.push(t.id)
        retomadas++
      } else {
        // En «subiendo» pudo estar a media entrega: no hay número con que preguntar, y se dice tal cual.
        const error = t.pausaHasta && !tenia
          ? 'Sloth se cerró durante la pausa de Google Flow. Revisa la cuenta y pulsa Continuar para retomar el video. Los clips terminados siguen guardados.'
          : perdido
          ? `${perdidoEn(marca)}${guardados}`
          : hechos
            ? `Sloth se cerró entre un clip y otro.${guardados}`
          : t.estado === 'subiendo' && !adaptador?.repideGratis
            ? `Sloth se cerró justo mientras lo mandaba a ${marca}, y no llegó a guardar su número. Lo más probable es que no se creara; mira en su panel si hay un video nuevo antes de pulsar Reintentar, que lo manda otra vez.`
            : `Sloth se cerró mientras se preparaba este video: no se mandó nada a ${marca} y no se gastó nada. Pulsa Reintentar.`
        anotar(t.id, { ...enReposo(t.id), estado: 'error', pausaHasta: undefined, pausasSeguidas: undefined, aviso: undefined, error, terminado: Date.now(), ...(perdido ? { remoto: undefined, remotoDe: undefined } : {}) })
      }
    } catch (e) {
      console.error(`modelos ugc: no se pudo repasar el trabajo ${t.id}:`, e)
    }
  }
  if (retomadas) {
    if (espera > 0) setTimeout(() => void siguiente(), espera).unref()
    else void siguiente()
  }
  return retomadas
}

// Un fallo aquí (el disco, una carpeta que no se deja leer) no puede impedir que arranque el servidor entero.
try {
  recuperarUgc()
} catch (e) {
  console.error('modelos ugc: no se pudo repasar lo que quedó a medias:', e)
}
