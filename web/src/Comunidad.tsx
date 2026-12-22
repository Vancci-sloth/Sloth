import { type DragEvent, type MouseEvent as Clic, memo, type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import type { AdjuntoComunidad, CategoriaComunidad, FeedComunidad, OrdenComunidad, PublicacionComunidad } from '../../shared/types'
import { api, ErrorApi } from './api'
import { CampoAscii } from './CampoAscii'
import { Abierta } from './ComunidadAbierta'
import { Cara, ElegirSeccion, enlacesDe, escribeEn, EstadoEstilo, EstadoMejora, fechaLarga, hace, Hace, hayDialogo, Icono, IconoInsignia, INSIGNIAS, irAPerfilDe, Nombre, Persona, PuntoPresencia, SECCIONES, seccionDe, Texto, VER_PERFIL, type VerPerfil, type Yo } from './ComunidadBase'
import { conocidas, consulta as consultaDe, guardado, guardar as guardarVista, olvidar, olvidarTodo, pedir, precargarPublicacion, precargarVista, recordar, ultimoFeed } from './comunidadDatos'
import { ParaInstalar } from './ComunidadInstalar'
import { Avisos, Bienvenida, Buscador, Perfil, Votar } from './ComunidadPaneles'
import { Desplegable } from './Desplegable'
import { TarjetasEnlaces } from './Enlaces'
import { Escribir, type Escrito } from './Escribir'
import { CompartirTuyo } from './Estilos'
import { Fondo } from './Fondo'
import { type NombreIcono } from './Iconos'
import { Unirse } from './Licencia'
import { Liberar } from './Liberar'
import { Rifa } from './Rifa'
import { Tienda } from './Tienda'
import './Comunidad.css'

export { Cara, EstadoEstilo, fechaLarga, hace, IconoInsignia, INSIGNIAS, irAPerfilDe, ParaInstalar, PuntoPresencia, SECCIONES, Texto, VER_PERFIL, type VerPerfil }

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
 * primera, como en Gmail), Enter u o la abre y Esc la cierra. Con el ratón, una tarjeta se abre al pulsarla donde sea;
 * la cara o el nombre de alguien (`Persona`) abre su vista previa y de ahí su perfil (`Perfil.tsx`).
 *
 * Los comentarios llevan imágenes, como el chat (se pegan, se sueltan o se eligen), se responden (un nivel) y se les da
 * me gusta. Lo de los demás se reporta, y lo reportado por 3 deja de
 * verse hasta que el creador lo revise. La campana junta tus avisos: te comentaron, te respondieron, te dieron me gusta,
 * cambió tu mejora o hay un anuncio; los que no has leído salen también junto a «Comunidad», en la barra lateral. Un
 * anuncio, además, llega como notificación (`avisarAnuncio`).
 */

/** Cómo se ordena el feed. «Sin contestar» es del creador: donde la última palabra no es suya. */
const ORDENES: { id: OrdenComunidad; nombre: string; icono: NombreIcono }[] = [
  { id: 'actividad', nombre: 'Actividad reciente', icono: 'hilo' },
  { id: 'recientes', nombre: 'Más recientes', icono: 'calendario' },
  { id: 'sin-contestar', nombre: 'Sin contestar', icono: 'responder' },
]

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

  // Lo que hacen las tarjetas, siempre las mismas funciones (van memorizadas) y con lo de ahora.
  const alTarjeta = useRef<AccionesTarjeta>(null as never)
  alTarjeta.current = {
    abrir: (p) => setAbierta(p.id),
    foco: (p) => (cursor.current = lista?.findIndex((x) => x.id === p.id) ?? -1),
    megusta: (p) => conNombre(() => void megusta(p))
  }
  const accionesTarjeta = useMemo<AccionesTarjeta>(
    () => ({ abrir: (p) => alTarjeta.current.abrir(p), foco: (p) => alTarjeta.current.foco(p), megusta: (p) => alTarjeta.current.megusta(p) }),
    []
  )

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
                  miId={yo?.id}
                  nueva={nueva === p.id}
                  visto={vistas[p.id]}
                  acciones={accionesTarjeta}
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

interface AccionesTarjeta {
  abrir(p: PublicacionComunidad): void
  foco(p: PublicacionComunidad): void
  megusta(p: PublicacionComunidad): void
}
interface PropsTarjeta { p: PublicacionComunidad; miId?: string; nueva: boolean; visto?: string; acciones: AccionesTarjeta }

/** Una publicación en el feed: quién, cuándo y dónde; su título y el principio del texto; su portada; y lo que generó. */
const Tarjeta = memo(function Tarjeta({ p, miId, nueva, visto, acciones }: PropsTarjeta) {
  const onAbrir = () => acciones.abrir(p)
  const portada = p.adjuntos.find((a) => a.tipo === 'video') ?? p.adjuntos.find((a) => a.tipo === 'imagen')
  const imagen = portada && (portada.tipo === 'imagen' ? portada.url : portada.posterUrl)
  const estilo = p.adjuntos.find((a) => a.tipo === 'estilo')
  const modelo = p.adjuntos.find((a) => a.tipo === 'modelo')
  const fotos = p.adjuntos.filter((a) => a.tipo !== 'estilo' && a.tipo !== 'modelo').length
  // En el feed, la vista previa de los enlaces del texto (hasta 2, para no recargar). Van encima del botón que cubre la
  // tarjeta (CSS `.com-post .enlaces`), para que se puedan abrir sin que el clic abra el post.
  const enlacesFeed = enlacesDe(p.texto ?? '', 2)
  // Nuevo: llegó después de la última vez que la abriste, y no lo escribiste tú.
  const nuevoComentario = !!p.ultimoComentario && (!visto || p.ultimoComentario > visto) && p.comentaron[0]?.id !== miId
  // Se abre con su título, un botón que cubre toda la tarjeta (`.com-post-abrir::after`); me gusta va encima. Al pasar
  // por ella, sus comentarios se piden: al abrirla ya están.
  // Al detenerse en ella (no al pasar de largo con la rueda): 120 ms encima.
  const espera = useRef<ReturnType<typeof setTimeout>>(undefined)
  const adelantar = () => precargarPublicacion(p.id)
  const detenerse = () => (clearTimeout(espera.current), (espera.current = setTimeout(adelantar, 120)))
  useEffect(() => () => clearTimeout(espera.current), [])
  function alPulsar(e: Clic<HTMLElement>) {
    // Lo que ya hace otra cosa (un botón, un enlace) no la abre; tampoco soltar el ratón tras seleccionar su texto.
    if ((e.target as Element).closest('button, a, input, textarea, select, video[controls]')) return
    const sel = getSelection()
    if (sel && !sel.isCollapsed && e.currentTarget.contains(sel.anchorNode)) return
    onAbrir()
  }
  const botonAbrir = (contenido: ReactNode, etiqueta?: string) => (
    <button className="com-post-abrir" aria-label={etiqueta} onClick={onAbrir} onFocus={() => (acciones.foco(p), adelantar())}>
      {contenido}
    </button>
  )
  return (
    <article
      className={`com-post${p.fijada ? ' fijada' : ''}${nueva ? ' nueva' : ''}`}
      onClick={alPulsar}
      onPointerDown={(e) => e.button === 0 && adelantar()}
      onPointerEnter={detenerse}
      onPointerLeave={() => clearTimeout(espera.current)}
    >
      <header className="com-post-cabeza">
        <Persona autor={p.autor} punto>
          <Cara autor={p.autor} />
        </Persona>
        <div className="com-post-quien">
          <Persona autor={p.autor}>
            <Nombre autor={p.autor} />
          </Persona>
          <span className="com-meta">
            <time dateTime={p.creada} title={fechaLarga(p.creada)}>
              <Hace cuando={p.creada} />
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
            {imagen ? <img src={imagen} alt="" loading="lazy" decoding="async" /> : <video src={portada.url} muted preload="metadata" />}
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
        <button className={`com-gusta${p.megusta ? ' on' : ''}`} title={p.megusta ? 'Ya no me gusta' : 'Me gusta'} aria-pressed={!!p.megusta} onClick={(e) => (e.stopPropagation(), acciones.megusta(p))}>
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
            {nuevoComentario ? 'Nuevo comentario' : 'Último comentario'} <Hace cuando={p.ultimoComentario} />
          </span>
        )}
      </footer>
    </article>
  )
  // El feed se lee cada minuto y casi siempre llega igual, en objetos nuevos: se compara lo que dicen.
}, (a, b) => a.miId === b.miId && a.nueva === b.nueva && a.visto === b.visto && a.acciones === b.acciones && (a.p === b.p || JSON.stringify(a.p) === JSON.stringify(b.p)))
