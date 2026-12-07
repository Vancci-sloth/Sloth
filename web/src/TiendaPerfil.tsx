import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { gsap } from 'gsap'
import { DECORACIONES, EFECTOS_PERFIL, type Decoracion, type Efecto } from '../../shared/redes-perfil'
import type { Autor } from '../../shared/types'
import { BarraProductos } from './BarraProductos'
import { BarraTienda } from './BarraTienda'
import { EfectoDePerfil } from './EfectoPerfil'
import { compraArticulo, marcaFavorita, pideColeccion, type Coleccion } from './apiPerfil'
import { Cara } from './Comunidad'
import { useFichasVivas } from './fichasVivas'
import { Icono } from './Iconos'
import { PortadaTienda } from './PortadaTienda'

import { AdornoAvatar } from './AdornoAvatar'
import { conEstilo } from './estiloNombre'
import { TarjetaPerfil } from './Perfil'
import { TiendaEfectos } from './TiendaEfectos'
import './TiendaPerfil.css'

const TEMAS: { nombre: string; de: Decoracion[] }[] = [
  { nombre: 'Cielo', de: ['orbita', 'eclipse', 'luna', 'angel', 'burbujas'] },
  { nombre: 'Animales', de: ['felino', 'conejo', 'mariposas', 'fenix'] },
  { nombre: 'Naturaleza', de: ['sakura', 'laurel', 'escarcha', 'mariposas'] },
  { nombre: 'Neón', de: ['prisma', 'auriculares', 'orbita', 'corazones'] }
]
/** Las favoritas mientras el servidor no las guarde: en esta computadora. */
const FAVORITAS = 'comunidad:decoraciones-favoritas'
const PORTADA: Decoracion[] = ['mariposas', 'luna', 'conejo']
const PORTADA_EFECTOS: Efecto[] = ['ef-kitsune', 'ef-alas', 'ef-carmesi']
const ORDENES = ['Destacadas', 'Precio: menor', 'Precio: mayor', 'Nombre'] as const

interface Props {
  autor: Autor
  equipada?: Decoracion
  efecto?: Efecto
  inicial: 'coleccion' | 'tienda' | 'efectos'
  /** Lo que se abre en su detalle nada más entrar. */
  abre?: Decoracion | Efecto
  cerrar: () => void
  equipar: (id?: Decoracion) => void
  equiparEfecto: (id?: Efecto) => void
}

export function TiendaPerfil({ autor, equipada, efecto, inicial, abre, cerrar, equipar, equiparEfecto }: Props) {
  // Dónde estás (la tienda o lo que ya es tuyo) y qué producto miras.
  const [lugar, setLugar] = useState<'tienda' | 'coleccion'>(inicial === 'coleccion' ? 'coleccion' : 'tienda')
  const [producto, setProducto] = useState<'avatar' | 'efectos'>(inicial === 'efectos' ? 'efectos' : 'avatar')
  // El efecto que se pidió al entrar se abre una vez: al cambiar de sitio ya no.
  const [porAbrir, setPorAbrir] = useState(() => EFECTOS_PERFIL.find(e => e.id === abre)?.id)
  // La decoración abierta en su ventana de detalle.
  const [abierta, abrir] = useState<Decoracion | undefined>(() => DECORACIONES.find(d => d.id === abre)?.id)
  const [locales, setLocales] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(FAVORITAS) ?? '[]') as string[]
    } catch {
      return []
    }
  })
  const [copiado, setCopiado] = useState(false)
  const dialogo = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    setCopiado(false)
    if (abierta && !dialogo.current?.open) dialogo.current?.showModal()
  }, [abierta])
  useEffect(() => {
    // Con el detalle abierto, Escape cierra solo el detalle.
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.tavatar dialog[open]') && cerrar()
    addEventListener('keydown', tecla)
    return () => removeEventListener('keydown', tecla)
  }, [cerrar, abierta])
  const [coleccion, setColeccion] = useState<Coleccion>()
  const favoritas: string[] = coleccion?.favoritas ?? locales
  function gustar(id: Decoracion | Efecto, boton: HTMLElement) {
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) gsap.fromTo(boton.querySelector('.ico'), { scale: 0.2, rotation: -35 }, { scale: 1, rotation: 0, duration: 0.9, ease: 'elastic.out(1.4, 0.35)' })
    const pone = !favoritas.includes(id)
    if (coleccion?.favoritas) {
      // Se ve al momento; si tu cuenta no lo guarda, vuelve como estaba.
      const marca = (si: boolean) => setColeccion((c) => c && { ...c, favoritas: [...(c.favoritas ?? []).filter((x) => x !== id), ...(si ? [id] : [])] })
      marca(pone)
      void marcaFavorita(id, pone).catch((e: Error) => (marca(!pone), setError(e.message)))
      return
    }
    const nuevas = pone ? [...locales, id] : locales.filter(x => x !== id)
    setLocales(nuevas)
    try {
      localStorage.setItem(FAVORITAS, JSON.stringify(nuevas))
    } catch {
      // Sin espacio: solo duran lo que la página.
    }
  }
  const [comprando, setComprando] = useState<Decoracion | Efecto>()
  const [intento, reintentar] = useState(0)
  const [error, setError] = useState('')
  const [tema, filtrar] = useState('Todas')
  const [buscado, buscar] = useState('')
  const [orden, ordenar] = useState<(typeof ORDENES)[number]>('Destacadas')
  useEffect(() => {
    let activa = true
    setError('')
    void pideColeccion().then((c) => { if (activa) setColeccion(c) }, (e: Error) => { if (activa) setError(e.message === 'No existe' ? 'La tienda todavía no está activa en el servidor de la comunidad: puedes probarte las decoraciones, pero aún no comprarlas ni aplicarlas.' : e.message) })
    return () => { activa = false }
  }, [intento])

  async function comprar(id: Decoracion | Efecto) {
    setComprando(id)
    setError('')
    try {
      setColeccion(await compraArticulo(id))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setComprando(undefined)
    }
  }

  const cuadricula = useFichasVivas([lugar, producto, tema, orden, buscado])

  // El detalle se arma pieza por pieza.
  useLayoutEffect(() => {
    if (!abierta) return
    const medios = gsap.matchMedia(dialogo)
    medios.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from('.tavatar-detalle-lado .avatar-probador', { scale: 0, rotation: -200, duration: 1.2, ease: 'elastic.out(1, 0.55)' })
      gsap.from('.tavatar-detalle-texto > *', { x: -36, autoAlpha: 0, duration: 0.5, delay: 0.15, stagger: 0.09, ease: 'back.out(1.8)' })
      gsap.from('.tavatar-detalle-tarjeta', { x: 70, rotationY: -40, autoAlpha: 0, transformPerspective: 900, duration: 0.9, delay: 0.1, ease: 'back.out(1.4)' })
    })
    return () => medios.revert()
  }, [abierta])

  const item = DECORACIONES.find(d => d.id === abierta)
  const propia = !!item && !!coleccion?.propias.includes(item.id)
  const llano = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const enCategoria = (d: Decoracion, precio: number, c: string) => c === 'Todas' || (c === 'Favoritas' ? favoritas.includes(d) : c === 'Gratis' ? !precio : !!TEMAS.find(x => x.nombre === c)?.de.includes(d))
  const delLugar = DECORACIONES
  const mias = DECORACIONES.filter(d => coleccion?.propias.includes(d.id))
  const misEfectos = EFECTOS_PERFIL.filter(e => coleccion?.propias.includes(e.id))
  const categorias = ['Todas', ...TEMAS.map(x => x.nombre), 'Gratis', 'Favoritas'].map(c => ({ nombre: c, cuantas: delLugar.filter(d => enCategoria(d.id, d.precio, c)).length }))
  const visibles = delLugar.filter(d => enCategoria(d.id, d.precio, tema) && llano(d.nombre).includes(llano(buscado.trim())))
    .sort((x, y) => orden === 'Nombre' ? x.nombre.localeCompare(y.nombre) : orden === 'Precio: menor' ? x.precio - y.precio : orden === 'Precio: mayor' ? y.precio - x.precio : 0)
  const ir = (a: typeof lugar, que = producto) => { setLugar(a); setProducto(que); setPorAbrir(undefined); abrir(undefined) }
  const aleatoria = () => {
    if (visibles.length) abrir(visibles[Math.floor(Math.random() * visibles.length)].id)
  }
  const puesta = (id: Decoracion | undefined, clase = '') => <span className={`avatar-probador${clase}`}><Cara autor={autor} /><AdornoAvatar id={id} /></span>
  /** En el catálogo va el logo de Sloth; tu foto sale al pasar el cursor. */
  const muestra = (id: Decoracion) => <span className="avatar-probador tavatar-doble"><img className="tavatar-logo" src="/icon.svg" alt="" /><Cara autor={autor} /><AdornoAvatar id={id} /></span>
  const corazon = (id: Decoracion | Efecto) => <button className="tavatar-corazon" aria-pressed={favoritas.includes(id)} title={favoritas.includes(id) ? 'Quitar de favoritas' : 'Guardar en favoritas'} onClick={e => gustar(id, e.currentTarget)}><Icono de="corazon" /></button>
  const precio = (d: (typeof DECORACIONES)[number]) => coleccion?.propias.includes(d.id) ? 'En tu colección' : d.precio ? `${d.precio} fichas` : 'Gratis'
  const nombre = conEstilo(autor.tema?.nombre ?? autor.estilo)
  const ficha = (d: (typeof DECORACIONES)[number], n: number) => <article key={d.id} className="tavatar-ficha" data-puesta={equipada === d.id || undefined} style={{ '--turno': n } as CSSProperties}>
    <button className="tavatar-abrir" onClick={() => abrir(d.id)}>
      <span className="tavatar-muestra">{muestra(d.id)}</span><strong>{d.nombre}</strong><small>{precio(d)}</small>
    </button>
    {corazon(d.id)}
    <div className="tavatar-encima">
      <button className="tavatar-comprar" onClick={() => abrir(d.id)}>{coleccion?.propias.includes(d.id) ? 'Aplicar' : d.precio ? `Comprar · ${d.precio} fichas` : 'Conseguir gratis'}</button>
      <button className="tavatar-ver" title="Vista previa" aria-label={`Vista previa de ${d.nombre}`} onClick={() => abrir(d.id)}><Icono de="mira" /></button>
    </div>
  </article>
  const efectos = <TiendaEfectos key={lugar} lugar={lugar} irATienda={() => ir('tienda', 'efectos')} favoritas={favoritas} autor={autor} coleccion={coleccion} equipado={efecto} comprando={!!comprando} error={error} comprar={id => void comprar(id)} equipar={equiparEfecto} corazon={corazon} abre={porAbrir} alCerrar={() => setPorAbrir(undefined)} />
  /** Una carpeta de tu colección: se abre y se cierra. */
  const carpeta = (que: 'avatar' | 'efectos', titulo: string, icono: 'estrella' | 'crear', cuantos: number, dentro: ReactNode) => <details className="carpeta" data-producto={que} open>
    <summary><i><Icono de={icono} /></i><b>{titulo}</b><em>{cuantos}</em><span aria-hidden="true" /></summary>
    <div>{cuantos ? dentro : <p className="catalogo-vacia"><span>{coleccion ? 'Esta carpeta está vacía.' : 'Tu colección aparecerá aquí cuando la tienda esté activa.'}</span><button onClick={() => ir('tienda', que)}>Ver tienda</button></p>}</div>
  </details>
  return <section className="tavatar" data-producto={lugar === 'tienda' ? producto : 'coleccion'} aria-labelledby="titulo-decoraciones">
    <header className="miperfil-cabeza"><div><div className="miperfil-antetitulo">Mi perfil</div><h1 id="titulo-decoraciones">{lugar === 'tienda' ? 'Tienda' : 'Mi colección'}</h1></div>
      <button className="miperfil-volver" onClick={cerrar}><Icono de="izquierda" /> Volver a mi perfil</button></header>
    <div className="catalogo-cuerpo">
    <BarraProductos lugar={lugar} producto={producto} ir={ir} saldo={coleccion ? coleccion.saldo : error ? 'Sin consultar' : 'Consultando…'}
      enTienda={{ avatar: DECORACIONES.length, efectos: EFECTOS_PERFIL.length }} tuyos={coleccion && mias.length + misEfectos.length} />
    <div className="catalogo-principal">
    {coleccion?.muestra && <div className="catalogo-aviso"><i><Icono de="alerta" /></i><span><b>Inventario de muestra</b>La tienda aún no está activa en el servidor: esto es de ejemplo para ver cómo funciona. Lo que apliques se ve en tu tarjeta, pero puede que no se guarde.</span></div>}
    {error && <div role="alert" className="catalogo-aviso"><i><Icono de="alerta" /></i><span><b>{coleccion ? 'No se pudo completar' : 'Modo vista previa'}</b>{error}</span>{!coleccion && <button onClick={() => reintentar(intento + 1)}><Icono de="girar" /> Reintentar</button>}</div>}
    {lugar === 'coleccion' ? <>
      {carpeta('avatar', 'Animaciones de avatar', 'estrella', mias.length, <div ref={cuadricula} className="tavatar-cuadricula">
        {equipada && <article className="tavatar-ficha"><button className="tavatar-abrir" onClick={() => equipar(undefined)}><span className="tavatar-muestra"><span className="sin-adorno" /></span><strong>Ninguna</strong><small>Quitar la animación</small></button></article>}
        {mias.map(ficha)}
      </div>)}
      {carpeta('efectos', 'Efectos de perfil', 'crear', misEfectos.length, efectos)}
    </> : producto === 'efectos' ? <>
      <PortadaTienda key="efectos" imagen={coleccion?.portadaEfectos} deCasa="/estudio-modelos-3d.webp" etiqueta="Efectos animados" titulo={['Tu', 'perfil', 'vivo']} texto={`Alas, lunas y tormentas que animan toda tu tarjeta. ${EFECTOS_PERFIL.length} efectos para elegir.`} probar={() => setPorAbrir(PORTADA_EFECTOS[0])}>
        {PORTADA_EFECTOS.map(id => <button key={id} className="portada-efecto" title={EFECTOS_PERFIL.find(e => e.id === id)!.nombre} onClick={() => setPorAbrir(id)}><span className="portada-mini"><img src="/icon.svg" alt="" /><EfectoDePerfil id={id} /></span></button>)}
      </PortadaTienda>
      {efectos}
    </> : <>
      <PortadaTienda key="avatar" imagen={coleccion?.portada} deCasa="/estudio-castillo.webp" etiqueta="Colección nueva" titulo={['Noches', 'de', 'colores']} texto={`Alas, lunas y orejas que se mueven alrededor de tu foto. ${DECORACIONES.length} decoraciones para elegir.`} probar={() => abrir(PORTADA[0])}>
        {PORTADA.map(id => <button key={id} title={DECORACIONES.find(d => d.id === id)!.nombre} onClick={() => abrir(id)}>{muestra(id)}</button>)}
      </PortadaTienda>
      <BarraTienda categorias={categorias} categoria={tema} filtrar={filtrar} buscado={buscado} buscar={buscar} que="animación" ordenes={ORDENES} orden={orden} ordenar={ordenar}>
        <button className="tbarra-azar" onClick={aleatoria}><Icono de="girar" /> Sorpréndeme</button>
      </BarraTienda>
      <div ref={cuadricula} className="tavatar-cuadricula" key={`${tema}-${orden}`}>
        {visibles.map(ficha)}
        {!visibles.length && <p className="catalogo-vacia">Ninguna animación coincide.</p>}
      </div>
    </>}
    </div>
    </div>
    {item && <dialog ref={dialogo} className="tavatar-detalle" aria-labelledby="titulo-detalle" onClose={() => abrir(undefined)} onClick={e => e.target === e.currentTarget && abrir(undefined)}>
      <div className="tavatar-detalle-caja" key={item.id}>
        <div className="tavatar-detalle-lado">
          {puesta(item.id, ' grande')}
          <div className="tavatar-detalle-texto"><h2 id="titulo-detalle">{item.nombre}</h2><p>Dale un nuevo look a tu avatar.</p><b>{item.precio ? `${item.precio} fichas` : 'Gratis'}</b></div>
          {propia ? <button className="tavatar-comprar" onClick={() => equipar(item.id)}>Aplicar</button>
            : <button className="tavatar-comprar" disabled={!coleccion || !!comprando || coleccion.saldo < item.precio} onClick={() => void comprar(item.id)}>
              {comprando ? 'Comprando…' : coleccion && coleccion.saldo < item.precio ? 'Saldo insuficiente' : item.precio ? `Comprar por ${item.precio} fichas` : 'Conseguir gratis'}
            </button>}
          {error && <p role="alert" className="tavatar-detalle-error">{error}</p>}
        </div>
        <div className="tavatar-detalle-escena">
          <div className="tavatar-detalle-botones">
            {corazon(item.id)}
            <button title={copiado ? 'Copiado' : 'Copiar el nombre'} onClick={() => void navigator.clipboard.writeText(item.nombre).then(() => setCopiado(true), () => {})}><Icono de={copiado ? 'palomita' : 'compartir'} /></button>
            <button title="Cerrar" onClick={() => abrir(undefined)}><Icono de="cerrar" /></button>
          </div>
          <div className="tavatar-detalle-tarjeta"><TarjetaPerfil de={{ ...autor, tema: { ...autor.tema, decoracion: item.id } }} compacta /></div>
          <div className="tavatar-chat">
            <div>{puesta(item.id, ' mini')}<p><b className={`perfil-nombre${nombre.className}`} style={nombre.style}>{autor.nombre}</b> <small>ahora</small><span>Mira qué decoración más bonita</span></p></div>
            <div className="tavatar-chat-caja" aria-hidden="true"><i><Icono de="mas" /></i></div>
          </div>
        </div>
      </div>
    </dialog>}
  </section>
}
