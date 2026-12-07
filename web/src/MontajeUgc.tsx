import { useEffect, useRef, useState, type RefObject } from 'react'
import { Icono } from './Iconos'
import { AcabadoMontaje, gananciaMontaje, MenuMontaje, type PortadaMontaje } from './AcabadoMontaje'
import { usePicos } from './usePicos'
import './MontajeUgc.css'

const tiempo = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0').replace('.', ',')}`

/** Una miniatura por clip, con un solo decodificador temporal que nunca mueve el reproductor. */
function useMiniaturas(src: string, tiempos: string) {
  const [hoja, setHoja] = useState({ tiempos: '', imagenes: [] as string[] })
  useEffect(() => {
    setHoja({ tiempos, imagenes: [] })
    if (!tiempos) return
    const segundos = tiempos.split(',').map(Number)
    const v = document.createElement('video')
    const c = document.createElement('canvas')
    const ctx = c.getContext('2d')
    if (!ctx) return
    let i = 0
    const soltar = () => {
      v.onloadedmetadata = v.onseeked = v.onerror = null
      v.removeAttribute('src')
      v.load()
    }
    v.muted = true
    v.onloadedmetadata = () => { v.currentTime = segundos[0] }
    v.onseeked = () => {
      c.height = 220
      c.width = Math.max(1, Math.round(c.height * v.videoWidth / (v.videoHeight || 1)))
      ctx.drawImage(v, 0, 0, c.width, c.height)
      const imagen = c.toDataURL('image/jpeg', 0.72)
      setHoja(prev => ({ tiempos, imagenes: [...prev.imagenes, imagen] }))
      if (++i < segundos.length) v.currentTime = segundos[i]
      else soltar()
    }
    v.onerror = soltar
    v.src = src
    return soltar
  }, [src, tiempos])
  return hoja.tiempos === tiempos ? hoja.imagenes : []
}

export function MontajeUgc({ video, src, cortes, cantidad, id, titulo, foto }: {
  id: string; titulo: string; foto?: string
  video: RefObject<HTMLVideoElement | null>; src: string; cortes?: number[]; cantidad: number
}) {
  const monitor = useRef<HTMLCanvasElement>(null)
  const intervalo = useRef<{ inicio: number; fin: number; bucle: boolean } | null>(null)
  const [bucle, setBucle] = useState(false)
  const [margen, setMargen] = useState(1)
  const [velocidad, setVelocidad] = useState(1)
  const [duracion, setDuracion] = useState(0)
  const [actual, setActual] = useState(0)
  const [suena, setSuena] = useState(false)
  const [mudo, setMudo] = useState(false)
  const [imagen, setImagen] = useState(true)
  const [union, setUnion] = useState(1)
  const [error, setError] = useState('')
  const [entrada, setEntrada] = useState(0)
  const [salida, setSalida] = useState(0)
  const [portada, setPortada] = useState<PortadaMontaje>()

  useEffect(() => {
    const v = video.current
    if (!v || !duracion || (!entrada && !salida)) return
    const volumen = v.volume
    let raf = 0
    const ajustar = () => {
      cancelAnimationFrame(raf)
      const t = v.currentTime
      v.volume = volumen * gananciaMontaje(t, duracion, entrada, salida)
      if (!v.paused && (t < entrada || (salida && t >= duracion - salida - .5))) raf = requestAnimationFrame(ajustar)
    }
    const control = new AbortController()
    for (const evento of ['timeupdate', 'seeking', 'play', 'pause']) v.addEventListener(evento, ajustar, { signal: control.signal })
    ajustar()
    return () => { control.abort(); cancelAnimationFrame(raf); v.volume = volumen }
  }, [video, duracion, entrada, salida])

  useEffect(() => {
    const v = video.current
    const canvas = monitor.current
    if (!v || !canvas) return
    const ctx = canvas.getContext('2d')
    let visible = false
    let cuadro = 0
    const pintar = () => {
      if (!visible || !ctx || v.readyState < 2) return
      const alto = Math.min(480, v.videoHeight)
      const ancho = Math.max(1, Math.round(alto * v.videoWidth / (v.videoHeight || 1)))
      if (canvas.width !== ancho || canvas.height !== alto) { canvas.width = ancho; canvas.height = alto }
      ctx.drawImage(v, 0, 0, canvas.width, canvas.height)
    }
    const seguir = () => {
      v.cancelVideoFrameCallback(cuadro)
      comprobarIntervalo()
      pintar()
      if (!v.paused && visible) cuadro = v.requestVideoFrameCallback(seguir)
    }
    const estado = () => {
      setDuracion(Number.isFinite(v.duration) ? v.duration : 0)
      setActual(v.currentTime)
      setSuena(!v.paused)
      setMudo(v.muted)
      setVelocidad(v.playbackRate)
    }
    const comprobarIntervalo = () => {
      const tramo = intervalo.current
      if (!tramo || v.seeking || v.currentTime < tramo.fin) return
      if (tramo.bucle) {
        v.currentTime = tramo.inicio
        if (v.paused) void v.play().catch(() => { intervalo.current = null })
      } else {
        intervalo.current = null
        v.pause()
        v.currentTime = tramo.fin
      }
    }
    const avanzar = () => {
      comprobarIntervalo()
      estado()
    }
    const cancelar = () => { intervalo.current = null }
    const observar = new IntersectionObserver(([entrada]) => { visible = entrada.isIntersecting; seguir() })
    observar.observe(canvas)
    estado()
    const eventos = new AbortController()
    const opciones = { signal: eventos.signal }
    for (const evento of ['loadedmetadata', 'play', 'pause', 'ratechange', 'volumechange', 'seeked']) v.addEventListener(evento, estado, opciones)
    for (const evento of ['loadeddata', 'seeked', 'play', 'pause']) v.addEventListener(evento, seguir, opciones)
    v.addEventListener('timeupdate', avanzar, opciones)
    v.addEventListener('pause', () => { if (!v.ended) cancelar() }, opciones)
    v.parentElement?.addEventListener('pointerdown', cancelar, opciones)
    v.parentElement?.addEventListener('keydown', cancelar, opciones)
    const mudoAnterior = v.muted
    const velocidadAnterior = v.playbackRate
    return () => {
      observar.disconnect()
      eventos.abort()
      v.cancelVideoFrameCallback(cuadro)
      v.muted = mudoAnterior
      v.playbackRate = velocidadAnterior
      v.style.removeProperty('opacity')
    }
  }, [video, src])

  const picos = usePicos(duracion > 0 && duracion <= 300 ? src : undefined, 180, 64 * 1024 * 1024)
  const exactos = cortes?.[0] === 0 && cortes.every((s, i) => s < duracion && (!i || s > cortes[i - 1]))
  const inicios = exactos ? cortes : Array.from({ length: Math.max(1, Math.min(100, cantidad)) }, (_, i) => i * duracion / cantidad)
  const finDe = (i: number) => inicios[i + 1] ?? duracion
  const muestras = useMiniaturas(src, duracion ? inicios.map((s, i) => (s + finDe(i)) / 2).join(',') : '')
  const clipActual = Math.max(0, inicios.findLastIndex(s => s <= actual))
  const corte = inicios[union]
  const fotogramas = useMiniaturas(src, duracion && corte !== undefined
    ? [Math.max(inicios[union - 1], corte - 1 / 24), Math.min((corte + finDe(union)) / 2, corte + 1 / 48)].join(',') : '')
  const buscar = (s: number) => {
    intervalo.current = null
    if (video.current && duracion) { video.current.currentTime = s; setActual(s) }
  }
  const reproducir = () => {
    setError('')
    void video.current?.play().catch(() => { intervalo.current = null; setError('No se pudo reproducir el video.') })
  }
  const alternar = () => { intervalo.current = null; if (video.current?.paused) reproducir(); else video.current?.pause() }
  const irAlClip = (i: number) => { buscar(inicios[i]); setUnion(Math.max(1, i)) }
  const revisar = () => {
    const s = inicios[union]
    if (s === undefined) return
    const inicio = Math.max(inicios[union - 1], s - margen)
    buscar(inicio)
    intervalo.current = { inicio, fin: Math.min(finDe(union), s + margen), bucle }
    reproducir()
  }
  return <section className="ugc-montaje" aria-label="Vista previa del montaje">
    <header className="montaje-cabecera"><h3><Icono de="claqueta" />Vista previa del montaje</h3>
      <output aria-live="off">{tiempo(actual)} <span>/ {tiempo(duracion)}</span></output></header>
    <div className="ugc-montaje-mesa">
      <div className="montaje-reproductor">
        <div className="ugc-monitor">
          {imagen && muestras[clipActual] && <img className="montaje-ambiente" alt="" src={muestras[clipActual]} />}
          <canvas ref={monitor} aria-label="Vista del cuadro actual" style={{ opacity: imagen ? 1 : 0 }} />
          {imagen && portada && actual === 0 && !suena && <img className="montaje-portada-preview" alt="Portada del montaje" src={portada.url} />}
          {!imagen && <span>Solo audio</span>}
        </div>
        <div className="montaje-transporte">
          <span className="montaje-indice">Clip {clipActual + 1} / {inicios.length}</span>
          <div className="montaje-mando">
            <button type="button" aria-label="Clip anterior" title="Clip anterior" disabled={!duracion || clipActual === 0} onClick={() => irAlClip(clipActual - 1)}><Icono de="anterior" /></button>
            <button type="button" className="montaje-play" disabled={!duracion} aria-label={suena ? 'Pausar' : 'Reproducir'} title={suena ? 'Pausar' : 'Reproducir'} onClick={alternar}><Icono de={suena ? 'pausa' : 'video'} /></button>
            <button type="button" aria-label="Clip siguiente" title="Clip siguiente" disabled={!duracion || clipActual === inicios.length - 1} onClick={() => irAlClip(clipActual + 1)}><Icono de="siguiente" /></button>
          </div>
          <MenuMontaje nombre="Velocidad de reproducción" valor={velocidad} valores={[.25, .5, .75, 1, 1.5, 2]}
            texto={n => String(n).replace('.', ',') + '×'} cambiar={n => { if (video.current) video.current.playbackRate = n }} />
        </div>
      </div>
      {inicios.length > 1 && <div className="montaje-inspector">
        <div className="montaje-fila"><h4>Revisar unión</h4>
          <MenuMontaje nombre="Elegir unión" valor={union} valores={inicios.slice(1).map((_, i) => i + 1)} texto={n => `Clips ${n} → ${n + 1}`} cambiar={n => {
            if (intervalo.current) video.current?.pause()
            intervalo.current = null
            setUnion(n)
          }} />
        </div>
        <div className="montaje-comparacion">
          {['Salida', 'Entrada'].map((lado, i) => <figure key={lado}>
            {fotogramas[i] && <img alt={`${lado} del clip ${union + i}`} src={fotogramas[i]} />}
            <figcaption>{lado} · {union + i}</figcaption>
          </figure>)}
        </div>
        <div className="montaje-fila"><span>A cada lado</span>
          <MenuMontaje nombre="A cada lado" valor={margen} valores={[.5, 1, 2]} texto={n => String(n).replace('.', ',') + ' s'} cambiar={n => {
            if (intervalo.current) video.current?.pause()
            intervalo.current = null
            setMargen(n)
          }} />
        </div>
        <div className="montaje-herramientas">
          <button type="button" className="montaje-probar" disabled={!duracion} onClick={revisar}><Icono de="video" />Probar unión</button>
          <button type="button" aria-pressed={bucle} onClick={() => {
            if (intervalo.current) intervalo.current.bucle = !bucle
            setBucle(!bucle)
          }}><Icono de="recargar" />Bucle</button>
        </div>
      </div>}
    </div>
    {error && <small role="alert">{error}</small>}
    <div className="montaje-fila montaje-titulo-pistas"><h4>Línea de tiempo</h4>
      {duracion > 0 && !exactos && inicios.length > 1 && <small title="Este video se guardó sin marcas de corte.">Cortes aproximados</small>}</div>
    <div className="ugc-montaje-pistas">
      <span className="ugc-montaje-etiqueta">Posición</span>
      <div className="montaje-regla"><div aria-hidden="true">{[0, .25, .5, .75, 1].map(p => <span key={p}>{tiempo(duracion * p)}</span>)}</div>
        <input type="range" aria-label="Posición en el montaje" aria-valuetext={tiempo(actual)} min={0} max={duracion || 1} step="any" disabled={!duracion} value={actual} onChange={e => buscar(Number(e.target.value))} /></div>
      <button type="button" className="ugc-montaje-etiqueta" title={imagen ? 'Ocultar imagen' : 'Mostrar imagen'} aria-pressed={imagen} onClick={() => {
        if (video.current) video.current.style.opacity = imagen ? '0' : ''
        setImagen(!imagen)
      }}><Icono de="claqueta" />Video</button>
      <div className="ugc-montaje-clips">
        {inicios.map((s, i) => <button type="button" key={i} disabled={!duracion} className={actual >= s && (actual < finDe(i) || i === inicios.length - 1) ? 'actual' : ''}
          style={{ flexGrow: finDe(i) - s }} aria-label={`Ir al clip ${i + 1}, ${tiempo(s)}`} title={`Clip ${i + 1} · ${tiempo(s)}`}
          onClick={() => irAlClip(i)}>
          {muestras[i] && <img alt="" src={muestras[i]} />}
          <span><b><em>Clip </em>{i + 1}</b><small>{(finDe(i) - s).toFixed(1).replace('.', ',')} s</small></span>
        </button>)}
        <i className="ugc-montaje-cursor" style={{ left: (duracion ? actual / duracion * 100 : 0) + '%' }} />
      </div>
      <button type="button" className="ugc-montaje-etiqueta" title={mudo ? 'Activar audio' : 'Silenciar audio'} aria-pressed={!mudo}
        onClick={() => { if (video.current) video.current.muted = !video.current.muted }}><Icono de={mudo ? 'silencio' : 'sonido'} />Audio</button>
      <div className={'ugc-montaje-onda' + (mudo ? ' silenciada' : '')}>
        {picos.length ? picos.map((p, i) => <i key={i} style={{ height: Math.max(2, p * 100 * gananciaMontaje((i + .5) * duracion / picos.length, duracion, entrada, salida)) + '%' }} />) : <span>Audio del video</span>}
        <i className="ugc-montaje-cursor" style={{ left: (duracion ? actual / duracion * 100 : 0) + '%' }} />
      </div>
    </div>
    <AcabadoMontaje id={id} titulo={titulo} foto={foto} video={video} duracion={duracion}
      entrada={entrada} salida={salida} cambiarEntrada={setEntrada} cambiarSalida={setSalida} portada={portada}
      elegir={p => { setPortada(p); if (p) { video.current?.pause(); buscar(0) } }} />
  </section>
}
