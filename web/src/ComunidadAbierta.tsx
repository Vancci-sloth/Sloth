import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { AdjuntoComunidad, CategoriaComunidad, ComentarioComunidad, PublicacionComunidad } from '../../shared/types'
import { api, ErrorApi } from './api'
import { Cara, ElegirSeccion, EstadoEstilo, EstadoMejora, fechaLarga, hace, Icono, Nombre, Persona, seccionDe, Texto, type Yo } from './ComunidadBase'
import { abiertaGuardada, guardarAbierta, pedirPublicacion } from './comunidadDatos'
import { ModeloParaInstalar, ParaInstalar } from './ComunidadInstalar'
import { Confirm } from './Confirm'
import { Ampliada, Escribir, subirImagen } from './Escribir'
import { abrirBorrador, abrirHilo } from './Estilos'
import { VerEvidencia } from './Evidencia'
import { GuiaVista } from './Guia'
import { VisorGlb } from './VisorGlb'

/**
 * Una publicación abierta, sobre un velo: entera, con su video y sus imágenes, sus comentarios y donde se comenta. Quien
 * la escribió la edita o la borra; el creador, además, la fija y dice cómo va una mejora.
 */
export function Abierta(props: {
  id: string
  previa?: PublicacionComunidad
  yo: Yo
  onCambio(p: PublicacionComunidad): void
  onMegusta(p: PublicacionComunidad): Promise<PublicacionComunidad>
  onComento(): void
  onBorrada(): void
  conNombre(accion: () => void): void
  onCerrar(): void
}) {
  const { yo } = props
  const ya = abiertaGuardada(props.id)
  const [p, setP] = useState(ya?.publicacion ?? props.previa)
  const [comentarios, setComentarios] = useState<ComentarioComunidad[] | null>(ya?.comentarios ?? null)
  const [error, setError] = useState('')
  const [editando, setEditando] = useState(false)
  const [seccion, setSeccion] = useState<CategoriaComunidad>(ya?.publicacion.categoria ?? props.previa?.categoria ?? 'general')
  const [borrando, setBorrando] = useState(false)
  const [ampliada, setAmpliada] = useState<string | null>(null)
  const [respondiendo, setRespondiendo] = useState<string | null>(null)
  const [reportando, setReportando] = useState<{ que: 'publicación' | 'comentario'; id: string } | null>(null)
  const [reportada, setReportada] = useState(false)

  useEffect(() => {
    let vivo = true
    pedirPublicacion(props.id).then(
      (r) => {
        if (!vivo || tocada.current) return
        deLaRed.current = true
        setP(r.publicacion)
        setSeccion(r.publicacion.categoria)
        setComentarios(r.comentarios)
        props.onCambio(r.publicacion)
      },
      (e: Error) => vivo && setError(e.message)
    )
    return () => void (vivo = false)
  }, [props.id])

  const deLaRed = useRef(true)
  const tocada = useRef(false)
  useEffect(() => {
    if (deLaRed.current) deLaRed.current = false
    else tocada.current = true
    if (p && comentarios) guardarAbierta(p.id, { publicacion: p, comentarios })
  }, [p, comentarios])

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || borrando || reportando) return
      if (ampliada) setAmpliada(null)
      else if (!editando) props.onCerrar()
    }
    addEventListener('keydown', tecla)
    return () => removeEventListener('keydown', tecla)
  })

  const cambiar = (nueva: PublicacionComunidad) => (setP(nueva), props.onCambio(nueva))

  async function delCreador(c: { fijada?: boolean; estado?: 'haciendo' | 'hecha' | null; aprobada?: boolean }) {
    if (!p) return
    setError('')
    try {
      cambiar(await api<PublicacionComunidad>(`/api/comunidad/p/${p.id}`, c))
      if (c.fijada !== undefined) dispatchEvent(new Event('sloth-comunidad'))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  async function comentar(texto: string, adjuntos: AdjuntoComunidad[], responde?: string) {
    if (!p) return
    const c = await api<ComentarioComunidad>(`/api/comunidad/p/${p.id}/comentar`, { texto, adjuntos, ...(responde ? { responde } : {}) })
    setComentarios((l) => [...(l ?? []), c])
    props.onComento()
    const comentaron = [c.autor, ...p.comentaron.filter((a) => a.id !== c.autor.id)].slice(0, 5)
    cambiar({ ...p, comentarios: p.comentarios + 1, ultimoComentario: c.creada, actividad: c.creada, comentaron })
  }

  const suya = !!p && p.autor.id === yo.id
  const video = p?.adjuntos.find((a) => a.tipo === 'video')
  const imagenes = p?.adjuntos.filter((a) => a.tipo === 'imagen') ?? []
  const estilo = p?.adjuntos.find((a) => a.tipo === 'estilo')
  const modelo = p?.adjuntos.find((a) => a.tipo === 'modelo')
  const glb = modelo?.glbUrl
  const fotos = glb ? imagenes.slice(1) : imagenes
  const [revisando, setRevisando] = useState(false)
  const [preaprobando, setPreaprobando] = useState(false)
  const [riesgo, setRiesgo] = useState('')

  async function preaprobar(aunAsi = false) {
    if (!p) return
    setPreaprobando(true)
    setError('')
    setRiesgo('')
    try {
      const r = await api<{ cardId: string; texto: string }>('/api/comunidad/estilo/preaprobar', { publicacion: p.id, ...(aunAsi ? { aunAsi } : {}) })
      abrirBorrador(r.cardId, r.texto)
      props.onCerrar()
    } catch (e) {
      if (e instanceof ErrorApi && e.status === 409) setRiesgo(e.message)
      else setError(e instanceof Error ? e.message : String(e))
    } finally {
      setPreaprobando(false)
    }
  }

  async function revisar() {
    if (!p) return
    setRevisando(true)
    setError('')
    try {
      abrirHilo((await api<{ hilo: string }>('/api/comunidad/estilo/revisar', { publicacion: p.id })).hilo)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setRevisando(false)
    }
  }

  return (
    <div className="com-velo" onMouseDown={(e) => e.target === e.currentTarget && !editando && props.onCerrar()}>
      <div className="com-abierta" role="dialog" aria-modal="true" aria-label={p?.titulo || 'Publicación'}>
        <button className="com-icono com-cerrar" title="Cerrar (Esc)" onClick={props.onCerrar}>
          <Icono de="cerrar" />
        </button>
        {!p && !error && <div className="com-cargando">Cargando…</div>}
        {!p && error && <div className="com-error">{error}</div>}
        {p && (
          <>
            <header className="com-post-cabeza">
              <Persona autor={p.autor} punto>
                <Cara autor={p.autor} tam="grande" />
              </Persona>
              <div className="com-post-quien">
                <Persona autor={p.autor}>
                  <Nombre autor={p.autor} />
                </Persona>
                <span className="com-meta">
                  <time dateTime={p.creada} title={fechaLarga(p.creada)}>
                    {hace(p.creada)}
                  </time>
                  <span>·</span>
                  <span>{seccionDe(p.categoria).nombre}</span>
                  {p.editada && <span title={fechaLarga(p.editada)}>· editada</span>}
                </span>
              </div>
              <EstadoMejora p={p} />
              <EstadoEstilo p={p} />
              {!!p.reportes && <span className="com-reportada">Reportada · {p.reportes}</span>}
              {!editando && (
                <div className="com-acciones">
                  {!suya && !yo.creador && (
                    <button
                      className="com-icono"
                      disabled={reportada}
                      title={reportada ? 'Ya la reportaste' : 'Reportar la publicación'}
                      onClick={() => setReportando({ que: 'publicación', id: p.id })}
                    >
                      <Icono de="bandera" />
                    </button>
                  )}
                  {yo.creador && (
                    <button className={`com-icono${p.fijada ? ' on' : ''}`} title={p.fijada ? 'Desfijar' : 'Fijar arriba, para todos'} onClick={() => void delCreador({ fijada: !p.fijada })}>
                      <Icono de="pin" />
                    </button>
                  )}
                  {(suya || yo.creador) && (
                    <>
                      <button className="com-icono" title="Editar" onClick={() => setEditando(true)}>
                        <Icono de="lapiz" />
                      </button>
                      <button className="com-icono peligro" title="Borrar" onClick={() => setBorrando(true)}>
                        <Icono de="basura" />
                      </button>
                    </>
                  )}
                </div>
              )}
            </header>

            {editando ? (
              <Escribir
                editando
                compacto
                conTitulo
                conVideo
                conEstilo={seccion === 'estilos'}
                inicial={p}
                placeholder={seccionDe(seccion).escribe}
                accion="Guardar"
                autoFocus
                extra={<ElegirSeccion valor={seccion} creador={!!yo.creador} onCambio={setSeccion} />}
                onListo={async (e) => {
                  cambiar(await api<PublicacionComunidad>(`/api/comunidad/p/${p.id}`, { ...e, categoria: seccion }))
                  setEditando(false)
                }}
                onCancelar={() => (setEditando(false), setSeccion(p.categoria))}
              />
            ) : (
              <>
                {p.titulo && <h2 className="com-abierta-titulo">{p.titulo}</h2>}
                {p.texto && <Texto texto={p.texto} className="com-abierta-texto" conEnlaces />}
                {glb ? (
                  <VisorGlb className="com-modelo3d" url={glb} foto={imagenes[0]?.url} />
                ) : (
                  video && <video className={`com-video${video.vertical ? ' vertical' : ''}`} src={video.url} poster={video.posterUrl} controls loop playsInline preload="metadata" />
                )}
                {estilo?.guia && <GuiaVista guia={estilo.guia} prueba={estilo.prueba} />}
                {estilo?.prueba && <VerEvidencia prueba={estilo.prueba} />}
                {estilo && <ParaInstalar p={p} nombre={estilo.nombre ?? p.titulo} suya={suya} onCambio={cambiar} />}
                {modelo && <ModeloParaInstalar p={p} nombre={modelo.nombre ?? p.titulo} suya={suya} />}
                {fotos.length > 0 && (
                  <div className={`com-fotos n${Math.min(fotos.length, 3)}`}>
                    {fotos.map((a) => (
                      <button key={a.llave} title="Ampliar" onClick={() => setAmpliada(a.url)}>
                        <img src={a.url} alt="" loading="lazy" />
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {yo.creador && (p.categoria === 'mejoras' || p.categoria === 'estilos' || p.categoria === 'modelos' || !!p.reportes) && !editando && (
              <div className="com-creador-barra">
                {estilo && (
                  <button className="com-boton" disabled={revisando} title="Lo que tu Claude dijo de él al llegar: qué hace, qué le falta y por qué se aprobó o no. No lo instala" onClick={() => void revisar()}>
                    <Icono de="escudo" /> {revisando ? 'Abriendo…' : 'Revisar'}
                  </button>
                )}
                {estilo && p.porAprobar && !p.autor.creador && (
                  <button
                    className="com-boton"
                    disabled={preaprobando}
                    title="Lo instalas como card tuya para hacerle la prueba, completarlo y arreglarlo. Al compartirlo desde esa card, lo ve toda la comunidad como «Pre-aprobado por Sloth»"
                    onClick={() => void preaprobar()}
                  >
                    <Icono de="claqueta" /> {preaprobando ? 'Instalando…' : 'Pre-aprobar'}
                  </button>
                )}
                {(estilo || modelo) &&
                  (p.porAprobar ? (
                    <button className="com-boton ok" title="Todos lo ven y lo pueden instalar" onClick={() => void delCreador({ aprobada: true })}>
                      <Icono de="palomita" /> Aprobar
                    </button>
                  ) : (
                    <button className="com-boton" title="Deja de verse hasta que lo vuelvas a aprobar" onClick={() => void delCreador({ aprobada: false })}>
                      Quitar aprobación
                    </button>
                  ))}
                {!!p.reportes && (
                  <button
                    className="com-boton ok"
                    title="La revisaste y se queda: se le quitan los reportes y todos la vuelven a ver"
                    onClick={() => void api(`/api/comunidad/p/${p.id}/revisada`, {}).then(() => cambiar({ ...p, reportes: undefined }), (e: Error) => setError(e.message))}
                  >
                    <Icono de="palomita" /> Está bien, se queda
                  </button>
                )}
                {p.categoria === 'mejoras' && !p.estado && (
                  <button className="com-boton" title="Todos ven que ya se está haciendo" onClick={() => void delCreador({ estado: 'haciendo' })}>
                    Se está haciendo
                  </button>
                )}
                {p.categoria === 'mejoras' &&
                  (p.estado !== 'hecha' ? (
                    <button className="com-boton ok" onClick={() => void delCreador({ estado: 'hecha' })}>
                      <Icono de="palomita" /> Marcar hecha
                    </button>
                  ) : (
                    <button className="com-boton" title="Vuelve a ser una idea" onClick={() => void delCreador({ estado: null })}>
                      <Icono de="reabrir" /> Reabrir
                    </button>
                  ))}
              </div>
            )}

            {riesgo && (
              <div className="com-creador-barra">
                <span className="com-falta">{riesgo}</span>
                <button className="com-boton" disabled={preaprobando} onClick={() => void preaprobar(true)}>
                  Ya lo revisé: pre-aprobar
                </button>
              </div>
            )}
            {error && p && <div className="com-error">{error}</div>}

            <div className="com-abierta-pie">
              <button className={`com-gusta grande${p.megusta ? ' on' : ''}`} onClick={() => props.conNombre(() => void props.onMegusta(p).then(setP))}>
                <Icono de="pulgar" /> {p.likes ? `${p.likes} me gusta` : 'Me gusta'}
              </button>
              <span className="com-cuenta">
                <Icono de="hilo" /> {p.comentarios} {p.comentarios === 1 ? 'comentario' : 'comentarios'}
              </span>
            </div>

            <div className="com-comentarios">
              {comentarios === null && !error && <div className="com-cargando chico">Cargando comentarios…</div>}
              {comentarios
                ?.filter((c) => !c.responde)
                .map((c) => {
                  const respuestas = comentarios.filter((r) => r.responde === c.id)
                  const fila = (x: ComentarioComunidad) => (
                    <Comentario
                      key={x.id}
                      c={x}
                      yo={yo}
                      conNombre={props.conNombre}
                      onResponder={() => setRespondiendo(c.id)}
                      onAmpliar={setAmpliada}
                      onCambio={(nuevo) => setComentarios((l) => l?.map((y) => (y.id === nuevo.id ? nuevo : y)) ?? l)}
                      onBorrar={async () => {
                        await api(`/api/comunidad/c/${x.id}/borrar`, {})
                        const idos = new Set([x.id, ...(x.responde ? [] : respuestas.map((r) => r.id))])
                        setComentarios((l) => l?.filter((y) => !idos.has(y.id)) ?? l)
                        cambiar({ ...p, comentarios: Math.max(0, p.comentarios - idos.size) })
                      }}
                      onReportar={() => setReportando({ que: 'comentario', id: x.id })}
                    />
                  )
                  return (
                    <div key={c.id} className="com-conversacion">
                      {fila(c)}
                      {(respuestas.length > 0 || respondiendo === c.id) && (
                        <div className="com-respuestas">
                          {respuestas.map(fila)}
                          {respondiendo === c.id && (
                            <Comentar
                              yo={yo}
                              placeholder={`Responde a ${c.autor.nombre || 'este comentario'}`}
                              autoFocus
                              conNombre={props.conNombre}
                              onListo={(texto, adjuntos) => comentar(texto, adjuntos, c.id)}
                              onCancelar={() => setRespondiendo(null)}
                            />
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              <Comentar yo={yo} placeholder="Escribe un comentario" conNombre={props.conNombre} onListo={(texto, adjuntos) => comentar(texto, adjuntos)} />
            </div>
          </>
        )}
      </div>

      {ampliada && <Ampliada src={ampliada} onCerrar={() => setAmpliada(null)} />}
      {reportando && p && (
        <Reportar
          que={reportando.que}
          onListo={async (motivo) => {
            await api(`/api/comunidad/${reportando.que === 'publicación' ? 'p' : 'c'}/${reportando.id}/reportar`, { motivo })
            if (reportando.que === 'publicación') setReportada(true)
          }}
          onCerrar={() => setReportando(null)}
        />
      )}
      {borrando && p && (
        <Confirm
          title="¿Borrar esta publicación?"
          action="Borrar"
          danger
          onConfirm={async () => {
            await api(`/api/comunidad/p/${p.id}/borrar`, {})
            props.onBorrada()
          }}
          onClose={() => setBorrando(false)}
        >
          <p className="com-confirmar">«{(p.titulo || p.texto || 'Una imagen').slice(0, 140)}»</p>
          <p className="muted small">Se borran también sus comentarios, sus imágenes y su video. {suya ? '' : 'No es tuya: la escribió ' + (p.autor.nombre || 'alguien') + '.'}</p>
        </Confirm>
      )}
    </div>
  )
}

function Comentario(props: {
  c: ComentarioComunidad
  yo: Yo
  conNombre(accion: () => void): void
  onResponder(): void
  onAmpliar(url: string): void
  onCambio(c: ComentarioComunidad): void
  onBorrar(): Promise<void>
  onReportar(): void
}) {
  const { c, yo } = props
  const [borrando, setBorrando] = useState(false)
  const [error, setError] = useState('')
  const suyo = c.autor.id === yo.id

  async function megusta() {
    const antes = c
    props.onCambio({ ...c, megusta: !c.megusta, likes: c.likes + (c.megusta ? -1 : 1) })
    try {
      props.onCambio({ ...c, ...(await api<{ likes: number; megusta: boolean }>(`/api/comunidad/c/${c.id}/megusta`, {})) })
    } catch (e) {
      props.onCambio(antes)
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className={`com-comentario${c.responde ? ' respuesta' : ''}`}>
      <Persona autor={c.autor} punto>
        <Cara autor={c.autor} />
      </Persona>
      <div className="com-comentario-columna">
        <div className="com-comentario-cuerpo">
          <div className="com-comentario-cabeza">
            <Persona autor={c.autor}>
              <Nombre autor={c.autor} />
            </Persona>
            <time dateTime={c.creada} title={fechaLarga(c.creada)}>
              {hace(c.creada)}
            </time>
            {!!c.reportes && <span className="com-reportada">Reportado · {c.reportes}</span>}
            <span className="com-comentario-iconos">
              {!suyo && !yo.creador && (
                <button className="com-icono" title="Reportar el comentario" onClick={props.onReportar}>
                  <Icono de="bandera" />
                </button>
              )}
              {(suyo || yo.creador) && (
                <button className="com-icono peligro" title="Borrar el comentario" onClick={() => setBorrando(true)}>
                  <Icono de="basura" />
                </button>
              )}
            </span>
          </div>
          {c.texto && <Texto texto={c.texto} className="com-comentario-texto" conEnlaces />}
          {!!c.adjuntos?.length && (
            <div className={`com-comentario-fotos n${c.adjuntos.length}`}>
              {c.adjuntos.map((a) => (
                <button key={a.llave} title="Ampliar" onClick={() => props.onAmpliar(a.url)}>
                  <img src={a.url} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="com-comentario-pie">
          <button className={`com-gusta chico${c.megusta ? ' on' : ''}`} title={c.megusta ? 'Ya no me gusta' : 'Me gusta'} onClick={() => props.conNombre(() => void megusta())}>
            <Icono de="pulgar" /> {c.likes || ''}
          </button>
          <button className="com-responder" onClick={() => props.conNombre(props.onResponder)}>
            <Icono de="responder" /> Responder
          </button>
          {!!c.reportes && (
            <button
              className="com-responder"
              title="Lo revisaste y se queda: se le quitan los reportes"
              onClick={() => void api(`/api/comunidad/c/${c.id}/revisada`, {}).then(() => props.onCambio({ ...c, reportes: undefined }), (e: Error) => setError(e.message))}
            >
              <Icono de="palomita" /> Está bien
            </button>
          )}
          {error && <span className="com-comentar-error">{error}</span>}
        </div>
      </div>
      {borrando && (
        <Confirm title="¿Borrar este comentario?" action="Borrar" danger onConfirm={props.onBorrar} onClose={() => setBorrando(false)}>
          <p className="com-confirmar">{c.texto ? `«${c.texto.slice(0, 140)}${c.texto.length > 140 ? '…' : ''}»` : c.adjuntos?.length === 1 ? 'Una imagen' : 'Unas imágenes'}</p>
          {!c.responde && <p className="muted small">Se borran también sus respuestas.</p>}
        </Confirm>
      )}
    </div>
  )
}

const FOTOS_COMENTARIO = 4

function Comentar(props: {
  yo: Yo
  placeholder: string
  autoFocus?: boolean
  conNombre(accion: () => void): void
  onListo(texto: string, adjuntos: AdjuntoComunidad[]): Promise<void>
  onCancelar?(): void
}) {
  const [texto, setTexto] = useState('')
  const [fotos, setFotos] = useState<AdjuntoComunidad[]>([])
  const [subiendo, setSubiendo] = useState(0)
  const [encima, setEncima] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [ampliada, setAmpliada] = useState<string | null>(null)
  const ref = useRef<HTMLTextAreaElement>(null)
  const elegir = useRef<HTMLInputElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [texto])
  useEffect(() => {
    if (props.autoFocus) ref.current?.focus()
  }, [])

  async function subir(archivos: File[]) {
    const imagenes = archivos.filter((f) => f.type.startsWith('image/'))
    if (!imagenes.length) return setError(archivos.length ? 'En un comentario solo van imágenes.' : '')
    const caben = FOTOS_COMENTARIO - fotos.length - subiendo
    setError(imagenes.length > caben ? `Un comentario lleva hasta ${FOTOS_COMENTARIO} imágenes.` : '')
    const van = imagenes.slice(0, Math.max(0, caben))
    setSubiendo((n) => n + van.length)
    await Promise.all(
      van.map((f) =>
        subirImagen(f)
          .then((a) => setFotos((l) => [...l, a]))
          .catch((e: Error) => setError(e.message))
          .finally(() => setSubiendo((n) => n - 1))
      )
    )
  }

  const vacio = !texto.trim() && !fotos.length
  const mandar = () =>
    props.conNombre(async () => {
      if (vacio || subiendo || ocupado) return
      setOcupado(true)
      setError('')
      try {
        await props.onListo(texto.trim(), fotos)
        setTexto('')
        setFotos([])
        props.onCancelar?.()
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      } finally {
        setOcupado(false)
      }
    })

  return (
    <div className="com-comentar">
      <Cara autor={props.yo} />
      <div
        className={`com-comentar-caja${encima ? ' soltando' : ''}`}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          e.stopPropagation()
          setEncima(true)
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setEncima(false)}
        onDrop={(e) => {
          setEncima(false)
          if (!e.dataTransfer.files.length) return
          e.preventDefault()
          e.stopPropagation()
          void subir([...e.dataTransfer.files])
        }}
      >
        <textarea
          ref={ref}
          rows={1}
          value={texto}
          placeholder={props.placeholder}
          maxLength={5000}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) (e.preventDefault(), mandar())
            if (e.key === 'Escape' && props.onCancelar) (e.stopPropagation(), props.onCancelar())
          }}
          onPaste={(e) => {
            const archivos = [...e.clipboardData.files]
            if (!archivos.some((f) => f.type.startsWith('image/'))) return
            e.preventDefault()
            void subir(archivos)
          }}
        />
        <button
          className="com-adjuntar"
          title={`Agregar imágenes (también puedes pegarlas o soltarlas), hasta ${FOTOS_COMENTARIO}`}
          disabled={fotos.length + subiendo >= FOTOS_COMENTARIO}
          onClick={() => elegir.current?.click()}
        >
          <Icono de="imagen" />
        </button>
        <input
          ref={elegir}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            void subir([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
        <button className="com-enviar" disabled={vacio || subiendo > 0 || ocupado} title={subiendo ? 'Espera a que termine de subir' : 'Comentar (Enter)'} onClick={mandar}>
          <Icono de="flechaArriba" />
        </button>
      </div>
      {(fotos.length > 0 || subiendo > 0) && (
        <div className="esc-fotos com-comentar-fotos">
          {fotos.map((a) => (
            <div key={a.llave} className="esc-miniatura">
              <img src={a.url} alt="" title="Ver en grande" onClick={() => setAmpliada(a.url)} />
              <button title="Quitar" onClick={() => setFotos((l) => l.filter((x) => x !== a))}>
                ×
              </button>
            </div>
          ))}
          {Array.from({ length: subiendo }, (_, i) => (
            <div key={`subiendo-${i}`} className="esc-miniatura subiendo" title="Subiendo…" />
          ))}
        </div>
      )}
      {error && <div className="com-comentar-error">{error}</div>}
      {ampliada && <Ampliada src={ampliada} onCerrar={() => setAmpliada(null)} />}
    </div>
  )
}

const MOTIVOS = ['Es spam o publicidad', 'Es ofensivo o agresivo', 'No tiene que ver con Sloth', 'Otro']

function Reportar({ que, onListo, onCerrar }: { que: 'publicación' | 'comentario'; onListo(motivo: string): Promise<void>; onCerrar(): void }) {
  const [motivo, setMotivo] = useState('')
  const [detalle, setDetalle] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [listo, setListo] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopImmediatePropagation(), onCerrar())
    addEventListener('keydown', tecla, true)
    return () => removeEventListener('keydown', tecla, true)
  })
  const falta = !motivo || (motivo === 'Otro' && !detalle.trim())

  async function mandar() {
    if (falta || ocupado) return
    setOcupado(true)
    setError('')
    try {
      await onListo(motivo === 'Otro' ? detalle.trim() : `${motivo}${detalle.trim() ? `: ${detalle.trim()}` : ''}`)
      setListo(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="com-velo" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div className="com-caja" role="dialog" aria-modal="true" aria-labelledby="com-reportar-titulo">
        {listo ? (
          <>
            <h2 id="com-reportar-titulo">Gracias</h2>
            <p>El creador de Sloth lo va a revisar. Si más personas lo reportan, deja de verse mientras tanto.</p>
            <div className="com-caja-pie">
              <button className="esc-listo" autoFocus onClick={onCerrar}>
                Listo
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 id="com-reportar-titulo">Reportar {que === 'publicación' ? 'esta publicación' : 'este comentario'}</h2>
            <p>¿Qué tiene? Solo lo ve el creador de Sloth.</p>
            <div className="com-motivos" role="radiogroup">
              {MOTIVOS.map((m) => (
                <button key={m} role="radio" aria-checked={motivo === m} className={motivo === m ? 'on' : ''} onClick={() => setMotivo(m)}>
                  <span className="com-motivo-marca" />
                  {m}
                </button>
              ))}
            </div>
            <textarea
              className="com-perfil-nombre com-detalle"
              rows={2}
              maxLength={250}
              value={detalle}
              placeholder={motivo === 'Otro' ? 'Cuéntanos qué pasa' : 'Algo más (si quieres)'}
              onChange={(e) => setDetalle(e.target.value)}
            />
            {error && <p className="bad small">{error}</p>}
            <div className="com-caja-pie">
              <button className="esc-cancelar" onClick={onCerrar}>
                Cancelar
              </button>
              <button className="esc-listo" disabled={falta || ocupado} onClick={() => void mandar()}>
                Reportar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
