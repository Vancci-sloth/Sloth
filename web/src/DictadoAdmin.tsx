import { type ReactNode, useCallback, useEffect, useState } from 'react'
import type { PanelDictado } from '../../shared/types'
import { Tabla } from './Admin'
import { diaCorto, fechaCorta, minutos, num, usd } from './admin-formato'
import { api } from './api'

/**
 * Administrador → Dictado: cuánto se usa Deepgram (`/api/admin/dictado`, que lee el cobro: `licencias/src/dictado.ts`).
 * Arriba, lo dictado hoy y en 30 días, cuántos y el saldo que queda; debajo, cada llave con lo que cuenta Deepgram (lo
 * que cobra), quién dicta y cada día. Se pinta con lo último leído y se vuelve a leer cada vez que se ve.
 */
let enMemoria: PanelDictado | undefined

const CREADOR = 'creador'

export function DictadoAdmin({ activa }: { activa: boolean }) {
  const [p, setP] = useState(enMemoria)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)
  const cargar = useCallback(() => {
    setCargando(true)
    api<PanelDictado>('/api/admin/dictado')
      .then(
        (x) => ((enMemoria = x), setP(x), setError('')),
        (e: Error) => setError(e.message)
      )
      .finally(() => setCargando(false))
  }, [])
  useEffect(() => void (activa && cargar()), [activa, cargar])

  if (!p) return error ? <p className="bad admin-aviso">{error}</p> : <p className="admin-cargando">Leyendo el dictado…</p>
  const hoy = p.dias.find((d) => d.dia === p.hoy)
  const total = p.dias.reduce((t, d) => t + d.segundos, 0)
  const leidas = p.llaves.filter((l) => l.saldo !== null)
  const enUso = p.llaves.find((l) => !l.agotada)
  const cifras: [string, ReactNode, string?][] = [
    ['Hoy', minutos(hoy?.segundos ?? 0), `${num(hoy?.personas ?? 0)} ${hoy?.personas === 1 ? 'persona' : 'personas'}, hora UTC`],
    ['30 días', minutos(total), 'Lo que anota La Fábrica'],
    ['Quién dicta', num(p.personas.length), 'Las personas que dictaron en 30 días'],
    ['Dictando ahora', num(p.enCurso)],
    ['Saldo en Deepgram', leidas.length ? usd(leidas.reduce((t, l) => t + l.saldo!, 0)) : '—', 'De todas las llaves que dejan leerlo']
  ]
  return (
    <>
      {error && <p className="bad admin-aviso">{error} Lo de abajo es de la última vez que se leyó.</p>}
      <div className="admin-cifras chicas">
        {cifras.map(([t, v, n]) => (
          <div key={t} className="admin-cifra" title={n}>
            <span className="admin-cifra-titulo">{t}</span>
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <p className="admin-nota">
        Del {diaCorto(p.desde)} a hoy (UTC). Cada quien dicta hasta {num(p.tope)} minutos al día; tú, sin tope. La Fábrica cuenta cada dictado de que se abre a que se cierra; Deepgram, el audio
        que le llega, también el que se mande con la llave fuera de La Fábrica.
        {cargando && ' Leyendo lo nuevo…'}
      </p>

      <h3 className="admin-subtitulo">Llaves</h3>
      {p.llaves.length ? (
        <Tabla
          cabeza={['Llave', 'Saldo', 'Según Deepgram, 30 días', 'Peticiones', 'Estado']}
          numericas={[1, 2, 3]}
          filas={p.llaves.map((l) => [
            <>
              …{l.fin} <span className="admin-suave mono">{l.nombre}</span>
            </>,
            l.saldo === null ? <NoSeLeyo /> : usd(l.saldo),
            l.segundos === null ? <NoSeLeyo /> : minutos(l.segundos),
            num(l.peticiones),
            l.agotada ? <span className="bad">Agotada desde {fechaCorta(l.agotada)}</span> : l === enUso ? <span className="ok">Se usa ahora</span> : <span className="admin-suave">De reserva</span>
          ])}
        />
      ) : (
        <p className="admin-aviso">
          Falta la llave de Deepgram en el cobro. Ponla con <span className="mono">npm run licencias -- secret put DEEPGRAM_API_KEY</span> (las siguientes, en{' '}
          <span className="mono">DEEPGRAM_API_KEY_2</span>, <span className="mono">_3</span>…).
        </p>
      )}

      <h3 className="admin-subtitulo">Quién dicta</h3>
      {p.personas.length ? (
        <Tabla
          cabeza={['Usuario', 'Hoy', '30 días', 'Días', 'El último']}
          numericas={[1, 2, 3]}
          filas={p.personas.map((x) => [
            <span className="admin-corta" title={x.externo}>
              {x.externo === CREADOR ? 'Tú (creador)' : (x.email ?? x.externo)}
            </span>,
            x.externo !== CREADOR && x.hoy >= p.tope * 60 ? <span className="bad" title="Ya no puede dictar hoy">{minutos(x.hoy)} · tope</span> : minutos(x.hoy),
            minutos(x.segundos),
            num(x.dias),
            x.ultimo === p.hoy ? 'Hoy' : diaCorto(x.ultimo)
          ])}
        />
      ) : (
        <p className="admin-vacio">Nadie ha dictado en estos 30 días.</p>
      )}

      {p.dias.length > 0 && (
        <>
          <h3 className="admin-subtitulo">Cada día</h3>
          <Tabla
            cabeza={['Día', 'Dictado', 'Personas']}
            numericas={[1, 2]}
            filas={p.dias.map((d) => [d.dia === p.hoy ? 'Hoy' : diaCorto(d.dia), minutos(d.segundos), num(d.personas)])}
          />
        </>
      )}
    </>
  )
}

/** Deepgram no dejó leerlo: una llave con rol Member dicta, pero no deja ver su saldo ni su uso. */
function NoSeLeyo() {
  return (
    <span className="admin-suave" title="La llave necesita rol Admin u Owner en Deepgram, o Deepgram no contestó a tiempo">
      No se pudo leer
    </span>
  )
}
