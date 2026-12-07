import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Icono } from './Iconos'
import './RecortarFoto.css'
import './Perfil.css'

/**
 * El encuadre del banner del perfil: la imagen que elegiste, dentro de la franja con la que sale arriba de tu tarjeta
 * (tres veces más ancha que alta). Se arrastra para moverla y se acerca con la barra. Sale de 1200 × 400 en WebP.
 *
 * Como en `RecortarFoto.tsx`, las cuentas son las mismas al dibujar y al guardar: la imagen siempre llena la franja
 * (`escala`), y `donde` dice qué parte de lo que sobra queda fuera por la izquierda y por arriba, de 0 a 1.
 */
const ANCHO = 1200
const ALTO = 400

export function RecortarBanner({ archivo, onListo, onCancelar }: { archivo: File; onListo(banner: Blob): void; onCancelar(): void }) {
  const [url, setUrl] = useState('')
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [error, setError] = useState('')
  const [zoom, setZoom] = useState(1)
  const [donde, setDonde] = useState({ x: 0.5, y: 0.5 })
  const [caja, setCaja] = useState({ an: 480, al: 160 })
  const marco = useRef<HTMLDivElement>(null)
  const arrastre = useRef<{ id: number; x: number; y: number; de: { x: number; y: number } } | null>(null)

  useEffect(() => {
    const u = URL.createObjectURL(archivo)
    setUrl(u)
    const i = new Image()
    i.onload = () => setImg(i)
    i.onerror = () => setError('No se pudo abrir esa imagen.')
    i.src = u
    return () => URL.revokeObjectURL(u)
  }, [archivo])

  useLayoutEffect(() => {
    const el = marco.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setCaja({ an: e.contentRect.width, al: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const an = img?.naturalWidth || 1
  const al = img?.naturalHeight || 1
  const escala = Math.max(caja.an / an, caja.al / al) * zoom
  const sobra = { x: Math.max(0, an * escala - caja.an), y: Math.max(0, al * escala - caja.al) }
  const entre = (v: number) => Math.min(1, Math.max(0, v))

  function guardar() {
    if (!img) return
    const lienzo = document.createElement('canvas')
    lienzo.width = ANCHO
    lienzo.height = ALTO
    const ctx = lienzo.getContext('2d')
    if (!ctx) return setError('Tu navegador no pudo recortar la imagen.')
    const k = ANCHO / caja.an
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, -sobra.x * donde.x * k, -sobra.y * donde.y * k, an * escala * k, al * escala * k)
    lienzo.toBlob((b) => (b ? onListo(b) : setError('No se pudo recortar la imagen.')), 'image/webp', 0.88)
  }

  return (
    <div className="recortar">
      <div
        ref={marco}
        className="recortar-banner"
        onPointerDown={(e) => {
          if (arrastre.current) return
          arrastre.current = { id: e.pointerId, x: e.clientX, y: e.clientY, de: donde }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const a = arrastre.current
          if (a?.id !== e.pointerId) return
          // Arrastrar a la derecha enseña lo de la izquierda: sobra menos por ese lado.
          setDonde({ x: sobra.x ? entre(a.de.x - (e.clientX - a.x) / sobra.x) : 0.5, y: sobra.y ? entre(a.de.y - (e.clientY - a.y) / sobra.y) : 0.5 })
        }}
        onPointerUp={() => (arrastre.current = null)}
        onPointerCancel={() => (arrastre.current = null)}
      >
        {url && (
          <img
            src={url}
            alt=""
            draggable={false}
            style={{ width: an * escala, height: al * escala, left: -sobra.x * donde.x, top: -sobra.y * donde.y, visibility: img ? undefined : 'hidden' }}
          />
        )}
      </div>

      <p className="recortar-ayuda">Arrastra la imagen hasta que la franja se vea como quieres.</p>

      <div className="recortar-mandos">
        <button className="com-boton" title="Alejar" aria-label="Alejar" onClick={() => setZoom((z) => Math.max(1, z / 1.2))}>
          <Icono de="alejar" />
        </button>
        <input type="range" className="recortar-barra" min={1} max={3} step={0.01} value={zoom} aria-label="Qué tan cerca" onChange={(e) => setZoom(Number(e.target.value))} />
        <button className="com-boton" title="Acercar" aria-label="Acercar" onClick={() => setZoom((z) => Math.min(3, z * 1.2))}>
          <Icono de="acercar" />
        </button>
      </div>

      {error && <p className="bad small">{error}</p>}

      <div className="com-caja-pie">
        <button className="esc-cancelar" onClick={onCancelar}>
          Cancelar
        </button>
        <button className="esc-listo" disabled={!img} onClick={guardar}>
          Usar este banner
        </button>
      </div>
    </div>
  )
}
