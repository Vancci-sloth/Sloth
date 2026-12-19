import { mkdirSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Page } from 'playwright-core'
import { WebSocket } from 'ws'
import { paginaNueva } from './chromium.ts'
import { guardar } from './disco.ts'
import { edgeDe, nombreNavegador } from './flow/cuentas.ts'
import { cuerpo, json } from './http.ts'

/**
 * La vigía lee los grupos de WhatsApp de los usuarios de Sloth (ADR 0037): cuando alguien escribe «no me baja el video
 * de Flow» o «la voz ya no sale», es otra señal de que Google cambió su página. Aquí solo se leen los mensajes; cuál es
 * una queja lo decide `servicioDeQueja` (`shared/vigia.ts`). Solo corre en la computadora del creador.
 *
 * Además guarda cada mensaje con texto de cada grupo, también los del creador, en `mensajes/<grupo>.json`, para que los
 * hilos lo lean (un sorteo, lo que piden, lo que se quejaron): `GET /api/vigia/whatsapp/mensajes`, y
 * `POST /api/vigia/whatsapp/leer` para leer ya (`docs/agents/whatsapp.md`). Sube por cada grupo de pantalla en pantalla
 * hasta el principio de lo que WhatsApp Web tenga, que es el historial que el celular le pasa al vincularlo; mientras el
 * celular lo siga pasando (WhatsApp lo avisa arriba del chat), cada lectura vuelve a subir hasta el principio
 * (`historialDe`). Después, cada lectura sube hasta lo último guardado. La vigía toma de ahí lo nuevo de los demás
 * (`mensajesNuevos`), lea quien lea.
 *
 * Para elegir los grupos, `grupos` da los chats de la lista y los archivados, con su foto (como `data:`, para que la app
 * no tenga que pedírsela a WhatsApp).
 *
 * Solo lee. Nunca escribe en un chat ni manda nada: abre WhatsApp Web, abre cada grupo (eso marca sus mensajes como
 * leídos, como abrirlo a mano) y copia lo que se ve. Si el grupo no está a la vista en la lista de chats, escribe su
 * nombre en el buscador de chats, que no sale del navegador.
 *
 * Va en su propio Edge (Chrome en Mac), con su perfil `data/whatsapp/perfil`, aparte del de Flow y la voz (`edgeDe`). El
 * creador lo vincula una vez: «Conectar WhatsApp» abre la ventana en web.whatsapp.com y él escanea el código QR desde su
 * celular (WhatsApp → Dispositivos vinculados), como cualquier computadora; ocupa uno de sus dispositivos vinculados.
 * Después lee sin ventana, con `paginaNueva`, que lo presenta como un Edge con ventana: WhatsApp Web no abre en uno que
 * dice `HeadlessChrome`.
 *
 * Por qué WhatsApp Web y no una API no oficial (Baileys, whatsapp-web.js con su propio cliente): esas imitan al cliente de
 * WhatsApp por su protocolo, y WhatsApp bloquea los números que las usan; la API oficial (WhatsApp Business) no lee
 * grupos. WhatsApp Web en un Edge de verdad es lo mismo que el creador abriría a mano.
 *
 * WhatsApp da la hora de cada mensaje sin segundos, y lo que llegó con Edge cerrado aparece con la hora en que se mandó:
 * `leer` mira también la hora antes de `desde` (`MARGEN_LECTURA`) y recuerda los mensajes que ya dio (`vistos`), para que
 * cada uno salga una sola vez.
 */

export const URL_WHATSAPP = 'https://web.whatsapp.com/'
/** Lo más que espera a que escanees el código. */
const PLAZO_VINCULAR = 10 * 60_000
/** Al vincularse, lo que deja la ventana abierta para que WhatsApp guarde la sesión y empiece a traer los chats. */
const GUARDAR_SESION = 15_000
/** Lo más que espera, sin ventana, a que WhatsApp Web enseñe los chats: al arrancar sincroniza un buen rato. */
const PLAZO_CHATS = 2 * 60_000
/** Con los chats a la vista, lo que se deja bajar lo que llegó con Edge cerrado antes de abrir el grupo. */
const ASENTAR = 10_000
/** Los mensajes que `leer` le da a la vigía, a lo más: los más nuevos. Lo guardado no tiene tope. */
export const MAX_MENSAJES = 80
/** Cuánto antes de `desde` mira `leer`, y antes de lo último guardado cada lectura: la hora va sin segundos y algo llega tarde. */
export const MARGEN_LECTURA = 60 * 60_000
/** Los mensajes ya dados a la vigía que se recuerdan. */
const MAX_VISTOS = 500
/** Lo más que dura subiendo por el grupo una lectura hasta el principio del historial, y una hasta lo último guardado. */
const PLAZO_HISTORIAL = 10 * 60_000
const PLAZO_LECTURA = 3 * 60_000
/**
 * En la cima del chat, cuántas veces seguidas sin que llegue nada da por visto todo; con el aviso de que el celular
 * sigue pasando mensajes viejos, se espera más (cada vez son 5 segundos).
 */
const QUIETAS = 3
const QUIETAS_SINCRONIZANDO = 12
/** Lo más que baja por la lista de chats al buscarlos, de pantalla en pantalla. */
const VUELTAS_LISTA = 40
/** Las fotos de los chats pesan unos 4 KB; lo que pase de esto no se guarda. */
const MAX_FOTO = 200_000
/** Los mensajes que da `GET /api/vigia/whatsapp/mensajes` sin `limite`, y su tope. */
export const LIMITE_RUTA = 500
const MAX_LIMITE_RUTA = 5000
/** Los grupos que lee a lo más: cada uno alarga la lectura. */
const MAX_GRUPOS = 10

/**
 * Lo que se busca en la página, por lo que WhatsApp Web no cambia con el idioma: `#pane-side` (la lista de chats) y
 * `data-pre-plain-text` (la hora y el autor de cada mensaje) llevan años; la cuadrícula con su nombre, por si cambia el id.
 */
const LISTA = '#pane-side, [role="grid"][aria-label="Lista de chats"], [role="grid"][aria-label="Chat list"]'
/** El código para vincular: su canvas lleva «QR» en su etiqueta, y `data-ref` es el código que pinta. */
const QR = 'canvas[aria-label*="QR" i], [data-ref] canvas'
const MENSAJE = '[data-pre-plain-text]'
/** Qué enseña la página: los chats, el código para vincular o aún nada. Va como texto: tsx les pone `__name` a las funciones. */
const QUE_MUESTRA = `document.querySelector(${JSON.stringify(LISTA)}) ? 'lista' : document.querySelector(${JSON.stringify(QR)}) ? 'qr' : 'cargando'`
/** El botón «Archivados», arriba de la lista, y la lista que abre: un cajón encima de la otra, que sigue en la página. */
const ARCHIVADOS = '#pane-side button[aria-label^="Archivad"], #pane-side button[aria-label^="Archived"]'
const LISTA_ARCHIVADOS = '[data-testid="archived-chatlist"]'
/**
 * Si arriba del chat está el aviso «Se están sincronizando mensajes más antiguos»: el celular aún pasa el historial. Es
 * un botón fuera de los mensajes (que llevan `data-id`), con el icono `ic-sync`.
 */
const SINCRONIZA = `[...document.querySelectorAll('#main button, #main [role="button"]')].some((b) => !b.closest('[data-id]') && /sincroni|synchroni|syncing|ic-sync/i.test(b.textContent || ''))`

const DESVINCULADO = 'WhatsApp se desvinculó de Sloth: pulsa «Conectar WhatsApp» y escanea el código otra vez desde tu celular.'
const SIN_VINCULAR = 'WhatsApp aún no está vinculado: pulsa «Conectar WhatsApp» y escanea el código desde tu celular.'
const SIN_GRUPO = 'Aún no eliges los grupos de WhatsApp: Opciones → Voz e imágenes → Vigía de Google.'

/** Un grupo que lee la vigía, con su foto como `data:`. */
interface GrupoElegido {
  nombre: string
  foto?: string
}

export interface EstadoWhatsapp {
  conectado: boolean
  /** Los grupos que lee, cada uno con cuántos mensajes lleva guardados y la hora del más viejo. */
  grupos: (GrupoElegido & { guardados: number; primero?: number })[]
  ultimaLectura?: number
  /** Cuándo se notó que WhatsApp ya no estaba vinculado: la app avisa una vez por cada vez. */
  desvinculadoEn?: number
  error?: string
  /** La ventana para vincularlo está abierta. */
  conectando?: boolean
  /** Lee los grupos o la lista de chats, sin ventana. */
  leyendo?: boolean
  /** En qué navegador se abre la ventana: «Edge», «Chrome»… */
  navegador?: string
}

export interface MensajeWhatsapp {
  autor: string
  texto: string
  cuando: number
}

/** Un mensaje como sale de la página: su `data-id`, su `data-pre-plain-text`, su texto y si es del creador. */
export interface MensajeCrudo {
  id?: string
  pre: string
  texto: string
  propio?: boolean
}

/** El orden de la fecha según el idioma de la cuenta: 17/12/2026 o 12/17/2026. */
export type OrdenFecha = 'dm' | 'md'

/** Un mensaje del grupo como se guarda: `id` es su `data-id` de WhatsApp (o, sin él, `claveDe`); `propio`, si es tuyo. */
export interface MensajeGuardado extends MensajeWhatsapp {
  id: string
  propio?: boolean
}

/** Un chat de la lista, para elegir el grupo: su nombre, si está archivado y su foto como `data:` (sin foto, no la tiene o no cargó). */
export interface ChatWhatsapp {
  nombre: string
  archivado?: boolean
  foto?: string
}

/** Lo que se guarda en `data/whatsapp/vigia.json`. */
interface Guardado {
  conectado?: boolean
  grupos?: GrupoElegido[]
  ultimaLectura?: number
  vistos?: string[]
  /** El orden de las fechas de la cuenta, una vez que un mensaje lo dijo: los de un 5/12 solos no lo dicen. */
  orden?: OrdenFecha
  desvinculadoEn?: number
  /** Los grupos de los que ya se guardó todo el historial: de los demás, cada lectura sube hasta el principio. */
  historialDe?: string[]
}

/** WhatsApp Web enseña el código para vincular: no hay sesión. */
class SinVincular extends Error {}
/** No se puede leer aún: sin vincular, sin grupo o con la ventana para vincular abierta. */
class NoSePuede extends Error {}

// Los espacios finos y las marcas de dirección que WhatsApp pone en la hora («10:32 p. m.») y antes del autor.
const INVISIBLES = /[‎‏‪-‮⁦-⁩﻿]/g
const ESPACIOS = /[    ]/g
const limpiar = (s: string) => s.replace(INVISIBLES, '').replace(ESPACIOS, ' ')

/** «10:32», «22:05», «10:32 a. m.», «3:07 PM» → minutos desde la medianoche. */
function minutosDelDia(hora: string): number | null {
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(?:([ap])\.?\s*m\.?)?$/i.exec(hora.trim())
  if (!m) return null
  let h = Number(m[1])
  const min = Number(m[2])
  if (m[3]) {
    if (h < 1 || h > 12) return null
    h = (h % 12) + (m[3].toLowerCase() === 'p' ? 12 : 0)
  }
  return h > 23 || min > 59 ? null : h * 60 + min
}

/** «17/12/2026», «12/17/26», «17.12.2026», «2026-12-17» → sus tres números. */
function partesDeFecha(fecha: string): [number, number, number] | null {
  const m = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})\.?$/.exec(fecha.trim())
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** La fecha de dentro de los corchetes: la parte sin dos puntos («10:32, 17/12/2026»). */
const fechaDe = (pre: string) => /^\s*\[([^\]]+)\]/.exec(limpiar(pre))?.[1].split(',').map((t) => t.trim()).find((t) => !t.includes(':'))

/** El día, si existe: `new Date` pasaría el 31 de febrero al 3 de marzo. */
function fechaValida(anio: number, mes: number, dia: number): boolean {
  const d = new Date(anio, mes - 1, dia)
  return d.getFullYear() === anio && d.getMonth() === mes - 1 && d.getDate() === dia
}

/**
 * El orden de las fechas de un grupo de mensajes: basta uno con el día mayor que 12. `null` si todos se leen de las dos
 * maneras (del 1 al 12 de un mes).
 */
export function ordenDeFechas(pres: string[]): OrdenFecha | null {
  for (const pre of pres) {
    const f = fechaDe(pre)
    const p = f ? partesDeFecha(f) : null
    if (!p || p[0] > 31) continue
    if (p[0] > 12 && p[1] <= 12) return 'dm'
    if (p[1] > 12 && p[0] <= 12) return 'md'
  }
  return null
}

/**
 * Lee el `data-pre-plain-text` de un mensaje, «[10:32, 17/12/2026] Nombre: », en su autor y su hora (de esta
 * computadora, como la enseña WhatsApp Web). La fecha va como la cuenta: día/mes o mes/día, con año de dos o cuatro
 * cifras, o año-mes-día; la hora, de 24 o de 12 («a. m.», «PM»). Si la fecha se lee de las dos maneras y no se sabe el
 * `orden`, se toma la más cercana a `ahora` que no sea de mañana en adelante. `null` si no es una de esas.
 */
export function leerPrefijo(pre: string, o: { orden?: OrdenFecha; ahora?: number } = {}): { autor: string; cuando: number } | null {
  const m = /^\s*\[([^\]]+)\]\s*([\s\S]*?)\s*:\s*$/.exec(limpiar(pre))
  if (!m) return null
  const autor = m[2].trim()
  const trozos = m[1].split(',').map((t) => t.trim())
  const hora = trozos.find((t) => t.includes(':'))
  const fecha = trozos.find((t) => !t.includes(':'))
  if (!autor || hora === undefined || fecha === undefined) return null
  const minutos = minutosDelDia(hora)
  const p = partesDeFecha(fecha)
  if (minutos === null || !p) return null
  const anio = (a: number) => (a < 100 ? 2000 + a : a)
  const posibles: [number, number, number][] =
    p[0] > 31
      ? [[p[0], p[1], p[2]]]
      : [
          ...(o.orden !== 'md' ? [[anio(p[2]), p[1], p[0]] as [number, number, number]] : []),
          ...(o.orden !== 'dm' ? [[anio(p[2]), p[0], p[1]] as [number, number, number]] : [])
        ]
  const ahora = o.ahora ?? Date.now()
  const horas = posibles
    .filter(([a, me, d]) => fechaValida(a, me, d))
    .map(([a, me, d]) => new Date(a, me - 1, d, Math.floor(minutos / 60), minutos % 60).getTime())
  if (!horas.length) return null
  // Lo de mañana en adelante no puede ser: va al final.
  const distancia = (t: number) => Math.abs(t - ahora) + (t > ahora + 864e5 ? 1e15 : 0)
  return { autor, cuando: horas.reduce((a, b) => (distancia(b) < distancia(a) ? b : a)) }
}

/** Con qué se reconoce un mensaje: su `data-id` o, sin él, su hora, autor y texto. */
export const claveDe = (m: MensajeCrudo) => m.id || `${limpiar(m.pre)}\u0000${m.texto.trim()}`

/**
 * Los mensajes con texto de la página, como se guardan: autor, hora y si son tuyos, en el orden de la página y sin
 * repetir. Lo que no trae texto (una foto sin pie, un sticker) o cuyo prefijo no se entiende no se guarda. El orden de
 * las fechas, si no se sabe, sale de todos juntos.
 */
export function aGuardar(crudos: MensajeCrudo[], o: { ahora?: number; orden?: OrdenFecha } = {}): MensajeGuardado[] {
  const orden = o.orden ?? ordenDeFechas(crudos.map((c) => c.pre)) ?? undefined
  const unicos = new Map<string, MensajeGuardado>()
  for (const c of crudos) {
    const texto = c.texto.replace(INVISIBLES, '').trim()
    const id = claveDe(c)
    if (!texto || unicos.has(id)) continue
    const p = leerPrefijo(c.pre, { orden, ahora: o.ahora })
    if (p) unicos.set(id, { id, autor: p.autor, texto, cuando: p.cuando, ...(c.propio ? { propio: true } : {}) })
  }
  return [...unicos.values()]
}

/**
 * Lo guardado con lo recién leído, el más viejo primero y sin repetir: lo leído reemplaza a lo guardado con su mismo
 * `id` (por si lo editaron). Lo leído llega en el orden de la página, que se respeta entre los del mismo minuto.
 */
export function juntar(guardados: MensajeGuardado[], leidos: MensajeGuardado[]): MensajeGuardado[] {
  const nuevos = new Set(leidos.map((m) => m.id))
  return [...guardados.filter((m) => !nuevos.has(m.id)), ...leidos].sort((a, b) => a.cuando - b.cuando)
}

/**
 * Para la vigía: de lo guardado, los mensajes de otros que no estén en `vistos` y sean de `desde` menos `margen` en
 * adelante; los `max` más nuevos, el más viejo primero. Los del creador (`propio`) no cuentan: la vigía escucha a los demás.
 */
export function mensajesNuevos(guardados: MensajeGuardado[], desde: number, o: { vistos?: Iterable<string>; max?: number; margen?: number } = {}): MensajeGuardado[] {
  const vistos = new Set(o.vistos ?? [])
  const limite = desde - (o.margen ?? MARGEN_LECTURA)
  return guardados.filter((m) => !m.propio && !vistos.has(m.id) && m.cuando >= limite).slice(-(o.max ?? MAX_MENSAJES))
}

/** Sin acentos ni mayúsculas, para buscar: «Canción» y «cancion» son lo mismo. */
const sencillo = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * Para los hilos: lo guardado entre `desde` y `hasta` (incluidos), con `buscar` en el texto y `autor` en el autor (sin
 * acentos ni mayúsculas). Da cuántos coinciden y los `limite` más nuevos de ellos, el más viejo primero.
 */
export function buscarMensajes<M extends MensajeGuardado>(
  guardados: M[],
  b: { desde?: number; hasta?: number; buscar?: string; autor?: string; limite?: number }
): { total: number; mensajes: M[] } {
  const texto = sencillo(b.buscar?.trim() ?? '')
  const autor = sencillo(b.autor?.trim() ?? '')
  const hallados = guardados.filter(
    (m) =>
      (b.desde === undefined || m.cuando >= b.desde) &&
      (b.hasta === undefined || m.cuando <= b.hasta) &&
      (!texto || sencillo(m.texto).includes(texto)) &&
      (!autor || sencillo(m.autor).includes(autor))
  )
  const limite = Math.max(1, Math.min(Math.floor(b.limite ?? LIMITE_RUTA), MAX_LIMITE_RUTA))
  return { total: hallados.length, mensajes: hallados.slice(-limite) }
}

/**
 * Una fecha de la consulta: milisegundos, «2026-12-01» (ese día en esta computadora; con `finDelDia`, hasta su último
 * instante) o lo que entienda `Date.parse`. `undefined` si no viene; `null` si no se entiende.
 */
export function fechaDeConsulta(valor: string | null, finDelDia = false): number | undefined | null {
  const v = valor?.trim()
  if (!v) return undefined
  if (/^\d{9,}$/.test(v)) return Number(v)
  const dia = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v)
  if (dia) {
    const [a, m, d] = [Number(dia[1]), Number(dia[2]), Number(dia[3])]
    if (!fechaValida(a, m, d)) return null
    return finDelDia ? new Date(a, m - 1, d + 1).getTime() - 1 : new Date(a, m - 1, d).getTime()
  }
  const t = Date.parse(v)
  return Number.isNaN(t) ? null : t
}

const dos = (n: number) => String(n).padStart(2, '0')
/** «2026-12-17 10:32», en la hora de esta computadora, como la enseña WhatsApp Web. */
export function fechaLegible(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}:${dos(d.getMinutes())}`
}

/** El archivo de cada grupo, por su nombre, sin lo que Windows no deja en el nombre de un archivo. */
export const archivoDeGrupo = (grupo: string) =>
  `${
    grupo
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .trim()
      .replace(/[. ]+$/, '')
      .slice(0, 100) || 'grupo'
  }.json`

const esGuardado = (m: unknown): m is MensajeGuardado => {
  const x = m as MensajeGuardado
  return !!x && typeof x.id === 'string' && typeof x.autor === 'string' && typeof x.texto === 'string' && typeof x.cuando === 'number'
}

/**
 * Los chats de la lista y los archivados, cada uno con la foto que se le vio, sin repetir nombre (el grupo se elige por
 * su nombre): primero los de la lista, en su orden.
 */
export function juntarChats(lista: Iterable<[string, string | undefined]>, archivados: Iterable<[string, string | undefined]>): ChatWhatsapp[] {
  const chats = new Map<string, ChatWhatsapp>()
  for (const [nombre, foto] of lista) if (!chats.has(nombre)) chats.set(nombre, { nombre, ...(foto ? { foto } : {}) })
  for (const [nombre, foto] of archivados) if (!chats.has(nombre)) chats.set(nombre, { nombre, archivado: true, ...(foto ? { foto } : {}) })
  return [...chats.values()]
}

/**
 * La foto de un chat como `data:`, desde el `src` que tiene en la página: las de WhatsApp (`*.whatsapp.net`) se bajan sin
 * la sesión; una que ya es `data:` se queda si es una imagen. `undefined` si no es una foto o no se pudo bajar.
 */
export async function fotoComoDato(src: string, bajar: typeof fetch = fetch): Promise<string | undefined> {
  if (src.startsWith('data:')) return /^data:image\/(jpeg|png|webp);base64,/.test(src) && src.length <= MAX_FOTO * 1.4 ? src : undefined
  try {
    const u = new URL(src)
    if (u.protocol !== 'https:' || !u.hostname.endsWith('.whatsapp.net') || u.hostname === 'static.whatsapp.net') return undefined
    const r = await bajar(u, { signal: AbortSignal.timeout(10_000) })
    const tipo = r.headers.get('content-type')?.split(';')[0].trim() ?? ''
    if (!r.ok || !/^image\/(jpeg|png|webp)$/.test(tipo) || Number(r.headers.get('content-length') ?? 0) > MAX_FOTO) return undefined
    const b = Buffer.from(await r.arrayBuffer())
    return b.length && b.length <= MAX_FOTO ? `data:${tipo};base64,${b.toString('base64')}` : undefined
  } catch {
    return undefined
  }
}

/** Las fotos de los chats como `data:`, seis a la vez. */
async function fotosComoDato(chats: ChatWhatsapp[]) {
  const pendientes = chats.filter((c) => c.foto)
  let i = 0
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (i < pendientes.length) {
        const c = pendientes[i++]
        const foto = await fotoComoDato(c.foto!)
        if (foto) c.foto = foto
        else delete c.foto
      }
    })
  )
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))
const mensaje = (e: unknown) => String(e instanceof Error ? e.message : e).split('\n')[0]

/** Evalúa `expresion` en una pestaña por su CDP, sin Playwright, como se mira la ventana donde entras a Google. */
function evaluarEn(ws: string, expresion: string, plazo = 5000): Promise<unknown> {
  const s = new WebSocket(ws)
  return new Promise<unknown>((ok, mal) => {
    const t = setTimeout(() => mal(new Error('La pestaña no contestó.')), plazo)
    s.once('open', () => s.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expresion, returnByValue: true } })))
    s.on('message', (d) => {
      const m = JSON.parse(String(d)) as { id?: number; result?: { result?: { value?: unknown } }; error?: { message: string } }
      if (m.id !== 1) return
      clearTimeout(t)
      if (m.error) mal(new Error(m.error.message))
      else ok(m.result?.result?.value)
    })
    // `on`, no `once`: cerrarla aún conectando (al vencer el plazo) emite otro error, y sin quien lo oiga tumbaría el servidor.
    s.on('error', (e) => (clearTimeout(t), mal(e)))
  }).finally(() => s.close())
}

/** Espera a que WhatsApp Web enseñe la lista de chats. Con el código QR a la vista unos segundos, no está vinculado. */
async function esperarChats(page: Page) {
  for (let fin = Date.now() + PLAZO_CHATS, qr = 0; Date.now() < fin; ) {
    const ve = await page.evaluate(QUE_MUESTRA).catch(() => 'cargando')
    if (ve === 'lista') return
    qr = ve === 'qr' ? qr + 1 : 0
    if (qr >= 3) throw new SinVincular(SIN_VINCULAR)
    await page.waitForTimeout(1000)
  }
  throw new Error('WhatsApp Web no enseñó tus chats en 2 minutos: puede que haya cambiado su página.')
}

/**
 * Mueve lo que tiene scroll y contiene al primer `de`: al inicio, al final, o casi una pantalla abajo o arriba. Da dónde
 * quedó (`scrollTop`), o -1 si no hay con qué: todo cabe sin scroll o `de` no está.
 */
const desplazar = (page: Page, de: string, hacia: 'inicio' | 'fin' | 'abajo' | 'arriba') =>
  page.evaluate(
    ([de, hacia]) => {
      let n = document.querySelector(de) as HTMLElement | null
      while (n && !(n.scrollHeight > n.clientHeight + 20 && /auto|scroll/.test(getComputedStyle(n).overflowY))) n = n.parentElement
      if (!n) return -1
      const paso = n.clientHeight * (hacia === 'arriba' ? -0.85 : 0.8)
      n.scrollTop = hacia === 'inicio' ? 0 : hacia === 'fin' ? n.scrollHeight : n.scrollTop + paso
      return n.scrollTop
    },
    [de, hacia] as const
  )

/**
 * Los chats que se ven en la lista `de`: el nombre es el `title` del título de cada fila (el otro `title` es el último
 * mensaje), y la foto, el `src` de la primera imagen de la fila (la que falta aún no carga o el chat no tiene).
 */
const chatsEnLista = (page: Page, de: string): Promise<{ nombre: string; foto?: string }[]> =>
  page.evaluate((de) => {
    const l = document.querySelector(de)
    if (!l) return []
    const chats: { nombre: string; foto?: string }[] = []
    for (const f of l.querySelectorAll('[role="listitem"], [role="row"]')) {
      const t = (f.querySelector('[data-testid="cell-frame-title"] span[title]') ?? f.querySelector('span[title]'))?.getAttribute('title') ?? f.querySelector('span[dir="auto"]')?.textContent
      const foto = f.querySelector('img')?.src
      if (t?.trim()) chats.push({ nombre: t.trim(), ...(foto ? { foto } : {}) })
    }
    return chats
  }, de)

/**
 * Recorre la lista `de` de arriba abajo y da sus chats sin repetir, con el `src` de su foto: una lista larga solo pinta
 * las filas que se ven, y las fotos cargan al aparecer.
 */
async function recorrerLista(page: Page, de: string): Promise<Map<string, string | undefined>> {
  const chats = new Map<string, string | undefined>()
  await desplazar(page, de, 'inicio')
  for (let i = 0; i < VUELTAS_LISTA; i++) {
    await page.waitForTimeout(i ? 900 : 1500)
    const antes = chats.size
    for (const c of await chatsEnLista(page, de)) if (!chats.get(c.nombre)) chats.set(c.nombre, c.foto)
    if ((i && chats.size === antes) || (await desplazar(page, de, 'abajo')) < 0) break
  }
  return chats
}

/**
 * Los mensajes que hay en la página del chat abierto. El texto es el de `.selectable-text`, con los emojis (que son
 * imágenes) por su `alt`, sin el del mensaje citado: al responder citando, la cita (`quoted-message`) va primero en la
 * burbuja y también es `.selectable-text`; tomarla guardaba la cita en vez de la respuesta. Una respuesta sin texto (un
 * sticker) queda sin texto. Si una fila tiene dos, queda el último.
 *
 * Los del creador van a la derecha del chat. Desde diciembre de 2026 WhatsApp Web ya no los marca con `true_` en el
 * `data-id` ni con `message-out`: se ve dónde cae la burbuja, y la colita `tail-out` de la primera de una tanda.
 */
const mensajesEnPagina = (page: Page): Promise<MensajeCrudo[]> =>
  page.evaluate((sel) => {
    const chat = document.querySelector('#main')?.getBoundingClientRect()
    const filas = new Map<string, { id?: string; pre: string; texto: string; propio: boolean }>()
    document.querySelectorAll(sel).forEach((el, i) => {
      const fila = el.closest('[data-id]')
      const id = fila?.getAttribute('data-id') ?? undefined
      const cita = '[data-testid="quoted-message"], .quoted-mention'
      const raiz = [...el.querySelectorAll('.selectable-text')].find((t) => !t.closest(cita)) ?? (el.querySelector(cita) ? null : el)
      let texto = ''
      const w = raiz ? document.createTreeWalker(raiz, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT) : null
      for (let n = w?.nextNode(); w && n; n = w.nextNode()) {
        if (n.nodeType === Node.TEXT_NODE) texto += n.nodeValue ?? ''
        else if ((n as Element).tagName === 'IMG') texto += (n as HTMLImageElement).alt
        else if ((n as Element).tagName === 'BR') texto += '\n'
      }
      const caja = (el.closest('[data-testid="msg-container"]') ?? el).getBoundingClientRect()
      const aLaDerecha = !!chat && caja.width > 0 && chat.right - caja.right < caja.left - chat.left
      const propio = !!id?.startsWith('true_') || !!el.closest('.message-out') || !!fila?.querySelector('[data-testid="tail-out"]') || aLaDerecha
      filas.set(id ?? `#${i}`, { id, pre: el.getAttribute('data-pre-plain-text') ?? '', texto, propio })
    })
    return [...filas.values()]
  }, MENSAJE)

/**
 * Abre el chat `nombre`: por su nombre en la lista y, si no se ve, con el buscador de chats. Se busca en el título de
 * cada fila: los grupos de una comunidad llevan el nombre de la comunidad en otra etiqueta con `title` («Sloth» encima
 * de «Sloth General»), y buscarlo en toda la fila abría ese grupo en vez del chat «Sloth».
 */
async function abrirChat(page: Page, nombre: string) {
  // Un aviso de WhatsApp («Activa las notificaciones»…) puede tapar la lista.
  await page.keyboard.press('Escape').catch(() => {})
  const lista = page.locator(LISTA).first()
  const titulos = lista.locator('[data-testid="cell-frame-title"]')
  const fila = ((await titulos.count().catch(() => 0)) ? titulos : lista).getByTitle(nombre, { exact: true }).first()
  const seVe = () => fila.isVisible().catch(() => false)
  for (let i = 0; i < 8 && !(await seVe()); i++) {
    await desplazar(page, LISTA, i === 0 ? 'inicio' : 'abajo')
    await page.waitForTimeout(800)
  }
  if (!(await seVe())) {
    const buscador = page.locator('#side [role="textbox"], #side input[type="text"]').first()
    if (await buscador.isVisible().catch(() => false)) {
      await buscador.click({ timeout: 10_000 })
      await buscador.fill(nombre, { timeout: 10_000 })
      await fila.waitFor({ timeout: 15_000 }).catch(() => {})
    }
  }
  if (!(await seVe())) throw new Error(`No encontré «${nombre}» en tus chats de WhatsApp: elígelo otra vez.`)
  await fila.click({ timeout: 10_000 })
  const abierto = await page
    .waitForFunction((n) => [...document.querySelectorAll('#main header, header')].some((h) => h.textContent?.includes(n)), nombre, { timeout: 20_000 })
    .then(() => true, () => false)
  if (!abierto) throw new Error(`WhatsApp Web no abrió «${nombre}».`)
}

/**
 * Lee el grupo abierto: baja hasta lo último que llegó y sube casi una pantalla a la vez (sin saltar a la cima, para no
 * brincarse filas) hasta pasar `limite` o llegar al principio, a lo más `plazo`. En la cima, WhatsApp Web trae los
 * anteriores; si no llega nada `QUIETAS` veces seguidas, ya no tiene más. `completo` dice si llegó al principio de
 * todo: en la cima, quieto y sin el aviso de que el celular sigue pasando el historial (`SINCRONIZA`).
 */
async function leerChat(page: Page, o: { limite: number; plazo: number; orden?: OrdenFecha }): Promise<{ crudos: MensajeCrudo[]; completo: boolean }> {
  const fin = Date.now() + o.plazo
  await page.locator(MENSAJE).first().waitFor({ timeout: 30_000 }).catch(() => {})
  const juntos = new Map<string, MensajeCrudo>()
  let orden = o.orden
  let viejo = Infinity
  const horaDe = (m: MensajeCrudo) => leerPrefijo(m.pre, { orden })?.cuando ?? Infinity
  /** Junta lo de la página y da cuántos eran nuevos; lleva la hora del más viejo. */
  const juntarPagina = async () => {
    const nuevos: MensajeCrudo[] = []
    for (const m of await mensajesEnPagina(page)) {
      if (juntos.has(claveDe(m))) continue
      juntos.set(claveDe(m), m)
      nuevos.push(m)
    }
    if (!orden && nuevos.length) {
      orden = ordenDeFechas(nuevos.map((m) => m.pre)) ?? undefined
      // Con el orden recién sabido, las fechas de antes pueden leerse de otra manera. Con un `reduce`: con miles de
      // mensajes, `Math.min(...)` pasaría del tope de argumentos.
      if (orden) viejo = [...juntos.values()].reduce((min, m) => Math.min(min, horaDe(m)), Infinity)
    }
    for (const m of nuevos) viejo = Math.min(viejo, horaDe(m))
    return nuevos.length
  }
  // Al abrirlo, WhatsApp enseña desde el primero sin leer, y lo que llegó con Edge cerrado sigue bajando: se va al
  // final hasta que dejan de aparecer mensajes.
  for (let i = 0, antes = -1; i < 8 && juntos.size !== antes; i++) {
    antes = juntos.size
    await desplazar(page, MENSAJE, 'fin')
    await page.waitForTimeout(2000)
    await juntarPagina()
  }
  let quietas = 0
  let enCima = false
  let sincroniza = false
  while (Date.now() < fin && quietas < (sincroniza ? QUIETAS_SINCRONIZANDO : QUIETAS) && viejo > o.limite) {
    // Sin scroll (-1), todo cabe en la pantalla: es como estar en la cima.
    const donde = await desplazar(page, MENSAJE, 'arriba')
    enCima = donde < 1
    // Ya en la cima, volver a poner el scroll en 0 no avisa a WhatsApp, y no trae los anteriores: se baja un poco y se
    // vuelve a subir. Sin eso, la lectura daba el historial por completo con días de menos.
    if (donde === 0) {
      await desplazar(page, MENSAJE, 'abajo')
      await page.waitForTimeout(250)
      await desplazar(page, MENSAJE, 'inicio')
    }
    await page.waitForTimeout(enCima ? (quietas ? 5000 : 2500) : 400)
    if ((await juntarPagina()) || !enCima) quietas = 0
    else {
      quietas++
      sincroniza = (await page.evaluate(SINCRONIZA).catch(() => false)) === true
    }
  }
  return { crudos: [...juntos.values()], completo: enCima && quietas >= QUIETAS && !sincroniza }
}

export function whatsappVigia(o: { carpeta: string }) {
  const archivo = join(o.carpeta, 'vigia.json')
  const captura = join(o.carpeta, 'error.png')
  const edge = edgeDe(join(o.carpeta, 'perfil'), URL_WHATSAPP)
  let datos: Guardado = {}
  try {
    const leido = JSON.parse(readFileSync(archivo, 'utf8')) as Guardado
    const cadenas = (l: unknown) => (Array.isArray(l) ? l.filter((v): v is string => typeof v === 'string') : [])
    datos = {
      conectado: leido.conectado === true,
      grupos: (Array.isArray(leido.grupos) ? leido.grupos : [])
        .filter((g) => typeof g?.nombre === 'string' && g.nombre)
        .map((g) => ({ nombre: g.nombre, ...(typeof g.foto === 'string' && g.foto.startsWith('data:image/') ? { foto: g.foto } : {}) })),
      ...(typeof leido.ultimaLectura === 'number' ? { ultimaLectura: leido.ultimaLectura } : {}),
      vistos: cadenas(leido.vistos),
      ...(leido.orden === 'dm' || leido.orden === 'md' ? { orden: leido.orden } : {}),
      ...(typeof leido.desvinculadoEn === 'number' ? { desvinculadoEn: leido.desvinculadoEn } : {}),
      historialDe: cadenas(leido.historialDe)
    }
  } catch {
    // Aún no se vincula.
  }
  const guardarDatos = () => (mkdirSync(o.carpeta, { recursive: true }), guardar(archivo, JSON.stringify(datos, null, 1)))
  const elegidos = () => datos.grupos ?? []
  let conectando: Promise<void> | undefined
  let trabajando = 0
  let error: string | undefined

  // ── Lo guardado de cada grupo: `mensajes/<grupo>.json`, un mensaje por renglón; en memoria al leerlo una vez ──
  const carpetaMensajes = join(o.carpeta, 'mensajes')
  const enMemoria = new Map<string, MensajeGuardado[]>()
  function guardadosDe(grupo: string): MensajeGuardado[] {
    let mensajes = enMemoria.get(grupo)
    if (!mensajes) {
      mensajes = []
      try {
        const leido = JSON.parse(readFileSync(join(carpetaMensajes, archivoDeGrupo(grupo)), 'utf8')) as { mensajes?: unknown[] }
        if (Array.isArray(leido.mensajes)) mensajes = leido.mensajes.filter(esGuardado)
      } catch {
        // Aún no se lee este grupo.
      }
      enMemoria.set(grupo, mensajes)
    }
    return mensajes
  }
  function guardarMensajes(grupo: string, mensajes: MensajeGuardado[]) {
    mkdirSync(carpetaMensajes, { recursive: true })
    guardar(join(carpetaMensajes, archivoDeGrupo(grupo)), `{"grupo":${JSON.stringify(grupo)},"mensajes":[\n${mensajes.map((m) => JSON.stringify(m)).join(',\n')}\n]}\n`)
    enMemoria.set(grupo, mensajes)
  }

  const estado = (): EstadoWhatsapp => {
    return {
      conectado: !!datos.conectado,
      grupos: elegidos().map((g) => {
        const guardados = guardadosDe(g.nombre)
        return { ...g, guardados: guardados.length, ...(guardados.length ? { primero: guardados[0].cuando } : {}) }
      }),
      ...(datos.ultimaLectura ? { ultimaLectura: datos.ultimaLectura } : {}),
      ...(datos.desvinculadoEn && !datos.conectado ? { desvinculadoEn: datos.desvinculadoEn } : {}),
      ...(error ? { error } : {}),
      conectando: !!conectando,
      leyendo: trabajando > 0,
      navegador: nombreNavegador()
    }
  }

  /** WhatsApp Web sin ventana, con sus chats a la vista; `fn` con su página. Si enseña el código QR, ya no está vinculado. */
  async function conChats<T>(fn: (page: Page) => Promise<T>): Promise<T> {
    if (conectando) throw new Error('Termina de vincular WhatsApp en su ventana, o ciérrala.')
    trabajando++
    try {
      return await edge.enEdge(async (b) => {
        const page = await paginaNueva(b, { ancho: 1400, alto: 1000 })
        try {
          await page.goto(URL_WHATSAPP, { waitUntil: 'domcontentloaded', timeout: 90_000 })
          await esperarChats(page)
          if (!datos.conectado) {
            datos.conectado = true
            delete datos.desvinculadoEn
            guardarDatos()
          }
          return await fn(page)
        } catch (e) {
          await page.screenshot({ path: captura }).catch(() => {})
          throw e
        } finally {
          await page.close().catch(() => {})
        }
      })
    } catch (e) {
      if (e instanceof SinVincular) {
        error = datos.conectado ? DESVINCULADO : SIN_VINCULAR
        if (datos.conectado) datos.desvinculadoEn = Date.now()
        datos.conectado = false
        guardarDatos()
        throw new SinVincular(error)
      }
      throw e
    } finally {
      trabajando--
    }
  }

  async function vincular() {
    error = undefined
    try {
      await edge.abrir(URL_WHATSAPP)
      let vinculado = false
      // Sin pestañas dos veces seguidas es que cerraste la ventana: recién abierto, Edge puede tardar en enseñar la suya.
      for (let fin = Date.now() + PLAZO_VINCULAR, vacias = 0; Date.now() < fin && vacias < 2 && !vinculado; ) {
        await espera(2000)
        const abiertas = (await edge.paginas()) as { url: string; webSocketDebuggerUrl?: string }[]
        vacias = abiertas.length ? 0 : vacias + 1
        const wa = abiertas.find((p) => p.url.startsWith(URL_WHATSAPP) && p.webSocketDebuggerUrl)
        if (wa) vinculado = (await evaluarEn(wa.webSocketDebuggerUrl!, QUE_MUESTRA).catch(() => 'cargando')) === 'lista'
      }
      if (vinculado) await espera(GUARDAR_SESION)
      await edge.cerrar()
      if (!vinculado) {
        error = 'No se vinculó WhatsApp: escanea el código desde tu celular (WhatsApp → Dispositivos vinculados) antes de cerrar la ventana.'
        return
      }
      datos.conectado = true
      delete datos.desvinculadoEn
      guardarDatos()
    } catch (e) {
      error = mensaje(e)
    }
  }

  /** Abre WhatsApp Web con ventana para escanear el código. Acaba al verse los chats, al cerrar la ventana o a los 10 minutos. */
  function conectar(): Promise<void> {
    conectando ??= vincular().finally(() => void (conectando = undefined))
    return conectando
  }

  /** Las fotos de la última lista de chats, para guardar la de un grupo al elegirlo. */
  let fotos = new Map<string, string>()

  /** Los chats de la lista y los archivados, con su foto. La de los grupos elegidos se pone al día. */
  async function grupos(): Promise<ChatWhatsapp[]> {
    const chats = await conChats(async (page) => {
      await page.waitForTimeout(3000)
      const lista = await recorrerLista(page, LISTA)
      let archivados = new Map<string, string | undefined>()
      await desplazar(page, LISTA, 'inicio')
      const boton = page.locator(ARCHIVADOS).first()
      // Sin archivados, WhatsApp no pone el botón.
      if (await boton.isVisible().catch(() => false)) {
        await boton.click({ timeout: 10_000 })
        const abierta = await page.locator(LISTA_ARCHIVADOS).first().waitFor({ timeout: 10_000 }).then(() => true, () => false)
        if (abierta) archivados = await recorrerLista(page, LISTA_ARCHIVADOS)
      }
      return juntarChats(lista, archivados)
    })
    error = undefined
    await fotosComoDato(chats)
    fotos = new Map(chats.flatMap((c) => (c.foto ? [[c.nombre, c.foto] as const] : [])))
    let cambio = false
    for (const g of elegidos()) {
      const foto = fotos.get(g.nombre)
      if (!foto || foto === g.foto) continue
      g.foto = foto
      cambio = true
    }
    if (cambio) guardarDatos()
    return chats
  }

  /** Añade `nombre` a los grupos que lee, con la foto que tenía en la lista; con `quitar`, lo quita (lo guardado se queda). */
  function elegirGrupo(nombre: string, quitar = false) {
    const n = nombre.trim()
    if (quitar) datos.grupos = elegidos().filter((g) => g.nombre !== n)
    else if (!elegidos().some((g) => g.nombre === n)) {
      if (elegidos().length >= MAX_GRUPOS) throw new NoSePuede(`La vigía lee ${MAX_GRUPOS} grupos a lo más: quita uno antes.`)
      const foto = fotos.get(n)
      datos.grupos = [...elegidos(), { nombre: n, ...(foto ? { foto } : {}) }]
    }
    error = undefined
    guardarDatos()
  }

  /**
   * Abre `grupo` y guarda lo nuevo: sube hasta lo último guardado o, mientras no tenga todo su historial, hasta el
   * principio de lo que tenga WhatsApp Web. Da cuántos mensajes se agregaron.
   */
  async function leerGrupo(page: Page, grupo: string): Promise<number> {
    const ultimo = guardadosDe(grupo).at(-1)?.cuando
    const todo = !datos.historialDe?.includes(grupo) || ultimo === undefined
    await abrirChat(page, grupo)
    // Sin su foto (se eligió sin buscar los chats), la de arriba del chat.
    if (!elegidos().find((g) => g.nombre === grupo)?.foto) {
      const src = await page.locator('#main header img').first().getAttribute('src', { timeout: 3000 }).catch(() => null)
      const foto = src ? await fotoComoDato(src) : undefined
      const g = elegidos().find((g) => g.nombre === grupo)
      if (foto && g) g.foto = foto
    }
    const { crudos, completo } = await leerChat(page, todo ? { limite: 0, plazo: PLAZO_HISTORIAL, orden: datos.orden } : { limite: (ultimo ?? 0) - MARGEN_LECTURA, plazo: PLAZO_LECTURA, orden: datos.orden })
    if (todo && completo) datos.historialDe = [...(datos.historialDe ?? []), grupo]
    datos.orden ??= ordenDeFechas(crudos.map((c) => c.pre)) ?? undefined
    const antes = guardadosDe(grupo).length
    const juntos = juntar(guardadosDe(grupo), aGuardar(crudos, { orden: datos.orden }))
    guardarMensajes(grupo, juntos)
    guardarDatos()
    return juntos.length - antes
  }

  let actualizando: Promise<number> | undefined
  /**
   * Abre cada grupo y guarda lo nuevo (`leerGrupo`), todos con el mismo WhatsApp Web. Da cuántos mensajes se agregaron.
   * Si uno falla, sigue con los demás y lo dice en `error`. Si ya está leyendo, espera esa misma lectura.
   */
  function actualizar(): Promise<number> {
    actualizando ??= (async () => {
      if (conectando) throw new NoSePuede('Termina de vincular WhatsApp en su ventana, o ciérrala.')
      if (!datos.conectado) throw new NoSePuede(datos.desvinculadoEn ? DESVINCULADO : SIN_VINCULAR)
      if (!elegidos().length) throw new NoSePuede(SIN_GRUPO)
      const fallas: string[] = []
      try {
        const agregados = await conChats(async (page) => {
          await page.waitForTimeout(ASENTAR)
          let n = 0
          // Los de ahora: si mientras lee se quita uno, ya no se abre.
          for (const g of [...elegidos()]) {
            if (!elegidos().some((e) => e.nombre === g.nombre)) continue
            try {
              n += await leerGrupo(page, g.nombre)
            } catch (e) {
              if (e instanceof SinVincular) throw e
              fallas.push(`«${g.nombre}»: ${mensaje(e)}`)
            }
          }
          return n
        })
        datos.ultimaLectura = Date.now()
        error = fallas.length ? `No pude leer ${fallas.join(' · ')}` : undefined
        guardarDatos()
        return agregados
      } catch (e) {
        if (!(e instanceof SinVincular)) error = `No pude leer WhatsApp: ${mensaje(e)}`
        throw e
      }
    })().finally(() => (actualizando = undefined))
    return actualizando
  }

  /**
   * Para la vigía: lee los grupos y da lo nuevo de los demás desde `desde`, de todos juntos, el más viejo primero. Lo
   * toma de lo guardado, así que también sale lo que trajo una lectura pedida por un hilo. Nunca lanza: si leer falla, lo
   * dice en `estado().error` y da lo que ya estaba guardado.
   */
  async function leer(desde: number): Promise<MensajeWhatsapp[]> {
    if (!datos.conectado || !elegidos().length || conectando) return []
    await actualizar().catch(() => {})
    const d = Number.isFinite(desde) ? desde : 0
    const nuevos = elegidos()
      .flatMap((g) => mensajesNuevos(guardadosDe(g.nombre), d, { vistos: datos.vistos }))
      .sort((a, b) => a.cuando - b.cuando)
      .slice(-MAX_MENSAJES)
    if (nuevos.length) {
      datos.vistos = [...(datos.vistos ?? []), ...nuevos.map((m) => m.id)].slice(-MAX_VISTOS)
      guardarDatos()
    }
    return nuevos.map(({ autor, texto, cuando }) => ({ autor, texto, cuando }))
  }

  /**
   * `GET /api/vigia/whatsapp/mensajes`: lo guardado de los grupos, todos juntos o los que digan `grupo` (sin acentos ni
   * mayúsculas), para los hilos (`docs/agents/whatsapp.md`).
   */
  function mensajes(url: URL, res: ServerResponse) {
    if (!elegidos().length) return json(res, 409, { error: SIN_GRUPO })
    const p = url.searchParams
    const desde = fechaDeConsulta(p.get('desde'))
    const hasta = fechaDeConsulta(p.get('hasta'), true)
    if (desde === null || hasta === null) return json(res, 400, { error: 'No entiendo la fecha: usa 2026-12-01 o milisegundos.' })
    const limite = p.get('limite') === null ? undefined : Number(p.get('limite'))
    if (limite !== undefined && !(limite >= 1)) return json(res, 400, { error: `«limite» va de 1 a ${MAX_LIMITE_RUTA}.` })
    const cual = sencillo(p.get('grupo')?.trim() ?? '')
    const grupos = elegidos().filter((g) => sencillo(g.nombre).includes(cual))
    if (!grupos.length) return json(res, 400, { error: `No leo ningún grupo con «${p.get('grupo')}»: leo ${elegidos().map((g) => `«${g.nombre}»`).join(', ')}.` })
    const todos = grupos.flatMap((g) => guardadosDe(g.nombre).map((m) => ({ ...m, grupo: g.nombre }))).sort((a, b) => a.cuando - b.cuando)
    const r = buscarMensajes(todos, { desde, hasta, buscar: p.get('buscar') ?? undefined, autor: p.get('autor') ?? undefined, limite })
    return json(res, 200, {
      grupos: grupos.map((g) => {
        const m = guardadosDe(g.nombre)
        return { nombre: g.nombre, guardados: m.length, ...(m.length ? { primero: fechaLegible(m[0].cuando), ultimo: fechaLegible(m.at(-1)!.cuando) } : {}) }
      }),
      ...(datos.ultimaLectura ? { ultimaLectura: fechaLegible(datos.ultimaLectura) } : {}),
      ...(datos.conectado ? {} : { error: datos.desvinculadoEn ? DESVINCULADO : SIN_VINCULAR }),
      total: r.total,
      mensajes: r.mensajes.map((m) => ({ fecha: fechaLegible(m.cuando), cuando: m.cuando, grupo: m.grupo, autor: m.autor, texto: m.texto, ...(m.propio ? { tuyo: true } : {}) }))
    })
  }

  async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const ruta = url.pathname
    if (ruta !== '/api/vigia/whatsapp' && !ruta.startsWith('/api/vigia/whatsapp/')) return false
    const metodo = req.method ?? 'GET'
    if (ruta === '/api/vigia/whatsapp' && metodo === 'GET') return json(res, 200, estado())
    if (ruta === '/api/vigia/whatsapp/conectar' && metodo === 'POST') {
      void conectar()
      return json(res, 200, estado())
    }
    if (ruta === '/api/vigia/whatsapp/grupos' && metodo === 'GET') {
      try {
        return json(res, 200, { grupos: await grupos() })
      } catch (e) {
        return json(res, conectando || e instanceof SinVincular ? 409 : 500, { error: mensaje(e) })
      }
    }
    if (ruta === '/api/vigia/whatsapp/grupo' && metodo === 'POST') {
      const { nombre, quitar } = await cuerpo<{ nombre?: unknown; quitar?: unknown }>(req)
      if (typeof nombre !== 'string' || !nombre.trim() || nombre.length > 200) return json(res, 400, { error: 'Elige un grupo de la lista.' })
      try {
        elegirGrupo(nombre, quitar === true)
      } catch (e) {
        return json(res, 409, { error: mensaje(e) })
      }
      return json(res, 200, estado())
    }
    if (ruta === '/api/vigia/whatsapp/mensajes' && metodo === 'GET') return mensajes(url, res)
    if (ruta === '/api/vigia/whatsapp/leer' && metodo === 'POST') {
      try {
        const nuevos = await actualizar()
        return json(res, 200, { nuevos, ...estado() })
      } catch (e) {
        return json(res, e instanceof NoSePuede || e instanceof SinVincular ? 409 : 500, { error: mensaje(e) })
      }
    }
    return false
  }

  return {
    estado,
    conectar,
    grupos,
    elegirGrupo,
    leer,
    api,
    /** Por qué no reiniciar el servidor ahora: cortaría la ventana donde se vincula o una lectura. */
    ocupado: () => (conectando ? 'Hay una ventana de WhatsApp abierta: escanea el código o ciérrala.' : trabajando ? 'La vigía está leyendo WhatsApp. Espera un momento.' : null)
  }
}
