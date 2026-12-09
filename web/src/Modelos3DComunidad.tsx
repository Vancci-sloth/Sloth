import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Comunidad3D, Modelo3D, Modelo3DComunidad, PublicacionComunidad } from '../../shared/types'
import { api, ErrorApi } from './api'
import { buscar, indexar } from './buscar3d'
import { abrirModelos3D, abrirPublicacion } from './Comunidad'
import { compartirModelo, exportadorGlb } from './exportarGlb'
import { Icono } from './Iconos'
import { ApoyarParaInstalar } from './Tienda'

/** Los que se enseñan de una vez. */
const POR_TANDA = 24

/**
 * Los modelos 3D de la comunidad en «Modelos 3D» (`server/modelos3d-comunidad.ts`, ADR 0031). Debajo de tu biblioteca,
 * los que comparte la comunidad, con el mismo buscador y el mismo tipo elegido: «Instalar» uno, o «Instalar todos». Lo
 * instalado pasa a tu biblioteca (vive en la memoria de La Fábrica mientras apoyas) y tu agente lo usa como los tuyos. A
 * quien no apoya, «Instalar» le abre la invitación a apoyar; los que ya instaló vuelven solos en cuanto apoya.
 * `CompartirModelo` es el diálogo de «Compartir», en la ficha de uno tuyo, y `CompartirTodos`, el botón que comparte de
 * una vez los tuyos que aún no están. Los dos mandan el modelo para girarlo en su publicación (`exportarGlb.ts`).
 */
export function SeccionComunidad3D({ busca, tipo, tipoDe, version, onCambio }: { busca: string; tipo: string | null; tipoDe(m: Modelo3D): string; /** Cambia cuando la página quita uno: se vuelve a pedir. */ version: number; onCambio(): void }) {
  const [datos, setDatos] = useState<Comunidad3D | null>(null)
  /** La publicación que se está instalando, o `todos`. */
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [aviso, setAviso] = useState('')
  const [invitar, setInvitar] = useState<string | null>(null)
  const cargar = useCallback(
    () => api<Comunidad3D>('/api/modelos3d/comunidad').then(setDatos, (e: Error) => setDatos({ apoya: false, modelos: [], cerrados: 0, error: e.message })),
    []
  )
  useEffect(() => void cargar(), [cargar, version])
  const modelos = useMemo(() => datos?.modelos ?? [], [datos])
  const indices = useMemo(() => modelos.map(indexar), [modelos])
  // Buscando, el más parecido primero; si no, como llegan: lo más nuevo primero.
  const vistos = buscar(indices, busca)
    .filter((r) => !tipo || tipoDe(r.modelo) === tipo)
    .sort((a, b) => b.puntos - a.puntos)
    .map((r) => r.modelo as Modelo3DComunidad)
  const porInstalar = modelos.filter((m) => !m.instalado && !m.suyo && !m.porAprobar)
  // De `POR_TANDA` en `POR_TANDA`: cada foto es una petición al cobro, que en el plan gratis tiene tope al día.
  const [cuantos, setCuantos] = useState(POR_TANDA)
  useEffect(() => setCuantos(POR_TANDA), [busca, tipo])

  async function instalar(m?: Modelo3DComunidad) {
    const nombre = m?.nombre ?? 'los modelos 3D de la comunidad'
    if (datos && !datos.apoya) return setInvitar(nombre)
    setOcupado(m?.comunidad.publicacion ?? 'todos')
    setAviso('')
    try {
      const r = await api<{ instalados: string[]; saltados: { nombre: string; por: string }[] }>('/api/modelos3d/comunidad/instalar', m ? { publicacion: m.comunidad.publicacion } : { todos: true })
      const entraron = r.instalados.length === 1 ? `«${r.instalados[0]}» ya está en tu biblioteca.` : r.instalados.length ? `${r.instalados.length} modelos ya están en tu biblioteca.` : ''
      setAviso([entraron, ...r.saltados.map((s) => `«${s.nombre}»: ${s.por}`)].filter(Boolean).join(' '))
      await cargar()
      onCambio()
    } catch (e) {
      if (e instanceof ErrorApi && e.status === 402) setInvitar(nombre)
      else setAviso(e instanceof Error ? e.message : String(e))
    } finally {
      setOcupado(null)
    }
  }

  if (!datos) return null
  return (
    <section className="m3d-comunidad" aria-labelledby="m3d-comunidad">
      <div className="m3d-cabeza-titulo">
        <div>
          <h2 id="m3d-comunidad">De la comunidad</h2>
          <p>Modelos que comparten otras personas. Instálalos y tu agente los usa en tus videos, como los tuyos.</p>
        </div>
        {porInstalar.length > 1 && (
          <button className="m3d-boton" disabled={!!ocupado} title="Los que aún no tienes, de una vez" onClick={() => void instalar()}>
            <Icono de="descargar" />
            {ocupado === 'todos' ? 'Instalando…' : `Instalar todos (${porInstalar.length})`}
          </button>
        )}
      </div>
      {datos.error ? (
        <p className="m3d-comunidad-nota">{datos.error}</p>
      ) : (
        !datos.apoya && (
          <p className="m3d-comunidad-nota">
            <Icono de="candadoCerrado" />
            {datos.cerrados
              ? `${datos.cerrados === 1 ? 'Tu modelo de la comunidad se cerró' : `Tus ${datos.cerrados} modelos de la comunidad se cerraron`} al acabarse tu apoyo: vuelven a tu biblioteca en cuanto apoyes.`
              : 'Instalarlos es para quienes apoyan a La Fábrica.'}
          </p>
        )
      )}
      {aviso && (
        <p className="m3d-comunidad-nota" role="status">
          {aviso}
        </p>
      )}
      {!datos.error && !modelos.length ? (
        <p className="m3d-comunidad-nota">Aún nadie comparte un modelo. Comparte uno tuyo desde su ficha: «Compartir».</p>
      ) : (
        !datos.error &&
        !vistos.length && (
          <p className="m3d-comunidad-nota">
            Ninguno de la comunidad{tipo ? ` de ${tipo}` : ''}
            {busca.trim() ? ` con «${busca.trim()}»` : ''}.
          </p>
        )
      )}
      {vistos.length > 0 && (
        <div className="m3d-rejilla">
          {vistos.slice(0, cuantos).map((m) => (
            <article key={m.comunidad.publicacion} className="m3d-cartel m3d-cartel-comunidad">
              <span className="m3d-foco" />
              {m.vista ? (
                <img className="m3d-foto" src={m.vista} alt="" loading="lazy" decoding="async" draggable={false} />
              ) : (
                <span className="m3d-sin">
                  <Icono de="cubo" />
                </span>
              )}
              {!tipo && <span className="m3d-tipo">{tipoDe(m)}</span>}
              <span className="m3d-pie">
                <strong>{m.nombre}</strong>
                <span className="m3d-resumen">{m.resumen ?? m.descripcion}</span>
                <span className="m3d-autor">de {m.comunidad.autor.nombre || 'alguien'}</span>
                <span className="m3d-comunidad-acciones">
                  {m.suyo ? (
                    <span className="m3d-suave">{m.porAprobar ? 'Tuyo · en revisión' : 'Lo compartiste tú'}</span>
                  ) : m.porAprobar ? (
                    <span className="m3d-suave">Por aprobar</span>
                  ) : m.instalado ? (
                    <span className="m3d-instalado">
                      <Icono de="palomita" /> En tu biblioteca
                    </span>
                  ) : (
                    <button className="m3d-boton" disabled={!!ocupado} onClick={() => void instalar(m)}>
                      <Icono de="descargar" />
                      {ocupado === m.comunidad.publicacion ? 'Instalando…' : 'Instalar'}
                    </button>
                  )}
                  <button className="m3d-enlace" title="Su publicación en la comunidad: su vuelta entera y sus comentarios" onClick={() => abrirPublicacion(m.comunidad.publicacion)}>
                    Ver
                  </button>
                </span>
              </span>
            </article>
          ))}
        </div>
      )}
      {vistos.length > cuantos && (
        <button className="m3d-boton m3d-ver-mas" onClick={() => setCuantos((n) => n + POR_TANDA)}>
          Ver más ({vistos.length - cuantos})
        </button>
      )}
      {invitar && <ApoyarParaInstalar nombre={invitar} modelo onListo={() => (setInvitar(null), void cargar().then(onCambio))} onCerrar={() => setInvitar(null)} />}
    </section>
  )
}

/** Lo publica (o pone al día su publicación) con su `.glb`, si salió. */
const publicar = (id: string, extra: { texto?: string } = {}) => (glb?: string) =>
  api<PublicacionComunidad>('/api/modelos3d/comunidad/compartir', { id, ...extra, ...(glb ? { glb } : {}) })

/** «Compartir» un modelo tuyo: lo que dirá su publicación (ya escrito con su ficha) y a la comunidad, donde espera al creador. */
export function CompartirModelo({ modelo, onCerrar }: { modelo: Modelo3D; onCerrar(): void }) {
  const [texto, setTexto] = useState(() => `${modelo.descripcion}${modelo.hace?.length ? `\n\nQué puede hacer: ${modelo.hace.join('; ')}.` : ''}`)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [hecha, setHecha] = useState<PublicacionComunidad | null>(null)
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && !ocupado && onCerrar()
    addEventListener('keydown', tecla)
    return () => removeEventListener('keydown', tecla)
  })
  async function compartir() {
    setOcupado(true)
    setError('')
    const exportador = exportadorGlb()
    try {
      setHecha(await compartirModelo(modelo, exportador, publicar(modelo.id, { texto })))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      exportador.cerrar()
      setOcupado(false)
    }
  }
  return createPortal(
    <div className="modal-backdrop" onClick={() => !ocupado && onCerrar()}>
      <div className="modal m3d-compartir" role="dialog" aria-modal aria-label={`Compartir ${modelo.nombre}`} onClick={(e) => e.stopPropagation()}>
        <h2>{hecha ? 'Ya está en la comunidad' : `Compartir «${modelo.nombre}»`}</h2>
        <div className="modal-body">
          {hecha ? (
            <p>
              {hecha.porAprobar
                ? 'Está en revisión: la ve el creador de La Fábrica y, cuando la apruebe, toda la comunidad. Te llega un aviso a la campana.'
                : 'Ya la ve toda la comunidad.'}
            </p>
          ) : (
            <>
              <p>Va a la sección Modelos 3D de la comunidad, donde se gira como aquí. Cuando la apruebe el creador de La Fábrica, quien apoya lo instala y su agente lo usa en sus videos.</p>
              <label className="m3d-compartir-texto">
                <span>Lo que dice su publicación</span>
                <textarea value={texto} rows={5} maxLength={2000} autoFocus onChange={(e) => setTexto(e.target.value)} />
              </label>
            </>
          )}
        </div>
        {error && <p className="bad small">{error}</p>}
        <div className="modal-actions">
          {hecha ? (
            <>
              <button className="ghost" onClick={onCerrar}>
                Cerrar
              </button>
              <button className="primary" autoFocus onClick={() => abrirPublicacion(hecha.id)}>
                Ver su publicación
              </button>
            </>
          ) : (
            <>
              <button className="ghost" disabled={ocupado} onClick={onCerrar}>
                Cancelar
              </button>
              <button className="primary" disabled={ocupado || !texto.trim()} onClick={() => void compartir()}>
                {ocupado ? 'Compartiendo…' : 'Compartir'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

/**
 * «Compartir todos»: los tuyos que aún no están en la comunidad (ni los de la comunidad que instalaste, ni los que ya
 * compartiste), uno tras otro, cada uno con lo que dice su ficha. Se puede parar; uno que no se puede compartir (le falta
 * su foto, usa algo que no está) se salta y se dice por qué. Un tope del día o sin conexión, para todo.
 */
export function CompartirTodos({ modelos, onCambio }: { modelos: Modelo3D[]; onCambio(): void }) {
  const [compartidos, setCompartidos] = useState<Set<string> | null>(null)
  const [abierto, setAbierto] = useState(false)
  const leer = useCallback(
    () => api<Comunidad3D>('/api/modelos3d/comunidad').then((c) => setCompartidos(c.error ? null : new Set(c.compartidos ?? [])), () => setCompartidos(null)),
    []
  )
  useEffect(() => void leer(), [leer])
  const faltan = compartidos ? modelos.filter((m) => m.procedencia !== 'comunidad' && m.vista && !compartidos.has(m.id)) : []
  if (faltan.length < 2 && !abierto) return null
  return (
    <>
      <button className="m3d-accion" title="Los tuyos que aún no están en la comunidad, de una vez" onClick={() => setAbierto(true)}>
        <Icono de="compartir" />
        Compartir todos ({faltan.length})
      </button>
      {abierto && <CompartirLote modelos={faltan} onCerrar={() => (setAbierto(false), void leer())} onCambio={onCambio} />}
    </>
  )
}

function CompartirLote({ modelos, onCerrar, onCambio }: { modelos: Modelo3D[]; onCerrar(): void; onCambio(): void }) {
  // La lista con que se abrió: la de afuera cambia mientras se comparten.
  const [lista] = useState(modelos)
  const [estado, setEstado] = useState<'pregunta' | 'compartiendo' | 'listo'>('pregunta')
  const [hechos, setHechos] = useState(0)
  const [actual, setActual] = useState('')
  const [saltados, setSaltados] = useState<{ nombre: string; por: string }[]>([])
  const [parado, setParado] = useState('')
  // Parar deja acabar el que va: su publicación ya está a medio subir.
  const parar = useRef(false)
  const [parando, setParando] = useState(false)
  const trabajando = estado === 'compartiendo'
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && !trabajando && onCerrar()
    addEventListener('keydown', tecla)
    return () => removeEventListener('keydown', tecla)
  })

  async function compartir() {
    setEstado('compartiendo')
    const exportador = exportadorGlb()
    try {
      for (const m of lista) {
        if (parar.current) break
        setActual(m.nombre)
        try {
          await compartirModelo(m, exportador, publicar(m.id))
          setHechos((n) => n + 1)
        } catch (e) {
          const por = e instanceof Error ? e.message : String(e)
          // Lo de ese modelo (400) se salta; lo demás (un tope del día, sin conexión, sin cuenta) para todo.
          if (e instanceof ErrorApi && e.status === 400) setSaltados((s) => [...s, { nombre: m.nombre, por }])
          else {
            setParado(por)
            break
          }
        }
      }
    } finally {
      exportador.cerrar()
      setEstado('listo')
      onCambio()
    }
  }

  const cuantos = lista.length === 1 ? '1 modelo' : `${lista.length} modelos`
  return createPortal(
    <div className="modal-backdrop" onClick={() => !trabajando && onCerrar()}>
      <div className="modal m3d-compartir" role="dialog" aria-modal aria-label="Compartir todos" onClick={(e) => e.stopPropagation()}>
        <h2>{estado === 'pregunta' ? `Compartir ${cuantos}` : estado === 'compartiendo' ? 'Compartiendo…' : parado ? 'Se paró' : 'Listo'}</h2>
        <div className="modal-body">
          {estado === 'pregunta' && (
            <p>
              Cada uno va a la sección Modelos 3D de la comunidad, donde se gira como aquí, con lo que dice su ficha. Quien apoya los instala y su agente los usa en sus videos.
              Tarda unos segundos por modelo; puedes pararlo.
            </p>
          )}
          {estado !== 'pregunta' && (
            <>
              <progress className="m3d-lote-avance" max={lista.length} value={hechos + saltados.length} />
              <p role="status">
                {hechos} de {lista.length} compartidos
                {trabajando && actual ? ` · ahora «${actual}»` : ''}
              </p>
            </>
          )}
          {parado && <p className="bad small">{parado}</p>}
          {saltados.length > 0 && (
            <ul className="m3d-lote-saltados">
              {saltados.map((s) => (
                <li key={s.nombre}>
                  «{s.nombre}»: {s.por}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="modal-actions">
          {estado === 'pregunta' ? (
            <>
              <button className="ghost" onClick={onCerrar}>
                Cancelar
              </button>
              <button className="primary" autoFocus onClick={() => void compartir()}>
                Compartir {cuantos}
              </button>
            </>
          ) : trabajando ? (
            <button className="ghost" disabled={parando} onClick={() => ((parar.current = true), setParando(true))}>
              {parando ? 'Parando…' : 'Parar'}
            </button>
          ) : (
            <>
              <button className="ghost" onClick={onCerrar}>
                Cerrar
              </button>
              {hechos > 0 && (
                <button className="primary" autoFocus onClick={() => (onCerrar(), abrirModelos3D())}>
                  Verlos en la comunidad
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}
