import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import { encendido, notificar, sonar } from './avisos'
import { Desplegable } from './Desplegable'
import { Icono } from './Iconos'
import { useSondeo } from './recordado'

/**
 * La vigía en el grupo de WhatsApp (`server/vigia-whatsapp.ts`): vincular WhatsApp Web una vez con el código QR, elegir
 * el grupo de los usuarios de Sloth y ver cuántos mensajes lleva guardados (los leen los hilos: `docs/agents/whatsapp.md`)
 * y cuándo lo leyó por última vez. Solo lee: nunca escribe en el grupo. Va en la parte de la vigía que solo ve el creador.
 */

/** Lo que dice `GET /api/vigia/whatsapp` (`EstadoWhatsapp` en el servidor). */
interface EstadoWhatsapp {
  conectado: boolean
  grupo?: string
  ultimaLectura?: number
  guardados?: number
  primero?: number
  desvinculadoEn?: number
  error?: string
  conectando?: boolean
  leyendo?: boolean
  navegador?: string
}

const fecha = (ms: number) => new Date(ms).toLocaleString('es-MX', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
const dia = (ms: number) => new Date(ms).toLocaleDateString('es-MX', { day: 'numeric', month: 'short', year: 'numeric' })

/**
 * En la computadora del creador, una notificación cuando WhatsApp se desvinculó de Sloth (lo nota la vigía al leer, cada
 * 30 minutos): sin ella, el grupo deja de guardarse y nadie se entera. Una vez por cada vez; mira cada 10 minutos.
 * Pulsarla abre la vigía en Opciones.
 */
export function useAvisoWhatsapp(creador: boolean, abrir: () => void) {
  const alAbrir = useRef(abrir)
  alAbrir.current = abrir
  useEffect(() => {
    if (!creador) return
    const mirar = () =>
      api<EstadoWhatsapp>('/api/vigia/whatsapp').then(
        (e) => {
          const marca = String(e.desvinculadoEn ?? '')
          if (!e.desvinculadoEn || e.conectado || localStorage.getItem('avisos:whatsapp') === marca) return
          localStorage.setItem('avisos:whatsapp', marca)
          if (encendido('sonido')) sonar()
          void notificar({ titulo: 'WhatsApp se desvinculó de Sloth', cuerpo: 'El grupo dejó de guardarse. Vuelve a escanear el código en Opciones → Vigía de Google.', abre: 'whatsapp', ids: [] }, () => alAbrir.current())
        },
        () => {}
      )
    const inicial = setTimeout(mirar, 20_000)
    const t = setInterval(mirar, 10 * 60_000)
    return () => (clearTimeout(inicial), clearInterval(t))
  }, [creador])
}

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

  function leerAhora() {
    setError(undefined)
    void recibir(api('/api/vigia/whatsapp/leer', {}))
    // La respuesta llega al acabar de leer (la primera vez, minutos): mientras, el estado dice «Leyendo» y se sigue mirando.
    setTimeout(() => void recibir(api('/api/vigia/whatsapp')), 1500)
  }

  const opciones = [...new Set([...(e?.grupo ? [e.grupo] : []), ...(grupos ?? [])])].map((g) => ({ value: g, label: g }))
  const fallo = error ?? e?.error
  const guardados = e?.guardados ? ` · ${e.guardados.toLocaleString('es-MX')} mensajes guardados${e.primero ? ` desde el ${dia(e.primero)}` : ''}` : ''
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
                ? `Lee «${e.grupo}»${guardados}${e.ultimaLectura ? ` · última lectura: ${fecha(e.ultimaLectura)}` : ' · aún sin leer'}`
                : 'Elige el grupo de los usuarios de Sloth.'
              : 'Guarda los mensajes del grupo de usuarios para que tus hilos los lean, y avisa cuando alguien dice que Flow o la voz fallan. Solo lee: nunca escribe.'}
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
            {e.grupo && !buscando && !e.leyendo && (
              <button
                className="link small"
                title={e.guardados ? 'Guarda ya lo que llegó desde la última lectura, sin esperar a la siguiente (cada 30 minutos).' : 'La primera lectura sube por el grupo hasta donde WhatsApp tenga: puede tardar varios minutos.'}
                onClick={leerAhora}
              >
                Leer ahora
              </button>
            )}
          </div>
        </div>
      )}
      {fallo && !e?.conectando && <p className="bad small fila-extra">{fallo}</p>}
    </div>
  )
}
