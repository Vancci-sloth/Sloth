import { useRef, useState } from 'react'
import { Icono } from './Iconos'

const reloj = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/**
 * Un video con los controles de Sloth en vez de los del navegador: el botón grande en medio mientras está parado y
 * una barra de vidrio negro (reproducir, tiempo, la línea para moverse, sonido y pantalla completa) que se esconde
 * mientras suena y vuelve al pasar el puntero. Descargar no va aquí: lo pone quien lo usa, a su lado.
 */
export function VisorVideo({ src, reproductor }: { src: string; reproductor?: React.RefObject<HTMLVideoElement | null> }) {
  const propio = useRef<HTMLVideoElement>(null)
  const video = reproductor ?? propio
  const caja = useRef<HTMLDivElement>(null)
  const [sonando, setSonando] = useState(false)
  const [ahora, setAhora] = useState(0)
  const [total, setTotal] = useState(0)
  const [mudo, setMudo] = useState(false)
  const alternar = () => {
    const v = video.current
    if (v) v.paused ? void v.play() : v.pause()
  }
  const ir = (segundo: number) => {
    if (!video.current || !total) return
    video.current.currentTime = Math.min(total, Math.max(0, segundo))
    setAhora(video.current.currentTime)
  }
  /** Al punto de la línea que señala el puntero; arrastrando, el puntero queda sujeto a ella. */
  const irA = (e: React.PointerEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    ir(((e.clientX - r.left) / r.width) * total)
  }
  return (
    <div ref={caja} className={`visor${sonando ? ' sonando' : ''}`}
      onKeyDown={(e) => {
        if (e.target instanceof HTMLButtonElement && e.key === ' ') return
        if (e.key === ' ' || e.key === 'k') (e.preventDefault(), alternar())
        if (e.key === 'ArrowLeft') ir(ahora - 2)
        if (e.key === 'ArrowRight') ir(ahora + 2)
      }}>
      <video ref={video} src={src} playsInline preload="metadata" onClick={alternar}
        onPlay={() => setSonando(true)} onPause={() => setSonando(false)}
        onTimeUpdate={(e) => setAhora(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setTotal(e.currentTarget.duration)}
        onVolumeChange={(e) => setMudo(e.currentTarget.muted)} />
      {!sonando && (
        <button type="button" className="visor-grande" aria-label="Reproducir" onClick={alternar}><Icono de="video" /></button>
      )}
      <div className="visor-barra">
        <button type="button" aria-label={sonando ? 'Pausar' : 'Reproducir'} title={sonando ? 'Pausar' : 'Reproducir'} onClick={alternar}>
          <Icono de={sonando ? 'pausa' : 'video'} />
        </button>
        <span className="visor-tiempo">{reloj(ahora)} / {reloj(total)}</span>
        <div className="visor-linea" role="slider" tabIndex={0} aria-label="Dónde va el video" aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(ahora)}
          onPointerDown={(e) => { if (e.button !== 0) return; irA(e); try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* sin puntero de verdad: solo salta */ } }}
          onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) irA(e) }}>
          <i style={{ width: `${total ? (ahora / total) * 100 : 0}%` }} />
        </div>
        <button type="button" aria-label={mudo ? 'Con sonido' : 'Sin sonido'} title={mudo ? 'Con sonido' : 'Sin sonido'}
          onClick={() => { if (video.current) video.current.muted = !video.current.muted }}>
          <Icono de={mudo ? 'silencio' : 'sonido'} />
        </button>
        <button type="button" aria-label="Pantalla completa" title="Pantalla completa"
          onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void caja.current?.requestFullscreen())}>
          <Icono de="pantallaCompleta" />
        </button>
      </div>
    </div>
  )
}
