import { useEffect, useRef, useState } from 'react'
import { Icono } from './Iconos'
import './VisorGlb.css'

/**
 * Un modelo 3D de la comunidad que se gira: su `.glb` (`AdjuntoComunidad.glb`), en la publicación y en la ficha de uno
 * instalado. Mientras llega (o si no se puede abrir) se ve su foto. three.js se baja la primera vez que se abre uno
 * (`visorGlbEscena.ts`), y quieto no dibuja nada.
 */
export function VisorGlb({ url, foto, className = '' }: { url: string; foto?: string; className?: string }) {
  const caja = useRef<HTMLDivElement>(null)
  const [estado, setEstado] = useState<'cargando' | 'listo' | 'error'>('cargando')
  const [tocado, setTocado] = useState(false)
  // Si la GPU pierde el lienzo (otra app la acapara, se reinicia el controlador), se monta otra vez.
  const [vuelta, setVuelta] = useState(0)
  useEffect(() => {
    const el = caja.current
    if (!el) return
    setEstado('cargando')
    const control = new AbortController()
    let quitar: (() => void) | undefined
    import('./visorGlbEscena')
      .then((m) => m.montarGlb(el, url, control.signal, { alTocar: () => setTocado(true), alPerder: () => setVuelta((n) => n + 1) }))
      .then(
        (q) => {
          if (control.signal.aborted) return q()
          quitar = q
          setEstado('listo')
        },
        () => !control.signal.aborted && setEstado('error')
      )
    return () => {
      control.abort()
      quitar?.()
    }
  }, [url, vuelta])
  return (
    <div className={`visor-glb ${estado} ${className}`}>
      <div ref={caja} className="visor-glb-lienzo" />
      {estado !== 'listo' && foto && <img className="visor-glb-foto" src={foto} alt="" draggable={false} />}
      {estado === 'listo' && !tocado && (
        <span className="visor-glb-pista">
          <Icono de="girar" /> Arrastra para girarlo
        </span>
      )}
    </div>
  )
}
