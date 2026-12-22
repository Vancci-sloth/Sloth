import { useEffect, useState } from 'react'
import { LLAVES_MAGNIFIC, RESOLUCIONES_VIDEO_MAGNIFIC, type EstadoMagnific, type ResolucionMagnific, type VideoMagnific } from '../../shared/magnific'
import type { VideoFinal } from '../../shared/types'
import { api } from './api'
import { Picker } from './Composer'
import { Icono } from './Iconos'
import { Logo } from './Logos'
import './Subtitulos.css'

/**
 * Magnific en la interfaz (`server/magnific.ts`): su llave, en Opciones → Voz e imágenes → Magnific, y mejorar el video
 * terminado desde la Entrega (dentro de `Final.tsx`). Mejorar una imagen y crear con Mystic están en el estudio de
 * Imágenes (`EditorImagen.tsx`, `EstudioImagenes.tsx`).
 */

const mensaje = (e: unknown) => (e instanceof Error ? e.message : String(e))
const nombreResolucion = (r?: string) => RESOLUCIONES_VIDEO_MAGNIFIC.find((x) => x.value === r)?.label ?? r ?? ''

export function MagnificOpciones() {
  const [estado, setEstado] = useState<EstadoMagnific>()
  const [pegando, setPegando] = useState(false)
  const [llave, setLlave] = useState('')
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    api<EstadoMagnific>('/api/magnific').then(setEstado, (e) => setError(mensaje(e)))
  }, [])

  const hacer = async (que: string, llaveNueva: string | null) => {
    setOcupado(que)
    setError('')
    try {
      setEstado(await api<EstadoMagnific>('/api/magnific/llave', { llave: llaveNueva }))
      setPegando(false)
      setLlave('')
    } catch (e) {
      setError(mensaje(e))
    } finally {
      setOcupado('')
    }
  }

  return (
    <div className="item">
      <div className="fila">
        <Logo de="magnific" nombre="Magnific" />
        <div className="fila-nombre">
          <strong>Magnific</strong>
          <span>
            {estado?.conectada
              ? 'Mejora imágenes en el editor y videos en la Entrega, y crea imágenes con Mystic. Gasta los créditos de tu cuenta.'
              : 'Sube la resolución de tus imágenes y videos, y crea imágenes con Mystic, con los créditos de tu cuenta de Magnific.'}
          </span>
        </div>
        {!estado ? null : estado.conectada ? (
          <Picker
            className="acciones"
            label={<span className="estado mono">{ocupado || `…${estado.final}`}</span>}
            value=""
            disabled={!!ocupado}
            groups={[
              {
                label: 'Magnific',
                options: [
                  { value: 'cambiar', label: 'Cambiar de llave' },
                  { value: 'ver', label: 'Ver tus llaves ↗' },
                  { value: 'quitar', label: 'Quitar' }
                ]
              }
            ]}
            onChange={(q) => {
              if (q === 'cambiar') setPegando(true)
              if (q === 'ver') window.open(LLAVES_MAGNIFIC, '_blank', 'noreferrer')
              if (q === 'quitar') void hacer('Quitando…', null)
            }}
          />
        ) : (
          !pegando && (
            <button className="primary" onClick={() => setPegando(true)}>
              Añadir llave
            </button>
          )
        )}
      </div>
      {pegando && (
        <form
          className="fila-extra"
          onSubmit={(ev) => {
            ev.preventDefault()
            if (llave.trim()) void hacer('Probando…', llave.trim())
          }}
        >
          <div className="opcion-fila">
            <input type="password" autoFocus placeholder="Pega tu llave" value={llave} onChange={(ev) => setLlave(ev.target.value)} autoComplete="off" />
            <button className="primary" disabled={!!ocupado || !llave.trim()}>
              {ocupado || 'Guardar'}
            </button>
            <button type="button" className="ghost" onClick={() => (setPegando(false), setLlave(''))}>
              Cancelar
            </button>
          </div>
          <p className="muted small">
            En magnific.com, entra como administrador de tu organización y crea una llave en «API keys». La API cobra aparte del
            plan de la página, con créditos.{' '}
            <a href={LLAVES_MAGNIFIC} target="_blank" rel="noreferrer">
              Sacar la llave ↗
            </a>{' '}
            Se guarda en tu usuario de esta computadora, no en la app.
          </p>
        </form>
      )}
      {estado?.conectada && (
        <p className="muted small fila-extra">
          Para los videos, Sloth sirve el tuyo un rato desde esta computadora por un enlace temporal y privado, porque Magnific
          solo lo toma de una dirección de internet. Se cierra al terminar.
        </p>
      )}
      {error && <p className="bad small fila-extra">{error}</p>}
    </div>
  )
}

const trabajando = (v?: VideoMagnific | null) => !!v?.trabajo && v.trabajo.estado !== 'error'
const AVISOS = {
  'en-fila': 'En cola: hay otro video mejorándose…',
  subiendo: 'Abriendo el enlace temporal para que Magnific baje el video…',
  generando: 'Magnific está mejorando el video. Puede tardar varios minutos.',
  bajando: 'Bajando el video mejorado…'
} as const

/** Mejorar el video terminado con Magnific, en la Entrega: la copia queda en `magnific/` de la carpeta del video. */
export function MagnificEntrega({ sessionId, finales }: { sessionId: string; finales: VideoFinal[] }) {
  const [elegido, setElegido] = useState(finales[0].ruta)
  const final = finales.find((f) => f.ruta === elegido) ?? finales[0]
  const [estado, setEstado] = useState<VideoMagnific | null>(null)
  const [resolucion, setResolucion] = useState<ResolucionMagnific>('2k')
  const [abierto, setAbierto] = useState(false)
  const [error, setError] = useState('')
  const url = `/api/sessions/${sessionId}/magnific?ruta=${encodeURIComponent(final.ruta)}`
  const ocupado = trabajando(estado)

  // Mientras Magnific trabaja, cada 5 s: un video tarda minutos.
  useEffect(() => {
    let vivo = true
    let reloj = 0
    // Con la ventana oculta no se pide: se mira al volver.
    const mirar = (): unknown =>
      document.hidden ? document.addEventListener('visibilitychange', mirar, { once: true }) : api<VideoMagnific>(url)
        .then((v) => {
          if (!vivo) return
          setEstado(v)
          if (trabajando(v)) reloj = window.setTimeout(mirar, 5000)
        })
        .catch((e) => vivo && setError(mensaje(e)))
    void mirar()
    return () => ((vivo = false), clearTimeout(reloj), document.removeEventListener('visibilitychange', mirar))
  }, [url, final.t, ocupado])

  if (!estado) return null
  if (!estado.conectada && !estado.hechos.length) return null

  async function mejorar() {
    setError('')
    try {
      setEstado(await api<VideoMagnific>(`/api/sessions/${sessionId}/magnific`, { ruta: final.ruta, resolucion }))
      setAbierto(false)
    } catch (e) {
      setError(mensaje(e))
    }
  }

  const base = final.nombre.replace(/\.mp4$/i, '')
  const archivo = (ruta: string, t: number, r: string) =>
    `/api/sessions/${sessionId}/archivo?ruta=${encodeURIComponent(ruta)}&t=${t}&descarga=${encodeURIComponent(`${base} - ${nombreResolucion(r)}.mp4`)}`

  return (
    <div className="subt">
      <div className="subt-fila">
        <span className="subt-titulo">
          <Logo de="magnific" chico /> Mejorar con Magnific
        </span>
        {finales.length > 1 && (
          <Picker
            label={final.ruta.split('/').pop()}
            value={final.ruta}
            groups={[{ label: 'De qué video', options: finales.map((f) => ({ value: f.ruta, label: f.ruta.split('/').pop() ?? f.ruta })) }]}
            onChange={setElegido}
          />
        )}
        {estado.hechos.map((h) => (
          <a key={h.resolucion} className="final-boton" href={archivo(h.ruta, h.t, h.resolucion)} download>
            <Icono de="descargar" /> Descargar {nombreResolucion(h.resolucion)}
          </a>
        ))}
        {!ocupado && estado.conectada && !abierto && (
          <button className="final-boton" onClick={() => setAbierto(true)}>
            {estado.hechos.length ? 'Otra resolución' : 'Subir la resolución'}
          </button>
        )}
      </div>

      {abierto && !ocupado && (
        <div className="subt-pie">
          <Picker
            label={`Resolución: ${nombreResolucion(resolucion)}`}
            value={resolucion}
            groups={[{ label: 'Resolución', options: RESOLUCIONES_VIDEO_MAGNIFIC.map((r) => ({ value: r.value, label: r.label, detalle: r.detalle })) }]}
            onChange={(r) => setResolucion(r as ResolucionMagnific)}
          />
          <span className="muted small">Gasta créditos de tu cuenta de Magnific según los cuadros del video. El video de siempre no se toca.</span>
          <button className="final-boton principal" onClick={() => void mejorar()}>
            Mejorar
          </button>
        </div>
      )}

      {ocupado && estado.trabajo && (
        <div className="subt-trabajando">
          <div className="working">
            <span className="spinner" /> {AVISOS[estado.trabajo.estado as keyof typeof AVISOS] ?? AVISOS.generando} ({nombreResolucion(estado.trabajo.resolucion)})
          </div>
        </div>
      )}

      {estado.trabajo?.estado === 'error' && !abierto && <span className="bad small">{estado.trabajo.error}</span>}
      {error && <span className="bad small">{error}</span>}
    </div>
  )
}
