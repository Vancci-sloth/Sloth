import { type CSSProperties, lazy, type RefObject, startTransition, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { rutaEditorImagen } from '../../shared/estilos-imagen'
import { CANAL_CARD, IDEAS_CARD } from '../../shared/ideas' // ideas
import { chatsPorModelo3D, MODELO3D_CARD, rutaEditor3D } from '../../shared/modelos3d' // modelos 3D
import { PUBLICACIONES_CARD } from '../../shared/publicaciones' // «Organizar en chat» de YouTube
import { REVISION_CARD } from '../../shared/revision' // revisión de estilos
import { ID_UGC, MODELOUGC_CARD } from '../../shared/ugc-estudio' // modelos UGC
import type { AvanceCorto, AvisoComunidad, Card, Model, RifaGanada, ServerPush, SessionMeta } from '../../shared/types'
import { NUEVO_ESTILO } from '../../shared/crear-estilo'
import { VENTA } from '../../shared/venta'
import { esPestanaAdmin, type PestanaAdmin, useEsCreador } from './admin-acceso' // Administrador, solo en la computadora del creador
import { api } from './api'
import { AvisoMacViejo } from './AvisoMacViejo'
import { AvisoVideos } from './AvisoVideos'
import { avisarAnuncio, useAvisos } from './avisos'
import { useBarraPlegada, vistaDeLote, type Plegado } from './Barra'
import { BARRA_INICIAL, destinoDe, filasBarra, limpiarBarra, type AjusteBarra, type DestinoId } from './barra-destinos'
import { Bienvenida } from './Bienvenida'
import { CampoAscii } from './CampoAscii'
import { Icon, type Draft } from './Composer'
import { abrirPublicacion, Comunidad } from './Comunidad' // comunidad
import { useDesplazando } from './desplazando'
import { AvisoEquipo } from './Equipo' // tu equipo
import { EstiloCambio } from './EstiloCambio'
import { AvisoDeRevision, pedirRevisados, RevisadosEnMenu } from './EstiloRevisado' // el estilo que se revisó y no se aprobó
import { incompletosGuardados, marcarIncompletos } from './Estilos' // estilos compartidos
import { esDeEstudio } from './Estudio' // panel de etapas
import { threadIcons } from './etiquetas'
import { eventos } from './eventos'
import { avisarGanasteRifa, GanasteRifa } from './GanasteRifa'
import { NewSession, useStored } from './HiloNuevo'
import { Icono } from './Iconos'
import { textoAHtml } from './markdown'
import { cuando, FilaHilo, LoteFila, Pie, SelectBar, SessionMenu, type AccionesFila } from './MenuHilo'
import { MiPerfil } from './MiPerfil' // comunidad: «Mi perfil», su propia página
import { MisVideos } from './MisVideos'
import { useTransicionApartado } from './Movimiento'
import { Novedades } from './Novedades'
import { Notificaciones, Opciones } from './Opciones'
import { PedirMejora } from './PedirMejora' // comunidad
import { PerfilDe, VistaPerfil } from './Perfil' // comunidad: el perfil de otro miembro y su vista previa
import { aProyecto, nombresDeProyectos, ProyectoFila, proyectosDe } from './Proyectos'
import { avisarTanda, ConNavegadorRedes } from './Redes' // redes
import { apartadoRedes, rutaRedes, type ApartadoRedes } from './redes-ruta'
import { respuesta, SessionView } from './VistaHilo'
import { RevisionYoutube } from './YoutubeProgramar'
import './Barra.css'

const EstudioImagenes = lazy(() => import('./EstudioImagenes').then((m) => ({ default: m.EstudioImagenes })))
const CatalogoEstilos = lazy(() => import('./CatalogoEstilos').then((m) => ({ default: m.CatalogoEstilos })))
const Admin = lazy(() => import('./Admin').then((m) => ({ default: m.Admin })))
const Ideas = lazy(() => import('./Ideas').then((m) => ({ default: m.Ideas })))
const Modelos3D = lazy(() => import('./Modelos3D').then((m) => ({ default: m.Modelos3D })))
const CentroRedes = lazy(() => import('./CentroRedes').then((m) => ({ default: m.CentroRedes })))
const ModelosUgc = lazy(() => import('./ModelosUgc').then((m) => ({ default: m.ModelosUgc }))) // modelos UGC

/** El inicio es siempre un hilo nuevo; sin card en el hash, toma la última que se usó. Un borrador es un inicio a medias. */
type View =
  | { kind: 'new'; cardId?: string }
  | { kind: 'draft'; id: string }
  | { kind: 'session'; id: string }
  | { kind: 'opciones'; seccion?: string; apartado?: string; volverUgc?: string }
  | { kind: 'videos'; estilo?: string }
  | { kind: 'estilos' } // el catálogo de estilos
  | { kind: 'modelos3d'; modeloId?: string } // modelos 3D; con `modeloId`, su editor
  | { kind: 'modelosugc'; id?: string } // modelos UGC (solo en desarrollo); con `id`, ese trabajo
  | { kind: 'imagenes'; imagenId?: string } // estudio de Imágenes, o el editor de una
  /** Redes: la producción, Ideas, las publicaciones, el calendario y las cuentas (`CentroRedes.tsx`). */
  | { kind: 'redes'; apartado?: ApartadoRedes; canalId?: string }
  | { kind: 'comunidad'; perfil?: boolean; miembro?: string } // comunidad; `perfil`, «Mi perfil» (su propia página); `miembro`, el perfil de otro
  | { kind: 'admin'; pestana?: PestanaAdmin } // Administrador, solo en la computadora del creador
  /** La revisión de YouTube (`youtube-ruta.ts`): `volver` es la vista de donde se abrió. */
  | { kind: 'youtube'; cardId?: string; ruta?: string; volver: string }

/** Lo que se escribió en un hilo nuevo sin mandarlo. Vive en localStorage hasta que se manda o se borra. */
type Saved = Draft & { cardId: string; at: number }

const filled = (d?: Draft) => !!d && (!!d.text.trim() || !!d.images.length)

/** Lo que se está escribiendo en un borrador y aún no pasa a los demás. */
type Escrito = { id: string; cardId: string; d: Draft }
/** Los borradores con lo escrito dentro. */
function conEscrito(all: Record<string, Saved>, { id, cardId, d }: Escrito): Record<string, Saved> {
  const old = all[id]
  // Abrirlo no lo cambia: así no salta al principio de la lista solo por mirarlo.
  if (old ? old.html === d.html && old.images.length === d.images.length : !filled(d)) return all
  return { ...all, [id]: { ...old, ...d, cardId, at: Date.now() } }
}
/** Cuánto lleva quieto un hilo antes de archivarse solo (ver «Archivado automático» en App). */
const QUIETO = 12 * 3600_000
const newId = () => Math.random().toString(36).slice(2, 10)

/** La vista sale del hash (#/s/<id>, #/d/<id>, #/new/<card>), así sobrevive a las recargas de cuando la app se edita sola. */
function readHash(): View {
  if (/^#\/youtube(?:\?|$)/.test(location.hash)) {
    const p = new URLSearchParams(location.hash.split('?')[1] ?? '')
    const origen = p.get('volver') ?? ''
    return {kind: 'youtube', cardId: p.get('cardId') || undefined, ruta: p.get('ruta') || undefined, volver: origen.startsWith('#/') && !origen.startsWith('#/youtube') ? origen : '#/redes'}
  }
  const [, kind, id, apartado, origen] = location.hash.split('/')
  if (kind === 's' && id) return { kind: 'session', id }
  if (kind === 'd' && id) return { kind: 'draft', id }
  if (kind === 'opciones') return { kind: 'opciones', seccion: id, apartado, volverUgc: id === 'creacion' && apartado === 'flow' && ID_UGC.test(origen ?? '') ? origen : undefined }
  if (kind === 'ideas') return VENTA ? { kind: 'redes' } : { kind: 'redes', apartado: 'ideas', canalId: id || undefined }
  if (kind === 'mis-videos') return { kind: 'videos', estilo: id || undefined }
  if (kind === 'estilos') return { kind: 'estilos' }
  if (kind === 'redes') {
    const seccion = apartadoRedes(id)
    return VENTA && seccion === 'ideas' ? { kind: 'redes' }
      : { kind: 'redes', apartado: seccion, canalId: seccion === 'ideas' ? apartado || undefined : undefined }
  }
  if (kind === 'modelos-ugc') return { kind: 'modelosugc', id: ID_UGC.test(id ?? '') ? id : undefined } // modelos UGC
  if (kind === 'modelos-3d') return { kind: 'modelos3d', modeloId: id === 'editar' && apartado && /^[\w-]+$/.test(apartado) ? apartado : undefined } // modelos 3D
  if (kind === 'imagenes') return { kind: 'imagenes', imagenId: id === 'editar' ? apartado : undefined }
  if (kind === 'comunidad' || kind === 'mejoras') return { kind: 'comunidad', ...(id === 'perfil' ? { perfil: true } : id === 'miembro' && /^[a-z0-9]+$/.test(apartado ?? '') ? { miembro: apartado } : {}) } // comunidad (antes, Mejoras)
  if (kind === 'admin') return { kind: 'admin', pestana: esPestanaAdmin(id) ? id : undefined }
  return { kind: 'new', cardId: kind === 'new' ? id : undefined }
}

/** Fuera del componente: la misma función siempre, para que el Administrador memorizado no se vuelva a pintar. */
const irAPestanaAdmin = (pestana: PestanaAdmin) => go({ kind: 'admin', pestana })

function go(view: View) {
  if (view.kind === 'estilos') {
    location.hash = '/estilos'
    return
  }
  if (view.kind === 'youtube') {
    location.hash = `/youtube?${new URLSearchParams({volver: view.volver, ...(view.cardId ? {cardId: view.cardId} : {}), ...(view.ruta ? {ruta: view.ruta} : {})})}`
    return
  }
  if (view.kind === 'redes') {
    location.hash = rutaRedes(view.apartado, view.canalId)
    return
  }
  if (view.kind === 'imagenes') {
    location.hash = view.imagenId ? rutaEditorImagen(view.imagenId) : '/imagenes'
    return
  }
  location.hash =
    view.kind === 'session'
      ? `/s/${view.id}`
      : view.kind === 'draft'
        ? `/d/${view.id}`
        : view.kind === 'opciones'
          ? `/opciones${view.seccion ? `/${view.seccion}${view.apartado ? `/${view.apartado}` : ''}` : ''}`
          : view.kind === 'videos'
            ? `/mis-videos${view.estilo ? `/${view.estilo}` : ''}`
            : view.kind === 'modelosugc' // modelos UGC
              ? `/modelos-ugc${view.id ? `/${view.id}` : ''}`
            : view.kind === 'modelos3d' // modelos 3D
              ? view.modeloId ? rutaEditor3D(view.modeloId) : '/modelos-3d'
              : view.kind === 'comunidad' // comunidad
              ? `/comunidad${view.perfil ? '/perfil' : view.miembro ? `/miembro/${view.miembro}` : ''}`
              : view.kind === 'admin'
              ? `/admin${view.pestana ? `/${view.pestana}` : ''}`
              : view.cardId
              ? `/new/${view.cardId}`
              : '/'
}

export function App() {
  const [view, setView] = useState<View>(readHash)
  const pagina = useRef<HTMLElement>(null)
  useTransicionApartado(pagina, view.kind === 'session' ? 'hilo' : JSON.stringify(view))
  const [cards, setCards] = useState<Card[]>([])
  const [models, setModels] = useState<Model[]>([])
  const [sessions, setSessions] = useState<SessionMeta[]>([])
  // Los eventos de cada hilo no viven aquí sino en `eventos.ts`: llegan muchas veces por segundo y solo los pinta el abierto.
  // En qué fase va cada video, para la barra lateral. Lo manda el servidor cuando cambia (`server/avances.ts`).
  const [avances, setAvances] = useState<Record<string, AvanceCorto>>({}) // avance
  const abierto = useRef<string | null>(null) // panel de etapas: el hilo abierto, para el WebSocket
  const socket = useRef<WebSocket | null>(null)
  const [connected, setConnected] = useState(false)
  const [falloEstado, setFalloEstado] = useState('')
  const [app, setApp] = useState('')
  const [menu, setMenu] = useState<{ session: SessionMeta; x: number; y: number } | null>(null)
  // El hilo que se renombra en su fila de la barra lateral.
  const [renombrando, setRenombrando] = useState<string | null>(null)
  // La barra lateral plegada en una columna de iconos (Ctrl+B, o sola en una ventana estrecha).
  const [plegado, setPlegado] = useStored<Plegado>('barraPlegada', {})
  const [avisosEstilos, setAvisosEstilos] = useStored('avisosCambiosEstilos', true)
  const [plegada, plegar] = useBarraPlegada(plegado, setPlegado)
  // Al plegar o desplegar, cada opción de la barra entra con un rebote, una tras otra (`barra-boom` en Barra.css).
  const appRef = useRef<HTMLDivElement>(null)
  const plegadaAntes = useRef(plegada)
  useLayoutEffect(() => {
    const el = appRef.current
    if (!el || plegadaAntes.current === plegada) return
    plegadaAntes.current = plegada
    delete el.dataset.boom
    void el.offsetWidth
    el.dataset.boom = ''
    const fin = setTimeout(() => delete el.dataset.boom, 1000)
    return () => clearTimeout(fin)
  }, [plegada])
  // Qué destinos salen en la barra, y los grupos que cada quien armó (Opciones → Barra lateral).
  const [barraGuardada, setBarra] = useStored<AjusteBarra>('barraDestinos', BARRA_INICIAL)
  const barra = useMemo(() => limpiarBarra(barraGuardada), [barraGuardada])
  const filasDestinos = useMemo(() => filasBarra(barra), [barra])
  const [gruposAbiertos, setGruposAbiertos] = useStored<string[]>('barraGruposAbiertos', [])
  const [showArchived, setShowArchived] = useState(false)
  // Con hilos seleccionados (aunque sea ninguno), un clic en un hilo lo marca en vez de abrirlo.
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [anchor, setAnchor] = useState('')
  // La altura donde empezó la selección: el globo de acciones aparece ahí.
  const [pickY, setPickY] = useState(0)
  const [drafts, setDrafts] = useState<Record<string, Saved>>(() => {
    try {
      return JSON.parse(localStorage.getItem('drafts') ?? '{}')
    } catch {
      return {}
    }
  })
  useEffect(() => localStorage.setItem('drafts', JSON.stringify(drafts)), [drafts])
  // Lo que escribes espera aquí a que pares un momento (o un segundo, si no paras): pasarlo a `drafts` dibuja la app entera,
  // y con cada tecla se notaba. `asentar` lo pasa ya: va antes de cambiar de vista, de chat o de card.
  const escrito = useRef<Escrito & { desde: number; reloj: ReturnType<typeof setTimeout> }>(undefined)
  const asentar = () => {
    const e = escrito.current
    olvidarEscrito()
    if (e) setDrafts((all) => conEscrito(all, e))
  }
  const olvidarEscrito = () => {
    clearTimeout(escrito.current?.reloj)
    escrito.current = undefined
  }
  const escribir = (e: Escrito) => {
    if (escrito.current && escrito.current.id !== e.id) asentar()
    clearTimeout(escrito.current?.reloj)
    const desde = escrito.current?.desde ?? Date.now()
    escrito.current = { ...e, desde, reloj: setTimeout(asentar, Math.max(0, Math.min(250, desde + 1000 - Date.now()))) }
  }
  const alDia = useRef(drafts)
  alDia.current = drafts
  useEffect(() => {
    // Al cerrar o recargar ya no da tiempo a dibujar: se guarda directo.
    const guardar = () => void (escrito.current && localStorage.setItem('drafts', JSON.stringify(conEscrito(alDia.current, escrito.current))))
    const alOcultar = () => document.hidden && guardar()
    addEventListener('pagehide', guardar)
    document.addEventListener('visibilitychange', alOcultar)
    return () => (removeEventListener('pagehide', guardar), document.removeEventListener('visibilitychange', alOcultar))
  }, [])
  // El hilo nuevo en blanco también escribe en un borrador, que solo sale en la lista cuando lo dejas a medias. Se
  // recuerda también al cerrar Sloth: al volver, lo que escribías sigue en el campo, no en «Borradores».
  const [freshId, setFreshId] = useState(() => sessionStorage.getItem('fresh') || localStorage.getItem('fresh') || newId())
  useEffect(() => (sessionStorage.setItem('fresh', freshId), localStorage.setItem('fresh', freshId)), [freshId])
  const draftId = view.kind === 'draft' ? view.id : view.kind === 'new' ? freshId : null

  useEffect(() => {
    // En el celular la barra desplegada va encima de todo: al elegir algo se pliega sola, como en una app de teléfono.
    const onHash = () => (asentar(), setView(readHash()), matchMedia('(max-width: 760px)').matches && plegar(true))
    addEventListener('hashchange', onHash)
    return () => removeEventListener('hashchange', onHash)
  }, [])

  useEffect(() => {
    let ws: WebSocket
    let retry: ReturnType<typeof setTimeout>
    let espera = 800
    const connect = () => {
      ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`)
      socket.current = ws
      ws.onopen = async () => {
        const socket = ws
        socket.send(JSON.stringify({ type: 'subscribe', sessionId: abierto.current }))
        setConnected(true)
        dispatchEvent(new CustomEvent('sloth-conexion', { detail: true }))
        try {
          const state = await api('/api/state')
          espera = 800
          setCards(state.cards)
          // Los modelos pueden llegar después, por el WebSocket: una lista vacía no tapa la que ya llegó.
          if (state.models.length) setModels(state.models)
          setApp(state.app)
          setSessions(state.sessions)
          setAvances(state.avances ?? {}) // avance
          eventos.conexion(true)
          setFalloEstado('')
          // Mientras no hubo conexión no llegaron avisos: los paneles de etapas vuelven a leer su avance.
          dispatchEvent(new CustomEvent('sloth-etapas')) // panel de etapas
        } catch (e) {
          // Sin el estado la app se queda vacía: se dice abajo en la barra y se vuelve a intentar al reconectar.
          setFalloEstado(`No se pudo leer el estado de Sloth: ${e instanceof Error ? e.message : String(e)}`)
          socket.close()
        }
      }
      ws.onclose = (e) => {
        setConnected(false)
        // Desde la web, `ConexionWeb` lo dice si tarda (4001: este dispositivo se quitó en Opciones).
        dispatchEvent(new CustomEvent('sloth-conexion', { detail: e.code === 4001 ? 'quitado' : false }))
        eventos.conexion(false)
        // Si este dispositivo fue revocado (4001), no tiene sentido seguir reintentando.
        if (e.code === 4001) return
        retry = setTimeout(connect, espera)
        espera = Math.min(espera * 2, 10_000)
      }
      ws.onmessage = (msg) => {
        let push: ServerPush
        try {
          push = JSON.parse(msg.data) as ServerPush
        } catch {
          return
        }
        if (push.type === 'cards') setCards(push.cards)
        if (push.type === 'models') setModels(push.models)
        // La sección Ideas escucha sus avisos (cada paso de la investigación, lo que escribe Claude) donde esté.
        if (push.type === 'ideas') dispatchEvent(new CustomEvent('sloth-ideas', { detail: push })) // ideas
        if (push.type === 'comunidad') dispatchEvent(new CustomEvent('sloth-comunidad')) // comunidad
        if (push.type === 'carga') dispatchEvent(new CustomEvent('sloth-carga', { detail: push.aviso })) // aviso de sobrecarga
        if (push.type === 'redes') {
          dispatchEvent(new CustomEvent('sloth-redes', { detail: push.aviso }))
          if (push.acabo) avisarTanda(push.acabo)
        } // redes
        // Cambió la carpeta de un hilo: su panel de etapas vuelve a leer su avance.
        if (push.type === 'etapas') dispatchEvent(new CustomEvent('sloth-etapas', { detail: push.sessionId })) // panel de etapas
        if (push.type === 'avance') setAvances((all) => ({ ...all, [push.sessionId]: push.avance })) // avance
        if (push.type === 'session') {
          eventos.cambio(push.session.id)
          setSessions((list) => [push.session, ...list.filter((s) => s.id !== push.session.id)].sort((a, b) => b.updatedAt - a.updatedAt))
        }
        if (push.type === 'removed') {
          setSessions((list) => list.filter((s) => s.id !== push.sessionId))
          eventos.quitar(push.sessionId)
          localStorage.removeItem(respuesta(push.sessionId))
        }
        // Panel de etapas: lo que va escribiendo cada `Write`, solo del hilo abierto, que es el único que lo pinta.
        if (push.type === 'draft') eventos.escrito(push.sessionId, push.draft)
        if (push.type === 'events') eventos.llegan(push.sessionId, push)
      }
    }
    connect()
    return () => {
      clearTimeout(retry)
      ws.onclose = null
      ws.close()
    }
  }, [])

  // Los chats de un modelo 3D se abren en su editor (`Modelos3D.tsx`), no como un hilo suelto.
  const chats3D = useMemo(() => chatsPorModelo3D(sessions), [sessions])
  const destino3D = view.kind === 'session' ? sessions.find((s) => s.id === view.id)?.modelo3d : undefined
  useEffect(() => {
    if (destino3D) location.replace(rutaEditor3D(destino3D.editando ?? destino3D.resultado))
  }, [destino3D])
  const grupo3D = view.kind === 'modelos3d' && view.modeloId ? chats3D.get(view.modeloId) : undefined
  // El chat de un modelo UGC: su página dice cuál está abierto, porque el servidor solo manda los eventos de ese.
  const [hiloUgc, setHiloUgc] = useState<string | null>(null)
  const openId = view.kind === 'session' ? view.id : view.kind === 'modelosugc' ? hiloUgc : grupo3D?.[0]?.id ?? null
  abierto.current = openId
  // El servidor manda los eventos del hilo abierto. El que se deja se guarda para volver, si no trabaja (`eventos.ts`).
  const deSesiones = useRef(sessions)
  deSesiones.current = sessions
  useEffect(() => {
    if (socket.current?.readyState === WebSocket.OPEN) socket.current.send(JSON.stringify({ type: 'subscribe', sessionId: openId }))
    eventos.abrir(openId, (id) => {
      const meta = deSesiones.current.find((s) => s.id === id)
      return !!(meta?.running || meta?.background?.length)
    })
  }, [openId])

  // Lo último que se vio de cada hilo. `updatedAt` solo cambia al empezar o acabar un turno, así que si es más
  // nuevo que lo visto, el hilo terminó sin que lo miraras. Lo anterior a la primera vez cuenta como visto.
  const [seen, setSeen] = useStored<{ since: number; at: Record<string, number> }>('seen', { since: Date.now(), at: {} })
  const openUpdated = sessions.find((s) => s.id === openId)?.updatedAt
  useEffect(() => {
    if (openId && openUpdated && openUpdated > (seen.at[openId] ?? 0)) setSeen({ ...seen, at: { ...seen.at, [openId]: openUpdated } })
  }, [openId, openUpdated])
  const finished = (s: SessionMeta) => !s.running && !s.background?.length && s.id !== openId && s.updatedAt > (seen.at[s.id] ?? seen.since)
  // Avisos: la notificación y el tono cuando algo acaba mientras miras otra cosa, y en el título los del punto verde.
  useAvisos({ sessions, cards, openId, sinVer: sessions.filter((s) => !s.archived && finished(s)).length, abrir: (id) => go({ kind: 'session', id }) })

  // Archivado automático: lo que hacías a mano con casi todos los hilos. Vive aquí y no en el servidor porque «ya lo
  // viste» es de este navegador (`seen`). Un hilo se archiva solo si cumple todo: su card no tiene estudio (Sloth, Ideas:
  // los videos se siguen en su estudio), ya lo viste (sin el punto verde), no trabaja ni espera nada, su último turno
  // acabó bien (`acaboBien`, del servidor) y lleva 12 h quieto. Tampoco el que miras ni uno con una respuesta a medio
  // escribir. Se desarchiva como siempre y entonces se queda: `archivadosSolos` guarda el `updatedAt` con el que se
  // archivó, y solo vuelve a contar si el hilo tiene otro turno.
  const [archivadosSolos, setArchivadosSolos] = useStored<Record<string, number>>('archivadosSolos', {})
  const [ahora, setAhora] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 10 * 60_000)
    return () => clearInterval(t)
  }, [])
  useEffect(() => {
    if (!connected) return
    const quietos = sessions.filter((s) => {
      const card = cardOf(s.cardId)
      if (!card || esDeEstudio(card) || s.archived || s.id === openId || archivadosSolos[s.id] === s.updatedAt) return false
      if (s.running || s.background?.length || s.pendiente || s.acaboBien !== true) return false
      return s.updatedAt <= (seen.at[s.id] ?? seen.since) && ahora - s.updatedAt >= QUIETO && !localStorage.getItem(respuesta(s.id))
    })
    if (!quietos.length) return
    const vivos = Object.entries(archivadosSolos).filter(([id]) => sessions.some((s) => s.id === id))
    setArchivadosSolos(Object.fromEntries([...vivos, ...quietos.map((s) => [s.id, s.updatedAt] as const)]))
    for (const s of quietos) api(`/api/sessions/${s.id}/archive`, { archived: true }).catch(() => {}) // se reintenta tras su próximo turno
  }, [sessions, cards, seen, ahora, connected, openId])

  // Al cambiar de vista: si el hilo nuevo quedó a medias, pasa a la lista y el próximo empieza en blanco. Los borradores
  // vacíos que no están abiertos se tiran.
  const left = useRef(draftId)
  useEffect(() => {
    if (left.current === freshId && draftId !== freshId && filled(drafts[freshId])) setFreshId(newId())
    left.current = draftId
    setDrafts((all) => {
      const keep = Object.entries(all).filter(([id, d]) => id === draftId || filled(d))
      return keep.length === Object.keys(all).length ? all : Object.fromEntries(keep)
    })
  }, [draftId])

  /**
   * «Nuevo chat» con algo escrito guarda lo escrito como borrador y abre uno en blanco. Siempre es otro inicio: con el mismo,
   * la galería de un estilo seguía en el sitio de las cards.
   */
  function abrirChatDeEstilo(cardId?: string) {
    asentar()
    setFreshId(newId())
    go({ kind: 'new', cardId })
  }
  const newChat = () => abrirChatDeEstilo()

  // Un borrador que pide otra parte de la app (adaptar o revisar un estilo, `abrirBorrador`): se revisa antes de mandarlo.
  useEffect(() => {
    const abrir = (e: Event) => {
      const { cardId, texto } = (e as CustomEvent<{ cardId: string; texto: string }>).detail
      const id = newId()
      setDrafts((all) => ({ ...all, [id]: { text: texto, html: textoAHtml(texto), images: [], cardId, at: Date.now() } }))
      go({ kind: 'draft', id })
    }
    // El hilo donde tu agente revisó un estilo de la comunidad (`abrirHilo`).
    const hilo = (e: Event) => go({ kind: 'session', id: (e as CustomEvent<string>).detail })
    addEventListener('sloth-borrador', abrir)
    addEventListener('sloth-hilo', hilo)
    return () => (removeEventListener('sloth-borrador', abrir), removeEventListener('sloth-hilo', hilo))
  }, []) // estilos compartidos

  function dropDraft(id: string) {
    if (escrito.current?.id === id) olvidarEscrito()
    setDrafts(({ [id]: _, ...rest }) => rest)
    if (view.kind === 'draft' && view.id === id) go({ kind: 'new' })
  }

  // Los hilos de Ideas, los de «Nuevo modelo» y los que revisan un estilo son de una card que no sale en el inicio: les da su icono.
  const cardOf = (id: string) => cards.find((c) => c.id === id) ?? [IDEAS_CARD, CANAL_CARD, MODELO3D_CARD, MODELOUGC_CARD, REVISION_CARD, PUBLICACIONES_CARD].find((c) => c.id === id)
  // Antes de dibujar: las etiquetas de hilo del compositor y de las burbujas lo leen al pintarse.
  threadIcons.clear()
  for (const s of sessions) {
    const icon = cardOf(s.cardId)?.icon
    if (icon) threadIcons.set(s.id, icon)
  }
  const archived = sessions.filter((s) => s.archived)
  // Los videos de un lote van juntos, donde cae el más reciente. Los de un proyecto, en su carpeta (`Proyectos.tsx`).
  const agrupar = (hilos: SessionMeta[]) => {
    const lista: (SessionMeta | SessionMeta[])[] = []
    const lotes = new Map<string, SessionMeta[]>()
    for (const s of hilos) {
      // De los chats de un mismo modelo 3D, la barra enseña solo el más nuevo: los demás están en su editor.
      if (s.modelo3d && chats3D.get(s.modelo3d.resultado)?.[0]?.id !== s.id) continue
      if (!s.lote) {
        lista.push(s)
        continue
      }
      let grupo = lotes.get(s.lote.id)
      if (!grupo) lotes.set(s.lote.id, (grupo = [])), lista.push(grupo)
      grupo.push(s)
    }
    return lista
  }
  const lista = agrupar(sessions.filter((s) => !s.archived && !s.proyecto))
  const proyectos = proyectosDe(sessions).map((p) => ({ ...p, items: agrupar(p.hilos) }))
  const [proyectosAbiertos, setProyectosAbiertos] = useStored<Record<string, boolean>>('proyectos', {})
  /** Una carpeta, abierta si la abriste o si el hilo que miras está en ella. */
  const abiertoProyecto = (p: { nombre: string; hilos: SessionMeta[] }) => proyectosAbiertos[p.nombre] ?? p.hilos.some((s) => s.id === openId)
  // El + de una carpeta: el chat nuevo nace en ella. Se olvida al salir del chat nuevo.
  const [proyectoNuevo, setProyectoNuevo] = useState<string | null>(null)
  useEffect(() => {
    if (view.kind !== 'new') setProyectoNuevo(null)
  }, [view.kind])
  const [abiertos, setAbiertos] = useStored<Record<string, boolean>>('lotes', {})
  /** Un lote con sus videos en orden. Abierto si lo abriste, o si el hilo que miras es de este lote. */
  const delLote = (grupo: SessionMeta[]) => {
    const videos = [...grupo].sort((a, b) => a.lote!.n - b.lote!.n)
    const id = videos[0].lote!.id
    return { id, videos, abierto: abiertos[id] ?? videos.some((s) => s.id === openId) }
  }
  // La lista por fechas. Va de lo más nuevo a lo más viejo, así que cada sección empieza donde cambia el día.
  const secciones: { nombre: string; items: typeof lista }[] = []
  for (const x of lista) {
    const nombre = cuando(Array.isArray(x) ? Math.max(...x.map((s) => s.updatedAt)) : x.updatedAt)
    if (secciones.at(-1)?.nombre !== nombre) secciones.push({ nombre, items: [] })
    secciones.at(-1)!.items.push(x)
  }

  // Buscar: entre todos los hilos, también los archivados y los de cada lote, por su título o el de su card, sin
  // importar tildes. Ctrl+K lleva al campo, y despliega la barra si estaba plegada; Escape lo vacía. Plegada, la lista no
  // se filtra: no se ve qué se busca.
  const [busca, setBusca] = useState('')
  const campoBusca = useRef<HTMLInputElement>(null)
  // comunidad: tus avisos sin leer, junto a «Comunidad». Se piden cada 2 minutos mientras se ve Sloth, cada 10 con la
  // ventana oculta (un anuncio avisa aunque no la estés mirando), y al leerlos. Si subieron, se mira si hay un anuncio.
  // Con ellos llega lo que ganaste en la rifa, que sale a toda la pantalla (`GanasteRifa`).
  const [avisosComunidad, setAvisosComunidad] = useState(0)
  // Los estilos tuyos de la comunidad a los que les falta algo para estar en la tienda (`marcarIncompletos`).
  const [incompletos, setIncompletos] = useState(incompletosGuardados)
  useEffect(() => {
    const oir = (e: Event) => setIncompletos((e as CustomEvent<number>).detail)
    addEventListener('sloth-estilos-incompletos', oir)
    return () => removeEventListener('sloth-estilos-incompletos', oir)
  }, [])
  const esCreador = useEsCreador()
  useEffect(() => {
    let sabidos = 0
    let pedida = 0
    let mirados = false
    const pedir = async () => {
      if (document.visibilityState !== 'visible' && Date.now() - pedida < 600_000) return
      pedida = Date.now()
      try {
        const { sinLeer, rifa } = await api<{ sinLeer: number; rifa?: RifaGanada }>('/api/comunidad/avisos?cuenta')
        setAvisosComunidad(sinLeer)
        if (rifa) avisarGanasteRifa(rifa)
        // Lo que la revisión contesta de un estilo tuyo llega como un aviso más: al abrir y con cada aviso nuevo se mira si
        // alguno se revisó y no se aprobó, para decirlo donde se ve (`EstiloRevisado.tsx`).
        if (!mirados || sinLeer > sabidos) pedirRevisados()
        mirados = true
        if (sinLeer > sabidos) {
          const { avisos } = await api<{ avisos: AvisoComunidad[] }>('/api/comunidad/avisos')
          avisarAnuncio(avisos, abrirPublicacion)
          // A un estilo tuyo le falta algo para estar en la tienda: «Comunidad» va en rojo hasta que lo completes.
          const faltan = avisos.filter((a) => a.tipo === 'incompleto' && !a.leido).length
          if (faltan) marcarIncompletos(faltan)
        }
        sabidos = sinLeer
      } catch {
        // Sin conexión o sin cuenta: se vuelve a pedir.
      }
    }
    const inicial = setTimeout(pedir, 12_000)
    const t = setInterval(pedir, 120_000)
    addEventListener('sloth-comunidad-avisos', pedir)
    return () => (clearTimeout(inicial), clearInterval(t), removeEventListener('sloth-comunidad-avisos', pedir))
  }, [])
  const buscar = () => (plegar(false), setTimeout(() => campoBusca.current?.focus()))
  // Un chat nuevo desde cualquier parte, con el cursor ya en su campo: Alt+N en Windows y Linux (también en un navegador,
  // que no lo usa); en Mac, Cmd+N (en la ventana de Sloth: Opción+N escribe la ñ). Y Ctrl+Mayús+O, el de ChatGPT y
  // Gemini. Ctrl+N también, en la ventana de Sloth (un navegador lo guarda para abrir otra ventana).
  const alNuevo = useRef(newChat)
  alNuevo.current = newChat
  /** «Nuevo chat» ya se abrió al apretar el ratón: el clic de cuando suelta no abre otro. */
  const abrioAlApretar = useRef(false)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tecla = e.key.toLowerCase()
      if ((e.ctrlKey || e.metaKey) && tecla === 'k') e.preventDefault(), buscar()
      if (e.repeat || e.defaultPrevented) return
      // En Mac, Cmd: Ctrl+N es «bajar una línea» en un campo de texto.
      const mando = MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey
      // Por la tecla o por su sitio: algunos teclados (y lo que teclea un programa) no traen `code`.
      const altN = !MAC && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && (e.code === 'KeyN' || tecla === 'n')
      const ctrlN = mando && !e.altKey && !e.shiftKey && tecla === 'n'
      const ctrlMayusO = mando && !e.altKey && e.shiftKey && tecla === 'o'
      if (altN || ctrlN || ctrlMayusO) e.preventDefault(), alNuevo.current()
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
  const q = plegada ? '' : sinTildes(busca.trim())
  const encontrados = q ? sessions.filter((s) => sinTildes(`${s.title} ${cardOf(s.cardId)?.title ?? ''}`).includes(q)) : []

  /**
   * Marca o desmarca un hilo; con Mayús marca todos los que hay a la vista desde el último que tocaste. El tramo va en el
   * orden en que se ven: los de un lote plegado no están, y si no, «Eliminar» borraba hilos que no se veían.
   */
  function pick(id: string, range: boolean) {
    const next = new Set(selected)
    const visibles = (items: typeof lista) =>
      items.flatMap((x) => {
        if (!Array.isArray(x)) return [x]
        const lote = delLote(x)
        return lote.abierto ? lote.videos : []
      })
    const order = (
      q
        ? encontrados
        : [
            ...proyectos.flatMap((p) => (abiertoProyecto(p) ? visibles(p.items) : [])),
            ...secciones.flatMap((sec) => visibles(sec.items)),
            ...(showArchived ? archived : [])
          ]
    ).map((s) => s.id)
    const [a, b] = [order.indexOf(anchor), order.indexOf(id)]
    if (range && a >= 0 && b >= 0) order.slice(Math.min(a, b), Math.max(a, b) + 1).forEach((i) => next.add(i))
    else if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
    setAnchor(id)
  }

  // Lo que hacen las filas, siempre las mismas funciones (las filas van memorizadas) y con lo de ahora.
  const alFila = useRef<AccionesFila>(null as never)
  alFila.current = {
    clic(s, e) {
      if (!selected && !e.ctrlKey && !e.metaKey) return go(s.modelo3d ? { kind: 'modelos3d', modeloId: s.modelo3d.editando ?? s.modelo3d.resultado } : { kind: 'session', id: s.id })
      if (!selected) setPickY(e.clientY)
      pick(s.id, e.shiftKey)
    },
    // Doble clic: renombrarlo ahí mismo. Sus dos clics ya lo abrieron. Seleccionando (o con Ctrl o Mayús), cada clic
    // marca o desmarca, y el doble clic no hace nada más. Con la barra plegada no se ve el título: tampoco.
    doble: (s, e) => void (!selected && !plegada && !e.ctrlKey && !e.metaKey && !e.shiftKey && setRenombrando(s.id)),
    menu: (s, e) => setMenu({ session: s, x: e.clientX, y: e.clientY }),
    renombrado: () => setRenombrando(null)
  }
  const accionesFila = useMemo<AccionesFila>(
    () => ({
      clic: (s, e) => alFila.current.clic(s, e),
      doble: (s, e) => alFila.current.doble(s, e),
      menu: (s, e) => alFila.current.menu(s, e),
      renombrado: () => alFila.current.renombrado()
    }),
    []
  )
  const row = (s: SessionMeta) => (
    <FilaHilo
      key={s.id}
      s={s}
      icono={s.imagenEstudio ? 'imagen' : (cardOf(s.cardId)?.icon ?? '•')}
      activa={openId === s.id && !selected}
      marcada={selected ? selected.has(s.id) : undefined}
      plegada={plegada}
      avance={avances[s.id]}
      terminada={finished(s)}
      renombrando={renombrando === s.id}
      acciones={accionesFila}
    />
  )
  /** Un hilo suelto o un lote, en la lista por fechas o en su carpeta. */
  const item = (x: SessionMeta | SessionMeta[]) => {
    if (!Array.isArray(x)) return row(x)
    const { id, videos, abierto } = delLote(x)
    return <LoteFila key={id} videos={videos} card={cardOf(videos[0].cardId)} abierto={abierto} onToggle={() => setAbiertos({ ...abiertos, [id]: !abierto })} fila={row} vista={vistaDeLote(videos, avances)} />
  }
  const lastCard = () => cardOf(localStorage.getItem('card') ?? '') ?? cards[0]
  const cardSolicitada = view.kind === 'new' ? view.cardId : view.kind === 'draft' ? drafts[view.id]?.cardId : undefined
  const creador = cardOf(NUEVO_ESTILO)
  const nuevoEstiloSinCard = cardSolicitada === NUEVO_ESTILO && !creador
  const newCard = draftId && !nuevoEstiloSinCard ? (cardOf(cardSolicitada ?? '') ?? lastCard()) : undefined
  const cardNotificaciones = newCard ?? (view.kind === 'session' ? cardOf(sessions.find((s) => s.id === view.id)?.cardId ?? '') : undefined) ?? lastCard()
  const skillNotificaciones = cardNotificaciones?.etapas ? cardNotificaciones.skill : undefined
  const destinoActivo = (id: DestinoId) => (id === 'redes' ? view.kind === 'redes' || view.kind === 'youtube' : view.kind === id)
  /** Un destino de la barra; `i` es su turno en la animación de plegar y desplegar. */
  const botonDestino = (id: DestinoId, i: number) => {
    const d = destinoDe(id)
    const activo = destinoActivo(id)
    // A un estilo tuyo le falta algo para estar en la tienda: la Comunidad lo dice.
    const falta = id === 'comunidad' && incompletos > 0
    return (
      <button key={id} data-destino={id} style={{ '--i': i } as CSSProperties} className={`new-chat${activo ? ' active' : ''}${falta ? ' falta' : ''}`}
        aria-current={activo ? 'page' : undefined} onClick={() => (location.hash = d.ruta.slice(1))}
        title={falta ? 'A un estilo tuyo le falta algo para estar en la tienda: entra a Estilos y complétalo' : plegada ? d.nombre : undefined}>
        <span className="new-chat-icon"><Icono de={d.icono} /></span> {d.nombre}
        {id === 'comunidad' && (avisosComunidad > 0 || falta) && (
          <span className="nav-cuenta" title={avisosComunidad ? `${avisosComunidad} ${avisosComunidad === 1 ? 'aviso' : 'avisos'} sin leer` : undefined}>
            {avisosComunidad > 99 ? '99+' : avisosComunidad || '!'}
          </span>
        )}
      </button>
    )
  }
  const shownDrafts = Object.entries(drafts)
    .filter(([id, d]) => filled(d) && !(id === freshId && view.kind === 'new'))
    .sort(([, a], [, b]) => b.at - a.at)

  return (
    <div ref={appRef} className={`app${plegada ? ' plegada' : ''}`}>
      <aside className="sidebar" aria-label="Barra lateral">
        {/* Plegada, cada botón es su icono y dice qué es al pasar el ratón; los textos se esconden en Barra.css. */}
        <div className="brand-fila">
          <button className="brand" onClick={newChat} title={plegada ? 'Nuevo chat' : undefined}>
            <img src="/icon.svg" alt="" /> Sloth
          </button>
          <Notificaciones key={skillNotificaciones ?? ''} skill={skillNotificaciones} />
          <button className="plegar" title={plegada ? 'Desplegar la barra (Ctrl+B)' : 'Plegar la barra (Ctrl+B)'} aria-expanded={!plegada} onClick={() => plegar(!plegada)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="5" width="18" height="14" rx="2" />
              <path d="M9 5v14" />
            </svg>
          </button>
        </div>
        {/* Abre al apretar, como los menús del sistema; con el teclado (Enter, espacio), al soltar. */}
        <button
          className={`new-chat barra-nuevo${view.kind === 'new' ? ' active' : ''}`}
          onPointerDown={(e) => {
            // Con el dedo o el lápiz, abre al soltar (el clic); con el ratón, ya.
            abrioAlApretar.current = e.button === 0 && e.pointerType === 'mouse'
            if (abrioAlApretar.current) newChat()
          }}
          onClick={(e) => {
            // Con el teclado (detail 0) o con el dedo, abre aquí.
            if (e.detail === 0 || !abrioAlApretar.current) newChat()
            abrioAlApretar.current = false
          }}
          title={`${plegada ? 'Nuevo chat · ' : ''}${MAC ? 'Cmd N' : 'Alt N'}`}
          aria-keyshortcuts={MAC ? 'Meta+N Meta+Shift+O' : 'Alt+N Control+Shift+O'}
        >
          <span className="new-chat-icon">
            <Icono de="mas" />
          </span>{' '}
          Nuevo chat
        </button>
        {/* Qué destinos salen, sueltos o dentro de un grupo que se abre, lo elige cada quien en Opciones → Barra lateral. */}
        <nav className="barra-destinos" aria-label="Navegación principal">
        {filasDestinos.sueltos.map((id, i) => botonDestino(id, i + 1))}
        {filasDestinos.grupos.map((g, n) => {
          const abierto = gruposAbiertos.includes(g.id)
          return (
            <div key={g.id} className={`barra-grupo${abierto ? ' abierto' : ''}`} style={{ '--i': filasDestinos.sueltos.length + n + 1 } as CSSProperties}>
              <button
                className={`new-chat barra-grupo-boton${!abierto && g.destinos.some(destinoActivo) ? ' active' : ''}`}
                aria-expanded={abierto}
                title={plegada ? g.nombre || 'Grupo' : undefined}
                onClick={() => setGruposAbiertos(abierto ? gruposAbiertos.filter((x) => x !== g.id) : [...gruposAbiertos, g.id])}
              >
                <span className="new-chat-icon"><Icono de="carpeta" /></span> {g.nombre || 'Grupo'}
              </button>
              <div className="barra-grupo-items"><div>{g.destinos.map((id) => botonDestino(id, 0))}</div></div>
            </div>
          )
        })}
        <RevisadosEnMenu /> {/* un estilo tuyo que se revisó y no se aprobó */}
        {/* Administrador: solo en la computadora del creador (la que tiene su llave de publicar.txt). */}
        {esCreador && (
          // Con el ratón entra al apretar (ya está armado y oculto), como un menú del sistema; con el dedo o el teclado,
          // al soltar o pulsar (así desplazar la barra con el dedo no entra).
          <button
            style={{ '--i': filasDestinos.sueltos.length + filasDestinos.grupos.length + 1 } as CSSProperties}
            className={`new-chat${view.kind === 'admin' ? ' active' : ''}`}
            aria-current={view.kind === 'admin' ? 'page' : undefined}
            onPointerDown={(e) => e.pointerType === 'mouse' && e.button === 0 && go({ kind: 'admin' })}
            onClick={() => go({ kind: 'admin' })}
            title={plegada ? 'Administrador' : undefined}
          >
            <span className="new-chat-icon">
              <Icono de="escudo" />
            </span>{' '}
            Administrador
          </button>
        )}
        </nav>
        {plegada ? (
          <button className="buscar" title="Buscar chats (Ctrl+K)" aria-label="Buscar chats" onClick={buscar}><Icono de="buscar" /></button>
        ) : (
          <Buscador campo={campoBusca} inicial={busca} onBuscar={setBusca} />
        )}
        <div className="sessions">
          {q ? (
            encontrados.length ? (
              <>
                <div className="barra-seccion">{encontrados.length === 1 ? '1 hilo' : `${encontrados.length} hilos`}</div>
                {encontrados.map(row)}
              </>
            ) : (
              <p className="barra-vacio">Ningún hilo dice «{busca.trim()}».</p>
            )
          ) : (
            <>
          {connected && sessions.length === 0 && shownDrafts.length === 0 && !plegada && (
            <div className="barra-historial-vacio">
              <p>Tus chats aparecerán aquí.</p>
              <div className="barra-ascii" aria-hidden="true">
                <CampoAscii variante="onda-lateral" />
              </div>
            </div>
          )}
          {shownDrafts.length > 0 && <div className="barra-seccion">Borradores</div>}
          {shownDrafts.map(([id, d]) => (
            <div key={id} role="button" className={`session-row draft-row ${view.kind === 'draft' && view.id === id ? 'active' : ''}`} title={plegada ? `Borrador: ${d.text.trim().split('\n')[0] || 'Imagen'}` : undefined} onClick={() => go({ kind: 'draft', id })}>
              <span className="session-icon"><Icon icon={cardOf(d.cardId)?.icon ?? '•'} /></span>
              <span className="session-title">{d.text.trim().split('\n')[0] || 'Imagen'}</span>
              {/* Mientras lo editas no es un borrador todavía: la etiqueta sale al irte a otro hilo. */}
              {!(view.kind === 'draft' && view.id === id) && <span className="draft-tag">Borrador</span>}
              <button className="draft-x" title="Borrar el borrador" onClick={(e) => (e.stopPropagation(), dropDraft(id))}>
                ✕
              </button>
            </div>
          ))}
          {proyectos.length > 0 && <div className="barra-seccion">Proyectos</div>}
          {proyectos.map((p) => {
            const abierto = abiertoProyecto(p)
            return (
              <ProyectoFila
                key={`proyecto-${p.nombre}`}
                nombre={p.nombre}
                hilos={p.hilos}
                abierto={abierto}
                plegada={plegada}
                onToggle={() => setProyectosAbiertos({ ...proyectosAbiertos, [p.nombre]: !abierto })}
                onNuevo={() => (newChat(), setProyectoNuevo(p.nombre))}
              >
                {p.items.map(item)}
              </ProyectoFila>
            )
          })}
          {secciones.flatMap((sec) => [
            <div key={`seccion-${sec.nombre}`} className="barra-seccion">
              {sec.nombre}
            </div>,
            ...sec.items.map(item),
          ])}
          {/* Los archivados, al final y plegados: casi siempre se llega a ellos buscando. */}
          {archived.length > 0 && (
            <button
              className={`barra-seccion archivados ${showArchived ? 'on' : ''}`}
              title="Los hilos sin estudio que ya viste terminar bien se archivan solos a las 12 h. Desarchívalos con clic derecho."
              onClick={() => setShowArchived(!showArchived)}
            >
              Archivados <span className="cuantos">{archived.length}</span>
            </button>
          )}
          {showArchived && archived.map(row)}
            </>
          )}
        </div>
        {/* La selección flota fuera de la barra lateral, a media altura, señalando a los hilos. */}
        {selected && (
          <SelectBar
            picked={sessions.filter((s) => selected.has(s.id))}
            proyectos={nombresDeProyectos(sessions)}
            y={pickY}
            app={app}
            onClose={() => setSelected(null)}
            onDeleted={(ids) => openId && ids.includes(openId) && go({ kind: 'new' })}
          />
        )}
        {menu && (
          <SessionMenu
            {...menu}
            app={app}
            proyectos={nombresDeProyectos(sessions)}
            onClose={() => setMenu(null)}
            onSelect={() => {
              if (!selected) setPickY(menu.y)
              setSelected(new Set([...(selected ?? []), menu.session.id]))
              setAnchor(menu.session.id)
            }}
            onDeleted={(id) => openId === id && go({ kind: 'new' })}
            onRename={() => (plegar(false), setRenombrando(menu.session.id))}
          />
        )}
        <Pie running={sessions.some((s) => s.running || !!s.background?.length)} connected={connected} enOpciones={view.kind === 'opciones'} fallo={falloEstado} plegada={plegada} onOpciones={() => go({ kind: 'opciones' })} />
      </aside>

      <main className="main" ref={pagina}>
        <Bienvenida models={models} />
        <AvisoMacViejo />
        <AvisoVideos />
        {view.kind === 'opciones' && (
          <Opciones seccion={view.seccion} apartado={view.apartado} volverUgc={view.volverUgc} avisosEstilos={avisosEstilos} onAvisosEstilos={setAvisosEstilos} barra={barra} onBarra={setBarra} onDone={() => go(view.volverUgc ? { kind: 'modelosugc', id: view.volverUgc } : { kind: 'new' })} />
        )}
        <Suspense fallback={<p className="vista-cargando" role="status">Abriendo apartado…</p>}>
        {view.kind === 'redes' && (
          <CentroRedes cards={cards} sessions={sessions} apartado={view.apartado}
            onCrear={(id) => go({ kind: 'new', cardId: id })}>
            {!VENTA && view.apartado === 'ideas' && (
              <Suspense fallback={<p className="muted" role="status">Abriendo Ideas…</p>}>
                <Ideas
                  canalId={view.canalId}
                  cards={cards}
                  models={models}
                  sessions={sessions}
                  onCanal={(canalId) => go({ kind: 'redes', apartado: 'ideas', canalId })}
                  onHilo={(id) => go({ kind: 'session', id })}
                  // «Hacer con…» abre el mensaje de la idea para revisarlo antes de mandarlo.
                  onBorrador={(cardId, texto) => {
                    const id = newId()
                    setDrafts((all) => ({ ...all, [id]: { text: texto, html: textoAHtml(texto), images: [], cardId, at: Date.now() } }))
                    go({ kind: 'draft', id })
                  }}
                />
              </Suspense>
            )}
          </CentroRedes>
        )}
        {view.kind === 'imagenes' && <EstudioImagenes models={models} imagenId={view.imagenId} abrir={(imagenId) => go({ kind: 'imagenes', imagenId })} />}
        {view.kind === 'estilos' && <CatalogoEstilos cards={cards} puedeCrear={!!creador} abrir={abrirChatDeEstilo} />}
        {view.kind === 'modelos3d' && <Modelos3D modelosIA={models} modeloId={view.modeloId} chats={chats3D} />} {/* modelos 3D */}
        {view.kind === 'modelosugc' && <ModelosUgc abierto={view.id} onAbrir={(id) => go({ kind: 'modelosugc', id })} modelosIA={models} sessions={sessions} onHilo={setHiloUgc} />} {/* modelos UGC */}
        </Suspense>
        {view.kind === 'youtube' && <RevisionYoutube key={`${view.cardId ?? ''}:${view.ruta ?? ''}`} cardId={view.cardId} ruta={view.ruta} cerrar={() => { location.hash = view.volver }} />}
        {view.kind === 'comunidad' && (view.perfil ? <MiPerfil /> : view.miembro ? <PerfilDe key={view.miembro} id={view.miembro} /> : <Comunidad />)}
        {view.kind === 'comunidad' && <VistaPerfil />}
        {esCreador && view.kind === 'admin' && (
          <Suspense fallback={<p className="vista-cargando" role="status">Abriendo apartado…</p>}>
            <Admin activa pestana={view.pestana} onPestana={irAPestanaAdmin} />
          </Suspense>
        )}
        {/* comunidad: «Pedir una mejora», que abre el símbolo del agente de cualquier hilo y la publica en Mejoras. */}
        <PedirMejora sessions={sessions} />
        {view.kind === 'videos' && (
          <ConNavegadorRedes>
            <MisVideos cards={cards} sessions={sessions} estilo={view.estilo} onEstilo={(estilo) => go({ kind: 'videos', estilo })} />
          </ConNavegadorRedes>
        )}
        {nuevoEstiloSinCard && <p className="vista-cargando" role="status">El creador de estilos aún no está disponible.</p>}
        {newCard && draftId && (
          <div className="avisos-nuevo">
            <AvisoEquipo /> {/* tu equipo */}
            {proyectoNuevo && view.kind === 'new' && (
              <div className="proyecto-aviso small">
                <Icono de="carpeta" /> Este chat nace en el proyecto «{proyectoNuevo}».
                <button className="ghost small" title="Que vaya a la lista por fechas" onClick={() => setProyectoNuevo(null)}>
                  Quitar
                </button>
              </div>
            )}
          </div>
        )}
        {newCard && draftId && (
          <NewSession
            key={draftId}
            card={newCard}
            cards={cards}
            sessions={sessions}
            models={models}
            draft={drafts[draftId]}
            onNuevoEstilo={() => abrirChatDeEstilo(NUEVO_ESTILO)}
            onDraft={(d) => escribir({ id: draftId, cardId: newCard.id, d })}
            onPick={(c) => {
              asentar()
              localStorage.setItem('card', c.id)
              // En un borrador la card es suya; en el hilo nuevo va en el hash.
              setDrafts((all) => (all[draftId] ? { ...all, [draftId]: { ...all[draftId], cardId: c.id } } : all))
              if (view.kind === 'new') go({ kind: 'new', cardId: c.id })
            }}
            onCreated={(id, todos) => {
              if (escrito.current?.id === draftId) olvidarEscrito()
              setDrafts(({ [draftId]: _, ...rest }) => rest)
              // Nació desde el + de una carpeta: va a ella, también los videos de un lote.
              if (proyectoNuevo) void aProyecto(todos ?? [id], proyectoNuevo).catch(() => {})
              go({ kind: 'session', id })
            }}
          />
        )}
        {view.kind === 'session' && (
          <SessionView
            id={view.id}
            session={sessions.find((s) => s.id === view.id)}
            card={cardOf(sessions.find((s) => s.id === view.id)?.cardId ?? '')}
            models={models}
          />
        )}
      </main>
      {/* En el celular, con la barra desplegada encima: tocar fuera la pliega (Barra.css). */}
      {!plegada && <div className="barra-velo" aria-hidden onClick={() => plegar(true)} />}
      <Novedades />
      <GanasteRifa />
      <AvisoDeRevision />
      {avisosEstilos && <EstiloCambio cards={cards} activa={newCard?.id} pausado={view.kind === 'modelos3d' || (view.kind === 'session' && !!sessions.find((s) => s.id === view.id)?.modelo3d)} onDesactivar={() => setAvisosEstilos(false)} />}
    </div>
  )
}

/**
 * El campo «Buscar chats». Lleva él su texto: filtrar la lista dibuja la app entera, y va detrás (`startTransition`), sin
 * frenar lo que escribes.
 */
function Buscador({ campo, inicial, onBuscar }: { campo: RefObject<HTMLInputElement | null>; inicial: string; onBuscar(texto: string): void }) {
  const [texto, setTexto] = useState(inicial)
  const poner = (t: string) => {
    setTexto(t)
    startTransition(() => onBuscar(t))
  }
  return (
    <div className="buscar" onClick={() => campo.current?.focus()}>
      <Icono de="buscar" />
      <input
        ref={campo}
        placeholder="Buscar chats"
        aria-label="Buscar chats"
        value={texto}
        onChange={(e) => poner(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && (poner(''), e.currentTarget.blur())}
      />
      <CampoAscii variante="malla" />
      {texto ? (
        <button className="buscar-x" title="Borrar la búsqueda" onClick={() => poner('')}>
          <Icono de="cerrar" />
        </button>
      ) : <kbd>Ctrl K</kbd>}
    </div>
  )
}

/** Para buscar sin que importen mayúsculas ni tildes. */
const sinTildes = (t: string) => t.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
/** En Mac, Opción+letra escribe (Opción+N, la ñ): el atajo de «Nuevo chat» es Cmd+N. */
const MAC = /Mac|iPhone|iPad/.test(navigator.userAgent)
