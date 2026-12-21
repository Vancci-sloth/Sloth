import { type ReactNode, useEffect, useState } from 'react'
import type { Opciones as Datos, NavegadorDeFuera } from '../../shared/types'
import { api } from './api'
import { encender, encendido, notificar, sonar, usePermiso } from './avisos'
import { Picker } from './Composer'
import { Icono } from './Iconos'
import { discoLleno } from './items'
import { Logo } from './Logos'
import { ponerTema, TEMAS, type Tema, useTema } from './temas'
import { ALLA } from './web'

export function Grupo({ titulo, extra, nota, children }: { titulo: string; extra?: ReactNode; nota?: string; children: ReactNode }) {
  return (
    <section className="grupo">
      <div className="grupo-titulo">
        <h2>{titulo}</h2>
        {extra}
      </div>
      <div className="panel">{children}</div>
      {nota && <p className="grupo-nota">{nota}</p>}
    </section>
  )
}

/**
 * El error de una fila. Con el disco lleno, lo que dicen npm o Node no se entiende: se cambia por qué pasó y un botón a
 * Espacio en disco, y el texto de antes queda al pasar el ratón.
 */
export function Fallo({ error, className = '' }: { error?: string; className?: string }) {
  if (!error) return null
  if (!discoLleno(error)) return <p className={`bad small fila-extra ${className}`}>{error}</p>
  return (
    <p className={`bad small fila-extra ${className}`} title={error}>
      Tu disco está lleno y no cupo lo que había que descargar. Libera espacio y vuelve a intentarlo.{' '}
      <a href="#/opciones/equipo/disco">Ir a Espacio en disco</a>
    </p>
  )
}

/** Las llaves de API que usa Sloth: para qué es cada una y dónde se saca. `logo`, si no es el de su id. */
const LLAVES: Record<'youtube' | 'meta' | 'pexels' | 'pixabay', { nombre: string; para: string; url: string; logo?: string; ayuda: ReactNode }> = {
  youtube: {
    nombre: 'YouTube',
    para: 'Opcional. En Ideas, la fecha y los comentarios de todos los outliers, en segundos',
    url: 'https://console.cloud.google.com/apis/credentials',
    ayuda: (
      <>
        Es gratis: en{' '}
        <a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">
          Google Cloud
        </a>{' '}
        activa «YouTube Data API v3» y crea una llave en Credenciales. Sin ella, Ideas saca las fechas solo de los 30 mejores outliers, uno por uno.
        Para subir videos, conecta tu canal en Redes → YouTube; esta llave solo consulta.
      </>
    )
  },
  // Las dos de stock (`video-base/scripts/stock.py`): gratis, y sin ellas los estilos siguen con IA o lo de siempre.
  pexels: {
    nombre: 'Pexels',
    para: 'Opcional y gratis. Fotos y clips reales de lugares, objetos y gente en tus videos, sin gastar créditos de IA',
    url: 'https://www.pexels.com/api/',
    ayuda: (
      <>
        Es gratis: entra o crea tu cuenta en Pexels, abre{' '}
        <a href="https://www.pexels.com/api/" target="_blank" rel="noreferrer">
          su página de la API
        </a>
        , pide tu llave y pégala aquí. Deja 200 búsquedas por hora; Sloth guarda lo que baja y anota en cada video quién hizo cada foto o clip.
      </>
    )
  },
  pixabay: {
    nombre: 'Pixabay',
    para: 'Opcional y gratis. Más fotos y clips de stock, cuando en Pexels no está lo que pide el video',
    url: 'https://pixabay.com/api/docs/',
    ayuda: (
      <>
        Es gratis: entra o crea tu cuenta en Pixabay y copia tu llave de{' '}
        <a href="https://pixabay.com/api/docs/" target="_blank" rel="noreferrer">
          su página de la API
        </a>{' '}
        (sale en «Parameters», junto a «key»). Deja 100 búsquedas por minuto.
      </>
    )
  },
  // No es el token de la nube, que publica: este lee, con inicio de sesión con Facebook.
  meta: {
    nombre: 'Instagram (Meta)',
    para: 'Opcional. En Ideas, los Reels de otras cuentas y los tuyos, con sus vistas',
    url: 'https://developers.facebook.com/tools/debug/accesstoken/',
    logo: 'instagram',
    ayuda: (
      <>
        Es un token de la API de Meta, distinto del que publica:
        <br />
        1. Vincula una Página de Facebook a tu cuenta de Instagram, que tiene que ser profesional (en Instagram: Editar perfil → Página).
        <br />
        2. En{' '}
        <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer">
          developers.facebook.com
        </a>
        , en tu app de Meta, añade «Inicio de sesión con Facebook».
        <br />
        3. En el{' '}
        <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noreferrer">
          Graph API Explorer
        </a>
        , elige tu app, marca instagram_basic, instagram_manage_insights, pages_show_list, pages_read_engagement y business_management, y pulsa «Generate Access Token».
        <br />
        4. Alárgalo a 60 días en el{' '}
        <a href="https://developers.facebook.com/tools/debug/accesstoken/" target="_blank" rel="noreferrer">
          depurador de tokens
        </a>{' '}
        («Extend Access Token») y pégalo aquí.
        <br />
      </>
    )
  }
}

/** Una llave de API. La app no trae ninguna: cada computadora pone la suya, y se prueba antes de guardarla. */
export function Llave({ id }: { id: keyof typeof LLAVES }) {
  const l = LLAVES[id]
  const [datos, setDatos] = useState<Datos | null>(null)
  const [llave, setLlave] = useState('')
  const [pegando, setPegando] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api<Datos>('/api/opciones').then(setDatos, (e) => setError(e.message))
  }, [])

  function guardar(valor: string | null) {
    setOcupado(true)
    setError('')
    api<Datos>(`/api/opciones/${id}`, { llave: valor })
      .then((d) => (setDatos(d), setLlave(''), setPegando(false)))
      .catch((e) => setError(e.message))
      .finally(() => setOcupado(false))
  }

  function elegir(que: string) {
    if (que === 'cambiar') setPegando(true)
    if (que === 'ver') window.open(l.url, '_blank', 'noreferrer')
    if (que === 'quitar') guardar(null)
  }

  // Con el servidor sin reiniciar, aún no sabe de la llave de YouTube: se ve como sin poner.
  const g = datos?.[id]
  // El token de Meta caduca: se avisa una semana antes, como el de la nube en las Redes.
  const caduca = id === 'meta' ? datos?.meta?.caduca : undefined
  const vence =
    caduca && caduca - Date.now() < 7 * 864e5
      ? `El token ${caduca < Date.now() ? 'caducó' : 'caduca'} el ${new Date(caduca).toLocaleDateString('es-MX', { day: 'numeric', month: 'long' })}. Genera otro y pégalo con «Cambiar de llave».`
      : ''
  return (
    <div className="item">
      <div className="fila">
        <Logo de={l.logo ?? id} nombre={l.nombre} />
        <div className="fila-nombre">
          <strong>{l.nombre}</strong>
          <span>{l.para}</span>
        </div>
        {!datos ? (
          <span className="muted small">{error ? '' : 'Mirando…'}</span>
        ) : g ? (
          <Picker
            className="acciones"
            label={<span className="estado mono">…{g.final}</span>}
            value=""
            disabled={ocupado}
            groups={[
              {
                label: 'Llave',
                options: [
                  { value: 'cambiar', label: 'Cambiar de llave' },
                  { value: 'ver', label: 'Ver tus llaves ↗' },
                  { value: 'quitar', label: 'Quitar' },
                ],
              },
            ]}
            onChange={elegir}
          />
        ) : (
          !pegando && (
            <button className="primary" onClick={() => setPegando(true)}>
              Añadir llave
            </button>
          )
        )}
      </div>
      {pegando && (
        <form className="fila-extra" onSubmit={(e) => (e.preventDefault(), llave.trim() && guardar(llave))}>
          <div className="opcion-fila">
            <input type="password" autoFocus placeholder="Pega tu llave" value={llave} onChange={(e) => setLlave(e.target.value)} autoComplete="off" />
            <button className="primary" disabled={ocupado || !llave.trim()}>
              {ocupado ? 'Probando…' : 'Guardar'}
            </button>
            <button type="button" className="ghost" onClick={() => (setPegando(false), setLlave(''))}>
              Cancelar
            </button>
          </div>
          <p className="muted small">{l.ayuda} Se guarda en tu usuario de esta computadora, no en la app.</p>
        </form>
      )}
      {vence && !pegando && <p className="bad small fila-extra">{vence}</p>}
      {error && <p className="bad small fila-extra">{error}</p>}
    </div>
  )
}

/**
 * Los avisos de cuando un hilo termina o te necesita mientras miras otra cosa (`avisos.ts`). En la ventana de Sloth ya
 * tienen permiso; en Edge, encenderlas se lo pide, y si lo niega se dice dónde dárselo.
 */
export function Avisos() {
  const [permiso, setPermiso] = usePermiso()
  const [quiere, setQuiere] = useState(() => encendido('notificaciones'))
  const [sonido, setSonido] = useState(() => encendido('sonido'))
  // Lo que se enseña debajo: cómo darle el permiso, tras intentarlo sin él; qué mirar en Windows, tras la de prueba.
  const [ayuda, setAyuda] = useState<'permiso' | 'windows' | null>(null)
  const activas = quiere && permiso === 'granted'

  // Encenderlas manda una de prueba, como encender el sonido lo hace sonar: así no hacen falta botones para probar.
  async function cambiar(si: boolean) {
    encender('notificaciones', si)
    setQuiere(si)
    setAyuda(null)
    if (!si || permiso === 'sin-api') return
    const p = permiso === 'default' ? await Notification.requestPermission() : permiso
    setPermiso(p)
    if (p !== 'granted') return setAyuda('permiso')
    void notificar({ titulo: 'Así avisa Sloth', cuerpo: 'Cuando un hilo termine mientras miras otra cosa.', ids: [] })
    setAyuda('windows')
  }

  return (
    <div className="item">
      <div className="fila">
        <span className="logo" aria-hidden>
          <Icono de="campana" />
        </span>
        <div className="fila-nombre">
          <strong>Cuando un hilo termina o hay un anuncio</strong>
          <span>Te avisa si estás en otra cosa; la notificación abre el hilo o el anuncio.</span>
        </div>
        {permiso === 'denied' && <span className="estado falta">Bloqueadas en Edge</span>}
        <Interruptor on={activas} disabled={permiso === 'sin-api'} onCambiar={cambiar} etiqueta="Notificación" />
        <Interruptor on={sonido} onCambiar={(si) => (encender('sonido', si), setSonido(si), si && sonar())} etiqueta="Sonido" />
      </div>
      {ayuda === 'permiso' && (
        <p className="small fila-extra">
          Edge no deja avisar a Sloth. Para permitirlo, escribe <span className="mono">edge://settings/content/notifications</span> en una ventana de Edge,
          añade <span className="mono">{location.origin}</span> en «Permitir» (o quítalo de «No permitir») y vuelve aquí.
        </p>
      )}
      {ayuda === 'windows' && (
        <p className="muted small fila-extra">
          ¿No salió? Mira que Windows deje avisar a {window.sloth ? 'Sloth' : 'Microsoft Edge'} (Configuración → Sistema → Notificaciones) y que «No molestar» esté apagado.
        </p>
      )}
    </div>
  )
}

/**
 * En qué navegador de tu computadora se entra con Google (`server/chromium.ts`): el que toma Sloth o el que elijas. Solo
 * sale si hay más de uno entre los que elegir.
 */
export function NavegadorDeGoogle() {
  const [datos, setDatos] = useState<NavegadorDeFuera>()
  const [error, setError] = useState('')
  useEffect(() => {
    api<NavegadorDeFuera>('/api/navegador-de-fuera').then(setDatos, () => {})
  }, [])
  if (!datos || datos.lista.length < 2) return null
  const elegido = datos.lista.find((n) => n.exe === datos.elegido)
  const elegir = (exe: string) => {
    setError('')
    api<NavegadorDeFuera>('/api/navegador-de-fuera', { exe: exe || null }).then(setDatos, (e) => setError(e.message))
  }
  return (
    <Grupo
      titulo="Navegador"
      nota="Google no deja iniciar sesión dentro de una app: ese paso se da en un navegador de tu computadora, con un perfil aparte del tuyo, y la sesión pasa a Sloth. Si lo cambias, puede que Google te pida entrar otra vez en Voz y en Flow."
    >
      <div className="item">
        <div className="fila">
          <span className="logo" aria-hidden>
            <Icono de="globo" />
          </span>
          <div className="fila-nombre">
            <strong>Para entrar con Google</strong>
            <span>{elegido ? `Siempre en ${elegido.nombre}.` : `Lo elige Sloth: ahora, ${datos.automatico}.`}</span>
          </div>
          <Picker
            className="acciones"
            label={<span className="estado">{elegido?.nombre ?? 'Automático'}</span>}
            value={elegido?.exe ?? ''}
            groups={[{ label: 'Navegador', options: [{ value: '', label: 'Automático', detalle: datos.automatico ?? undefined }, ...datos.lista.map((n) => ({ value: n.exe, label: n.nombre }))] }]}
            onChange={elegir}
          />
        </div>
        <Fallo error={error} />
      </div>
    </Grupo>
  )
}

/** Un interruptor de encendido y apagado, con la bolita que se desliza y su nombre a la izquierda, que también lo cambia. */
export function Interruptor({ on, onCambiar, etiqueta, disabled }: { on: boolean; onCambiar(si: boolean): void; etiqueta: string; disabled?: boolean }) {
  return (
    <label className="con-interruptor">
      {etiqueta}
      <button role="switch" aria-checked={on} className={`interruptor${on ? ' on' : ''}`} disabled={disabled} onClick={() => onCambiar(!on)}>
        <span />
      </button>
    </label>
  )
}

/**
 * Desde la web: un inicio de sesión que vuelve a `localhost` (YouTube, Antigravity) no carga en este dispositivo. Pegando
 * esa dirección, la computadora la abre y termina (`/api/web/vuelta`, `server/ventanas-remotas.ts`).
 */
export function VueltaWeb() {
  const [url, setUrl] = useState('')
  const [aviso, setAviso] = useState('')
  async function mandar(ev: React.FormEvent) {
    ev.preventDefault()
    setAviso('')
    try {
      const r = await api<{ ok: boolean }>('/api/web/vuelta', { url: url.trim() })
      setAviso(r.ok ? `Listo: ${ALLA} terminó el inicio de sesión.` : 'Sloth la abrió, pero no terminó: vuelve a conectar.')
      setUrl('')
    } catch (e) {
      setAviso(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="grupo-nota vuelta-web">
      <p>Estás usando Sloth desde la web. Lo que conectar una cuenta abre en {ALLA} (su terminal o su navegador para Google) sale aquí, en el panel «En {ALLA}», abajo a la derecha.</p>
      <form onSubmit={(ev) => void mandar(ev)}>
        <input value={url} placeholder="¿Terminó en una página que no carga (localhost o 127.0.0.1)? Pega aquí su dirección" aria-label="Dirección de vuelta" onChange={(ev) => setUrl(ev.target.value)} />
        <button className="ghost small" type="submit" disabled={!url.trim()}>
          Terminar
        </button>
      </form>
      {aviso && <p className="small">{aviso}</p>}
    </div>
  )
}

/** Opciones → Apariencia: el tema de la interfaz (`temas.ts`). */
export function Apariencia() {
  const tema = useTema()
  return (
    <div className="item">
      <div className="fila">
        <div className="fila-nombre">
          <strong>Tema</strong>
          <span>{TEMAS[tema].descripcion}</span>
        </div>
        <Picker
          label={TEMAS[tema].nombre}
          nombre="Tema"
          value={tema}
          abajo
          groups={[{ label: 'Tema', options: (Object.keys(TEMAS) as Tema[]).map((t) => ({ value: t, label: TEMAS[t].nombre, detalle: t === 'sloth' ? 'el de siempre' : undefined })) }]}
          onChange={(t) => ponerTema(t as Tema)}
        />
      </div>
    </div>
  )
}
