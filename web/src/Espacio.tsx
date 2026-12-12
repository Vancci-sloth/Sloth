import { useEffect, useState } from 'react'
import type { Espacio, EspacioHilos, GrupoEspacio, IdEspacio, SessionMeta } from '../../shared/types'
import { api } from './api'
import { abrirHilo } from './Estilos'
import { Icono } from './Iconos'
import { BorrarChats } from './MenuHilo'

const gb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : '0 MB')
/** Lo que no vale un botón: menos de esto no se enseña. */
const MINIMO = 20e6

/**
 * Opciones → Espacio en disco (`server/espacio.ts`): cuánto queda libre y lo que Sloth y sus videos dejaron y ya no
 * hace falta. Lo seguro va junto en «Liberar» (y Sloth lo borra solo cada 6 horas); lo demás, cada uno con su botón.
 * Debajo, los hilos de video que más ocupan (`HilosEnDisco`).
 */
export function EspacioDisco() {
  const [e, setE] = useState<Espacio>()
  const [error, setError] = useState('')
  const [liberando, setLiberando] = useState<IdEspacio[] | 'seguros' | null>(null)
  // Dónde están tus videos y la IA local; solo en la app instalada (electron/mudanza.ts).
  const [donde, setDonde] = useState<string | null>(null)
  const [llevando, setLlevando] = useState(false)

  const leer = () => api<Espacio>('/api/espacio').then(setE, (x) => setError(x.message))
  useEffect(() => void leer(), [])
  useEffect(() => void window.sloth?.disco?.donde().then(setDonde, () => {}), [])

  async function cambiarDisco() {
    setLlevando(true)
    setError('')
    try {
      const r = await window.sloth!.disco!.llevar()
      if (r.error) setError(r.error)
    } finally {
      setLlevando(false)
    }
  }

  async function liberar(grupos?: IdEspacio[]) {
    setLiberando(grupos ?? 'seguros')
    setError('')
    try {
      setE(await api<Espacio>('/api/espacio', { grupos }))
    } catch (x) {
      setError(x instanceof Error ? x.message : String(x))
    } finally {
      setLiberando(null)
    }
  }

  const visibles = e?.grupos.filter((g) => g.bytes >= MINIMO) ?? []
  const seguros = visibles.filter((g) => g.seguro)
  const totalSeguro = seguros.reduce((n, g) => n + g.bytes, 0)
  const ocupado = liberando !== null
  const usado = e && Math.max(0, Math.min(e.total, e.total - e.libre))

  return (
    <>
      <section className="grupo">
        <div className="grupo-titulo">
          <h2>Espacio en disco</h2>
          {totalSeguro > 0 && (
            <button className="boton" disabled={ocupado} onClick={() => liberar()}>
              {liberando === 'seguros' ? 'Liberando…' : `Liberar ${gb(totalSeguro)}`}
            </button>
          )}
        </div>
        <div className="panel">
          {!e ? (
            <div className="item fila muted small">{error || 'Midiendo lo que se puede borrar…'}</div>
          ) : (
            <>
              <div className="item">
                <div className="fila">
                  <span className="logo" aria-hidden>
                    <Icono de="basura" />
                  </span>
                  <div className="fila-nombre">
                    <strong>{gb(e.libre)} libres de {gb(e.total)}</strong>
                    <span>
                      {e.liberado ? `Se liberaron ${gb(e.liberado)}. ` : ''}
                      {visibles.length ? 'Archivos que puedes liberar. Sloth conserva tus videos terminados, grabaciones y guiones.' : 'Sin archivos para liberar.'}
                    </span>
                    {donde && <span className="mono">Tus videos y la IA local: {donde}</span>}
                  </div>
                  {donde && (
                    <button className="ghost small" disabled={ocupado || llevando} onClick={cambiarDisco}>
                      Cambiar de disco…
                    </button>
                  )}
                </div>
                {e.total > 0 && usado !== undefined && <div className="fila-extra disco-uso">
                  <meter min={0} max={e.total} value={usado} aria-label="Espacio en disco usado" aria-valuetext={`${gb(usado)} de ${gb(e.total)}`} />
                  <span>{gb(usado)} usados</span>
                </div>}
              </div>
              {visibles.map((g) => (
                <Fila key={g.id} g={g} liberando={ocupado && (liberando === 'seguros' ? g.seguro : liberando.includes(g.id))} disabled={ocupado} onLiberar={() => liberar([g.id])} />
              ))}
            </>
          )}
        </div>
        {e && error && <p className="bad small fila-extra">{error}</p>}
        <p className="grupo-nota">
          Lo de «Liberar» Sloth también lo borra solo cada 6 horas, cuando nada trabaja. Lo que usa un hilo que está trabajando se queda para la próxima.
          {donde && ' «Cambiar de disco» lleva a otro disco tus videos, la IA local, los agentes y las dependencias de los videos; Sloth se detiene mientras los mueve.'}
        </p>
      </section>
      <HilosEnDisco onBorrado={leer} />
    </>
  )
}

/**
 * Los hilos de video que más ocupan (`pesoDeHilos` en `server/espacio.ts`, que mide una vez cada diez minutos). Eliminar
 * es el diálogo de siempre, que pregunta si también se borran sus archivos. Sin ninguno que valga la pena, no sale.
 */
function HilosEnDisco({ onBorrado }: { onBorrado(): void }) {
  const [r, setR] = useState<EspacioHilos>()
  const [borrar, setBorrar] = useState<SessionMeta>()

  useEffect(() => {
    let vigente = true
    let espera: ReturnType<typeof setTimeout> | undefined
    const leer = () =>
      api<EspacioHilos>('/api/espacio/hilos').then(
        (x) => {
          if (!vigente) return
          setR(x)
          // No alcanzó a medirlos todos de una vez: sigue donde se quedó.
          if (x.parcial) espera = setTimeout(leer, 2000)
        },
        () => {}
      )
    void leer()
    return () => {
      vigente = false
      clearTimeout(espera)
    }
  }, [])

  const visibles = r?.hilos.filter((h) => h.bytes >= MINIMO) ?? []
  if (!visibles.length && !borrar) return null
  return (
    <section className="grupo">
      <div className="grupo-titulo">
        <h2>Hilos que más ocupan</h2>
      </div>
      <div className="panel">
        {visibles.map(({ hilo, bytes }) => {
          const trabaja = hilo.running || !!hilo.background?.length
          return (
            <div key={hilo.id} className="item">
              <div className="fila">
                <div className="fila-nombre">
                  <strong>{hilo.title}</strong>
                  <span>{trabaja ? 'Está trabajando.' : `Último cambio: ${new Date(hilo.updatedAt).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })}`}</span>
                </div>
                <span className="estado">{gb(bytes)}</span>
                <button className="ghost small" onClick={() => abrirHilo(hilo.id)}>
                  Abrir
                </button>
                <button className="ghost small" disabled={trabaja} title={trabaja ? 'Espera a que termine de trabajar.' : undefined} onClick={() => setBorrar(hilo)}>
                  Eliminar…
                </button>
              </div>
            </div>
          )
        })}
      </div>
      <p className="grupo-nota">
        Lo que pesan las carpetas de sus videos. Al eliminar un hilo eliges si se borran también; lo que comparte con otro hilo no se cuenta.
        {r?.parcial && ' Aún se están midiendo algunos.'}
      </p>
      {borrar && (
        <BorrarChats
          hilos={[borrar]}
          ocupados={0}
          onClose={() => setBorrar(undefined)}
          onDeleted={(ids) => {
            setR((x) => x && { ...x, hilos: x.hilos.filter((h) => !ids.includes(h.hilo.id)) })
            onBorrado()
          }}
        />
      )}
    </section>
  )
}

function Fila({ g, liberando, disabled, onLiberar }: { g: GrupoEspacio; liberando: boolean; disabled: boolean; onLiberar(): void }) {
  return (
    <div className="item">
      <div className="fila">
        <div className="fila-nombre">
          <strong>{g.nombre}</strong>
          <span>{g.detalle}</span>
        </div>
        <span className="estado">{gb(g.bytes)}</span>
        <button className={g.seguro ? 'ghost small' : 'primary'} disabled={disabled} onClick={onLiberar}>
          {liberando ? 'Borrando…' : 'Borrar'}
        </button>
      </div>
    </div>
  )
}
