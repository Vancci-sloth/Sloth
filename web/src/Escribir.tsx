import { type CSSProperties, type MutableRefObject, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { faltaEnGuia, guiaDe } from '../../shared/guia'
import { NOMBRE_AGENTE, type Proveedor } from '../../shared/providers'
import type { AdjuntoComunidad, AyudaMejora, OrigenMejora, VideoHecho, VideosDeTodos } from '../../shared/types'
import { api } from './api'
import { TarjetasEnlaces } from './Enlaces'
import { LINK } from './etiquetas'
import { GuiaCampos } from './Guia'
import { Desplegable } from './Desplegable'
import { Icono as IconoBase, type NombreIcono } from './Iconos'
import { MarcaAgente } from './Logos'
import './Escribir.css'

/** En Mac el atajo para mandar es Cmd+Enter; en lo demás, Ctrl+Enter. */
const MAC = /Mac|iPhone|iPad/.test(navigator.userAgent)

/** Las URLs únicas del texto (hasta 4), para la vista previa de enlaces debajo del compositor. */
const enlacesDelTexto = (texto: string) => [...new Set(texto.split(new RegExp(`(${LINK.source})`, 'g')).filter((_, i) => i % 2))].slice(0, 4)

/**
 * Donde se escribe en la comunidad: una publicación nueva, una que se edita o una mejora pedida desde un hilo
 * (`PedirMejora.tsx`). Crece con el texto; Enter es otra línea y Ctrl+Enter (Cmd en Mac) lo manda (en el título, Enter baja al texto).
 * Las capturas se pegan, se sueltan o se eligen, y suben a la comunidad en cuanto llegan (`/api/comunidad/archivo`); un
 * video se elige de «Mis videos» y suben sus primeros 5 segundos con su portada (`/api/comunidad/video`): el entero se
 * enlaza en el texto. El de un estilo (`conEstilo`) sube entero: es lo que se ve en la tienda. En Estilos se elige además uno de tus estilos, que se empaqueta y sube (`/api/comunidad/estilo`),
 * y bajo el texto va su guía de uso (`Guia.tsx`): sin la plantilla completa no se guarda.
 * «Ayúdame a decirlo» (el símbolo del agente) le pide al agente del hilo (sin hilo, Claude) que
 * entienda lo escrito y proponga cómo decirlo; desde un hilo, con lo que pasaba en él.
 */

export interface Escrito {
  titulo: string
  texto: string
  adjuntos: AdjuntoComunidad[]
}

/** Lo que aún sube: una imagen sin nada que enseñar, un video con su portada de aquí mientras tanto, o un estilo. */
interface Subiendo {
  id: number
  poster?: string
  estilo?: true
}

const Icono = ({ de }: { de: NombreIcono }) => <IconoBase de={de} className="esc-ico" />
let siguiente = 0

/**
 * Una imagen de la comunidad en grande, sobre todo lo demás. Va a `document.body`: dentro de la publicación abierta, el
 * desenfoque de su velo (`backdrop-filter`) volvía `fixed` relativo al velo y la imagen salía arriba, con scroll.
 */
export function Ampliada(props: { src: string; onCerrar: () => void }) {
  return createPortal(
    <div className="lightbox encima" onClick={props.onCerrar}>
      <img src={props.src} alt="" />
    </div>,
    document.body
  )
}

/** Sube una imagen a la comunidad: de una publicación o de un comentario. */
export async function subirImagen(f: File): Promise<AdjuntoComunidad> {
  const r = await fetch(`/api/comunidad/archivo?tipo=${encodeURIComponent(f.type)}`, { method: 'POST', body: f })
  const j = (await r.json().catch(() => ({}))) as { llave?: string; url?: string; error?: string }
  if (!r.ok || !j.llave || !j.url) throw new Error(j.error ?? `No se pudo subir ${f.name || 'la captura'}.`)
  return { tipo: 'imagen', llave: j.llave, url: j.url }
}

export function Escribir(props: {
  inicial?: Partial<Escrito>
  /** Al editar: no se vacía al guardar. */
  editando?: boolean
  conTitulo?: boolean
  placeholder: string
  accion: string
  autoFocus?: boolean
  /** El campo, para que «/» lo enfoque. */
  campo?: MutableRefObject<HTMLTextAreaElement | null>
  /** Lo que se suelta en la sección llega aquí. */
  subir?: MutableRefObject<((archivos: File[]) => void) | null>
  soltando?: boolean
  /** Con el símbolo de su agente: «Ayúdame a decirlo». */
  ayuda?: boolean
  /** Quién ayuda: el agente del hilo de donde sale (sin hilo, Claude). */
  agente?: Proveedor
  /** De qué hilo sale, para que su agente lea lo que pasaba. */
  origen?: OrigenMejora
  /** Deja elegir uno de «Mis videos». */
  conVideo?: boolean
  /** Uno de «Mis videos» que ya está subiendo (lo compartiste desde ahí), con su portada de aquí. */
  videoCompartido?: { subida: Promise<AdjuntoComunidad>; poster?: string }
  /** Deja cambiar el estilo de una publicación de Estilos, al editarla (se publica con `CompartirEstilo`). */
  conEstilo?: boolean
  /** A la izquierda del botón: dónde se publica. */
  extra?: ReactNode
  /** Dentro de una tarjeta o de una caja: sin resplandor ni avatar. */
  compacto?: boolean
  onListo(e: Escrito): Promise<unknown>
  onCancelar?(): void
}) {
  const [titulo, setTitulo] = useState(props.inicial?.titulo ?? '')
  const [texto, setTexto] = useState(props.inicial?.texto ?? '')
  const [adjuntos, setAdjuntos] = useState<AdjuntoComunidad[]>(props.inicial?.adjuntos ?? [])
  const [subiendo, setSubiendo] = useState<Subiendo[]>([])
  const [ampliada, setAmpliada] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [encima, setEncima] = useState(false)
  const [eligiendo, setEligiendo] = useState(false)
  // Lo que propuso el agente y el texto que tenías entonces: si lo cambias (contestaste una pregunta), la propuesta ya no
  // lo incluye y no se ofrece para reemplazarlo.
  const [propuesta, setPropuesta] = useState<(AyudaMejora & { base: string }) | null>(null)
  const [pensando, setPensando] = useState(false)
  const agente = props.agente ?? 'claude'
  const nombre = NOMBRE_AGENTE[agente]
  const ref = useRef<HTMLTextAreaElement | null>(null)
  const elegir = useRef<HTMLInputElement>(null)

  // Crece con lo escrito, hasta que el CSS lo topa.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [texto])
  useEffect(() => {
    if (!props.autoFocus || !ref.current) return
    ref.current.focus()
    ref.current.setSelectionRange(ref.current.value.length, ref.current.value.length)
  }, [props.autoFocus])

  /** Algo que sube: entra a la lista cuando llega, en el orden en que lo elegiste. */
  async function conSubida(poster: string | undefined, subida: Promise<AdjuntoComunidad>, estilo?: true) {
    const id = ++siguiente
    setSubiendo((l) => [...l, { id, poster, estilo }])
    try {
      const a = await subida
      // Un solo video y un solo estilo: el nuevo reemplaza al de antes. Otro paquete sin guía se queda con la ya escrita.
      setAdjuntos((l) => [...(a.tipo === 'imagen' ? l : l.filter((x) => x.tipo !== a.tipo)), a.tipo === 'estilo' && !a.guia ? { ...a, guia: l.find((x) => x.tipo === 'estilo')?.guia } : a])
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setSubiendo((l) => l.filter((s) => s.id !== id))
    }
  }

  async function subirImagenes(archivos: File[]) {
    const fotos = archivos.filter((f) => f.type.startsWith('image/'))
    if (!fotos.length) return setError(archivos.length ? 'Aquí solo se sueltan imágenes; un video, elígelo de «Mis videos».' : '')
    setError('')
    await Promise.all(fotos.map((f) => conSubida(undefined, subirImagen(f))))
  }
  useEffect(() => {
    if (!props.subir) return
    props.subir.current = (archivos) => void subirImagenes(archivos)
    return () => {
      if (props.subir) props.subir.current = null
    }
  })
  // El video que llega compartido de «Mis videos».
  useEffect(() => {
    if (props.videoCompartido) void conSubida(props.videoCompartido.poster, props.videoCompartido.subida)
  }, [props.videoCompartido])

  function elegirVideo(v: VideoHecho) {
    setEligiendo(false)
    setError('')
    void conSubida(`${v.src}&cuadro`, api<AdjuntoComunidad>('/api/comunidad/video', { ruta: v.ruta, entero: !!props.conEstilo }))
  }

  const vacio = !titulo.trim() && !texto.trim() && !adjuntos.length
  // El estilo de una publicación de Estilos, con su guía de uso.
  const estilo = props.conEstilo ? adjuntos.find((a) => a.tipo === 'estilo') : undefined
  const vigente = !!propuesta?.mejora && texto.trim() === propuesta.base

  /** El agente lee lo escrito (y el hilo, si lo hay) y propone el texto; se usa con un clic. */
  async function pedirAyuda() {
    if (pensando || (!texto.trim() && !titulo.trim() && !props.origen)) return
    setPensando(true)
    setError('')
    try {
      const base = texto.trim()
      setPropuesta({ ...(await api<AyudaMejora>('/api/comunidad/redactar', { texto: [titulo.trim(), base].filter(Boolean).join('\n\n'), origen: props.origen })), base })
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setPensando(false)
    }
  }
  /** Una pregunta del agente va al final de lo escrito, para contestarla ahí mismo. */
  function contestar(pregunta: string) {
    setTexto((t) => `${t.trimEnd()}${t.trim() ? '\n\n' : ''}${pregunta} `)
    setPropuesta((p) => p && { ...p, preguntas: p.preguntas.filter((q) => q !== pregunta) })
    requestAnimationFrame(() => {
      const el = ref.current
      if (!el) return
      el.focus()
      el.setSelectionRange(el.value.length, el.value.length)
    })
  }

  async function listo() {
    if (vacio || subiendo.length || ocupado) return
    const falta = !estilo ? '' : !texto.trim() ? 'Qué hace' : faltaEnGuia(estilo.guia)
    if (falta) return setError(falta === 'Qué hace' ? 'Di qué hace el estilo: es lo que lee quien lo instala.' : `Falta «${falta}» en cómo se usa: es lo que lee quien lo instala.`)
    setOcupado(true)
    setError('')
    try {
      await props.onListo({ titulo: titulo.trim(), texto: texto.trim(), adjuntos: adjuntos.map((a) => (a.tipo === 'estilo' ? { ...a, guia: guiaDe(a.guia) } : a)) })
      if (!props.editando) {
        setTitulo('')
        setTexto('')
        setAdjuntos([])
        setPropuesta(null)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setOcupado(false)
    }
  }

  const soltando = props.soltando || encima
  return (
    <div
      className={`esc${props.compacto ? ' compacto' : ''}${soltando ? ' soltando' : ''}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setEncima(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setEncima(false)}
      onDrop={(e) => {
        setEncima(false)
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        e.stopPropagation()
        void subirImagenes([...e.dataTransfer.files])
      }}
    >
      {props.conTitulo && (
        <input
          className="esc-titulo"
          value={titulo}
          maxLength={140}
          placeholder="Título"
          onChange={(e) => setTitulo(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) (e.preventDefault(), ref.current?.focus())
            if (e.key === 'Escape' && props.onCancelar) props.onCancelar()
          }}
        />
      )}
      <textarea
        ref={(el) => {
          ref.current = el
          if (props.campo) props.campo.current = el
        }}
        rows={1}
        value={texto}
        placeholder={props.placeholder}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          // Enter hace salto de línea; se publica solo con el botón. Cmd/Ctrl+Enter publica, como atajo.
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
            e.preventDefault()
            void listo()
          }
          if (e.key === 'Escape' && props.onCancelar) props.onCancelar()
        }}
        onPaste={(e) => {
          const archivos = [...e.clipboardData.files]
          if (!archivos.some((f) => f.type.startsWith('image/'))) return
          e.preventDefault()
          void subirImagenes(archivos)
        }}
      />
      {/* Mientras escribes, la vista previa de los enlaces que pegaste (YouTube, etc.), como se verá en la comunidad. */}
      <TarjetasEnlaces enlaces={enlacesDelTexto(texto)} />
      {estilo && <GuiaCampos valor={estilo.guia ?? {}} onCambio={(g) => setAdjuntos((l) => l.map((a) => (a === estilo ? { ...a, guia: g as AdjuntoComunidad['guia'] } : a)))} />}
      {(adjuntos.length > 0 || subiendo.length > 0) && (
        <div className="esc-fotos">
          {adjuntos.map((a) => (
            <div key={a.llave} className={`esc-miniatura${a.tipo === 'video' ? ' video' : a.tipo === 'estilo' || a.tipo === 'modelo' ? ' estilo' : ''}`} title={a.tipo === 'estilo' ? 'El estilo que se instala' : a.tipo === 'modelo' ? 'El modelo 3D que se instala' : undefined}>
              {a.tipo === 'estilo' || a.tipo === 'modelo' ? (
                <span className="esc-estilo">
                  <Icono de={a.tipo === 'modelo' ? 'cubo' : 'claqueta'} />
                  {a.nombre}
                </span>
              ) : a.tipo === 'imagen' ? (
                <img src={a.url} alt="" title="Ver en grande" onClick={() => setAmpliada(a.url)} />
              ) : a.posterUrl ? (
                <img src={a.posterUrl} alt="" />
              ) : (
                <video src={a.url} muted preload="metadata" />
              )}
              {a.tipo === 'video' && (
                <span className="esc-play">
                  <Icono de="video" />
                </span>
              )}
              <button title="Quitar" onClick={() => setAdjuntos((l) => l.filter((x) => x !== a))}>
                ×
              </button>
            </div>
          ))}
          {subiendo.map((s) => (
            <div
              key={s.id}
              className={`esc-miniatura subiendo${s.poster ? ' video' : s.estilo ? ' estilo' : ''}`}
              title={s.poster ? (props.conEstilo ? 'Subiendo el video entero…' : 'Subiendo sus primeros 5 segundos…') : s.estilo ? 'Empaquetando el estilo…' : 'Subiendo…'}
            >
              {s.poster && <img src={s.poster} alt="" />}
              {s.estilo && <span className="esc-estilo">Empaquetando…</span>}
            </div>
          ))}
        </div>
      )}
      {ampliada && <Ampliada src={ampliada} onCerrar={() => setAmpliada(null)} />}
      {propuesta && (vigente || propuesta.preguntas.length > 0) && (
        <div className="esc-claude">
          <div className="esc-claude-cabeza">
            <MarcaAgente de={agente} /> Lo que entendí
            <button className="esc-claude-cerrar" title="Descartar" onClick={() => setPropuesta(null)}>
              <Icono de="cerrar" />
            </button>
          </div>
          {propuesta.entendi && <p className="esc-claude-entendi">{propuesta.entendi}</p>}
          {vigente && (
            <div className="esc-claude-propuesta">
              <p>{propuesta.mejora}</p>
              <button
                className="esc-usar"
                onClick={() => {
                  setTexto(propuesta.mejora)
                  ref.current?.focus()
                }}
              >
                Usar este texto
              </button>
            </div>
          )}
          {propuesta.preguntas.length > 0 && (
            <div className="esc-claude-preguntas">
              <span>Para afinarlo, toca una pregunta, contéstala en tu texto y vuelve a pedir ayuda:</span>
              {propuesta.preguntas.map((q) => (
                <button key={q} onClick={() => contestar(q)}>
                  {q}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {/* El error va en su línea: en el pie, entre todos sus botones, se quedaba sin ancho y no se veía. */}
      {error && <p className="esc-error">{error}</p>}
      <div className="esc-pie">
        <button className="esc-adjuntar" title="Agregar capturas (también puedes pegarlas o soltarlas)" onClick={() => elegir.current?.click()}>
          <Icono de="imagen" />
          <span>{soltando ? 'Suéltala aquí' : 'Captura'}</span>
        </button>
        <input
          ref={elegir}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            void subirImagenes([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        {props.conVideo && (
          <span className="esc-video">
            <button className={`esc-adjuntar${eligiendo ? ' on' : ''}`} title={props.conEstilo ? 'Un video que hiciste con este estilo: sube entero' : 'Los primeros 5 segundos de un video que hiciste con La Fábrica'} onClick={() => setEligiendo(!eligiendo)}>
              <Icono de="video" />
              <span>Video</span>
            </button>
            {eligiendo && <MisVideosParaElegir entero={props.conEstilo} onElegir={elegirVideo} onCerrar={() => setEligiendo(false)} />}
          </span>
        )}
        {props.conEstilo && <ElegirEstilo onElegir={(cardId) => (setError(''), void conSubida(undefined, api<AdjuntoComunidad>('/api/comunidad/estilo', { cardId }), true))} />}
        {props.ayuda && (
          <button
            className={`esc-ayuda${pensando ? ' pensando' : ''}`}
            disabled={pensando || (!texto.trim() && !titulo.trim() && !props.origen)}
            title={props.origen ? `${nombre} lee lo que pasaba en el hilo y lo que escribiste, y te propone cómo decirlo` : `Escribe aunque sea a medias: ${nombre} te propone cómo decirlo`}
            onClick={() => void pedirAyuda()}
          >
            <MarcaAgente de={agente} />
            {pensando ? `${nombre} está pensando…` : 'Ayúdame a decirlo'}
          </button>
        )}
        <span className="esc-pista">{MAC ? 'Cmd' : 'Ctrl'}+Enter para {props.accion.toLowerCase()}</span>
        {props.extra}
        {props.onCancelar && (
          <button className="esc-cancelar" onClick={props.onCancelar}>
            Cancelar
          </button>
        )}
        <button className="esc-listo" disabled={vacio || subiendo.length > 0 || ocupado} title={subiendo.length ? 'Espera a que termine de subir' : undefined} onClick={() => void listo()}>
          {props.accion}
        </button>
      </div>
    </div>
  )
}

/** Tus estilos, para elegir el que se comparte. */
function ElegirEstilo({ onElegir }: { onElegir(cardId: string): void }) {
  const [tuyos, setTuyos] = useState<{ id: string; title: string }[] | null>(null)
  useEffect(() => {
    api<{ id: string; title: string }[]>('/api/estilos').then(setTuyos, () => setTuyos([]))
  }, [])
  return (
    <Desplegable
      className="esc-elegir-estilo"
      nombre="Tus estilos"
      titulo={tuyos?.length === 0 ? 'Aún no haces ningún estilo: créalo con «Nuevo estilo»' : 'Uno de tus estilos, para que otros lo instalen'}
      icono={<Icono de="claqueta" />}
      valor=""
      vacio={tuyos?.length === 0 ? 'Sin estilos tuyos' : 'Estilo'}
      disabled={!tuyos?.length}
      opciones={(tuyos ?? []).map((t) => ({ value: t.id, label: t.title }))}
      onCambio={onElegir}
    />
  )
}

/** Los videos terminados, del más nuevo al más viejo, para elegir uno. */
function MisVideosParaElegir({ entero, onElegir, onCerrar }: { entero?: boolean; onElegir(v: VideoHecho): void; onCerrar(): void }) {
  const [videos, setVideos] = useState<VideoHecho[] | null>(null)
  const [error, setError] = useState('')
  const caja = useRef<HTMLDivElement>(null)
  // Donde está el botón «Video»: la caja se dibuja en `body`, encima de todo, y se coloca junto a él.
  const marca = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    api<VideosDeTodos>('/api/videos').then(
      (r) => setVideos(r.videos),
      (e: Error) => setError(e.message)
    )
    const fuera = (e: MouseEvent) => {
      const t = e.target as Node
      if (!caja.current?.contains(t) && !marca.current?.parentElement?.contains(t)) onCerrar()
    }
    addEventListener('mousedown', fuera)
    return () => removeEventListener('mousedown', fuera)
  }, [])
  // Encima del botón si cabe; si no (el compositor de Comunidad está al principio de la página), debajo. Sigue al botón
  // al desplazar la página.
  const [lugar, setLugar] = useState<CSSProperties>({ visibility: 'hidden' })
  useLayoutEffect(() => {
    const colocar = () => {
      const ancla = marca.current?.parentElement
      const c = caja.current
      if (!ancla || !c) return
      const r = ancla.getBoundingClientRect()
      const alto = c.offsetHeight
      const left = Math.max(8, Math.min(r.left, innerWidth - c.offsetWidth - 8))
      const top = r.top - alto - 8 >= 8 ? r.top - alto - 8 : Math.max(8, Math.min(r.bottom + 8, innerHeight - alto - 8))
      setLugar({ left, top })
    }
    colocar()
    addEventListener('scroll', colocar, true)
    addEventListener('resize', colocar)
    return () => {
      removeEventListener('scroll', colocar, true)
      removeEventListener('resize', colocar)
    }
  }, [videos, error])
  return (
    <span ref={marca} hidden>
      {createPortal(
        <div ref={caja} className="esc-elegir" style={lugar} role="dialog" aria-label="Elige un video">
          <div className="esc-elegir-titulo">Tus videos</div>
          <p className="esc-elegir-nota">{entero ? 'Se sube entero: es el que se ve en la tienda.' : 'Se suben sus primeros 5 segundos. Para enseñarlo entero, pega su enlace en el texto.'}</p>
          {error && <p className="esc-elegir-nada">{error}</p>}
          {videos === null && !error && <p className="esc-elegir-nada">Cargando…</p>}
          {videos?.length === 0 && <p className="esc-elegir-nada">Aún no terminas ningún video con La Fábrica.</p>}
          {!!videos?.length && (
            <div className="esc-elegir-lista">
              {videos.map((v) => (
                <button key={v.ruta} className={v.vertical ? 'vertical' : ''} title={v.titulo} onClick={() => onElegir(v)}>
                  <img src={`${v.src}&cuadro`} alt="" loading="lazy" />
                  <span>{v.titulo}</span>
                </button>
              ))}
            </div>
          )}
        </div>,
        document.body
      )}
    </span>
  )
}
