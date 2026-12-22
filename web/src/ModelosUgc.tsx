import { BotonMedios } from './Medios'
import { abrirHilo } from './Estilos'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { AVISOS_UGC, clipsUgc, CORRIENDO_UGC, esFlowUgc, ESTILOS_UGC, MODOS_UGC, modoUgc, type ModoUgc, IDIOMA_UGC_POR_DEFECTO, IDIOMAS_UGC, MAX_GUION_UGC, estiloDe, idiomaDe, impideUgc, revisarPiezaUgc, tipoPiezaUgc, type EstiloUgc, type FormatoUgc, type IdiomaUgc, type PiezaUgc, type ProveedorEstudioUgc, type ResolucionUgc, type TrabajoUgc } from '../../shared/ugc-estudio'
import type { Model, SessionMeta } from '../../shared/types'
import { Confirm } from './Confirm'
import { Dictado, useDictadoEnCampo } from './Dictado'
import { GrabarVoz } from './GrabarVoz'
import { AudioStudio } from './AudioStudio'
import { promptAudioUgc, tramosAudioUgc, type AudioUgc, type TramoUgc } from '../../shared/ugc-audio'
import { Icono, type NombreIcono } from './Iconos'
import { VisorVideo } from './VisorVideo'
import { MontajeUgc } from './MontajeUgc'
import { Logo } from './Logos'
import { gruposModelos, Picker } from './Composer'
import { EXTRAS } from './extras'
import { api } from './api'
import { usePegarImagenes } from './pegar'
import { mientrasSeVe } from './recordado'
import './ModelosUgc.css'

/**
 * Modelos UGC: una foto de alguien y una voz, y sale un video de esa persona hablando; con los proveedores que copian
 * el movimiento, haciendo lo de un video guía; y en modo Flow, solo la foto y el texto (Google Flow).
 *
 * La pantalla es como la de Imágenes: no hay botón de «nuevo». Abajo hay una caja siempre puesta donde describes lo
 * que quieres, adjuntas la foto y el video, y al enviar **se crea el modelo y se pone a generar**. Arriba van las tres
 * tarjetas de estilo y los que ya hiciste; al abrir uno se ve su video y su chat, y ahí mismo se arregla: se cambia lo
 * que pediste, se quita o se sube una pieza, se cancela y se vuelve a generar.
 *
 * Qué se ofrece (formatos, detalle, piezas, si se pide el texto) sale de lo que cada proveedor dice admitir
 * (`CapacidadesUgc`), y qué falta lo dice `impideUgc`, la misma función con que el servidor comprueba antes de generar.
 *
 * El servidor (`server/ugc-estudio.ts`) saca la voz con FFmpeg aquí y manda a la API del proveedor solo lo que
 * necesita; el video terminado se baja y se queda en tu computadora.
 */

interface Estudio {
  trabajos: TrabajoUgc[]
  proveedores: ProveedorEstudioUgc[]
  /** Los que corren o esperan, en orden: el primero es el que se genera. */
  cola?: string[]
}

/** Lo que se puede adjuntar, con lo que acepta cada uno (lo mismo que admite el servidor, `TIPOS_UGC`). */
/** Los pasos de las ondas del vidrio líquido: su frecuencia sube y baja un poco, en una vuelta que acaba donde empieza. */
const ONDAS_VIDRIO = Array.from({ length: 105 }, (_, i) => {
  const a = Math.sin((i / 105) * 2 * Math.PI)
  return `${(0.02 + 0.0035 * a).toFixed(4)} ${(0.035 - 0.005 * a).toFixed(4)}`
}).join(';')
const sinMovimiento = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/** Lo que falta de una pausa, dicho corto: «1 h 52 min», «8 min», «menos de un minuto». */
const faltaPausa = (ms: number) => {
  const min = Math.ceil(ms / 60_000)
  return min <= 1 ? 'menos de un minuto' : min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`
}

const ADJUNTOS: { pieza: PiezaUgc; nombre: string; corto: string; icono: NombreIcono; acepta: string }[] = [
  { pieza: 'foto', nombre: 'Foto de la persona', corto: 'Foto', icono: 'imagen', acepta: 'image/jpeg,image/png,image/webp' },
  { pieza: 'guia', nombre: 'Video guía', corto: 'Video', icono: 'video', acepta: 'video/mp4,video/quicktime,video/webm,.m4v' },
  { pieza: 'voz', nombre: 'Audio de la voz', corto: 'Audio', icono: 'microfono', acepta: 'audio/mpeg,audio/mp4,audio/wav,audio/webm,audio/aac,audio/ogg,.mp3,.m4a,.wav,.ogg,.aac,.opus' }
]

/**
 * Las tarjetas de arriba eligen el modo, no el estilo: la grande es Premium (los de pago) y las dos de la derecha son
 * Flow, una ya puesta en el estilo Mascota. El estilo (Testimonio, Unboxing, Reseña…) se elige aparte, en su píldora, y
 * vale en los dos modos.
 */
type TarjetaUgc = 'premium' | 'mascota' | 'flow'
const TARJETAS: { id: TarjetaUgc; modo: ModoUgc; clase: string; nombre: string; texto: string; video: string }[] = [
  { id: 'premium', modo: 'premium', clase: 'ugc-estilo-grande', nombre: 'Modo Premium', texto: 'Hedra y los de pago: tu foto con una voz o un video guía', video: '/ugc-decorativo.mp4' },
  { id: 'mascota', modo: 'flow', clase: 'ugc-estilo-arriba', nombre: 'Flow · Mascotas', texto: 'La foto de tu mascota, y habla', video: '/ugc-mascota.mp4' },
  { id: 'flow', modo: 'flow', clase: 'ugc-estilo-abajo', nombre: 'Modo Flow', texto: 'Tu foto y tu texto, con Google Flow', video: '/ugc-flow.mp4' }
]
/** Qué tarjeta va marcada con ese modo y ese estilo. */
const tarjetaDe = (modo: ModoUgc | undefined, estilo?: EstiloUgc): TarjetaUgc | undefined =>
  modo === 'premium' ? 'premium' : modo === 'flow' ? (estilo === 'mascota' ? 'mascota' : 'flow') : undefined

const GRUPOS_MODO = [{ label: 'Con qué se genera', options: MODOS_UGC.map((m) => ({ value: m.id as string, label: m.nombre, detalle: m.detalle })) }]

const ROTULO_FORMATO: Partial<Record<FormatoUgc, string>> = { '9:16': ' · vertical', '16:9': ' · horizontal', '1:1': ' · cuadrado' }

/** Lo que se elige además del texto y los archivos. */
interface Ajustes { estilo?: EstiloUgc; proveedor: string; formato: FormatoUgc; resolucion: ResolucionUgc }
const CAMPOS_AJUSTES = ['estilo', 'proveedor', 'formato', 'resolucion'] as const

const soloFlow = esFlowUgc

/** Los estilos para su desplegable: los que admite el proveedor elegido (hoy, todos en los dos modos). */
const opcionesEstilo = (p?: ProveedorEstudioUgc) => [{ label: 'Estilo UGC', options: ESTILOS_UGC.filter((e) => !p || p.estilos.includes(e.id)).map((e) => ({ value: e.id as string, label: e.nombre })) }]

/** El proveedor al que se pasa al elegir un modo: en Premium, el de pago que había antes (`anterior`) o el primero. */
const proveedorDeModo = (proveedores: ProveedorEstudioUgc[], modo: ModoUgc, anterior?: string) =>
  proveedores.find((p) => p.id === anterior && modoUgc(p) === modo) ?? proveedores.find((p) => modoUgc(p) === modo)

/** En qué idioma habla: solo donde la voz la hace el proveedor (clase `referencia`). */
const GRUPOS_IDIOMA = [{ label: 'Idioma en que habla', options: IDIOMAS_UGC.map((i) => ({ value: i.id as string, label: i.nombre })) }]

/**
 * El único sitio donde estilo y proveedor se atan, para la caja de abajo y para el detalle: aplica `cambio` y deja lo
 * demás en algo que el proveedor admite. Hoy todos los proveedores admiten todos los estilos (el modo, Premium o Flow,
 * es el proveedor), así que casi nunca mueve nada; si un proveedor dejara de admitir un estilo, uno sigue al otro. El
 * formato y el detalle que el proveedor no saca pasan al suyo.
 */
function atar(proveedores: ProveedorEstudioUgc[], a: Ajustes, cambio: Partial<Ajustes> = {}, anterior?: string): Ajustes {
  const n: Ajustes = { ...a, ...cambio }
  let p = proveedores.find((x) => x.id === n.proveedor)
  const va = (x: ProveedorEstudioUgc) => !n.estilo || x.estilos.includes(n.estilo)
  if (p && !va(p) && !('estilo' in cambio)) {
    n.estilo = soloFlow(p) ? 'flow' : p.estilos.includes('testimonio') ? 'testimonio' : p.estilos[0]
  } else if (!p || !va(p)) {
    p = proveedores.find((x) => x.id === anterior && va(x)) ?? proveedores.find(va) ?? p
    if (p) n.proveedor = p.id
  }
  if (!p) return n
  if (p.formatos.length && !p.formatos.includes(n.formato)) n.formato = p.formatos.includes('9:16') ? '9:16' : p.formatos[0]
  if (p.resoluciones.length && !p.resoluciones.some((r) => r.valor === n.resolucion)) n.resolucion = (p.resoluciones.find((r) => r.valor === '720p') ?? p.resoluciones[0]).valor
  return n
}

const subir = async (id: string, que: PiezaUgc, f: File): Promise<TrabajoUgc> => {
  const q = new URLSearchParams({ id, que, tipo: tipoPiezaUgc(que, f.type, f.name) ?? f.type, nombre: f.name })
  const r = await fetch(`/api/ugc/estudio/subir?${q}`, { method: 'POST', body: f })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.error ?? `No se pudo subir ${f.name}.`)
  return j as TrabajoUgc
}

const archivo = (id: string, que: string, sello?: number) => `/api/ugc/estudio/archivo?id=${id}&que=${que}${sello ? `&v=${sello}` : ''}`
const reloj = (s?: number) => (s === undefined ? '' : s < 60 ? `${s} s` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`)
/** Las opciones de «Prompt: …»: lo tuyo tal cual, o el modelo de IA que lo escribe. Las mismas que en Imágenes. */
const GRUPOS_PROMPT = (modelos: Model[]) => [{ label: 'Directo', options: [{ value: '', label: 'Mi descripción', detalle: 'tal cual, con el estilo y el audio' }] }, ...gruposModelos(modelos)]
/** El nombre del modelo sale de lo primero que escribiste, como el título de un hilo. */
const tituloDe = (guion: string) => guion.trim().split(/\s+/).slice(0, 6).join(' ').slice(0, 60) || 'Sin título'
const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * Un campo de la ficha que se escribe aquí y se guarda al salir de él. Mientras se escribe, lo que llega del servidor
 * (el sondeo, cada 2 s) no lo pisa. `guardar` recibe el texto ya recortado; si devuelve `false`, se repone el de antes.
 * `igual` avisa de que se salió del campo con lo mismo que hay guardado. Al cambiar la `clave` (otro modelo, o el campo
 * se quitó de la pantalla sin llegar a perder el foco) se vuelve a lo del servidor.
 */
function useBorrador(valor: string, clave: string | undefined, guardar: (texto: string) => boolean | void, igual?: () => void) {
  const [texto, setTexto] = useState(valor)
  const tocando = useRef(false)
  const de = useRef(clave)
  useEffect(() => {
    if (de.current !== clave) {
      de.current = clave
      tocando.current = false
    }
    if (!tocando.current) setTexto(valor)
  }, [valor, clave])
  return {
    value: texto,
    onChange: (e: { target: { value: string } }) => setTexto(e.target.value),
    onFocus: () => { tocando.current = true },
    onBlur: () => {
      tocando.current = false
      const limpio = texto.trim()
      if (limpio === valor.trim()) igual?.()
      else if (guardar(limpio) === false) setTexto(valor)
    }
  }
}

/** Un solo vigía para todas las fichas: le dice a cada una si está a la vista, y así solo esas tienen su video. */
const avisosVista = new WeakMap<Element, (cerca: boolean) => void>()
let vigiaVista: IntersectionObserver | undefined
function vigilarVista(el: Element, aviso: (cerca: boolean) => void) {
  vigiaVista ??= new IntersectionObserver((es) => es.forEach((e) => avisosVista.get(e.target)?.(e.isIntersecting)), { rootMargin: '200px 0px' })
  avisosVista.set(el, aviso)
  vigiaVista.observe(el)
  return () => {
    vigiaVista?.unobserve(el)
    avisosVista.delete(el)
  }
}

/**
 * Lo que se ve de una ficha. Quieta, su foto (casi no gasta). El video solo existe mientras la ficha está a la vista:
 * pide lo justo para su primer cuadro y, al alejarse, se quita y suelta su memoria; así cien modelos no pesan más que
 * los que se ven. Al pasar el cursor suena sin audio desde el principio, y al irse se para y vuelve al inicio: nunca
 * corren dos a la vez.
 */
/** Cuándo se vio por primera vez a cada trabajo en el proveedor, para estimar cuánto lleva: no hay porcentaje de verdad. */
const generandoDesde = new Map<string, number>()

/**
 * Cuánto lleva un trabajo que corre, de 0 a 1, para ir aclarando su foto. Es una estimación por pasos (el proveedor no
 * da porcentaje): cada estado tiene su tramo y, mientras genera, se acerca despacio al final sin llegar; con varios
 * clips cuentan los que ya están. Nunca vuelve atrás ni llega a 1: eso lo hace acabar de verdad.
 */
function avanceUgc(t: TrabajoUgc, clase?: ProveedorEstudioUgc['clase']): number {
  // Encadenado (solo con quien usa el audio adjunto): cada clip hecho es su parte entera, y el que corre aporta la suya.
  const n = clipsUgc(t, clase ?? 'habla').length
  const hechos = n ? (t.clips ?? []).filter((c) => c.listo).length : 0
  const clave = `${t.id}:${hechos}`
  if (t.estado !== 'generando') for (const k of generandoDesde.keys()) if (k.startsWith(`${t.id}:`)) generandoDesde.delete(k)
  let uno = 0
  if (t.estado === 'cola') uno = 0.02
  else if (t.estado === 'audio') uno = 0.08
  else if (t.estado === 'subiendo') uno = 0.16
  else if (t.estado === 'bajando') uno = 0.94
  else if (t.estado === 'generando') {
    if (!generandoDesde.has(clave)) generandoDesde.set(clave, Date.now())
    // Un clip de Flow tarda en torno a un minuto o dos: a los 60 s va por dos tercios del tramo.
    const lleva = (Date.now() - generandoDesde.get(clave)!) / 1000
    uno = 0.2 + 0.7 * (1 - Math.exp(-lleva / 55))
  }
  // Al unir ya están todos: lo que queda es poco.
  return n ? (t.estado === 'bajando' ? 0.97 : Math.min(0.96, (hechos + uno) / n)) : uno
}

/** `avanceUgc` al paso de su transición, con su propio reloj: así solo se dibuja lo que lo enseña, no la página. */
function useAvanceUgc(t: TrabajoUgc, clase?: ProveedorEstudioUgc['clase'], corre = true): number | undefined {
  const [, latir] = useState(0)
  useEffect(() => (corre ? mientrasSeVe(() => latir((n) => n + 1), 2000) : undefined), [corre])
  return corre ? avanceUgc(t, clase) : undefined
}

/** La foto borrosa que se aclara según avanza. */
function FotoQueSeAclara({ t, clase, src }: { t: TrabajoUgc; clase?: ProveedorEstudioUgc['clase']; src: string }) {
  const avance = useAvanceUgc(t, clase) ?? 0
  return <span className="ugc-ficha-medios cargando a-la-vista" style={{ '--avance': avance.toFixed(3) } as React.CSSProperties}><img src={src} alt="" /></span>
}

/** La barra de lo que lleva. */
function BarraDeAvance({ t, clase }: { t: TrabajoUgc; clase?: ProveedorEstudioUgc['clase'] }) {
  return <span className="ugc-progreso medido" aria-hidden="true"><i style={{ width: `${Math.round((useAvanceUgc(t, clase) ?? 0) * 100)}%` }} /></span>
}

/** Lo que se lee del estudio, con los mismos objetos de antes en lo que no cambió: solo se dibuja lo que cambió. */
function conLoIgual(antes: Estudio | null, ahora: Estudio): Estudio {
  const igual = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
  if (!antes) return ahora
  if (igual(antes, ahora)) return antes
  const deAntes = new Map(antes.trabajos.map((t) => [t.id, t]))
  return {
    ...ahora,
    proveedores: igual(antes.proveedores, ahora.proveedores) ? antes.proveedores : ahora.proveedores,
    trabajos: ahora.trabajos.map((t) => { const a = deAntes.get(t.id); return a && igual(a, t) ? a : t })
  }
}

/** Lo que se dice en un tramo, sin la cabecera ni las pausas: lo de dentro de sus comillas, de corrido. */
const dichoEn = (dice: string) => [...dice.matchAll(/«([^»]*)»/g)].map((m) => m[1].trim()).join(' ')

/** Segundos con coma decimal, como se escriben en toda la pantalla. */
const conComa = (s: number) => String(s).replace('.', ',')
/** Un tiempo de la regla: minutos y segundos. */
const enMinutos = (s: number) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`
const ESTADO_CLIP = { hecho: 'Listo', ahora: 'En curso', sigue: 'Siguiente', falta: 'Pendiente' } as const

/**
 * Los clips encadenados como la pista de un editor: un bloque por clip, tan ancho como lo que dura, con sus cortes y
 * una regla de tiempo encima; debajo, lo que dice el clip elegido. Sean dos o veinte, la tarjeta mide lo mismo: lo que
 * no cabe se desplaza de lado dentro de su caja.
 *
 * El detalle sigue al clip que se está haciendo. Pulsar otro lo deja a la vista hasta que el actual cambie (o se pulse
 * «Seguir el actual»): por eso lo elegido se guarda con el trabajo y el clip actual de cuando se eligió.
 */
function PistaClips({ t, tramos }: { t: TrabajoUgc; tramos: TramoUgc[] }) {
  const primero = tramos.findIndex((_, i) => !t.clips?.[i]?.listo)
  const estados = tramos.map((_, i) => t.clips?.[i]?.listo ? 'hecho' : i !== primero ? 'falta' : t.estado === 'generando' ? 'ahora' : 'sigue')
  // Al que se sigue: el de ahora; si ninguno corre, el primero que falta; y con todos hechos, el último.
  const ahora = estados.indexOf('ahora')
  const falta = estados.findIndex((e) => e !== 'hecho')
  const actual = ahora >= 0 ? ahora : falta >= 0 ? falta : tramos.length - 1
  const [elegido, setElegido] = useState<{ id: string; actual: number; i: number }>()
  const aMano = elegido && elegido.id === t.id && elegido.actual === actual && elegido.i < tramos.length ? elegido.i : undefined
  const visto = aMano ?? actual

  // El tiempo acumulado al empezar cada clip, y al final el total.
  const inicios: number[] = []
  let total = 0
  for (const tramo of tramos) { inicios.push(total); total += tramo.segundos }
  // Las dos filas (regla y bloques) comparten columnas, y así cada marca cae sobre su corte.
  const columnas = tramos.map((tramo) => `minmax(72px, ${Math.max(tramo.segundos, 0.1)}fr)`).join(' ')
  const ancho = tramos.reduce((a, tramo) => a + Math.max(72, Math.round(tramo.segundos * 12)), 0) + (tramos.length - 1) * 3

  // El clip actual, siempre a la vista: se mueve solo la caja de la pista, no la página.
  const caja = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const c = caja.current
    const b = c?.querySelector<HTMLElement>(`[data-clip="${visto}"]`)
    if (!c || !b) return
    const cr = c.getBoundingClientRect()
    const br = b.getBoundingClientRect()
    const mueve = br.left < cr.left ? br.left - cr.left - 8 : br.right > cr.right ? br.right - cr.right + 8 : 0
    if (mueve) c.scrollTo({ left: c.scrollLeft + mueve, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }, [visto, t.id])

  return (
    <div className="ugc-pista">
      <div className="ugc-pista-caja" ref={caja}>
        <div className="ugc-pista-dentro" style={{ minWidth: ancho }}>
          <div className="ugc-pista-regla" style={{ gridTemplateColumns: columnas }} aria-hidden="true">
            {tramos.map((_, i) => (
              <span key={i}>{enMinutos(inicios[i])}{i === tramos.length - 1 && <b>{enMinutos(total)}</b>}</span>
            ))}
          </div>
          <ol className="ugc-pista-clips" style={{ gridTemplateColumns: columnas }}>
            {tramos.map((tramo, i) => (
              <li key={i}>
                <button
                  type="button"
                  data-clip={i}
                  className={`ugc-pista-clip ${estados[i]}`}
                  aria-label={`Clip ${i + 1} de ${tramos.length}, ${conComa(tramo.segundos)} segundos, ${ESTADO_CLIP[estados[i]]}`}
                  aria-current={estados[i] === 'ahora' ? 'step' : undefined}
                  aria-pressed={i === visto}
                  onClick={() => setElegido({ id: t.id, actual, i })}
                >
                  <span className="ugc-pista-clip-cabeza">
                    <strong>Clip {i + 1}</strong>
                    {estados[i] === 'hecho' ? <Icono de="palomita" /> : estados[i] === 'ahora' ? <i /> : null}
                  </span>
                  <small>{ESTADO_CLIP[estados[i]]}</small>
                </button>
              </li>
            ))}
          </ol>
        </div>
      </div>
      {/* Fuera de la región viva de la tarjeta: al avanzar ya se anuncia el resumen, y el guion entero sobraría. */}
      <div className="ugc-pista-detalle" aria-live="off">
        <span className="ugc-pista-detalle-cabeza">
          <strong>Clip {visto + 1} de {tramos.length}<small>{conComa(tramos[visto].segundos)} s de habla · {ESTADO_CLIP[estados[visto]]}</small></strong>
          {visto !== actual && <button type="button" className="ugc-pista-seguir" onClick={() => setElegido(undefined)}>Seguir el actual</button>}
        </span>
        <p>{dichoEn(tramos[visto].dice)}</p>
      </div>
    </div>
  )
}

type PasoUgc = 'audio' | 'prompt' | 'subir' | 'generar' | 'bajar'

/** Por qué paso va un trabajo que corre. «Preparando el prompt» viaja en el estado `audio`, con su aviso. */
const pasoDe = (t: TrabajoUgc): PasoUgc | undefined =>
  t.estado === 'audio' ? (t.aviso === 'Preparando el prompt' ? 'prompt' : 'audio')
    : t.estado === 'subiendo' ? 'subir' : t.estado === 'generando' ? 'generar' : t.estado === 'bajando' ? 'bajar' : undefined

/** Los pasos que tiene por delante un trabajo, en su orden: dependen de la clase del proveedor y de si alguien escribe el prompt. */
function pasosDe(t: TrabajoUgc, p: ProveedorEstudioUgc | undefined, marca: string): { id: PasoUgc; nombre: string }[] {
  const clase = p?.clase ?? 'habla'
  return [
    ...(clase === 'referencia' ? [] : [{ id: 'audio' as const, nombre: clase === 'movimiento' ? 'Sacar la voz del video guía' : 'Preparar la voz' }]),
    ...(t.orquestador && p?.usaGuion !== false ? [{ id: 'prompt' as const, nombre: 'Escribir el prompt' }] : []),
    { id: 'subir', nombre: clase === 'referencia' ? 'Mandar la foto y el texto' : clase === 'movimiento' ? 'Mandar la foto y el video guía' : 'Mandar la foto y la voz' },
    { id: 'generar', nombre: `${marca} genera el video` },
    { id: 'bajar', nombre: 'Bajar el video a tu computadora' }
  ]
}

/**
 * Lo que se ve de una ficha. Con `avance` (de 0 a 1) está generándose: la foto sale borrosa y con partículas, y se va
 * aclarando según avanza; al acabar ya no hay `avance` y se ve nítida. El desenfoque cambia a saltos (con cada lectura
 * del servidor) y entre uno y otro lo lleva una transición; las partículas son una capa que solo se mueve, sin pintar
 * de nuevo, así que no gasta.
 */
function VistaFicha({ video, foto, avance }: { video?: string; foto?: string; avance?: number }) {
  const caja = useRef<HTMLSpanElement>(null)
  const peli = useRef<HTMLVideoElement>(null)
  const cargando = avance !== undefined
  const [cerca, setCerca] = useState(false)
  useEffect(() => (caja.current ? vigilarVista(caja.current, setCerca) : undefined), [])
  return (
    <span ref={caja} className={`ugc-ficha-medios${cargando ? ' cargando' : ''}${cargando && cerca ? ' a-la-vista' : ''}`}
      style={cargando ? { '--avance': avance.toFixed(3) } as React.CSSProperties : undefined}
      onPointerEnter={() => {
        const v = peli.current
        if (!v || matchMedia('(prefers-reduced-motion: reduce)').matches) return
        v.preload = 'auto'
        void v.play().catch(() => {})
      }}
      onPointerLeave={() => {
        const v = peli.current
        if (!v) return
        v.pause()
        v.currentTime = 0
      }}>
      {foto && <img src={foto} alt="" loading="lazy" decoding="async" />}
      {/* Mientras se genera otro, el video de antes no se monta si hay foto: lo que se aclara es la foto. */}
      {video && cerca && !(cargando && foto) && <video ref={peli} src={video} muted loop playsInline preload="metadata" tabIndex={-1} aria-hidden="true" />}
      {!foto && !video && <Icono de="personas" />}
    </span>
  )
}

/** Un modelo de la galería. Memorizado: con algo en marcha el estudio se lee cada 2 s, y solo se dibuja el que cambió. */
const Ficha = memo(function Ficha({ x, proveedor, sello, onAbrir }: { x: TrabajoUgc; proveedor?: ProveedorEstudioUgc; sello: number; onAbrir(id: string): void }) {
  const corre = CORRIENDO_UGC(x.estado)
  const avance = useAvanceUgc(x, proveedor?.clase, corre)
  return (
    <button type="button" className="ugc-ficha" onClick={() => onAbrir(x.id)}>
      <span className="ugc-ficha-vista">
        <VistaFicha video={x.hayVideo ? archivo(x.id, 'resultado', x.terminado ?? x.creado) : undefined}
          foto={x.piezas.foto ? archivo(x.id, 'foto', sello) : undefined}
          avance={avance} />
        {corre && <span className="ugc-progreso" aria-hidden="true"><i /></span>}
        {/* Su estilo, encima del video; y abajo, con qué se hizo y su forma. */}
        {estiloDe(x.estilo) && <span className="ugc-ficha-estilo">{estiloDe(x.estilo)!.nombre}</span>}
      </span>
      <span className="ugc-ficha-pie">
        <strong>{x.titulo}</strong>
        <span className="ugc-ficha-con">
          {proveedor ? <><Logo de={proveedor.id} nombre={proveedor.nombre} chico />{proveedor.nombre}</> : x.proveedor}
          <i aria-hidden="true">·</i>{x.formato}
        </span>
        <span className={x.estado === 'error' ? 'falta' : undefined}>
          {x.estado === 'listo' ? `Listo${x.segundos === undefined ? '' : ` · ${reloj(x.segundos)}`}` : x.estado === 'error' ? 'Falló' : x.aviso ?? AVISOS_UGC[x.estado]}
        </span>
      </span>
    </button>
  )
})

/**
 * Las tres tarjetas de modo (`TARJETAS`), que son botones: siempre a su tamaño, y la galería de lo que ya hiciste, debajo.
 * De los tres videos solo se mueve uno a la vez: el de la tarjeta bajo el cursor o con el
 * foco y, si no hay ninguna, el del estilo elegido mientras esté a la vista. Con «reducir movimiento» no se mueve
 * ninguno: se queda el primer cuadro.
 */
function TarjetasEstilo({ estilo, bloqueado, onElegir }: { estilo?: TarjetaUgc; bloqueado: boolean; onElegir(id: TarjetaUgc): void }) {
  const videos = useRef<Partial<Record<TarjetaUgc, HTMLVideoElement | null>>>({})
  const [encima, setEncima] = useState<TarjetaUgc>()
  const [aLaVista, setALaVista] = useState<TarjetaUgc[]>([])

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return
    const mira = new IntersectionObserver((entradas) => {
      setALaVista((antes) => {
        const ahora = new Set(antes)
        for (const e of entradas) {
          const id = (e.target as HTMLElement).dataset.estilo as TarjetaUgc
          if (e.isIntersecting) ahora.add(id)
          else ahora.delete(id)
        }
        return [...ahora]
      })
    }, { threshold: 0.35 })
    for (const v of Object.values(videos.current)) if (v) mira.observe(v)
    return () => mira.disconnect()
  }, [])

  useEffect(() => {
    const quieto = matchMedia('(prefers-reduced-motion: reduce)')
    const repartir = () => {
      const pide = encima ?? estilo
      const suena = !quieto.matches && !document.hidden && pide && aLaVista.includes(pide) ? pide : undefined
      for (const [id, v] of Object.entries(videos.current)) {
        if (!v) continue
        if (id === suena) void v.play().catch(() => {})
        else v.pause()
      }
    }
    repartir()
    quieto.addEventListener('change', repartir)
    document.addEventListener('visibilitychange', repartir)
    return () => {
      quieto.removeEventListener('change', repartir)
      document.removeEventListener('visibilitychange', repartir)
    }
  }, [encima, estilo, aLaVista])

  return (
    <section className="ugc-estilos" role="group" aria-label="Modo: Premium o Flow">
      {TARJETAS.map((c) => {
        const nombre = c.nombre
        return (
          <button key={c.id} type="button" className={`ugc-estilo ${c.clase}`} disabled={bloqueado} aria-pressed={estilo === c.id}
            aria-label={`${nombre}: ${c.texto}`}            onClick={() => onElegir(c.id)}
            onPointerEnter={() => setEncima(c.id)} onPointerLeave={() => setEncima((x) => (x === c.id ? undefined : x))}
            onFocus={() => setEncima(c.id)} onBlur={() => setEncima((x) => (x === c.id ? undefined : x))}>
            <video ref={(v) => { videos.current[c.id] = v }} data-estilo={c.id} src={c.video} muted loop playsInline preload="metadata" tabIndex={-1} aria-hidden="true" />
            {estilo === c.id && <span className="ugc-estilo-marca" aria-hidden="true"><Icono de="palomita" /></span>}
            <span className="ugc-estilo-texto">
              <strong>{nombre}</strong>
              <span>{c.texto}</span>
            </span>
          </button>
        )
      })}
    </section>
  )
}

export function ModelosUgc({ abierto, onAbrir, modelosIA = [], sessions = [], onHilo }: { abierto?: string; onAbrir(id?: string): void; modelosIA?: Model[]; sessions?: SessionMeta[]; onHilo?(id: string | null): void }) {
  const [estudio, setEstudio] = useState<Estudio | null>(null)
  /** Lo que falló al hacer algo, y aparte lo que falló al leer: una lectura buena borra lo segundo sin tocar lo primero. */
  const [error, setError] = useState('')
  const [errorLectura, setErrorLectura] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [sello, setSello] = useState(Date.now())
  /** Lo que se está escribiendo para el modelo nuevo (a mano o dictado con Deepgram), con lo adjuntado aún sin subir. */
  const dictado = useDictadoEnCampo(MAX_GUION_UGC)
  const guion = dictado.texto
  const setGuion = dictado.setTexto
  const [pendientes, setPendientes] = useState<Partial<Record<PiezaUgc, File>>>({})
  const [crudo, setCrudo] = useState<Ajustes>({ estilo: 'testimonio', proveedor: '', formato: '9:16', resolucion: '720p' })
  /** Lo que no llegó a subir al crear un modelo: se queda aquí para mandarlo otra vez desde su detalle sin volver a buscarlo. */
  const [sinSubir, setSinSubir] = useState<Record<string, Partial<Record<PiezaUgc, File>>>>({})
  /** Lo que se pide confirmar, en la propia pantalla. */
  const [confirma, setConfirma] = useState<'borrar' | 'otra' | 'cero'>()
  useEffect(() => setConfirma(undefined), [abierto])
  /** Cómo está Google Flow (cuentas y derechos de la foto), para decirlo antes de mandar y no después. */
  const [flow, setFlow] = useState<{ cuentas?: unknown; derechos?: unknown }>()
  /** Modelos, o el Audio Studio: los audios guardados, que se usan aquí como texto. */
  const [vista, setVista] = useState<'modelos' | 'audio'>('modelos')
  const [audios, setAudios] = useState<AudioUgc[]>([])
  /** El audio del Audio Studio adjunto al modelo que se está escribiendo: lo que dice va por detrás, no en la caja. */
  const [audioPuesto, setAudioPuesto] = useState<AudioUgc>()
  /** Quién escribe el prompt del modelo nuevo: el id de un modelo de IA, o vacío («Directo»). Como en Imágenes. */
  const [agenteChat, setAgenteChat] = useState('')
  const [orquestador, setOrquestador] = useState('')
  const modeloPrompt = modelosIA.find((m) => m.id === orquestador)
  /** En qué idioma habla el modelo nuevo. Solo cuenta con Google Flow, que hace la voz. */
  const [idioma, setIdioma] = useState<IdiomaUgc>(IDIOMA_UGC_POR_DEFECTO)
  useEffect(() => {
    if (vista === 'modelos') void api<{ audios: AudioUgc[] }>('/api/ugc/audios').then((r) => setAudios(r.audios.filter((a) => !a.estado)), () => {})
  }, [vista])
  const entrada = useRef<HTMLInputElement>(null)
  const reproductor = useRef<HTMLVideoElement>(null)
  const pidiendo = useRef<PiezaUgc>('foto')
  /** El proveedor de pago que había antes de pasar a Google Flow, para volver a él al elegir el modo Premium. */
  const anterior = useRef<string | undefined>(undefined)
  /** Una acción a la vez: un doble clic o un Ctrl+Enter repetido no mandan dos. */
  const enCurso = useRef(false)
  /** Lo que se guarda al salir de un campo, que nunca rechaza. Generar espera a que acabe. */
  const guardando = useRef<Promise<unknown>>(Promise.resolve())
  /**
   * Lo escrito que no llegó a guardarse (`id:campo` → el aviso): el campo sigue enseñándolo, y mientras esté aquí no se
   * genera, porque saldría (y se pagaría) con el texto de antes. Se va al guardarlo bien o al dejar el campo como estaba.
   */
  const sinGuardar = useRef(new Map<string, string>())

  const leer = () => api<Estudio>('/api/ugc/estudio').then((e) => { setEstudio((antes) => conLoIgual(antes, e)); setErrorLectura('') }, (e: Error) => setErrorLectura(e.message))
  // Al entrar, y al volver a la ventana: el agente o la skill pueden haber movido algo mientras tanto.
  useEffect(() => {
    const alVolver = () => void leer()
    alVolver()
    addEventListener('focus', alVolver)
    return () => removeEventListener('focus', alVolver)
  }, [])

  const t = estudio?.trabajos.find((x) => x.id === abierto)
  // Se sondea mientras algo corre o espera, y también mientras el agente trabaja en el chat del abierto: puede ponerlo a
  // generar él (`ugc.mjs generar`) sin que la página lo sepa.
  const corriendo = !!estudio && (!!estudio.cola?.length || estudio.trabajos.some((x) => CORRIENDO_UGC(x.estado)))
  const hiloCorre = !!sessions.find((s) => s.id === t?.hilo)?.running
  useEffect(() => {
    if (!corriendo && !hiloCorre) return
    return mientrasSeVe(leer, corriendo ? 2000 : 5000)
  }, [corriendo, hiloCorre])
  // Al acabar el turno del agente se lee una vez más: lo que dejó hecho.
  useEffect(() => { if (!hiloCorre && t?.hilo) void leer() }, [hiloCorre])

  // La app solo recibe los eventos del hilo abierto: se le dice cuál mirar, y se suelta al salir de aquí.
  useEffect(() => {
    onHilo?.(t?.hilo ?? null)
    return () => onHilo?.(null)
  }, [t?.hilo])

  /** Abrir o cerrar un modelo por decisión del usuario: lo que se avisó de otro ya no cuenta. */
  const abrir = (id?: string) => {
    onAbrir(id)
    setError('')
    setConfirma(undefined)
  }

  /** Para las fichas, siempre la misma función y con lo de ahora. */
  const alAbrir = useRef(abrir)
  alAbrir.current = abrir
  const abrirFicha = useCallback((id: string) => alAbrir.current(id), [])

  const tras = () => {
    setSello(Date.now())
    return leer()
  }

  /** Una acción sobre el estudio. Espera a lo que se estuviera guardando, para que vaya después. */
  const hacer = <T,>(f: () => Promise<T>, despues?: (x: T) => void) => {
    if (enCurso.current) return
    enCurso.current = true
    setOcupado(true)
    setError('')
    guardando.current.then(f).then((x) => (despues?.(x), tras()), (e: unknown) => setError(mensajeDe(e))).finally(() => {
      enCurso.current = false
      setOcupado(false)
    })
  }

  /** Guarda lo escrito en un campo sin bloquear la pantalla: el botón que se pulsa justo después sigue ahí. */
  const guardar = (id: string, campo: 'titulo' | 'guion', texto: string) => {
    const clave = `${id}:${campo}`
    guardando.current = guardando.current.then(() => api('/api/ugc/estudio/editar', { id, [campo]: texto })).then(
      () => {
        sinGuardar.current.delete(clave)
        return leer()
      },
      (e: unknown) => {
        const aviso = `No se guardó ${campo === 'guion' ? 'el texto' : 'el nombre'} que escribiste (${mensajeDe(e)}). Sal otra vez del campo para guardarlo, o déjalo como estaba.`
        sinGuardar.current.set(clave, aviso)
        setError(aviso)
      }
    )
  }
  /** Se salió del campo con lo mismo que hay guardado: lo que no se guardó antes ya no está escrito. */
  const comoEstaba = (id: string, campo: 'titulo' | 'guion') => { sinGuardar.current.delete(`${id}:${campo}`) }

  const proveedores = estudio?.proveedores ?? []
  /** Lo elegido para el modelo nuevo, ya corregido: si el proveedor deja de admitir algo, pasa a lo que sí admite. */
  const nuevo = atar(proveedores, crudo)
  const cambiar = (cambio: Partial<Ajustes>) => {
    const n = atar(proveedores, nuevo, cambio, anterior.current)
    const de = proveedores.find((p) => p.id === nuevo.proveedor)
    if (de && !soloFlow(de) && n.proveedor !== nuevo.proveedor) anterior.current = nuevo.proveedor
    setCrudo(n)
  }

  // Con un modelo abierto manda su proveedor (y si ya no existe, no se finge otro); escribiendo uno nuevo, el elegido abajo.
  const proveedor = proveedores.find((p) => p.id === (t ? t.proveedor : nuevo.proveedor))
  const clase = proveedor?.clase
  const adjuntos = ADJUNTOS.filter((a) => proveedor?.piezas.includes(a.pieza))
  const trabajando = !!t && CORRIENDO_UGC(t.estado)
  // En pausa del proveedor: no avanza nada, así que en vez de una barra quieta se dice cuánto falta, y se refresca solo.
  const [, latir] = useState(0)
  const pausaHasta = trabajando ? t?.pausaHasta : undefined
  useEffect(() => {
    if (!pausaHasta) return
    const reloj = setInterval(() => latir((n) => n + 1), 20_000)
    return () => clearInterval(reloj)
  }, [pausaHasta])
  const pausa = pausaHasta ? { hora: new Date(pausaHasta).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit', hour12: true }), falta: faltaPausa(pausaHasta - Date.now()) } : undefined
  const revisarCuenta = t?.proveedor === 'flow' && (!!pausa || (t.estado === 'error' && /sesión|inactividad|cuenta de Google|actividad inusual|pausó la cuenta|pausa de Google/i.test(t.error ?? '')))
  const enlaceCuenta = revisarCuenta && <a className="boton" href={`#/opciones/creacion/flow/${t.id}`}>Revisar cuenta</a>

  // Google Flow pide una cuenta de Google y haber confirmado los derechos de la foto: se mira al elegirlo y al volver
  // de Opciones, para decirlo antes de crear nada.
  const esReferencia = clase === 'referencia'
  useEffect(() => {
    if (!esReferencia) return
    const mirar = () => void api<{ cuentas?: unknown; derechos?: unknown }>('/api/flow').then(setFlow, () => setFlow(undefined))
    mirar()
    addEventListener('focus', mirar)
    return () => removeEventListener('focus', mirar)
  }, [esReferencia])
  const faltaFlow = !esReferencia || !flow ? undefined
    : Array.isArray(flow.cuentas) && !flow.cuentas.length ? 'Conecta tu cuenta de Google en Opciones → Google Flow: sin ella no se puede generar.'
    : flow.derechos === false ? 'Confirma en Opciones → Google Flow que tienes los derechos de la foto. No se gasta nada hasta entonces.'
    : undefined

  /** El audio adjunto al que se está escribiendo, tal como lo guardará el servidor. Solo va con Google Flow. */
  const adjuntoAudio = audioPuesto && esReferencia
    ? { id: audioPuesto.id, nombre: audioPuesto.nombre, dice: promptAudioUgc(audioPuesto), segundos: audioPuesto.segundos, tramos: tramosAudioUgc(audioPuesto) }
    : undefined
  /** Lo que gasta un clip con este proveedor, sacado de lo que él dice que cobra («Gasta 10 créditos…»). */
  const porClip = Number(/(\d+) crédito/.exec(proveedor?.cobra ?? '')?.[1] ?? 0)
  /**
   * El aviso de que lo dicho no cabe en un clip (Google Flow los hace de unos 8 s): se reparte en varios, encadenados
   * por el último fotograma, y cada uno gasta lo suyo. En los trabajos de antes, sin tramos, solo se avisa.
   */
  const enClips = (a?: TrabajoUgc['audio'], clips?: TrabajoUgc['clips']) => {
    const n = a ? clipsUgc({ audio: a }, 'referencia').length : 0
    // Tras un corte a medias, los ya hechos no se vuelven a pagar: se dice lo que falta.
    const hechos = (clips ?? []).slice(0, n).filter((c) => c.listo).length
    if (n && hechos) return `Sale en ${n} clips encadenados: ${hechos} ya ${hechos === 1 ? 'está hecho' : 'están hechos'}${porClip ? `, y ${n - hechos ? `los ${n - hechos} que faltan gastan ${(n - hechos) * porClip} créditos` : 'unirlos no gasta nada'}` : ''}. `
    if (n) return `Ese audio dura ${String(a!.segundos).replace('.', ',')} s: sale en ${n} clips de 8 s encadenados${porClip ? `, y gasta ${n * porClip} créditos` : ''}. `
    return a && !a.tramos && a.segundos > 8 ? `Ese audio dura ${String(a.segundos).replace('.', ',')} s y el clip sale de unos 8: quítalo y vuelve a adjuntarlo para repartirlo en varios clips. ` : ''
  }

  /** Lo que falta para poder mandar el que se está escribiendo, dicho antes de crear nada. */
  const falta = !estudio ? undefined
    : !proveedor ? 'Sloth todavía no sabe generar con ningún proveedor.'
    : impideUgc({
        guion, formato: nuevo.formato, resolucion: nuevo.resolucion, estilo: nuevo.estilo, audio: adjuntoAudio,
        piezas: Object.fromEntries(adjuntos.filter((a) => pendientes[a.pieza]).map((a) => [a.pieza, pendientes[a.pieza]!.name]))
      }, proveedor) ?? faltaFlow

  // Mientras corre, los campos no están (o están apagados) y no llegan a perder el foco: por eso entra en la clave.
  const claveBorrador = t && `${t.id}:${trabajando}`
  const borradorTitulo = useBorrador(t?.titulo ?? '', claveBorrador, (x) => (t && x ? guardar(t.id, 'titulo', x) : (t && comoEstaba(t.id, 'titulo'), false)), () => t && comoEstaba(t.id, 'titulo'))
  const borradorGuion = useBorrador(t?.guion ?? '', claveBorrador, (x) => { if (t) guardar(t.id, 'guion', x) }, () => t && comoEstaba(t.id, 'guion'))

  /**
   * Lo que impide generar el que está abierto, con el texto que hay en el campo (se guarda al salir de él, y generar
   * espera a ese guardado). Con Google Flow el estilo es el suyo: el servidor se lo pone al generar.
   */
  const impide = !t ? undefined
    : !proveedor ? 'Con el proveedor de este modelo Sloth ya no sabe generar: elige otro aquí abajo.'
    : impideUgc({ ...t, guion: borradorGuion.value, estilo: soloFlow(proveedor) && !(t.estilo && proveedor.estilos.includes(t.estilo)) ? 'flow' : t.estilo }, proveedor)

  // Al abrir un modelo o al mandar, el micrófono se desmonta sin avisar: se suelta aquí lo que dejó a medias.
  useEffect(() => {
    if (!abierto && !ocupado) return
    dictado.eventos.onFin()
    dictado.eventos.onActivo(false)
  }, [abierto, ocupado])

  /** Una pieza elegida o grabada: al modelo abierto se le sube ya; al que se está escribiendo, se le queda adjunta. */
  const recibir = (pieza: PiezaUgc, f: File) => {
    // El tipo y el peso se miran aquí, con la regla del servidor: nada se manda para que lo rechacen.
    const mal = revisarPiezaUgc(pieza, f.type, f.size, f.name)
    if (mal) return setError(`${f.name}: ${mal}`)
    setError('')
    if (t) hacer(() => subir(t.id, pieza, f), () => soltar(t.id, pieza))
    else setPendientes((p) => ({ ...p, [pieza]: f }))
  }
  const grabaVoz = adjuntos.some((a) => a.pieza === 'voz')
  // Una foto copiada se pega con Ctrl+V: entra como la foto de la persona, igual que elegida desde el disco.
  usePegarImagenes(([f]) => recibir('foto', f), vista === 'modelos' && !ocupado && adjuntos.some((a) => a.pieza === 'foto'))

  /**
   * Un audio del Audio Studio, adjunto: al modelo abierto o al que se está escribiendo. Lo que dice no se escribe en la
   * caja: el servidor lo pone detrás del texto al generar. Solo lo usa Google Flow (los demás piden una voz de verdad),
   * así que el modelo nuevo se pasa al modo Flow, con el estilo que tuviera.
   */
  const usarAudio = (a: AudioUgc) => {
    setVista('modelos')
    setError('')
    if (t && !esReferencia) return setError(`${proveedor?.nombre ?? 'Este proveedor'} no usa los audios del Audio Studio: pide una voz de verdad. Cambia este modelo a Google Flow, o pulsa «Ver todos» y adjúntalo a uno nuevo.`)
    if (t) return hacer(() => api<TrabajoUgc>('/api/ugc/estudio/editar', { id: t.id, audio: a.id }))
    setAudioPuesto(a)
    if (!esReferencia) cambiarModo('flow')
  }

  const pedirArchivo = (pieza: PiezaUgc) => {
    pidiendo.current = pieza
    const e = entrada.current
    if (!e) return
    e.accept = ADJUNTOS.find((a) => a.pieza === pieza)!.acepta
    e.click()
  }

  /** Cambiar el estilo, el proveedor, el formato o el detalle del que está abierto: se manda solo lo que cambia, ya atado. */
  /** El modo del que está abierto o del nuevo, y pasarlo al otro: cambia el proveedor, y el estilo se queda. */
  const modo = proveedor ? modoUgc(proveedor) : undefined
  const cambiarModo = (m: ModoUgc, estilo?: EstiloUgc) => {
    const p = proveedorDeModo(proveedores, m, anterior.current)
    if (!p) return setError(m === 'flow' ? 'Google Flow no está disponible.' : 'No hay ningún proveedor de pago disponible.')
    const cambio: Partial<Ajustes> = { ...(p.id !== proveedor?.id ? { proveedor: p.id } : {}), ...(estilo ? { estilo } : {}) }
    if (!Object.keys(cambio).length) return
    if (t) editarAjustes(cambio)
    else cambiar(cambio)
  }
  /** Una tarjeta de arriba: su modo y, en «Flow · Mascotas», el estilo Mascota; la de Flow a secas saca de Mascota. */
  const elegirTarjeta = (id: TarjetaUgc) =>
    cambiarModo(id === 'premium' ? 'premium' : 'flow', id === 'mascota' ? 'mascota' : id === 'flow' && nuevo.estilo === 'mascota' ? 'flow' : undefined)
  const editarAjustes = (cambio: Partial<Ajustes>) => {
    if (!t) return
    const base: Ajustes = { estilo: t.estilo, proveedor: t.proveedor, formato: t.formato, resolucion: t.resolucion }
    const n = atar(proveedores, base, cambio, anterior.current)
    const datos = Object.fromEntries(CAMPOS_AJUSTES.filter((k) => n[k] !== base[k]).map((k) => [k, n[k]]))
    if (Object.keys(datos).length) hacer(() => api<TrabajoUgc>('/api/ugc/estudio/editar', { id: t.id, ...datos }))
  }

  /** Generar espera a lo que se esté guardando, y no sale si algo de lo escrito no se guardó: se pagaría el texto de antes. */
  const generar = async (id: string, deCero?: boolean, intento?: number) => {
    await guardando.current
    for (const [clave, aviso] of sinGuardar.current) if (clave.startsWith(`${id}:`)) throw new Error(aviso)
    if (intento !== undefined) return api<TrabajoUgc>('/api/ugc/estudio/continuar', { id, intento })
    return api<TrabajoUgc>('/api/ugc/estudio/generar', { id, ...(deCero ? { nuevo: true } : {}) })
  }
  const continuar = () => t && hacer(() => generar(t.id, false, pausaHasta ?? t.terminado))

  /**
   * Crear y arrancar: se hace el modelo, se le suben las piezas y se pone a generar, todo de un envío. El texto y los
   * adjuntos no se vacían hasta que todo salió. Si falla a medias, el modelo ya creado se abre con lo que sí subió, lo
   * que no subió se queda a mano en su detalle, y desde ahí se completa y se genera.
   */
  const mandar = () => {
    if (falta || !proveedor || ocupado || dictado.activo || enCurso.current) return
    // Solo se manda lo que se ve en la caja: una voz suelta no cuenta para un proveedor que no la usa.
    const subidas = adjuntos.flatMap((a) => (pendientes[a.pieza] ? [[a.pieza, pendientes[a.pieza]!] as const] : []))
    enCurso.current = true
    setOcupado(true)
    setError('')
    void (async () => {
      let creado: string | undefined
      const fuera: Partial<Record<PiezaUgc, File>> = {}
      try {
        creado = (await api<TrabajoUgc>('/api/ugc/estudio/crear', {
          // Sin nada escrito el título lo pone el servidor: el nombre del audio adjunto, si lo hay.
          titulo: guion.trim() ? tituloDe(guion) : undefined, proveedor: proveedor.id, estilo: nuevo.estilo, formato: nuevo.formato, resolucion: nuevo.resolucion,
          ...(proveedor.usaGuion ? { guion } : {}),
          ...(adjuntoAudio ? { audio: adjuntoAudio.id } : {}),
          ...(proveedor.usaGuion && modeloPrompt ? { orquestador: modeloPrompt.id } : {}),
          ...(esReferencia ? { idioma } : {})
        })).id
        const fallos: string[] = []
        for (const [pieza, f] of subidas) {
          try {
            await subir(creado, pieza, f)
          } catch (e) {
            fuera[pieza] = f
            fallos.push(`${f.name} (${mensajeDe(e)})`)
          }
        }
        if (fallos.length) throw new Error(`El modelo se creó, pero no subió ${fallos.join(' ni ')}. Súbelo aquí y pulsa Generar: no se ha gastado nada.`)
        await generar(creado)
      } catch (e) {
        setError(creado ? (Object.keys(fuera).length ? mensajeDe(e) : `El modelo se creó con todo lo suyo, pero no se puso a generar: ${mensajeDe(e)}`) : mensajeDe(e))
      } finally {
        // Sin modelo creado no se toca nada de lo escrito. Con él, todo lo escrito ya vive en su ficha o en `sinSubir`.
        if (creado) {
          const id = creado
          if (Object.keys(fuera).length) setSinSubir((s) => ({ ...s, [id]: fuera }))
          setGuion('')
          setAudioPuesto(undefined)
          setPendientes({})
          setConfirma(undefined)
          onAbrir(creado)
        }
        enCurso.current = false
        setOcupado(false)
        void tras()
      }
    })()
  }

  /** Lo que no subió al crear este modelo y sigue a mano. */
  const aMedias = t ? (Object.entries(sinSubir[t.id] ?? {}) as [PiezaUgc, File][]) : []
  const soltar = (id: string, pieza: PiezaUgc) => setSinSubir(({ [id]: suyos = {}, ...resto }) => {
    const { [pieza]: _fuera, ...archivos } = suyos
    return Object.keys(archivos).length ? { ...resto, [id]: archivos } : resto
  })

  const puesto = t ? (estudio?.cola?.indexOf(t.id) ?? -1) : -1
  /** Esperar en la cola no impide borrar; lo que ya se está generando hay que cancelarlo antes. */
  const seGenera = trabajando && t?.estado !== 'cola'
  const recoge = !!t?.remoto && t.remotoDe === t.proveedor
  const enAudio = vista === 'audio'
  const sobran = t ?(Object.keys(t.piezas) as PiezaUgc[]).filter((k) => t.piezas[k] && !adjuntos.some((a) => a.pieza === k)) : []
  const marca = proveedor?.nombre ?? 'el proveedor'

  return (
    <div className="modelos-ugc">
      {/* El filtro del vidrio líquido (`.vidrio-liquido` en el CSS): un ruido suave que desplaza lo que hay detrás, como una lente. */}
      <svg className="vidrio-filtros" aria-hidden="true" focusable="false">
        <filter id="vidrio-liquido" x="0%" y="0%" width="100%" height="100%">
          {/* Ondas más cortas a lo alto que a lo ancho: en una píldora baja, una onda larga solo la desplazaría entera. */}
          <feTurbulence type="fractalNoise" baseFrequency="0.02 0.035" numOctaves="2" seed="92" result="ruido">
            {/* Mientras se genera, las ondas se mueven: a saltos (15 por segundo), y solo mientras algo se genera. */}
            {corriendo && !sinMovimiento && <animate attributeName="baseFrequency" dur="7s" repeatCount="indefinite" calcMode="discrete" values={ONDAS_VIDRIO} />}
          </feTurbulence>
          <feGaussianBlur in="ruido" stdDeviation="1.2" result="suave" />
          <feDisplacementMap in="SourceGraphic" in2="suave" scale="64" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
      <input ref={entrada} type="file" hidden tabIndex={-1} aria-hidden="true" onChange={(e) => {
        const f = e.target.files?.[0]
        const pieza = pidiendo.current
        e.target.value = ''
        if (f) recibir(pieza, f)
      }} />

      <div className="ugc-arriba-todo">
        <header className="ugc-cabecera">
          <div>
            <h1>Modelos UGC</h1>
            {!enAudio && <p className="muted">Una foto y una voz o un video guía, y esa persona habla o se mueve; en modo Flow, solo la foto y el texto. La voz la subes, la grabas aquí o se saca de tu video, en tu computadora.</p>}
          </div>
          <div className="ugc-barra">
            <div className="ugc-vistas" role="group" aria-label="Qué se ve">
              <button type="button" aria-pressed={vista === 'modelos'} onClick={() => setVista('modelos')}>
                <Icono de="video" /> Modelos
              </button>
              <button type="button" aria-pressed={vista === 'audio'} disabled={trabajando && vista !== 'audio'} onClick={() => setVista('audio')}>
                <Icono de="musica" /> Audio Studio
              </button>
            </div>
            <BotonMedios hilo={t ? 'ugc-' + t.id : undefined} />
            {t && vista === 'modelos' && <button className="ghost" onClick={() => abrir()}>Ver todos</button>}
          </div>
        </header>

        {(errorLectura || (error && !revisarCuenta)) && <p className="bad ugc-error" role="alert">{errorLectura || error}</p>}
        {enAudio && <AudioStudio onUsar={usarAudio} />}
        {!enAudio && estudio && !proveedores.length && <p className="ugc-vacio">Sloth todavía no sabe generar con ningún proveedor.</p>}

        {/* Sin nada abierto: las tres tarjetas de estilo y, debajo, los que ya hiciste. */}
        {!enAudio && !t && estudio && !!proveedores.length && (
          <TarjetasEstilo estilo={tarjetaDe(modo, nuevo.estilo)} bloqueado={ocupado} onElegir={elegirTarjeta} />
        )}
        {!enAudio && !t && estudio && !!estudio.trabajos.length && (
          <div className="ugc-galeria">
            {estudio.trabajos.map((x) => <Ficha key={x.id} x={x} proveedor={proveedores.find((p) => p.id === x.proveedor)} sello={sello} onAbrir={abrirFicha} />)}
          </div>
        )}

        {/* Con uno abierto: su video, lo que pasó, lo que se puede cambiar y su chat. */}
        {!enAudio && t && estudio && (
          <div className="ugc-detalle">
            <div className="ugc-titulo">
              {/* El título se lee como un título y se vuelve campo al pasar o al escribir; el lápiz dice que se edita. */}
              <label className="ugc-titulo-campo" title="Cámbiale el nombre">
                <Icono de="lapiz" />
                <input {...borradorTitulo} disabled={trabajando} maxLength={120} aria-label="Cómo se llama" placeholder="Ponle un nombre"
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />
              </label>
              {!t.hilo && !!modelosIA.length && <Picker flotante seguirAncla buscar="Buscar agente…" menuWidth={330} className="ugc-pildora" etiqueta="Agente del chat"
                value={agenteChat || t.orquestador || modelosIA[0].id} label={modelosIA.find((m) => m.id === (agenteChat || t.orquestador))?.label ?? modelosIA[0].label}
                groups={gruposModelos(modelosIA)} onChange={setAgenteChat} />}
              <button className="boton" disabled={ocupado} onClick={() => hacer(async () => {
                const trabajo = await api<TrabajoUgc>('/api/ugc/estudio/chat', { id: t.id, modelo: agenteChat || t.orquestador || modelosIA[0]?.id })
                if (trabajo.hilo) abrirHilo(trabajo.hilo)
                return trabajo
              })}>Abrir chat</button>
              <button className="audio-vidrio grande ugc-borrar" disabled={ocupado || seGenera} title={seGenera ? 'Se está generando: cancélalo primero y bórralo después.' : 'Borrar este video'}
                onClick={() => setConfirma('borrar')}><Icono de="basura" />Borrar</button>
            </div>

            {/* Con video, en dos columnas: el video con su forma (9:16 queda de pie) y a su lado lo que salió y lo que se pidió. */}
            <div className={`ugc-cuerpo${t.hayVideo || (trabajando && t.piezas.foto) ? ' con-video' : ''}`}>
            {t.hayVideo && (
              <section className="ugc-pantalla">
                <VisorVideo reproductor={reproductor} src={archivo(t.id, 'resultado', t.terminado ?? t.creado)} />
              </section>
            )}
            {/* Sin video todavía y generándose: en su sitio, la foto borrosa que se aclara según avanza, con el paso de ahora. */}
            {!t.hayVideo && trabajando && t.piezas.foto && (
              <section className="ugc-pantalla">
                {/* `--forma` es el ancho entre el alto: con ella la caja se queda con la forma del video también en 16:9 o 1:1. */}
                <div className="ugc-espera" style={{ aspectRatio: t.formato.replace(':', ' / '), '--forma': (([a, b]) => (a / b || 0.5625).toFixed(4))(t.formato.split(':').map(Number)) } as React.CSSProperties}>
                  <FotoQueSeAclara t={t} clase={clase} src={archivo(t.id, 'foto', sello)} />
                  <span className="ugc-espera-paso vidrio-liquido" aria-hidden="true">
                    {/* La lente: la misma foto, nítida y deformada, encajada con la de detrás. Deformar el fondo borroso no se notaba. */}
                    <span className="vidrio-lente"><img src={archivo(t.id, 'foto', sello)} alt="" /></span>
                    <i /><span>{pausa ? `En pausa · faltan ${pausa.falta}` : t.aviso ?? AVISOS_UGC[t.estado]}</span></span>
                </div>
              </section>
            )}
            <div className="ugc-lado">
            {/* El video que hay, también si el último intento falló o si se está haciendo otro. */}
            {t.hayVideo && (
              <section className="ugc-hoja" aria-label="Lo que salió">
                <dl>
                  {proveedor && <div><dt>Con</dt><dd><Logo de={proveedor.id} nombre={proveedor.nombre} chico />{proveedor.nombre}</dd></div>}
                  <div><dt>Formato</dt><dd>{[t.formato, t.resolucion, estiloDe(t.estilo)?.nombre].filter(Boolean).join(' · ')}</dd></div>
                  {/* El idioma con que salió este video, no el ajuste de ahora (ese es para el siguiente). Uno de antes no lo trae: no se sabe. */}
                  {t.idiomaVideo && <div><dt>Habla en</dt><dd>{idiomaDe(t.idiomaVideo)?.nombre ?? t.idiomaVideo}</dd></div>}
                  {t.segundos !== undefined && <div><dt>Dura</dt><dd>{reloj(t.segundos)}</dd></div>}
                  {t.costo && t.estado === 'listo' && !recoge && <div><dt>Costó</dt><dd>{t.costo}</dd></div>}
                  {t.terminado && <div><dt>Hecho</dt><dd>{new Date(t.terminado).toLocaleString('es', { dateStyle: 'medium', timeStyle: 'short' })}</dd></div>}
                </dl>
                {t.estado !== 'listo' && <p className="muted small">{t.estado === 'error' ? 'El intento nuevo falló: este es el video de antes.' : trabajando ? 'Este es el video de antes; se cambia cuando el nuevo esté entero.' : 'Este es el último video que salió.'}</p>}
                <div className="opcion-fila">
                  <a className="boton" href={archivo(t.id, 'resultado', t.terminado ?? t.creado)} download={`${t.titulo}.mp4`}>Descargar</a>
                  <span className="muted small">Está en tu computadora, en data/modelos-ugc/{t.id}.</span>
                </div>
              </section>
            )}

            {/* Lo que conviene saber y no es un fallo: en cualquier estado. */}
            {t.nota && (
              <div className="ugc-nota" role="status">
                <span>{t.nota}</span>
                {t.hayVideo && !trabajando && t.nota.includes('Devolver la voz') && (
                  <button className="boton" disabled={ocupado} onClick={() => hacer(() => api<TrabajoUgc>('/api/ugc/estudio/voz', { id: t.id }))}>Devolver la voz</button>
                )}
              </div>
            )}

            {trabajando && (
              <section className="ugc-resultado ugc-marcha" aria-live="polite">
                <div className="ugc-marcha-cabeza">
                  {proveedor && <Logo de={proveedor.id} nombre={proveedor.nombre} />}
                  <span>
                    <strong>{pausa ? 'Google Flow pausó la cuenta' : `${t.aviso ?? AVISOS_UGC[t.estado]}…`}</strong>
                    <small>{pausa ? `Reintento automático a las ${pausa.hora}` : `${marca} · ${[t.formato, t.resolucion, estiloDe(t.estilo)?.nombre].filter(Boolean).join(' · ')}`}</small>
                  </span>
                </div>
                {/* En pausa no hay avance que medir: en lugar de la barra, por qué espera y qué se puede hacer. */}
                {pausa
                  ? <div className="ugc-en-pausa"><Icono de="pausa" /><div>
                      <p>Flow indicó actividad inusual. Puedes revisar tu sesión y volver aquí. Pulsa Continuar cuando tu cuenta esté disponible.</p>
                      <div className="ugc-recuperar-acciones">{enlaceCuenta}
                        <button type="button" className="primary" disabled={ocupado} onClick={continuar}>{ocupado ? 'Comprobando…' : 'Continuar'}</button>
                      </div>
                      {error && <p className="bad small" role="alert">{error}</p>}
                    </div></div>
                  : <BarraDeAvance t={t} clase={clase} />}
                {/* Encadenado: el resumen y la pista de clips, con sus cortes (`PistaClips`). */}
                {!!clipsUgc(t, clase ?? 'habla').length && (() => {
                  const tramos = clipsUgc(t, clase ?? 'habla')
                  const hechos = tramos.filter((_, i) => t.clips?.[i]?.listo).length
                  const uniendo = t.estado === 'bajando'
                  return (
                    <>
                      <span className="muted small">
                        {uniendo ? `Uniendo los ${tramos.length} clips en tu computadora.` : `${hechos} de ${tramos.length} clips hechos${porClip ? ` · ${hechos * porClip} de ${tramos.length * porClip} créditos` : ''}.`}
                      </span>
                      <PistaClips t={t} tramos={tramos} />
                    </>
                  )
                })()}
                {/* Un solo clip: los pasos, en su orden: los hechos con su palomita, el de ahora marcado y los que faltan apagados. */}
                {!clipsUgc(t, clase ?? 'habla').length && <ol className="ugc-pasos">
                  {pasosDe(t, proveedor, marca).map((p, i, todos) => {
                    const va = todos.findIndex((x) => x.id === pasoDe(t))
                    const estado = va < 0 || i > va ? 'falta' : i < va ? 'hecho' : 'ahora'
                    return (
                      <li key={p.id} className={estado} aria-current={estado === 'ahora' ? 'step' : undefined}>
                        <span className="ugc-paso-marca" aria-hidden="true">{estado === 'hecho' ? <Icono de="palomita" /> : estado === 'ahora' ? <i /> : i + 1}</span>
                        {p.nombre}
                      </li>
                    )
                  })}
                </ol>}
                {/* Lo que pediste, a la vista mientras sale: el audio adjunto y lo escrito. */}
                {(t.audio || t.guion) && (
                  <div className="ugc-pedido">
                    {t.audio && esReferencia && <span className="ugc-pedido-audio"><Icono de="musica" />{t.audio.nombre} · {String(t.audio.segundos).replace('.', ',')} s</span>}
                    {t.guion && <p>{t.guion}</p>}
                  </div>
                )}
                {puesto > 0 && <span className="muted small">Espera su turno: va el {puesto + 1}.º de la cola.</span>}
                {!t.hayVideo && t.costo && <span className="muted small">{marca} dijo que cuesta {t.costo}.</span>}
                <div className="opcion-fila">
                  <button className="boton" disabled={ocupado || t.aviso === 'Cancelando'} onClick={() => hacer(() => api<TrabajoUgc>('/api/ugc/estudio/cancelar', { id: t.id }))}>
                    {t.pausaHasta ? 'Dejar de esperar' : t.estado === 'cola' ? 'Sacar de la cola' : 'Cancelar'}
                  </button>
                  <span className="muted small">
                    {/* En pausa del proveedor: no hay nada en vuelo, y lo ya hecho de un encadenado se conserva. */}
                    {t.pausaHasta ? 'Este intento no consumió créditos.'
                      : t.estado !== 'cola' ? `Si ${marca} ya lo recibió, puede cobrarlo igual.`
                      : recoge ? `${marca} ya lo recibió: sacarlo de la cola solo deja de esperarlo aquí, y luego se puede recoger sin pagar otra vez.`
                      : 'Todavía no se mandó nada.'} Puedes irte de esta página, pero no cierres Sloth.
                  </span>
                </div>
              </section>
            )}

            {/* Parado: siempre hay con qué generar o reintentar, y se dice qué falta y lo que cuesta. */}
            {!trabajando && (
              <section className="ugc-resultado">
                {t.error && <p className="bad small" role="alert">{t.error}</p>}
                {revisarCuenta && error && <p className="bad small" role="alert">{error}</p>}
                {impide && <p className="muted small">{impide}</p>}
                {!impide && esReferencia && faltaFlow && <p className="muted small">{faltaFlow}</p>}
                {!!aMedias.length && (
                  <div className="opcion-fila">
                    {aMedias.map(([pieza, f]) => (
                      <button key={pieza} className="ugc-subir" disabled={ocupado} onClick={() => hacer(() => subir(t.id, pieza, f), () => soltar(t.id, pieza))}>
                        <Icono de={ADJUNTOS.find((a) => a.pieza === pieza)!.icono} />Subir otra vez {f.name}
                      </button>
                    ))}
                  </div>
                )}
                <div className="opcion-fila">
                  {enlaceCuenta}
                  <button className="boton" disabled={ocupado || !!impide} title={impide}
                    onClick={() => revisarCuenta ? continuar() : (recoge || !t.hayVideo ? hacer(() => generar(t.id)) : setConfirma('otra'))}>
                    {revisarCuenta ? (ocupado ? 'Comprobando…' : 'Continuar') : recoge ? 'Reintentar sin pagar otra vez' : t.hayVideo ? 'Generar otra vez' : t.error ? 'Reintentar' : 'Generar'}
                  </button>
                  {recoge && <button className="ghost" disabled={ocupado || !!impide} onClick={() => setConfirma('cero')}>Empezar de cero</button>}
                  {/* Preguntarlo no gasta, pero sube la foto y la voz: solo cuando se pide. */}
                  {proveedor?.estima && !t.estimado && !impide && !recoge && (
                    <button className="ghost" disabled={ocupado} onClick={() => hacer(() => api<TrabajoUgc>('/api/ugc/estudio/estimar', { id: t.id }))}>Calcular lo que cuesta</button>
                  )}
                </div>
                <p className="muted small ugc-costo">
                  {recoge
                    ? `${marca} ya había recibido este trabajo: reintentar recoge lo que haya hecho, sin mandarlo ni pagarlo de nuevo.`
                    : t.estimado ? `Costará ${t.estimado}.` : proveedor?.cobra ?? 'Generar gasta saldo del proveedor.'}
                  {/* Bajo el video solo va el costo de ese video; el de un intento que no lo cambió se dice aquí. */}
                  {t.costo && !(t.hayVideo && t.estado === 'listo' && !recoge) ? ` El último intento costó ${t.costo}.` : ''}
                </p>
              </section>
            )}

            {/* Lo que pediste, que aquí se puede cambiar mientras no corre: las piezas, los ajustes y el texto. */}
            {!trabajando && (
              <section className="ugc-ajustes" aria-label="Lo que pediste">
                <div className="ugc-barra">
                  {adjuntos.map((a) => (
                    <span key={a.pieza} className="ugc-pieza">
                      <button className="ugc-subir" disabled={ocupado} title={t.piezas[a.pieza]} onClick={() => pedirArchivo(a.pieza)}>
                        <Icono de={a.icono} />{t.piezas[a.pieza] ? `Cambiar ${a.corto.toLowerCase()}` : `Subir ${a.corto.toLowerCase()}`}
                      </button>
                      {t.piezas[a.pieza] && (
                        <button className="ugc-quitar" disabled={ocupado} aria-label={`Quitar ${a.nombre.toLowerCase()} (${t.piezas[a.pieza]})`} title={`Quitar ${t.piezas[a.pieza]}`}
                          onClick={() => hacer(() => api<TrabajoUgc>('/api/ugc/estudio/quitar', { id: t.id, que: a.pieza }))}><Icono de="cerrar" /></button>
                      )}
                    </span>
                  ))}
                  {grabaVoz && <GrabarVoz disabled={ocupado} onAudio={(f) => recibir('voz', f)} onError={setError} />}
                </div>
                <div className="ugc-barra">
                  {modo && (
                    <Picker flotante seguirAncla className="ugc-pildora ugc-pildora-modo" label={`Modo: ${MODOS_UGC.find((m) => m.id === modo)!.nombre}`} etiqueta="Modo: con qué se genera" value={modo} disabled={ocupado}
                      groups={GRUPOS_MODO} onChange={(v) => cambiarModo(v as ModoUgc)} />
                  )}
                  <Picker flotante seguirAncla className="ugc-pildora ugc-pildora-estilo" label={`Estilo: ${estiloDe(t.estilo)?.nombre ?? 'ninguno'}`} etiqueta="Estilo UGC" value={t.estilo ?? ''} disabled={ocupado}
                    groups={opcionesEstilo(proveedor)}
                    onChange={(v) => editarAjustes({ estilo: v as EstiloUgc })} />
                  {!!proveedor?.formatos.length && (
                    <Picker flotante seguirAncla className="ugc-pildora" label={t.formato} etiqueta="Formato" value={t.formato} disabled={ocupado}
                      groups={[{ label: 'Formato', options: proveedor.formatos.map((f) => ({ value: f, label: `${f}${ROTULO_FORMATO[f] ?? ''}` })) }]}
                      onChange={(v) => editarAjustes({ formato: v as FormatoUgc })} />
                  )}
                  {(proveedor?.resoluciones.length ?? 0) > 1 && (
                    <Picker flotante seguirAncla className="ugc-pildora" label={t.resolucion} etiqueta="Detalle" value={t.resolucion} disabled={ocupado}
                      groups={[{ label: 'Detalle', options: proveedor!.resoluciones.map((r) => ({ value: r.valor, label: r.valor, detalle: r.nota })) }]}
                      onChange={(v) => editarAjustes({ resolucion: v as ResolucionUgc })} />
                  )}
                  <Picker flotante seguirAncla className="ugc-pildora ugc-pildora-proveedor" etiqueta="Con qué se genera" value={proveedor?.id ?? ''} disabled={ocupado}
                    label={proveedor ? <><Logo de={proveedor.id} nombre={proveedor.nombre} chico />{proveedor.nombre}</> : 'Elegir proveedor'}
                    groups={gruposProveedores(proveedores, modo)}
                    onChange={(v) => editarAjustes({ proveedor: v })} />
                  {esReferencia && (
                    <Picker flotante seguirAncla className="ugc-pildora" label={`Idioma: ${idiomaDe(t.idioma)?.nombre ?? t.idioma}`} etiqueta="Idioma en que habla" value={t.idioma ?? IDIOMA_UGC_POR_DEFECTO} disabled={ocupado}
                      groups={GRUPOS_IDIOMA}
                      onChange={(v) => { if (v !== (t.idioma ?? IDIOMA_UGC_POR_DEFECTO)) hacer(() => api<TrabajoUgc>('/api/ugc/estudio/editar', { id: t.id, idioma: v })) }} />
                  )}
                  {!!audios.length && esReferencia && (
                    <Picker flotante seguirAncla className="ugc-pildora" label={t.audio ? 'Cambiar audio' : 'Audio Studio'} etiqueta="Adjuntar lo que dice un audio guardado" value={t.audio?.id ?? ''} disabled={ocupado}
                      groups={[{ label: 'Tus audios guardados', options: audios.map((a) => ({ value: a.id, label: a.nombre, detalle: `${String(a.segundos).replace('.', ',')} s` })) }]}
                      onChange={(v) => { const a = audios.find((x) => x.id === v); if (a) usarAudio(a) }} />
                  )}
                  {proveedor?.usaGuion !== false && (!!modelosIA.length || !!t.orquestador) && (
                    <Picker flotante seguirAncla buscar="Buscar modelo…" menuWidth={330} className="ugc-pildora" etiqueta="Quién escribe el prompt" value={t.orquestador ?? ''} disabled={ocupado}
                      label={`Prompt: ${t.orquestador ? modelosIA.find((m) => m.id === t.orquestador)?.label ?? t.orquestador : 'Directo'}`}
                      groups={GRUPOS_PROMPT(modelosIA)}
                      onChange={(v) => { if (v !== (t.orquestador ?? '')) hacer(() => api<TrabajoUgc>('/api/ugc/estudio/editar', { id: t.id, orquestador: v })) }} />
                  )}
                  {proveedor?.usaGuion !== false && EXTRAS && <EXTRAS.BotonPlan models={modelosIA} />}
                </div>
                {/* El audio adjunto: lo que dice va detrás del texto al generar. Es una copia: si el audio se corrigió después, se ofrece ponerla al día. */}
                {t.audio && (
                  <div className="ugc-adjuntos">
                    <span className="ugc-adjunto" title={esReferencia ? 'Lo que dice este audio, con sus pausas, se añade solo al prompt al generar' : `${marca} no usa el audio del Audio Studio: pide una voz de verdad`}>
                      <span className="ugc-adjunto-ico"><Icono de="musica" /></span>
                      <span className="ugc-adjunto-nombre">
                        <strong>{esReferencia ? 'Lo que dice' : 'Audio que no se usa'}</strong>
                        <span>{t.audio.nombre} · {String(t.audio.segundos).replace('.', ',')} s</span>
                      </span>
                      {(() => {
                        const ahora = audios.find((a) => a.id === t.audio!.id)
                        return ahora && promptAudioUgc(ahora) !== t.audio.dice
                          ? <button className="ghost" disabled={ocupado} title="El audio se corrigió en el Audio Studio después de adjuntarlo" onClick={() => usarAudio(ahora)}>Actualizar</button>
                          : null
                      })()}
                      <button className="ghost" disabled={ocupado} aria-label="Quitar el audio" onClick={() => hacer(() => api<TrabajoUgc>('/api/ugc/estudio/editar', { id: t.id, audio: '' }))}>Quitar</button>
                    </span>
                  </div>
                )}
                {esReferencia && enClips(t.audio, t.clips) && <p className="muted small">{enClips(t.audio, t.clips)}</p>}
                {/* En Flow el estilo no lo trae una voz ni un video guía: lo arma el texto, y un modelo lo escribe mejor. */}
                {esReferencia && !t.orquestador && !!modelosIA.length && (
                  <p className="muted small">En modo Flow el estilo se arma solo con tu foto y tu texto. Elige un modelo en «Prompt» y él escribe la escena de {estiloDe(t.estilo)?.nombre ?? 'tu estilo'} por ti.</p>
                )}
                {!!sobran.length && (
                  <p className="muted small ugc-sobran">
                    {marca} no usa {sobran.map((k) => `${ADJUNTOS.find((a) => a.pieza === k)!.nombre.toLowerCase()} (${t.piezas[k]})`).join(' ni ')}: se queda guardado y no se manda.
                    {sobran.map((k) => (
                      <button key={k} className="ghost" disabled={ocupado} onClick={() => hacer(() => api<TrabajoUgc>('/api/ugc/estudio/quitar', { id: t.id, que: k }))}>
                        Quitar {ADJUNTOS.find((a) => a.pieza === k)!.corto.toLowerCase()}
                      </button>
                    ))}
                  </p>
                )}
                {proveedor && !proveedor.usaGuion
                  ? <p className="muted small">{proveedor.nombre} no lee el texto ni el estilo: copia tal cual lo que hace tu video guía.</p>
                  : <textarea className="ugc-guion" rows={3} {...borradorGuion} maxLength={MAX_GUION_UGC} aria-label={esReferencia ? 'La escena y lo que dice' : 'Cómo actúa'}
                      placeholder={esReferencia ? (t.audio ? 'Describe la escena, si quieres: lo que dice ya lo pone el audio adjunto.' : 'Describe la escena y lo que dice.') : 'Describe cómo actúa.'} />}
                {/* Lo que el orquestador escribió para este pedido: es lo que recibió (o recibirá) el proveedor. */}
                {t.promptPreparado && (
                  <details className="ugc-preparado">
                    <summary>Ver el prompt que escribió {modelosIA.find((m) => m.id === t.orquestador)?.label ?? 'el modelo'}</summary>
                    <p>{t.promptPreparado}</p>
                  </details>
                )}
              </section>
            )}

            {/* Con el video ya hecho, el proveedor sale en su hoja: esto sobra. */}
            {proveedor && !trabajando && !t.hayVideo && (
              <p className="ugc-pie muted small">
                {proveedor && <><Logo de={proveedor.id} nombre={proveedor.nombre} />{proveedor.que}</>}
              </p>
            )}
            </div>
            </div>
            {t.hayVideo && <MontajeUgc key={`${t.id}-${t.terminado ?? t.creado}`} video={reproductor}
              id={t.id} titulo={t.titulo} foto={t.piezas.foto ? archivo(t.id, 'foto', sello) : undefined}
              src={archivo(t.id, 'resultado', t.terminado ?? t.creado)} cortes={t.cortesVideo}
              cantidad={Number(/en (\d+) clips/.exec(t.costo ?? '')?.[1]) || 1} />}

          </div>
        )}

      {/* Siempre abajo: describir, adjuntar y enviar. Enviar crea el modelo y lo pone a generar. Va dentro de lo que se
          desplaza, pegada abajo, para que la galería pase por detrás de su vidrio. */}
      {!enAudio && !t && (
        <div className="ugc-compositor">
          {(adjuntos.some((a) => pendientes[a.pieza]) || !!adjuntoAudio) && (
            <div className="ugc-adjuntos">
              {/* El audio del Audio Studio, como un adjunto más: lo que dice va por detrás, no en la caja. */}
              {adjuntoAudio && (
                <span className="ugc-adjunto" title="Lo que dice este audio, con sus pausas, se añade solo al prompt al enviar">
                  <span className="ugc-adjunto-ico"><Icono de="musica" /></span>
                  <span className="ugc-adjunto-nombre">
                    <strong>Lo que dice</strong>
                    <span>{adjuntoAudio.nombre} · {String(adjuntoAudio.segundos).replace('.', ',')} s</span>
                  </span>
                  <button className="ghost" disabled={ocupado} aria-label="Quitar el audio" onClick={() => setAudioPuesto(undefined)}>Quitar</button>
                </span>
              )}
              {adjuntos.filter((a) => pendientes[a.pieza]).map((a) => (
                <span key={a.pieza} className="ugc-adjunto">
                  <span className="ugc-adjunto-ico"><Icono de={a.icono} /></span>
                  <span className="ugc-adjunto-nombre">
                    <strong>{a.nombre}</strong>
                    <span>{pendientes[a.pieza]!.name}</span>
                  </span>
                  <button className="ghost" disabled={ocupado} aria-label={`Quitar ${a.nombre.toLowerCase()}`}
                    onClick={() => setPendientes(({ [a.pieza]: _fuera, ...resto }) => resto)}>Quitar</button>
                </span>
              ))}
            </div>
          )}

          <textarea rows={2} disabled={ocupado} value={dictado.visible} readOnly={dictado.activo} maxLength={MAX_GUION_UGC}
            aria-label="Describe el modelo que quieres crear"
            placeholder={!proveedor || proveedor.usaGuion
              ? esReferencia
                ? adjuntoAudio
                  ? 'Describe la escena, si quieres: lo que dice ya lo pone el audio adjunto.'
                  : '¿Qué modelo quieres crear? Describe la escena y lo que dice, en una frase: sale un clip corto.'
                : clase === 'movimiento'
                  ? '¿Qué modelo quieres crear? Describe la escena; el movimiento lo pone tu video guía.'
                  : '¿Qué modelo quieres crear? Describe cómo actúa mientras habla.'
              : `${proveedor.nombre} copia tal cual tu video guía: lo que escribas solo le da nombre al modelo.`}
            onChange={(e) => setGuion(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) (e.preventDefault(), mandar()) }} />

          <div className="ugc-barra">
            {adjuntos.map((a) => (
              <button key={a.pieza} className="ugc-subir" disabled={ocupado} onClick={() => pedirArchivo(a.pieza)}>
                <Icono de={a.icono} />{pendientes[a.pieza] ? `Cambiar ${a.corto.toLowerCase()}` : `Subir ${a.corto.toLowerCase()}`}
              </button>
            ))}
            {grabaVoz && <GrabarVoz disabled={ocupado} onAudio={(f) => recibir('voz', f)} onError={setError} />}
            {!!proveedor?.formatos.length && (
              <Picker className="ugc-pildora" label={nuevo.formato} etiqueta="Formato" value={nuevo.formato} disabled={ocupado}
                groups={[{ label: 'Formato', options: proveedor.formatos.map((f) => ({ value: f, label: `${f}${ROTULO_FORMATO[f] ?? ''}` })) }]}
                onChange={(v) => cambiar({ formato: v as FormatoUgc })} />
            )}
            {modo && (
              <Picker className="ugc-pildora ugc-pildora-modo" label={`Modo: ${MODOS_UGC.find((m) => m.id === modo)!.nombre}`} etiqueta="Modo: con qué se genera" value={modo} disabled={ocupado}
                groups={GRUPOS_MODO} onChange={(v) => cambiarModo(v as ModoUgc)} />
            )}
            <Picker className="ugc-pildora ugc-pildora-estilo" label={`Estilo: ${estiloDe(nuevo.estilo)?.nombre ?? 'ninguno'}`} etiqueta="Estilo UGC" value={nuevo.estilo ?? ''} disabled={ocupado}
              groups={opcionesEstilo(proveedor)}
              onChange={(v) => cambiar({ estilo: v as EstiloUgc })} />
            {(proveedor?.resoluciones.length ?? 0) > 1 && (
              <Picker className="ugc-pildora" label={nuevo.resolucion} etiqueta="Detalle" value={nuevo.resolucion} disabled={ocupado}
                groups={[{ label: 'Detalle', options: proveedor!.resoluciones.map((r) => ({ value: r.valor, label: r.valor, detalle: r.nota })) }]}
                onChange={(v) => cambiar({ resolucion: v as ResolucionUgc })} />
            )}
            {!!proveedor && (
              <Picker className="ugc-pildora ugc-pildora-proveedor" label={<><Logo de={proveedor.id} nombre={proveedor.nombre} chico />{proveedor.nombre}</>} etiqueta="Con qué se genera" value={proveedor.id} disabled={ocupado}
                groups={gruposProveedores(proveedores, modo)}
                onChange={(v) => cambiar({ proveedor: v })} />
            )}
            {/* En qué idioma habla. Solo con Google Flow, que hace la voz: sin decirlo tiende al inglés. */}
            {esReferencia && (
              <Picker className="ugc-pildora" label={`Idioma: ${idiomaDe(idioma)?.nombre ?? idioma}`} etiqueta="Idioma en que habla" value={idioma} disabled={ocupado}
                groups={GRUPOS_IDIOMA} onChange={(v) => setIdioma(v as IdiomaUgc)} />
            )}
            {/* Un audio guardado en el Audio Studio, como adjunto. Solo con Google Flow: los demás piden una voz de verdad. */}
            {!!audios.length && esReferencia && (
              <Picker className="ugc-pildora" label={adjuntoAudio ? 'Cambiar audio' : 'Audio Studio'} etiqueta="Adjuntar lo que dice un audio guardado" value={adjuntoAudio?.id ?? ''} disabled={ocupado}
                groups={[{ label: 'Tus audios guardados', options: audios.map((a) => ({ value: a.id, label: a.nombre, detalle: `${String(a.segundos).replace('.', ',')} s` })) }]}
                onChange={(v) => { const a = audios.find((x) => x.id === v); if (a) usarAudio(a) }} />
            )}
            {/* Quién escribe el prompt, como en Imágenes: «Directo» manda lo tuyo tal cual; un modelo lo junta todo al enviar. */}
            {!!modelosIA.length && proveedor?.usaGuion !== false && (
              <Picker buscar="Buscar modelo…" menuWidth={330} className="ugc-pildora" label={`Prompt: ${modeloPrompt?.label ?? 'Directo'}`} etiqueta={esReferencia ? 'Quién escribe el prompt: en Flow, un modelo arma el estilo con tu foto y tu texto' : 'Quién escribe el prompt'} value={modeloPrompt?.id ?? ''} disabled={ocupado}
                groups={GRUPOS_PROMPT(modelosIA)} onChange={setOrquestador} />
            )}
            {proveedor?.usaGuion !== false && EXTRAS && <EXTRAS.BotonPlan models={modelosIA} />}
            {/* Dictado y enviar van juntos a la derecha: si las píldoras ocupan la fila, se pasan las píldoras, no el botón. */}
            <div className="ugc-acciones">
              {!ocupado && <Dictado {...dictado.eventos} />}
              <button className="ugc-enviar" disabled={ocupado || dictado.activo || !!falta || !estudio} title={falta ?? 'Crear y generar'} aria-label="Crear y generar" onClick={mandar}>
                <Icono de="flechaArriba" />
              </button>
            </div>
          </div>

          {/* Qué falta; y si no falta nada, lo que gasta enviar. */}
          <p className="muted small ugc-falta" aria-live="polite">
            {falta
              ?? (enClips(adjuntoAudio) || (esReferencia && guion.trim().length > 240 ? 'Es mucho texto para un clip corto: puede quedarse a medias. ' : ''))
                + (proveedor?.usaGuion && modeloPrompt ? `${modeloPrompt.label} escribe el prompt antes de mandarlo. ` : '')
                // Con varios clips el gasto ya va dicho arriba, entero: el «por video» del proveedor confundiría.
                + (proveedor ? `Al enviar se genera con ${proveedor.nombre}.${proveedor.cobra && !(enClips(adjuntoAudio) && porClip) ? ` ${proveedor.cobra}` : ''}` : '')}
          </p>
        </div>
      )}
      </div>

      {/* Lo que no se deshace o cuesta dinero se confirma aquí, diciendo qué se pierde o qué se paga. */}
      {t && confirma === 'borrar' && (
        <Confirm title={`¿Borrar «${t.titulo}»?`} action="Borrar" danger enfocarCancelar
          onConfirm={() => api('/api/ugc/estudio/borrar', { id: t.id }).then(() => { abrir(); return tras() })}
          onClose={() => setConfirma(undefined)}>
          <p>
            Se borra{t.hayVideo ? ' el video ya generado y' : ''} todo lo que subiste a este modelo (data/modelos-ugc/{t.id}). No se puede deshacer.
            {t.remoto ? ` Lo que ${marca} tenga hecho de él ya no se podrá recoger.` : ''}
          </p>
        </Confirm>
      )}
      {t && (confirma === 'otra' || confirma === 'cero') && (
        <Confirm title={confirma === 'cero' ? '¿Empezar de cero?' : '¿Generar otra vez?'} action={confirma === 'cero' ? 'Empezar de cero' : 'Generar'} enfocarCancelar
          onConfirm={() => generar(t.id, confirma === 'cero').then(() => tras())}
          onClose={() => setConfirma(undefined)}>
          <p>
            {confirma === 'cero'
              ? `${marca} ya había recibido este trabajo. Empezar de cero lo manda de nuevo y se paga otra vez; «Reintentar» recoge lo que ya hizo sin pagar.`
              : `Se manda de nuevo a ${marca} y vuelve a costar.`}
            {t.estimado ? ` Costará ${t.estimado}.` : proveedor?.cobra ? ` ${proveedor.cobra}` : ''}
            {t.hayVideo ? ' El video de ahora se conserva hasta que el nuevo esté entero; entonces lo reemplaza.' : ''}
          </p>
        </Confirm>
      )}
    </div>
  )
}

/** Los proveedores, agrupados por lo que hacen, para su desplegable. */
function gruposProveedores(proveedores: ProveedorEstudioUgc[], modo?: ModoUgc) {
  const de = (clase: ProveedorEstudioUgc['clase']) => proveedores.filter((p) => p.clase === clase && (!modo || modoUgc(p) === modo)).map((p) => ({ value: p.id, label: p.nombre, logo: p.id }))
  return [
    { label: 'Hace hablar a la foto', options: de('habla') },
    { label: 'Copia el movimiento de un video', options: de('movimiento') },
    { label: 'Tu foto como modelo (modo Flow)', options: de('referencia') }
  ].filter((g) => g.options.length)
}
