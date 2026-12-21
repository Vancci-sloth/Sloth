import { BotonMedios } from './Medios'
import { useEffect, useState } from 'react'
import { CALIDADES_CLIP, CLIPS_META, esVids, IMAGEN_CHATGPT, MODELOS_IMAGEN, OPCIONES_CLIPS } from '../../shared/flow'
import type { CuentaClaude, CuentaEnFlow, EstadoFlow, GastoFlow } from '../../shared/types'
import { api, leerCuenta } from './api'
import { Picker } from './Composer'
import { Confirm } from './Confirm'
import { Logo } from './Logos'
import { useRecordado, useSondeo } from './recordado'
import type { UsoVoz } from './Voz'

/**
 * Google Flow en la interfaz (`server/flow/`). En Opciones: usa la cuenta de la voz y las que agregues, y la primera vez
 * con cada una hay que abrir Flow y aceptar su aviso, que es de cada quien. «Ayudar a mejorar Flow» sale apagado: cada quien decide si Google usa lo que
 * genera. Quien manda referencias confirma que tiene sus derechos (`AvisoDerechos`). En el compositor de un video, el menú
 * «Imágenes»: con ChatGPT o con un modelo de Flow (`lineaImagenes`, `shared/flow.ts`), y en los estilos que hacen clips,
 * «Clips»: el modelo de Veo u Omni, Google Vids o, con cuentas de Meta, Meta Muse (`lineaClips`).
 */

const POLITICA = 'https://policies.google.com/terms/generative-ai/use-policy'

/** Lo que cuesta bajar en 1080p (`CALIDADES_CLIP`), dicho corto. */
const EN_1080 = 'Flow sube cada clip a 1080p al bajarlo: tarda cerca de un minuto más y pide un plan de pago de Google (AI Pro o Ultra). Hasta 10 s no gasta créditos; cada segundo de más, 1. Si una cuenta no la tiene, baja en 720p.'

/** Lo que el usuario confirma, en sus palabras: es lo mismo que Flow pide aceptar al subir una imagen. */
function AvisoDerechos({ onHecho, onCerrar }: { onHecho(e: EstadoFlow): void; onCerrar(): void }) {
  return (
    <Confirm title="Derechos de tus imágenes" action="Confirmo" onConfirm={() => api<EstadoFlow>('/api/flow/ajustes', { derechos: true }).then(onHecho)} onClose={onCerrar}>
      Para que el personaje y el estilo salgan iguales, Sloth sube a Google Flow tus imágenes de referencia, y al subirlas acepta en tu nombre lo que Flow pide. Confirma que:
      <ul>
        <li>Tienes los derechos necesarios de las imágenes que mandas, incluido el contenido de menores.</li>
        <li>No generas contenido que infrinja los derechos de otras personas, ni que engañe, hostigue o dañe.</li>
        <li>
          Cumples la{' '}
          <a href={POLITICA} target="_blank" rel="noreferrer">
            Política de Uso Prohibido de Google
          </a>
          .
        </li>
      </ul>
    </Confirm>
  )
}

/** El estado de Flow que comparten el compositor y Opciones. Mientras entras con otra cuenta o genera, se va leyendo. */
export function useFlow() {
  return useSondeo<EstadoFlow>('/api/flow', (e) => (e?.agregando ? 2000 : e?.leyendo ? 3000 : e?.enFila ? 5000 : 0))
}

export type UsoFlow = ReturnType<typeof useFlow>

const POR_QUE: Record<NonNullable<CuentaEnFlow['descansa']>['motivo'], string> = { creditos: 'Sin créditos de video', frenada: 'Google la pausó un rato', sesion: 'Sin sesión' }
const hora = (ms: number) => new Date(ms).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
const dia = (ms: number) => new Date(ms).toLocaleDateString('es-MX', { day: 'numeric', month: 'short' })

const videos = (g: GastoFlow) => `${g.videos} ${g.videos === 1 ? 'video' : 'videos'} (${g.creditos} créditos)`

/** Lo que le queda a una cuenta, de lo último que se leyó en su Flow. */
function cuantoLeQueda(c: CuentaEnFlow): string {
  const s = c.saldo
  if (!s) return 'créditos sin leer'
  if (s.renueva && s.renueva <= Date.now()) return `créditos renovados a las ${hora(s.renueva)}`
  // Una cuenta de pago: los 50 de cada día y los de su plan van juntos, y Flow solo dice cuándo vuelven los del plan.
  const delMes = s.delMes && s.delMes > Date.now() ? ` · los del mes se renuevan el ${dia(s.delMes)}` : ''
  return `${s.creditos} créditos${s.renueva ? ` · se renuevan a las ${hora(s.renueva)}` : delMes}`
}

/** Cómo está una cuenta, y la clase de su punto (`.estado`). */
function comoEsta(c: CuentaEnFlow): [string, string] {
  const hoy = c.hoy.videos ? ` · hoy ${c.hoy.videos} ${c.hoy.videos === 1 ? 'video' : 'videos'}` : ''
  // Su cupo de Google Vids va aparte: sin él, la cuenta sigue en Flow.
  const vids = c.descansaVids ? ` · Google Vids ${c.descansaVids.motivo === 'creditos' ? `sin cupo hasta el ${dia(c.descansaVids.hasta)}` : `la frenó hasta las ${hora(c.descansaVids.hasta)}`}` : ''
  const extra = ` · ${cuantoLeQueda(c)}${hoy}${vids}`
  if (c.generando) return [`Generando${extra}`, 'moviendo']
  if (c.descansa) return [`${POR_QUE[c.descansa.motivo]} · vuelve a probar a las ${hora(c.descansa.hasta)}${hoy}`, 'falta']
  return [`${c.deLaVoz ? 'Lista · la de la voz' : 'Lista'}${extra}`, '']
}

/** La cuenta de ChatGPT de hace poco: mirarla lanza Codex, y el compositor se abre a cada rato. */
let chatgpt: { cuando: number; lectura: Promise<boolean> } | undefined

/** Si hay una cuenta de ChatGPT conectada, de donde sale `codex exec`. */
export function useChatGPT(): boolean {
  // Mientras responde, lo último que se supo (`recordado.ts`): si no, «Imágenes» cambiaba de texto al abrir el inicio.
  return useRecordado(
    'chatgpt',
    false,
    () => {
      if (!chatgpt || Date.now() - chatgpt.cuando > 60_000) chatgpt = { cuando: Date.now(), lectura: leerCuenta<CuentaClaude>('/api/codex/cuenta').then((c) => c.conectada, () => false) }
      return chatgpt.lectura
    },
    []
  )
}

/** La opción del menú que conecta la cuenta de Google, que no es ningún modelo. */
const CONECTAR = ' conectar'

/** El menú «Imágenes» del compositor de un video. `valor`: lo que se usará (`imagenPosible`); vacío, no hay con qué. */
export function SelectorImagenes({ valor, hayChatGPT, voz, flow, onCambio }: { valor: string; hayChatGPT: boolean; voz: UsoVoz; flow: UsoFlow; onCambio(imagen: string): void }) {
  // Con un modelo de Flow elegido o puesto solo, sin confirmar los derechos, las referencias no se pueden mandar.
  const [pidiendo, setPidiendo] = useState<string | null>(null)
  const cuenta = voz.estado?.cuenta || flow.estado?.cuentas.length
  const falta = !!valor && valor !== IMAGEN_CHATGPT && flow.estado?.derechos === false
  const label = voz.estado?.conectando ? `Imágenes: entra con Google en ${voz.estado.navegador}…` : valor === IMAGEN_CHATGPT ? 'Imágenes: ChatGPT' : valor ? `Imágenes: ${valor}` : 'Imágenes: sin generar'
  return (
    <>
      <Picker
        label={label}
        className="selector-imagenes"
        value={valor}
        menuWidth={300}
        disabled={!voz.estado || voz.estado.conectando}
        groups={[
          ...(hayChatGPT ? [{ label: 'ChatGPT', options: [{ value: IMAGEN_CHATGPT, label: 'ChatGPT' }] }] : []),
          { label: 'Google Flow · gratis', options: cuenta ? MODELOS_IMAGEN.map((m) => ({ value: m, label: m })) : [{ value: CONECTAR, label: 'Conectar tu cuenta de Google…' }] }
        ]}
        onChange={(v) => {
          if (v === CONECTAR) voz.conectar()
          else if (v !== IMAGEN_CHATGPT && flow.estado?.derechos === false) setPidiendo(v)
          else onCambio(v)
        }}
      />
      {falta && (
        <button className="picker-trigger" title="Para mandar referencias a Google Flow" onClick={() => setPidiendo(valor)}>
          Confirmar derechos
        </button>
      )}
      {pidiendo !== null && (
        <AvisoDerechos
          onHecho={(e) => {
            flow.poner(e)
            onCambio(pidiendo)
          }}
          onCerrar={() => setPidiendo(null)}
        />
      )}
    </>
  )
}

/**
 * El menú «Clips» del compositor de un estilo con `clips`: con qué modelo de Flow (o Google Vids) se hacen y cuánto cuesta
 * cada uno; con cuentas de Meta (`meta`), también con Meta Muse.
 */
export function SelectorClips({ valor, meta, onCambio }: { valor: string; meta: boolean; onCambio(modelo: string): void }) {
  return (
    <Picker
      label={`Clips: ${valor}`}
      value={valor}
      menuWidth={300}
      groups={[
        {
          label: 'Google Flow · créditos por clip de 8 s',
          options: Object.entries(OPCIONES_CLIPS).filter(([, o]) => !esVids(o.modelo)).map(([id, o]) => ({ value: id, label: `${id} · ${o.creditos}` }))
        },
        {
          label: 'Google Vids · su propio cupo, sin créditos',
          options: Object.entries(OPCIONES_CLIPS).filter(([, o]) => esVids(o.modelo)).map(([id]) => ({ value: id, label: id }))
        },
        ...(meta ? [{ label: 'Meta Muse · uso de la semana, sin créditos', options: [{ value: CLIPS_META, label: `${CLIPS_META} · 10 s` }] }] : [])
      ]}
      onChange={onCambio}
    />
  )
}

/**
 * Opciones → Google Flow: las cuentas de Google con que genera (la de la voz y las que agregues, para tener más créditos),
 * cada una con cómo está, lo que le queda y su menú; lo gastado en videos hoy y este mes, la calidad con que se bajan los
 * clips (720p o 1080p, que respetan todos los estilos) y, en Privacidad, los dos ajustes. Al abrirse
 * lee lo que les queda a las que nunca se leyeron; a todas, con «Actualizar créditos» (abre su Flow sin ventana).
 */
export function FlowOpciones({ voz, privacidad }: { voz: UsoVoz; privacidad: boolean }) {
  const { estado: e, error, recibir, poner } = useFlow()
  const [pidiendo, setPidiendo] = useState(false)
  const [quitando, setQuitando] = useState<string>()
  const [abriendo, setAbriendo] = useState<string>()
  const [revisando, setRevisando] = useState<string>()
  const n = e?.cuentas.length ?? 0
  // La de la voz se conecta y se quita en Voz o aquí: al cambiar, la lista de Flow se vuelve a leer.
  const deLaVoz = voz.estado?.cuenta
  useEffect(() => {
    if (e) void recibir(api('/api/flow'))
  }, [deLaVoz])
  const quitandoVoz = !!quitando && quitando === e?.cuentas.find((c) => c.deLaVoz)?.correo
  const agregar = () => void recibir(api('/api/flow/cuentas/agregar', {}))
  const revisar = async (correo: string) => {
    setAbriendo(correo)
    setRevisando(undefined)
    await recibir(api<EstadoFlow>('/api/flow/abrir', { correo }).then((estado) => {
      setRevisando(correo)
      return estado
    }))
    setAbriendo(undefined)
  }
  const leer = (faltan: boolean) => void recibir(api('/api/flow/saldos', { faltan }))
  // Al abrirse, en cuanto se sabe cuáles faltan: las que se agreguen después se leen solas en el servidor.
  const cargado = !!e
  useEffect(() => {
    if (!privacidad && e?.cuentas.some((c) => !c.saldo)) leer(true)
  }, [cargado, privacidad])
  return (
    <div className="item">
      {!privacidad && <>
      <div className="fila">
        <Logo de="flow" />
        <div className="fila-nombre">
          <strong>Cuentas de Google</strong>
          <span>
            {n
              ? `Veo, Nano Banana y Google Vids con ${n === 1 ? 'una cuenta' : `${n} cuentas`} · quedan ${e?.quedan ?? 0} créditos${e?.enFila ? ` · generando ${e.enFila}` : ''}`
              : 'Agrega una cuenta aquí o conéctala en Google AI Studio.'}
          </span>
        </div>
        <BotonMedios />
        {e?.agregando ? (
          <span className="estado moviendo">Entra con Google en la ventana de {e.navegador}…</span>
        ) : (
          e && (
            <button className={n ? 'boton' : 'primary'} onClick={agregar}>
              Agregar cuenta
            </button>
          )
        )}
      </div>
      {e?.agregando && (
        <p className="muted small fila-extra">
          Cuando Flow abra con tu foto arriba a la derecha, acepta su aviso si te lo enseña y cierra la ventana: la cuenta queda en Sloth. Cada cuenta gratis da 50 créditos al día y su propio cupo de Google Vids; cuando una se queda sin ellos, Sloth sigue con otra.
        </p>
      )}
      {n > 0 && e && (
        <div className="fila-extra">
          <div className="opcion-fila">
            <span className="muted small una-linea">
              Hoy: {videos(e.uso.hoy)} · este mes: {videos(e.uso.mes)}
            </span>
            {e.leyendo ? (
              <span className="estado moviendo small">Leyendo créditos…</span>
            ) : (
              <button className="link small" title="Abre el Flow de cada cuenta, sin ventana, y lee cuánto le queda. No gasta." onClick={() => leer(false)}>
                Actualizar créditos
              </button>
            )}
          </div>
          {e.cuentas.map((c) => {
            const [texto, clase] = comoEsta(c)
            return (
              <div className="opcion-fila" key={c.correo}>
                <Picker
                  className="acciones"
                  label={<span className={`estado ${clase}`}>{c.correo}</span>}
                  value=""
                  groups={[
                    {
                      label: 'Cuenta',
                      options: [
                        { value: 'abrir', label: 'Abrir Flow' },
                        { value: 'conectar', label: 'Revisar sesión (conservar cuenta)' },
                        { value: 'quitar', label: c.deLaVoz ? 'Quitar de Sloth (también de AI Studio)' : 'Quitar de Sloth' }
                      ]
                    }
                  ]}
                  onChange={(q) => (q === 'quitar' ? setQuitando(c.correo) : void recibir(api('/api/flow/abrir', { correo: c.correo })))}
                />
                <span className="muted small una-linea" title={c.saldo ? `${texto}. Leído a las ${hora(c.saldo.leido)}.` : texto}>
                  {texto}
                </span>
                <button type="button" className="boton" disabled={!!abriendo || c.generando} aria-label={`Revisar sesión de ${c.correo}`} onClick={() => void revisar(c.correo)}>
                  {abriendo === c.correo ? 'Abriendo…' : 'Revisar sesión'}
                </button>
              </div>
            )
          })}
          {revisando && <p className="muted small" role="status">Revisa la sesión de {revisando} en {e.navegador}. Cuando veas tu cuenta en Flow, cierra esa ventana y vuelve a Sloth.</p>}
        </div>
      )}
      {e && (
        <div className="fila flow-calidad">
          <div className="fila-nombre">
            <strong>Calidad de los clips</strong>
            <span>{e.calidad === '1080p' ? EN_1080 : 'Como los da Flow. En 1080p cada clip tarda cerca de un minuto más.'}</span>
          </div>
          <Picker
            className="acciones"
            label={e.calidad}
            nombre="Calidad de los clips"
            value={e.calidad}
            groups={[{ label: 'Al bajar cada clip de Veo u Omni', options: CALIDADES_CLIP.map((c) => ({ value: c, label: c, detalle: c === '1080p' ? 'tarda más' : 'como sale' })) }]}
            onChange={(calidad) => void recibir(api('/api/flow/ajustes', { calidad }))}
          />
        </div>
      )}
      </>}
      {privacidad && (e ? <>
        <div className="fila flow-preferencia">
          <div className="fila-nombre">
            <strong>Ayudar a mejorar Flow</strong>
            <span>Google puede usar tus generaciones para mejorar su IA y sus revisores pueden verlas. Se aplica al siguiente pedido. La primera vez, abre Flow y acepta su aviso.</span>
          </div>
          <button type="button" role="switch" aria-label="Ayudar a mejorar Flow" aria-checked={e.aportar} className={`interruptor${e.aportar ? ' on' : ''}`} onClick={() => void recibir(api('/api/flow/ajustes', { aportar: !e.aportar }))}>
            <span />
          </button>
        </div>
        <div className="fila flow-preferencia">
          <div className="fila-nombre">
            <strong>Enviar imágenes de referencia</strong>
            <span>Confirma que tienes los derechos para enviar referencias de personajes o estilo. Con el ajuste apagado, Flow recibe solo texto.</span>
          </div>
          <button type="button" role="switch" aria-label="Enviar imágenes de referencia" aria-checked={e.derechos} className={`interruptor${e.derechos ? ' on' : ''}`} onClick={() => (e.derechos ? void recibir(api('/api/flow/ajustes', { derechos: false })) : setPidiendo(true))}>
            <span />
          </button>
        </div>
      </> : !error && <p className="fila muted small" role="status">Cargando preferencias de Flow…</p>)}
      {pidiendo && <AvisoDerechos onHecho={poner} onCerrar={() => setPidiendo(false)} />}
      {quitando &&
        (quitandoVoz ? (
          <Confirm title="Quitar la cuenta de Flow y de AI Studio" action="Quitar de los dos" danger onConfirm={voz.desconectar} onClose={() => setQuitando(undefined)}>
            <p className="aviso-grande">{quitando} también es la cuenta de la Voz: se quita de AI Studio, y el agente ya no podrá generar la voz de tus videos.</p>
            Sloth deja de generar con ella en Flow y en AI Studio. Lo que ya generó sigue en tu cuenta. Para volver a usarla, conéctala otra vez en Voz.
          </Confirm>
        ) : (
          <Confirm title="Quitar la cuenta" action="Quitar" danger onConfirm={() => api<EstadoFlow>('/api/flow/cuentas/quitar', { correo: quitando }).then(poner)} onClose={() => setQuitando(undefined)}>
            Sloth deja de generar con {quitando} y borra su sesión. Lo que ya generó sigue en su Flow. Para volver a usarla, agrégala otra vez.
          </Confirm>
        ))}
      {(error ?? e?.error) && !e?.agregando && <p className="bad small fila-extra">{error ?? e?.error}</p>}
    </div>
  )
}
