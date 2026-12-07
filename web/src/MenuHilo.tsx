import { memo, type MouseEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import type { AvanceCorto, Card, SessionMeta } from '../../shared/types'
import { VENTA } from '../../shared/venta'
import { ActualizarSloth } from './Actualizar'
import { api } from './api'
import { TituloDeFila, vistaDeVideo, type Vista } from './Barra'
import { Icon } from './Composer'
import { Confirm } from './Confirm'
import { threadRef } from './etiquetas'
import { VersionYApoyo } from './Licencia'
import { AvisoPiloto } from './Piloto'
import { aProyecto, ElegirProyecto } from './Proyectos'
import { AvisoRedes } from './Redes'
import { Renombrar } from './Renombrar'

export type AccionesFila = {
  clic(s: SessionMeta, e: MouseEvent): void
  doble(s: SessionMeta, e: MouseEvent): void
  menu(s: SessionMeta, e: MouseEvent): void
  renombrado(): void
}

/**
 * Un hilo en la barra lateral. Memorizada: lo que cambia en la app (escribir en el compositor, que otro hilo avance) no
 * vuelve a dibujar las otras doscientas. `marcada`: si se está seleccionando, si este va marcado.
 */
export const FilaHilo = memo(function FilaHilo({ s, icono, activa, marcada, plegada, avance, terminada, renombrando, acciones }: { s: SessionMeta; icono: string; activa: boolean; marcada?: boolean; plegada: boolean; avance?: AvanceCorto; terminada: boolean; renombrando: boolean; acciones: AccionesFila }) {
  if (renombrando)
    return (
      <div className="session-row renombrando">
        <span className="session-icon"><Icon icon={icono} /></span>
        <Renombrar session={s} onListo={acciones.renombrado} />
      </div>
    )
  const vista = vistaDeVideo(s, avance)
  return (
    <button
      className={`session-row ${activa ? 'active' : ''} ${s.archived ? 'archived' : ''} ${marcada ? 'selected' : ''}`}
      title={plegada ? [s.title, vista?.title].filter(Boolean).join('\n') : undefined}
      onClick={(e) => acciones.clic(s, e)}
      onDoubleClick={(e) => acciones.doble(s, e)}
      onContextMenu={(e) => {
        e.preventDefault()
        acciones.menu(s, e)
      }}
    >
      {marcada !== undefined && <span className="check">{marcada ? '✓' : ''}</span>}
      <span className="session-icon"><Icon icon={icono} /></span>
      <TituloDeFila titulo={s.title} vista={vista} />
      {s.pendiente && <span className="draft-tag">{s.lote?.pausa ? 'En pausa' : 'En espera'}</span>}
      {(s.running || !!s.background?.length) && <span className="dot running" title={s.running ? 'Trabajando' : `En segundo plano: ${s.background!.join(', ')}`} />}
      {terminada && <span className="dot done" title="Terminó su turno; aún no lo has abierto" />}
    </button>
  )
})

/**
 * El clic derecho sobre un hilo. «Copiar referencia» copia la ruta de su historial: pegada en otro hilo, el agente la
 * lee y tiene el contexto, trabaje donde trabaje. «Renombrar» lo renombra en su fila, como el doble clic.
 */
export function SessionMenu({ session, x, y, app, proyectos, onClose, onSelect, onDeleted, onRename }: { session: SessionMeta; x: number; y: number; app: string; proyectos: string[]; onClose(): void; onSelect(): void; onDeleted(id: string): void; onRename(): void }) {
  const [error, setError] = useState('')
  const [borrar, setBorrar] = useState(false)
  const [aCarpeta, setACarpeta] = useState(false)
  const busy = session.running || !!session.background?.length

  useEffect(() => {
    if (borrar) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    addEventListener('keydown', onKey)
    addEventListener('blur', onClose)
    return () => {
      removeEventListener('keydown', onKey)
      removeEventListener('blur', onClose)
    }
  }, [onClose, borrar])

  async function run(action: () => Promise<unknown>) {
    try {
      await action()
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  if (borrar)
    return <BorrarChats hilos={[session]} ocupados={0} onClose={onClose} onDeleted={() => onDeleted(session.id)} />

  return (
    <div className="menu-backdrop" onClick={onClose} onContextMenu={(e) => (e.preventDefault(), onClose())}>
      <div className="menu" style={{ left: Math.min(x, innerWidth - 230), top: Math.max(8, Math.min(y, innerHeight - (aCarpeta ? 110 + 34 * proyectos.length : 220))) }} onClick={(e) => e.stopPropagation()}>
        {aCarpeta ? (
          <ElegirProyecto proyectos={proyectos} actual={session.proyecto} onElegir={(p) => run(() => aProyecto([session.id], p))} />
        ) : (
          <>
            <button title="Para dárselo como contexto a otro hilo" onClick={() => run(() => navigator.clipboard.writeText(threadRef(session.title, session.id, app)))}>
              Copiar referencia
            </button>
            <button title="También con doble clic en el hilo" onClick={() => run(async () => onRename())}>
              Renombrar
            </button>
            <button title="Lo junta en una carpeta de la barra lateral" onClick={() => setACarpeta(true)}>
              {session.proyecto ? 'Mover a otro proyecto' : 'Mover a un proyecto'}
            </button>
            <button title="Para archivar o eliminar varios a la vez (también con Ctrl+clic)" onClick={() => run(async () => onSelect())}>
              Seleccionar
            </button>
            <button onClick={() => run(() => api(`/api/sessions/${session.id}/archive`, { archived: !session.archived }))}>{session.archived ? 'Desarchivar' : 'Archivar'}</button>
            <button className="danger" disabled={busy} title={busy ? 'El agente sigue trabajando en este hilo' : undefined} onClick={() => setBorrar(true)}>
              Eliminar
            </button>
          </>
        )}
        {error && <div className="bad small menu-error">{error}</div>}
      </div>
    </div>
  )
}

/**
 * La barra de los hilos seleccionados: copiar sus referencias, archivarlos o eliminarlos de una vez. Archivar los desarchiva si ya lo estaban
 * todos. Los que siguen trabajando no se eliminan.
 */
export function SelectBar({ picked, y, app, proyectos, onClose, onDeleted }: { picked: SessionMeta[]; y: number; app: string; proyectos: string[]; onClose(): void; onDeleted(ids: string[]): void }) {
  const [asking, setAsking] = useState(false)
  const [aCarpeta, setACarpeta] = useState(false)
  const mismo = new Set(picked.map((s) => s.proyecto)).size === 1 ? picked[0]?.proyecto : undefined
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const allArchived = picked.length > 0 && picked.every((s) => s.archived)
  const free = picked.filter((s) => !s.running && !s.background?.length)
  const busy = picked.length - free.length

  useEffect(() => {
    if (asking) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (aCarpeta ? setACarpeta(false) : onClose())
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [asking, aCarpeta, onClose])

  async function aCarpetaDe(proyecto: string) {
    try {
      await aProyecto(picked.map((s) => s.id), proyecto)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  async function archive() {
    try {
      await Promise.all(picked.map((s) => api(`/api/sessions/${s.id}/archive`, { archived: !allArchived })))
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  async function copyRefs() {
    try {
      await navigator.clipboard.writeText(picked.map((s) => threadRef(s.title, s.id, app)).join('\n'))
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="select-bar" style={{ top: Math.min(Math.max(y, 80), innerHeight - 32) }}>
      {error && <span className="bad small select-error">{error}</span>}
      <div className="select-pill">
        <span className="select-count" title="Clic para marcar · Mayús+clic para un tramo">
          {picked.length}
        </span>
        <button disabled={!picked.length} title="Para dárselos como contexto a otro hilo" onClick={copyRefs}>
          {copied ? 'Copiado' : 'Copiar referencias'}
        </button>
        <button disabled={!picked.length} onClick={archive}>
          {allArchived ? 'Desarchivar' : 'Archivar'}
        </button>
        <button disabled={!picked.length} aria-expanded={aCarpeta} title="Los junta en una carpeta de la barra lateral" onClick={() => setACarpeta(!aCarpeta)}>
          A un proyecto
        </button>
        <button className="danger" disabled={!free.length} onClick={() => setAsking(true)}>
          Eliminar
        </button>
        <button className="select-close" title="Dejar de seleccionar (Esc)" onClick={onClose}>
          ✕
        </button>
      </div>
      {aCarpeta && (
        <div className="menu select-proyecto">
          <ElegirProyecto proyectos={proyectos} actual={mismo} onElegir={aCarpetaDe} />
        </div>
      )}
      {asking && (
        <BorrarChats
          hilos={free}
          ocupados={busy}
          onClose={() => setAsking(false)}
          onDeleted={(ids) => {
            onDeleted(ids)
            onClose()
          }}
        />
      )}
    </div>
  )
}

/**
 * Eliminar uno o varios hilos, desde su menú o desde la selección de la barra lateral. Si alguno tiene archivos propios (la
 * carpeta de su video, sus imágenes), un segundo botón los borra también (`server/borrar-hilo.ts`).
 */
export function BorrarChats({ hilos, ocupados, onClose, onDeleted }: { hilos: SessionMeta[]; ocupados: number; onClose(): void; onDeleted(ids: string[]): void }) {
  const clave = hilos.map((h) => (h.imagenEstudio || h.carpeta || h.lote || h.carpetasGeneradas?.length ? h.id : '')).join(',')
  const [plan, setPlan] = useState<{ clave: string; tipos: ('video' | 'imagen' | null)[]; error?: string }>()
  useEffect(() => {
    let vigente = true
    if (clave)
      Promise.all(clave.split(',').map((id) => (id ? api<{ tipo: 'video' | 'imagen' | null }>(`/api/sessions/${id}/borrado`) : { tipo: null }))).then(
        (r) => vigente && setPlan({ clave, tipos: r.map((x) => x.tipo) }),
        (e: Error) => vigente && setPlan({ clave, tipos: [], error: e.message })
      )
    return () => {
      vigente = false
    }
  }, [clave])
  const actual = plan?.clave === clave ? plan : undefined
  const videos = !!actual?.tipos.includes('video')
  const imagenes = !!actual?.tipos.includes('imagen')
  const archivos = videos && imagenes ? 'sus videos e imágenes' : videos ? 'sus videos' : 'sus imágenes'
  const varios = hilos.length > 1

  async function borrar(conArchivos: boolean) {
    const ids: string[] = []
    const errores: string[] = []
    for (const [i, h] of hilos.entries()) {
      try {
        const { aviso } = await api<{ aviso?: string }>(`/api/sessions/${h.id}/${conArchivos && actual?.tipos[i] ? 'borrado' : 'delete'}`, {})
        ids.push(h.id)
        if (aviso) errores.push(aviso)
      } catch (e) {
        errores.push(e instanceof Error ? e.message : String(e))
      }
    }
    if (ids.length) onDeleted(ids)
    if (errores.length) throw new Error([...new Set(errores)].join(' '))
  }

  return (
    <Confirm
      title={varios ? `¿Eliminar ${hilos.length} hilos?` : `¿Eliminar «${hilos[0]?.title}»?`}
      action={videos || imagenes ? (varios ? 'Eliminar solo los hilos' : 'Eliminar solo el hilo') : 'Eliminar'}
      danger
      onClose={onClose}
      onConfirm={() => borrar(false)}
      otraAccion={videos || imagenes ? { etiqueta: `Eliminar también ${archivos}`, ejecutar: () => borrar(true) } : undefined}
    >
      Se borra su historial y no se puede deshacer.{ocupados > 0 && ` ${ocupados === 1 ? 'Uno sigue trabajando y se queda' : `${ocupados} siguen trabajando y se quedan`}.`}
      {actual?.error && <p className="bad">{actual.error}</p>}
      {(videos || imagenes) && <p>Con «Eliminar también», se borran {archivos} y sus archivos de trabajo. Lo que comparte con otro hilo se queda.</p>}
    </Confirm>
  )
}

/** Un botón que le pide algo al servidor y muestra su error a un lado si falla. */
export function Pedir({ ruta, title, children }: { ruta: string; title?: string; children: ReactNode }) {
  const [error, setError] = useState('')
  return (
    <>
      <button className="ghost small" title={title} onClick={() => (setError(''), api(ruta, {}).catch((e) => setError(e instanceof Error ? e.message : String(e))))}>
        {children}
      </button>
      {error && <span className="bad small">{error}</span>}
    </>
  )
}

/** Los videos de un lote en la barra lateral: una fila con la card y cuántos van, que se abre en los hilos de cada uno. */
export function LoteFila({ videos, card, abierto, onToggle, fila, vista }: { videos: SessionMeta[]; card?: Card; abierto: boolean; onToggle(): void; fila(s: SessionMeta): ReactNode; vista?: Vista }) {
  const trabajan = videos.filter((s) => s.running || !!s.background?.length).length
  const esperan = videos.filter((s) => s.pendiente).length
  const listos = videos.length - trabajan - esperan
  const pausa = videos.find((s) => s.lote?.pausa)?.lote
  const nombre = `Lote de ${videos.length} · ${card?.title}`
  return (
    <div className="lote">
      <button className={`session-row lote-row ${abierto ? 'abierto' : ''}`} onClick={(e) => e.detail < 2 && onToggle()} title={`${nombre}: ${listos} terminaron o esperan tu respuesta · ${trabajan} trabajando · ${esperan} en espera`}>
        <span className="session-icon"><Icon icon={card?.icon ?? '•'} /></span>
        <TituloDeFila titulo={nombre} vista={vista} />
        {trabajan > 0 && <span className="dot running" />}
        <span className="lote-cuenta">{listos < videos.length ? `${listos}/${videos.length}` : videos.length}</span>
      </button>
      {pausa && (
        <div className="lote-pausa small" title={pausa.pausa}>
          <span className="bad">En pausa</span>
          <Pedir ruta={`/api/lotes/${pausa.id}/seguir`}>Seguir</Pedir>
        </div>
      )}
      {abierto && <div className="lote-videos">{videos.map(fila)}</div>}
    </div>
  )
}

/** `Hoy`, `Ayer`, `Esta semana` o `Antes`: la sección de la barra lateral donde cae un hilo. */
export function cuando(t: number) {
  const hoy = new Date().setHours(0, 0, 0, 0)
  const dia = 86400000
  return t >= hoy ? 'Hoy' : t >= hoy - dia ? 'Ayer' : t >= hoy - 6 * dia ? 'Esta semana' : 'Antes'
}

/**
 * Abajo de la barra lateral: Opciones y Reiniciar backend, que aplica los cambios del servidor. Mientras el servidor
 * vuelve, el botón dice que se está reconectando.
 */
export function Pie({ running, connected, enOpciones, fallo, plegada, onOpciones }: { running: boolean; connected: boolean; enOpciones: boolean; fallo: string; plegada: boolean; onOpciones(): void }) {
  const [error, setError] = useState('')
  const yaConecto = useRef(false)
  if (connected) yaConecto.current = true
  return (
    <div className="pie">
      <AvisoRedes connected={connected} />
      <AvisoPiloto connected={connected} />
      <button className={enOpciones ? 'on' : ''} aria-current={enOpciones ? 'page' : undefined} title={plegada ? 'Opciones' : undefined} onClick={onOpciones}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
          <circle cx="15" cy="7" r="2" />
          <circle cx="9" cy="17" r="2" />
        </svg>
        Opciones
      </button>
      {VENTA ? (
        <>
          <ActualizarSloth />
          {!connected && yaConecto.current && <span className="muted small pie-nota">Reconectando…</span>}
        </>
      ) : (
        <button
          className={connected ? '' : 'reconectando'}
          disabled={running || !connected}
          title={running ? 'Espera a que ningún agente esté trabajando' : 'Aplica los cambios del servidor (la interfaz se actualiza sola)'}
          onClick={() => api('/api/restart', {}).catch((e) => setError(e.message))}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 12a8 8 0 1 1-2.34-5.66L20 8.5" />
            <path d="M20 4v4.5h-4.5" />
          </svg>
          {connected ? 'Reiniciar backend' : 'Reconectando…'}
        </button>
      )}
      {(error || fallo) && (
        <span className="bad small" title={plegada ? error || fallo : undefined}>
          {error || fallo}
        </span>
      )}
      <VersionYApoyo corta className="muted small pie-nota" />
    </div>
  )
}
