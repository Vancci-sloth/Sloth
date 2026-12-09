import { useEffect, useRef, useState } from 'react'
import type { Requisito } from '../../shared/types'
import { api } from './api'
import { CampoAscii } from './CampoAscii'
import { RevisadosEnNotificaciones, useCuantosRevisados } from './EstiloRevisado'
import { Icono } from './Iconos'
import { Logo } from './Logos'
import { Fallo, Grupo } from './OpcionesBase'

/**
 * Lo que las skills necesitan fuera de La Fábrica (FFmpeg, Python…), y el botón que baja lo que falta. Con `skill`, solo lo
 * que pide esa skill; sin ella (Opciones), todo.
 */
export function useRequisitos(fresco = false, skill?: string, esperar = false) {
  const [lista, setLista] = useState<Requisito[] | null>(null)
  const [error, setError] = useState('')
  const consultaInicial = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // Con todo listo, el servidor no vuelve a mirar; `fresco` (Opciones) se lo pide.
  function leer(fresco = false) {
    clearTimeout(consultaInicial.current)
    const q = new URLSearchParams()
    if (skill) q.set('skill', skill)
    if (fresco) q.set('fresco', '')
    return api<Requisito[]>(`/api/requisitos?${q}`).then((datos) => {
      setLista(datos)
      setError('')
    }, (e) => setError(e.message))
  }
  useEffect(() => {
    if (!esperar) {
      void leer(fresco)
      return
    }
    // La campana se monta al abrir la ventana. Sus comprobaciones lanzan Python y FFmpeg.
    consultaInicial.current = setTimeout(() => void leer(fresco), 5000)
    return () => clearTimeout(consultaInicial.current)
  }, [skill, fresco, esperar])

  // Mientras se instala, se mira cada tres segundos cómo va.
  const trabajando = !!lista?.some((r) => r.estado)
  useEffect(() => {
    if (!trabajando) return
    const id = setInterval(() => leer(), 3000)
    return () => clearInterval(id)
  }, [trabajando])

  function bajar(ids?: string[]) {
    setError('')
    api<Requisito[]>('/api/requisitos/instalar', { ids, skill }).then(setLista, (e) => setError(e.message))
  }

  return { lista, error, trabajando, bajar, leer }
}

type UsoRequisitos = ReturnType<typeof useRequisitos>

/** La bienvenida marca este paso cuando todas las herramientas necesarias están listas. */
export function Requisitos({ onListo }: { onListo?(listo?: boolean): void }) {
  const req = useRequisitos()
  const { lista } = req
  const listo = lista ? !lista.some((r) => !r.listo && !r.opcional) : undefined
  useEffect(() => onListo?.(listo), [listo])
  return <RequisitosPendientes req={req} />
}

export function Notificaciones({ skill }: { skill?: string }) {
  const req = useRequisitos(false, skill, true)
  const { lista, error, leer } = req
  const pendientes = lista?.filter((r) => (!r.listo && !r.opcional && r.instalable) || r.estado || r.error) ?? []
  const hayDescargas = pendientes.some((r) => !r.listo && r.instalable && !r.estado)
  const bandeja = useRef<HTMLDivElement>(null)
  const [aviso, setAviso] = useState(false)
  // Los estilos tuyos que la revisión no aprobó también son una notificación (`EstiloRevisado.tsx`).
  const revisados = useCuantosRevisados()

  useEffect(() => {
    if (!hayDescargas || sessionStorage.getItem('aviso-requisitos')) return
    sessionStorage.setItem('aviso-requisitos', '1')
    setAviso(true)
  }, [hayDescargas])

  useEffect(() => {
    if (!aviso) return
    const id = setTimeout(() => setAviso(false), 7000)
    return () => clearTimeout(id)
  }, [aviso])

  function abrir() {
    setAviso(false)
    if (!bandeja.current?.matches(':popover-open')) void leer()
  }

  return <>
    <button className="notificaciones-boton" title="Notificaciones" aria-label={pendientes.length || revisados ? 'Notificaciones pendientes' : 'Notificaciones'}
      popoverTarget="notificaciones" onClick={abrir}>
      <Icono de="campana" />
      {(pendientes.length > 0 || revisados > 0) && <span aria-hidden="true" />}
    </button>
    <div className="notificaciones-bandeja" id="notificaciones" popover="auto" ref={bandeja} role="region" aria-label="Notificaciones">
      <header>
        <strong>Notificaciones</strong>
        <button title="Cerrar notificaciones" aria-label="Cerrar notificaciones" popoverTarget="notificaciones" popoverTargetAction="hide"><Icono de="cerrar" /></button>
      </header>
      <RevisadosEnNotificaciones alIr={() => bandeja.current?.hidePopover()} />
      {pendientes.length > 0 || error ? <RequisitosPendientes req={req} /> : !revisados && <div className="notificaciones-vacias superficie-ascii">
        {lista && <CampoAscii variante="orbita" />}
        <p>{lista ? 'Estás al día.' : 'Consultando notificaciones…'}</p>
      </div>}
    </div>
    {aviso && hayDescargas && (
      <div className="notificaciones-aviso">
        <Icono de="campana" />
        <span role="status">Faltan herramientas de video</span>
        <button onClick={() => {
          abrir()
          bandeja.current?.showPopover()
        }}>Ver</button>
        <button title="Ocultar aviso" aria-label="Ocultar aviso" onClick={() => setAviso(false)}><Icono de="cerrar" /></button>
      </div>
    )}
  </>
}

function RequisitosPendientes({ req }: { req: UsoRequisitos }) {
  const { lista, error, trabajando, bajar } = req
  const bajables = lista?.filter((r) => !r.listo && r.instalable && !r.estado) ?? []
  if (!error && !trabajando && !bajables.length && !lista?.some((r) => r.error)) return null
  return (
    <section className="panel">
      <div className="item">
        <div className="fila">
          <div className="fila-nombre">
            <strong>{trabajando ? 'Instalando herramientas de video' : bajables.length ? 'Faltan herramientas de video' : 'Revisar herramientas de video'}</strong>
            <span>Se usan para armar, transcribir y revisar videos.</span>
          </div>
          {bajables.length > 0 && (
            <button className="primary" onClick={() => bajar()}>
              Descargar todo lo que falta
            </button>
          )}
        </div>
        <Fallo error={error} />
      </div>
      {lista
        ?.filter((r) => (!r.listo && !r.opcional) || r.estado || r.error)
        .map((r) => (
          <RequisitoFila key={r.id} r={r} />
        ))}
    </section>
  )
}

/**
 * Las herramientas de los estilos de video. Con todo listo se pliegan en una fila con sus logos y sus versiones; se abren
 * con un clic, y solas en cuanto falta algo.
 */
export function Herramientas({ req }: { req: UsoRequisitos }) {
  const [abierta, setAbierta] = useState(false)
  const lista = req.lista ?? []
  const bajables = lista.filter((r) => !r.listo && r.instalable && !r.estado)
  const todoListo = !!req.lista && lista.every((r) => (r.listo || r.opcional) && !r.error && !r.estado)
  const plegada = todoListo && !abierta
  return (
    <Grupo
      titulo="Herramientas de video"
      extra={
        bajables.length > 1 ? (
          <button className="boton" onClick={() => req.bajar()}>
            Descargar todo lo que falta
          </button>
        ) : (
          todoListo &&
          abierta && (
            <button className="resumen on" onClick={() => setAbierta(false)}>
              Plegar
            </button>
          )
        )
      }
    >
      {!req.lista ? (
        <div className="item fila muted small">{req.error || 'Mirando…'}</div>
      ) : plegada ? (
        <div className="item">
          <button className="fila fila-boton" onClick={() => setAbierta(true)}>
            <span className="logos">
              {lista.map((r) => (
                <Logo key={r.id} de={r.id} nombre={r.nombre} chico />
              ))}
            </span>
            <span className="fila-nombre">
              <strong>Todo listo</strong>
              <span className="una-linea">{lista.map((r) => (r.detalle ? `${r.nombre} ${r.detalle}` : r.nombre)).join(' · ')}</span>
            </span>
            <span className="resumen">Ver</span>
          </button>
        </div>
      ) : (
        lista.map((r) => <RequisitoFila key={r.id} r={r} onBajar={() => req.bajar([r.id])} />)
      )}
      {req.lista && <Fallo error={req.error} />}
    </Grupo>
  )
}

/** Una herramienta: para qué sirve, su versión si está, y si no, cómo conseguirla. Sin `onBajar` no lleva botón. */
function RequisitoFila({ r, onBajar }: { r: Requisito; onBajar?(): void }) {
  const detalleLargo = !!onBajar && !r.listo && !r.estado && (r.detalle?.length ?? 0) > 30
  return (
    <div className="item">
      <div className="fila requisito-fila">
        <Logo de={r.id} nombre={r.nombre} />
        <div className="fila-nombre" title={r.para}>
          <strong>{r.nombre}</strong>
          <span>{r.para}</span>
          {detalleLargo && <span className="falta">{r.detalle}</span>}
          {!r.listo && r.aMano && <span>{r.aMano}</span>}
        </div>
        {onBajar ? <div className="requisito-acciones">
          <EstadoRequisito r={r} resumido={detalleLargo} />
          {r.instalable && !r.listo && !r.estado && <button className="primary" onClick={onBajar}>Descargar</button>}
        </div> : <EstadoRequisito r={r} />}
      </div>
      <Fallo error={r.error} className="requisito-error" />
    </div>
  )
}

function EstadoRequisito({ r, resumido }: { r: Requisito; resumido?: boolean }) {
  if (r.estado) return <span className="estado moviendo" role="status">{r.estado === 'instalando' ? (r.detalle ? `${r.detalle}…` : 'Preparando la instalación…') : 'En espera'}</span>
  if (r.listo) return <span className="estado">{r.detalle ?? 'Listo'}</span>
  if (r.opcional) return <span className="estado apagado">Opcional</span>
  return <span className="estado falta">{resumido ? 'Falta' : r.detalle ?? 'Falta'}</span>
}
