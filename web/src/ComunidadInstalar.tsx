import { useEffect, useState } from 'react'
import type { Comunidad3D, Modelo3DComunidad, PublicacionComunidad } from '../../shared/types'
import { api, ErrorApi } from './api'
import { Icono } from './ComunidadBase'
import { type Instalado, TrasInstalar } from './Estilos'
import { ApoyarParaInstalar } from './Tienda'

/**
 * El estilo de una publicación de Estilos: instalarlo, o ponerlo al día si ya lo tienes de aquí y su paquete cambió.
 */
export function ParaInstalar(props: { p: PublicacionComunidad; nombre: string; suya: boolean; enVisor?: boolean; sinApoyo?: number; onApoyo?(): void; onCambio?(p: PublicacionComunidad): void }) {
  const { p, nombre, suya, enVisor } = props
  const [invitar, setInvitar] = useState(false)
  const llave = p.adjuntos.find((a) => a.tipo === 'estilo')?.llave
  const [mio, setMio] = useState<{ llave?: string } | null | undefined>(undefined)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [instalado, setInstalado] = useState<Instalado | null>(null)
  useEffect(() => {
    api<{ origen?: { publicacion?: string; llave?: string } }[]>('/api/estilos').then(
      (l) => setMio(l.find((e) => e.origen?.publicacion === p.id)?.origen ?? null),
      () => setMio(null)
    )
  }, [p.id, instalado])
  async function instalar() {
    if (props.sinApoyo !== undefined) return setInvitar(true)
    setOcupado(true)
    setError('')
    try {
      setInstalado(await api<Instalado>('/api/comunidad/estilo/instalar', { publicacion: p.id }))
    } catch (e) {
      if (e instanceof ErrorApi && e.status === 402) setInvitar(true)
      else setError(e instanceof Error ? e.message : String(e))
    } finally {
      setOcupado(false)
    }
  }
  async function conforme() {
    setOcupado(true)
    setError('')
    try {
      props.onCambio?.(await api<PublicacionComunidad>(`/api/comunidad/p/${p.id}/conforme`, {}))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setOcupado(false)
    }
  }
  const alDia = !!mio && mio.llave === llave
  const como = p.incompleto
    ? `Le falta completar: ${p.incompleto.join('; ')}. ${suya ? 'Mientras tanto no sale en la tienda: complétalo con «Compartir» en su card.' : 'Su autor lo tiene que completar.'}`
    : p.porAprobar
    ? p.publicaAun
      ? suya
        ? 'Tu versión nueva está en revisión. Mientras tanto la comunidad sigue viendo la de antes, y cuando se apruebe esta la reemplaza. Si le falta algo, te lo dice aquí abajo, en los comentarios.'
        : 'Versión nueva sin aprobar: los demás siguen viendo la de antes.'
      : suya
        ? 'En revisión: solo lo ven tú y el creador de La Fábrica. La Fábrica lo lee solo: si cumple todo se aprueba, y si le falta algo te lo dice aquí abajo, en los comentarios; para mandar el arreglo, «Compartir» otra vez en su card. Cuando se apruebe, te llega un aviso a la campana.'
        : 'Aún no lo apruebas: nadie más lo ve.'
    : p.preaprobada && suya
      ? 'Pre-aprobado por La Fábrica: le hizo la prueba, le completó lo que faltaba y le arregló sus errores, y ya lo ve toda la comunidad. Si te gusta así, «Así está bien». Si no, cámbialo y pulsa «Compartir» en su card: mientras se revisa tu versión, la comunidad sigue viendo esta.'
    : alDia
      ? 'Ya está en tus estilos.'
      : mio
        ? 'Hay una versión nueva.'
        : props.sinApoyo !== undefined && !suya
          ? 'Instalarlo es para quienes apoyan a La Fábrica.'
          : 'Sale entre tus estilos, como uno tuyo.'
  const boton = mio !== undefined && !alDia && !suya && (
    <button className={enVisor ? 'visor-boton' : 'com-boton ok'} disabled={ocupado} onClick={() => void instalar()}>
      <Icono de="descargar" /> {ocupado ? 'Instalando…' : mio ? 'Actualizar' : 'Instalar'}
    </button>
  )
  return (
    <div className={enVisor ? 'visor-instalar' : 'com-instalar'}>
      {enVisor ? (
        boton
      ) : (
        <span className="com-instalar-icono">
          <Icono de="claqueta" />
        </span>
      )}
      <div className="com-instalar-texto">
        {!enVisor && <strong>{nombre}</strong>}
        <span className={p.incompleto ? 'com-falta' : undefined}>{como}</span>
        {error && <span className="com-instalar-error">{error}</span>}
      </div>
      {!enVisor && boton}
      {p.preaprobada && suya && props.onCambio && (
        <button className={enVisor ? 'visor-boton' : 'com-boton ok'} disabled={ocupado} title="Queda aprobado tal como lo dejó La Fábrica" onClick={() => void conforme()}>
          <Icono de="palomita" /> Así está bien
        </button>
      )}
      {instalado && <TrasInstalar r={instalado} onCerrar={() => setInstalado(null)} />}
      {invitar && <ApoyarParaInstalar nombre={nombre} estilos={props.sinApoyo} onListo={() => (setInvitar(false), props.onApoyo?.())} onCerrar={() => setInvitar(false)} />}
    </div>
  )
}

/** El modelo 3D de una publicación de Modelos 3D: instalarlo en tu biblioteca mientras apoyas. */
export function ModeloParaInstalar({ p, nombre, suya }: { p: PublicacionComunidad; nombre: string; suya: boolean }) {
  const [esta, setEsta] = useState<{ apoya: boolean; m?: Modelo3DComunidad } | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const [invitar, setInvitar] = useState(false)
  const mirar = () =>
    api<Comunidad3D>('/api/modelos3d/comunidad').then(
      (c) => setEsta({ apoya: c.apoya, m: c.modelos.find((m) => m.comunidad.publicacion === p.id) }),
      () => setEsta({ apoya: true })
    )
  useEffect(() => void mirar(), [p.id])
  async function instalar() {
    if (esta && !esta.apoya) return setInvitar(true)
    setOcupado(true)
    setError('')
    try {
      const r = await api<{ saltados: { por: string }[] }>('/api/modelos3d/comunidad/instalar', { publicacion: p.id })
      if (r.saltados[0]) setError(r.saltados[0].por)
      await mirar()
    } catch (e) {
      if (e instanceof ErrorApi && e.status === 402) setInvitar(true)
      else setError(e instanceof Error ? e.message : String(e))
    } finally {
      setOcupado(false)
    }
  }
  const id = p.adjuntos.find((a) => a.tipo === 'modelo')?.modelo?.id
  const tuyo = suya || !!esta?.m?.suyo
  const como = p.porAprobar
    ? suya
      ? 'En revisión: solo lo ven tú y el creador de La Fábrica. Cuando lo apruebe, te llega un aviso a la campana.'
      : 'Aún no lo apruebas: nadie más lo ve. Míralo en su vuelta y, si quieres probarlo, instálalo antes.'
    : tuyo
      ? 'Es tuyo: ya está en tu biblioteca.'
      : esta?.m?.instalado
        ? `Ya está en tu biblioteca: pídeselo a tu agente por su nombre, ${id ?? nombre}.`
        : esta && !esta.apoya
          ? 'Instalarlo es para quienes apoyan a La Fábrica.'
          : 'Sale en tu biblioteca de «Modelos 3D» y tu agente lo usa en tus videos.'
  const puede = !!esta && !tuyo && !esta.m?.instalado && (!p.porAprobar || !suya)
  return (
    <div className="com-instalar">
      <span className="com-instalar-icono">
        <Icono de="cubo" />
      </span>
      <div className="com-instalar-texto">
        <strong>{nombre}</strong>
        <span>{como}</span>
        {error && <span className="com-instalar-error">{error}</span>}
      </div>
      {puede && (
        <button className="com-boton ok" disabled={ocupado} onClick={() => void instalar()}>
          <Icono de="descargar" /> {ocupado ? 'Instalando…' : 'Instalar'}
        </button>
      )}
      {invitar && <ApoyarParaInstalar nombre={nombre} modelo onListo={() => (setInvitar(false), void mirar())} onCerrar={() => setInvitar(false)} />}
    </div>
  )
}
