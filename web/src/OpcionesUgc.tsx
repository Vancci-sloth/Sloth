import { Fragment, useEffect, useState, type ReactNode } from 'react'
import { CAPACIDADES_UGC, PROVEEDORES_UGC, TIPOS_UGC, type ProveedorUgc } from '../../shared/ugc'
import type { CuentaUgc } from '../../shared/types'
import { Logo } from './Logos'
import { api } from './api'

type Cuentas = Record<string, CuentaUgc>

/** Los proveedores UGC por tipo, para la tarjeta de la barra. */
export const GRUPOS_UGC = (Object.keys(TIPOS_UGC) as (keyof typeof TIPOS_UGC)[])
  .map((tipo) => ({ titulo: TIPOS_UGC[tipo], proveedores: PROVEEDORES_UGC.filter((p: ProveedorUgc) => p.tipo === tipo) }))
  .filter((g) => g.proveedores.length)

/** La tarjeta de los proveedores UGC, debajo de la de Proveedores y en la misma columna. */
export function TarjetaUgc({ activo, onElegir }: { activo: string; onElegir(id: string): void }) {
  return (
    <section className="opciones-agentes-lateral opciones-ugc" aria-labelledby="lista-ugc">
      <h2 id="lista-ugc">Proveedores UGC</h2>
      {GRUPOS_UGC.map((grupo) => (
        <Fragment key={grupo.titulo}>
          <h3>{grupo.titulo}</h3>
          <div className="opciones-agentes-lista">
            {grupo.proveedores.map((u) => (
              <button key={u.id} data-ugc={u.id} aria-pressed={activo === u.id} onClick={() => onElegir(u.id)}>
                <Logo de={u.id} nombre={u.nombre} /><span>{u.nombre}</span>
              </button>
            ))}
          </div>
        </Fragment>
      ))}
    </section>
  )
}

/** Un apartado del panel, con el mismo marco que los de los agentes (`Grupo` en `Opciones.tsx`). */
function Apartado({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <section className="grupo">
      <div className="grupo-titulo"><h2>{titulo}</h2></div>
      <div className="panel">{children}</div>
    </section>
  )
}

/** Hace un rato, un día: cuándo se le preguntó por última vez a su API. */
function hace(cuando: number): string {
  const min = Math.round((Date.now() - cuando) / 60_000)
  if (min < 1) return 'ahora mismo'
  if (min < 60) return `hace ${min} min`
  const horas = Math.round(min / 60)
  if (horas < 24) return `hace ${horas} h`
  const dias = Math.round(horas / 24)
  return `hace ${dias} ${dias === 1 ? 'día' : 'días'}`
}

const cifra = (n: number, unidad?: string) => (unidad === 'USD' ? n.toFixed(2) : Math.round(n).toLocaleString('es-MX'))

/**
 * Lo que la API del proveedor cuenta de tu cuenta, con la misma cara que la Actividad de los agentes: las cifras en
 * grande y, cuando el proveedor dice también de cuánto era, la barra de lo gastado. Lo que no publica no se inventa:
 * se dice que no lo publica. Varios (Hailuo, Sync, Captions) no dan ningún número, y entonces solo consta que la
 * llave vale.
 */
function CuentaUgcPanel({ p, c, ocupado, onMirar }: { p: ProveedorUgc; c?: CuentaUgc; ocupado: boolean; onMirar(): void }) {
  if (!c) return null
  // Sin llave no hay nada que preguntar, pero el bloque se queda, como la Actividad de los agentes: así se ve de
  // antemano qué va a enseñar este proveedor cuando lo conectes.
  // De la llave en uso, que es con la que Sloth genera; las otras se ven en su lista, abajo.
  const activa = c.llaves.find((x) => x.n === c.activa)
  const conectado = !!activa || !!c.entrado
  const d = activa?.datos
  const gastado = d && typeof d.saldo === 'number' && typeof d.total === 'number' && d.total > 0
    ? Math.min(100, Math.max(0, ((d.total - d.saldo) / d.total) * 100))
    : undefined
  const casillas: { que: string; vale: string; pie?: string }[] = []
  if (typeof d?.saldo === 'number') casillas.push({ que: 'Te queda', vale: cifra(d.saldo, d.unidad), pie: d.unidad === 'USD' ? 'dólares' : d.unidad })
  if (typeof d?.total === 'number') casillas.push({ que: 'De', vale: cifra(d.total, d.unidad), pie: 'en este ciclo' })
  if (d?.plan) casillas.push({ que: 'Plan', vale: d.plan })
  if (d?.quien && casillas.length < 3) casillas.push({ que: 'Cuenta', vale: d.quien })

  return (
    <section className="grupo">
      <div className="grupo-titulo">
        <h2>Tu cuenta</h2>
        {c.prueba && conectado && <button className="boton" disabled={ocupado} onClick={onMirar}>{ocupado ? 'Mirando…' : 'Actualizar'}</button>}
      </div>
      <div className="panel actividad-agente">
        {casillas.length > 0 && (
          <div className="actividad-encabezado">
            {casillas.slice(0, 3).map((x) => (
              <div key={x.que}>
                <span>{x.que}</span>
                <strong>{x.vale}</strong>
                {x.pie && <span>{x.pie}</span>}
              </div>
            ))}
          </div>
        )}
        {gastado !== undefined && (
          <div className="limite">
            <div className="limite-nombre"><span>Gastado de tu ciclo</span><span>{Math.round(gastado)} %</span></div>
            <div className={`limite-barra${gastado >= 90 ? ' lleno' : gastado >= 70 ? ' alto' : ''}`}><span style={{ width: `${gastado}%` }} /></div>
          </div>
        )}
        {!casillas.length && (
          <p className="muted small">
            {!conectado
              ? `Conéctate y aquí saldrá lo que ${p.nombre} diga de tu cuenta: lo que te queda y, si lo publica, de cuánto era.`
              : c.prueba
                ? `${p.nombre} no publica saldo ni consumo en su API. Lo único que se puede comprobar es que tu llave vale, y vale.`
                : `Sloth todavía no sabe preguntarle nada a ${p.nombre}: su llave se guarda tal cual.`}
          </p>
        )}
        {d?.aviso && <p className="muted small">{d.aviso}</p>}
        {d?.cuando && <p className="muted small">Preguntado a su API {hace(d.cuando)}. Sloth no guarda tu historial de consumo: esto es lo que diga el proveedor en el momento.</p>}
      </div>
    </section>
  )
}

/**
 * Un proveedor UGC: lo que hace, cómo se le habla (su SDK o por HTTP) y su llave, probada contra su API. No es un
 * agente: no tiene hilos ni calendario de actividad, así que en su lugar enseña lo que su cuenta dice (saldo, plan).
 */
export function ProveedorUgcPanel({ id, navegacion, tarjeta }: { id: string; navegacion: ReactNode; tarjeta: ReactNode }) {
  const p = PROVEEDORES_UGC.find((u) => u.id === id)
  const [cuentas, setCuentas] = useState<Cuentas | null>(null)
  const [llave, setLlave] = useState('')
  const [segunda, setSegunda] = useState('')
  const [pegando, setPegando] = useState(false)
  /** Qué llave se está cambiando; sin esto, se añade una nueva. */
  const [hueco, setHueco] = useState<number | undefined>(undefined)
  const [ocupado, setOcupado] = useState(false)
  const [esperando, setEsperando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setPegando(false)
    setHueco(undefined)
    setLlave('')
    setSegunda('')
    setError('')
    setEsperando(false)
    api<Cuentas>('/api/ugc/llaves').then(setCuentas, (e: Error) => setError(e.message))
  }, [id])

  // Mientras el usuario está dando permiso en la pestaña del proveedor, el panel no se entera de nada: se pregunta
  // cada tres segundos hasta que vuelva, y se deja de preguntar a los diez minutos, que es lo que dura el permiso.
  useEffect(() => {
    if (!esperando) return
    const hasta = Date.now() + 10 * 60_000
    const reloj = setInterval(() => {
      if (Date.now() > hasta) return setEsperando(false)
      api<Cuentas>('/api/ugc/llaves').then((d) => {
        setCuentas(d)
        if (d[id]?.entrado) setEsperando(false)
      }, () => {})
    }, 3000)
    return () => clearInterval(reloj)
  }, [esperando, id])

  const columna = (
    <div className="opciones-columna">
      <aside className="opciones-agentes-lateral" aria-label="Proveedores de agentes">{navegacion}</aside>
      {tarjeta}
    </div>
  )
  if (!p) return <div className="opciones-agentes">{columna}</div>

  const c = cuentas?.[p.id]
  const activa = c?.llaves.find((x) => x.n === c.activa)
  const puesta = !!activa

  const pedir = (ruta: string, datos: Record<string, unknown>) => {
    setOcupado(true)
    setError('')
    api<Cuentas>(ruta, datos)
      .then((d) => (setCuentas(d), setLlave(''), setSegunda(''), setPegando(false), setHueco(undefined)))
      .catch((e: Error) => setError(e.message))
      .finally(() => setOcupado(false))
  }

  /** Lo que se dice bajo el nombre: si está conectado y lo que su API contó de la cuenta. */
  const estado = !cuentas
    ? error || 'Mirando…'
    : c?.entrado
      ? 'Conectado con tu cuenta.'
      : !puesta
        ? `Sin llave: Sloth todavía no puede generar con ${p.nombre}.`
        : activa!.estado
          ? 'Conectado.'
          : c!.prueba
            ? 'Conectado: su API aceptó la llave.'
            : 'Llave guardada, sin comprobar contra su API.'

  /** Entra con la cuenta del proveedor: su página de permiso se abre en el navegador y vuelve sola. */
  const entrar = () => {
    setOcupado(true)
    setError('')
    api<{ url: string }>('/api/ugc/entrar', { id: p.id })
      .then((r) => (window.open(r.url, '_blank', 'noreferrer'), setEsperando(true)))
      .catch((e: Error) => setError(e.message))
      .finally(() => setOcupado(false))
  }

  return (
    <div className="opciones-agentes" data-ugc={p.id}>
      {columna}
      <div className="opciones-agentes-principal">
        <header className="actividad-cabecera">
          <Logo de={p.id} nombre={p.nombre} />
          <h2>{p.nombre}</h2>
        </header>

        <Apartado titulo="Qué hace">
          <div className="item">
            <div className="fila">
              <div className="fila-nombre">
                <strong>{TIPOS_UGC[p.tipo]}</strong>
                <span>{p.para}</span>
              </div>
            </div>
            {/* Todo en un solo `.fila-extra`: él pone el hueco entre las pastillas y la línea del SDK, que sueltos
                quedaban pegados. Y el párrafo va envuelto porque `.fila-extra` es un flex en columna: a pelo,
                partiría cada trozo de la frase en su propio renglón. */}
            <div className="fila-extra ugc-hace">
              <ul className="ugc-capacidades">
                {p.capacidades.map((cap) => <li key={cap}>{CAPACIDADES_UGC[cap]}</li>)}
              </ul>
              <p className="muted small">
                {p.sdk ? <>Se le habla con su SDK, <code>{p.sdk}</code>.</> : <>No tiene SDK propio: se le habla por HTTP.</>}{' '}
                <a href={p.docs} target="_blank" rel="noreferrer">Ver su documentación ↗</a>
              </p>
            </div>
          </div>
        </Apartado>

        <CuentaUgcPanel p={p} c={c} ocupado={ocupado} onMirar={() => pedir('/api/ugc/mirar', { id: p.id })} />

        <Apartado titulo="Conexión">
          <div className="item">
            <div className="fila">
              <Logo de={p.id} nombre={p.nombre} />
              <div className="fila-nombre">
                <strong>{p.nombre}</strong>
                <span className={!cuentas || puesta ? undefined : 'falta'}>{estado}</span>
              </div>
              {activa?.estado && <span className="estado mono">{activa.estado}</span>}
              {cuentas && !pegando && (puesta || c?.entrado
                ? <button className="ghost" onClick={() => (setHueco(undefined), setPegando(true))}>Agregar llave</button>
                : <button className="primary" onClick={() => (setHueco(undefined), setPegando(true))}>Conectar</button>)}
            </div>

            {/* Entrar con la cuenta, cuando el proveedor lo permite: es lo mismo que hace «Conectar con Claude». El
                `.opcion-fila` va dentro del `.fila-extra`, que es un flex en columna: pegados, saldría todo centrado. */}
            {cuentas && c?.oauth && !pegando && (
              <div className="fila-extra">
                <div className="opcion-fila">
                {c.entrado
                  ? <button className="ghost" disabled={ocupado} onClick={() => pedir('/api/ugc/salir', { id: p.id })}>Cerrar sesión de {p.nombre}</button>
                  : <button className="primary" disabled={ocupado || esperando} onClick={entrar}>{esperando ? 'Esperando…' : ocupado ? 'Abriendo…' : `Entrar con ${p.nombre}`}</button>}
                </div>
                <p className="muted small">
                  {c.entrado
                    ? 'Sloth usa tu sesión; la renueva sola y no guarda tu contraseña.'
                    : esperando
                      ? `Dale permiso a Sloth en la pestaña de ${p.nombre}. Esto se pone solo cuando vuelvas.`
                      : `Se abre ${p.nombre} para que le des permiso a Sloth, y vuelve solo. Así no tienes que pegar ninguna llave.`}
                </p>
              </div>
            )}

            {/* Tus llaves de este proveedor, como las cuentas de Claude: la que está en uso manda, las otras esperan. */}
            {c && c.llaves.length > 0 && !pegando && (
              <div className="fila-extra">
                <div className="cuentas-claude-lista">
                  {c.llaves.map((k) => (
                    <div key={k.n}>
                      <span>
                        Llave ····{k.final}
                        {k.estado ? ` · ${k.estado}` : ''}
                        {k.n === c.activa ? ' · en uso' : ''}
                      </span>
                      <span className="opcion-fila">
                        {k.n !== c.activa && <button className="ghost" disabled={ocupado} onClick={() => pedir('/api/ugc/usar', { id: p.id, n: k.n })}>Usar</button>}
                        <button className="ghost" disabled={ocupado} onClick={() => (setHueco(k.n), setPegando(true))}>Cambiar</button>
                        <button className="ghost" disabled={ocupado} onClick={() => pedir('/api/ugc/quitar', { id: p.id, n: k.n })}>Quitar</button>
                      </span>
                    </div>
                  ))}
                </div>
                <p className="muted small">
                  Sloth genera con la que esté en uso. <a href={p.url} target="_blank" rel="noreferrer">Tus llaves en {p.nombre} ↗</a>
                </p>
              </div>
            )}

            {pegando && (
              <form className="fila-extra" onSubmit={(e) => (e.preventDefault(), llave.trim() && pedir('/api/ugc/llaves', { id: p.id, llave, segunda, n: hueco }))}>
                <div className="opcion-fila">
                  {p.segunda && (
                    <input placeholder={`Tu ${p.segunda}`} value={segunda} onChange={(e) => setSegunda(e.target.value)} autoComplete="off" />
                  )}
                  <input type="password" autoFocus placeholder="Pega tu llave" value={llave} onChange={(e) => setLlave(e.target.value)} autoComplete="off" />
                  <button className="primary" disabled={ocupado || !llave.trim() || (!!p.segunda && !segunda.trim())}>
                    {ocupado ? 'Probando…' : 'Guardar'}
                  </button>
                  <button type="button" className="ghost" onClick={() => (setPegando(false), setHueco(undefined), setLlave(''), setSegunda(''))}>Cancelar</button>
                </div>
                <p className="muted small">
                  <a href={p.url} target="_blank" rel="noreferrer">Saca tu llave en {p.nombre} ↗</a>{' '}
                  {p.nota && <>{p.nota} </>}
                  {c?.prueba === false && 'Sloth no sabe probarla contra su API todavía: se guarda tal cual. '}
                  {hueco ? 'Reemplaza esa llave; las demás se quedan. ' : c && c.llaves.length > 0 ? 'Se añade a las que ya tienes y queda en uso. ' : ''}
                  Se guarda en tu usuario de esta computadora, no en la app.
                </p>
              </form>
            )}

            {error && <p className="bad small fila-extra" role="alert">{error}</p>}
          </div>
        </Apartado>
      </div>
    </div>
  )
}
