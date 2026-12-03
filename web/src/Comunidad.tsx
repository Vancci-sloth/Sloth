import { type CSSProperties, type DragEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { AdjuntoComunidad, Autor, AvisoComunidad, CategoriaComunidad, ComentarioComunidad, Comunidad3D, FeedComunidad, Modelo3DComunidad, OrdenComunidad, PublicacionComunidad, RoadmapComunidad } from '../../shared/types'
import { api, ErrorApi } from './api'
import { abiertaGuardada, BORRADA, buscarAqui, conocidas, consulta as consultaDe, guardado, guardar as guardarVista, guardarAbierta, indiceListo, olvidar, olvidarTodo, palabrasDe, pedir, pedirIndice, pedirPublicacion, precargarPublicacion, precargarVista, recordar, ultimoFeed } from './comunidadDatos'
import { Confirm } from './Confirm'
import { Ampliada, Escribir, type Escrito, subirImagen } from './Escribir'
import { TarjetasEnlaces } from './Enlaces'
import { abrirBorrador, abrirHilo, CompartirTuyo, type Instalado, TrasInstalar } from './Estilos'
import { LINK } from './etiquetas'
import { Unirse } from './Licencia'
import { Icono as IconoBase, type NombreIcono, trazosDe } from './Iconos'
import { CampoAscii } from './CampoAscii'
import { Liberar } from './Liberar'
import { Fondo } from './Fondo'
import { VerEvidencia } from './Evidencia'
import { GuiaVista } from './Guia'
import { ApoyarParaInstalar, Tienda } from './Tienda'
import { Desplegable } from './Desplegable'
import { Rifa } from './Rifa'
import { VisorGlb } from './VisorGlb'
import './Comunidad.css'

/**
 * «Comunidad»: lo que la gente hace con Sloth y cómo lo hace, como la comunidad de Skool y en la paleta de Sloth. Arriba
 * se escribe; luego, las secciones y el feed: lo fijado y después lo que tuvo actividad más reciente (un comentario la
 * sube), o lo último publicado y, para el creador, lo que aún no contesta (`ORDENES`). Cada publicación se abre en grande, con sus comentarios. A la derecha, la comunidad con sus números y tu perfil.
 * Vive en el Worker del cobro (`licencias/src/comunidad.ts`), por `server/comunidad.ts`, y se vuelve a pedir cada minuto
 * mientras se ve. Quién comentó algo que aún no abres lo recuerda esta computadora (`comunidad:vistas`).
 *
 * Mejoras es lo que la gente quiere que Sloth haga mejor: el creador dice cómo va cada una, y todos lo ven. Arriba, solo
 * él ve la versión que aún es de quien apoya y la libera para todos en un live (`Liberar.tsx`).
 * «Compartir» de un video de «Mis videos» abre el compositor en Lo que hice con ese video (`compartirVideo`).
 *
 * En Estilos, cada publicación trae un estilo que se instala con un clic. Se publica con «Compartir» de uno tuyo, en un
 * solo paso (`CompartirEstilo` en `Estilos.tsx`), que aquí abre «Compartir un estilo tuyo» o elegir Estilos al escribir.
 * Nadie más lo ve hasta que el creador lo aprueba («En revisión»); antes lo revisa: «Revisar» lo abre en una carpeta y le
 * pide a «Nuevo estilo» que lo lea. O lo pre-aprueba (ADR 0024): «Pre-aprobar» lo instala como card suya para hacerle la
 * prueba y arreglarlo, y al compartirlo desde ahí todos lo ven como «Pre-aprobado por Sloth»; su autor lo deja así
 * («Así está bien», en `ParaInstalar`) o manda su versión.
 *
 * Todo sale al instante de lo que ya se pidió (`comunidadDatos.ts`) y se pone al día por detrás: la comunidad al abrirla,
 * cada sección (se adelanta al pasar por su pestaña), una publicación con sus comentarios (al detenerte en ella) y la
 * página siguiente, que entra sola al bajar. Lo que se adelanta es poco y una vez por sesión: D1 tiene tope. El buscador de arriba (`/`) busca mientras escribes en lo que ya se tiene y
 * en el Worker (`/comunidad/buscar`). Con el teclado, j y k van de una publicación a otra (el cursor empieza en la
 * primera, como en Gmail), Enter u o la abre y Esc la cierra.
 *
 * Los comentarios llevan imágenes, como el chat (se pegan, se sueltan o se eligen), se responden (un nivel) y se les da
 * me gusta. Lo de los demás se reporta, y lo reportado por 3 deja de
 * verse hasta que el creador lo revise. La campana junta tus avisos: te comentaron, te respondieron, te dieron me gusta,
 * cambió tu mejora o hay un anuncio; los que no has leído salen también junto a «Comunidad», en la barra lateral. Un
 * anuncio, además, llega como notificación (`avisarAnuncio`).
 */

export const SECCIONES: { id: CategoriaComunidad; nombre: string; icono: NombreIcono; escribe: string }[] = [
  { id: 'general', nombre: 'General', icono: 'hilo', escribe: 'Preséntate, platica o comparte lo que quieras.' },
  { id: 'hice', nombre: 'Lo que hice', icono: 'video', escribe: 'Cuenta cómo lo hiciste: el estilo, lo que le pediste a Sloth, lo que aprendiste.' },
  { id: 'ayuda', nombre: 'Ayuda', icono: 'pregunta', escribe: '¿Qué no te sale? Cuéntalo y, si puedes, pega una captura.' },
  { id: 'mejoras', nombre: 'Mejoras', icono: 'flechaArriba', escribe: '¿Qué le falta a Sloth o qué debería hacer mejor?' },
  { id: 'estilos', nombre: 'Estilos', icono: 'claqueta', escribe: 'Qué hace tu estilo.' },
  // Se publica desde «Modelos 3D», con «Compartir» en la ficha del modelo (`Modelos3DComunidad.tsx`).
  { id: 'modelos', nombre: 'Modelos 3D', icono: 'cubo', escribe: 'Qué es tu modelo y qué puede hacer.' },
  { id: 'anuncios', nombre: 'Anuncios', icono: 'megafono', escribe: '¿Qué hay de nuevo en Sloth?' },
]
const seccionDe = (id: CategoriaComunidad) => SECCIONES.find((s) => s.id === id) ?? SECCIONES[0]
/** Cómo se ordena el feed. «Sin contestar» es del creador: donde la última palabra no es suya. */
const ORDENES: { id: OrdenComunidad; nombre: string; icono: NombreIcono }[] = [
  { id: 'actividad', nombre: 'Actividad reciente', icono: 'hilo' },
  { id: 'recientes', nombre: 'Más recientes', icono: 'calendario' },
  { id: 'sin-contestar', nombre: 'Sin contestar', icono: 'responder' },
]

type Yo = FeedComunidad['yo']

const COMPARTIR = 'comunidad:compartir'
const ABRIR = 'comunidad:abrir'
const VISTAS = 'comunidad:vistas'
const ORDEN = 'comunidad:orden'

/** Lleva a la comunidad con uno de «Mis videos» listo para publicarlo en Lo que hice. */
export function compartirVideo(v: { ruta: string; titulo: string; src: string }) {
  sessionStorage.setItem(COMPARTIR, JSON.stringify(v))
  location.hash = '/comunidad'
  dispatchEvent(new Event(COMPARTIR))
}
/** Lleva a la comunidad con una publicación abierta. */
export function abrirPublicacion(id: string) {
  sessionStorage.setItem(ABRIR, id)
  location.hash = '/comunidad'
  dispatchEvent(new Event(ABRIR))
}
/** Lleva a la sección Estilos, la tienda: desde un estilo que se cerró al acabarse el apoyo (`SinApoyo.tsx`). */
export function abrirTienda() {
  localStorage.setItem('comunidad:seccion', 'estilos')
  location.hash = '/comunidad'
}
/** Lleva a la sección Modelos 3D, por actividad: «Sin contestar» escondería los que acabas de compartir. */
export function abrirModelos3D() {
  localStorage.setItem('comunidad:seccion', 'modelos')
  if (localStorage.getItem(ORDEN) === 'sin-contestar') localStorage.setItem(ORDEN, 'actividad')
  location.hash = '/comunidad'
}

const Icono = ({ de }: { de: NombreIcono }) => <IconoBase de={de} className="com-ico" />

/** «hace 5 min», «hace 3 h», «hace 2 d» y luego la fecha. */
export function hace(iso: string) {
  const ms = Date.parse(iso)
  const min = Math.floor((Date.now() - ms) / 60_000)
  if (min < 1) return 'ahora'
  if (min < 60) return `hace ${min} min`
  if (min < 24 * 60) return `hace ${Math.floor(min / 60)} h`
  if (min < 7 * 24 * 60) return `hace ${Math.floor(min / 60 / 24)} d`
  const d = new Date(ms)
  return d.toLocaleDateString('es', { day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })
}
const fechaLarga = (iso: string) => new Date(iso).toLocaleString('es', { dateStyle: 'full', timeStyle: 'short' })

function leerVistas(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(VISTAS) ?? '{}')
  } catch {
    return {}
  }
}

export function Comunidad() {
  const [seccion, setSeccion] = useState<CategoriaComunidad | ''>(() => {
    const guardada = localStorage.getItem('comunidad:seccion')
    return SECCIONES.some((s) => s.id === guardada) ? (guardada as CategoriaComunidad) : ''
  })
  const [orden, setOrden] = useState<OrdenComunidad>(() => {
    const guardado = localStorage.getItem(ORDEN)
    return ORDENES.some((o) => o.id === guardado) ? (guardado as OrdenComunidad) : 'actividad'
  })
  // Lo que ya se tenía de esta vista sale de inmediato; `cargar` lo pone al día. Quién eres, tus avisos y el roadmap, de
  // lo último que llegó en esta sesión.
  const [feed, setFeed] = useState<FeedComunidad | null>(ultimoFeed)
  const [lista, setLista] = useState<PublicacionComunidad[] | null>(() => guardado({ seccion, orden })?.lista ?? null)
  const [mas, setMas] = useState(() => guardado({ seccion, orden })?.mas ?? false)
  const [cargandoMas, setCargandoMas] = useState(false)
  // Si falló la página siguiente, no se vuelve a pedir sola: espera a «Reintentar».
  const [falloMas, setFalloMas] = useState(false)
  const [error, setError] = useState('')
  // La app que se vende sin cuenta gratis todavía (401): la crea aquí.
  const [sinCuenta, setSinCuenta] = useState(false)
  const [abierta, setAbierta] = useState<string | null>(null)
  // La tienda de estilos se vuelve a pedir al cerrar una publicación: sus me gusta y su estado pudieron cambiar.
  const [tiendaVersion, setTiendaVersion] = useState(0)
  // Donde la tienda pone su visor: a la derecha, en el sitio de la tarjeta de la comunidad.
  const [sitioVisor, setSitioVisor] = useState<HTMLDivElement | null>(null)
  // El compositor abierto: en qué sección y, si llega de «Mis videos», con qué. `clave` lo vuelve a armar.
  const [escribiendo, setEscribiendo] = useState<{
    seccion: CategoriaComunidad
    titulo?: string
    video?: { subida: Promise<AdjuntoComunidad>; poster?: string }
    clave: number
  } | null>(null)
  // Tu perfil: al tocarlo o, sin nombre, antes de publicar, comentar o dar me gusta (`luego`).
  const [perfil, setPerfil] = useState<{ luego?: () => void } | null>(null)
  const [nueva, setNueva] = useState<string | null>(null)
  // «Compartir un estilo tuyo» (`CompartirTuyo`).
  const [compartiendo, setCompartiendo] = useState(false)
  // Desde la tienda: «Completarlo», de un estilo tuyo al que le falta algo.
  useEffect(() => {
    const abrir = () => setCompartiendo(true)
    addEventListener('sloth-compartir-tuyo', abrir)
    return () => removeEventListener('sloth-compartir-tuyo', abrir)
  }, [])
  const [arrastrando, setArrastrando] = useState(false)
  const [vistas, setVistas] = useState(leerVistas)
  const [, setReloj] = useState(0)
  const subirAlCompositor = useRef<((archivos: File[]) => void) | null>(null)
  // La respuesta de una sección vieja que llega tarde no pisa la nueva.
  const pedido = useRef(0)
  const ahora = useRef({ lista, mas })
  ahora.current = { lista, mas }

  const yo = feed?.yo
  // Solo por actividad van las fijadas arriba; las páginas siguen por la fecha de su orden.
  const conFijadas = orden === 'actividad'
  const fechaDe = (p: PublicacionComunidad) => (orden === 'recientes' ? p.creada : p.actividad)
  const ultimaDe = (l: PublicacionComunidad[]) => l.filter((p) => !conFijadas || !p.fijada).at(-1)
  const consulta = (extra: Record<string, string> = {}) => consultaDe({ seccion, orden }, extra)
  // La página siguiente, pedida antes de que llegues al final: al bajar, entra sin esperar.
  const siguiente = useRef<{ antes: string; pagina: Promise<FeedComunidad> } | null>(null)
  // Cambia con cada vista: lo que llega tarde de otra (una página siguiente) no se mezcla.
  const vistaN = useRef(0)
  // La vista que ya se puso al día con el Worker: hasta entonces no se adelanta su página siguiente (sería de la copia vieja).
  const alDia = useRef('')

  /** Pide la primera página de esta vista. `fresco`: tras escribir algo, sin reusar un pedido que ya iba. */
  async function cargar(fresco = false) {
    const n = ++pedido.current
    const v = { seccion, orden }
    try {
      const f = await pedir(v, fresco)
      if (n !== pedido.current) return
      setFeed(f)
      setError('')
      setSinCuenta(false)
      // Con la red de vuelta, la página siguiente se vuelve a pedir sola. En «Sin contestar», la ya pedida puede traer lo
      // que acabas de contestar: se pide otra.
      setFalloMas(false)
      if (orden === 'sin-contestar') siguiente.current = null
      alDia.current = `${seccion}|${orden}`
      // Al volver a pedir, lo de las páginas siguientes se queda, si aún va después de la primera. En «Sin contestar»
      // no: lo que ya contestaste se va.
      const l = ahora.current.lista
      const ids = new Set(f.publicaciones.map((p) => p.id))
      const ultima = ultimaDe(f.publicaciones)
      const resto = l && f.mas && ultima && orden !== 'sin-contestar' ? l.filter((p) => !ids.has(p.id) && (!conFijadas || !p.fijada) && fechaDe(p) < fechaDe(ultima)) : []
      const nueva = [...f.publicaciones, ...resto]
      const conMas = resto.length ? ahora.current.mas : f.mas
      setLista(nueva)
      setMas(conMas)
    } catch (e) {
      if (n !== pedido.current) return
      const sin = e instanceof ErrorApi && e.status === 401
      setSinCuenta(sin)
      // Sin cuenta, lo guardado de otra vez no se enseña, ni ahora ni la próxima.
      if (sin) (setLista(null), olvidarTodo())
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  /** Pide (o toma la ya pedida) la página que sigue a lo que hay. */
  function paginaSiguiente(l: PublicacionComunidad[]) {
    const ultima = ultimaDe(l)
    if (!ultima) return null
    const antes = fechaDe(ultima)
    if (siguiente.current?.antes !== antes) {
      const pagina = api<FeedComunidad>(`/api/comunidad?${consulta({ antes })}`)
      pagina.catch(() => {})
      siguiente.current = { antes, pagina }
    }
    return siguiente.current.pagina
  }

  async function verMas() {
    if (!lista || !mas || cargandoMas || falloMas) return
    const pagina = paginaSiguiente(lista)
    if (!pagina) return
    const n = vistaN.current
    setCargandoMas(true)
    try {
      const f = await pagina
      if (n !== vistaN.current) return
      setLista((l) => (l ? [...l, ...f.publicaciones.filter((p) => !l.some((x) => x.id === p.id))] : l))
      setMas(f.mas)
    } catch (e) {
      if (n !== vistaN.current) return
      siguiente.current = null
      setFalloMas(true)
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      if (n === vistaN.current) setCargandoMas(false)
    }
  }

  // Una sección se adelanta si te detienes 120 ms en su pestaña (pasar de largo por la barra no pide nada).
  const esperaVista = useRef<ReturnType<typeof setTimeout>>(undefined)
  const adelantarVista = (s: CategoriaComunidad | '') => (clearTimeout(esperaVista.current), (esperaVista.current = setTimeout(() => precargarVista({ seccion: s, orden }), 120)))
  const soltarVista = () => clearTimeout(esperaVista.current)
  useEffect(() => () => clearTimeout(esperaVista.current), [])

  /** Cambia de sección o de orden: lo que ya se tenía de allá sale de inmediato, y se pone al día. */
  function irA(s: CategoriaComunidad | '', o: OrdenComunidad = orden) {
    if (s === seccion && o === orden) return
    const g = guardado({ seccion: s, orden: o })
    vistaN.current++
    siguiente.current = null
    cursor.current = 0
    setCargandoMas(false)
    setFalloMas(false)
    setLista(g?.lista ?? null)
    setMas(g?.mas ?? false)
    setSeccion(s)
    setOrden(o)
  }

  // Al abrir, al cambiar de sección y cada minuto mientras se ve; también cuando algo se publica desde un hilo.
  useEffect(() => {
    void cargar()
    localStorage.setItem('comunidad:seccion', seccion)
    localStorage.setItem(ORDEN, orden)
  }, [seccion, orden])
  // La página que sigue, en cuanto se ve la anterior; y lo que se ve (con tus me gusta y comentarios) queda guardado para
  // volver a esta vista sin esperar.
  useEffect(() => {
    if (lista?.length && mas && alDia.current === `${seccion}|${orden}`) paginaSiguiente(lista)
    if (lista && !sinCuenta) guardarVista({ seccion, orden }, { lista, mas })
    if (feed) recordar(feed)
  }, [feed, lista, mas, sinCuenta])
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && void cargar(), 60_000)
    const reloj = setInterval(() => setReloj((n) => n + 1), 60_000)
    const oir = () => void cargar(true)
    addEventListener('sloth-comunidad', oir)
    return () => (clearInterval(t), clearInterval(reloj), removeEventListener('sloth-comunidad', oir))
  }, [seccion, orden])

  // Lo que llega de fuera: un video para compartir o una publicación para abrir.
  useEffect(() => {
    const compartido = () => {
      const v = sessionStorage.getItem(COMPARTIR)
      if (!v) return
      sessionStorage.removeItem(COMPARTIR)
      const { ruta, titulo, src } = JSON.parse(v) as { ruta: string; titulo: string; src: string }
      setEscribiendo({ seccion: 'hice', titulo, video: { subida: api<AdjuntoComunidad>('/api/comunidad/video', { ruta }), poster: `${src}&cuadro` }, clave: Date.now() })
    }
    const abrir = () => {
      const id = sessionStorage.getItem(ABRIR)
      if (!id) return
      sessionStorage.removeItem(ABRIR)
      setAbierta(id)
    }
    compartido()
    abrir()
    addEventListener(COMPARTIR, compartido)
    addEventListener(ABRIR, abrir)
    return () => (removeEventListener(COMPARTIR, compartido), removeEventListener(ABRIR, abrir))
  }, [])

  /** Sin nombre no se publica ni se comenta: primero se pide. */
  function conNombre(accion: () => void) {
    if (yo && !yo.nombre) setPerfil({ luego: accion })
    else accion()
  }

  function abrirCompositor(s: CategoriaComunidad = seccion && seccion !== 'anuncios' ? seccion : 'general', titulo?: string) {
    if (s === 'estilos') return setCompartiendo(true)
    if (s === 'modelos') return void (location.hash = '/modelos-3d')
    conNombre(() => setEscribiendo({ seccion: s, titulo, clave: Date.now() }))
  }

  async function publicar(e: Escrito, s: CategoriaComunidad) {
    const p = await api<PublicacionComunidad>('/api/comunidad/publicar', { categoria: s, ...e })
    setEscribiendo(null)
    olvidar({ seccion, orden })
    setFeed((f) => f && { ...f, yo: { ...f.yo, publicaciones: f.yo.publicaciones + 1 } })
    // Entra después de lo fijado, si es de la sección que ves; si no, cambia a la suya.
    if (seccion && seccion !== s) return irA(s), setNueva(p.id)
    // En «Sin contestar» no entra: la última palabra es tuya.
    if (orden === 'sin-contestar') return
    setLista((l) => {
      const fijadas = conFijadas ? (l ?? []).filter((x) => x.fijada) : []
      return [...fijadas, p, ...(l ?? []).filter((x) => !fijadas.includes(x))]
    })
    setNueva(p.id)
  }

  const actualizar = (p: PublicacionComunidad) => setLista((l) => l?.map((x) => (x.id === p.id ? p : x)) ?? l)

  async function megusta(p: PublicacionComunidad): Promise<PublicacionComunidad> {
    const antes = p
    const optimista = { ...p, megusta: !p.megusta, likes: p.likes + (p.megusta ? -1 : 1) }
    actualizar(optimista)
    try {
      const r = await api<{ likes: number; megusta: boolean }>(`/api/comunidad/p/${p.id}/megusta`, {})
      const listo = { ...optimista, ...r }
      actualizar(listo)
      return listo
    } catch (e) {
      actualizar(antes)
      setError(e instanceof Error ? e.message : String(e))
      return antes
    }
  }

  function visto(id: string) {
    setVistas((v) => {
      const nuevas = Object.fromEntries([...Object.entries({ ...v, [id]: new Date().toISOString() })].sort((a, b) => b[1].localeCompare(a[1])).slice(0, 400))
      localStorage.setItem(VISTAS, JSON.stringify(nuevas))
      return nuevas
    })
  }

  // Soltar una captura en cualquier parte la lleva al compositor (y lo abre).
  const sirve = (e: DragEvent) => e.dataTransfer.types.includes('Files') && !abierta && !perfil
  const soltar = {
    onDragOver: (e: DragEvent) => {
      if (!sirve(e)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      setArrastrando(true)
      if (!escribiendo && yo?.nombre) abrirCompositor()
    },
    onDragLeave: (e: DragEvent) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setArrastrando(false),
    onDrop: (e: DragEvent) => {
      setArrastrando(false)
      if (e.isDefaultPrevented() || !sirve(e)) return
      e.preventDefault()
      subirAlCompositor.current?.([...e.dataTransfer.files])
    },
  }

  // El teclado: j y k mueven el cursor por el feed (empieza en la primera, como en Gmail) y Enter u o abre la del cursor.
  const cursor = useRef(0)
  const raiz = useRef<HTMLDivElement>(null)
  const fin = useRef<HTMLDivElement>(null)
  const ocupada = !!(abierta || perfil || escribiendo || compartiendo)
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      // Con cualquier diálogo abierto (de aquí o de Sloth: confirmar, la rifa, los avisos), las teclas son suyas.
      if (ocupada || e.ctrlKey || e.metaKey || e.altKey || escribeEn(e.target) || !lista?.length || hayDialogo()) return
      const botones = [...(raiz.current?.querySelectorAll<HTMLButtonElement>('.com-feed .com-post-abrir') ?? [])]
      if (e.key === 'j' || e.key === 'k') {
        e.preventDefault()
        cursor.current = Math.max(0, Math.min(botones.length - 1, cursor.current + (e.key === 'j' ? 1 : -1)))
        const b = botones[cursor.current]
        b?.focus({ preventScroll: true })
        b?.closest('.com-post')?.scrollIntoView({ block: 'nearest' })
        const p = lista[cursor.current]
        if (p && !e.repeat) precargarPublicacion(p.id)
        if (cursor.current >= botones.length - 3) void verMas()
      } else if (
        (e.key === 'o' && (e.target === document.body || (e.target instanceof HTMLElement && !!e.target.closest('.com-feed')))) ||
        // Enter en un botón ya lo pulsa él.
        (e.key === 'Enter' && (e.target === document.body || (e.target instanceof HTMLElement && !!e.target.closest('.com-feed') && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement))))
      ) {
        const p = lista[cursor.current]
        if (p) (e.preventDefault(), setAbierta(p.id))
      }
    }
    addEventListener('keydown', tecla)
    return () => removeEventListener('keydown', tecla)
  })
  // Al bajar, la página siguiente (ya pedida) entra antes de que llegues al final. Si falló, espera a «Reintentar».
  const verMasAhora = useRef(verMas)
  verMasAhora.current = verMas
  useEffect(() => {
    const el = fin.current
    if (!el || !mas || falloMas) return
    const o = new IntersectionObserver((e) => e[0]?.isIntersecting && void verMasAhora.current(), { root: raiz.current, rootMargin: '0px 0px 1200px 0px' })
    o.observe(el)
    return () => o.disconnect()
  }, [mas, falloMas, lista?.length, seccion, orden])

  const caras = [...new Map((lista ?? []).flatMap((p) => [p.autor, ...p.comentaron]).filter((a) => a.nombre).map((a) => [a.id, a])).values()].slice(0, 8)
  const escribe = escribiendo && seccionDe(escribiendo.seccion)

  return (
    <div className="com fondo-ramas" ref={raiz} {...soltar}>
      <CampoAscii variante="ramas" />
      <div className="com-rejilla">
        <main className="com-centro">
          <header className="com-cabeza">
            <div>
              <div className="com-antetitulo">Sloth</div>
              <h1>Comunidad</h1>
            </div>
            {feed && <Buscador onAbrir={setAbierta} />}
            {feed && <Avisos sinLeer={feed.avisos} onAbrir={setAbierta} onLeidos={() => setFeed((f) => f && { ...f, avisos: 0 })} />}
          </header>

          {feed && <Rifa creador={!!yo?.creador} conNombre={conNombre} />}

          {feed && <Fondo onEstilos={seccion === 'estilos' ? undefined : () => irA('estilos')} />}

          {yo?.creador && <Liberar onAnunciar={(v) => abrirCompositor('anuncios', `Sloth ${v} ya es para todos`)} />}

          {escribiendo && escribe ? (
            <div className="com-nueva">
              <div className="com-nueva-cabeza">
                <Cara autor={yo} />
                <span>
                  <strong>{yo?.nombre || 'Tú'}</strong> publica en <span className="com-nueva-seccion">{escribe.nombre}</span>
                </span>
              </div>
              <Escribir
                key={escribiendo.clave}
                conTitulo
                conVideo
                ayuda={escribiendo.seccion === 'mejoras' || escribiendo.seccion === 'ayuda'}
                inicial={{ titulo: escribiendo.titulo }}
                videoCompartido={escribiendo.video}
                placeholder={escribe.escribe}
                accion="Publicar"
                autoFocus
                subir={subirAlCompositor}
                soltando={arrastrando}
                extra={<ElegirSeccion valor={escribiendo.seccion} creador={!!yo?.creador} onCambio={(s) => (s === 'estilos' ? (setEscribiendo(null), setCompartiendo(true)) : s === 'modelos' ? (setEscribiendo(null), abrirCompositor('modelos')) : setEscribiendo((x) => x && { ...x, seccion: s }))} />}
                onListo={(e) => publicar(e, escribiendo.seccion)}
                onCancelar={() => setEscribiendo(null)}
              />
            </div>
          ) : seccion === 'estilos' ? (
            <button className="com-escribe com-compartir-estilo" disabled={!feed} onClick={() => setCompartiendo(true)}>
              <span className="com-compartir-icono">
                <Icono de="claqueta" />
              </span>
              <span>
                <strong>Compartir un estilo tuyo</strong>
                Ya va con su título, lo que hace y su último video: solo revisas y publicas.
              </span>
            </button>
          ) : seccion === 'modelos' ? (
            <button className="com-escribe com-compartir-estilo" onClick={() => abrirCompositor('modelos')}>
              <span className="com-compartir-icono">
                <Icono de="cubo" />
              </span>
              <span>
                <strong>Compartir un modelo 3D tuyo</strong>
                En «Modelos 3D», abre su ficha y pulsa «Compartir»: va con su foto, su vuelta y lo que puede hacer.
              </span>
            </button>
          ) : (
            <button className="com-escribe" disabled={!feed} onClick={() => abrirCompositor()}>
              <Cara autor={yo} />
              <span>Escribe algo</span>
            </button>
          )}
          {compartiendo && <CompartirTuyo onCerrar={() => setCompartiendo(false)} />}

          <div className="com-barra">
            <nav className="com-secciones" aria-label="Secciones">
              {/* Al apretar, no al soltar: como una pestaña del sistema, y lo de esa sección ya está guardado. */}
              <button className={seccion === '' ? 'on' : ''} aria-pressed={seccion === ''} onPointerEnter={() => adelantarVista('')} onPointerLeave={soltarVista} onPointerDown={(e) => e.pointerType === 'mouse' && e.button === 0 && irA('')} onClick={() => irA('')}>
                Todo
              </button>
              {SECCIONES.map((s) => (
                <button key={s.id} className={seccion === s.id ? 'on' : ''} aria-pressed={seccion === s.id} onPointerEnter={() => adelantarVista(s.id)} onPointerLeave={soltarVista} onFocus={() => adelantarVista(s.id)} onPointerDown={(e) => e.pointerType === 'mouse' && e.button === 0 && irA(s.id)} onClick={() => irA(s.id)}>
                  <Icono de={s.icono} />
                  {s.nombre}
                </button>
              ))}
            </nav>
            {seccion !== 'estilos' && (
            <Desplegable
              className="com-orden"
              nombre="Orden"
              titulo="Cómo se ordena lo que ves"
              icono={<Icono de={ORDENES.find((o) => o.id === orden)?.icono ?? 'hilo'} />}
              valor={orden}
              opciones={ORDENES.filter((o) => o.id !== 'sin-contestar' || yo?.creador || orden === o.id).map((o) => ({ value: o.id, label: o.nombre }))}
              onCambio={(o) => irA(seccion, o as OrdenComunidad)}
            />
            )}
          </div>

          {yo && (
            <Bienvenida
              yo={yo}
              onNombre={irAMiPerfil}
              onPresentarse={() => abrirCompositor('general', '¡Hola! Soy…')}
              onComentar={() => irA('hice')}
            />
          )}

          {sinCuenta && <Unirse onListo={() => void cargar()} />}
          {error && !sinCuenta && !falloMas && (
            <div className="com-error">
              {/* Con enlaces: cuando D1 llega a su tope, el aviso del Worker manda al grupo de WhatsApp. */}
              <Texto texto={error} className="com-error-texto" />
              <button onClick={() => void cargar()}>Reintentar</button>
            </div>
          )}
          {seccion === 'estilos' && feed && (
            <Tienda version={tiendaVersion} creador={!!yo?.creador} yo={yo?.id} visorEn={sitioVisor} quieta={ocupada} onAbrir={setAbierta} conNombre={conNombre} />
          )}
          {seccion !== 'estilos' && lista === null && !error && <div className="com-cargando">Cargando…</div>}
          {seccion !== 'estilos' && lista?.length === 0 && (
            <div className="com-vacio">
              <div className="com-vacio-logo">
                <img src="/icon.svg" alt="" />
              </div>
              <strong>{orden === 'sin-contestar' ? 'Ya contestaste todo' : seccion ? `Aún no hay nada en ${seccionDe(seccion).nombre}` : 'Aún no hay nada aquí'}</strong>
              <p>
                {orden === 'sin-contestar'
                  ? 'Aquí sale lo que alguien escribió y aún no le respondes. Lo que publicas tú no sale aquí.'
                  : seccion === 'anuncios'
                  ? 'Lo nuevo de Sloth saldrá aquí.'
                  : 'Sé el primero: preséntate o comparte un video que hiciste con Sloth.'}
              </p>
              {/* El orden se recuerda: sin esto, lo tuyo (un modelo que acabas de compartir) parece no estar. */}
              {orden === 'sin-contestar' && (
                <button className="com-ver-todo" onClick={() => irA(seccion, 'actividad')}>
                  {seccion ? `Ver todo en ${seccionDe(seccion).nombre}` : 'Ver todo'}
                </button>
              )}
            </div>
          )}

          {seccion !== 'estilos' && !!lista?.length && (
            <div className="com-feed">
              {lista.map((p) => (
                <Tarjeta
                  key={p.id}
                  p={p}
                  yo={yo}
                  nueva={nueva === p.id}
                  visto={vistas[p.id]}
                  onAbrir={() => setAbierta(p.id)}
                  onFoco={() => (cursor.current = lista.indexOf(p))}
                  onMegusta={() => conNombre(() => void megusta(p))}
                />
              ))}
              {/* Al acercarse aquí entra la página siguiente, que ya se pidió. */}
              <div ref={fin} className="com-fin" aria-hidden />
              {mas && cargandoMas && <div className="com-cargando chico">Cargando más…</div>}
              {/* Si falló la página siguiente, aquí abajo, donde estás: no se vuelve a pedir sola hasta que la pidas. */}
              {falloMas && (
                <div className="com-error">
                  <Texto texto={error || 'No se pudieron cargar más.'} className="com-error-texto" />
                  <button onClick={() => (setFalloMas(false), setError(''))}>Reintentar</button>
                </div>
              )}
            </div>
          )}
        </main>

        <aside className="com-lado">
          {/* En Estilos, aquí va el visor de la tienda (`Tienda.tsx`); mientras enseña un estilo, lo demás de este lado no sale. */}
          <div className="com-visor" ref={setSitioVisor} />
          <div className="com-comunidad">
            <div className="com-comunidad-portada">
              <img src="/icon.svg" alt="" />
            </div>
            <div className="com-comunidad-cuerpo">
              <h2>Comunidad Sloth</h2>
              <p>Lo que la gente hace con Sloth y cómo lo hace. Comparte tus videos, pregunta lo que no te sale y pide lo que le falta.</p>
              <div className="com-numeros">
                <div>
                  <strong>{feed ? feed.miembros.toLocaleString('es-MX') : '–'}</strong>
                  <span>Miembros</span>
                </div>
                <div>
                  <strong>{feed ? feed.activos.toLocaleString('es-MX') : '–'}</strong>
                  <span>Activos hoy</span>
                </div>
                <div>
                  <strong>1</strong>
                  <span>Creador</span>
                </div>
              </div>
              {caras.length > 0 && (
                <div className="com-caras">
                  {caras.map((a) => (
                    <Cara key={a.id} autor={a} tam="chica" />
                  ))}
                </div>
              )}
              <button className="com-perfil" disabled={!yo} onClick={irAMiPerfil}>
                <Cara autor={yo} tam="chica" />
                {yo?.nombre ? 'Tu perfil' : 'Ponte tu nombre'}
              </button>
            </div>
          </div>
          {feed && <Votar roadmap={feed.roadmap} fundador={feed.yo.insignia === 'fundador'} onVoto={(roadmap) => setFeed((f) => f && { ...f, roadmap })} />}
        </aside>
      </div>

      {abierta && yo && (
        <Abierta
          id={abierta}
          previa={lista?.find((p) => p.id === abierta) ?? conocidas().find((p) => p.id === abierta)}
          yo={yo}
          onCambio={actualizar}
          onMegusta={megusta}
          onComento={() => setFeed((f) => f && { ...f, yo: { ...f.yo, comentarios: f.yo.comentarios + 1 } })}
          onBorrada={() => (olvidar({ seccion, orden }, abierta), setLista((l) => l?.filter((x) => x.id !== abierta) ?? l), setAbierta(null))}
          conNombre={conNombre}
          // En «Sin contestar», lo que acabas de contestar se va al cerrar.
          onCerrar={() => (visto(abierta), setAbierta(null), setTiendaVersion((v) => v + 1), orden === 'sin-contestar' && void cargar(true))}
        />
      )}
      {perfil && yo && (
        <Perfil
          yo={yo}
          onListo={(a) => {
            setFeed((f) => f && { ...f, yo: { ...f.yo, ...a } })
            // Tu nombre y tu foto también en lo que ya está a la vista.
            setLista((l) => l?.map((p) => ({ ...p, autor: p.autor.id === a.id ? a : p.autor, comentaron: p.comentaron.map((c) => (c.id === a.id ? a : c)) })) ?? l)
            const luego = perfil.luego
            setPerfil(null)
            luego?.()
          }}
          onCerrar={() => setPerfil(null)}
        />
      )}
    </div>
  )
}

/** De vuelta a la comunidad, y a «Mi perfil» (`MiPerfil.tsx`), que es su propia página. */
export const irAComunidad = () => void (location.hash = '/comunidad')
export const irAMiPerfil = () => void (location.hash = '/comunidad/perfil')

/** La cara de alguien: su foto, el logo de Sloth si es el creador sin foto, o su inicial. */
export function Cara({ autor, tam = '' }: { autor?: Autor; tam?: '' | 'chica' | 'grande' | 'enorme' }) {
  // La de un Fundador o un Donador PRO lleva su aro: se distingue también donde solo sale su cara.
  // (`aro-`, porque `grande` ya es un tamaño de cara.)
  const clase = `com-cara ${tam}${autor?.insignia === 'fundador' || autor?.insignia === 'grande' ? ` aro-${autor.insignia}` : ''}`
  if (autor?.foto) return <img className={clase} src={autor.foto} alt="" />
  if (autor?.creador)
    return (
      <span className={`${clase} sloth`}>
        <img src="/icon.svg" alt="" />
      </span>
    )
  return <span className={clase}>{(autor?.nombre.trim() || '·').charAt(0).toUpperCase()}</span>
}

/**
 * Las insignias, de más a menos. Fundador: corona con joyas y los tres colores de Sloth (coral, ámbar y verde). Donador
 * PRO: lo mismo en oro y crema, con una estrella. Apoya: solo el texto.
 */
export const INSIGNIAS = {
  fundador: { texto: 'Fundador', icono: 'corona', colores: ['var(--bad)', 'var(--amber-2)', 'var(--ok)'] },
  grande: { texto: 'Donador PRO', icono: 'estrella', colores: ['var(--amber)', 'color-mix(in srgb, var(--amber-2) 20%, var(--text))', 'var(--amber)'] },
  apoya: { texto: 'Apoya', icono: null, colores: null }
} as const

function Nombre({ autor }: { autor: Autor }) {
  const insignia = autor.insignia && INSIGNIAS[autor.insignia]
  return (
    <span className="com-nombre">
      {autor.nombre || 'Sin nombre'}
      {autor.creador && <span className="com-creador">Creador</span>}
      {insignia && (
        <span className={`com-insignia ${autor.insignia}`}>
          {insignia.icono && <IconoInsignia de={insignia.icono} colores={insignia.colores} />}
          <span className="com-insignia-texto">{insignia.texto}</span>
        </span>
      )}
    </span>
  )
}

/**
 * El icono de una insignia: su trazo (Iconos.tsx) en degradado con sus `colores`, relleno de un tinte y con sus joyas:
 * la corona, una en cada punta (roja la de en medio, verdes las de los lados); la estrella, una crema al centro.
 */
function IconoInsignia({ de, colores }: { de: 'corona' | 'estrella'; colores: readonly string[] }) {
  // Solo letras y números: el id va dentro de `url(#…)`.
  const id = 'insignia' + useId().replace(/[^A-Za-z0-9]/g, '')
  const [cuerpo, ...resto] = trazosDe(de)
  return (
    <svg className={`com-insignia-ico com-insignia-${de}`} viewBox="0 0 24 24" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          {/* Las variables de la paleta solo valen en `style`, no en los atributos del SVG. */}
          {colores.map((c, i) => (
            <stop key={i} offset={i / (colores.length - 1)} style={{ stopColor: c }} />
          ))}
        </linearGradient>
      </defs>
      <path d={cuerpo} stroke={`url(#${id})`} className="com-insignia-cuerpo" />
      {resto.map((d) => (
        <path key={d} d={d} stroke={`url(#${id})`} />
      ))}
      {de === 'corona' ? (
        <>
          <circle cx="12" cy="3.4" r="1.7" className="com-joya roja" />
          <circle cx="2.6" cy="5.7" r="1.5" className="com-joya verde" />
          <circle cx="21.4" cy="5.7" r="1.5" className="com-joya verde" />
        </>
      ) : (
        <circle cx="12" cy="12.6" r="2" className="com-joya crema" />
      )}
    </svg>
  )
}

/** La sección donde va una publicación: Anuncios, solo para el creador. */
function ElegirSeccion({ valor, creador, onCambio }: { valor: CategoriaComunidad; creador: boolean; onCambio(s: CategoriaComunidad): void }) {
  return (
    <Desplegable
      className="com-elegir"
      nombre="Sección"
      titulo="La sección donde se publica"
      icono={<Icono de={seccionDe(valor).icono} />}
      valor={valor}
      opciones={SECCIONES.filter((s) => creador || s.id !== 'anuncios').map((s) => ({ value: s.id, label: s.nombre }))}
      onCambio={(s) => onCambio(s as CategoriaComunidad)}
    />
  )
}

/** Cómo va una mejora: lo que dijo el creador. */
function EstadoMejora({ p }: { p: PublicacionComunidad }) {
  if (p.categoria !== 'mejoras') return null
  if (p.estado === 'hecha')
    return (
      <span className="com-estado hecha">
        <Icono de="palomita" /> Hecha
      </span>
    )
  if (p.estado === 'haciendo') return <span className="com-estado haciendo">Se está haciendo</span>
  return <span className="com-estado">Idea</span>
}

/** «Comienza aquí»: lo primero que se hace en la comunidad, hasta hacerlo todo. */
function Bienvenida({ yo, onNombre, onPresentarse, onComentar }: { yo: Yo; onNombre(): void; onPresentarse(): void; onComentar(): void }) {
  const [oculta, setOculta] = useState(() => localStorage.getItem('comunidad:bienvenida') === 'no')
  const pasos = [
    { hecho: !!yo.nombre, texto: 'Ponte tu nombre y tu foto', accion: onNombre },
    { hecho: yo.publicaciones > 0, texto: 'Preséntate: quién eres y qué quieres hacer con Sloth', accion: onPresentarse },
    { hecho: yo.comentarios > 0, texto: 'Comenta un video que hizo alguien', accion: onComentar },
  ]
  const hechos = pasos.filter((p) => p.hecho).length
  if (oculta || hechos === pasos.length) return null
  const r = 9
  const vuelta = 2 * Math.PI * r
  return (
    <section className="com-bienvenida">
      <header>
        <svg viewBox="0 0 24 24" className="com-avance" aria-label={`${hechos} de ${pasos.length}`}>
          <circle cx="12" cy="12" r={r} />
          <circle cx="12" cy="12" r={r} className="hecho" strokeDasharray={`${(vuelta * hechos) / pasos.length} ${vuelta}`} />
        </svg>
        <strong>¡Bienvenido! Comienza aquí</strong>
        <button className="com-icono" title="Ocultar" onClick={() => (localStorage.setItem('comunidad:bienvenida', 'no'), setOculta(true))}>
          <Icono de="cerrar" />
        </button>
      </header>
      {pasos.map((p) => (
        <button key={p.texto} className={`com-paso${p.hecho ? ' hecho' : ''}`} disabled={p.hecho} onClick={p.accion}>
          <span className="com-paso-marca">{p.hecho && <Icono de="palomita" />}</span>
          {p.texto}
        </button>
      ))}
    </section>
  )
}

/** Una publicación en el feed: quién, cuándo y dónde; su título y el principio del texto; su portada; y lo que generó. */
function Tarjeta({ p, yo, nueva, visto, onAbrir, onFoco, onMegusta }: { p: PublicacionComunidad; yo?: Yo; nueva: boolean; visto?: string; onAbrir(): void; onFoco(): void; onMegusta(): void }) {
  const portada = p.adjuntos.find((a) => a.tipo === 'video') ?? p.adjuntos.find((a) => a.tipo === 'imagen')
  const imagen = portada && (portada.tipo === 'imagen' ? portada.url : portada.posterUrl)
  const estilo = p.adjuntos.find((a) => a.tipo === 'estilo')
  const modelo = p.adjuntos.find((a) => a.tipo === 'modelo')
  const fotos = p.adjuntos.filter((a) => a.tipo !== 'estilo' && a.tipo !== 'modelo').length
  // En el feed, la vista previa de los enlaces del texto (hasta 2, para no recargar). Van encima del botón que cubre la
  // tarjeta (CSS `.com-post .enlaces`), para que se puedan abrir sin que el clic abra el post.
  const enlacesFeed = enlacesDe(p.texto ?? '', 2)
  // Nuevo: llegó después de la última vez que la abriste, y no lo escribiste tú.
  const nuevoComentario = !!p.ultimoComentario && (!visto || p.ultimoComentario > visto) && p.comentaron[0]?.id !== yo?.id
  // Se abre con su título, un botón que cubre toda la tarjeta (`.com-post-abrir::after`); me gusta va encima. Al pasar
  // por ella, sus comentarios se piden: al abrirla ya están.
  // Al detenerse en ella (no al pasar de largo con la rueda): 120 ms encima.
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined)
  const adelantar = () => precargarPublicacion(p.id)
  const detenerse = () => (clearTimeout(espera.current), (espera.current = setTimeout(adelantar, 120)))
  useEffect(() => () => clearTimeout(espera.current), [])
  const botonAbrir = (contenido: ReactNode, etiqueta?: string) => (
    <button className="com-post-abrir" aria-label={etiqueta} onClick={onAbrir} onFocus={() => (onFoco(), adelantar())} onPointerDown={(e) => e.button === 0 && adelantar()}>
      {contenido}
    </button>
  )
  return (
    <article className={`com-post${p.fijada ? ' fijada' : ''}${nueva ? ' nueva' : ''}`} onPointerEnter={detenerse} onPointerLeave={() => clearTimeout(espera.current)}>
      <header className="com-post-cabeza">
        <Cara autor={p.autor} />
        <div className="com-post-quien">
          <Nombre autor={p.autor} />
          <span className="com-meta">
            <time dateTime={p.creada} title={fechaLarga(p.creada)}>
              {hace(p.creada)}
            </time>
            <span>·</span>
            <span>{seccionDe(p.categoria).nombre}</span>
          </span>
        </div>
        <EstadoMejora p={p} />
        <EstadoEstilo p={p} />
        {!!p.reportes && <span className="com-reportada">Reportada · {p.reportes}</span>}
        {p.fijada && (
          <span className="com-fijada">
            <Icono de="pin" /> Fijada
          </span>
        )}
      </header>
      <div className="com-post-cuerpo">
        <div className="com-post-textos">
          {p.titulo ? (
            <h3>{botonAbrir(p.titulo)}</h3>
          ) : p.texto ? (
            // Sin título, el texto es el contenido: sus enlaces son clicables (encima del overlay) y el botón vacío,
            // detrás, abre el post al tocar el resto.
            <div className="com-post-solo">
              <Texto texto={p.texto} className="com-post-texto" />
              {botonAbrir(null, p.texto.slice(0, 120))}
            </div>
          ) : (
            <div className="com-post-solo">{botonAbrir(estilo ? estilo.nombre : 'Una imagen')}</div>
          )}
          {p.titulo && p.texto && <Texto texto={p.texto} className="com-post-texto" />}
          {estilo && (
            <span className="com-estilo-linea">
              <Icono de="claqueta" /> Estilo para instalar · {estilo.nombre}
            </span>
          )}
          {modelo && (
            <span className="com-estilo-linea">
              <Icono de="cubo" /> Modelo 3D para instalar · {modelo.nombre}
            </span>
          )}
          {!!enlacesFeed.length && <TarjetasEnlaces enlaces={enlacesFeed} />}
        </div>
        {portada && (
          <div className={`com-post-portada${portada.tipo === 'video' && portada.vertical ? ' vertical' : ''}`}>
            {imagen ? <img src={imagen} alt="" loading="lazy" /> : <video src={portada.url} muted preload="metadata" />}
            {/* Un video se reproduce; un modelo 3D se gira al abrirlo. */}
            {(portada.tipo === 'video' || modelo?.glb) && (
              <span className="com-play">
                <Icono de={portada.tipo === 'video' ? 'video' : 'cubo'} />
              </span>
            )}
            {fotos > 1 && <span className="com-mas-fotos">+{fotos - 1}</span>}
          </div>
        )}
      </div>
      <footer className="com-post-pie">
        <button className={`com-gusta${p.megusta ? ' on' : ''}`} title={p.megusta ? 'Ya no me gusta' : 'Me gusta'} aria-pressed={!!p.megusta} onClick={(e) => (e.stopPropagation(), onMegusta())}>
          <Icono de="pulgar" /> {p.likes}
          <span className="com-oculto"> me gusta</span>
        </button>
        <span className="com-cuenta" title="Comentarios">
          <Icono de="hilo" /> {p.comentarios}
        </span>
        {p.comentaron.length > 0 && (
          <span className="com-caras-pie">
            {p.comentaron.map((a) => (
              <Cara key={a.id} autor={a} tam="chica" />
            ))}
          </span>
        )}
        {p.ultimoComentario && (
          <span className={`com-ultimo${nuevoComentario ? ' nuevo' : ''}`} title={fechaLarga(p.ultimoComentario)}>
            {nuevoComentario ? 'Nuevo comentario' : 'Último comentario'} {hace(p.ultimoComentario)}
          </span>
        )}
      </footer>
    </article>
  )
}

/** Las URLs únicas de un texto (las partes impares del split por `LINK`), hasta `max`, para su vista previa. */
function enlacesDe(texto: string, max: number): string[] {
  return [...new Set(texto.split(new RegExp(`(${LINK.source})`, 'g')).filter((_, i) => i % 2))].slice(0, max)
}

/**
 * El texto de una publicación o un comentario, con sus enlaces clicables. Con `conEnlaces`, además, debajo van las tarjetas
 * de vista previa de los enlaces (miniatura, sitio y título; YouTube, TikTok y Vimeo por oEmbed), reusando las del inicio
 * (`web/src/Enlaces.tsx`, `server/enlaces.ts`). Solo las primeras, para no recargar: un enlace sin título no enseña nada.
 */
export function Texto({ texto, className, conEnlaces }: { texto: string; className: string; conEnlaces?: boolean }) {
  const partes = texto.split(new RegExp(`(${LINK.source})`, 'g'))
  const enlaces = conEnlaces ? enlacesDe(texto, 4) : []
  const parrafo = (
    <p className={className}>
      {partes.map((p, i) =>
        i % 2 ? (
          <a key={i} href={p} target="_blank" rel="noreferrer">
            {p}
          </a>
        ) : (
          p
        )
      )}
    </p>
  )
  if (!enlaces.length) return parrafo
  return (
    <>
      {parrafo}
      <TarjetasEnlaces enlaces={enlaces} />
    </>
  )
}

/**
 * Una publicación abierta, sobre un velo: entera, con su video y sus imágenes, sus comentarios y donde se comenta. Quien
 * la escribió la edita o la borra; el creador, además, la fija y dice cómo va una mejora.
 */
function Abierta(props: {
  id: string
  previa?: PublicacionComunidad
  yo: Yo
  onCambio(p: PublicacionComunidad): void
  onMegusta(p: PublicacionComunidad): Promise<PublicacionComunidad>
  onComento(): void
  onBorrada(): void
  conNombre(accion: () => void): void
  onCerrar(): void
}) {
  const { yo } = props
  // Lo que ya se tenía de ella (se adelanta al pasar por la tarjeta) sale de inmediato, con sus comentarios.
  const ya = abiertaGuardada(props.id)
  const [p, setP] = useState(ya?.publicacion ?? props.previa)
  const [comentarios, setComentarios] = useState<ComentarioComunidad[] | null>(ya?.comentarios ?? null)
  const [error, setError] = useState('')
  const [editando, setEditando] = useState(false)
  const [seccion, setSeccion] = useState<CategoriaComunidad>(ya?.publicacion.categoria ?? props.previa?.categoria ?? 'general')
  const [borrando, setBorrando] = useState(false)
  const [ampliada, setAmpliada] = useState<string | null>(null)
  // El comentario de primer nivel al que respondes, y lo que reportas.
  const [respondiendo, setRespondiendo] = useState<string | null>(null)
  const [reportando, setReportando] = useState<{ que: 'publicación' | 'comentario'; id: string } | null>(null)
  const [reportada, setReportada] = useState(false)

  useEffect(() => {
    // El pedido que ya iba (al pasar por ella) se aprovecha; si ya había llegado, se pide otra vez para ponerla al día.
    // Si mientras tanto comentaste o diste me gusta aquí, lo tuyo es más nuevo: la respuesta no lo pisa.
    let vivo = true
    pedirPublicacion(props.id).then(
      (r) => {
        if (!vivo || tocada.current) return
        deLaRed.current = true
        setP(r.publicacion)
        setSeccion(r.publicacion.categoria)
        setComentarios(r.comentarios)
        props.onCambio(r.publicacion)
      },
      (e: Error) => vivo && setError(e.message)
    )
    return () => void (vivo = false)
  }, [props.id])
  // Lo que cambia aquí (un comentario, un me gusta) se queda para la próxima vez que la abras, y marca que ya la tocaste.
  const deLaRed = useRef(true)
  const tocada = useRef(false)
  useEffect(() => {
    if (deLaRed.current) deLaRed.current = false
    else tocada.current = true
    if (p && comentarios) guardarAbierta(p.id, { publicacion: p, comentarios })
  }, [p, comentarios])
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || borrando || reportando) return
      if (ampliada) setAmpliada(null)
      else if (!editando) props.onCerrar()
    }
    addEventListener('keydown', tecla)
    return () => removeEventListener('keydown', tecla)
  })

  const cambiar = (nueva: PublicacionComunidad) => (setP(nueva), props.onCambio(nueva))
  /** Lo que solo hace el creador (fijar, cómo va una mejora). */
  async function delCreador(c: { fijada?: boolean; estado?: 'haciendo' | 'hecha' | null; aprobada?: boolean }) {
    if (!p) return
    setError('')
    try {
      cambiar(await api<PublicacionComunidad>(`/api/comunidad/p/${p.id}`, c))
      if (c.fijada !== undefined) dispatchEvent(new Event('sloth-comunidad'))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  /** Un comentario, o la respuesta a uno de primer nivel, con sus imágenes. */
  async function comentar(texto: string, adjuntos: AdjuntoComunidad[], responde?: string) {
    if (!p) return
    const c = await api<ComentarioComunidad>(`/api/comunidad/p/${p.id}/comentar`, { texto, adjuntos, ...(responde ? { responde } : {}) })
    setComentarios((l) => [...(l ?? []), c])
    props.onComento()
    const comentaron = [c.autor, ...p.comentaron.filter((a) => a.id !== c.autor.id)].slice(0, 5)
    cambiar({ ...p, comentarios: p.comentarios + 1, ultimoComentario: c.creada, actividad: c.creada, comentaron })
  }

  const suya = !!p && p.autor.id === yo.id
  const video = p?.adjuntos.find((a) => a.tipo === 'video')
  const imagenes = p?.adjuntos.filter((a) => a.tipo === 'imagen') ?? []
  const estilo = p?.adjuntos.find((a) => a.tipo === 'estilo')
  const modelo = p?.adjuntos.find((a) => a.tipo === 'modelo')
  // El modelo para girarlo, en vez de su vuelta en video; su foto (la primera imagen) se ve mientras llega.
  const glb = modelo?.glbUrl
  const fotos = glb ? imagenes.slice(1) : imagenes
  const [revisando, setRevisando] = useState(false)
  const [preaprobando, setPreaprobando] = useState(false)
  // Lo que Sloth encontró en un estilo que se va a correr para pre-aprobarlo: se mira antes de seguir.
  const [riesgo, setRiesgo] = useState('')

  /**
   * El creador lo instala como card suya para hacerle la prueba y arreglarlo (ADR 0024), con lo que se le pide a su agente
   * ya escrito en un borrador. Al compartirlo desde esa card, sube a esta misma publicación como «Pre-aprobado por Sloth».
   */
  async function preaprobar(aunAsi = false) {
    if (!p) return
    setPreaprobando(true)
    setError('')
    setRiesgo('')
    try {
      const r = await api<{ cardId: string; texto: string }>('/api/comunidad/estilo/preaprobar', { publicacion: p.id, ...(aunAsi ? { aunAsi } : {}) })
      abrirBorrador(r.cardId, r.texto)
      props.onCerrar()
    } catch (e) {
      if (e instanceof ErrorApi && e.status === 409) setRiesgo(e.message)
      else setError(e instanceof Error ? e.message : String(e))
    } finally {
      setPreaprobando(false)
    }
  }

  /** El creador abre el hilo donde su Claude leyó el estilo al llegar (sin instalarlo); si aún no lo leyó, lo lee ahora. */
  async function revisar() {
    if (!p) return
    setRevisando(true)
    setError('')
    try {
      abrirHilo((await api<{ hilo: string }>('/api/comunidad/estilo/revisar', { publicacion: p.id })).hilo)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setRevisando(false)
    }
  }

  return (
    <div className="com-velo" onMouseDown={(e) => e.target === e.currentTarget && !editando && props.onCerrar()}>
      <div className="com-abierta" role="dialog" aria-modal="true" aria-label={p?.titulo || 'Publicación'}>
        <button className="com-icono com-cerrar" title="Cerrar (Esc)" onClick={props.onCerrar}>
          <Icono de="cerrar" />
        </button>
        {!p && !error && <div className="com-cargando">Cargando…</div>}
        {!p && error && <div className="com-error">{error}</div>}
        {p && (
          <>
            <header className="com-post-cabeza">
              <Cara autor={p.autor} tam="grande" />
              <div className="com-post-quien">
                <Nombre autor={p.autor} />
                <span className="com-meta">
                  <time dateTime={p.creada} title={fechaLarga(p.creada)}>
                    {hace(p.creada)}
                  </time>
                  <span>·</span>
                  <span>{seccionDe(p.categoria).nombre}</span>
                  {p.editada && <span title={fechaLarga(p.editada)}>· editada</span>}
                </span>
              </div>
              <EstadoMejora p={p} />
              <EstadoEstilo p={p} />
              {!!p.reportes && <span className="com-reportada">Reportada · {p.reportes}</span>}
              {!editando && (
                <div className="com-acciones">
                  {!suya && !yo.creador && (
                    <button
                      className="com-icono"
                      disabled={reportada}
                      title={reportada ? 'Ya la reportaste' : 'Reportar la publicación'}
                      onClick={() => setReportando({ que: 'publicación', id: p.id })}
                    >
                      <Icono de="bandera" />
                    </button>
                  )}
                  {yo.creador && (
                    <button className={`com-icono${p.fijada ? ' on' : ''}`} title={p.fijada ? 'Desfijar' : 'Fijar arriba, para todos'} onClick={() => void delCreador({ fijada: !p.fijada })}>
                      <Icono de="pin" />
                    </button>
                  )}
                  {(suya || yo.creador) && (
                    <>
                      <button className="com-icono" title="Editar" onClick={() => setEditando(true)}>
                        <Icono de="lapiz" />
                      </button>
                      <button className="com-icono peligro" title="Borrar" onClick={() => setBorrando(true)}>
                        <Icono de="basura" />
                      </button>
                    </>
                  )}
                </div>
              )}
            </header>

            {editando ? (
              <Escribir
                editando
                compacto
                conTitulo
                conVideo
                conEstilo={seccion === 'estilos'}
                inicial={p}
                placeholder={seccionDe(seccion).escribe}
                accion="Guardar"
                autoFocus
                extra={<ElegirSeccion valor={seccion} creador={!!yo.creador} onCambio={setSeccion} />}
                onListo={async (e) => {
                  cambiar(await api<PublicacionComunidad>(`/api/comunidad/p/${p.id}`, { ...e, categoria: seccion }))
                  setEditando(false)
                }}
                onCancelar={() => (setEditando(false), setSeccion(p.categoria))}
              />
            ) : (
              <>
                {p.titulo && <h2 className="com-abierta-titulo">{p.titulo}</h2>}
                {p.texto && <Texto texto={p.texto} className="com-abierta-texto" conEnlaces />}
                {glb ? (
                  <VisorGlb className="com-modelo3d" url={glb} foto={imagenes[0]?.url} />
                ) : (
                  video && <video className={`com-video${video.vertical ? ' vertical' : ''}`} src={video.url} poster={video.posterUrl} controls loop playsInline preload="metadata" />
                )}
                {estilo?.guia && <GuiaVista guia={estilo.guia} prueba={estilo.prueba} />}
                {estilo?.prueba && <VerEvidencia prueba={estilo.prueba} />}
                {estilo && <ParaInstalar p={p} nombre={estilo.nombre ?? p.titulo} suya={suya} onCambio={cambiar} />}
                {modelo && <ModeloParaInstalar p={p} nombre={modelo.nombre ?? p.titulo} suya={suya} />}
                {fotos.length > 0 && (
                  <div className={`com-fotos n${Math.min(fotos.length, 3)}`}>
                    {fotos.map((a) => (
                      <button key={a.llave} title="Ampliar" onClick={() => setAmpliada(a.url)}>
                        <img src={a.url} alt="" loading="lazy" />
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {/* Del creador, en Mejoras: cómo va. En Estilos y Modelos 3D: revisarlo y aprobarlo, que sin eso nadie más lo ve. */}
            {yo.creador && (p.categoria === 'mejoras' || p.categoria === 'estilos' || p.categoria === 'modelos' || !!p.reportes) && !editando && (
              <div className="com-creador-barra">
                {estilo && (
                  <button className="com-boton" disabled={revisando} title="Lo que tu Claude dijo de él al llegar: qué hace, qué le falta y por qué se aprobó o no. No lo instala" onClick={() => void revisar()}>
                    <Icono de="escudo" /> {revisando ? 'Abriendo…' : 'Revisar'}
                  </button>
                )}
                {estilo && p.porAprobar && !p.autor.creador && (
                  <button
                    className="com-boton"
                    disabled={preaprobando}
                    title="Lo instalas como card tuya para hacerle la prueba, completarlo y arreglarlo. Al compartirlo desde esa card, lo ve toda la comunidad como «Pre-aprobado por Sloth»"
                    onClick={() => void preaprobar()}
                  >
                    <Icono de="claqueta" /> {preaprobando ? 'Instalando…' : 'Pre-aprobar'}
                  </button>
                )}
                {/* Un modelo 3D no tiene revisión automática: lo mira el creador (su código, su vuelta) y lo aprueba él. */}
                {(estilo || modelo) &&
                  (p.porAprobar ? (
                    <button className="com-boton ok" title="Todos lo ven y lo pueden instalar" onClick={() => void delCreador({ aprobada: true })}>
                      <Icono de="palomita" /> Aprobar
                    </button>
                  ) : (
                    <button className="com-boton" title="Deja de verse hasta que lo vuelvas a aprobar" onClick={() => void delCreador({ aprobada: false })}>
                      Quitar aprobación
                    </button>
                  ))}
                {!!p.reportes && (
                  <button
                    className="com-boton ok"
                    title="La revisaste y se queda: se le quitan los reportes y todos la vuelven a ver"
                    onClick={() => void api(`/api/comunidad/p/${p.id}/revisada`, {}).then(() => cambiar({ ...p, reportes: undefined }), (e: Error) => setError(e.message))}
                  >
                    <Icono de="palomita" /> Está bien, se queda
                  </button>
                )}
                {p.categoria === 'mejoras' && !p.estado && (
                  <button className="com-boton" title="Todos ven que ya se está haciendo" onClick={() => void delCreador({ estado: 'haciendo' })}>
                    Se está haciendo
                  </button>
                )}
                {p.categoria === 'mejoras' &&
                  (p.estado !== 'hecha' ? (
                    <button className="com-boton ok" onClick={() => void delCreador({ estado: 'hecha' })}>
                      <Icono de="palomita" /> Marcar hecha
                    </button>
                  ) : (
                    <button className="com-boton" title="Vuelve a ser una idea" onClick={() => void delCreador({ estado: null })}>
                      <Icono de="reabrir" /> Reabrir
                    </button>
                  ))}
              </div>
            )}

            {riesgo && (
              <div className="com-creador-barra">
                <span className="com-falta">{riesgo}</span>
                <button className="com-boton" disabled={preaprobando} onClick={() => void preaprobar(true)}>
                  Ya lo revisé: pre-aprobar
                </button>
              </div>
            )}
            {error && p && <div className="com-error">{error}</div>}

            <div className="com-abierta-pie">
              <button className={`com-gusta grande${p.megusta ? ' on' : ''}`} onClick={() => props.conNombre(() => void props.onMegusta(p).then(setP))}>
                <Icono de="pulgar" /> {p.likes ? `${p.likes} me gusta` : 'Me gusta'}
              </button>
              <span className="com-cuenta">
                <Icono de="hilo" /> {p.comentarios} {p.comentarios === 1 ? 'comentario' : 'comentarios'}
              </span>
            </div>

            <div className="com-comentarios">
              {comentarios === null && !error && <div className="com-cargando chico">Cargando comentarios…</div>}
              {comentarios
                ?.filter((c) => !c.responde)
                .map((c) => {
                  const respuestas = comentarios.filter((r) => r.responde === c.id)
                  const fila = (x: ComentarioComunidad) => (
                    <Comentario
                      key={x.id}
                      c={x}
                      yo={yo}
                      conNombre={props.conNombre}
                      onResponder={() => setRespondiendo(c.id)}
                      onAmpliar={setAmpliada}
                      onCambio={(nuevo) => setComentarios((l) => l?.map((y) => (y.id === nuevo.id ? nuevo : y)) ?? l)}
                      onBorrar={async () => {
                        await api(`/api/comunidad/c/${x.id}/borrar`, {})
                        // Uno de primer nivel se lleva sus respuestas.
                        const idos = new Set([x.id, ...(x.responde ? [] : respuestas.map((r) => r.id))])
                        setComentarios((l) => l?.filter((y) => !idos.has(y.id)) ?? l)
                        cambiar({ ...p, comentarios: Math.max(0, p.comentarios - idos.size) })
                      }}
                      onReportar={() => setReportando({ que: 'comentario', id: x.id })}
                    />
                  )
                  return (
                    <div key={c.id} className="com-conversacion">
                      {fila(c)}
                      {(respuestas.length > 0 || respondiendo === c.id) && (
                        <div className="com-respuestas">
                          {respuestas.map(fila)}
                          {respondiendo === c.id && (
                            <Comentar
                              yo={yo}
                              placeholder={`Responde a ${c.autor.nombre || 'este comentario'}`}
                              autoFocus
                              conNombre={props.conNombre}
                              onListo={(texto, adjuntos) => comentar(texto, adjuntos, c.id)}
                              onCancelar={() => setRespondiendo(null)}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              <Comentar yo={yo} placeholder="Escribe un comentario" conNombre={props.conNombre} onListo={(texto, adjuntos) => comentar(texto, adjuntos)} />
            </div>
          </>
        )}
      </div>

      {ampliada && <Ampliada src={ampliada} onCerrar={() => setAmpliada(null)} />}
      {reportando && p && (
        <Reportar
          que={reportando.que}
          onListo={async (motivo) => {
            await api(`/api/comunidad/${reportando.que === 'publicación' ? 'p' : 'c'}/${reportando.id}/reportar`, { motivo })
            if (reportando.que === 'publicación') setReportada(true)
          }}
          onCerrar={() => setReportando(null)}
        />
      )}
      {borrando && p && (
        <Confirm
          title="¿Borrar esta publicación?"
          action="Borrar"
          danger
          onConfirm={async () => {
            await api(`/api/comunidad/p/${p.id}/borrar`, {})
            props.onBorrada()
          }}
          onClose={() => setBorrando(false)}
        >
          <p className="com-confirmar">«{(p.titulo || p.texto || 'Una imagen').slice(0, 140)}»</p>
          <p className="muted small">Se borran también sus comentarios, sus imágenes y su video. {suya ? '' : 'No es tuya: la escribió ' + (p.autor.nombre || 'alguien') + '.'}</p>
        </Confirm>
      )}
    </div>
  )
}

/**
 * Un comentario o una respuesta: quién y cuándo, el texto y sus imágenes en su globo y abajo me gusta y «Responder». Quien
 * lo escribió (o el creador) lo borra; los demás lo reportan. El creador ve cuántos lo reportaron y, si se queda, «Está
 * bien».
 */
function Comentario(props: {
  c: ComentarioComunidad
  yo: Yo
  conNombre(accion: () => void): void
  onResponder(): void
  onAmpliar(url: string): void
  onCambio(c: ComentarioComunidad): void
  onBorrar(): Promise<void>
  onReportar(): void
}) {
  const { c, yo } = props
  const [borrando, setBorrando] = useState(false)
  const [error, setError] = useState('')
  const suyo = c.autor.id === yo.id

  async function megusta() {
    const antes = c
    props.onCambio({ ...c, megusta: !c.megusta, likes: c.likes + (c.megusta ? -1 : 1) })
    try {
      props.onCambio({ ...c, ...(await api<{ likes: number; megusta: boolean }>(`/api/comunidad/c/${c.id}/megusta`, {})) })
    } catch (e) {
      props.onCambio(antes)
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className={`com-comentario${c.responde ? ' respuesta' : ''}`}>
      <Cara autor={c.autor} />
      <div className="com-comentario-columna">
        <div className="com-comentario-cuerpo">
          <div className="com-comentario-cabeza">
            <Nombre autor={c.autor} />
            <time dateTime={c.creada} title={fechaLarga(c.creada)}>
              {hace(c.creada)}
            </time>
            {!!c.reportes && <span className="com-reportada">Reportado · {c.reportes}</span>}
            <span className="com-comentario-iconos">
              {!suyo && !yo.creador && (
                <button className="com-icono" title="Reportar el comentario" onClick={props.onReportar}>
                  <Icono de="bandera" />
                </button>
              )}
              {(suyo || yo.creador) && (
                <button className="com-icono peligro" title="Borrar el comentario" onClick={() => setBorrando(true)}>
                  <Icono de="basura" />
                </button>
              )}
            </span>
          </div>
          {c.texto && <Texto texto={c.texto} className="com-comentario-texto" conEnlaces />}
          {!!c.adjuntos?.length && (
            <div className={`com-comentario-fotos n${c.adjuntos.length}`}>
              {c.adjuntos.map((a) => (
                <button key={a.llave} title="Ampliar" onClick={() => props.onAmpliar(a.url)}>
                  <img src={a.url} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="com-comentario-pie">
          <button className={`com-gusta chico${c.megusta ? ' on' : ''}`} title={c.megusta ? 'Ya no me gusta' : 'Me gusta'} onClick={() => props.conNombre(() => void megusta())}>
            <Icono de="pulgar" /> {c.likes || ''}
          </button>
          <button className="com-responder" onClick={() => props.conNombre(props.onResponder)}>
            <Icono de="responder" /> Responder
          </button>
          {!!c.reportes && (
            <button
              className="com-responder"
              title="Lo revisaste y se queda: se le quitan los reportes"
              onClick={() => void api(`/api/comunidad/c/${c.id}/revisada`, {}).then(() => props.onCambio({ ...c, reportes: undefined }), (e: Error) => setError(e.message))}
            >
              <Icono de="palomita" /> Está bien
            </button>
          )}
          {error && <span className="com-comentar-error">{error}</span>}
        </div>
      </div>
      {borrando && (
        <Confirm title="¿Borrar este comentario?" action="Borrar" danger onConfirm={props.onBorrar} onClose={() => setBorrando(false)}>
          <p className="com-confirmar">{c.texto ? `«${c.texto.slice(0, 140)}${c.texto.length > 140 ? '…' : ''}»` : c.adjuntos?.length === 1 ? 'Una imagen' : 'Unas imágenes'}</p>
          {!c.responde && <p className="muted small">Se borran también sus respuestas.</p>}
        </Confirm>
      )}
    </div>
  )
}

/** Las imágenes que lleva un comentario, como en el Worker (`FOTOS_COMENTARIO`). */
const FOTOS_COMENTARIO = 4

/**
 * Donde se comenta o se responde: crece con el texto; Enter lo manda y Escape cancela una respuesta. Las imágenes se
 * pegan, se sueltan encima o se eligen con su botón, como en el chat, y suben en cuanto llegan.
 */
function Comentar(props: {
  yo: Yo
  placeholder: string
  autoFocus?: boolean
  conNombre(accion: () => void): void
  onListo(texto: string, adjuntos: AdjuntoComunidad[]): Promise<void>
  onCancelar?(): void
}) {
  const [texto, setTexto] = useState('')
  const [fotos, setFotos] = useState<AdjuntoComunidad[]>([])
  const [subiendo, setSubiendo] = useState(0)
  const [encima, setEncima] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [ampliada, setAmpliada] = useState<string | null>(null)
  const ref = useRef<HTMLTextAreaElement>(null)
  const elegir = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [texto])
  useEffect(() => {
    if (props.autoFocus) ref.current?.focus()
  }, [])

  async function subir(archivos: File[]) {
    const imagenes = archivos.filter((f) => f.type.startsWith('image/'))
    if (!imagenes.length) return setError(archivos.length ? 'En un comentario solo van imágenes.' : '')
    const caben = FOTOS_COMENTARIO - fotos.length - subiendo
    setError(imagenes.length > caben ? `Un comentario lleva hasta ${FOTOS_COMENTARIO} imágenes.` : '')
    const van = imagenes.slice(0, Math.max(0, caben))
    setSubiendo((n) => n + van.length)
    await Promise.all(
      van.map((f) =>
        subirImagen(f)
          .then((a) => setFotos((l) => [...l, a]))
          .catch((e: Error) => setError(e.message))
          .finally(() => setSubiendo((n) => n - 1))
      )
    )
  }

  const vacio = !texto.trim() && !fotos.length
  const mandar = () =>
    props.conNombre(async () => {
      if (vacio || subiendo || ocupado) return
      setOcupado(true)
      setError('')
      try {
        await props.onListo(texto.trim(), fotos)
        setTexto('')
        setFotos([])
        props.onCancelar?.()
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setOcupado(false)
      }
    })

  return (
    <div className="com-comentar">
      <Cara autor={props.yo} />
      <div
        className={`com-comentar-caja${encima ? ' soltando' : ''}`}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          e.stopPropagation()
          setEncima(true)
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setEncima(false)}
        onDrop={(e) => {
          setEncima(false)
          if (!e.dataTransfer.files.length) return
          e.preventDefault()
          e.stopPropagation()
          void subir([...e.dataTransfer.files])
        }}
      >
        <textarea
          ref={ref}
          rows={1}
          value={texto}
          placeholder={props.placeholder}
          maxLength={5000}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) (e.preventDefault(), mandar())
            if (e.key === 'Escape' && props.onCancelar) (e.stopPropagation(), props.onCancelar())
          }}
          onPaste={(e) => {
            const archivos = [...e.clipboardData.files]
            if (!archivos.some((f) => f.type.startsWith('image/'))) return
            e.preventDefault()
            void subir(archivos)
          }}
        />
        <button
          className="com-adjuntar"
          title={`Agregar imágenes (también puedes pegarlas o soltarlas), hasta ${FOTOS_COMENTARIO}`}
          disabled={fotos.length + subiendo >= FOTOS_COMENTARIO}
          onClick={() => elegir.current?.click()}
        >
          <Icono de="imagen" />
        </button>
        <input
          ref={elegir}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            void subir([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        <button className="com-enviar" disabled={vacio || subiendo > 0 || ocupado} title={subiendo ? 'Espera a que termine de subir' : 'Comentar (Enter)'} onClick={mandar}>
          <Icono de="flechaArriba" />
        </button>
      </div>
      {(fotos.length > 0 || subiendo > 0) && (
        <div className="esc-fotos com-comentar-fotos">
          {fotos.map((a) => (
            <div key={a.llave} className="esc-miniatura">
              <img src={a.url} alt="" title="Ver en grande" onClick={() => setAmpliada(a.url)} />
              <button title="Quitar" onClick={() => setFotos((l) => l.filter((x) => x !== a))}>
                ×
              </button>
            </div>
          ))}
          {Array.from({ length: subiendo }, (_, i) => (
            <div key={`subiendo-${i}`} className="esc-miniatura subiendo" title="Subiendo…" />
          ))}
        </div>
      )}
      {error && <div className="com-comentar-error">{error}</div>}
      {ampliada && <Ampliada src={ampliada} onCerrar={() => setAmpliada(null)} />}
    </div>
  )
}

const MOTIVOS = ['Es spam o publicidad', 'Es ofensivo o agresivo', 'No tiene que ver con Sloth', 'Otro']

/** Reportar una publicación o un comentario: por qué, y le llega al creador. Con 3 reportes deja de verse hasta que lo revise. */
function Reportar({ que, onListo, onCerrar }: { que: 'publicación' | 'comentario'; onListo(motivo: string): Promise<void>; onCerrar(): void }) {
  const [motivo, setMotivo] = useState('')
  const [detalle, setDetalle] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [listo, setListo] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopImmediatePropagation(), onCerrar())
    addEventListener('keydown', tecla, true)
    return () => removeEventListener('keydown', tecla, true)
  })
  const falta = !motivo || (motivo === 'Otro' && !detalle.trim())

  async function mandar() {
    if (falta || ocupado) return
    setOcupado(true)
    setError('')
    try {
      await onListo(motivo === 'Otro' ? detalle.trim() : `${motivo}${detalle.trim() ? `: ${detalle.trim()}` : ''}`)
      setListo(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="com-velo" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div className="com-caja" role="dialog" aria-modal="true" aria-labelledby="com-reportar-titulo">
        {listo ? (
          <>
            <h2 id="com-reportar-titulo">Gracias</h2>
            <p>El creador de Sloth lo va a revisar. Si más personas lo reportan, deja de verse mientras tanto.</p>
            <div className="com-caja-pie">
              <button className="esc-listo" autoFocus onClick={onCerrar}>
                Listo
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 id="com-reportar-titulo">Reportar {que === 'publicación' ? 'esta publicación' : 'este comentario'}</h2>
            <p>¿Qué tiene? Solo lo ve el creador de Sloth.</p>
            <div className="com-motivos" role="radiogroup">
              {MOTIVOS.map((m) => (
                <button key={m} role="radio" aria-checked={motivo === m} className={motivo === m ? 'on' : ''} onClick={() => setMotivo(m)}>
                  <span className="com-motivo-marca" />
                  {m}
                </button>
              ))}
            </div>
            <textarea
              className="com-perfil-nombre com-detalle"
              rows={2}
              maxLength={250}
              value={detalle}
              placeholder={motivo === 'Otro' ? 'Cuéntanos qué pasa' : 'Algo más (si quieres)'}
              onChange={(e) => setDetalle(e.target.value)}
            />
            {error && <p className="bad small">{error}</p>}
            <div className="com-caja-pie">
              <button className="esc-cancelar" onClick={onCerrar}>
                Cancelar
              </button>
              <button className="esc-listo" disabled={falta || ocupado} onClick={() => void mandar()}>
                Reportar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** Si hay un diálogo abierto en Sloth (confirmar, la rifa ganada, los avisos): los atajos de la comunidad no van. */
const hayDialogo = () => !!document.querySelector('[aria-modal="true"], .modal, .com-avisos-panel')

/** Si la tecla va a algo donde se escribe (entonces no es un atajo). */
const escribeEn = (t: EventTarget | null) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))

/** Lo que más enseña el buscador. */
const RESULTADOS = 8

/**
 * El buscador: `/` lo enfoca desde cualquier parte de la comunidad. Mientras escribes busca al instante en lo que ya se
 * tiene y en el índice de títulos (`pedirIndice`, que se pide al enfocarlo), y con 3 letras o más también en el Worker
 * (`/comunidad/buscar`: el texto entero y los comentarios), sin importar acentos. La primera queda elegida y no se mueve
 * cuando llega lo del Worker: Enter la abre; ↑↓ eligen otra; Esc borra lo escrito y, otra vez, sale.
 */
type Resultado = { id: string; titulo: string; texto: string; categoria: CategoriaComunidad; creada: string; actividad: string; autor: string }
const comoResultado = (p: PublicacionComunidad): Resultado => ({ ...p, autor: p.autor.nombre })

function Buscador({ onAbrir }: { onAbrir(id: string): void }) {
  const [q, setQ] = useState('')
  const [delWorker, setDelWorker] = useState<{ palabras: string; lista: Resultado[]; fallo?: boolean } | null>(null)
  const [activaId, setActivaId] = useState<string | null>(null)
  const [abierto, setAbierto] = useState(false)
  const [, setConIndice] = useState(false)
  const campo = useRef<HTMLInputElement>(null)
  const caja = useRef<HTMLDivElement>(null)

  /** Al enfocarlo: el índice de títulos, una vez por sesión. */
  const enfocado = () => (setAbierto(true), void pedirIndice().then(() => setConIndice(true)))
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || escribeEn(e.target) || document.querySelector('.com-velo') || hayDialogo()) return
      e.preventDefault()
      campo.current?.focus()
    }
    const fuera = (e: MouseEvent) => !caja.current?.contains(e.target as Node) && setAbierto(false)
    // Si se borró algo, lo que trajo el Worker ya no vale.
    const borrada = () => setDelWorker(null)
    addEventListener('keydown', tecla)
    addEventListener('mousedown', fuera)
    addEventListener(BORRADA, borrada)
    return () => (removeEventListener('keydown', tecla), removeEventListener('mousedown', fuera), removeEventListener(BORRADA, borrada))
  }, [])
  // Lo del Worker, 250 ms después de la última tecla, con 3 letras o más y sin repetir las mismas palabras: D1 tiene tope.
  const palabras = palabrasDe(q).join(' ')
  const letras = palabras.replace(/ /g, '').length
  useEffect(() => {
    if (letras < 3) return setDelWorker(null)
    if (delWorker?.palabras === palabras) return
    let vivo = true
    const t = setTimeout(
      () =>
        void api<{ publicaciones: PublicacionComunidad[] }>(`/api/comunidad/buscar?q=${encodeURIComponent(palabras)}`).then(
          (r) => vivo && setDelWorker({ palabras, lista: r.publicaciones.map(comoResultado) }),
          () => vivo && setDelWorker({ palabras, lista: [], fallo: true })
        ),
      250
    )
    return () => ((vivo = false), clearTimeout(t))
  }, [palabras])

  // Lo de aquí: lo ya cargado y el índice, sin repetir. Con la respuesta del Worker para esto mismo, primero su orden (que
  // también encuentra en los comentarios) y luego lo de aquí que no traiga.
  const aqui = (() => {
    if (!palabras) return []
    const vistos = new Map<string, Resultado>()
    for (const p of conocidas()) vistos.set(p.id, comoResultado(p))
    for (const p of indiceListo() ?? []) if (!vistos.has(p.id)) vistos.set(p.id, p)
    return buscarAqui(q, [...vistos.values()])
  })()
  const delWorkerAhora = delWorker?.palabras === palabras ? delWorker : null
  const resultados = (delWorkerAhora ? [...delWorkerAhora.lista, ...aqui.filter((p) => !delWorkerAhora.lista.some((x) => x.id === p.id))] : aqui).slice(0, RESULTADOS)
  // La elegida se sigue por su id: si llega lo del Worker y la lista se reordena, sigue siendo la misma.
  const elegida = resultados.find((p) => p.id === activaId) ?? resultados[0]
  useEffect(() => setActivaId(null), [palabras])
  // Sus comentarios, si se queda elegida un momento.
  useEffect(() => {
    if (!elegida || letras < 3) return
    const t = setTimeout(() => precargarPublicacion(elegida.id), 250)
    return () => clearTimeout(t)
  }, [elegida?.id])

  function abrir(id: string) {
    setAbierto(false)
    campo.current?.blur()
    onAbrir(id)
  }

  const mostrar = abierto && !!palabras
  return (
    <div className="com-buscar" ref={caja}>
      <Icono de="buscar" />
      <input
        ref={campo}
        type="search"
        role="combobox"
        aria-label="Buscar en la comunidad"
        aria-expanded={mostrar}
        aria-controls={mostrar && resultados.length ? 'com-buscar-lista' : undefined}
        aria-autocomplete="list"
        aria-activedescendant={mostrar && elegida ? `com-buscar-${elegida.id}` : undefined}
        placeholder="Buscar"
        value={q}
        onChange={(e) => (setQ(e.target.value), setAbierto(true))}
        onFocus={enfocado}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault()
            const i = elegida ? resultados.indexOf(elegida) : 0
            const otra = resultados[Math.max(0, Math.min(resultados.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]
            if (otra) setActivaId(otra.id)
          } else if (e.key === 'Enter' && elegida) {
            e.preventDefault()
            abrir(elegida.id)
          } else if (e.key === 'Escape') {
            e.preventDefault()
            if (q) setQ('')
            else (setAbierto(false), campo.current?.blur())
          }
        }}
      />
      {!q && <kbd className="com-buscar-tecla" aria-hidden>/</kbd>}
      {mostrar && (
        <div className="com-buscar-panel">
          {resultados.length ? (
            <ul id="com-buscar-lista" role="listbox" aria-label="Resultados">
              {resultados.map((p) => (
                <li
                  key={p.id}
                  id={`com-buscar-${p.id}`}
                  role="option"
                  aria-selected={p === elegida}
                  className={p === elegida ? 'on' : ''}
                  onMouseEnter={() => setActivaId(p.id)}
                  // Sin perder el foco del campo al apretar; abre al soltar, como un clic (también el de un lector de pantalla).
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => abrir(p.id)}
                >
                  <span className="com-buscar-titulo">{p.titulo || p.texto}</span>
                  <span className="com-buscar-meta">
                    {seccionDe(p.categoria).nombre} · {p.autor || 'Sin nombre'} · {hace(p.creada)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="com-buscar-nada">
              {delWorkerAhora?.fallo
                ? 'No se pudo buscar en la comunidad. Revisa tu internet.'
                : delWorkerAhora || letras < 3
                  ? `Nada con «${q.trim()}».`
                  : 'Buscando…'}
            </p>
          )}
        </div>
      )}
    </div>
  )
}

/** La campana: tus avisos, del más nuevo al más viejo. Al abrirla se marcan leídos; tocar uno abre su publicación. */
function Avisos({ sinLeer, onAbrir, onLeidos }: { sinLeer: number; onAbrir(id: string): void; onLeidos(): void }) {
  const [abierta, setAbierta] = useState(false)
  const [lista, setLista] = useState<AvisoComunidad[] | null>(null)
  const [error, setError] = useState('')
  const caja = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!abierta) return
    let vivo = true
    api<{ avisos: AvisoComunidad[]; sinLeer: number }>('/api/comunidad/avisos').then(
      (r) => {
        if (!vivo) return
        setLista(r.avisos)
        if (r.sinLeer) void api('/api/comunidad/avisos/leidos', {}).then(() => (onLeidos(), dispatchEvent(new Event('sloth-comunidad-avisos'))), () => {})
      },
      (e: Error) => vivo && setError(e.message)
    )
    const fuera = (e: MouseEvent) => !caja.current?.contains(e.target as Node) && setAbierta(false)
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && setAbierta(false)
    addEventListener('mousedown', fuera)
    addEventListener('keydown', tecla)
    return () => {
      vivo = false
      removeEventListener('mousedown', fuera)
      removeEventListener('keydown', tecla)
    }
  }, [abierta])

  return (
    <div className="com-avisos" ref={caja}>
      <button className={`com-campana${abierta ? ' on' : ''}`} title="Avisos" onClick={() => setAbierta(!abierta)}>
        <Icono de="campana" />
        {sinLeer > 0 && <span className="com-campana-cuenta">{sinLeer > 99 ? '99+' : sinLeer}</span>}
      </button>
      {abierta && (
        <div className="com-avisos-panel" role="dialog" aria-label="Avisos">
          <div className="com-avisos-titulo">Avisos</div>
          {error && <p className="com-avisos-nada">{error}</p>}
          {lista === null && !error && <p className="com-avisos-nada">Cargando…</p>}
          {lista?.length === 0 && <p className="com-avisos-nada">Aún no tienes avisos. Te avisamos aquí cuando alguien comente, responda o le guste lo tuyo.</p>}
          {!!lista?.length && (
            <div className="com-avisos-lista">
              {lista.map((a) => (
                <button key={a.id} className={a.leido ? '' : 'nuevo'} onClick={() => (setAbierta(false), onAbrir(a.publicacion))}>
                  <Cara autor={a.de} />
                  <span className="com-aviso-texto">
                    <span>{fraseDe(a)}</span>
                    <time dateTime={a.creado} title={fechaLarga(a.creado)}>
                      {hace(a.creado)}
                    </time>
                  </span>
                  {!a.leido && <span className="com-aviso-punto" />}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * El estilo de una publicación de Estilos: instalarlo, o ponerlo al día si ya lo tienes de aquí y su paquete cambió. Sin
 * aprobar, solo lo ven quien lo compartió y el creador. En el visor de la tienda (`enVisor`), solo el botón y cómo está:
 * el nombre ya va arriba. Instalar es de quien apoya: a quien no (`sinApoyo`, si ya se sabe; si no, lo dice el cobro con
 * un 402), «Instalar» le abre la invitación a apoyar, y al apoyar (`onApoyo`) ya lo puede instalar.
 */
export function ParaInstalar(props: { p: PublicacionComunidad; nombre: string; suya: boolean; enVisor?: boolean; sinApoyo?: number; onApoyo?(): void; onCambio?(p: PublicacionComunidad): void }) {
  const { p, nombre, suya, enVisor } = props
  const [invitar, setInvitar] = useState(false)
  const llave = p.adjuntos.find((a) => a.tipo === 'estilo')?.llave
  // Tu estilo de aquí, si ya lo instalaste: con qué paquete.
  const [mio, setMio] = useState<{ llave?: string } | null | undefined>(undefined)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [instalado, setInstalado] = useState<Instalado | null>(null)
  useEffect(() => {
    api<{ origen?: { publicacion?: string; llave?: string } }[]>('/api/estilos').then(
      (l) => setMio(l.find((e) => e.origen?.publicacion === p.id)?.origen ?? null),
      () => setMio(null)
    )
  }, [p.id, instalado])
  async function instalar() {
    if (props.sinApoyo !== undefined) return setInvitar(true)
    setOcupado(true)
    setError('')
    try {
      setInstalado(await api<Instalado>('/api/comunidad/estilo/instalar', { publicacion: p.id }))
    } catch (e) {
      // 402: instalar es de quien apoya.
      if (e instanceof ErrorApi && e.status === 402) setInvitar(true)
      else setError(e instanceof Error ? e.message : String(e))
    } finally {
      setOcupado(false)
    }
  }
  /** Su autor deja como está el estilo que pre-aprobó Sloth: pasa a aprobado. */
  async function conforme() {
    setOcupado(true)
    setError('')
    try {
      props.onCambio?.(await api<PublicacionComunidad>(`/api/comunidad/p/${p.id}/conforme`, {}))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setOcupado(false)
    }
  }
  const alDia = !!mio && mio.llave === llave
  const como = p.incompleto
    ? `Le falta completar: ${p.incompleto.join('; ')}. ${suya ? 'Mientras tanto no sale en la tienda: complétalo con «Compartir» en su card.' : 'Su autor lo tiene que completar.'}`
    : p.porAprobar
    ? p.publicaAun
      ? suya
        ? 'Tu versión nueva está en revisión. Mientras tanto la comunidad sigue viendo la de antes, y cuando se apruebe esta la reemplaza. Si le falta algo, te lo dice aquí abajo, en los comentarios.'
        : 'Versión nueva sin aprobar: los demás siguen viendo la de antes.'
      : suya
        ? 'En revisión: solo lo ven tú y el creador de Sloth. Sloth lo lee solo: si cumple todo se aprueba, y si le falta algo te lo dice aquí abajo, en los comentarios; para mandar el arreglo, «Compartir» otra vez en su card. Cuando se apruebe, te llega un aviso a la campana.'
        : 'Aún no lo apruebas: nadie más lo ve.'
    : p.preaprobada && suya
      ? 'Pre-aprobado por Sloth: le hizo la prueba, le completó lo que faltaba y le arregló sus errores, y ya lo ve toda la comunidad. Si te gusta así, «Así está bien». Si no, cámbialo y pulsa «Compartir» en su card: mientras se revisa tu versión, la comunidad sigue viendo esta.'
    : alDia
      ? 'Ya está en tus estilos.'
      : mio
        ? 'Hay una versión nueva.'
        : props.sinApoyo !== undefined && !suya
          ? 'Instalarlo es para quienes apoyan a Sloth.'
          : 'Sale entre tus estilos, como uno tuyo.'
  // El tuyo ya lo tienes: instalarlo chocaría con él.
  const boton = mio !== undefined && !alDia && !suya && (
    <button className={enVisor ? 'visor-boton' : 'com-boton ok'} disabled={ocupado} onClick={() => void instalar()}>
      <Icono de="descargar" /> {ocupado ? 'Instalando…' : mio ? 'Actualizar' : 'Instalar'}
    </button>
  )
  return (
    <div className={enVisor ? 'visor-instalar' : 'com-instalar'}>
      {enVisor ? (
        boton
      ) : (
        <span className="com-instalar-icono">
          <Icono de="claqueta" />
        </span>
      )}
      <div className="com-instalar-texto">
        {!enVisor && <strong>{nombre}</strong>}
        <span className={p.incompleto ? 'com-falta' : undefined}>{como}</span>
        {error && <span className="com-instalar-error">{error}</span>}
      </div>
      {!enVisor && boton}
      {p.preaprobada && suya && props.onCambio && (
        <button className={enVisor ? 'visor-boton' : 'com-boton ok'} disabled={ocupado} title="Queda aprobado tal como lo dejó Sloth" onClick={() => void conforme()}>
          <Icono de="palomita" /> Así está bien
        </button>
      )}
      {instalado && <TrasInstalar r={instalado} onCerrar={() => setInstalado(null)} />}
      {invitar && <ApoyarParaInstalar nombre={nombre} estilos={props.sinApoyo} onListo={() => (setInvitar(false), props.onApoyo?.())} onCerrar={() => setInvitar(false)} />}
    </div>
  )
}

/**
 * El modelo 3D de una publicación de Modelos 3D: instalarlo en tu biblioteca, donde vive en la memoria de Sloth mientras
 * apoyas (`server/modelos3d-comunidad.ts`). Sin aprobar, solo lo ven quien lo compartió y el creador, que lo puede instalar
 * para probarlo antes de aprobarlo. A quien no apoya, «Instalar» le abre la invitación a apoyar.
 */
function ModeloParaInstalar({ p, nombre, suya }: { p: PublicacionComunidad; nombre: string; suya: boolean }) {
  const [esta, setEsta] = useState<{ apoya: boolean; m?: Modelo3DComunidad } | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [invitar, setInvitar] = useState(false)
  const mirar = () =>
    api<Comunidad3D>('/api/modelos3d/comunidad').then(
      (c) => setEsta({ apoya: c.apoya, m: c.modelos.find((m) => m.comunidad.publicacion === p.id) }),
      () => setEsta({ apoya: true })
    )
  useEffect(() => void mirar(), [p.id])
  async function instalar() {
    if (esta && !esta.apoya) return setInvitar(true)
    setOcupado(true)
    setError('')
    try {
      const r = await api<{ saltados: { por: string }[] }>('/api/modelos3d/comunidad/instalar', { publicacion: p.id })
      if (r.saltados[0]) setError(r.saltados[0].por)
      await mirar()
    } catch (e) {
      if (e instanceof ErrorApi && e.status === 402) setInvitar(true)
      else setError(e instanceof Error ? e.message : String(e))
    } finally {
      setOcupado(false)
    }
  }
  const id = p.adjuntos.find((a) => a.tipo === 'modelo')?.modelo?.id
  const tuyo = suya || !!esta?.m?.suyo
  const como = p.porAprobar
    ? suya
      ? 'En revisión: solo lo ven tú y el creador de Sloth. Cuando lo apruebe, te llega un aviso a la campana.'
      : 'Aún no lo apruebas: nadie más lo ve. Míralo en su vuelta y, si quieres probarlo, instálalo antes.'
    : tuyo
      ? 'Es tuyo: ya está en tu biblioteca.'
      : esta?.m?.instalado
        ? `Ya está en tu biblioteca: pídeselo a tu agente por su nombre, ${id ?? nombre}.`
        : esta && !esta.apoya
          ? 'Instalarlo es para quienes apoyan a Sloth.'
          : 'Sale en tu biblioteca de «Modelos 3D» y tu agente lo usa en tus videos.'
  const puede = !!esta && !tuyo && !esta.m?.instalado && (!p.porAprobar || !suya)
  return (
    <div className="com-instalar">
      <span className="com-instalar-icono">
        <Icono de="cubo" />
      </span>
      <div className="com-instalar-texto">
        <strong>{nombre}</strong>
        <span>{como}</span>
        {error && <span className="com-instalar-error">{error}</span>}
      </div>
      {puede && (
        <button className="com-boton ok" disabled={ocupado} onClick={() => void instalar()}>
          <Icono de="descargar" /> {ocupado ? 'Instalando…' : 'Instalar'}
        </button>
      )}
      {invitar && <ApoyarParaInstalar nombre={nombre} modelo onListo={() => (setInvitar(false), void mirar())} onCerrar={() => setInvitar(false)} />}
    </div>
  )
}

/**
 * Cómo está un estilo: le falta algo de lo que lleva todo estilo (en rojo), está en revisión (y si la comunidad aún ve su
 * versión de antes), o lo pre-aprobó Sloth.
 */
export function EstadoEstilo({ p }: { p: PublicacionComunidad }) {
  if (p.incompleto) return <span className="com-estado com-falta" title={`Le falta: ${p.incompleto.join('; ')}. No sale en la tienda hasta que se complete`}>Le falta completar</span>
  if (p.porAprobar)
    return (
      <span className="com-estado" title={p.publicaAun ? 'Su versión nueva espera su aprobación: mientras tanto la comunidad ve la de antes' : 'Solo lo ven quien lo compartió y el creador de Sloth, hasta que se apruebe'}>
        En revisión
      </span>
    )
  return p.preaprobada ? (
    <span className="com-estado hecha" title="Sloth le hizo la prueba, lo completó y lo arregló; su autor aún no dice si así está bien">
      <Icono de="escudo" /> Pre-aprobado por Sloth
    </span>
  ) : null
}

/** Lo que dice cada aviso. */
function fraseDe(a: AvisoComunidad) {
  const quien = <strong>{a.de.nombre || 'Alguien'}</strong>
  const sobre = <em>«{a.sobre}»</em>
  if (a.tipo === 'comento') return <>{quien} comentó en {sobre}</>
  if (a.tipo === 'respondio') return <>{quien} respondió a tu comentario en {sobre}</>
  if (a.tipo === 'gusta') return <>A {quien} le gustó {sobre}</>
  if (a.tipo === 'gustaComentario') return <>A {quien} le gustó tu comentario en {sobre}</>
  if (a.tipo === 'estado') return a.texto === 'hecha' ? <>{quien} marcó hecha tu mejora {sobre}</> : <>{quien} está haciendo tu mejora {sobre}</>
  if (a.tipo === 'reporte') return <>{quien} reportó {a.comentario ? 'un comentario en ' : ''}{sobre}: {a.texto}</>
  if (a.tipo === 'estilo') return a.texto === 'modelo' ? <>{quien} compartió un modelo 3D por aprobar: {sobre}</> : <>{quien} compartió un estilo por aprobar: {sobre}</>
  if (a.tipo === 'aprobado')
    return a.texto === 'modelo' ? <>{quien} aprobó tu modelo 3D {sobre}: ya lo puede instalar quien apoya</> : <>{quien} aprobó tu estilo {sobre}: ya todos lo pueden instalar</>
  if (a.tipo === 'preaprobado') return <>Sloth pre-aprobó tu estilo {sobre}: le hizo la prueba, lo arregló y ya lo ve toda la comunidad. Ábrelo para ver qué le cambió</>
  if (a.tipo === 'incompleto') return <span className="com-falta">A tu estilo {sobre} le falta completar su guía, su video o su prueba: mientras tanto no sale en la tienda</span>
  return <>{quien} publicó un anuncio: {sobre}</>
}

/** Tu nombre y tu foto: así te ven en la comunidad. */
/** Qué sigue en el roadmap de sloth.vancci.org: un voto por persona, que se puede cambiar; el de un Fundador vale dos. */
function Votar({ roadmap, fundador, onVoto }: { roadmap: RoadmapComunidad; fundador: boolean; onVoto(r: RoadmapComunidad): void }) {
  const [enviando, setEnviando] = useState('')
  const [error, setError] = useState('')
  const mas = Math.max(1, ...roadmap.metas.map((m) => m.votos))

  async function votar(meta: string) {
    if (enviando || meta === roadmap.mio) return
    setEnviando(meta)
    setError('')
    try {
      onVoto(await api<RoadmapComunidad>('/api/comunidad/roadmap', { meta }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setEnviando('')
    }
  }

  return (
    <div className="com-votar">
      <h3>Vota qué sigue</h3>
      <p>{fundador ? 'Eres Fundador: tu voto vale dos.' : 'Un voto por persona; el de un Fundador vale dos.'} Puedes cambiarlo cuando quieras.</p>
      <ul>
        {roadmap.metas.map((m) => (
          <li key={m.id}>
            <button className={m.id === roadmap.mio ? 'on' : ''} disabled={!!enviando} aria-pressed={m.id === roadmap.mio} onClick={() => void votar(m.id)}>
              <span className="com-votar-fila">
                <span>{m.titulo}</span>
                <b>{m.votos}</b>
              </span>
              <span className="com-votar-barra" style={{ '--parte': `${(m.votos / mas) * 100}%` } as CSSProperties} />
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="bad small">{error}</p>}
    </div>
  )
}

function Perfil({ yo, onListo, onCerrar }: { yo: Yo; onListo(a: Autor): void; onCerrar(): void }) {
  const [nombre, setNombre] = useState(yo.nombre)
  const [creditos, setCreditos] = useState(!!yo.creditos)
  // `undefined`: la foto que ya tenías; `null`: sin foto; o la nueva.
  const [foto, setFoto] = useState<{ llave: string; url: string } | null | undefined>(undefined)
  const [subiendo, setSubiendo] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const elegir = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && onCerrar()
    addEventListener('keydown', tecla)
    return () => removeEventListener('keydown', tecla)
  })

  async function subir(f?: File) {
    if (!f) return
    if (!f.type.startsWith('image/')) return setError('Tu foto debe ser una imagen.')
    setSubiendo(true)
    setError('')
    try {
      const r = await fetch(`/api/comunidad/archivo?tipo=${encodeURIComponent(f.type)}`, { method: 'POST', body: f })
      const j = (await r.json().catch(() => ({}))) as { llave?: string; url?: string; error?: string }
      if (!r.ok || !j.llave || !j.url) throw new Error(j.error ?? 'No se pudo subir tu foto.')
      setFoto({ llave: j.llave, url: j.url })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSubiendo(false)
    }
  }

  async function guardar() {
    if (!nombre.trim() || subiendo || ocupado) return
    setOcupado(true)
    setError('')
    try {
      onListo(
        await api<Autor>('/api/comunidad/perfil', {
          nombre: nombre.trim(),
          ...(foto !== undefined ? { foto: foto?.llave ?? null } : {}),
          ...(yo.insignia === 'fundador' ? { creditos } : {})
        })
      )
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setOcupado(false)
    }
  }

  const vista: Autor = { ...yo, nombre: nombre || yo.nombre, foto: foto === undefined ? yo.foto : foto?.url }
  return (
    <div className="com-velo" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div className="com-caja" role="dialog" aria-modal="true" aria-labelledby="com-perfil-titulo">
        <h2 id="com-perfil-titulo">{yo.nombre ? 'Tu perfil' : '¿Cómo te llamas?'}</h2>
        <p>Así te ven en la comunidad: tu nombre y, si quieres, tu foto.</p>
        <div className="com-perfil-foto">
          <button className={subiendo ? 'subiendo' : ''} title="Elegir una foto" onClick={() => elegir.current?.click()}>
            <Cara autor={vista} tam="grande" />
          </button>
          <div>
            <button className="com-boton" disabled={subiendo} onClick={() => elegir.current?.click()}>
              <Icono de="imagen" /> {subiendo ? 'Subiendo…' : vista.foto ? 'Cambiar la foto' : 'Poner una foto'}
            </button>
            {vista.foto && (
              <button className="com-boton" onClick={() => setFoto(null)}>
                Quitarla
              </button>
            )}
          </div>
          <input ref={elegir} type="file" accept="image/*" hidden onChange={(e) => (void subir(e.target.files?.[0]), (e.target.value = ''))} />
        </div>
        <input
          className="com-perfil-nombre"
          value={nombre}
          maxLength={40}
          placeholder="Tu nombre"
          autoFocus
          onChange={(e) => setNombre(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void guardar()}
        />
        {yo.insignia === 'fundador' && (
          <label className="com-creditos">
            <input type="checkbox" checked={creditos} onChange={(e) => setCreditos(e.target.checked)} />
            <span>Salir con este nombre en los créditos de los Fundadores, en sloth.vancci.org</span>
          </label>
        )}
        {error && <p className="bad small">{error}</p>}
        <div className="com-caja-pie">
          <button className="esc-cancelar" onClick={onCerrar}>
            Cancelar
          </button>
          <button className="esc-listo" disabled={!nombre.trim() || subiendo || ocupado} onClick={() => void guardar()}>
            Guardar
          </button>
        </div>
      </div>
    </div>
  )
}
