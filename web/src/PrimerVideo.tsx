import { useEffect, useState, type ReactNode } from 'react'
import type { Card, Model, SessionMeta, VideosDeTodos } from '../../shared/types'
import { api } from './api'
import { abrirBorrador, abrirHilo } from './Estilos'
import { Icono } from './Iconos'
import { useConAgente } from './Opciones'
import './PrimerVideo.css'

/**
 * «Tu primer video»: en el inicio, de la mano de quien acaba de instalar Sloth hasta su primer video terminado. Cuatro
 * pasos que se marcan solos: un agente conectado (`useConAgente`), Google si la card elegida hace clips en Flow
 * (`Card.clips`), un hilo de un estilo de video, y un video terminado (`GET /api/videos`). Con el primer video, o al
 * cerrarla, se va para siempre de esta computadora (`localStorage`). Quitarla es borrar este archivo, su CSS y su línea en
 * `HiloNuevo.tsx`.
 */

/** La clase de cómo usar Sloth desde 0. */
const TUTORIAL = 'https://www.youtube.com/watch?v=WwYuEcfI5Gg'
/** `hecho` (ya hizo su primer video) o `cerrada` (la cerró): en los dos casos ya no sale. */
const CLAVE = 'primer-video'
/** El estilo del ejemplo si la card elegida no hace videos (Nuevo estilo): el más sencillo para empezar. */
const PARA_EMPEZAR = 'video-explicativo'

/** Un primer pedido listo para cada estilo de Sloth; los demás usan el ejemplo de su guía. */
const EJEMPLOS: Record<string, string> = {
  'video-explicativo': 'Explica en 40 segundos por qué el café quita el sueño, en vertical.',
  'video-el-diff': 'Un episodio sobre la noticia de tecnología más comentada de esta semana, en vertical.',
  'reel-collage': 'Un reel de cómo sobrevivir al tráfico de la mañana, en vertical.',
  'video-documental': 'Te adjunto mi grabación hablando a cámara: hazla documental, en vertical.',
  'video-low-poly': 'Del cafetal a tu taza: cómo llega el café a tu casa, en 45 segundos.',
  frutinovela: 'Una frutinovela de un minuto: la Piña descubre en plena boda que el Mango la engañó con la Sandía.'
}
const EJEMPLO = 'Un video de 40 segundos sobre por qué el café quita el sueño.'

const leer = () => {
  try {
    return localStorage.getItem(CLAVE)
  } catch {
    return null
  }
}
const guardarEstado = (v: 'hecho' | 'cerrada') => {
  try {
    localStorage.setItem(CLAVE, v)
  } catch {}
}

/**
 * Si ya hay un video terminado (`undefined` mientras no se sabe). Sin hilos de video no puede haberlo; con ellos se
 * pregunta al servidor, otra vez cada que uno empieza o acaba de trabajar.
 */
function useYaHayVideo(hilos: SessionMeta[]) {
  const [hay, setHay] = useState<boolean | undefined>(() => (leer() === 'hecho' ? true : hilos.length ? undefined : false))
  const clave = hilos.map((s) => s.id + (s.running ? '+' : '')).join()
  useEffect(() => {
    if (hay) return
    if (!hilos.length) return setHay(false)
    let vivo = true
    api<VideosDeTodos>('/api/videos').then(
      (r) => {
        if (!vivo) return
        if (r.videos.length) guardarEstado('hecho')
        setHay(r.videos.length > 0)
      },
      () => vivo && setHay(false)
    )
    return () => {
      vivo = false
    }
  }, [clave])
  return hay
}

type Estado = 'hecho' | 'falta' | 'opcional'
type Paso = { titulo: string; estado: Estado; texto: ReactNode; accion?: ReactNode }

export function PrimerVideo({ card, cards, sessions, models, google }: { card: Card; cards: Card[]; sessions: SessionMeta[]; models: Model[]; google: boolean }) {
  const [cerrada, setCerrada] = useState(() => leer() === 'cerrada')
  const conAgente = useConAgente(models, !cerrada)
  const deVideo = new Set(cards.filter((c) => c.etapas).map((c) => c.id))
  const hilos = sessions.filter((s) => deVideo.has(s.cardId)).sort((a, b) => b.createdAt - a.createdAt)
  const yaHay = useYaHayVideo(cerrada ? [] : hilos)
  const [viendo, setViendo] = useState<number>()
  if (cerrada || yaHay !== false || conAgente === undefined) return null

  // El ejemplo va con la card elegida si hace videos; si no, con la más sencilla para empezar.
  const conEjemplo = card.etapas ? card : (cards.find((c) => c.id === PARA_EMPEZAR) ?? cards.find((c) => c.etapas))
  const ejemplo = conEjemplo && (EJEMPLOS[conEjemplo.id] ?? conEjemplo.guia?.ejemplo ?? EJEMPLO)
  const necesitaGoogle = !!card.etapas && !!card.clips
  const hilo = hilos.find((s) => s.running) ?? hilos[0]

  const pasos: Paso[] = [
    {
      titulo: 'Conecta un agente',
      estado: conAgente ? 'hecho' : 'falta',
      texto: conAgente
        ? 'Ya tienes un agente conectado. Puedes cambiarlo o sumar otro en Opciones → Agentes de IA.'
        : 'Sloth hace los videos con una IA: Claude, Codex (ChatGPT), Antigravity, OpenCode (gratis) u otra. Elige una en Opciones → Agentes de IA y conéctala una sola vez.',
      accion: !conAgente && (
        <button className="primary" onClick={() => (location.hash = '#/opciones/agentes')}>
          Conectar un agente
        </button>
      )
    },
    {
      titulo: 'Conecta Google',
      estado: google ? 'hecho' : necesitaGoogle ? 'falta' : 'opcional',
      texto: google
        ? 'Tu cuenta de Google ya está conectada: con ella salen las imágenes y clips de Google Flow y las voces de AI Studio.'
        : necesitaGoogle
          ? `${card.title} hace sus clips en Google Flow, con tu cuenta de Google. Conéctala en Opciones → Voz e imágenes; con la misma cuenta salen las voces de AI Studio.`
          : `${card.etapas ? card.title : 'Este estilo'} no necesita Google. Si luego quieres voces de Google AI Studio o imágenes y clips de Flow, se conecta en Opciones → Voz e imágenes.`,
      accion: !google && (
        <button className={necesitaGoogle ? 'primary' : 'boton'} onClick={() => (location.hash = '#/opciones/creacion/flow')}>
          Conectar Google
        </button>
      )
    },
    {
      titulo: 'Pide tu video',
      estado: hilos.length ? 'hecho' : 'falta',
      texto: hilos.length ? (
        'Ya pediste tu primer video.'
      ) : (
        <>
          Elige un estilo arriba y escribe abajo qué video quieres: un tema, una idea o un enlace. Pulsa <b>↑</b> para mandarlo.
          {ejemplo && conEjemplo && (
            <>
              {' '}Para empezar, prueba con {conEjemplo.title}: <q>{ejemplo}</q>
            </>
          )}
        </>
      ),
      accion: !hilos.length && ejemplo && conEjemplo && (
        <button className="primary" onClick={() => abrirBorrador(conEjemplo.id, ejemplo)}>
          Usar este ejemplo
        </button>
      )
    },
    {
      titulo: 'Mira cómo trabaja',
      estado: 'falta',
      texto: (
        <>
          Al mandarlo se abre su hilo: ahí ves cada etapa (guion, voz, video) y lo que hace el agente, en vivo. Si necesita algo
          de ti, como grabar tu voz, te lo pide ahí. Tarda de 40 minutos a dos horas, según el estilo. El video terminado queda
          en <b>Mis videos</b> y en la galería de su estilo.
        </>
      ),
      accion: (
        <>
          {hilo && (
            <button className="primary" onClick={() => abrirHilo(hilo.id)}>
              {hilo.running ? 'Ver cómo va' : 'Abrir el hilo'}
            </button>
          )}
          <a className="boton" href="#/mis-videos">
            Mis videos
          </a>
        </>
      )
    }
  ]
  const actual = pasos.findIndex((p) => p.estado === 'falta')
  const elegido = viendo ?? actual
  const paso = pasos[elegido]
  const hechos = pasos.filter((p) => p.estado !== 'falta').length

  function cerrar() {
    guardarEstado('cerrada')
    setCerrada(true)
  }

  return (
    <section className="primer-video" aria-label="Tu primer video">
      <header>
        <strong>Tu primer video</strong>
        <span className="muted">
          {hechos} de {pasos.length}
        </span>
        <a className="primer-video-clase" href={TUTORIAL} target="_blank" rel="noreferrer">
          <Icono de="video" /> La clase desde 0 en YouTube
        </a>
        <button className="primer-video-cerrar" aria-label="Cerrar la guía del primer video" title="Cerrar: no vuelve a salir" onClick={cerrar}>
          <Icono de="cerrar" />
        </button>
      </header>
      <ol>
        {pasos.map((p, i) => (
          <li key={p.titulo}>
            <button className={`${p.estado}${i === elegido ? ' elegido' : ''}`} aria-current={i === elegido ? 'step' : undefined} onClick={() => setViendo(i)}>
              <span className="primer-video-n" aria-label={p.estado === 'hecho' ? 'Completado' : p.estado === 'opcional' ? 'Opcional' : undefined}>
                {p.estado === 'hecho' ? <Icono de="palomita" /> : p.estado === 'opcional' ? '–' : i + 1}
              </span>
              {p.titulo}
            </button>
          </li>
        ))}
      </ol>
      <div className="primer-video-ahora">
        <p>{paso.texto}</p>
        {paso.accion && <div className="primer-video-acciones">{paso.accion}</div>}
      </div>
    </section>
  )
}
