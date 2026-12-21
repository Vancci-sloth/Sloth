import { BotonMedios } from './Medios'
import { useEffect, useRef, useState } from 'react'
import type { Card, EstadoVoz, ProveedorVoz, VozApi } from '../../shared/types'
import { lineaVoz, MOTORES, motorDe } from '../../shared/voz'
import { api } from './api'
import { Picker } from './Composer'
import { ElegirVoz, itemsDeVoz, type Musica } from './ElegirVoz'
import { Logo } from './Logos'
import { useSondeo } from './recordado'
import { claveEscrita } from './Respaldo'

/**
 * La voz en la interfaz (`server/voz/`): conectar la cuenta de Google para AI Studio y poner las llaves de Fish Audio y
 * ElevenLabs (Opciones → Voz) y, en el compositor de un video, elegir entre mandar tu voz o que el agente la genere con
 * una de ellas. Lo elegido va en la línea `Voz:` del primer mensaje (`lineaVoz`, `shared/voz.ts`).
 *
 * Las voces de Sloth (Voices Cloning, el proveedor socio) usan la clave personal de la cuenta de Sloth: sus voces se
 * eligen en el menú «Voz» (`ElegirVoz.tsx`), y en Opciones «Abrir sus funciones…» abre su ventana para lo demás
 * (`embed.js`, un iframe suyo encima de Sloth) con el pase que pide el servidor; la voz que eliges o clonas ahí queda
 * en el menú (`vc:<id>`).
 */

/** El script de su ventana. Solo se carga al abrirla. */
const EMBED = 'https://www.voicescloning.art/embed.js'

/** Lo que devuelve su ventana (`embed.js`): la voz elegida, o lo que hizo una de «Otras funciones». */
interface VozElegida {
  voice_id: string
  name?: string
  provider?: string
}
interface ResultadoVc {
  kind: 'clone' | 'dialogue' | 'studio' | 'transcribe'
  voice_id?: string
  name?: string
}
interface VoiceWidget {
  open(o: { token: string; view?: 'menu' | 'voices' | 'functions'; language?: string; title?: string; onSelectVoice?(v: VozElegida): void; onResult?(r: ResultadoVc): void; onClose?(): void }): void
}
declare global {
  interface Window {
    VoiceWidget?: VoiceWidget
  }
}

let cargandoWidget: Promise<VoiceWidget> | undefined
function widget(): Promise<VoiceWidget> {
  if (window.VoiceWidget) return Promise.resolve(window.VoiceWidget)
  cargandoWidget ??= new Promise<VoiceWidget>((ok, mal) => {
    const s = document.createElement('script')
    s.src = EMBED
    s.async = true
    s.onload = () => (window.VoiceWidget ? ok(window.VoiceWidget) : mal(new Error('La ventana de voces de Sloth no cargó.')))
    s.onerror = () => {
      cargandoWidget = undefined
      s.remove()
      mal(new Error('No se pudo abrir la ventana de voces de Sloth: revisa tu internet.'))
    }
    document.head.append(s)
  })
  return cargandoWidget
}

/** La opción del menú que abre la ventana de Voices Cloning, que no es ninguna voz. */
const ABRIR_VC = ' voices-cloning'

/** El estado de la voz. Mientras esperas en Edge (o Chrome), se vuelve a preguntar cada 2 s; mientras se instala la voz local, cada 3. */
export function useVoz() {
  const { estado, error, recibir, poner: setEstado, setError } = useSondeo<EstadoVoz>('/api/voz', (e) => (e?.conectando ? 2000 : e?.local?.instalando ? 3000 : 0))
  /** Lo de Fish Audio y ElevenLabs: devuelve la promesa y falla si falla, para que su fila diga por qué. */
  const aProveedor = (p: Promise<EstadoVoz>) => p.then((e) => void setEstado(e))
  const [errorVc, setErrorVc] = useState('')
  /**
   * Abre la ventana de Voices Cloning y da la voz que eliges en ella (`vc:<id>`), o la que clonas; nada si la cierras sin
   * elegir. La guarda antes para el menú, así ya sale con su nombre.
   */
  const abrirVc = async (view: 'voices' | 'menu' = 'voices'): Promise<string | undefined> => {
    setErrorVc('')
    try {
      const [{ token }, w] = await Promise.all([api<{ token: string }>('/api/voz/vc/sesion', {}), widget()])
      return await new Promise<string | undefined>((ok) => {
        const guardarla = (voz: VozElegida, clonada: boolean) =>
          api<EstadoVoz>('/api/voz/vc/elegida', { voz, clonada }).then(
            (e) => (setEstado(e), ok(`vc:${voz.voice_id}`)),
            (x: Error) => (setErrorVc(x.message), ok(undefined))
          )
        w.open({
          token,
          view,
          language: 'es',
          title: 'Voces de Sloth',
          onSelectVoice: (v) => void guardarla(v, false),
          onResult: (r) => void (r.kind === 'clone' && r.voice_id ? guardarla({ voice_id: r.voice_id, name: r.name }, true) : undefined),
          onClose: () => ok(undefined)
        })
      })
    } catch (x) {
      setErrorVc(x instanceof Error ? x.message : String(x))
      return undefined
    }
  }
  return {
    estado,
    error: error ?? estado?.error,
    abrirVc,
    errorVc,
    quitarVc: (id: string) => aProveedor(api('/api/voz/vc/quitar', { id })),
    releerVc: () => aProveedor(api('/api/voz/vc', {})),
    claveSloth: async (clave: string) => {
      await api('/api/licencia/clave', { clave })
      claveEscrita()
      await aProveedor(api('/api/voz/vc', {}))
    },
    conectar: () => void recibir(api('/api/voz/conectar', {})),
    /** Abre en Edge la página de Google para verificar la cuenta, cuando le negó la voz. */
    verificar: () => void recibir(api('/api/voz/verificar', {})),
    // Devuelve la promesa, y falla si falla, para el aviso de Google Flow; el error queda también aquí.
    desconectar: () =>
      api<EstadoVoz>('/api/voz/desconectar', {}).then(
        (e) => void (setEstado(e), setError(undefined)),
        (x: Error) => {
          setError(x.message)
          throw x
        }
      ),
    llave: (p: ProveedorVoz, llave: string | null) => aProveedor(api(`/api/voz/${p}/llave`, { llave })),
    releer: (p: ProveedorVoz) => aProveedor(api(`/api/voz/${p}/voces`, {})),
    /** Clona tu voz y devuelve el estado nuevo, con ella entre las tuyas. */
    clonar: async (p: ProveedorVoz, nombre: string, audio: File): Promise<EstadoVoz> => {
      const q = new URLSearchParams({ nombre, archivo: audio.name })
      const r = await fetch(`/api/voz/${p}/clonar?${q}`, { method: 'POST', headers: { 'content-type': audio.type || 'audio/wav' }, body: audio })
      const datos = await r.json().catch(() => ({ error: `El servidor respondió ${r.status}` }))
      if (!r.ok) throw new Error(datos.error ?? `El servidor respondió ${r.status}`)
      setEstado(datos)
      return datos
    },
    /** Una voz hallada buscando en la biblioteca de Fish Audio: queda en el menú con su nombre. */
    elegirDeBiblioteca: (p: ProveedorVoz, v: VozApi) => aProveedor(api(`/api/voz/${p}/elegir`, { voz: v })),
    /** Una voz del catálogo de Voices Cloning elegida en el menú: queda entre las suyas, con su muestra. */
    elegirVc: (v: VozApi) => aProveedor(api('/api/voz/vc/elegida', { voz: { voice_id: v.id, name: v.nombre, provider: v.de, descripcion: v.descripcion, muestra: v.muestra } })),
    /** Clona tu voz en Voices Cloning con su API (sin su ventana) y devuelve el estado nuevo, con ella primero. */
    clonarVc: async (nombre: string, audio: File): Promise<EstadoVoz> => {
      const q = new URLSearchParams({ nombre, archivo: audio.name })
      const r = await fetch(`/api/voz/vc/clonar?${q}`, { method: 'POST', headers: { 'content-type': audio.type || 'audio/webm' }, body: audio })
      const datos = await r.json().catch(() => ({ error: `El servidor respondió ${r.status}` }))
      if (!r.ok) throw new Error(datos.error ?? `El servidor respondió ${r.status}`)
      setEstado(datos)
      return datos
    },
    /** Quita una voz tuya guardada en esta computadora (`tuya-…`), con su grabación. */
    quitarTuya: (p: ProveedorVoz, id: string) => aProveedor(api(`/api/voz/${p}/quitar`, { id })),
    /** La voz gratis en esta computadora (Chatterbox): bajarlo, quitarlo, clonar y quitar una voz tuya. */
    instalarLocal: () => aProveedor(api('/api/voz/local/instalar', {})),
    quitarLocal: () => aProveedor(api('/api/voz/local/quitar', {})),
    borrarLocal: (id: string) => aProveedor(api('/api/voz/local/borrar', { id })),
    /** Con qué voz sale la tuya local si Chatterbox no está o falla: la que estaba elegida antes. */
    respaldoLocal: (id: string, respaldo: string) => aProveedor(api('/api/voz/local/respaldo', { id, respaldo })),
    /** Guarda tu voz de una grabación y devuelve el estado nuevo, con ella primero. `respaldo`: la que estaba elegida. */
    clonarLocal: async (nombre: string, audio: File, respaldo?: string): Promise<EstadoVoz> => {
      const q = new URLSearchParams({ nombre, ...(respaldo ? { respaldo } : {}) })
      const r = await fetch(`/api/voz/local/clonar?${q}`, { method: 'POST', headers: { 'content-type': audio.type || 'audio/webm' }, body: audio })
      const datos = await r.json().catch(() => ({ error: `El servidor respondió ${r.status}` }))
      if (!r.ok) throw new Error(datos.error ?? `El servidor respondió ${r.status}`)
      setEstado(datos)
      return datos
    }
  }
}

export type UsoVoz = ReturnType<typeof useVoz>

const PROVEEDORES: ProveedorVoz[] = ['fish', 'elevenlabs', 'vibi', 'groq']

/**
 * ¿Se puede generar con esta voz? La de AI Studio, con la cuenta; la de Fish Audio o ElevenLabs, con su llave; la de
 * Voices Cloning, si Sloth la ofrece aquí; la tuya local, con Chatterbox instalado o, si no, con su respaldo.
 */
export function vozPosible(e: EstadoVoz | undefined, voz: string): boolean {
  if (!voz || !e || voz === ABRIR_VC) return false
  const { motor, id } = motorDe(voz)
  if (motor === 'local') {
    const v = e.local?.voces.find((x) => x.id === id)
    return !!v && (!!e.local.instalado || (!!v.respaldo && vozPosible(e, v.respaldo)))
  }
  return motor === 'ai-studio' ? !!e.cuenta : motor === 'vc' ? !!e.vc?.disponible : !!e.motores?.[motor]?.llave
}

/** El nombre con que se ve una voz: el de AI Studio tal cual; el de los demás, el de su biblioteca (o el que elegiste). */
export function nombreDeVoz(e: EstadoVoz | undefined, voz: string): string {
  const { motor, id } = motorDe(voz)
  if (motor === 'ai-studio') return voz
  return (motor === 'vc' ? e?.vc?.voces : motor === 'local' ? e?.local?.voces : e?.motores?.[motor]?.voces)?.find((v) => v.id === id)?.nombre ?? id
}

/** «9,878 créditos», los que te quedan de Voices Cloning. */
const creditosVc = (e: EstadoVoz | undefined) => (typeof e?.vc?.creditos === 'number' ? `${e.vc.creditos.toLocaleString('es-MX')} créditos` : '')

/** «Fola · AI Studio», «Mi voz · Fish Audio». La tuya local sin Chatterbox dice con cuál sale. */
const etiqueta = (e: EstadoVoz | undefined, voz: string) => {
  const { motor, id } = motorDe(voz)
  const respaldo = motor === 'local' && !e?.local?.instalado ? e?.local?.voces.find((v) => v.id === id)?.respaldo : undefined
  return `${nombreDeVoz(e, voz)} · ${motor === 'ai-studio' ? 'AI Studio' : MOTORES[motor]}${respaldo ? ` (sin instalar: sale con ${nombreDeVoz(e, respaldo)})` : ''}`
}

/**
 * El menú «Voz» del compositor de un video: mandarla tú (o la que hace el estilo, `propia`) o una voz de AI Studio,
 * Fish Audio o ElevenLabs. Sin cuenta de Google, ofrece conectarla. `valor`: la voz elegida, vacía si la mandas tú.
 * `musica`: el interruptor de la música de fondo, solo si el estilo la sabe poner (`card.musica`).
 */
export function SelectorVoz({ card, voz, valor, musica, onCambio }: { card: Card; voz: UsoVoz; valor: string; musica?: Musica; onCambio(voz: string): void }) {
  if (card.voz === false) return null
  const e = voz.estado
  const propia = card.voz?.propia ?? 'La mando yo'
  const posible = vozPosible(e, valor)
  const label = e?.conectando ? `Voz: entra con Google en ${e.navegador}…` : voz.errorVc ? `Voz: ${voz.errorVc}` : posible ? `Voz: ${etiqueta(e, valor)}` : `Voz: ${propia.toLowerCase()}`
  const conMusica = card.musica ? musica : undefined
  return <ElegirVoz voz={voz} etiqueta={conMusica?.encendida ? `${label} · con música` : label} valor={posible ? valor : ''} propia={propia} deshabilitado={!e || e.conectando} musica={conMusica} onCambio={onCambio} />
}

/** La última voz que se eligió para generar desde un hilo ya empezado. */
const ULTIMA = 'voz-hilo'

/**
 * En la etapa que espera tu voz (`Etapas.tsx`): en vez de grabarla, que el agente la genere con una voz de AI Studio,
 * Fish Audio o ElevenLabs. Sin ninguna conectada, ofrece conectar Google ahí mismo. `onGenerar` recibe el mensaje para
 * el agente, con la línea `Voz:`.
 */
export function GenerarVoz({ onGenerar }: { onGenerar(texto: string): Promise<void> }) {
  const voz = useVoz()
  const e = voz.estado
  const [elegida, setElegida] = useState(() => localStorage.getItem(ULTIMA) ?? '')
  const [mandando, setMandando] = useState(false)
  if (!e) return null
  const conApi = PROVEEDORES.some((p) => e.motores?.[p]?.llave && e.motores[p].voces.length) || !!e.vc?.disponible
  // La guardada solo vale si se puede usar; si no, la primera que haya.
  const primera = itemsDeVoz(e)[0]?.valor ?? ''
  const valor = vozPosible(e, elegida) ? elegida : primera
  if (!e.cuenta && !conApi)
    return (
      <div className="generar-voz">
        <span>O que la genere el agente con una voz de AI Studio, gratis con tu cuenta de Google (o con Fish Audio o ElevenLabs, en Opciones → Voz).</span>
        <button className="ghost small" disabled={e.conectando} onClick={voz.conectar}>
          {e.conectando ? `Entra con Google en la ventana de ${e.navegador}…` : 'Conectar con Google'}
        </button>
        {voz.error && !e.conectando && <span className="bad small">{voz.error}</span>}
      </div>
    )
  return (
    <div className="generar-voz">
      <span>O que la genere el agente con una de estas voces:</span>
      <ElegirVoz voz={voz} etiqueta={valor ? `Voz: ${etiqueta(e, valor)}` : 'Voz'} valor={valor} onCambio={(x) => (localStorage.setItem(ULTIMA, x), setElegida(x))} />
      {voz.errorVc && <span className="bad small">{voz.errorVc}</span>}
      <button
        className="primary small"
        disabled={!valor || mandando}
        onClick={() => {
          setMandando(true)
          void onGenerar(`No la voy a grabar: genérala tú.\n\n${lineaVoz({}, valor, nombreDeVoz(e, valor))}`).finally(() => setMandando(false))
        }}
      >
        {mandando ? 'Pidiéndola…' : 'Generar la voz'}
      </button>
    </div>
  )
}

/**
 * Opciones → Voz: la cuenta de Google con que Sloth genera las voces en AI Studio y las llaves de Fish Audio y
 * ElevenLabs. `voz` es el de Opciones, que comparte con Google Flow.
 */
export function VozOpciones({ voz, vista }: { voz: UsoVoz; vista: 'google' | 'sloth' | 'externos' | 'local' }) {
  const e = voz.estado
  if (vista === 'sloth') return <VoicesCloningOpciones voz={voz} />
  if (vista === 'local') return <VozLocalOpciones voz={voz} />
  if (vista === 'externos') return <>{PROVEEDORES.map(p => <ProveedorOpciones key={p} p={p} voz={voz} />)}</>
  return (
      <div className="item">
        <div className="fila">
          <Logo de="gemini" />
          <div className="fila-nombre">
            <strong>Google AI Studio</strong>
            <span>
              {e?.cuenta
                ? `Gemini 3.8 Flash TTS · ${e.voces.length} voces en el menú Voz${e.enFila ? ` · generando ${e.enFila}` : ''}`
                : 'Gemini 3.8 Flash TTS · Elige sus voces en el menú Voz de un video.'}
            </span>
          </div>
          <BotonMedios />
          {e?.conectando ? (
            <span className="estado moviendo">Entra con Google en la ventana de {e.navegador}…</span>
          ) : e?.cuenta ? (
            <Picker
              className="acciones"
              label={<span className="estado">{e.cuenta}</span>}
              value=""
              groups={[{ label: 'Cuenta', options: [{ value: 'conectar', label: 'Volver a conectar' }, { value: 'desconectar', label: 'Desconectar' }] }]}
              onChange={(q) => (q === 'desconectar' ? void voz.desconectar().catch(() => {}) : voz.conectar())}
            />
          ) : (
            e && (
              <button className="primary" onClick={voz.conectar}>
                Conectar con Google
              </button>
            )
          )}
        </div>
        {e?.conectando && <p className="muted small fila-extra">Google no deja entrar desde una app. Al entrar en {e.navegador} (la primera vez, AI Studio te pide aceptar sus términos), la ventana se cierra y la sesión pasa sola a Sloth.</p>}
        {voz.error && !e?.conectando && (
          <div className="fila-extra">
            <p className="bad small">{voz.error}</p>
            {e?.negada && (
              <button type="button" className="ghost small" onClick={voz.verificar}>
                Verificar tu cuenta en Google (se abre {e.navegador})
              </button>
            )}
          </div>
        )}
      </div>
  )
}

/**
 * Voices Cloning en Opciones → Voz, si Sloth te la ofrece: tus créditos, abrir su ventana entera (voces, clonar tu voz,
 * diálogo, texto largo, transcribir) y quitar del menú una voz que ya no usas.
 */
function VoicesCloningOpciones({ voz }: { voz: UsoVoz }) {
  const vc = voz.estado?.vc
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const [pegando, setPegando] = useState(false)
  const [clave, setClave] = useState('')
  const hacer = (que: string, p: Promise<unknown>) => {
    setOcupado(que)
    setError('')
    return p.then(() => true, (x: Error) => (setError(x.message), false)).finally(() => setOcupado(''))
  }
  const disponibles = typeof vc?.creditos === 'number' ? Math.max(0, vc.creditos) : undefined
  const usados = typeof vc?.usados === 'number' ? Math.max(0, vc.usados) : undefined
  const total = disponibles !== undefined && usados !== undefined ? disponibles + usados : undefined
  const consumo = total ? (usados! / total) * 100 : 0
  return (
    <div className="item" id="voces-de-sloth">
      <div className="fila">
        <Logo de="sloth" nombre="Sloth" />
        <div className="fila-nombre">
          <strong>Voces de Sloth</strong>
          <span>
            {vc?.estado === 'suspended' ? 'Tu usuario está suspendido. ' : ''}
            {vc?.disponible ? `${vc.voces.length} ${vc.voces.length === 1 ? 'voz' : 'voces'} en el menú Voz` : 'Voces listas y la tuya clonada, con créditos de Sloth.'}
          </span>
        </div>
        {vc?.disponible ? (
          <Picker
            className="acciones"
            label={<span className="estado">{ocupado || 'Sloth'}</span>}
            value=""
            disabled={!!ocupado}
            groups={[
              { label: 'Voces de Sloth', options: [{ value: 'abrir', label: 'Abrir sus funciones (diálogo, texto largo, transcribir)…' }, { value: 'releer', label: 'Volver a leer tus créditos' }, { value: 'clave', label: 'Cambiar clave de Sloth' }] },
              ...(vc.voces.length ? [{ label: 'Quitar del menú', options: vc.voces.map((v) => ({ value: `quitar:${v.id}`, label: v.nombre })) }] : [])
            ]}
            onChange={(q) => {
              if (q === 'abrir') void voz.abrirVc('menu')
              if (q === 'releer') hacer('Leyendo…', voz.releerVc())
              if (q === 'clave') setPegando(true)
              if (q.startsWith('quitar:')) hacer('Quitando…', voz.quitarVc(q.slice(7)))
            }}
          />
        ) : <button className="primary" disabled={!voz.estado || !!ocupado} onClick={() => setPegando(true)}>Añadir clave de Sloth</button>}
      </div>
      {disponibles !== undefined && (
        <div className="fila-extra creditos-sloth">
          <div className="limite-nombre">
            <span>Créditos disponibles</span>
            <strong>{disponibles.toLocaleString('es-MX')}</strong>
          </div>
          {total !== undefined && (
            <>
              <div className={`limite-barra${consumo >= 90 || total === 0 ? ' lleno' : consumo >= 70 ? ' alto' : ''}`} role="meter" aria-label="Créditos de Sloth usados" aria-valuenow={usados} aria-valuemin={0} aria-valuemax={total || 1} aria-valuetext={`${usados!.toLocaleString('es-MX')} usados; ${disponibles.toLocaleString('es-MX')} disponibles`}>
                <span style={{ width: `${consumo}%` }} />
              </div>
              <div className="limite-nombre muted">
                <span>{usados!.toLocaleString('es-MX')} créditos usados</span>
                {total > 0 && <span>{Math.round(consumo)} % usado</span>}
              </div>
            </>
          )}
          {typeof vc?.hoy === 'number' && vc.hoy > 0 && <span className="muted">{vc.hoy.toLocaleString('es-MX')} usados hoy</span>}        </div>
      )}
      <p className="muted small fila-extra">Las eliges en el menú Voz, en su pestaña, o clonas la tuya grabándola ahí. Usa tu clave personal de Sloth, la que te llegó por correo. Si ya la pusiste en Apoyo, se conecta sola. Los créditos se ganan en la rifa de la comunidad o te los da el creador de Sloth; ya no se dan cada mes.</p>
      {pegando && (
        <form className="fila-extra" onSubmit={(ev) => {
          ev.preventDefault()
          if (clave.trim()) void hacer('Conectando…', voz.claveSloth(clave)).then((ok) => ok && (setPegando(false), setClave('')))
        }}>
          <div className="opcion-fila">
            <input type="password" autoFocus aria-label="Clave personal de Sloth" placeholder="SLOTH-…" value={clave} onChange={(ev) => setClave(ev.target.value)} autoComplete="off" />
            <button className="primary" disabled={!!ocupado || !clave.trim()}>{ocupado || 'Conectar Sloth'}</button>
            <button type="button" className="ghost" disabled={!!ocupado} onClick={() => (setPegando(false), setClave(''))}>Cancelar</button>
          </div>
          <p className="muted small">Es la misma clave de tu cuenta y apoyo en Sloth. Al conectarla, también se usará en Apoyo y Comunidad.</p>
        </form>
      )}
      {!vc?.disponible && !pegando && <button className="ghost small fila-extra" disabled={!!ocupado} onClick={() => void hacer('Leyendo…', voz.releerVc())}>{ocupado || 'Volver a leer tus créditos'}</button>}
      {(error || voz.errorVc || vc?.error) && <p className="bad small fila-extra">{error || voz.errorVc || vc?.error}</p>}
    </div>
  )
}

/** Lo que dice cada proveedor en Opciones: para qué, qué cuesta y dónde se saca la llave. */
const DE: Record<ProveedorVoz, { para: string; llaves: string; ayuda: string }> = {
  fish: {
    para: 'Voces naturales en español y la tuya clonada. Sloth pide su modelo gratis (S3 Pro), que no tiene garantía de servicio; el de pago cuesta unos 10 centavos de dólar por 6 minutos de voz.',
    llaves: 'https://fish.audio/app/api-keys/',
    ayuda: 'Crea una cuenta gratis en fish.audio (sin tarjeta) y una llave en «API Keys». Mientras sea gratis, Fish puede usar lo que generes para mejorar su modelo.'
  },
  elevenlabs: {
    para: 'Voces muy expresivas y la tuya clonada (clonar pide su plan de pago). Gasta los créditos de tu plan: el gratis da 10.000 letras al mes.',
    llaves: 'https://elevenlabs.io/app/settings/api-keys',
    ayuda: 'En elevenlabs.io, crea una llave en «API Keys» con permiso para Text to Speech y Voices.'
  },
  vibi: {
    para: 'Voces de ElevenLabs, MiniMax y CapCut con los créditos de tu cuenta de Vibi. No clona voces desde Sloth.',
    llaves: 'https://vibi.pro/docs/api-keys/get-api-key',
    ayuda: 'Entra a tu cuenta de Vibi y copia la llave de API que sale en su documentación.'
  },
  groq: {
    para: 'Voces Orpheus en inglés, con la cuota gratis de la API de Groq. No clona voces.',
    llaves: 'https://console.groq.com/keys',
    ayuda: 'Crea una llave en Groq Console. Orpheus, el modelo de esta voz, está hecho para inglés.'
  }
}

/** Fish Audio, ElevenLabs, Vibi o Groq en Opciones → Voz: poner la llave (se prueba antes de guardarla), clonar tu voz y releer sus voces. */
function ProveedorOpciones({ p, voz }: { p: ProveedorVoz; voz: UsoVoz }) {
  const m = voz.estado?.motores?.[p]
  const de = DE[p]
  const [pegando, setPegando] = useState(false)
  const [llave, setLlave] = useState('')
  const [clonando, setClonando] = useState(false)
  const [nombre, setNombre] = useState('Mi voz')
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const archivo = useRef<HTMLInputElement>(null)

  const hacer = (que: string, promesa: Promise<unknown>) => {
    setOcupado(que)
    setError('')
    return promesa.then(
      () => true,
      (x: Error) => (setError(x.message), false)
    ).finally(() => setOcupado(''))
  }
  const tuyas = m?.voces.filter((v) => v.propia).length ?? 0
  // Con el plan gratis (ElevenLabs), qué no deja: las de su biblioteca y clonar; y cuántas letras del mes quedan.
  const dePago = m?.voces.filter((v) => v.bloqueo).length ?? 0
  const plan = m?.plan?.gratis
    ? [
        'plan gratis',
        m.plan.letras && `te quedan ${Math.max(0, m.plan.letras.limite - m.plan.letras.usadas).toLocaleString('es-MX')} de ${m.plan.letras.limite.toLocaleString('es-MX')} letras este mes`,
        dePago && `${dePago} piden plan de pago`,
        !m.plan.clonar && 'clonar pide plan de pago'
      ].filter(Boolean)
    : []

  return (
    <div className="item">
      <div className="fila">
        <Logo de={p} nombre={MOTORES[p]} />
        <div className="fila-nombre">
          <strong>{MOTORES[p]}</strong>
          <span>{m?.llave ? `${m.voces.length} voces en el menú Voz${tuyas ? `, ${tuyas === 1 ? 'una tuya' : `${tuyas} tuyas`}` : ''}` : de.para}</span>
          {plan.length > 0 && <span className="falta">{plan.join(' · ')}</span>}
        </div>
        {!voz.estado ? null : m?.llave ? (
          <Picker
            className="acciones"
            label={<span className="estado mono">{ocupado || `…${m.llave}`}</span>}
            value=""
            disabled={!!ocupado}
            groups={[
              {
                label: MOTORES[p],
                options: [
                  ...(p === 'fish' || p === 'elevenlabs' ? [{ value: 'clonar', label: 'Clonar tu voz…' }] : []),
                  { value: 'releer', label: 'Volver a leer sus voces' },
                  { value: 'cambiar', label: 'Cambiar de llave' },
                  { value: 'ver', label: 'Ver tus llaves ↗' },
                  { value: 'quitar', label: 'Quitar' }
                ]
              }
            ]}
            onChange={(q) => {
              if (q === 'clonar') setClonando(true)
              if (q === 'releer') void hacer('Leyendo…', voz.releer(p))
              if (q === 'cambiar') setPegando(true)
              if (q === 'ver') window.open(de.llaves, '_blank', 'noreferrer')
              if (q === 'quitar') void hacer('Quitando…', voz.llave(p, null))
            }}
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
        <form
          className="fila-extra"
          onSubmit={(ev) => {
            ev.preventDefault()
            if (llave.trim()) void hacer('Probando…', voz.llave(p, llave)).then((ok) => ok && (setPegando(false), setLlave('')))
          }}
        >
          <div className="opcion-fila">
            <input type="password" autoFocus placeholder="Pega tu llave" value={llave} onChange={(ev) => setLlave(ev.target.value)} autoComplete="off" />
            <button className="primary" disabled={!!ocupado || !llave.trim()}>
              {ocupado || 'Guardar'}
            </button>
            <button type="button" className="ghost" onClick={() => (setPegando(false), setLlave(''))}>
              Cancelar
            </button>
          </div>
          <p className="muted small">
            {de.ayuda}{' '}
            <a href={de.llaves} target="_blank" rel="noreferrer">
              Sacar la llave ↗
            </a>{' '}
            Se guarda en tu usuario de esta computadora, no en la app.
          </p>
        </form>
      )}
      {clonando && (
        <form
          className="fila-extra"
          onSubmit={(ev) => {
            ev.preventDefault()
            const f = archivo.current?.files?.[0]
            if (f && nombre.trim()) void hacer('Clonando…', voz.clonar(p, nombre.trim(), f)).then((ok) => ok && setClonando(false))
          }}
        >
          <div className="opcion-fila">
            <input placeholder="Cómo se llama" value={nombre} onChange={(ev) => setNombre(ev.target.value)} />
            <input ref={archivo} type="file" accept="audio/*,.m4a,.opus" />
            <button className="primary" disabled={!!ocupado || !nombre.trim()}>
              {ocupado || 'Clonar'}
            </button>
            <button type="button" className="ghost" onClick={() => setClonando(false)}>
              Cancelar
            </button>
          </div>
          <p className="muted small">Una grabación tuya hablando, de 30 s a un minuto, sin música ni ruido de fondo. La voz queda en tu cuenta de {MOTORES[p]}, privada, y sale en el menú Voz.</p>
        </form>
      )}
      {(error || (m?.error && !ocupado)) && <p className="bad small fila-extra">{error || m?.error}</p>}
    </div>
  )
}

/** Con qué genera la voz local en esta computadora, dicho para el usuario. */
const DISPOSITIVO: Record<NonNullable<EstadoVoz['local']>['dispositivo'], string> = { nvidia: 'tu tarjeta NVIDIA', apple: 'la GPU de tu Mac', procesador: 'el procesador (sin GPU)' }
/** Medido el 21-dic-2026 (ADR 0038): lo que tarda un minuto de voz en el procesador, sin GPU. */
const SIN_GPU = 'unos 6 o 7 minutos en una laptop reciente'
const gb = (n: number) => `${n.toLocaleString('es-MX', { maximumFractionDigits: 1 })} GB`

/**
 * Opciones → Voz e imágenes → Clonar tu voz gratis: Chatterbox en esta computadora (`server/voz/local.ts`). Qué es, cuánto
 * baja y qué pide; bajarlo con su avance y quitarlo; guardar tu voz de una grabación y quitar las tuyas.
 */
function VozLocalOpciones({ voz }: { voz: UsoVoz }) {
  const l = voz.estado?.local
  const [ocupado, setOcupado] = useState('')
  const [error, setError] = useState('')
  const [nombre, setNombre] = useState('Mi voz')
  const archivo = useRef<HTMLInputElement>(null)
  const hacer = (que: string, p: Promise<unknown>) => {
    setOcupado(que)
    setError('')
    return p.then(() => true, (x: Error) => (setError(x.message), false)).finally(() => setOcupado(''))
  }
  if (!l) return null
  return (
    <div className="item" id="voz-local">
      <div className="fila">
        <Logo de="local" nombre={MOTORES.local} />
        <div className="fila-nombre">
          <strong>Chatterbox, en tu computadora</strong>
          <span>
            {l.instalado
              ? `Instalado · genera con ${DISPOSITIVO[l.dispositivo]} · ${!l.voces.length ? 'aún sin voces tuyas' : l.voces.length === 1 ? 'una voz tuya en el menú Voz' : `${l.voces.length} voces tuyas en el menú Voz`}`
              : 'Clona tu voz con unos segundos de grabación. No gasta créditos y no sube nada.'}
          </span>
        </div>
        {l.noSePuede ? (
          <span className="estado falta">No disponible aquí</span>
        ) : l.instalando ? (
          <span className="estado moviendo" role="status">{l.instalando === 'esperando' ? 'En espera' : `${l.paso ?? 'Preparando la instalación'}…`}</span>
        ) : l.instalado ? (
          <Picker
            className="acciones"
            label={<span className="estado">{ocupado || 'Instalado'}</span>}
            value=""
            disabled={!!ocupado || l.generando}
            groups={[
              { label: 'Chatterbox', options: [{ value: 'quitar', label: `Quitarlo de esta computadora (libera unos ${gb(l.descarga)})` }] },
              ...(l.voces.length ? [{ label: 'Quitar una voz tuya', options: l.voces.map((v) => ({ value: `borrar:${v.id}`, label: v.nombre })) }] : [])
            ]}
            onChange={(q) => {
              if (q === 'quitar') void hacer('Quitando…', voz.quitarLocal())
              if (q.startsWith('borrar:')) void hacer('Quitando…', voz.borrarLocal(q.slice(7)))
            }}
          />
        ) : (
          <button className="primary" disabled={!!ocupado} onClick={() => void hacer('Poniendo en la fila…', voz.instalarLocal())}>
            {ocupado || `Descargar e instalar (${gb(l.descarga)})`}
          </button>
        )}
      </div>
      {l.noSePuede && <p className="bad small fila-extra">{l.noSePuede}</p>}
      {!l.instalado && !l.noSePuede && (
        <div className="fila-extra">
          <p className="muted small">
            <strong>Descarga:</strong> {gb(l.descarga)}, una sola vez, a tu usuario. No viene con Sloth y se quita con un clic.
          </p>
          <p className="muted small">
            <strong>Qué pide:</strong> con una tarjeta NVIDIA de 4 GB o más, o un Mac con Apple Silicon, sale rápido. Sin GPU usa el procesador: pide 8 GB de RAM (mejor 16) y un minuto de voz tarda {SIN_GPU}. Aquí generaría con {DISPOSITIVO[l.dispositivo]}.
          </p>
          <p className="muted small">
            <strong>Tu voz es tuya:</strong> la grabación y la voz se quedan en esta computadora; nada se sube. Chatterbox (Resemble AI, licencia MIT) habla español y le deja una marca de agua que no se oye y dice que la voz es generada.
          </p>
        </div>
      )}
      {!l.instalado && !l.noSePuede && l.voces.length > 0 && (
        <p className="muted small fila-extra">Tienes {l.voces.length === 1 ? 'una voz tuya guardada' : `${l.voces.length} voces tuyas guardadas`}: sin Chatterbox, cada una sale con la voz que tenías elegida antes, y el agente te lo dice.</p>
      )}
      {l.instalado && (
        <form
          className="fila-extra"
          onSubmit={(ev) => {
            ev.preventDefault()
            const f = archivo.current?.files?.[0]
            if (f && nombre.trim()) void hacer('Guardando…', voz.clonarLocal(nombre.trim(), f)).then((ok) => ok && archivo.current && (archivo.current.value = ''))
          }}
        >
          <div className="opcion-fila">
            <input placeholder="Cómo se llama" aria-label="Cómo se llama tu voz" value={nombre} onChange={(ev) => setNombre(ev.target.value)} />
            <input ref={archivo} type="file" accept="audio/*,.m4a,.opus" aria-label="Grabación de tu voz" />
            <button className="primary" disabled={!!ocupado || !nombre.trim()}>
              {ocupado || 'Guardar tu voz'}
            </button>
          </div>
          <p className="muted small">De 10 segundos a un minuto hablando tú, sin música ni ruido. También puedes grabarla en el menú Voz de un video, con «Clonar tu voz». Sale en el menú Voz como las demás.</p>
        </form>
      )}
      {(error || l.error) && <p className="bad small fila-extra">{error || l.error}</p>}
    </div>
  )
}
