import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { gsap } from 'gsap'
import { EFECTOS_PERFIL, type ColeccionPerfil, type Efecto } from '../../shared/redes-perfil'
import type { Autor } from '../../shared/types'
import { BarraTienda } from './BarraTienda'
import { Cara } from './Comunidad'
import { EfectoEn3D } from './EfectoEn3D'
import { EfectoDePerfil } from './EfectoPerfil'
import { useFichasVivas } from './fichasVivas'
import { Icono } from './Iconos'
import { TarjetaPerfil } from './Perfil'

const ORDENES = ['Destacados', 'Precio: menor', 'Precio: mayor', 'Nombre'] as const

interface Props {
  /** La tienda entera o, en tu colección, solo los tuyos y sin barra. */
  lugar: 'tienda' | 'coleccion'
  irATienda: () => void
  /** Se cerró el detalle. */
  alCerrar?: () => void
  favoritas: string[]
  autor: Autor
  coleccion?: ColeccionPerfil
  equipado?: Efecto
  comprando: boolean
  error: string
  comprar: (id: Efecto) => void
  equipar: (id?: Efecto) => void
  /** El botón de favoritas, el mismo que el de las decoraciones. */
  corazon: (id: Efecto) => ReactNode
  /** El que se abre en su detalle nada más entrar. */
  abre?: Efecto
}

/** Los efectos de perfil de la tienda: cada ficha es una tarjeta en pequeño con el efecto encima. */
export function TiendaEfectos({ lugar, irATienda, alCerrar, favoritas, autor, coleccion, equipado, comprando, error, comprar, equipar, corazon, abre }: Props) {
  const [copiado, setCopiado] = useState(false)
  const [buscado, buscar] = useState('')
  const [categoria, filtrar] = useState('Todos')
  const [orden, ordenar] = useState<(typeof ORDENES)[number]>('Destacados')
  const [abierto, abrir] = useState<Efecto | undefined>(abre)
  const dialogo = useRef<HTMLDialogElement>(null)
  // Lo que se pide desde fuera (el banner) también se abre.
  useEffect(() => {
    if (abre) abrir(abre)
  }, [abre])
  const malla = useFichasVivas([orden, buscado, categoria])
  useEffect(() => {
    setCopiado(false)
    if (abierto && !dialogo.current?.open) dialogo.current?.showModal()
  }, [abierto])
  useLayoutEffect(() => {
    if (!abierto) return
    const medios = gsap.matchMedia(dialogo)
    medios.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from('.tavatar-detalle-texto > *', { x: -36, autoAlpha: 0, duration: 0.5, delay: 0.2, stagger: 0.09, ease: 'back.out(1.8)' })
      gsap.from('.tavatar-detalle-tarjeta', { y: 90, scale: 0.7, autoAlpha: 0, duration: 1, delay: 0.1, ease: 'elastic.out(1, 0.7)' })
      gsap.from('.tefecto-sello, .tavatar-detalle-botones', { y: -30, autoAlpha: 0, duration: 0.45, delay: 0.25, stagger: 0.07, ease: 'back.out(2)' })
      gsap.from('.tefecto-ambiente', { autoAlpha: 0, scale: 1.3, duration: 1.4, ease: 'power2.out' })
    })
    return () => medios.revert()
  }, [abierto])

  const llano = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const enCategoria = (e: (typeof EFECTOS_PERFIL)[number], c: string) => c === 'Todos' || (c === 'Gratis' ? !e.precio : favoritas.includes(e.id))
  const delLugar = EFECTOS_PERFIL.filter((e) => lugar === 'tienda' || coleccion?.propias.includes(e.id))
  const categorias = ['Todos', 'Gratis', 'Favoritos'].map((c) => ({ nombre: c, cuantas: delLugar.filter((e) => enCategoria(e, c)).length }))
  const visibles = delLugar.filter((e) => enCategoria(e, categoria) && llano(e.nombre).includes(llano(buscado.trim())))
    .sort((x, y) => (orden === 'Nombre' ? x.nombre.localeCompare(y.nombre) : orden === 'Precio: menor' ? x.precio - y.precio : orden === 'Precio: mayor' ? y.precio - x.precio : 0))
  const tuyo = (id: Efecto) => !!coleccion?.propias.includes(id)
  const item = EFECTOS_PERFIL.find((e) => e.id === abierto)

  return (
    <>
      {lugar === 'tienda' && (
        <BarraTienda categorias={categorias} categoria={categoria} filtrar={filtrar} buscado={buscado} buscar={buscar} que="efecto" ordenes={ORDENES} orden={orden} ordenar={ordenar}>
          {equipado && <button onClick={() => equipar(undefined)}>Quitar el efecto</button>}
        </BarraTienda>
      )}
      <div ref={malla} className="tavatar-cuadricula" key={`${orden}-${categoria}`}>
        {lugar === 'coleccion' && equipado && (
          <article className="tavatar-ficha tavatar-efecto tefecto-ninguno"><button onClick={() => equipar(undefined)}><span className="sin-adorno" /><strong>Ninguno</strong><small>Quitar el efecto</small></button></article>
        )}
        {visibles.map((e, n) => (
          <article key={e.id} className="tavatar-ficha tavatar-efecto" data-puesta={equipado === e.id || undefined} style={{ '--turno': n } as CSSProperties}>
            <button onClick={() => abrir(e.id)}>
              <span className="tefecto-maqueta" aria-hidden="true">
                <i className="tefecto-banner" />
                <span className="tefecto-cara tavatar-doble"><img className="tavatar-logo" src="/icon.svg" alt="" /><Cara autor={autor} /></span>
                <i className="tefecto-linea" /><i className="tefecto-linea corta" />
              </span>
              <EfectoDePerfil id={e.id} />
              <span className="tefecto-pie"><strong>{e.nombre}</strong><small>{equipado === e.id ? 'Puesto' : tuyo(e.id) ? 'En tu colección' : e.precio ? `${e.precio} fichas` : 'Gratis'}</small></span>
            </button>
          </article>
        ))}
        {!visibles.length && (
          <div className="catalogo-vacia">
            {lugar === 'coleccion' && !delLugar.length ? <><span>Todavía no tienes efectos en tu colección.</span><button onClick={irATienda}>Ver tienda</button></> : <span>Ningún efecto coincide.</span>}
          </div>
        )}
      </div>
      {item && (
        <dialog ref={dialogo} className="tavatar-detalle tefecto-detalle" aria-labelledby="titulo-efecto" onClose={() => { abrir(undefined); alCerrar?.() }} onClick={(e) => e.target === e.currentTarget && abrir(undefined)}>
          <div className="tavatar-detalle-caja" key={item.id}>
            <div className="tavatar-detalle-lado">
              <EfectoEn3D id={item.id} nombre={item.nombre} />
              <div className="tavatar-detalle-texto tefecto-texto"><h2 id="titulo-efecto">{item.nombre}</h2><p>Muestra este efecto cuando alguien vea tu perfil.</p><b>{item.precio ? `${item.precio} fichas` : 'Gratis'}</b></div>
              {tuyo(item.id) ? (
                <button className="tavatar-comprar" onClick={() => equipar(item.id)}>Aplicar</button>
              ) : (
                <button className="tavatar-comprar" disabled={!coleccion || comprando || coleccion.saldo < item.precio} onClick={() => comprar(item.id)}>
                  {comprando ? 'Comprando…' : coleccion && coleccion.saldo < item.precio ? 'Saldo insuficiente' : item.precio ? `Comprar por ${item.precio} fichas` : 'Conseguir gratis'}
                </button>
              )}
              {error && <p role="alert" className="tavatar-detalle-error">{error}</p>}
            </div>
            <div className="tavatar-detalle-escena">
              <div className="tefecto-ambiente" aria-hidden="true"><EfectoDePerfil id={item.id} /></div>
              <span className="tefecto-sello"><Icono de="crear" /> Efecto animado</span>
              <div className="tavatar-detalle-botones">
                {corazon(item.id)}
                <button title={copiado ? 'Copiado' : 'Copiar el nombre'} onClick={() => void navigator.clipboard.writeText(item.nombre).then(() => setCopiado(true), () => {})}><Icono de={copiado ? 'palomita' : 'compartir'} /></button>
                <button title="Cerrar" onClick={() => abrir(undefined)}><Icono de="cerrar" /></button>
              </div>
              <div className="tavatar-detalle-tarjeta">
                <TarjetaPerfil de={{ ...autor, tema: { ...autor.tema, efecto: item.id } }} compacta>
                  <div className="tefecto-mensaje" aria-hidden="true">Enviar mensaje a @{autor.nombre}</div>
                </TarjetaPerfil>
              </div>
            </div>
          </div>
        </dialog>
      )}
    </>
  )
}
