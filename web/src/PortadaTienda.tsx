import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { gsap } from 'gsap'
import { Icono } from './Iconos'

interface Props {
  /** La que manda el servidor: una dirección https o un `data:image/…;base64,…` (PNG, JPG, GIF o WebP). */
  imagen?: string
  /** La de la casa, mientras el servidor no mande otra. */
  deCasa: string
  etiqueta: string
  titulo: string[]
  texto: string
  probar: () => void
  /** Los artículos destacados. */
  children: ReactNode[]
}

/** El banner grande de la tienda: la foto del servidor, que entra con zoom y sigue al cursor, y lo que flota encima. */
export function PortadaTienda({ imagen, deCasa, etiqueta, titulo, texto, probar, children }: Props) {
  const raiz = useRef<HTMLDivElement>(null)
  const [fallida, fallar] = useState<string>()
  const foto = imagen && imagen !== fallida ? imagen : deCasa

  useLayoutEffect(() => {
    const caja = raiz.current!
    const medios = gsap.matchMedia(raiz)
    medios.add('(prefers-reduced-motion: no-preference)', () => {
      gsap
        .timeline()
        .from(caja, { y: 40, scale: 0.94, autoAlpha: 0, duration: 0.7, ease: 'back.out(1.5)' })
        .from('.tavatar-foto', { scale: 1.45, duration: 2.6, ease: 'power3.out' }, 0)
        .from('.tavatar-lema > :not(h2)', { x: -50, autoAlpha: 0, duration: 0.6, stagger: 0.12, ease: 'back.out(1.7)', clearProps: 'all' }, 0.25)
        .from('.tavatar-palabra', { yPercent: 120, rotation: 10, duration: 0.8, stagger: 0.09, ease: 'back.out(2)' }, 0.3)
        .from('.tavatar-salta', { y: 130, scale: 0, rotation: -60, duration: 1.1, stagger: 0.15, ease: 'elastic.out(1, 0.6)' }, 0.45)

      // Lo que no acaba va a pasos: gasta poco.
      gsap.to('.tavatar-salta :is(.avatar-probador, .portada-mini)', { y: -16, duration: 1.8, repeat: -1, yoyo: true, ease: 'steps(24)', stagger: { each: 0.45, from: 'start' } })

      // Profundidad: la foto va contra el cursor y las decoraciones, con él.
      const capas = ([['.tavatar-fondo', -22], ['.tavatar-destacadas', 16], ['.tavatar-lema', 6]] as const).map(([que, cuanto]) => {
        const capa = caja.querySelector(que)
        return { cuanto, x: gsap.quickTo(capa, 'x', { duration: 0.7, ease: 'power3.out' }), y: gsap.quickTo(capa, 'y', { duration: 0.7, ease: 'power3.out' }) }
      })
      const mover = (x: number, y: number) => capas.forEach((c) => { c.x(x * c.cuanto); c.y(y * c.cuanto) })
      const sigue = (e: PointerEvent) => {
        const r = caja.getBoundingClientRect()
        mover((e.clientX - r.left) / r.width - 0.5, (e.clientY - r.top) / r.height - 0.5)
      }
      const suelta = () => mover(0, 0)
      caja.addEventListener('pointermove', sigue)
      caja.addEventListener('pointerleave', suelta)
      return () => {
        caja.removeEventListener('pointermove', sigue)
        caja.removeEventListener('pointerleave', suelta)
      }
    })
    return () => medios.revert()
  }, [])

  return (
    <div ref={raiz} className="tavatar-portada">
      <div className="tavatar-fondo" aria-hidden="true"><img className="tavatar-foto" src={foto} alt="" decoding="async" onError={() => fallar(imagen)} /></div>
      <div className="tavatar-velo" aria-hidden="true" />
      <div className="tavatar-lema">
        <small>{etiqueta}</small>
        <h2 aria-label={titulo.join(' ')}>{titulo.map((p) => <span key={p} className="tavatar-hueco" aria-hidden="true"><span className="tavatar-palabra">{p}</span></span>)}</h2>
        <p>{texto}</p>
        <button onClick={probar}>Probar ahora<Icono de="siguiente" /></button>
      </div>
      <div className="tavatar-destacadas">{children.map((c, n) => <span key={n} className="tavatar-salta">{c}</span>)}</div>
    </div>
  )
}
