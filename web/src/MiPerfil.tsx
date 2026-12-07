import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { gsap } from 'gsap'
import type { Autor, FeedComunidad } from '../../shared/types'
import { arrobaDe, BIO_PERFIL, type ColeccionPerfil, type EstiloNombre, estiloNombreValido, marcoDeSloth, MARCOS_SLOTH, type MarcoFoto, normalizarRed, REDES_PERFIL, type RedesPerfil, type RedPerfil, type TemaPerfil, temaValido } from '../../shared/redes-perfil'
import { api } from './api'
import { guardaPerfil, subeImagen } from './apiPerfil'
import { CampoAscii } from './CampoAscii'
import { Cara, irAComunidad, PuntoPresencia } from './Comunidad'
import { olvidarPerfil, recordar, ultimoFeed } from './comunidadDatos'
import { conEstilo } from './estiloNombre'
import { Icono, type NombreIcono } from './Iconos'
import { type DePerfil, MenuEstado, TarjetaPerfil } from './Perfil'
import { RecortarBanner } from './RecortarBanner'
import { RecortarFoto } from './RecortarFoto'
import { DEGRADADOS, DosColores, EditorNombre, VistaNombre } from './EditorNombre'
import './MiPerfil.css'
import './Perfil.css'
import { TiendaPerfil } from './TiendaPerfil'
import { Conexiones } from './Conexiones'
import { SeccionEfectos } from './SeccionEfectos'
import { MarcoDeSloth } from './MarcoSloth'
import { MarcosSloth } from './MarcosSloth'
import { TarjetaEn3D } from './TarjetaEn3D'
import { AdornoAvatar } from './AdornoAvatar'
import { VENTA } from '../../shared/venta'

/**
 * «Mi perfil» (`#/comunidad/perfil`): su propia página, no una ventanita encima de la comunidad. En tres columnas: a la
 * izquierda, una barra plegable con las secciones (`SECCIONES`); en medio, tu tarjeta (`TarjetaPerfil`), la misma que
 * ven los demás al pulsarte, que cambia mientras editas; a la derecha, las opciones de la
 * sección elegida en la barra. En «Estilo del nombre» (`EditorNombre.tsx`), además, bajo la tarjeta sale cómo queda tu nombre en
 * cada sitio. Las insignias no se editan: las da el Worker.
 *
 * La foto pasa por su recortador (`RecortarFoto.tsx`) y el banner por el suyo (`RecortarBanner.tsx`), para que los
 * encuadres tú; se suben ya recortados y en WebP. Un GIF no se recorta, que perdería el movimiento: se sube tal cual
 * (`subirGif`) junto a su primer cuadro quieto, que es lo que sale en el feed. «Tema y cartel» son los dos colores del
 * degradado de la tarjeta (los dos cuadritos, el de arriba y el de abajo) y tu banner. De las redes se escribe solo el @usuario, sin enlaces;
 * `normalizarRed` (`shared/redes-perfil.ts`) dice al momento si eso es un perfil de esa red, y el Worker lo vuelve a
 * comprobar al guardar.
 *
 * Nada se manda hasta que le das a guardar, y mientras haya algo sin guardar salen arriba, junto a «Volver», los botones
 * para guardarlo o descartarlo. Si te vas a otra parte con cambios a medias, se quedan en esta sesión (`BORRADOR`) y siguen ahí al volver.
 */
type Yo = FeedComunidad['yo']
type Escritas = Record<RedPerfil, string>
/** `undefined`: la que ya tenías; `null`: ninguna; o la nueva, ya subida. */
type Subida = { llave: string; url: string }
type Imagen = (Subida & { /** Si es un GIF: el GIF mismo; lo de arriba es su primer cuadro. */ animada?: Subida }) | null | undefined
interface Borrador {
  nombre: string
  bio: string
  creditos: boolean
  redes: Escritas
  tema: TemaPerfil | null
  foto?: Imagen
  banner?: Imagen
}

const BORRADOR = 'comunidad:perfil-borrador'
/** Lo que se puede elegir de foto o de banner: lo que el navegador sabe abrir y la comunidad guarda. */
const TIPOS = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
/** Lo que se puede elegir. Lo que se sube pesa mucho menos: se recorta aquí, y un GIF grande lo reduce el servidor. */
const PESO = 100 * 1024 * 1024

type Seccion = 'foto' | 'efectos' | 'tienda' | 'nombre' | 'tema' | 'sobre' | 'redes' | 'estado' | 'creditos'
const SECCIONES: { id: Seccion; nombre: string; icono: NombreIcono }[] = [
  { id: 'foto', nombre: 'Foto y marco', icono: 'imagen' },
  { id: 'efectos', nombre: 'Efectos de perfil', icono: 'crear' },
  { id: 'tienda', nombre: 'Tienda', icono: 'regalo' },
  { id: 'nombre', nombre: 'Estilo del nombre', icono: 'estrella' },
  { id: 'tema', nombre: 'Tema y cartel', icono: 'materiales' },
  { id: 'sobre', nombre: 'Nombre y sobre ti', icono: 'lapiz' },
  { id: 'redes', nombre: 'Conexiones', icono: 'globo' },
  { id: 'estado', nombre: 'Tu estado', icono: 'pulso' },
  { id: 'creditos', nombre: 'Los créditos', icono: 'corona' }
]

/** El tamaño del cuadro quieto de cada cosa: el mismo con el que salen de sus recortadores. */
const CUADRO = { foto: [512, 512], banner: [1200, 400] } as const

/** El primer cuadro de una imagen (de un GIF), llenando `an` × `al` desde su centro, en WebP. */
async function cuadroDe(archivo: File, an: number, al: number): Promise<Blob> {
  const url = URL.createObjectURL(archivo)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const lienzo = document.createElement('canvas')
    lienzo.width = an
    lienzo.height = al
    const ctx = lienzo.getContext('2d')
    if (!ctx) throw new Error('Tu navegador no pudo abrir esa imagen.')
    const escala = Math.max(an / img.naturalWidth, al / img.naturalHeight)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, (an - img.naturalWidth * escala) / 2, (al - img.naturalHeight * escala) / 2, img.naturalWidth * escala, img.naturalHeight * escala)
    return await new Promise<Blob>((si, no) => lienzo.toBlob((b) => (b ? si(b) : no(new Error('No se pudo abrir esa imagen.'))), 'image/webp', 0.88))
  } catch (e) {
    throw e instanceof Error && e.message.startsWith('No se pudo') ? e : new Error('No se pudo abrir esa imagen.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** Lo guardado (o lo que dejaste a medias), como se escribe en «Conexiones»: `@usuario`. */
const escritasDe = (redes?: RedesPerfil): Escritas => Object.fromEntries(REDES_PERFIL.map((r) => [r, arrobaDe(r, redes?.[r] ?? '')])) as Escritas
const deYo = (yo?: Yo | null): Borrador => ({ nombre: yo?.nombre ?? '', bio: yo?.bio ?? '', creditos: !!yo?.creditos, redes: escritasDe(yo?.redes), tema: temaValido(yo?.tema) })

function borradorGuardado(): Borrador | null {
  try {
    const b = JSON.parse(sessionStorage.getItem(BORRADOR) ?? 'null') as Borrador | null
    return b && typeof b.nombre === 'string' && typeof b.bio === 'string' && b.redes ? { ...b, redes: escritasDe(b.redes), tema: temaValido(b.tema) } : null
  } catch {
    return null
  }
}

export function MiPerfil() {
  // Lo que ya se sabe de esta sesión sale de inmediato; luego llega lo de la nube.
  const [yo, setYo] = useState<Yo | null>(() => ultimoFeed()?.yo ?? null)
  const [cargando, setCargando] = useState(!yo)
  // Lo que dejaste a medias gana sobre lo que llega de la nube: no se te borra a media palabra.
  const tocado = useRef(!!borradorGuardado())
  const [b, setB] = useState<Borrador>(() => borradorGuardado() ?? deYo(yo))
  // Las imágenes como las elegiste, para volver a encuadrarlas sin elegirlas otra vez.
  const [originales, setOriginales] = useState<{ foto?: File; banner?: File }>({})
  const [recortando, setRecortando] = useState<{ que: 'foto' | 'banner'; archivo: File } | null>(null)
  const [subiendo, setSubiendo] = useState<'foto' | 'banner' | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [guardado, setGuardado] = useState(false)
  const [error, setError] = useState('')
  const elegir = useRef<HTMLInputElement>(null)
  const para = useRef<'foto' | 'banner'>('foto')
  const editor = useRef<HTMLDivElement>(null)
  const [seccion, setSeccion] = useState<Seccion>('foto')
  const [tienda, abrirTienda] = useState<'tienda' | 'coleccion' | 'efectos' | null>(null)
  // Lo que la tienda abre nada más entrar: lo que se quiso poner sin tenerlo.
  const [articulo, pedir] = useState<ColeccionPerfil['propias'][number]>()
  // Lo que se está probando en la tarjeta sin habérselo puesto.
  const [prueba, probar] = useState<TemaPerfil | null>(null)
  const [plegada, plegar] = useState(false)

  /** Enseña las opciones de una sección. La tienda es una página aparte. */
  function abrir(id: Seccion) {
    pedir(undefined)
    if (id === 'tienda') return abrirTienda('tienda')
    setRecortando(null)
    setSeccion(id)
  }

  /** La tarjeta se inclina hacia donde va el puntero. */
  function inclinar(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType !== 'mouse') return
    const r = e.currentTarget.getBoundingClientRect()
    e.currentTarget.style.setProperty('--gx', `${((e.clientX - r.left) / r.width - 0.5) * 7}deg`)
    e.currentTarget.style.setProperty('--gy', `${(0.5 - (e.clientY - r.top) / r.height) * 5}deg`)
  }

  function enderezar(e: PointerEvent<HTMLDivElement>) {
    e.currentTarget.style.removeProperty('--gx')
    e.currentTarget.style.removeProperty('--gy')
  }

  useEffect(() => {
    void api<FeedComunidad>('/api/comunidad').then(
      (feed) => {
        const f = recordar(feed)
        setYo(f.yo)
        setCargando(false)
        if (!tocado.current) setB(deYo(f.yo))
      },
      (e: Error) => (setCargando(false), setError(e.message))
    )
  }, [])

  /** Un cambio tuyo: se ve en la tarjeta al momento y queda apuntado por si te vas sin guardar. */
  function cambiar(parte: Partial<Borrador> | ((v: Borrador) => Partial<Borrador>)) {
    tocado.current = true
    setGuardado(false)
    setB((v) => {
      // Con una función, el cambio parte de lo último (dos seguidos, como al arrastrar un color, no se pisan).
      const nuevo = { ...v, ...(typeof parte === 'function' ? parte(v) : parte) }
      try {
        sessionStorage.setItem(BORRADOR, JSON.stringify(nuevo))
      } catch {
        // Sin espacio: solo se pierde que siga ahí al volver.
      }
      return nuevo
    })
  }

  function sinBorrador() {
    tocado.current = false
    sessionStorage.removeItem(BORRADOR)
    setOriginales({})
  }

  function pedirImagen(que: 'foto' | 'banner') {
    para.current = que
    elegir.current?.click()
  }

  function elegida(f?: File) {
    if (!f) return
    if (!TIPOS.includes(f.type)) return setError('Tiene que ser una imagen PNG, JPG, WebP o GIF.')
    if (f.size > PESO) return setError('Esa imagen pesa más de 100 MB. Elige una más ligera.')
    setError('')
    const que = para.current
    // Un GIF no pasa por el recortador: recortarlo lo dejaría quieto.
    if (f.type === 'image/gif') return void subirGif(que, f)
    setOriginales((v) => ({ ...v, [que]: f }))
    encuadrar(que, f)
  }

  function encuadrar(que: 'foto' | 'banner', archivo: File) {
    // El recortador sale en el editor de su sección: la foto, en «Foto y marco»; el banner, en «Tema y cartel».
    setSeccion(que === 'foto' ? 'foto' : 'tema')
    setRecortando({ que, archivo })
    // El recortador sale en el editor: que se vea aunque estuvieras más abajo.
    requestAnimationFrame(() => editor.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }))
  }

  /** Un GIF: se sube tal cual, con su movimiento, y con él su primer cuadro quieto (lo que sale en el feed). */
  async function subirGif(que: 'foto' | 'banner', gif: File) {
    setRecortando(null)
    setSubiendo(que)
    setOriginales((v) => ({ ...v, [que]: undefined }))
    try {
      const [an, al] = CUADRO[que]
      const quieta = await subeImagen(que, await cuadroDe(gif, an, al))
      cambiar({ [que]: { ...quieta, animada: await subeImagen(que, gif) } })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSubiendo(null)
    }
  }

  async function subir(que: 'foto' | 'banner', recortada: Blob) {
    setRecortando(null)
    setSubiendo(que)
    setError('')
    try {
      // Ya sale recortada y en WebP (la foto, de 512 px; el banner, de 1200 × 400): pesa poco.
      cambiar({ [que]: await subeImagen(que, recortada) })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSubiendo(null)
    }
  }

  // Cada red, como quedaría guardada: su URL, '' si está vacía o `null` si eso no es un usuario.
  const malas = REDES_PERFIL.filter((r) => normalizarRed(r, b.redes[r]) === null)
  const cambianRedes = !!yo && REDES_PERFIL.some((r) => normalizarRed(r, b.redes[r]) !== (yo.redes?.[r] ?? ''))
  const cambiaBio = !!yo && b.bio.trim() !== (yo.bio ?? '')
  const cambiaTema = !!yo && JSON.stringify(temaValido(b.tema)) !== JSON.stringify(temaValido(yo.tema))
  /** Un cambio en tu tema: sus colores o el estilo de tu nombre. Sin ninguno de los dos, no hay tema. */
  const ponerTema = (parte: Partial<TemaPerfil>) => cambiar((v) => ({ tema: temaValido({ ...v.tema, ...parte }) }))
  /** Un cambio en cómo va tu nombre, a partir de como esté: si queda como siempre, el tema se queda sin estilo de nombre. */
  const ponerNombre = (cambio: (antes: EstiloNombre) => EstiloNombre) => cambiar((v) => ({ tema: temaValido({ ...v.tema, nombre: estiloNombreValido(cambio(v.tema?.nombre ?? {})) ?? undefined }) }))
  const ponerColor = (i: number, color: string) =>
    cambiar((v) => {
      const nuevos: [string, string] = [...(v.tema?.colores ?? DEGRADADOS[0].colores)]
      nuevos[i] = color
      return { tema: temaValido({ ...v.tema, colores: nuevos }) }
    })
  const colores = b.tema?.colores
  const cambios =
    !!yo && (cambiaTema || b.nombre.trim() !== yo.nombre || cambiaBio || b.foto !== undefined || b.banner !== undefined || (yo.insignia === 'fundador' && b.creditos !== !!yo.creditos) || cambianRedes)
  const ocupado = !!subiendo || guardando

  // Con algo sin guardar, los botones entran de golpe y «Guardar» se sacude tres veces, cada pocos segundos, para avisar. Al
  // guardar, la etiqueta salta. Con «menos movimiento» no se anima nada.
  const cabeza = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const medios = gsap.matchMedia(cabeza)
    medios.add('(prefers-reduced-motion: no-preference)', () => {
      if (cambios) {
        gsap.from('.miperfil-descartar-arriba, .miperfil-aviso-guardar', { y: -34, scale: 0.4, autoAlpha: 0, duration: 0.7, ease: 'elastic.out(1, 0.55)', stagger: 0.09 })
        gsap
          .timeline({ repeat: 2, repeatDelay: 2.2, delay: 1 })
          .to('.miperfil-guardar-arriba', { y: -7, scale: 1.09, duration: 0.18, ease: 'power2.out' })
          .to('.miperfil-guardar-arriba', { keyframes: { rotation: [0, -7, 6, -4, 3, 0] }, duration: 0.5, ease: 'none' })
          .to('.miperfil-guardar-arriba', { y: 0, scale: 1, duration: 0.55, ease: 'bounce.out' })
          .fromTo('.miperfil-onda', { scale: 1, autoAlpha: 0.9 }, { scaleX: 1.35, scaleY: 1.8, autoAlpha: 0, duration: 0.8, ease: 'power2.out' }, 0.1)
          .fromTo('.miperfil-descartar-arriba', { x: 0 }, { keyframes: { x: [0, -4, 3, -2, 0] }, duration: 0.4, ease: 'none' }, 0.35)
      } else if (guardado) {
        gsap.from('.miperfil-guardado', { scale: 0, rotation: -12, duration: 0.8, ease: 'elastic.out(1, 0.45)' })
        gsap.from('.miperfil-guardado .ico', { rotation: -180, scale: 0, duration: 0.6, delay: 0.15, ease: 'back.out(3)' })
      }
    })
    return () => medios.revert()
  }, [cambios, guardado, tienda])

  async function guardar() {
    if (!yo || !b.nombre.trim() || ocupado || malas.length) return
    setGuardando(true)
    setError('')
    try {
      const a = await guardaPerfil({
        nombre: b.nombre.trim(),
        ...(b.foto !== undefined ? { foto: b.foto?.llave ?? null, fotoAnimada: b.foto?.animada?.llave ?? null } : {}),
        ...(b.banner !== undefined ? { banner: b.banner?.llave ?? null, bannerAnimado: b.banner?.animada?.llave ?? null } : {}),
        ...(cambiaBio ? { bio: b.bio } : {}),
        ...(cambiaTema ? { tema: temaValido(b.tema) } : {}),
        ...(yo.insignia === 'fundador' ? { creditos: b.creditos } : {}),
        ...(cambianRedes ? { redes: b.redes } : {})
      })
      // Lo tuyo, ya al día en lo que la comunidad tenga guardado de esta sesión. Sin foto, sin banner o sin tema, el
      // Worker no manda su campo: aquí se quitan a mano.
      let nuevo: Yo = { ...yo, ...a, foto: a.foto, banner: a.banner, fotoAnimada: a.fotoAnimada, bannerAnimado: a.bannerAnimado, tema: a.tema }
      const f = ultimoFeed()
      if (f) nuevo = recordar({ ...f, yo: nuevo }).yo
      olvidarPerfil(yo.id)
      setYo(nuevo)
      setB(deYo(nuevo))
      sinBorrador()
      setGuardado(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setGuardando(false)
    }
  }

  function descartar() {
    setB(deYo(yo))
    sinBorrador()
    setRecortando(null)
    setError('')
    setGuardado(false)
  }

  // Tu tarjeta como quedaría: lo guardado, con lo que llevas cambiado encima.
  const vista: DePerfil | undefined = yo
    ? {
        ...yo,
        nombre: b.nombre.trim() || yo.nombre,
        bio: b.bio.trim(),
        foto: b.foto === undefined ? yo.foto : b.foto?.url,
        banner: b.banner === undefined ? yo.banner : b.banner?.url,
        fotoAnimada: b.foto === undefined ? yo.fotoAnimada : b.foto?.animada?.url,
        bannerAnimado: b.banner === undefined ? yo.bannerAnimado : b.banner?.animada?.url,
        tema: b.tema ?? undefined,
        redes: Object.fromEntries(REDES_PERFIL.map((r) => [r, normalizarRed(r, b.redes[r])]).filter(([, url]) => url)) as RedesPerfil
      }
    : undefined

  /** Los botones de una imagen: ponerla o cambiarla, volver a encuadrar la que acabas de elegir y quitarla. */
  const imagen = (que: 'foto' | 'banner', nombre: string, hay: boolean) => (
    <div className="miperfil-imagen">
      <span className="miperfil-imagen-nombre">{nombre}</span>
      <div className="miperfil-acciones">
        {que === 'banner' && <button className="miperfil-boton" data-color="elegir" disabled={ocupado} onClick={() => pedirImagen(que)}>
          <Icono de="imagen" /> {subiendo === que ? 'Subiendo…' : hay ? 'Cambiar' : 'Poner'}
        </button>}
        {originales[que] && b[que] && !ocupado && (
          <button className="miperfil-boton" data-color="encuadrar" onClick={() => encuadrar(que, originales[que]!)}>
            <Icono de="mira" /> Volver a encuadrar
          </button>
        )}
        {hay && !ocupado && (
          <button className="miperfil-boton" data-color="quitar" onClick={() => (setOriginales((v) => ({ ...v, [que]: undefined })), cambiar({ [que]: null }))}>
            <Icono de="basura" /> Quitar
          </button>
        )}
      </div>
    </div>
  )

  const secciones = SECCIONES.filter((s) => s.id !== 'creditos' || yo?.insignia === 'fundador')

  /** Un degradado y un marco al azar, distintos de los puestos. No se guarda hasta que le das a Guardar. */
  function sorprender() {
    const otro = <T,>(lista: T[]) => lista[Math.floor(Math.random() * lista.length)]
    ponerTema({
      colores: otro(DEGRADADOS.filter((p) => p.colores.join() !== colores?.join())).colores,
      marco: otro(MARCOS_SLOTH.filter((m) => !m.apoyo && m.id !== b.tema?.marco)).id,
      decoracion: undefined
    })
  }

  const grupos = [
    { nombre: 'Apariencia', de: secciones.slice(0, 5) },
    { nombre: 'Tu cuenta', de: secciones.slice(5) }
  ]

  return (
    <div className="miperfil fondo-ramas">
      <CampoAscii variante="ramas" />
      <div className="miperfil-centro ancho">
        {!tienda && <header className="miperfil-cabeza">
          <div>
            <div className="miperfil-antetitulo">Comunidad</div>
            <h1>Mi perfil</h1>
          </div>
          <div className="miperfil-cabeza-botones" ref={cabeza}>
            <button className="miperfil-volver" onClick={irAComunidad}>
              <Icono de="izquierda" /> Volver a la comunidad
            </button>
            {/* Guardar y descartar, junto a «Volver»: solo salen cuando hay algo sin guardar o recién guardado. */}
            {cambios ? (
              <div className="miperfil-guardar">
                <button className="miperfil-descartar-arriba" disabled={ocupado} onClick={descartar}>
                  Descartar
                </button>
                <span className="miperfil-aviso-guardar">
                  <i className="miperfil-onda" aria-hidden="true" />
                  <button className="miperfil-guardar-arriba" disabled={!b.nombre.trim() || ocupado || !!malas.length} onClick={() => void guardar()}>
                  <Icono de={guardando ? 'recargar' : 'guardar'} /> {guardando ? 'Guardando…' : 'Guardar'}
                  </button>
                </span>
              </div>
            ) : guardado ? (
              <span className="miperfil-guardado" role="status">
                <Icono de="palomita" /> Guardado
              </span>
            ) : null}
          </div>
        </header>}

        {cargando && !yo ? (
          <p className="miperfil-cargando">Cargando…</p>
        ) : !yo || !vista ? (
          <p className="bad">{error || 'No se pudo abrir tu perfil.'}</p>
        ) : tienda ? (
          <TiendaPerfil autor={vista} equipada={b.tema?.decoracion} efecto={b.tema?.efecto} inicial={tienda} abre={articulo} cerrar={() => { pedir(undefined); abrirTienda(null) }} equipar={(decoracion) => { ponerTema(decoracion && marcoDeSloth(b.tema?.marco) ? { decoracion, marco: undefined } : { decoracion }); abrirTienda(null) }} equiparEfecto={(efecto) => { ponerTema({ efecto }); abrirTienda(null) }} />
        ) : (
          <>
            <div className={`miperfil-tres compacto${plegada ? ' miperfil-plegada' : ''}`}>
              {/* Con `key`, al plegar o abrir las opciones vuelven a entrar, como en la barra general. */}
              <nav className="miperfil-barra" key={String(plegada)} aria-label="Lo que puedes editar">
                <button className="miperfil-item miperfil-plegar" aria-expanded={!plegada} title={plegada ? 'Abrir la barra' : 'Plegar la barra'} onClick={() => plegar((v) => !v)}>
                  <Icono de={plegada ? 'siguiente' : 'anterior'} /> <span>Plegar</span>
                </button>
                {grupos.map((g) => (
                  <div key={g.nombre} className="miperfil-grupo">
                    <div className="miperfil-grupo-nombre">{g.nombre}</div>
                    {g.de.map((s) => (
                      <button key={s.id} className="miperfil-item" data-de={s.id} style={{ '--i': secciones.indexOf(s) + 2 } as CSSProperties} aria-current={seccion === s.id ? 'true' : undefined} title={s.nombre} onClick={() => abrir(s.id)}>
                        <Icono de={s.icono} /> <span>{s.nombre}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </nav>

              <aside className="miperfil-vista">
                <div className="miperfil-antetitulo">Así te ven</div>
                <div className="miperfil-inclina" onPointerMove={inclinar} onPointerLeave={enderezar}>
                  <TarjetaEn3D>
                    <TarjetaPerfil de={prueba ? { ...vista, tema: { ...vista.tema, ...prueba } } : vista} editar={{ foto: () => pedirImagen('foto'), banner: () => pedirImagen('banner') }} />
                  </TarjetaEn3D>
                </div>
                {/* Mientras eliges el estilo de tu nombre, cómo queda en cada sitio, junto a tu tarjeta. */}
                {seccion === 'nombre' && <VistaNombre de={vista} estilo={b.tema?.nombre ?? null} />}
              </aside>

              {/* Con `key`, el editor de cada sección entra con su animación al cambiar. */}
              <div className="miperfil-editor miperfil-panel" ref={editor} key={seccion}>
                {seccion === 'efectos' && <SeccionEfectos autor={vista} tema={b.tema} poner={(c) => ponerTema('decoracion' in c && c.decoracion && marcoDeSloth(b.tema?.marco) ? { ...c, marco: undefined } : c)} probar={probar} comprar={(vista, id) => { pedir(id); abrirTienda(vista) }} />}

                {seccion === 'foto' && (
                  <section className="miperfil-tarjeta" data-de="foto">
                    <div className="miperfil-titulo">
                      <span className="miperfil-sello">
                        <Icono de="imagen" />
                      </span>
                      <div>
                        <h2>{recortando?.que === 'foto' ? 'Encuadra tu foto' : 'Tu foto'}</h2>
                        <p>Sale en un círculo. PNG, JPG, WebP o GIF, hasta 10 MB; un GIF conserva su movimiento en tu tarjeta.</p>
                      </div>
                    </div>
                    {recortando?.que === 'foto' ? (
                      <RecortarFoto archivo={recortando.archivo} onListo={(blob) => void subir('foto', blob)} onCancelar={() => setRecortando(null)} />
                    ) : (
                      <>
                        <h3 className="miperfil-subtitulo">Avatar y decoración</h3>
                        <div className="avatar-accesos">
                          <button onClick={() => pedirImagen('foto')} disabled={ocupado}><Cara autor={vista} /><span>{subiendo === 'foto' ? 'Subiendo…' : vista.foto ? 'Cambiar foto' : 'Poner foto'}</span></button>
                          <button onClick={() => { pedir(undefined); abrirTienda('coleccion') }}><span className="avatar-probador" data-marco={marcoDeSloth(b.tema?.marco) ? undefined : b.tema?.marco}><Cara autor={vista} /><AdornoAvatar id={b.tema?.decoracion} />{marcoDeSloth(b.tema?.marco) && <MarcoDeSloth id={marcoDeSloth(b.tema?.marco)!.id} />}{vista.presencia && <PuntoPresencia de={vista.presencia} />}</span><span>Cambiar decoración</span></button>
                        </div>
                        {vista.foto && imagen('foto', 'Foto', true)}
                        <MarcosSloth autor={vista} puesto={b.tema?.marco} apoya={!!(yo.insignia || yo.creador)} poner={(marco) => ponerTema(marco ? { marco, decoracion: undefined } : { marco })} />
                      </>
                    )}
                  </section>
                )}

                {seccion === 'nombre' && (
                  <section className="miperfil-tarjeta" data-de="estilo-nombre">
                    <div className="miperfil-titulo">
                      <span className="miperfil-sello">
                        <Icono de="estrella" />
                      </span>
                      <div>
                        <h2>El estilo de tu nombre</h2>
                        <p>Su fuente, su efecto y sus dos colores. Así sale en tu perfil, en el feed y en lo que comentas.</p>
                      </div>
                    </div>
                    <EditorNombre estilo={b.tema?.nombre ?? null} onCambio={ponerNombre} />
                  </section>
                )}

                {seccion === 'tema' && (
                  <section className="miperfil-tarjeta" data-de="tema">
                    <div className="miperfil-titulo">
                      <span className="miperfil-sello">
                        <Icono de="materiales" />
                      </span>
                      <div>
                        <h2>{recortando?.que === 'banner' ? 'Encuadra tu banner' : 'Tema y cartel'}</h2>
                        <p>El degradado de tu tarjeta, con su color de arriba y el de abajo, y la imagen de la franja de arriba.</p>
                      </div>
                    </div>
                    {recortando?.que === 'banner' ? (
                      <RecortarBanner archivo={recortando.archivo} onListo={(blob) => void subir('banner', blob)} onCancelar={() => setRecortando(null)} />
                    ) : (
                      <>
                        <div className="miperfil-tema-dos">
                          <DosColores vertical colores={colores ?? DEGRADADOS[0].colores} onCambio={ponerColor} />
                          <div className="miperfil-tema-lado">
                            <div className="miperfil-temas" role="group" aria-label="Degradados ya hechos">
                              <button className="miperfil-tema" aria-pressed={!colores} onClick={() => ponerTema({ colores: undefined })}>
                                <span className="miperfil-tema-muestra sin" /> Cristal
                              </button>
                              {DEGRADADOS.map((p) => (
                                <button key={p.nombre} className="miperfil-tema" aria-pressed={colores?.join() === p.colores.join()} onClick={() => ponerTema({ colores: p.colores })}>
                                  <span className="miperfil-tema-muestra" style={{ '--a': p.colores[0], '--b': p.colores[1] } as CSSProperties} /> {p.nombre}
                                </button>
                              ))}
                            </div>
                            <p className="miperfil-ayuda">
                              {colores ? 'Pulsa un cuadrito para cambiar ese color. Si queda muy claro, el texto de tu tarjeta pasa a oscuro solo.' : 'Sin color, tu tarjeta va de cristal. Pulsa un cuadrito o elige un degradado.'}
                            </p>
                          </div>
                        </div>
                        <div className="miperfil-acciones">
                          <button className="miperfil-boton" data-color="elegir" onClick={sorprender}>
                            <Icono de="girar" /> Sorpréndeme
                          </button>
                        </div>
                        <h3 className="miperfil-subtitulo">El cartel</h3>
                        {imagen('banner', 'Banner', !!vista.banner)}
                      </>
                    )}
                  </section>
                )}

                {seccion === 'sobre' && (
                  <>
                    <section className="miperfil-tarjeta" data-de="nombre">
                      <div className="miperfil-titulo">
                        <span className="miperfil-sello">
                          <Icono de="lapiz" />
                        </span>
                        <div>
                          <h2>Tu nombre</h2>
                          <p>Con el que firmas lo que publicas y lo que comentas.</p>
                        </div>
                      </div>
                      <input className="miperfil-nombre" value={b.nombre} maxLength={40} placeholder="Tu nombre" onChange={(e) => cambiar({ nombre: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && void guardar()} />
                      <div className="miperfil-acciones">
                        <button className="miperfil-boton" data-color="encuadrar" onClick={() => setSeccion('nombre')}>
                          <Icono de="estrella" /> Cambiar su estilo
                        </button>
                      </div>
                    </section>
                    <section className="miperfil-tarjeta" data-de="bio" style={{ '--turno': 1 } as CSSProperties}>
                      <div className="miperfil-titulo">
                        <span className="miperfil-sello">
                          <Icono de="hilo" />
                        </span>
                        <div>
                          <h2>Sobre ti</h2>
                          <p>Qué haces, qué videos te gustan, lo que quieras que sepan de ti.</p>
                        </div>
                      </div>
                      <div className="miperfil-bio">
                        <textarea className="miperfil-nombre" value={b.bio} maxLength={BIO_PERFIL} rows={4} placeholder="Cuenta algo de ti" aria-label="Sobre ti" onChange={(e) => cambiar({ bio: e.target.value })} />
                        <span className={`miperfil-cuenta${b.bio.length >= BIO_PERFIL ? ' tope' : ''}`} aria-live="polite">
                          {b.bio.length} / {BIO_PERFIL}
                        </span>
                      </div>
                    </section>
                  </>
                )}

                {seccion === 'redes' && (
                  <section className="miperfil-tarjeta" data-de="redes">
                    <div className="miperfil-titulo">
                      <span className="miperfil-sello">
                        <Icono de="globo" />
                      </span>
                      <div>
                        <h2>Tus conexiones</h2>
                        <p>Si quieres, para que te encuentren fuera de aquí. Salen en tu tarjeta con su logo.</p>
                      </div>
                    </div>
                    <Conexiones escritas={b.redes} malas={malas} cambia={(r, valor) => cambiar((v) => ({ redes: { ...v.redes, [r]: valor } }))} guardar={() => void guardar()} />
                  </section>
                )}

                {seccion === 'estado' && (
                  <section className="miperfil-tarjeta" data-de="estado">
                    <div className="miperfil-titulo">
                      <span className="miperfil-sello">
                        <Icono de="pulso" />
                      </span>
                      <div>
                        <h2>Tu estado</h2>
                        <p>{VENTA ? 'Cómo te ven los demás mientras tienes Sloth abierta. Cambia al pulsarlo, sin guardar.' : 'En esta copia de desarrollo, tu estado se guarda en esta computadora al elegirlo.'}</p>
                      </div>
                    </div>
                    {/* No entra en Guardar ni en Descartar: se manda al elegirlo, y tu tarjeta de al lado lo enseña ya. */}
                    <MenuEstado onCambio={(r) => setYo((v) => v && { ...v, ...r })} />
                  </section>
                )}

                {seccion === 'creditos' && yo.insignia === 'fundador' && (
                  <section className="miperfil-tarjeta" data-de="creditos">
                    <div className="miperfil-titulo">
                      <span className="miperfil-sello">
                        <Icono de="corona" />
                      </span>
                      <div>
                        <h2>Los créditos</h2>
                        <p>Eres Fundador: tu nombre puede salir en la página de Sloth.</p>
                      </div>
                    </div>
                    <label className="com-creditos">
                      <input type="checkbox" checked={b.creditos} onChange={(e) => cambiar({ creditos: e.target.checked })} />
                      <span>Salir con este nombre en los créditos de los Fundadores, en sloth.vancci.org</span>
                    </label>
                  </section>
                )}
                <input ref={elegir} type="file" accept={TIPOS.join(',')} hidden onChange={(e) => (elegida(e.target.files?.[0]), (e.target.value = ''))} />
              </div>
            </div>

            {error && <p className="bad miperfil-error">{error}</p>}


          </>
        )}
      </div>
    </div>
  )
}
