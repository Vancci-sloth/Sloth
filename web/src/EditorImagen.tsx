import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { ESTILOS_IMAGEN, HERRAMIENTAS_IMAGEN, LIMITE_MARCAS, MODELO_RECORTE, PASOS_IMAGEN, PEDIDO_RECORTE, type AjusteEdicionImagen, type HerramientaImagen, type ImagenEstudio, type MarcaImagen, type PasoImagen, type PuntoImagen } from '../../shared/estilos-imagen'
import { IMAGEN_CHATGPT, modeloDeImagen, MODELOS_IMAGEN } from '../../shared/flow'
import { ESCALAS_MAGNIFIC, esMagnific, MODELO_MEJORA, pedidoMejora } from '../../shared/magnific'
import { VENTA } from '../../shared/venta'
import { EXTRAS, imagenDelPlan } from './extras'
import { proveedorDe } from '../../shared/providers'
import type { Model } from '../../shared/types'
import { gruposModelos, Picker } from './Composer'
import { Dictado, useDictadoEnCampo } from './Dictado'
import { Icono, type NombreIcono } from './Iconos'
import { Logo } from './Logos'
import { MetadatosImagen } from './MetadatosImagen'
import { EjemploEdicionImagen, nombreDeEjemplo } from './EjemploEdicionImagen'
import { LienzoZonas, puntosSvg } from './LienzoZonas'

/**
 * El editor de una imagen del estudio (`#/imagenes/editar/<id>`): a la izquierda la imagen, donde se dibuja a mano alzada
 * alrededor de lo que se quiere cambiar, quitar o conservar (hasta `LIMITE_MARCAS` zonas, `LienzoZonas.tsx`); a la
 * derecha, el chat de sus versiones, los ajustes de un clic (`AJUSTES_EDICION_IMAGEN`, cada uno con su ejemplo) y el
 * campo para pedir el cambio. «Quitar fondo» lo hace aquí mismo, sin gastar (`server/flow/recorte.ts`), y «Mejorar con
 * Magnific» le sube la resolución con la llave de cada quien (`server/magnific.ts`). Cada edición es
 * otra imagen de la galería, que guarda de cuál salió (`origen`).
 */

type Version = ImagenEstudio & { estado?: string; error?: string; paso?: PasoImagen }
type TrazoImagen = MarcaImagen & { herramienta: HerramientaImagen; contorno: PuntoImagen[] }
const herramientas = [
  { id: 'editar', icono: 'lapiz', ayuda: 'Dibuja alrededor de la zona que quieres cambiar.' },
  { id: 'quitar', icono: 'basura', ayuda: 'Dibuja alrededor del objeto que quieres quitar.' },
  { id: 'conservar', icono: 'escudo', ayuda: 'Dibuja alrededor de lo que quieres conservar.' }
] as const satisfies { id: HerramientaImagen; icono: NombreIcono; ayuda: string }[]
type AjusteImagen = { id: AjusteEdicionImagen; icono: NombreIcono; nombre: string }
const ajustesRetoque = [
  { id: 'luz', icono: 'foco', nombre: 'Mejorar iluminación' },
  { id: 'color', icono: 'ajustar', nombre: 'Corregir color' },
  { id: 'detalle', icono: 'mira', nombre: 'Recuperar detalle' },
  { id: 'restaurar', icono: 'reabrir', nombre: 'Restaurar fotografía' },
  { id: 'colorizar', icono: 'ajustar', nombre: 'Colorizar foto antigua' },
  { id: 'retrato', icono: 'personas', nombre: 'Retocar retrato' },
  { id: 'reflejos', icono: 'foco', nombre: 'Reducir reflejos' },
  { id: 'perspectiva', icono: 'ajustar', nombre: 'Corregir perspectiva' },
] as const satisfies readonly AjusteImagen[]

const ajustesComposicion = [
  { id: 'fondo', icono: 'imagen', nombre: 'Reemplazar fondo' },
  { id: 'estilo', icono: 'estrella', nombre: 'Cambiar estilo visual' },
  { id: 'objeto', icono: 'mas', nombre: 'Añadir un elemento' },
  { id: 'reemplazar', icono: 'girar', nombre: 'Reemplazar un elemento' },
  { id: 'profundidad', icono: 'mira', nombre: 'Desenfocar fondo' },
  { id: 'reencuadre', icono: 'ajustar', nombre: 'Reencuadrar imagen' },
  { id: 'producto', icono: 'cubo', nombre: 'Foto de producto' },
] as const satisfies readonly AjusteImagen[]

const ajustesDisponibles = [...ajustesRetoque, ...ajustesComposicion]

/** Hasta cuánto acerca la lupa, respecto a la imagen ajustada al lienzo. */
const ZOOM_MAXIMO = 8

function menuAjustes(ajustes: readonly AjusteImagen[]) {
  return [{
    label: 'Aplicar ajuste a la edición',
    options: ajustes.map(({ id, icono, nombre }) => ({ value: id, label: <OpcionEdicion icono={icono} nombre={nombre} /> }))
  }]
}

function OpcionEdicion({ icono, nombre, zona }: { icono: NombreIcono; nombre: string; zona?: HerramientaImagen }) {
  return <span className="editor-imagen-etiqueta-herramienta" data-herramienta={zona}><Icono de={icono} /><span>{nombre}</span></span>
}

const gruposImagen = () => [
  { label: 'ChatGPT', proveedor: 'codex', options: [{ value: IMAGEN_CHATGPT, label: 'ChatGPT', logo: 'codex' }] },
  { label: 'Google Flow', proveedor: 'gemini', options: MODELOS_IMAGEN.map((m) => ({ value: m, label: m, logo: 'flow' })) },
  // Del plan (`privado/`) solo salen los que aceptan una imagen de partida.
  { label: 'Premium · Sloth Agents', proveedor: 'sloth', options: (EXTRAS?.imagenes ?? []).filter((m) => m.edita).map((m) => ({ value: m.value, label: m.label, logo: m.logo, detalle: `$${m.usd} c/u` })) }
] satisfies Parameters<typeof Picker>[0]['groups']


function VerPrompt({ texto }: { texto: string }) {
  return <details className="editor-imagen-prompt-listo">
    <summary>Ver prompt mejorado</summary>
    <p>{texto}</p>
  </details>
}

function marcaDeTrazo(contorno: PuntoImagen[], herramienta: HerramientaImagen): TrazoImagen {
  const xs = contorno.map((p) => p.x)
  const ys = contorno.map((p) => p.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, ancho: Math.max(...xs) - x, alto: Math.max(...ys) - y, herramienta, contorno }
}

function TurnoEdicion({ version, actual, reciente, url, abrir }: {
  version: Version
  actual: boolean
  reciente: boolean
  url: string
  abrir(): void
}) {
  const local = version.modelo === MODELO_RECORTE
  const mejora = version.modelo === MODELO_MEJORA
  const proveedor = local ? undefined : mejora ? 'magnific' : version.modelo === IMAGEN_CHATGPT ? 'codex' : imagenDelPlan(version.modelo) ? 'sloth' : 'gemini'
  const fallida = version.estado === 'error'
  const estado = fallida ? 'La edición se interrumpió' : version.estado === 'en-fila' ? 'En cola'
    : version.paso ? PASOS_IMAGEN[version.paso] : 'Preparando la edición…'
  const nombre = local ? 'Recorte local' : mejora ? `Magnific ×${version.escala ?? 2}` : version.modelo === IMAGEN_CHATGPT ? 'ChatGPT' : imagenDelPlan(version.modelo)?.label ?? version.modelo
  return <article className="editor-imagen-turno" data-reciente={reciente || undefined}>
    <div className="user-msg"><div className="bubble">{version.prompt}</div></div>
    <div className="assistant editor-imagen-respuesta" data-scroll-imagen={version.estado ? undefined : url} data-scroll-respuesta={version.estado ? estado : local ? 'Fondo eliminado' : mejora ? 'Resolución mejorada' : 'Imagen editada con ' + nombre}>
      <div className="editor-imagen-respuesta-modelo">
        {local ? <Icono de="imagen" /> : <Logo de={proveedor === 'codex' ? 'codex' : proveedor === 'magnific' ? 'magnific' : proveedor === 'sloth' ? (imagenDelPlan(version.modelo)?.logo ?? 'sloth') : 'flow'} chico />}
        <span>{nombre}</span>
      </div>
      {version.promptPreparado && <VerPrompt texto={version.promptPreparado} />}
      {version.estado ? <div key={estado} className="editor-imagen-paso">
        <div role="status" className={fallida ? 'bad' : undefined}>
          {fallida ? <Icono de="alerta" /> : <span className="spinner" aria-hidden="true" />}
          {estado}
        </div>
        {fallida && version.error && <details className="imagen-error-detalle">
          <summary>Ver detalles</summary><p>{version.error}</p>
        </details>}
      </div> : <button className="editor-imagen-resultado" type="button" onClick={abrir} disabled={actual} aria-current={actual || undefined}>
        <img src={url} alt="" loading={reciente ? 'eager' : 'lazy'} decoding="async" />
        <span>{actual ? <Icono de="palomita" /> : <Icono de="imagen" />}
          {actual ? 'En el lienzo' : 'Abrir versión'}{!actual && <Icono de="flecha" />}
        </span>
      </button>}
    </div>
    {!version.estado && <div className="turn-end">Edición terminada</div>}
  </article>
}

export function EditorImagen({ imagen, inicial, url, versiones, models, hayFlow, derechos, hayChatGPT, hayRecorte, hayMagnific, abrir, editar }: {
  imagen: ImagenEstudio
  inicial: ImagenEstudio
  url(imagen: ImagenEstudio): string
  versiones: Version[]
  models: Model[]
  hayFlow: boolean
  derechos: boolean
  hayChatGPT: boolean
  hayRecorte: boolean
  hayMagnific: boolean
  abrir(imagen: ImagenEstudio): void
  editar(prompt: string, modelo: string, marcas: MarcaImagen[], orquestador?: string, ajustesEdicion?: AjusteEdicionImagen[], escala?: number): Promise<void>
}) {
  const [marcas, setMarcas] = useState<TrazoImagen[]>([])
  const [ajustes, setAjustes] = useState<AjusteEdicionImagen[]>([])
  const ayudaHerramienta = { etiqueta: nombreDeEjemplo, vista: (id: string) => <EjemploEdicionImagen id={id} /> }
  const [herramienta, setHerramienta] = useState<HerramientaImagen>('editar')
  const [zoom, setZoom] = useState(1)
  const [medidas, setMedidas] = useState<{ ancho: number; alto: number }>()
  const [moverLienzo, setMoverLienzo] = useState(false)
  const [comparar, setComparar] = useState(false)
  const [division, setDivision] = useState(50)
  // Con qué se compara: por defecto, la versión de la que salió esta (la anterior), no la primera de todas; y se puede
  // elegir cualquier otra de la rama de edición. El editor se monta de nuevo con cada imagen, así que vuelve a la anterior.
  const [contraId, setContraId] = useState<string>()
  const candidatas = useMemo(() => [inicial, ...versiones.filter((v) => !v.estado)].filter((v, i, todas) => v.id !== imagen.id && todas.findIndex((x) => x.id === v.id) === i), [inicial, versiones, imagen.id])
  const contra = candidatas.find((v) => v.id === contraId) ?? candidatas.find((v) => v.id === imagen.origen) ?? candidatas[0] ?? inicial
  const nombreVersion = (v: ImagenEstudio) => (v.id === inicial.id ? 'Original' : 'Versión ' + (versiones.findIndex((x) => x.id === v.id) + 1))
  const dictado = useDictadoEnCampo(4000)
  const [orquestador, setOrquestador] = useState(imagen.orquestador ?? '')
  // Con plan activo hay modelos suyos en el catálogo.
  const hayPlan = models.some((m) => proveedorDe(m.id) === 'sloth')
  const [modelo, setModelo] = useState(() => {
    const suyo = imagenDelPlan(imagen.modelo)
    const vale = suyo ? suyo.edita && hayPlan : imagen.modelo !== MODELO_RECORTE && !esMagnific(imagen.modelo) && (imagen.modelo === IMAGEN_CHATGPT ? hayChatGPT : hayFlow)
    return vale ? (suyo ? imagen.modelo : modeloDeImagen(imagen.modelo)) : hayChatGPT ? IMAGEN_CHATGPT : MODELOS_IMAGEN[0]
  })
  const [enviando, setEnviando] = useState('')
  const [error, setError] = useState('')
  const arrastre = useRef<{ x: number; y: number; izquierda: number; arriba: number }>(undefined)
  const lienzo = useRef<HTMLDivElement>(null)
  const marco = useRef<HTMLDivElement>(null)
  /** El punto de la imagen que estaba bajo el cursor al girar la rueda: tras el zoom tiene que seguir ahí. */
  const ancla = useRef<{ fx: number; fy: number; x: number; y: number }>(undefined)
  const titulo = useRef<HTMLHeadingElement>(null)
  const campo = useRef<HTMLTextAreaElement>(null)
  const historial = useRef<HTMLDivElement>(null)
  const seguirChat = useRef(true)
  const modeloPrompt = models.find((m) => m.id === orquestador)
  const gruposPrompt = useMemo(() => [{ label: 'Directo', options: [{ value: '', label: 'Mi descripción' }] }, ...gruposModelos(models)], [models])
  const premium = imagenDelPlan(modelo)
  const proveedorImagen = premium ? 'sloth' : modelo === IMAGEN_CHATGPT ? 'codex' : 'gemini'
  const logoImagen = premium ? premium.logo : modelo === IMAGEN_CHATGPT ? 'codex' : 'flow'
  const nombreModeloEdicion = premium?.label ?? (modelo === IMAGEN_CHATGPT ? 'ChatGPT' : modelo)
  const permitido = premium ? hayPlan : modelo === IMAGEN_CHATGPT ? hayChatGPT : hayFlow && derechos
  const ocupado = !!enviando
  const bloqueado = ocupado || dictado.activo
  const ajustesElegidos = ajustesDisponibles.filter((ajuste) => ajustes.includes(ajuste.id))
  const automatico = [marcas.some((m) => m.herramienta === 'quitar') ? 'Quitar los objetos marcados' : '',
    ...ajustesElegidos.map((ajuste) => ajuste.nombre)].filter(Boolean).join(' · ')
  const prompt = dictado.texto.trim() || automatico
  const herramientaActiva = herramientas.find((opcion) => opcion.id === herramienta) ?? herramientas[0]
  const puedeEnviar = !!prompt && !ocupado && !dictado.activo && permitido

  useEffect(() => { titulo.current?.focus({ preventScroll: true }) }, [])
  useLayoutEffect(() => {
    const panel = historial.current
    if (panel && seguirChat.current) panel.scrollTop = panel.scrollHeight
  }, [versiones, enviando])

  /** Sin argumento, la edición escrita; `recorte`, quitar el fondo aquí; un número, mejorar con Magnific a esa escala. */
  const enviar = async (especial?: 'recorte' | number) => {
    const recorte = especial === 'recorte'
    const escala = typeof especial === 'number' ? especial : undefined
    if (recorte ? !hayRecorte || ocupado || dictado.activo : escala ? !hayMagnific || ocupado || dictado.activo : !puedeEnviar) return
    seguirChat.current = true
    setEnviando(recorte ? PEDIDO_RECORTE : escala ? pedidoMejora(escala) : prompt)
    setError('')
    try {
      if (recorte) await editar(PEDIDO_RECORTE, MODELO_RECORTE, marcas.filter((m) => m.herramienta === 'conservar'))
      else if (escala) await editar(pedidoMejora(escala), MODELO_MEJORA, [], undefined, undefined, escala)
      else {
        await editar(prompt, modelo, marcas, modeloPrompt?.id, ajustes.length ? ajustes : undefined)
        dictado.setTexto('')
        setMarcas([])
        setAjustes([])
      }
    }
    catch (e) { setError((e as Error).message) }
    finally { setEnviando('') }
  }

  function elegirZona(id: string) {
    if (id === 'limpiar') { setMarcas([]); return }
    const zona = herramientas.find((opcion) => opcion.id === id)
    if (zona) {
      setHerramienta(zona.id)
      setMoverLienzo(false)
    }
  }

  // La lupa (`moverLienzo`): con ella puesta, la rueda acerca y aleja donde está el cursor y arrastrar mueve la vista.
  // Sin ella, la rueda desplaza el lienzo como siempre y se dibujan zonas, también con la imagen acercada.
  useEffect(() => {
    const el = lienzo.current
    if (!el || !moverLienzo) return
    const rueda = (e: WheelEvent) => {
      e.preventDefault()
      const m = marco.current?.getBoundingClientRect()
      if (!m?.width || !m.height) return
      ancla.current = { fx: (e.clientX - m.left) / m.width, fy: (e.clientY - m.top) / m.height, x: e.clientX, y: e.clientY }
      setZoom((z) => {
        const nuevo = Math.min(ZOOM_MAXIMO, Math.max(1, z * Math.exp(-e.deltaY * 0.0015)))
        return nuevo < 1.02 ? 1 : Math.round(nuevo * 1000) / 1000
      })
    }
    el.addEventListener('wheel', rueda, { passive: false })
    return () => el.removeEventListener('wheel', rueda)
  }, [moverLienzo])
  useLayoutEffect(() => {
    const a = ancla.current
    const el = lienzo.current
    const m = marco.current?.getBoundingClientRect()
    ancla.current = undefined
    if (!a || !el || !m) return
    el.scrollLeft += m.left + a.fx * m.width - a.x
    el.scrollTop += m.top + a.fy * m.height - a.y
  }, [zoom])

  function iniciarArrastre(e: PointerEvent<HTMLDivElement>) {
    if (!moverLienzo || !e.isPrimary || e.button !== 0 || e.pointerType === 'touch') return
    const lienzo = e.currentTarget
    arrastre.current = { x: e.clientX, y: e.clientY, izquierda: lienzo.scrollLeft, arriba: lienzo.scrollTop }
    lienzo.setPointerCapture(e.pointerId)
  }

  function desplazarLienzo(e: PointerEvent<HTMLDivElement>) {
    const inicio = arrastre.current
    if (!inicio || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    e.currentTarget.scrollLeft = inicio.izquierda + inicio.x - e.clientX
    e.currentTarget.scrollTop = inicio.arriba + inicio.y - e.clientY
  }

  function elegirComposicion(id: string) {
    if (id === 'recorte') { void enviar('recorte'); return }
    if (id === 'magnific') { location.hash = '#/opciones/creacion/magnific'; return }
    const escala = /^mejora-(\d+)$/.exec(id)?.[1]
    if (escala) { void enviar(Number(escala)); return }
    agregarAjuste(id)
  }

  function agregarAjuste(id: string) {
    const ajuste = ajustesDisponibles.find((opcion) => opcion.id === id)
    if (!ajuste) return
    const elegido = ajuste.id
    setAjustes((actuales) => actuales.includes(elegido) ? actuales : [...actuales, elegido])
    campo.current?.focus()
  }

  return <section className="editor-imagen" data-proveedor={proveedorImagen} aria-labelledby="editor-imagen-titulo">
    <header className="editor-imagen-cabecera">
      <div className="editor-imagen-titulo">
        <a className="editor-imagen-volver" href="#/imagenes" aria-label="Volver a Imágenes" title="Volver a Imágenes"><Icono de="izquierda" /></a>
        <div>
          <h1 ref={titulo} tabIndex={-1} id="editor-imagen-titulo">Editar imagen</h1>
          <div className="editor-imagen-datos">
            <small>{ESTILOS_IMAGEN[imagen.estilo].nombre} · {imagen.formato}</small>
            <MetadatosImagen imagen={imagen} />
          </div>
        </div>
      </div>
      <div className="editor-imagen-cabecera-acciones">
        <a className="boton editor-imagen-boton" href={url(imagen)} download aria-label="Descargar imagen" title="Descargar imagen"><Icono de="descargar" /><span>Descargar</span></a>
      </div>
    </header>
    <div className="editor-imagen-paneles">
      <section className="editor-imagen-visual" aria-label="Vista previa">
        <div className="editor-imagen-herramientas" aria-label="Herramientas de edición" role="group">
          <div className="editor-imagen-grupo">
            <Picker flotante ayuda={ayudaHerramienta} etiqueta={'Herramienta activa: ' + HERRAMIENTAS_IMAGEN[herramienta].nombre}
              className="editor-imagen-selector-herramientas" menuClassName="editor-imagen-menu-herramientas" menuWidth={248}
              value={herramienta} label={<OpcionEdicion icono={herramientaActiva.icono} nombre={HERRAMIENTAS_IMAGEN[herramienta].nombre} zona={herramienta} />}
              disabled={bloqueado || comparar} onChange={elegirZona} groups={[
                { label: 'Selección de zonas', options: herramientas.map(({ id, icono }) => ({
                  value: id, label: <OpcionEdicion icono={icono} nombre={HERRAMIENTAS_IMAGEN[id].nombre} zona={id} />
                })) },
                ...(marcas.length ? [{ label: 'Marcas', options: [{ value: 'limpiar', label: <OpcionEdicion icono="basura" nombre="Limpiar todas las marcas" /> }] }] : [])
              ]} />
            <button type="button" className="editor-imagen-control" aria-label="Deshacer última marca" title="Deshacer última marca"
              disabled={!marcas.length || bloqueado || comparar} onClick={() => setMarcas((m) => m.slice(0, -1))}><Icono de="reabrir" /></button>
          </div>
          <div className="editor-imagen-grupo editor-imagen-grupo-ajustes">
            <Picker flotante ayuda={ayudaHerramienta} etiqueta="Retocar con IA" className="editor-imagen-selector-herramientas editor-imagen-menu-retoque"
              menuClassName="editor-imagen-menu-herramientas" menuWidth={248} label={<OpcionEdicion icono="ajustar" nombre="Retocar" />}
              value="" disabled={bloqueado} onChange={agregarAjuste} groups={menuAjustes(ajustesRetoque)} />
            <Picker flotante ayuda={ayudaHerramienta} etiqueta="Composición con IA" className="editor-imagen-selector-herramientas editor-imagen-menu-composicion"
              menuClassName="editor-imagen-menu-herramientas" menuWidth={248} label={<OpcionEdicion icono="imagen" nombre="Composición" />}
              value="" disabled={bloqueado} onChange={elegirComposicion} groups={[
                ...menuAjustes(ajustesComposicion),
                ...(hayRecorte ? [{ label: 'Exportar con transparencia', options: [{ value: 'recorte', label: <OpcionEdicion icono="descargar" nombre="Quitar fondo · PNG" /> }] }] : []),
                // Magnific, por ahora solo en la copia de desarrollo.
                ...(VENTA ? [] : [{ label: 'Mejorar con Magnific', options: hayMagnific
                  ? ESCALAS_MAGNIFIC.map((e) => ({ value: `mejora-${e}`, label: <OpcionEdicion icono="acercar" nombre={`Subir la resolución ×${e}`} />, detalle: 'Créditos de Magnific' }))
                  : [{ value: 'magnific', label: <OpcionEdicion icono="acercar" nombre="Conectar Magnific…" /> }] }])
              ]} />
          </div>
          <div className="editor-imagen-grupo editor-imagen-grupo-vista">
            {zoom > 1 && <button type="button" className="editor-imagen-control" aria-label="Ver la imagen completa" title="Ver la imagen completa"
              onClick={() => setZoom(1)}><Icono de="encuadrar" /></button>}
            <button type="button" className="editor-imagen-control editor-imagen-lupa" aria-pressed={moverLienzo}
              title={moverLienzo ? 'Salir de la lupa' : 'Lupa: acerca con la rueda y muévete arrastrando'} onClick={() => setMoverLienzo(!moverLienzo)}>
              <Icono de="acercar" /><span>{zoom === 1 ? 'Lupa' : Math.round(zoom * 100) + '%'}</span>
            </button>
            {candidatas.length > 0 && <button type="button" className="editor-imagen-control" aria-pressed={comparar}
              aria-label="Comparar con otra versión" title={'Comparar con ' + nombreVersion(contra).toLowerCase()} onClick={() => setComparar(!comparar)}>
              <Icono de="pizarra" />
            </button>}
          </div>
        </div>
        <div ref={lienzo} className="editor-imagen-lienzo" data-zoom={zoom > 1 || undefined} data-mover={moverLienzo || undefined}
          onDoubleClick={() => moverLienzo && setZoom(1)}
          onPointerDown={iniciarArrastre} onPointerMove={desplazarLienzo} onLostPointerCapture={(e) => {
            if (e.target === e.currentTarget) arrastre.current = undefined
          }}>
          <div ref={marco} className="editor-imagen-marco" data-recorte={imagen.modelo === MODELO_RECORTE || undefined}
            style={medidas ? {
              width: 'calc(min(' + medidas.ancho + 'px, 100cqw, var(--editor-alto) * ' + medidas.ancho / medidas.alto + ') * ' + zoom + ')'
            } : undefined}>
            <img src={url(imagen)} alt={imagen.prompt} draggable={false} decoding="async"
              onLoad={({ currentTarget: img }) => {
                if (img.naturalWidth && img.naturalHeight) setMedidas({ ancho: img.naturalWidth, alto: img.naturalHeight })
              }} />
            {comparar && <div className="editor-imagen-comparacion" style={{ '--division': division + '%' } as CSSProperties}>
              <div className="editor-imagen-antes"><img src={url(contra)} alt={nombreVersion(contra)} draggable={false} decoding="async" /></div>
              <span className="editor-imagen-guia-comparacion" aria-hidden="true" />
            </div>}
            <div hidden={comparar}>
              <LienzoZonas key={herramienta + imagen.id} className="editor-imagen-capa" herramienta={herramienta}
                etiqueta="Dibuja a mano alzada para rodear una zona" habilitado={marcas.length < LIMITE_MARCAS && !bloqueado && !comparar}
                onZona={puntos => setMarcas(previas => [...previas, marcaDeTrazo(puntos, herramienta)].slice(0, LIMITE_MARCAS))}>
                {marcas.map((m, i) => <polygon key={i} data-herramienta={m.herramienta} points={puntosSvg(m.contorno)} vectorEffect="non-scaling-stroke" />)}
              </LienzoZonas>
              {marcas.map((m, i) => <span key={i} aria-hidden="true" className="editor-imagen-marca" data-herramienta={m.herramienta} style={{ left: `${m.x}%`, top: `${m.y}%` }}>{i + 1}</span>)}
            </div>
          </div>
        </div>
        <div className="editor-imagen-zonas">
          {comparar ? <div className="editor-imagen-control-comparacion">
            {candidatas.length > 1
              ? <Picker flotante className="editor-imagen-selector-herramientas editor-imagen-contra" menuClassName="editor-imagen-menu-herramientas" menuWidth={280}
                  etiqueta="Con qué versión se compara" value={contra.id} label={nombreVersion(contra)} onChange={setContraId}
                  // Al pasar por una versión sale su ficha: la imagen y lo que pediste, entero (solo tu texto, sin las reglas del programa).
                  ayuda={{
                    alPasar: true,
                    etiqueta: (id) => { const v = candidatas.find((x) => x.id === id); return v && nombreVersion(v) },
                    vista: (id) => {
                      const v = candidatas.find((x) => x.id === id)
                      return v ? <div className="ejemplo-edicion editor-imagen-contra-vista">
                        <strong className="ejemplo-edicion-titulo">{nombreVersion(v)}{v.id === imagen.origen ? ' · la anterior' : ''}</strong>
                        <img src={url(v)} alt="" decoding="async" />
                        <p className="ejemplo-edicion-frase"><strong>{v.id === inicial.id ? 'Lo que pediste al crearla' : 'Lo que pediste'}</strong><span>{v.prompt}</span></p>
                      </div> : null
                    }
                  }}
                  groups={[{ label: 'Comparar con', options: candidatas.map((v) => ({
                    value: v.id,
                    label: <span className="editor-imagen-contra-opcion">
                      <img src={url(v)} alt="" loading="lazy" decoding="async" />
                      <span><strong>{nombreVersion(v)}{v.id === imagen.origen ? ' · la anterior' : ''}</strong><small>{v.prompt}</small></span>
                    </span>
                  })) }]} />
              : <span>{nombreVersion(contra)}</span>}
            <input type="range" min={0} max={100} value={division} aria-label={'División entre ' + nombreVersion(contra).toLowerCase() + ' y esta edición'}
              aria-valuetext={division + '% de ' + nombreVersion(contra).toLowerCase()} onChange={(e) => setDivision(e.currentTarget.valueAsNumber)} />
            <span>Esta edición</span>
          </div> : <>
            <div className="editor-imagen-estado-zonas">
              <span>{moverLienzo ? 'Lupa: gira la rueda para acercar o alejar, arrastra para moverte y haz doble clic para ver todo.' : herramientaActiva.ayuda}</span>
              <span aria-live="polite">{marcas.length ? `${marcas.length} de ${LIMITE_MARCAS} zonas marcadas` : ''}</span>
            </div>
            {marcas.length > 0 && <>
              <div className="editor-imagen-lista-marcas">{marcas.map((m, i) => <button key={i} type="button" className="boton editor-imagen-boton"
                data-herramienta={m.herramienta} disabled={bloqueado} onClick={() => setMarcas((previas) => previas.filter((_, j) => i !== j))}
                aria-label={`Eliminar marca ${i + 1} · ${HERRAMIENTAS_IMAGEN[m.herramienta].nombre}`}>
                {i + 1} · {HERRAMIENTAS_IMAGEN[m.herramienta].nombre}<Icono de="cerrar" />
              </button>)}</div>
            </>}
          </>}
        </div>
      </section>
      <section className="editor-imagen-chat estudio-chat" aria-label="Chat de edición">
        <header className="editor-imagen-chat-cabecera">
          <span className="editor-imagen-chat-icono"><Icono de="hilo" /></span>
          <h2>Chat de edición</h2>
          <span className="editor-imagen-chat-modelo" title={nombreModeloEdicion}>
            <Logo de={logoImagen} chico />
            <span>{nombreModeloEdicion}</span>
          </span>
        </header>
        <div className="timeline editor-imagen-historial" data-scroll-chat ref={historial} onScroll={({ currentTarget: panel }) => {
          seguirChat.current = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 56
        }}>
          <div className="timeline-inner">
            <div className="editor-imagen-origen assistant">
              <div>
                <Icono de="imagen" /><strong>Imagen de partida</strong>
                {inicial.id !== imagen.id && <button className="ghost" type="button" onClick={() => abrir(inicial)}>Abrir original</button>}
              </div>
              <p>{inicial.prompt}</p>
              {inicial.promptPreparado && <VerPrompt texto={inicial.promptPreparado} />}
            </div>
            {versiones.map((v, i) => <TurnoEdicion key={v.id} version={v} url={url(v)} actual={imagen.id === v.id}
              reciente={i === versiones.length - 1} abrir={() => abrir(v)} />)}
            {enviando && <article className="editor-imagen-turno" data-reciente>
              <div className="user-msg"><div className="bubble">{enviando}</div></div>
              <div className="editor-imagen-paso"><div role="status"><span className="spinner" aria-hidden="true" />Enviando edición…</div></div>
            </article>}
            {!versiones.length && !enviando && <p className="assistant editor-imagen-ayuda">Describe un cambio o dibuja alrededor de lo que quieres editar.</p>}
          </div>
        </div>
        <div className="session-composer editor-imagen-compositor">
          {marcas.length > 0 && <div className="editor-imagen-referencia">
            <Icono de="mira" />{marcas.length === 1 ? '1 zona marcada' : `${marcas.length} zonas marcadas`}
          </div>}
          {ajustesElegidos.length > 0 && <div className="editor-imagen-ajustes" aria-label="Ajustes de edición" role="group">
            {ajustesElegidos.map(({ id, icono, nombre }) => <button key={id} type="button" className="editor-imagen-referencia"
              disabled={bloqueado} aria-label={'Quitar ajuste: ' + nombre} onClick={() => setAjustes((actuales) => actuales.filter((ajuste) => ajuste !== id))}>
              <Icono de={icono} />{nombre}<Icono de="cerrar" />
            </button>)}
          </div>}
          <form className="composer editor-imagen-prompt" data-proveedor={proveedorImagen} onSubmit={(e) => { e.preventDefault(); void enviar() }}>
            <textarea ref={campo} aria-label="Describe el cambio" rows={2} value={dictado.visible} readOnly={dictado.activo || ocupado}
              maxLength={4000} onChange={(e) => dictado.setTexto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  if (puedeEnviar) e.currentTarget.form?.requestSubmit()
                }
              }}
              placeholder="Pide un cambio en la imagen…" />
            <div className="composer-bar">
              <div className="editor-imagen-selectores">
                <div className="imagen-selector editor-imagen-orquestador" data-proveedor={modeloPrompt ? proveedorDe(modeloPrompt.id) : undefined}>
                  <Picker flotante buscar value={modeloPrompt?.id ?? ''} onChange={setOrquestador}
                    label={`Prompt: ${modeloPrompt?.label ?? 'Directo'}`} groups={gruposPrompt} />
                </div>
                <Picker flotante className="imagen-selector editor-imagen-modelo" value={modelo} label={nombreModeloEdicion}
                  onChange={setModelo} disabled={!hayChatGPT && !hayFlow && !hayPlan} groups={gruposImagen().filter((g) => g.proveedor === 'codex' ? hayChatGPT : g.proveedor === 'sloth' ? hayPlan : hayFlow)} />
              </div>
              <div className="imagen-enviar">
                <Dictado {...dictado.eventos} />
                <button className="send" type="submit" aria-label="Enviar edición" disabled={!puedeEnviar}><Icono de="flechaArriba" /></button>
              </div>
            </div>
          </form>
          {premium && <p className="muted small">{hayPlan ? 'Va con tu plan: la imagen se envía a un proveedor externo para editarla.' : 'Tu plan Sloth Agents no está activo.'}</p>}
          {!premium && modelo !== IMAGEN_CHATGPT && hayFlow && !derechos && <a href="#/opciones/creacion/privacidad">Activa las imágenes de referencia en Opciones</a>}
          {error && <p className="bad" role="alert">{error}</p>}
        </div>
      </section>
    </div>
  </section>
}
