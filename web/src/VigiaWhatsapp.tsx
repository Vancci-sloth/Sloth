import { useEffect, useRef, useState } from 'react'
import { api } from './api'
import { encendido, notificar, sonar } from './avisos'
import { Desplegable, FotoOpcion, type OpcionDesplegable } from './Desplegable'
import { Icono } from './Iconos'
import { useSondeo } from './recordado'

/**
 * La vigía en los grupos de WhatsApp (`server/vigia-whatsapp.ts`): vincular WhatsApp Web una vez con el código QR, elegir
 * los grupos de los usuarios de Sloth (de tus chats o de los archivados, con su foto) y ver cuántos mensajes lleva
 * guardados de cada uno (los leen los hilos: `docs/agents/whatsapp.md`) y cuándo los leyó por última vez. Solo lee: nunca
 * escribe en un grupo. Va en la parte de la vigía que solo ve el creador.
 */

/** Lo que dice `GET /api/vigia/whatsapp` (`EstadoWhatsapp` en el servidor). */
interface EstadoWhatsapp {
  conectado: boolean
  grupos?: { nombre: string; foto?: string; guardados: number; primero?: number }[]
  ultimaLectura?: number
  desvinculadoEn?: number
  error?: string
  conectando?: boolean
  leyendo?: boolean
  navegador?: string
}

/** Un chat de `GET /api/vigia/whatsapp/grupos` (`ChatWhatsapp` en el servidor). */
interface ChatWhatsapp {
  nombre: string
  archivado?: boolean
  foto?: string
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
  const [grupos, setGrupos] = useState<ChatWhatsapp[]>()
  const [buscando, setBuscando] = useState(false)

  function buscarGrupos() {
    setBuscando(true)
    setError(undefined)
    api<{ grupos: ChatWhatsapp[] }>('/api/vigia/whatsapp/grupos')
      .then((r) => setGrupos(r.grupos), (x: Error) => setError(x.message))
      .finally(() => {
        setBuscando(false)
        void recibir(api('/api/vigia/whatsapp'))
      })
  }

  // Recién vinculado, se busca la lista para elegir los grupos sin otro clic.
  const antes = useRef(e?.conectando)
  useEffect(() => {
    if (antes.current && !e?.conectando && e?.conectado && !e.grupos?.length) buscarGrupos()
    antes.current = e?.conectando
  }, [e?.conectando])

  const elegir = (nombre: string, quitar = false) => {
    setError(undefined)
    void recibir(api('/api/vigia/whatsapp/grupo', { nombre, quitar }))
  }

  function leerAhora() {
    setError(undefined)
    void recibir(api('/api/vigia/whatsapp/leer', {}))
    // La respuesta llega al acabar de leer (la primera vez, minutos): mientras, el estado dice «Leyendo» y se sigue mirando.
    setTimeout(() => void recibir(api('/api/vigia/whatsapp')), 1500)
  }

  // Para añadir: los chats que aún no lee, con su foto, en dos grupos: los de la lista y los archivados.
  const elegidos = e?.grupos ?? []
  const libres = (grupos ?? []).filter((c) => !elegidos.some((g) => g.nombre === c.nombre))
  const opcion = (c: ChatWhatsapp): OpcionDesplegable => ({ value: c.nombre, label: c.nombre, imagen: c.foto ?? '' })
  const opciones = [
    { label: 'Chats', options: libres.filter((c) => !c.archivado).map(opcion) },
    { label: 'Archivados', options: libres.filter((c) => c.archivado).map(opcion) }
  ].filter((g) => g.options.length)
  const fallo = error ?? e?.error
  return (
    <div className="item">
      <div className="fila">
        <span className="logo" aria-hidden>
          <Icono de="personas" />
        </span>
        <div className="fila-nombre">
          <strong>Grupos de WhatsApp</strong>
          <span>
            {e?.conectado
              ? elegidos.length
                ? `Lee ${elegidos.length === 1 ? `«${elegidos[0].nombre}»` : `${elegidos.length} grupos`}${e.ultimaLectura ? ` · última lectura: ${fecha(e.ultimaLectura)}` : ' · aún sin leer'}`
                : 'Elige los grupos de los usuarios de Sloth.'
              : 'Guarda los mensajes de los grupos de usuarios para que tus hilos los lean, y avisa cuando alguien dice que Flow o la voz fallan. Solo lee: nunca escribe.'}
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
          {elegidos.length > 0 && (
            <ul className="whatsapp-grupos">
              {elegidos.map((g) => (
                <li key={g.nombre}>
                  <FotoOpcion src={g.foto} />
                  <span className="una-linea">{g.nombre}</span>
                  <span className="muted small una-linea">{g.guardados ? `${g.guardados.toLocaleString('es-MX')} mensajes${g.primero ? ` desde el ${dia(g.primero)}` : ''}` : 'aún sin leer'}</span>
                  <button className="link small" aria-label={`Dejar de leer «${g.nombre}»`} title="Dejar de leer este grupo. Lo guardado se queda." onClick={() => elegir(g.nombre, true)}>
                    <Icono de="cerrar" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="opcion-fila">
            {opciones.length > 0 && (
              <Desplegable campo nombre="Añadir un grupo" valor="" vacio="Añadir un grupo" buscar="Buscar chat" disabled={buscando} opciones={opciones} onCambio={(nombre) => elegir(nombre)} />
            )}
            {!buscando && (
              <button className="link small" title="Abre WhatsApp Web sin ventana y lee tus chats, también los archivados, con su foto. Tarda unos segundos." onClick={buscarGrupos}>
                {grupos ? 'Volver a buscar' : elegidos.length ? 'Añadir otro grupo' : 'Buscar mis chats'}
              </button>
            )}
            {elegidos.length > 0 && !buscando && !e.leyendo && (
              <button
                className="link small"
                title={elegidos.every((g) => g.guardados) ? 'Guarda ya lo que llegó desde la última lectura, sin esperar a la siguiente (cada 30 minutos).' : 'La primera lectura de un grupo sube hasta donde WhatsApp tenga: puede tardar varios minutos.'}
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
