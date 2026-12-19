import { useEffect, useState } from 'react'
import { NOMBRE_SERVICIO, type SenalVigia, type ServicioVigia } from '../../shared/vigia'
import { api } from './api'
import { Icono } from './Iconos'
import { VigiaWhatsapp } from './VigiaWhatsapp'

/**
 * La vigía de Google Flow y AI Studio, en Opciones → Voz e imágenes, solo en la computadora del creador (ADR 0037): cómo
 * salió el último canario, los hilos que abrió en T3 Code y lo último que dijo la gente. «Revisar ahora» corre el canario
 * (sin gastar; una vez al día, también de punta a punta).
 */

interface PasoCanario {
  servicio: ServicioVigia
  paso: string
  ok: boolean
  detalle?: string
}

interface EstadoVigia {
  creador: boolean
  canario?: { cuando: number; ok: boolean; pasos: PasoCanario[] }
  hilos: Partial<Record<ServicioVigia, { id: string; link?: string; rama: string; desde: number; senales: number }>>
  quejas: SenalVigia[]
  error?: string
  revisando: boolean
}

const cuando = (ms: number) => new Date(ms).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function VigiaOpciones() {
  const [estado, setEstado] = useState<EstadoVigia>()
  const [revisando, setRevisando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    void api<EstadoVigia>('/api/vigia').then(setEstado, (e: Error) => setError(e.message))
  }, [])

  const revisar = async () => {
    setRevisando(true)
    setError('')
    try {
      setEstado(await api<EstadoVigia>('/api/vigia/canario', {}))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setRevisando(false)
    }
  }

  if (!estado?.creador) return error ? <p className="muted small">{error}</p> : null
  const c = estado.canario
  const malos = c?.pasos.filter((p) => !p.ok) ?? []
  const hilos = Object.entries(estado.hilos) as [ServicioVigia, NonNullable<EstadoVigia['hilos'][ServicioVigia]>][]
  return (
    <>
      <div className="item">
        <div className="fila">
          <span className="logo" aria-hidden><Icono de="escudo" /></span>
          <div className="fila-nombre">
            <strong>Canario</strong>
            <span>{c ? `Revisó Flow y AI Studio el ${cuando(c.cuando)}: ${c.pasos.length} pasos.` : 'Revisa Flow y AI Studio cada 3 horas sin gastar, y una vez al día de punta a punta.'}</span>
          </div>
          {revisando || estado.revisando ? <span className="estado moviendo">Revisando…</span> : c && <span className={`estado${c.ok ? '' : ' falta'}`}>{c.ok ? 'Todo bien' : `${malos.length} con fallas`}</span>}
          <button className="boton" type="button" disabled={revisando || estado.revisando} onClick={revisar}>Revisar ahora</button>
        </div>
        {malos.length > 0 && (
          <ul className="muted small">
            {malos.map((p) => <li key={`${p.servicio}${p.paso}`}>{NOMBRE_SERVICIO[p.servicio]} · {p.paso}: {p.detalle}</li>)}
          </ul>
        )}
      </div>
      <div className="item">
        <div className="fila">
          <span className="logo" aria-hidden><Icono de="cubo" /></span>
          <div className="fila-nombre">
            <strong>Hilos de arreglo</strong>
            <span>Cuando Google cambia su página, la vigía abre un hilo en T3 Code que lo arregla y lo comprueba contra Google. No publica nada.</span>
          </div>
          {!hilos.length && <span className="estado apagado">Ninguno abierto</span>}
        </div>
        {hilos.map(([servicio, h]) => (
          <p key={servicio} className="muted small">
            {NOMBRE_SERVICIO[servicio]}: desde el {cuando(h.desde)}, {h.senales} {h.senales === 1 ? 'señal' : 'señales'}, en {h.rama}.{' '}
            {h.link && <a href={h.link} target="_blank" rel="noreferrer">Abrir el hilo</a>}
          </p>
        ))}
        {(estado.error || error) && <p className="estado falta">{estado.error || error}</p>}
      </div>
      {estado.quejas.length > 0 && (
        <div className="item">
          <div className="fila">
            <span className="logo" aria-hidden><Icono de="megafono" /></span>
            <div className="fila-nombre">
              <strong>Lo que dice la gente</strong>
              <span>Quejas de Flow o de la voz en la comunidad y en WhatsApp, del último día. Cada una hace correr el canario.</span>
            </div>
          </div>
          {estado.quejas.slice().reverse().slice(0, 5).map((q) => (
            <p key={`${q.cuando}${q.quien}`} className="muted small">{cuando(q.cuando)} · {q.quien ?? q.fuente}: «{q.mensaje.slice(0, 140)}»</p>
          ))}
        </div>
      )}
      <VigiaWhatsapp />
    </>
  )
}
