import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { gsap } from 'gsap'
import { DECORACIONES, EFECTOS_PERFIL, type ColeccionPerfil, type TemaPerfil } from '../../shared/redes-perfil'
import type { Autor } from '../../shared/types'
import { AdornoAvatar } from './AdornoAvatar'
import { pideColeccion, type Coleccion } from './apiPerfil'
import { Cara } from './Comunidad'
import { EfectoDePerfil } from './EfectoPerfil'
import { Icono } from './Iconos'
import './SeccionEfectos.css'

type Cambio = Pick<TemaPerfil, 'efecto'> | Pick<TemaPerfil, 'decoracion'>
type Articulo = ColeccionPerfil['propias'][number]

interface Props {
  autor: Autor
  tema?: TemaPerfil | null
  /** Se lo pone (queda por guardar). */
  poner: (cambio: Cambio) => void
  /** Lo enseña en la tarjeta mientras el cursor está encima; `null`, la deja como estaba. */
  probar: (cambio: Cambio | null) => void
  /** Lleva a la tienda; con `articulo` (lo que aún no es tuyo), directo a su compra. */
  comprar: (vista: 'efectos' | 'tienda', articulo?: Articulo) => void
}

/** Elegir lo que se mueve en tu perfil: el efecto de la tarjeta entera y la animación que rodea tu foto. */
export function SeccionEfectos({ autor, tema, poner, probar, comprar }: Props) {
  const [que, ver] = useState<'efecto' | 'avatar'>('efecto')
  const [coleccion, setColeccion] = useState<Coleccion>()
  const [apagada, setApagada] = useState(false)
  const malla = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let activa = true
    void pideColeccion().then((c) => { if (activa) setColeccion(c) }, () => { if (activa) setApagada(true) })
    return () => { activa = false }
  }, [])
  // Se prueba cuando el cursor se queda un momento: al cruzar las fichas no parpadea ni traba.
  const espera = useRef<number>(undefined)
  const asoma = (cambio: Cambio | null) => {
    clearTimeout(espera.current)
    espera.current = window.setTimeout(() => probar(cambio), cambio ? 160 : 260)
  }
  // Al salir de la sección, la tarjeta vuelve a lo puesto.
  useEffect(() => () => { clearTimeout(espera.current); probar(null) }, [])
  useLayoutEffect(() => {
    const medios = gsap.matchMedia(malla)
    medios.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from('.tmueve-opcion', { y: 14, autoAlpha: 0, duration: 0.4, stagger: 0.025, ease: 'power2.out', clearProps: 'all' })
    })
    return () => medios.revert()
  }, [que])

  const opcion = (clave: string, nombre: string, precio: number, puesta: boolean, cambio: Cambio, dibujo: ReactNode) => {
    const mia = !precio || !!coleccion?.propias.some((p) => p === (Object.values(cambio)[0] ?? ''))
    return (
      <span key={clave} className="tmueve-opcion">
        <button role="radio" aria-checked={puesta} title={mia ? nombre : `${nombre}: ${precio} fichas en la tienda`}
          onClick={() => (mia ? poner(cambio) : comprar(que === 'efecto' ? 'efectos' : 'tienda', Object.values(cambio)[0] as Articulo))}
          onPointerEnter={() => asoma(cambio)} onPointerLeave={() => asoma(null)} onFocus={() => asoma(cambio)} onBlur={() => asoma(null)}>
          {dibujo}
          <b>{nombre}</b>
          {!mia && <small><Icono de="candado" /> {precio}</small>}
        </button>
      </span>
    )
  }
  const maqueta = (efecto?: TemaPerfil['efecto']) => <span className="tmueve-maqueta" aria-hidden="true"><i /><em />{efecto ? <EfectoDePerfil id={efecto} /> : <span className="sin-adorno" />}</span>
  const cara = (decoracion?: TemaPerfil['decoracion']) => <span className="avatar-probador tmueve-cara" aria-hidden="true"><Cara autor={autor} /><AdornoAvatar id={decoracion} /></span>

  return (
    <section className="miperfil-tarjeta" data-de="efectos">
      <div className="miperfil-titulo">
        <span className="miperfil-sello"><Icono de="crear" /></span>
        <div>
          <h2>Efectos y animaciones</h2>
          <p>Pasa el cursor para probarlo en tu tarjeta y pulsa para ponértelo.</p>
        </div>
      </div>
      <div className="tmueve-vistas">
        <button aria-pressed={que === 'efecto'} onClick={() => ver('efecto')}>Efecto de perfil</button>
        <button aria-pressed={que === 'avatar'} onClick={() => ver('avatar')}>Animación del avatar</button>
        <button className="tmueve-tienda" onClick={() => comprar(que === 'efecto' ? 'efectos' : 'tienda')}><Icono de="regalo" /> Tienda{coleccion ? ` · ${coleccion.saldo} fichas` : ''}</button>
      </div>
      <div ref={malla} className="tmueve-malla" data-que={que} key={que} role="radiogroup" aria-label={que === 'efecto' ? 'Efecto de perfil' : 'Animación del avatar'}>
        {que === 'efecto' ? <>
          {opcion('nada', 'Ninguno', 0, !tema?.efecto, { efecto: undefined }, maqueta())}
          {EFECTOS_PERFIL.map((e) => opcion(e.id, e.nombre, e.precio, tema?.efecto === e.id, { efecto: e.id }, maqueta(e.id)))}
        </> : <>
          {opcion('nada', 'Ninguna', 0, !tema?.decoracion, { decoracion: undefined }, cara())}
          {DECORACIONES.map((d) => opcion(d.id, d.nombre, d.precio, tema?.decoracion === d.id, { decoracion: d.id }, cara(d.id)))}
        </>}
      </div>
      {(apagada || coleccion?.muestra) && <p className="tmueve-aviso">La tienda aún no está activa en el servidor: {coleccion?.muestra ? 'lo que ves como tuyo es de muestra' : 'puedes ver cómo queda'}, y puede que no se guarde.</p>}
    </section>
  )
}
