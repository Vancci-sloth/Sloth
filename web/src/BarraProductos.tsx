import { useLayoutEffect, useRef, useState } from 'react'
import { gsap } from 'gsap'
import { Icono } from './Iconos'
import './BarraProductos.css'

export type Lugar = 'tienda' | 'coleccion'
export type Producto = 'avatar' | 'efectos'

const PRODUCTOS = [
  { id: 'avatar', nombre: 'Animaciones de avatar', corto: 'Avatar', icono: 'estrella' },
  { id: 'efectos', nombre: 'Efectos de perfil', corto: 'Perfil', icono: 'crear' }
] as const
/** Si la dejaste plegada, así vuelve. */
const CHICA = 'comunidad:tienda-barra-chica'

interface Props {
  lugar: Lugar
  producto: Producto
  enTienda: Record<Producto, number>
  /** Cuánto es tuyo; sin número mientras no se sepa. */
  tuyos?: number
  saldo: string | number
  ir: (lugar: Lugar, producto?: Producto) => void
}

/** La barra de la izquierda: los productos de la tienda y tu colección. Se puede plegar. */
export function BarraProductos({ lugar, producto, enTienda, tuyos, saldo, ir }: Props) {
  const [chica, encoger] = useState(() => localStorage.getItem(CHICA) === '1')
  const raiz = useRef<HTMLElement>(null)
  const tocada = useRef(false)

  // Al plegar o abrir, todo salta a su sitio.
  useLayoutEffect(() => {
    if (!tocada.current) return
    const medios = gsap.matchMedia(raiz)
    medios.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from('.productos-icono', { scale: 0.3, rotation: chica ? -120 : 120, duration: 0.8, stagger: 0.05, ease: 'elastic.out(1.2, 0.5)', clearProps: 'all' })
      gsap.from('.productos-fichas > i', { scale: 0, duration: 0.9, delay: 0.15, ease: 'elastic.out(1.4, 0.45)', clearProps: 'all' })
      if (!chica) gsap.from('.productos-texto', { x: -18, autoAlpha: 0, duration: 0.4, delay: 0.12, stagger: 0.04, ease: 'back.out(2)', clearProps: 'all' })
    })
    return () => medios.revert()
  }, [chica])

  function cambia() {
    tocada.current = true
    encoger(!chica)
    try {
      localStorage.setItem(CHICA, chica ? '0' : '1')
    } catch {
      // Sin espacio: solo dura lo que la página.
    }
  }

  return (
    <nav ref={raiz} className="productos" data-chica={chica || undefined} aria-label="Productos">
      <button className="productos-plegar" aria-expanded={!chica} title={chica ? 'Abrir la barra' : 'Plegar la barra'} aria-label={chica ? 'Abrir la barra' : 'Plegar la barra'} onClick={cambia}>
        <i aria-hidden="true" /><span className="productos-texto">Plegar</span>
      </button>
      <div role="group" aria-label="Animaciones">
        <h2><span>Animaciones</span></h2>
        {PRODUCTOS.map((p) => (
          <button key={p.id} data-producto={p.id} aria-current={lugar === 'tienda' && producto === p.id ? 'page' : undefined} title={p.nombre} aria-label={`Tienda: ${p.nombre}`} onClick={() => ir('tienda', p.id)}>
            <i className="productos-icono"><Icono de={p.icono} /></i>
            <span className="productos-texto">{p.corto}</span>
            <em>{enTienda[p.id]}</em>
          </button>
        ))}
      </div>
      <div role="group" aria-label="Lo tuyo">
        <h2><span>Lo tuyo</span></h2>
        <button data-producto="coleccion" aria-current={lugar === 'coleccion' ? 'page' : undefined} title={chica ? 'Mi colección' : undefined} aria-label="Mi colección" onClick={() => ir('coleccion')}>
          <i className="productos-icono"><Icono de="corazon" /></i>
          <span className="productos-texto">Mi colección</span>
          {tuyos !== undefined && <em>{tuyos}</em>}
        </button>
      </div>
      <p className="productos-fichas" aria-live="polite" title={`Tus fichas: ${saldo}`}>
        <i><Icono de="estrella" /></i>
        <span className="productos-texto"><small>Tus fichas</small><b>{saldo}</b></span>
      </p>
    </nav>
  )
}
