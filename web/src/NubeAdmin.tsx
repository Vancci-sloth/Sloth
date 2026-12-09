import { useCallback, useEffect, useState } from 'react'
import type { MedidorNube, NubeAdmin as Panel } from '../../shared/types'
import { fecha, num, Tabla } from './Admin'
import { api } from './api'
import { Desplegable } from './Desplegable'
import { Icono } from './Iconos'
import './NubeAdmin.css'

/**
 * Administrador → Nube (`server/nube-costos.ts`): cómo va Cloudflare, donde viven el cobro y la comunidad, y cuánto sale
 * al mes. Arriba, lo que va del mes y el cierre estimado; debajo, un medidor por cada tope (en el plan gratis, lo de hoy:
 * al llegar se cae el cobro hasta las 18:00 de México), las peticiones de los últimos 30 días, lo que cuesta cada cosa y
 * qué ocupa el almacenamiento. Sin token, cómo crearlo: uno de solo lectura, que se queda en esta computadora.
 */
export function NubeAdmin() {
  const [datos, setDatos] = useState<Panel>()
  const [error, setError] = useState('')
  const [leyendo, setLeyendo] = useState(false)
  const leer = useCallback((fresco = false) => {
    setLeyendo(true)
    api<Panel>(`/api/admin/nube${fresco ? '?fresco' : ''}`)
      .then((d) => (setDatos(d), setError('')), (e: Error) => setError(e.message))
      .finally(() => setLeyendo(false))
  }, [])
  useEffect(() => leer(), [leer])

  if (!datos) return <section className="admin-seccion">{error ? <p className="bad small">{error}</p> : <p className="muted small">Leyendo Cloudflare…</p>}</section>
  if (!datos.configurado) return <Configurar onListo={setDatos} />

  const cerca = (datos.medidores ?? []).filter((m) => m.alPasar === 'se cae' && m.tope && m.usado / m.tope >= 0.8)
  const porDia = datos.uso?.peticiones?.porDia ?? []
  return (
    <section className="admin-seccion admin-nube">
      <div className="admin-nube-cabeza">
        <div>
          <span className="admin-antetitulo">Este mes en Cloudflare</span>
          <h3>
            {usd(datos.mes ?? 0)}
            <span className="muted"> · al cierre, unos {usd(datos.alCierre ?? 0)}</span>
          </h3>
          <p className="muted small">Lo que va del mes y, al ritmo de hoy, lo que llevará el último día.</p>
          {datos.leido && <p className="muted small">Leído el {fecha(datos.leido)}</p>}
        </div>
        <label>
          <span className="admin-antetitulo">Tu plan de Workers</span>
          <Desplegable
            campo
            nombre="Plan de Workers"
            valor={datos.plan}
            opciones={[
              { value: 'gratis', label: 'Gratis' },
              { value: 'pago', label: 'De pago ($5 al mes)' }
            ]}
            onCambio={(plan) => void api<Panel>('/api/admin/nube/plan', { plan }).then(setDatos, (e: Error) => setError(e.message))}
          />
        </label>
        <button className="admin-boton" disabled={leyendo} onClick={() => leer(true)}>
          <Icono de="recargar" /> {leyendo ? 'Leyendo…' : 'Actualizar'}
        </button>
      </div>

      {error && <p className="bad small">{error}</p>}
      {datos.errores?.map((e) => (
        <p key={e} className="bad small">
          {e}
        </p>
      ))}
      {cerca.map((m) => (
        <p key={m.nombre} className="admin-aviso admin-nube-alerta" role="alert">
          <Icono de="alerta" /> {m.nombre}: {Math.round((m.usado / m.tope) * 100)}% de su tope de {m.periodo === 'hoy' ? 'hoy' : 'siempre'}. Al llegar, se cae el cobro
          y la comunidad{m.periodo === 'hoy' ? ' hasta las 18:00 de México (medianoche UTC)' : ''}. Pasar a Workers de pago lo quita.
        </p>
      ))}

      <div className="admin-nube-medidores">
        {datos.medidores?.map((m) => (
          <Medidor key={m.nombre} m={m} />
        ))}
      </div>

      {porDia.length > 0 && (
        <div className="admin-nube-bloque">
          <h4>Peticiones a los Workers, últimos 30 días</h4>
          <Barras dias={porDia} tope={datos.plan === 'gratis' ? 100_000 : undefined} />
          <details>
            <summary className="muted small">Ver por día y por Worker</summary>
            <Tabla cabeza={['Día', 'Peticiones']} numericas={[1]} filas={[...porDia].reverse().map((d) => [d.dia, num(d.n)])} />
            {!!datos.uso?.peticiones?.porWorker.length && <Tabla cabeza={['Worker', 'Este mes']} numericas={[1]} filas={datos.uso.peticiones.porWorker.map((w) => [w.nombre, num(w.mes)])} />}
          </details>
        </div>
      )}

      {!!datos.costos?.length && (
        <div className="admin-nube-bloque">
          <h4>Qué cuesta</h4>
          <Tabla cabeza={['Concepto', 'Este mes', 'Al cierre']} numericas={[1, 2]} filas={datos.costos.map((c) => [c.concepto, usd(c.mes), usd(c.alCierre)])} />
          {datos.plan === 'gratis' && <p className="muted small">En el plan gratis, las peticiones y D1 no se cobran: tienen tope. Lo único que se cobra es R2 por encima de lo gratis.</p>}
        </div>
      )}

      {(datos.almacen || datos.uso?.r2) && (
        <div className="admin-nube-bloque">
          <h4>Qué ocupa el almacenamiento</h4>
          {datos.almacen && (
            <>
              <Tabla
                cabeza={['Qué es', 'Archivos', 'Ocupa', 'Del total']}
                numericas={[1, 2, 3]}
                filas={datos.almacen.grupos.map((g) => [g.nombre, num(g.objetos), tamano(g.bytes), `${datos.almacen!.bytes ? Math.round((g.bytes / datos.almacen!.bytes) * 100) : 0}%`])}
              />
              <p className="muted small">
                Del bucket del cobro, contado {fecha(datos.almacen.cuando)} (se cuenta a lo más cada 6 horas: «Actualizar» lo cuenta ya).
                {!datos.almacen.completo && ' Hay más archivos de los que se cuentan de una vez: las cifras se quedan cortas.'}
              </p>
            </>
          )}
          {!!datos.uso?.r2?.porBucket.length && (
            <Tabla cabeza={['Bucket', 'Archivos', 'Ocupa']} numericas={[1, 2]} filas={datos.uso.r2.porBucket.map((b) => [b.nombre, num(b.objetos), tamano(b.bytes)])} />
          )}
        </div>
      )}

      <p className="muted small">
        Con los precios de Cloudflare de noviembre de 2026 (
        <a href="https://developers.cloudflare.com/workers/platform/pricing/" target="_blank" rel="noreferrer">
          Workers y D1
        </a>
        ,{' '}
        <a href="https://developers.cloudflare.com/r2/pricing/" target="_blank" rel="noreferrer">
          R2
        </a>
        ). Lo exacto, en Facturación de tu panel de Cloudflare.{' '}
        <button className="admin-nube-olvidar" onClick={() => void api<Panel>('/api/admin/nube/olvidar', {}).then(setDatos)}>
          Quitar el token
        </button>
      </p>
    </section>
  )
}

const usd = (n: number) => `$${n.toFixed(2)}`

function tamano(bytes: number) {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(bytes >= 10e9 ? 0 : 1)} GB`
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(bytes >= 10e6 ? 0 : 1)} MB`
  return `${Math.round(bytes / 1e3)} KB`
}

function cuanto(n: number, unidad: MedidorNube['unidad']) {
  if (unidad === 'bytes') return tamano(n)
  if (n < 1e6) return num(n)
  const millones = Math.round(n / 1e5) / 10
  return `${num(millones)} ${millones === 1 ? 'millón' : 'millones'}`
}
const PERIODO = { hoy: 'hoy (se reinicia a las 18:00 de México)', mes: 'este mes', total: 'en total' }

/** Un tope: lo usado, su barra y qué pasa al llegar. Cerca del tope (80%) o pasado, lo dice con icono y palabras. */
function Medidor({ m }: { m: MedidorNube }) {
  const parte = m.tope ? m.usado / m.tope : 0
  const estado = parte >= 1 ? 'pasado' : parte >= 0.8 ? 'cerca' : 'bien'
  return (
    <div className={`admin-cifra admin-nube-medidor ${estado}`}>
      <span className="admin-cifra-titulo">{m.nombre}</span>
      <strong>{cuanto(m.usado, m.unidad)}</strong>
      <span className="admin-nube-barra" role="meter" aria-label={m.nombre} aria-valuemin={0} aria-valuemax={m.tope} aria-valuenow={m.usado}>
        <span style={{ width: `${Math.min(100, parte * 100)}%` }} />
      </span>
      <small>
        {Math.round(parte * 100)}% de {cuanto(m.tope, m.unidad)} {m.alPasar === 'se cae' ? '' : 'gratis '}
        {PERIODO[m.periodo]}
        {estado !== 'bien' && (
          <span className="admin-nube-estado">
            <Icono de="alerta" /> {estado === 'pasado' ? (m.alPasar === 'se cae' ? 'Llegó al tope' : 'Ya se cobra lo de más') : m.alPasar === 'se cae' ? 'Cerca del tope' : 'Cerca de lo gratis'}
          </span>
        )}
      </small>
    </div>
  )
}

/** Las peticiones de cada día, en barras de un solo color; en el plan gratis, la raya del tope de 100.000. */
function Barras({ dias, tope }: { dias: { dia: string; n: number }[]; tope?: number }) {
  const alto = 90
  const mayor = Math.max(1, tope ?? 0, ...dias.map((d) => d.n))
  const ancho = 100 / dias.length
  const y = (n: number) => alto - (n / mayor) * alto
  const corta = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString('es', { day: 'numeric', month: 'short' })
  return (
    <div className="admin-nube-barras">
      <svg viewBox={`0 0 100 ${alto}`} preserveAspectRatio="none" role="img" aria-label={`Peticiones por día: hoy ${num(dias.at(-1)?.n ?? 0)}`}>
        {dias.map((d, i) => (
          <rect key={d.dia} x={i * ancho + ancho * 0.12} width={ancho * 0.76} y={y(d.n)} height={alto - y(d.n)} rx={0.6}>
            <title>{`${corta(d.dia)}: ${num(d.n)} peticiones`}</title>
          </rect>
        ))}
        {tope && <line x1={0} x2={100} y1={y(tope)} y2={y(tope)} vectorEffect="non-scaling-stroke" />}
      </svg>
      <div className="admin-nube-eje">
        <span>{corta(dias[0].dia)}</span>
        {tope && <span>Raya: el tope de {num(tope)} al día</span>}
        <span>Hoy</span>
      </div>
    </div>
  )
}

/** Sin token: cómo crear uno de solo lectura y dónde pegarlo. */
function Configurar({ onListo }: { onListo(p: Panel): void }) {
  const [token, setToken] = useState('')
  const [cuenta, setCuenta] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  async function guardar() {
    setOcupado(true)
    setError('')
    try {
      onListo(await api<Panel>('/api/admin/nube/token', { token, ...(cuenta.trim() ? { cuenta } : {}) }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setOcupado(false)
    }
  }
  return (
    <section className="admin-seccion admin-nube">
      <p>Para ver cómo va Cloudflare (lo que se usa hoy frente a sus topes, cuánto sale al mes y qué ocupa el almacenamiento), La Fábrica lee su analítica con un token de solo lectura.</p>
      <ol className="admin-nube-pasos">
        <li>
          Abre{' '}
          <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noreferrer">
            los tokens de tu cuenta de Cloudflare
          </a>{' '}
          y pulsa «Crear token» → «Crear token personalizado».
        </li>
        <li>En permisos elige Cuenta · Account Analytics · Leer, y en recursos, la cuenta de La Fábrica. Nada más.</li>
        <li>Pégalo aquí. Se queda solo en esta computadora, junto a tu admin.txt, y no puede cambiar nada.</li>
      </ol>
      <div className="admin-nube-form">
        <input type="password" placeholder="El token" value={token} autoComplete="off" spellCheck={false} onChange={(e) => setToken(e.target.value)} />
        <input placeholder="ID de la cuenta (si no lo encuentra solo)" value={cuenta} spellCheck={false} onChange={(e) => setCuenta(e.target.value)} />
        <button className="primary" disabled={ocupado || !token.trim()} onClick={() => void guardar()}>
          {ocupado ? 'Probando…' : 'Guardar'}
        </button>
      </div>
      {error && <p className="bad small">{error}</p>}
    </section>
  )
}
