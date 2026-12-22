import { useEffect, useState } from 'react'
import { Anotar } from './Anotar'
import { Icono } from './Iconos'

/** La URL con la que el servidor sirve una imagen adjunta (`data/attachments`). */
export function imageUrl(path: string): string {
  return `/api/attachments/${encodeURIComponent(path.split(/[\\/]/).pop() ?? '')}`
}

/** Una imagen adjunta: su ruta en el disco y de dónde se dibuja. */
export interface Attached {
  path: string
  src: string
}

/**
 * Las miniaturas de las imágenes adjuntas, como en T3 Code. Clic la amplía; con `onRemove`, la × la quita; y con
 * `onAnotar`, el lápiz deja dibujar sobre ella (`Anotar.tsx`) y entrega la imagen ya marcada, que la reemplaza.
 */
export function Thumbs({ images, onRemove, onAnotar }: { images: Attached[]; onRemove?(image: Attached): void; onAnotar?(image: Attached, marcada: Blob): Promise<void> }) {
  const [open, setOpen] = useState<string | null>(null)
  const [anotando, setAnotando] = useState<Attached | null>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(null)
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [open])

  if (!images.length) return null
  return (
    <div className="thumbs">
      {images.map((image) => (
        <div key={image.path} className="thumb">
          <button onClick={() => setOpen(image.src)} title="Ampliar">
            <img src={image.src} alt="" loading="lazy" decoding="async" />
          </button>
          {onRemove && (
            <button className="thumb-x" title="Quitar" onClick={() => onRemove(image)}>
              ×
            </button>
          )}
          {onAnotar && (
            <button className="thumb-marcar" title="Dibujar sobre la imagen: señala lo que quieres que vea" aria-label="Dibujar sobre la imagen" onClick={() => setAnotando(image)}>
              <Icono de="lapiz" className="icon-trazo" />
            </button>
          )}
        </div>
      ))}
      {open && (
        <div className="lightbox" onClick={() => setOpen(null)}>
          <img src={open} alt="" />
        </div>
      )}
      {anotando && onAnotar && <Anotar key={anotando.src} src={anotando.src} onUsar={(marcada) => onAnotar(anotando, marcada)} onCerrar={() => setAnotando(null)} />}
    </div>
  )
}
