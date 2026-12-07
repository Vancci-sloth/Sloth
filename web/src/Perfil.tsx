import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Autor, EstadoComunidad, EstiloTienda, InsigniaPerfil, PerfilComunidad, Presencia, TiendaEstilos } from '../../shared/types'
import { NOMBRE_RED, REDES_PERFIL, type RedesPerfil, redesValidas, temaValido, textoSobre, arrobaDe } from '../../shared/redes-perfil'
import { CampoAscii } from './CampoAscii'
import { AdornoAvatar } from './AdornoAvatar'
import { EfectoDePerfil } from './EfectoPerfil'
import { MarcoDeSloth } from './MarcoSloth'
import { marcoDeSloth } from '../../shared/redes-perfil'
import { abrirPublicacion, Cara, fechaLarga, hace, IconoInsignia, INSIGNIAS, irAComunidad, irAMiPerfil, irAPerfilDe, PuntoPresencia, SECCIONES, VER_PERFIL, type VerPerfil } from './Comunidad'
import { CAMBIO_ESTADO, cambiarEstado, conocidas, estadoMio, estilosDe, masDelPerfil, pedirPerfil, perfilGuardado, ultimoFeed } from './comunidadDatos'
import { conEstilo } from './estiloNombre'
import { esIcono, Icono } from './Iconos'
import { Logo } from './Logos'
import './MiPerfil.css'
import './Perfil.css'

/**
 * El perfil de alguien de la comunidad. Todo sale de una sola tarjeta, `TarjetaPerfil`: su banner arriba, su cara
 * montada sobre el borde del banner, su nombre, sus insignias, lo que cuenta de sí, desde cuándo está y sus conexiones
 * (sus redes). Es la misma en tres sitios:
 * - `VistaPerfil`: la que sale junto a su cara o su nombre al pulsarlo (`Persona` en `Comunidad.tsx`). Se cierra con
 *   Escape, al pulsar fuera o al mover la página. Va montada una sola vez, con la comunidad (`App.tsx`), y escucha
 *   `VER_PERFIL`.
 * - `PerfilDe` (`#/comunidad/miembro/<id>`): su página, con sus publicaciones al lado.
 * - «Mi perfil» (`MiPerfil.tsx`): la tuya, que cambia mientras editas, con `editar` para elegir foto y banner desde ella.
 *
 * Los tres piden lo mismo al Worker (`GET /comunidad/miembro/<id>`, guardado en `comunidadDatos.ts`); mientras llega, sale
 * lo que ya se sabía de él por sus publicaciones: su cara, su nombre y su insignia.
 *
 * Cada quien le pone su tema (`TemaPerfil`): dos colores que la tiñen en degradado, de arriba abajo, un marco para su
 * foto y cómo se escribe su nombre (`estiloNombre.ts`). Si sus colores la dejan clara, el texto pasa a oscuro solo
 * (`textoSobre`). Y su foto
 * y su banner pueden moverse (un GIF): eso se ve solo aquí, en la tarjeta; en el feed y con «reducir movimiento» sale su
 * primer cuadro, quieto.
 *
 * Sobre su cara va cómo está ahora (`PuntoPresencia`): lo calcula el Worker con el estado que eligió (`MenuEstado`, en
 * «Mi perfil» y en tu propia vista previa) y la última vez que su Sloth pasó por la comunidad. En su página salen
 * también los estilos que tiene en la tienda, con sus números (`EstilosDe`); a quien no apoya, solo cuántos son.
 *
 * Las insignias (`Insignias`) las decide el Worker (`insigniasDe` en `licencias/src/comunidad.ts`) y aquí solo se
 * dibujan: cada una con su icono, su color de la paleta y lo que es al pasar por encima.
 */

type Miembro = PerfilComunidad['miembro']
/** Lo que la tarjeta enseña: de un perfil ya pedido viene todo; del autor de una publicación, lo primero. */
export type DePerfil = Autor & { desde?: string; publicaciones?: number; comentarios?: number; estilos?: number }

const desde = (iso: string) => new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })
const cuantas = (n: number, una: string, varias: string) => `${n.toLocaleString('es-MX')} ${n === 1 ? una : varias}`

/**
 * Las redes de un perfil: el logo de cada una y su usuario. Abren en el navegador de fuera. `compacta` (la vista
 * previa): solo los logos, con el usuario al pasar por encima.
 */
export function Redes({ redes, compacta }: { redes?: RedesPerfil; compacta?: boolean }) {
  // Solo lo que sigue siendo un perfil de su red llega a un `href`.
  const validas = redesValidas(redes)
  const puestas = REDES_PERFIL.filter((r) => validas[r])
  if (!puestas.length) return null
  return (
    <div className={`perfil-redes${compacta ? ' compacta' : ''}`}>
      {puestas.map((r) => (
        <a key={r} className="perfil-red" data-red={r} href={validas[r]} target="_blank" rel="noreferrer" title={`${NOMBRE_RED[r]} · ${arrobaDe(r, validas[r]!)} · se abre en tu navegador`}>
          <Logo de={r} chico />
          <span className={compacta ? 'com-oculto' : undefined}>{arrobaDe(r, validas[r]!)}</span>
          <span className="com-oculto"> en {NOMBRE_RED[r]}</span>
        </a>
      ))}
    </div>
  )
}

/**
 * Las insignias de alguien: las de su perfil (`insignias`, del Worker). Del autor de una publicación, que aún no las
 * trae, la que el feed ya dice de él (creador o `insignia`), para que no aparezca de golpe al llegar su perfil.
 */
function insigniasVistas(a: Autor): InsigniaPerfil[] {
  if (a.insignias) return a.insignias
  if (a.creador) return [{ id: 'creador', nombre: 'Creador', descripcion: '', icono: 'escudo', color: 'ambar' }]
  if (!a.insignia) return []
  const i = INSIGNIAS[a.insignia]
  return [{ id: a.insignia, nombre: i.texto, descripcion: '', icono: i.icono ?? 'regalo', color: a.insignia === 'fundador' ? 'fundador' : a.insignia === 'grande' ? 'oro' : 'verde' }]
}

/** La fila de insignias: cada una dice qué es al pasar por encima o al llegar a ella con el teclado. */
export function Insignias({ de }: { de: Autor }) {
  const lista = insigniasVistas(de)
  if (!lista.length) return null
  return (
    <ul className="perfil-insignias" aria-label="Insignias">
      {lista.map((i, n) => (
        <li key={i.id} className="perfil-insignia" data-color={i.color} tabIndex={0} style={{ '--turno': n } as CSSProperties}>
          {/* La corona y la estrella de siempre llevan sus joyas; las demás, su icono de trazo. */}
          {i.id === 'fundador' || i.id === 'grande' ? (
            <IconoInsignia de={INSIGNIAS[i.id].icono} colores={INSIGNIAS[i.id].colores} />
          ) : (
            <Icono de={i.icono && esIcono(i.icono) ? i.icono : 'estrella'} />
          )}
          <span className="com-oculto">{i.nombre}</span>
          <span className="perfil-insignia-nota" role="tooltip">
            <strong>{i.nombre}</strong>
            {i.descripcion && <span>{i.descripcion}</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Los cuatro estados que se eligen, con lo que hace cada uno. */
const ESTADOS: { id: EstadoComunidad; nombre: string; nota?: string }[] = [
  { id: 'en-linea', nombre: 'En línea' },
  { id: 'ausente', nombre: 'Ausente' },
  { id: 'no-molestar', nombre: 'No molestar', nota: 'Sloth no te manda avisos de escritorio ni tonos de la comunidad.' },
  { id: 'invisible', nombre: 'Invisible', nota: 'Los demás te ven sin conexión.' }
]
/** Cómo ven los demás cada estado mientras tienes Sloth abierta. */
const seVe = (e: EstadoComunidad): Presencia => (e === 'invisible' ? 'desconectado' : e)

/**
 * Donde eliges tu estado. Se guarda al pulsarlo, sin esperar a «Guardar»: no es parte de lo que editas del perfil.
 * `compacto`: el de tu vista previa, sin las notas.
 */
export function MenuEstado({ compacto, onCambio }: { compacto?: boolean; onCambio?(r: { estado: EstadoComunidad; presencia: Presencia }): void }) {
  const [estado, setEstado] = useState<EstadoComunidad>(estadoMio)
  const [error, setError] = useState('')
  useEffect(() => {
    const oye = (e: Event) => setEstado((e as CustomEvent<{ estado: EstadoComunidad }>).detail.estado)
    addEventListener(CAMBIO_ESTADO, oye)
    return () => removeEventListener(CAMBIO_ESTADO, oye)
  }, [])

  async function elegir(nuevo: EstadoComunidad) {
    if (nuevo === estado) return
    const antes = estado
    // Se marca ya; si la comunidad no contesta, vuelve al de antes y lo dice.
    setEstado(nuevo)
    setError('')
    try {
      const cambio = await cambiarEstado(nuevo)
      onCambio?.(cambio)
    } catch (e) {
      setEstado(antes)
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className={`perfil-estados${compacto ? ' compacto' : ''}`} role="radiogroup" aria-label="Tu estado">
      {ESTADOS.map((e) => (
        <button key={e.id} role="radio" aria-checked={estado === e.id} className="perfil-estado" title={compacto ? e.nota : undefined} onClick={() => void elegir(e.id)}>
          <PuntoPresencia de={seVe(e.id)} suelto />
          <span className="perfil-estado-texto">
            <strong>{e.nombre}</strong>
            {!compacto && e.nota && <small>{e.nota}</small>}
          </span>
        </button>
      ))}
      {error && <p className="bad small">{error}</p>}
    </div>
  )
}

/**
 * La tarjeta del perfil, como la ven los demás. `compacta`: la de la vista previa. `editar`: en «Mi perfil», su foto y
 * su banner son botones que los cambian. `children` va al pie (ahí pone cada sitio su botón).
 */
export function TarjetaPerfil({ de, compacta, editar, children }: { de: DePerfil; compacta?: boolean; editar?: { foto(): void; banner(): void }; children?: ReactNode }) {
  const numeros = de.publicaciones !== undefined && de.comentarios !== undefined
  const hayRedes = Object.keys(redesValidas(de.redes)).length > 0
  // Solo lo que sigue siendo un tema llega al `style`: dos colores `#rrggbb`.
  const tema = temaValido(de.tema)
  // Sobre una tarjeta que sus colores dejan clara, el texto va oscuro.
  const sobre = tema?.colores ? textoSobre(tema.colores) : 'claro'
  const nombre = conEstilo(tema?.nombre ?? de.estilo, sobre)
  // Lo que se mueve, solo si no pidió «reducir movimiento»; si no, su primer cuadro.
  const quieto = matchMedia('(prefers-reduced-motion: reduce)').matches
  const banner = (!quieto && de.bannerAnimado) || de.banner
  const cara: Autor = !quieto && de.fotoAnimada ? { ...de, foto: de.fotoAnimada } : de
  return (
    <article
      className={`perfil-tarjeta${compacta ? ' compacta' : ''}${tema?.colores ? ' con-tema' : ''}${sobre === 'oscuro' ? ' texto-oscuro' : ''}`}
      style={tema?.colores ? ({ '--tema-a': tema.colores[0], '--tema-b': tema.colores[1] } as CSSProperties) : undefined}
      data-decoracion={tema?.decoracion}
    >
      <div className={`perfil-banner${banner ? '' : ' vacio'}`}>
        {/* Con `key`, una imagen nueva entra con su fundido en vez de cambiar de golpe. */}
        {banner && <img key={banner} src={banner} alt="" decoding="async" />}
        {editar && (
          <button className="perfil-editar-banner" onClick={editar.banner}>
            <Icono de="imagen" /> {banner ? 'Cambiar el banner' : 'Poner un banner'}
          </button>
        )}
      </div>
      <div className="perfil-cuerpo">
        <div className="perfil-avatar" key={cara.foto ?? ''} data-marco={marcoDeSloth(tema?.marco) ? undefined : tema?.marco}>
          {editar ? (
            <button title="Cambiar la foto" onClick={editar.foto}>
              <Cara autor={cara} tam="enorme" />
              <span className="perfil-editar-foto" aria-hidden>
                <Icono de="lapiz" />
              </span>
            </button>
          ) : (
            <Cara autor={cara} tam="enorme" />
          )}
          <AdornoAvatar id={tema?.decoracion} />
          {marcoDeSloth(tema?.marco) && <MarcoDeSloth id={marcoDeSloth(tema?.marco)!.id} />}
          {de.presencia && <PuntoPresencia de={de.presencia} />}
        </div>
        <h2 className={`perfil-nombre${nombre.className}`} style={nombre.style}>
          {de.nombre || 'Sin nombre'}
        </h2>
        <Insignias de={de} />
        {de.bio ? <p className="perfil-bio">{de.bio}</p> : editar && <p className="perfil-bio vacia">Aún no cuentas nada de ti.</p>}
        {(de.desde || numeros) && (
          <div className="perfil-dato">
            <h3>Miembro desde</h3>
            {de.desde && (
              <p>
                <Icono de="calendario" /> {desde(de.desde)}
              </p>
            )}
            {numeros && (
              <p className="perfil-numeros">
                <span>
                  <Icono de="lapiz" /> {cuantas(de.publicaciones!, 'publicación', 'publicaciones')}
                </span>
                <span>
                  <Icono de="hilo" /> {cuantas(de.comentarios!, 'comentario', 'comentarios')}
                </span>
                {!!de.estilos && (
                  <span>
                    <Icono de="claqueta" /> {cuantas(de.estilos, 'estilo publicado', 'estilos publicados')}
                  </span>
                )}
              </p>
            )}
          </div>
        )}
        {(hayRedes || editar) && (
          <div className="perfil-dato">
            <h3>Conexiones</h3>
            {hayRedes ? <Redes redes={de.redes} compacta={compacta} /> : <p className="perfil-bio vacia">Aún no enlazas ninguna red.</p>}
          </div>
        )}
        {children}
      </div>
      <EfectoDePerfil id={tema?.efecto} />
    </article>
  )
}

const ANCHO = 324
const MARGEN = 10
/** Antes de saber dónde va: sin verse, pero ya con foco (a algo con `visibility: hidden` no se le puede dar). */
const FUERA: CSSProperties = { left: 0, top: 0, opacity: 0 }

export function VistaPerfil() {
  const [vista, setVista] = useState<VerPerfil | null>(null)
  const [miembro, setMiembro] = useState<Miembro | null>(null)
  const [lugar, setLugar] = useState<CSSProperties>(FUERA)
  const caja = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // Pulsar otra vez a la misma persona la cierra.
    const ver = (e: Event) => {
      const d = (e as CustomEvent<VerPerfil>).detail
      setVista((v) => (v?.ancla === d.ancla ? null : d))
    }
    addEventListener(VER_PERFIL, ver)
    return () => removeEventListener(VER_PERFIL, ver)
  }, [])

  const id = vista?.autor.id
  useEffect(() => {
    if (!id) return
    setMiembro(perfilGuardado(id)?.miembro ?? null)
    let vivo = true
    // Si no llega (sin internet), se queda con lo que ya se sabía de él.
    pedirPerfil(id).then(
      (p) => vivo && setMiembro(p.miembro),
      () => {}
    )
    return () => void (vivo = false)
  }, [id])

  // Debajo de quien se pulsó, alineada a su izquierda; arriba si abajo no cabe, y siempre dentro de la ventana.
  useLayoutEffect(() => {
    if (!vista || !caja.current) return setLugar(FUERA)
    const a = vista.ancla.getBoundingClientRect()
    const alto = caja.current.offsetHeight
    const abajo = a.bottom + 8 + alto <= innerHeight - MARGEN || a.top - 8 - alto < MARGEN
    setLugar({
      left: Math.max(MARGEN, Math.min(a.left, innerWidth - ANCHO - MARGEN)),
      top: Math.max(MARGEN, Math.min(abajo ? a.bottom + 8 : a.top - 8 - alto, innerHeight - alto - MARGEN))
    })
  }, [vista, miembro])

  useEffect(() => {
    if (!vista) return
    const cerrar = () => setVista(null)
    // Escape es suyo: no cierra también la publicación que está debajo. El foco vuelve a quien se pulsó.
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopImmediatePropagation()
      e.preventDefault()
      cerrar()
      vista.ancla.focus({ preventScroll: true })
    }
    // Fuera de ella. Sobre quien la abrió no cuenta: su propio clic la cierra.
    const fuera = (e: PointerEvent) => {
      const t = e.target as Node
      if (!caja.current?.contains(t) && !vista.ancla.contains(t)) cerrar()
    }
    // Si la página se mueve, ya no está junto a él.
    const mueve = (e: Event) => caja.current?.contains(e.target as Node) || cerrar()
    addEventListener('keydown', tecla, true)
    addEventListener('pointerdown', fuera, true)
    addEventListener('scroll', mueve, true)
    addEventListener('resize', cerrar)
    addEventListener('hashchange', cerrar)
    caja.current?.focus({ preventScroll: true })
    return () => {
      removeEventListener('keydown', tecla, true)
      removeEventListener('pointerdown', fuera, true)
      removeEventListener('scroll', mueve, true)
      removeEventListener('resize', cerrar)
      removeEventListener('hashchange', cerrar)
    }
  }, [vista])

  if (!vista) return null
  // Lo que llegó del Worker manda; mientras, lo que traía la publicación.
  const de: DePerfil = miembro?.id === vista.autor.id ? miembro : vista.autor
  const soyYo = ultimoFeed()?.yo.id === de.id
  return (
    <div ref={caja} className="com-vista-perfil" role="dialog" aria-label={`Perfil de ${de.nombre || 'este miembro'}`} tabIndex={-1} style={lugar}>
      <TarjetaPerfil de={de} compacta>
        {soyYo && <MenuEstado compacto onCambio={(r) => setMiembro((m) => m && { ...m, presencia: r.presencia })} />}
        <button className="perfil-ver" onClick={() => (setVista(null), soyYo ? irAMiPerfil() : irAPerfilDe(de.id))}>
          {soyYo ? 'Editar mi perfil' : 'Ver perfil'} <Icono de="flecha" />
        </button>
      </TarjetaPerfil>
    </div>
  )
}

/** Un estilo de alguien, en su perfil: su portada, su nombre y lo que lleva hecho. Al pulsarlo se abre como en la tienda. */
function EstiloDelPerfil({ e }: { e: EstiloTienda }) {
  const p = e.publicacion
  const portada = p.adjuntos.find((a) => a.tipo === 'video') ?? p.adjuntos.find((a) => a.tipo === 'imagen')
  const imagen = portada && (portada.tipo === 'imagen' ? portada.url : portada.posterUrl)
  const nombre = p.titulo || p.adjuntos.find((a) => a.tipo === 'estilo')?.nombre || 'Estilo'
  const n = (v: number) => v.toLocaleString('es-MX')
  return (
    <li>
      <button className="perfil-estilo" onClick={() => abrirPublicacion(p.id)}>
        <span className="perfil-estilo-portada">
          {imagen ? <img src={imagen} alt="" loading="lazy" decoding="async" /> : <Icono de="claqueta" />}
          {p.porAprobar && <span className="perfil-estilo-revision">En revisión</span>}
        </span>
        <span className="perfil-estilo-nombre">{nombre}</span>
        <span className="perfil-pub-meta">
          <span title="Videos que otras personas terminaron con él">
            <Icono de="video" /> {n(e.videos)}
          </span>
          <span title="Personas que hicieron videos con él">
            <Icono de="personas" /> {n(e.personas)}
          </span>
          <span title="Computadoras que lo instalaron">
            <Icono de="descargar" /> {n(e.descargas)}
          </span>
          <span title="Sus puntos de este reparto">
            <Icono de="estrella" /> {n(e.mes.puntos)}
          </span>
        </span>
      </button>
    </li>
  )
}

/**
 * Los estilos que alguien tiene en la tienda. Los estilos son de quien apoya: a los demás el Worker no se los da
 * (`cerrada`), y aquí ven cuántos son y por dónde se entra.
 */
function EstilosDe({ id, mio }: { id: string; mio: boolean }) {
  const [tienda, setTienda] = useState<TiendaEstilos | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let vivo = true
    estilosDe(id).then(
      (t) => vivo && setTienda(t),
      (e: Error) => vivo && setError(e.message)
    )
    return () => void (vivo = false)
  }, [id])
  return (
    <section className="miperfil-tarjeta" data-de="estilos" style={{ '--turno': 1 } as CSSProperties}>
      <div className="miperfil-titulo">
        <span className="miperfil-sello">
          <Icono de="claqueta" />
        </span>
        <div>
          <h2>Estilos publicados</h2>
          <p>Los que tiene en la tienda de la comunidad, con lo que llevan hecho.</p>
        </div>
      </div>
      {error ? (
        <p className="bad miperfil-error">{error}</p>
      ) : !tienda ? (
        <p className="miperfil-cargando">Cargando…</p>
      ) : tienda.estilos.length ? (
        <ul className="perfil-estilos">
          {tienda.estilos.map((e) => (
            <EstiloDelPerfil key={e.publicacion.id} e={e} />
          ))}
        </ul>
      ) : (
        <p className="miperfil-cargando">{mio ? 'Aún no publicas ningún estilo.' : 'Aún no publica ningún estilo.'}</p>
      )}
    </section>
  )
}

/** La página de otro miembro: su tarjeta y, al lado, sus estilos y lo que ha publicado. */
export function PerfilDe({ id }: { id: string }) {
  // Lo que ya se sabía de él sale de inmediato; luego llega lo de la nube.
  const [perfil, setPerfil] = useState<PerfilComunidad | null>(() => perfilGuardado(id) ?? null)
  const [error, setError] = useState('')
  const [cargandoMas, setCargandoMas] = useState(false)
  const conocido: DePerfil | undefined = perfil?.miembro ?? conocidas().find((p) => p.autor.id === id)?.autor

  useEffect(() => {
    let vivo = true
    pedirPerfil(id).then(
      (p) => vivo && setPerfil(p),
      (e: Error) => vivo && setError(e.message)
    )
    return () => void (vivo = false)
  }, [id])

  async function verMas() {
    const ultima = perfil?.publicaciones.at(-1)
    if (!perfil || !ultima || cargandoMas) return
    setCargandoMas(true)
    setError('')
    try {
      const mas = await masDelPerfil(id, ultima.creada)
      setPerfil((v) => v && { ...v, publicaciones: [...v.publicaciones, ...mas.publicaciones.filter((p) => !v.publicaciones.some((x) => x.id === p.id))], mas: mas.mas })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setCargandoMas(false)
    }
  }

  const soyYo = ultimoFeed()?.yo.id === id
  return (
    <div className="miperfil fondo-ramas">
      <CampoAscii variante="ramas" />
      <div className="miperfil-centro ancho">
        <header className="miperfil-cabeza">
          <div>
            <div className="miperfil-antetitulo">Comunidad</div>
            <h1>Perfil</h1>
          </div>
          <button className="miperfil-volver" onClick={irAComunidad}>
            <Icono de="izquierda" /> Volver a la comunidad
          </button>
        </header>

        {!conocido && !error && <p className="miperfil-cargando">Cargando…</p>}
        {!perfil && error && <p className="bad">{error || 'No se pudo abrir este perfil.'}</p>}

        <div className="perfil-pagina">
          {conocido && (
            <aside className="perfil-pagina-tarjeta">
              <TarjetaPerfil de={conocido}>
                {soyYo && (
                  <button className="perfil-ver" onClick={irAMiPerfil}>
                    <Icono de="lapiz" /> Editar mi perfil
                  </button>
                )}
              </TarjetaPerfil>
            </aside>
          )}

          {perfil && (
            <div className="perfil-pagina-lado">
            <EstilosDe id={id} mio={soyYo} />
            <section className="miperfil-tarjeta" data-de="publicaciones" style={{ '--turno': 2 } as CSSProperties}>
              <div className="miperfil-titulo">
                <span className="miperfil-sello">
                  <Icono de="lapiz" />
                </span>
                <div>
                  <h2>Lo que ha publicado</h2>
                  <p>De lo más nuevo a lo más viejo. Pulsa una para abrirla.</p>
                </div>
              </div>
              {perfil.publicaciones.length ? (
                <ul className="perfil-publicaciones">
                  {perfil.publicaciones.map((p) => (
                    <li key={p.id}>
                      <button onClick={() => abrirPublicacion(p.id)}>
                        <span className="perfil-pub-texto">{p.titulo || p.texto || p.adjuntos.find((a) => a.tipo === 'estilo')?.nombre || 'Una imagen'}</span>
                        <span className="perfil-pub-meta">
                          <span>{SECCIONES.find((s) => s.id === p.categoria)?.nombre}</span>
                          <span>·</span>
                          <time dateTime={p.creada} title={fechaLarga(p.creada)}>
                            {hace(p.creada)}
                          </time>
                          <span>·</span>
                          <span>
                            <Icono de="pulgar" /> {p.likes}
                          </span>
                          <span>
                            <Icono de="hilo" /> {p.comentarios}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="miperfil-cargando">Aún no publica nada.</p>
              )}
              {perfil.mas && (
                <div className="miperfil-acciones">
                  <button className="miperfil-boton" data-color="elegir" disabled={cargandoMas} onClick={() => void verMas()}>
                    {cargandoMas ? 'Cargando…' : 'Ver más'}
                  </button>
                </div>
              )}
              {error && <p className="bad miperfil-error">{error}</p>}
            </section>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
