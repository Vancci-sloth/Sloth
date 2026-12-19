import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import { Desplegable } from './Desplegable'
import { Icono } from './Iconos'
import { useSondeo } from './recordado'

/**
 * La vigía en el grupo de WhatsApp (`server/vigia-whatsapp.ts`): vincular WhatsApp Web una vez con el código QR, elegir
 * el grupo de los usuarios de Sloth y ver cuándo lo leyó por última vez. Solo lee: nunca escribe en el grupo. Va en la
 * parte de la vigía que solo ve el creador.
 */

/** Lo que dice `GET /api/vigia/whatsapp` (`EstadoWhatsapp` en el servidor). */
interface EstadoWhatsapp {
  conectado: boolean
  grupo?: string
  ultimaLectura?: number
  error?: string
  conectando?: boolean
  leyendo?: boolean
  navegador?: string
}

const fecha = (ms: number) => new Date(ms).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function VigiaWhatsapp() {
  const { estado: e, error, recibir, setError } = useSondeo<EstadoWhatsapp>('/api/vigia/whatsapp', (x) => (x?.conectando ? 2000 : x?.leyendo ? 5000 : 0))
  const [grupos, setGrupos] = useState<string[]>()
  const [buscando, setBuscando] = useState(false)

  function buscarGrupos() {
    setBuscando(true)
    setError(undefined)
    api<{ grupos: string[] }>('/api/vigia/whatsapp/grupos')
      .then((r) => setGrupos(r.grupos), (x: Error) => setError(x.message))
      .finally(() => {
        setBuscando(false)
        void recibir(api('/api/vigia/whatsapp'))
      })
  }

  // Recién vinculado, se busca la lista para elegir el grupo sin otro clic.
  const antes = useRef(e?.conectando)
  useEffect(() => {
    if (antes.current && !e?.conectando && e?.conectado && !e.grupo) buscarGrupos()
    antes.current = e?.conectando
  }, [e?.conectando])

  const opciones = [...new Set([...(e?.grupo ? [e.grupo] : []), ...(grupos ?? [])])].map((g) => ({ value: g, label: g }))
  const fallo = error ?? e?.error
  return (
    <div className="item">
      <div className="fila">
        <span className="logo" aria-hidden>
          <Icono de="personas" />
        </span>
        <div className="fila-nombre">
          <strong>Grupo de WhatsApp</strong>
          <span>
            {e?.conectado
              ? e.grupo
                ? `Lee «${e.grupo}»${e.ultimaLectura ? ` · última lectura: ${fecha(e.ultimaLectura)}` : ' · aún sin leer'}`
                : 'Elige el grupo de los usuarios de Sloth.'
              : 'Lee las quejas del grupo de usuarios para avisar cuando Flow o la voz fallan. Solo lee: nunca escribe.'}
          </span>
        </div>
        {e?.conectando ? (
          <span className="estado moviendo">Escanea el código en la ventana de {e.navegador ?? 'Edge'}…</span>
        ) : e?.leyendo || buscando ? (
          <span className="estado moviendo">Leyendo WhatsApp…</span>
        ) : e?.conectado ? (
          <span className="estado">Vinculado</span>
        ) : (
          e && (
            <button className="primary" onClick={() => void recibir(api('/api/vigia/whatsapp/conectar', {}))}>
              Conectar WhatsApp
            </button>
          )
        )}
      </div>
      {e?.conectando && (
        <p className="muted small fila-extra">
          En tu celular abre WhatsApp → Dispositivos vinculados → Vincular un dispositivo, y escanea el código de la ventana. Se cierra sola cuando aparecen tus chats.
        </p>
      )}
      {e?.conectado && !e.conectando && (
        <div className="fila-extra">
          <div className="opcion-fila">
            {opciones.length ? (
              <Desplegable
                campo
                nombre="Grupo"
                valor={e.grupo ?? ''}
                vacio="Elige el grupo"
                disabled={buscando}
                opciones={opciones}
                onCambio={(nombre) => void recibir(api('/api/vigia/whatsapp/grupo', { nombre }))}
              />
            ) : (
              <span className="muted small una-linea">Aún no eliges el grupo.</span>
            )}
            {!buscando && (
              <button className="link small" title="Abre WhatsApp Web sin ventana y lee los nombres de tus chats. Tarda unos segundos." onClick={buscarGrupos}>
                {grupos ? 'Volver a buscar' : e.grupo ? 'Cambiar de grupo' : 'Buscar mis chats'}
              </button>
            )}
          </div>
        </div>
      )}
      {fallo && !e?.conectando && <p className="bad small fila-extra">{fallo}</p>}
    </div>
  )
}
