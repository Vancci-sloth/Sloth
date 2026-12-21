import { BotonMedios } from './Medios'
import { memo, type ReactNode, useCallback, useMemo, useState } from 'react'
import { rutaEditorImagen } from '../../shared/estilos-imagen'
import { CANAL_CARD, IDEAS_CARD } from '../../shared/ideas'
import { MODELO3D_CARD, rutaEditor3D } from '../../shared/modelos3d'
import { NOMBRE_AGENTE, PROVEEDORES, proveedorDe } from '../../shared/providers'
import type { Card, Model, SessionMeta } from '../../shared/types'
import { api } from './api'
import { Composer, Icon, type Draft } from './Composer'
import { esDeEstudio, Estudio } from './Estudio'
import { pedirMejora } from './etiquetas'
import { eventos, useFallo, useResumen } from './eventos'
import { elegidoAMano } from './HiloNuevo'
import { compact, duration } from './items'
import { MarcaAgente } from './Logos'
import { Pedir } from './MenuHilo'
import { conOpenCode, conPrimero } from './Modelos'
import { BotonNavegador, PanelNavegador, useNavegadorAbierto } from './Navegador'
import { rutaRedes } from './redes-ruta'
import { conReferencia, ReferenciaVideo } from './Referencia'
import { NombreDelHilo } from './Renombrar'
import { SinApoyo } from './SinApoyo'
import { Timeline } from './Timeline'

const SIN_TAREAS: string[] = []

/** Lo escrito en un hilo sin mandar: sobrevive a cambiar de hilo y a recargar. Se borra al mandarlo o al borrar el hilo. */
export const respuesta = (id: string) => `respuesta:${id}`

function leerRespuesta(id: string): Draft | undefined {
  try {
    return JSON.parse(localStorage.getItem(respuesta(id)) ?? 'null') ?? undefined
  } catch {
    return undefined
  }
}

function guardarRespuesta(id: string, d: Draft) {
  if (d.text.trim() || d.images.length) localStorage.setItem(respuesta(id), JSON.stringify(d))
  else localStorage.removeItem(respuesta(id))
}

/**
 * Un hilo abierto. No lee sus eventos: los lee el chat (y el estudio), que es lo único que cambia con cada trozo del
 * agente. Aquí solo llega su resumen (`useResumen`), que cambia al acabar un turno o al medir el contexto.
 */
export const SessionView = memo(function SessionView({ id, session, card, models }: { id: string; session?: SessionMeta; card?: Card; models: Model[] }) {
  const [abierto, setAbierto] = useState<{ sesion: string; id: string } | null>(null)
  const onSubagente = useCallback((sub: string | null) => setAbierto(sub ? { sesion: id, id: sub } : null), [id])
  const fallo = useFallo(id)
  const totals = useResumen(id)
  const pendiente = !!session?.pendiente
  const deImagen = !!session?.imagenEstudio
  const onResponder = useMemo(() => (pendiente || deImagen ? undefined : (text: string, images?: string[]) => api(`/api/sessions/${id}/send`, { text, images })), [id, pendiente, deImagen])
  const actual = proveedorDe(session?.model ?? '')
  const relevos = useMemo(() => PROVEEDORES.filter((p) => p !== actual).flatMap((p) => (p === 'opencode' ? conOpenCode(models) : conPrimero(models, p))?.principal ?? []), [models, actual])
  const navegador = useNavegadorAbierto(id)
  if (!session) return <div className="empty">{fallo ? `No se pudo abrir este hilo: ${fallo}` : 'Cargando…'}</div>
  const subagente = abierto?.sesion === session.id ? abierto.id : undefined
  const trabaja = session.running || !!session.background?.length
  const head = (extra?: ReactNode) => (
    <header className="session-head">
      <span className="session-icon"><Icon icon={deImagen ? 'imagen' : (card?.icon ?? '•')} /></span>
      <NombreDelHilo key={session.id} session={session} />
      <span className="spacer" />
      {totals.ms > 0 && <span className="muted small">{duration(totals.ms)}</span>}
      {(totals.cost > 0 || totals.sinCosto > 0) && (
        <span className="muted small" title={totals.sinCosto ? `Sin contar ${totals.sinCosto === 1 ? 'un turno' : `${totals.sinCosto} turnos`} sin costo: se cortaron antes de saberlo, fueron el primero tras retomar el hilo o su modelo de Codex no tenía precio` : undefined}>
          {totals.sinCosto ? '≥ ' : ''}${totals.cost.toFixed(2)}
        </span>
      )}
      {totals.flowCreditos > 0 && (
        <span className="muted small" title={`${totals.flowVideos} ${totals.flowVideos === 1 ? 'video' : 'videos'} de Google Flow en este chat`}>
          {totals.flowCreditos} créditos de Flow
        </span>
      )}
      {totals.read > 0 && <span className="muted small">{compact(totals.read)} tokens leídos</span>}
      {totals.out > 0 && <span className="muted small">{compact(totals.out)} tokens escritos</span>}
      <button className="pedir-mejora solo" title={`Pedir una mejora: ¿algo no salió como esperabas? ${NOMBRE_AGENTE[proveedorDe(session.model)]} te ayuda a decirlo`} aria-label="Pedir una mejora" onClick={() => pedirMejora({ hilo: session.id })}>
        <MarcaAgente de={proveedorDe(session.model)} />
      </button>
      <BotonMedios hilo={id} agente={deImagen ? undefined : models.find((m) => m.id === session.model)?.label ?? session.model} />
      {extra}
      {session.modelo3d && <a className="boton small" href={rutaEditor3D(session.modelo3d.editando ?? session.modelo3d.resultado)}>Editor 3D</a>}
      {!deImagen && !session.modelo3d && card?.id !== MODELO3D_CARD.id && <BotonNavegador hilo={session.id} trabajando={trabaja} />}
    </header>
  )
  const chat = () => (
    <>
      <Timeline
        key={`timeline:${session.id}`}
        running={session.running}
        background={session.background ?? SIN_TAREAS}
        sessionId={session.id}
        proveedor={proveedorDe(session.model)}
        subagente={subagente}
        onSubagente={onSubagente}
        onResponder={onResponder}
        relevos={relevos}
      />
      <div className="session-composer" hidden={!!subagente}>
        {deImagen && session.imagenEstudio && (
          <p className="muted small historial-imagen-aviso">
            Este chat es de una imagen: <a href={rutaEditorImagen(session.imagenEstudio)}>ábrela en el editor</a> para pedirle otro cambio.
          </p>
        )}
        {session.pendiente && (
          <div className="queue">
            <div className="queued">
              <span className="muted small">{session.lote?.pausa ? 'Lote en pausa' : 'En espera'}</span>
              <span className="queued-text" title={session.lote?.pausa}>
                {session.lote?.pausa ?? (session.lote ? `Video ${session.lote.n} de ${session.lote.de}: empieza solo cuando haya sitio en la máquina.` : 'En la cola: empieza solo cuando acabe uno de los videos que trabajan.')}
              </span>
              {session.lote?.pausa && (
                <Pedir ruta={`/api/lotes/${session.lote.id}/seguir`} title="Los que esperan vuelven a arrancar cuando haya sitio">
                  Seguir con el lote
                </Pedir>
              )}
              <Pedir ruta={`/api/sessions/${session.id}/empezar`} title="Que este empiece ya, sin esperar su turno">
                Empezar ya
              </Pedir>
            </div>
          </div>
        )}
        {session.sigueA && !session.pendiente && (
          <div className="queue">
            <div className="queued">
              <span className="muted small">Límite de uso</span>
              <span className="queued-text">
                Sloth sigue sola a las {new Date(session.sigueA.a).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}, cuando se reinicia{session.sigueA.pausa ? ', y con ella su lote' : ''}.
              </span>
              <Pedir ruta={`/api/sessions/${session.id}/no-seguir`} title="Que no siga sola: sigues tú cuando quieras, con «Reintentar»">
                No seguir
              </Pedir>
            </div>
          </div>
        )}
        {esDeEstudio(card) && <ReferenciaVideo sessionId={session.id} />}
        {deImagen ? null : card?.bloqueada ? <SinApoyo titulo={card.title} /> : (
          <Composer
            key={`composer:${session.id}`}
            models={models}
            initial={{ model: session.model, effort: session.effort }}
            running={session.running}
            background={!!session.background?.length}
            lockModel={!!session.background?.length}
            context={totals.context}
            flow={{ videos: totals.flowVideos, creditos: totals.flowCreditos }}
            gasto={totals}
            onCompactar={() => api(`/api/sessions/${session.id}/compactar`, {})}
            placeholder="Responde, pide un cambio, pega una imagen o suelta un archivo…"
            draft={leerRespuesta(session.id)}
            onDraft={(d) => guardarRespuesta(session.id, d)}
            onChoice={(c) => api(`/api/sessions/${session.id}/model`, c).then(() => elegidoAMano(c))}
            onStop={() => api(`/api/sessions/${session.id}/stop`, {})}
            enviados={() => (eventos.lista(session.id) ?? []).flatMap((e) => (e.t === 'user' ? [e.text] : []))}
            onSend={(text, _choice, images) => api(`/api/sessions/${session.id}/send`, { text: conReferencia(session.id, text), images })}
          />
        )}
      </div>
    </>
  )
  if (esDeEstudio(card)) return <Estudio key={session.id} session={session} card={card!} head={head} chat={chat} />
  const canal = card?.id === IDEAS_CARD.id || card?.id === CANAL_CARD.id ? session.cwd.split(/[\\/]/).filter(Boolean).pop() : undefined
  return (
    <div className={deImagen ? 'session historial-imagen' : 'session'}>
      {head(
        canal && (
          <button className="ghost small" onClick={() => void (location.hash = rutaRedes('ideas', canal))}>
            Ver en Ideas
          </button>
        )
      )}
      <div className="session-cuerpo">
        <div className="session-chat">{chat()}</div>
        {navegador && !deImagen && <PanelNavegador hilo={session.id} trabajando={trabaja} />}
      </div>
    </div>
  )
})
