import { type ReactNode, useEffect, useState } from 'react'
import { LLAVE_OLLAMA, proveedorDe } from '../../shared/providers'
import { EXTRAS } from './extras'
import { api } from './api'
import { Arranque } from './Arranque'
import { Picker } from './Composer'
import { Logo } from './Logos'
import { Fallo, Interruptor } from './OpcionesBase'
import { AvisoClaude, Bajando, CuentaCodex, Limites, OTROS_AGENTES, type OtroAgente, useAgentes, useCuenta, useVersion } from './OpcionesCuentas'

/**
 * Lo que ve quien abre la app sin cuenta de Claude: encima del compositor, y solo entonces. `onFalta` dice si falta
 * (`undefined` mientras no se sabe), para no dejar mandar un video que no va a poder empezar. Con `aAgentes`, el de
 * Claude no habla de Claude: pide conectar el primer agente y lleva a Opciones → Agentes. A quien empieza, «Conectar con
 * Claude» y la llave de API lo confundían.
 */
export function CuentaClaude({ model, onFalta, aAgentes }: { model?: string; onFalta?(falta?: boolean): void; aAgentes?: boolean }) {
  const p = proveedorDe(model ?? '')
  // Un modelo del plan no pide cuenta de Claude: su cuenta es el plan (`EXTRAS.AvisoPlan`).
  if (p === 'sloth') return EXTRAS ? <EXTRAS.AvisoPlan onFalta={onFalta} /> : null
  if ((OTROS_AGENTES as readonly string[]).includes(p)) return <CuentaAgente key={p} p={p as OtroAgente} aviso onFalta={onFalta} />
  return p === 'codex' ? <CuentaCodex aviso onFalta={onFalta} /> : p === 'opencode' ? <CuentaOpenCode aviso onFalta={onFalta} /> : <AvisoClaude onFalta={onFalta} aAgentes={aAgentes} />
}

/**
 * OpenCode, la versión gratis: con la cuenta de OpenCode de cada quien, que se crea gratis (`server/cuenta-opencode.ts`).
 * Sus modelos gratis no cobran nada; los de pago, del saldo que se le ponga en opencode.ai. Como las de Claude y ChatGPT,
 * se conecta en el navegador, y su menú cambia de cuenta. Lo que hay que saber de los gratis va siempre a la vista, no en
 * letra chica: son gratis por un tiempo, y algunos usan lo que les mandas. `aviso`: encima del compositor y en la
 * bienvenida, solo mientras falte la cuenta.
 */
export function CuentaOpenCode({ aviso = false, onFalta }: { aviso?: boolean; onFalta?(falta?: boolean): void }) {
  const c = useCuenta(true, 'opencode')
  const { agentes, error } = useAgentes(c.ocupado)
  const a = agentes?.opencode
  const version = useVersion('opencode', !aviso, a?.instalado)
  const cuenta = c.cuenta
  const falta = cuenta ? !cuenta.conectada : undefined
  useEffect(() => onFalta?.(falta), [falta])
  if (aviso && !falta) return null
  const espera = cuenta?.conectando
  const conectar = () => {
    // Como con ChatGPT, la pestaña se abre en el clic para que no la bloqueen; si antes hay que bajar OpenCode, tarda
    // minutos, y la página se abre al llegar el código.
    const ventana = a?.instalado ? window.open('about:blank', '_blank') : null
    if (ventana) ventana.opener = null
    void c.conectar().then((cuenta) => {
      const url = cuenta?.conectando?.url
      if (ventana && url) ventana.location.href = url
      else if (url) window.open(url, '_blank', 'noreferrer')
      else ventana?.close()
    })
  }
  const elegir = (que: string) => {
    const [accion, id] = que.split(':')
    if (accion === 'saldo') window.open(cuenta?.uso ?? 'https://opencode.ai/auth', '_blank', 'noreferrer')
    else if (accion === 'otra') conectar()
    else void c.pedir(`/api/opencode/${accion}`, { id })
  }
  const activa = cuenta?.cuentas?.find((x) => x.activa)
  const otras = cuenta?.cuentas?.filter((x) => !x.activa) ?? []
  const contenido = (
    <div className="item">
      <div className="fila">
        <Logo de="opencode" />
        <div className="fila-nombre">
          <strong>OpenCode · rango gratis con tu cuenta</strong>
          {cuenta?.conectada ? (
            <Picker
              className="sub"
              label={cuenta.quien || 'Cuenta conectada'}
              value=""
              disabled={c.ocupado}
              groups={[
                {
                  label: 'Cuenta',
                  options: [
                    { value: 'saldo', label: 'Ver tu saldo y tu uso ↗' },
                    { value: 'otra', label: 'Conectar otra cuenta' },
                    ...(activa ? [{ value: `quitar:${activa.id}`, label: 'Quitar esta cuenta' }] : []),
                  ],
                },
                ...(otras.length ? [{ label: 'Cambiar a', options: otras.map((x) => ({ value: `usar:${x.id}`, label: x.quien })) }] : []),
              ]}
              onChange={elegir}
            />
          ) : (
            <span>
              Sloth trabaja con tu cuenta de OpenCode, que se crea gratis en su página. Sus modelos gratis no te cobran nada; si
              le pones saldo, también puedes usar los de pago. Pueden equivocarse más que Claude o ChatGPT, y no hacen imágenes
              (portadas ni personajes nuevos).
            </span>
          )}
        </div>
        {a?.instalando ? <Bajando a={a} /> : a?.instalado && !aviso ? version.estado : null}
        {a?.instalando ? null : espera ? (
          <>
            <span className="estado moviendo">Esperando al navegador…</span>
            <button className="ghost small" disabled={c.ocupado} onClick={() => void c.pedir('/api/opencode/cancelar', {})}>
              Cancelar
            </button>
          </>
        ) : (
          cuenta &&
          !cuenta.conectada && (
            <button className="primary" disabled={c.ocupado} onClick={conectar}>
              {c.ocupado ? 'Conectando…' : 'Conectar con OpenCode'}
            </button>
          )
        )}
      </div>
      {espera?.url && (
        <p className="fila-extra small">
          En la página de OpenCode, entra o crea tu cuenta gratis y confirma el código <b>{espera.codigo}</b>. Al terminar, esto
          se actualiza solo.{' '}
          <a href={espera.url} target="_blank" rel="noreferrer">
            Abrir la página de OpenCode ↗
          </a>
        </p>
      )}
      {!aviso && cuenta?.conectada && <Limites proveedor="opencode" />}
      {!aviso && cuenta?.conectada && !espera && <div className="fila-extra"><button type="button" className="boton" onClick={conectar} disabled={c.ocupado}>Agregar cuenta</button></div>}
      <div className="fila-extra small">
        <p>
          <b>Antes de usarlo:</b> los modelos gratis lo son por tiempo limitado, a veces se saturan y tu uso gratis tiene un
          tope que OpenCode no publica. Ese tope es de tu computadora, no de tu cuenta: cambiar de cuenta no lo repone; al
          acabarse, vuelve solo en unas horas. Algunos (como Big Pickle)
          usan lo que les mandas para mejorar el modelo, y otros lo guardan unos días: no les mandes datos personales ni
          privados.{' '}
          <a href="https://opencode.ai/docs/zen" target="_blank" rel="noreferrer">
            Qué hace cada modelo con tus datos ↗
          </a>
        </p>
      </div>
      <Fallo error={c.error || error || a?.error} />
      {version.aviso}
    </div>
  )
  return aviso ? <section className="panel cuenta-aviso">{contenido}</section> : contenido
}

/**
 * Cómo se conecta cada uno y qué hay que saber antes, a la vista. `ventana`: el agente abre su propia ventana para
 * iniciar sesión; `navegador`: da un enlace que se autoriza en el navegador; `llave`: se pega una llave de API.
 * `direccion`: con la llave se puede escribir dónde está (FreeLLMAPI en otra computadora); sin ella, se busca en esta.
 * `sinLlave` (Ollama): no tiene llave que pegar; solo se busca, o se escribe dónde está.
 */
const OTROS: Record<OtroAgente, { titulo: string; logo: string; como: 'ventana' | 'navegador' | 'llave'; texto: ReactNode; ayuda?: ReactNode; uso?: string; abreSolo?: string; beta?: boolean; direccion?: string; sinLlave?: boolean }> = {
  deepseek: {
    titulo: 'DeepSeek · con tu llave de API',
    logo: 'deepseek',
    como: 'llave',
    beta: true,
    texto: 'Trabaja en el mismo Claude Code de Sloth, con los modelos de DeepSeek: las skills, los subagentes y el navegador van igual que con Claude. Se cobra por uso, del saldo de tu cuenta de DeepSeek.',
    ayuda: (
      <>
        Créala en{' '}
        <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noreferrer">
          platform.deepseek.com
        </a>{' '}
        y ponle saldo. Se guarda solo en Sloth, en esta computadora.
      </>
    )
  },
  openrouter: {
    titulo: 'OpenRouter · con tu llave de API',
    logo: 'openrouter',
    como: 'llave',
    beta: true,
    texto: 'Trabaja en el mismo Claude Code de Sloth, con el modelo que elijas del catálogo de OpenRouter, de la marca que sea: las skills, los subagentes y el navegador van igual que con Claude. Se cobra por uso, de tus créditos de OpenRouter; sus modelos gratis no gastan.',
    ayuda: (
      <>
        Créala en{' '}
        <a href="https://openrouter.ai/settings/keys" target="_blank" rel="noreferrer">
          openrouter.ai
        </a>
        . Para los modelos de pago, ponle créditos; los gratis tienen un tope de mensajes al día. Se guarda solo en Sloth, en esta computadora.
      </>
    )
  },
  freellmapi: {
    titulo: 'FreeLLMAPI · gratis, en tu computadora',
    logo: 'freellmapi',
    como: 'llave',
    beta: true,
    direccion: 'Dirección, solo si está en otra computadora',
    texto: 'Trabaja en el mismo Claude Code de Sloth, con los modelos gratis que juntes en FreeLLMAPI: un programa que instalas tú y que reparte lo que le pides entre los rangos gratis de Google, Groq, NVIDIA y otros. Tiene que estar abierto mientras Sloth trabaja.',
    ayuda: (
      <>
        Instala{' '}
        <a href="https://github.com/tashfeenahmed/freellmapi#readme" target="_blank" rel="noreferrer">
          FreeLLMAPI
        </a>{' '}
        y pega aquí su llave única, la que empieza con «freellmapi-» (en su icono de la bandeja, «Copiar clave»). Ya trae encendidos los proveedores que no piden
        llave; con las llaves gratis de los demás alcanza para más. Sloth lo busca en esta computadora. Se guarda solo en Sloth, en esta computadora.
      </>
    )
  },
  ollama: {
    titulo: 'Ollama · modelos en tu computadora',
    logo: 'ollama',
    como: 'llave',
    sinLlave: true,
    beta: true,
    direccion: 'Dirección, solo si está en otra computadora',
    texto: 'Trabaja en el mismo Claude Code de Sloth, con los modelos que tengas en Ollama: los que corren en tu computadora, sin cuenta ni internet, y los de su nube, con tu cuenta de Ollama. Tiene que estar abierto mientras Sloth trabaja.',
    ayuda: (
      <>
        Instala{' '}
        <a href="https://ollama.com/download" target="_blank" rel="noreferrer">
          Ollama
        </a>{' '}
        y baja un modelo que use herramientas (los hay en{' '}
        <a href="https://ollama.com/search?c=tools" target="_blank" rel="noreferrer">
          ollama.com
        </a>
        ). En sus ajustes, sube el contexto («Context length») a 64k o más: con menos, un hilo de Sloth no le cabe. Un video pide un modelo capaz; los más chicos se
        pierden con las herramientas. Sloth lo busca en esta computadora.
      </>
    )
  },
  grok: {
    titulo: 'Grok · xAI',
    logo: 'grok',
    como: 'ventana',
    beta: true,
    texto: 'Sloth trabaja con tu cuenta de Grok. Al conectar se abre una ventana de Grok que te lleva a autorizarla en el navegador.',
    uso: 'https://grok.com'
  },
  antigravity: {
    titulo: 'Antigravity · Google',
    logo: 'antigravity',
    como: 'navegador',
    beta: true,
    abreSolo: 'Abriendo Antigravity: al terminar se abre sola la página de Google',
    texto: 'Sloth trabaja con tu cuenta de Google en Antigravity, con sus modelos de Gemini. Si esa cuenta paga Google AI Pro o Ultra, usa la cuota de tu plan; si no, la gratis. La cuenta se autoriza en el navegador.'
  },
  gemini: {
    titulo: 'Gemini · con tu llave de API',
    logo: 'gemini',
    como: 'llave',
    beta: true,
    texto: 'Trabaja con Gemini CLI y tu llave de AI Studio: no con tu cuenta ni tu plan de Google, que Gemini CLI ya no acepta. Si pagas Google AI Pro o Ultra, tu plan se usa en Antigravity. La llave gratis alcanza para probar; para trabajar, actívale la facturación.',
    ayuda: (
      <>
        Créala en{' '}
        <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
          aistudio.google.com
        </a>
        . Se guarda solo en Sloth, en esta computadora.
      </>
    )
  },
  cursor: {
    titulo: 'Cursor',
    logo: 'cursor',
    como: 'navegador',
    texto: 'Sloth trabaja con tu cuenta de Cursor, que pide un plan de pago para su agente. La cuenta se autoriza en el navegador.'
  },
  muse: {
    titulo: 'Muse Code · Meta',
    logo: 'muse',
    como: 'ventana',
    texto: 'Sloth trabaja con tu cuenta de Meta. Al conectar se abre una ventana de Muse Code que te lleva a autorizarla.'
  },
  pi: {
    titulo: 'Pi',
    logo: 'pi',
    como: 'ventana',
    beta: true,
    texto: 'Pi trabaja con el proveedor que conectes en él: tu plan de Claude, de ChatGPT o de Copilot, Gemini o una llave de API (DeepSeek, OpenRouter…).',
    ayuda: (
      <>
        En la ventana de Pi, elige tu proveedor y sigue sus pasos: se cierra sola al terminar. Pi también usa las llaves de API que tengas en las variables
        de tu usuario, pero no las que guardaste en Sloth, salvo que se lo elijas aquí.
      </>
    )
  },
  omp: {
    titulo: 'omp · oh-my-pi',
    logo: 'omp',
    como: 'ventana',
    beta: true,
    texto: 'omp es Pi con más herramientas, y trabaja con el proveedor que conectes en él: tu plan de Claude, de ChatGPT o de Copilot, o una llave de API (DeepSeek, OpenRouter…).',
    ayuda: (
      <>
        En la ventana de omp, elige tu proveedor y sigue sus pasos. Si ya tienes omp instalado, Sloth usa ese, con sus mismas cuentas. omp también usa las
        llaves de API que tengas en las variables de tu usuario, pero no las que guardaste en Sloth.
      </>
    )
  }
}

/**
 * Un agente de los demás: su cuenta, su versión y el botón para conectarla, según cómo se conecta. `aviso`: encima del
 * compositor y en la bienvenida, solo mientras falte la cuenta.
 */
export function CuentaAgente({ p, aviso = false, onFalta }: { p: OtroAgente; aviso?: boolean; onFalta?(falta?: boolean): void }) {
  const o = OTROS[p]
  const c = useCuenta(true, p)
  const { agentes, error } = useAgentes(c.ocupado || !!c.cuenta?.conectando)
  const a = agentes?.[p]
  const version = useVersion(p, !aviso, a?.instalado)
  const [pegando, setPegando] = useState(false)
  const [llave, setLlave] = useState('')
  const [direccion, setDireccion] = useState('')
  const cuenta = c.cuenta
  const falta = cuenta ? !cuenta.conectada : undefined
  useEffect(() => onFalta?.(falta), [falta])
  if (aviso && !falta) return null
  const espera = cuenta?.conectando
  const guardarLlave = (nueva: string | null) =>
    c.pedir(`/api/${p}/acceso`, { api: !!nueva, llave: nueva, ...(o.direccion ? { direccion } : {}) }).then((x) => x && (setPegando(false), setLlave(''), setDireccion('')))
  const conectar = () => {
    if (o.como === 'llave') return setPegando(true)
    if (o.como === 'ventana') return void c.conectar()
    if (o.abreSolo) return void c.conectar()
    // En el navegador: la pestaña se abre en el clic para que no la bloqueen, y va al enlace cuando llega.
    const ventana = window.open('about:blank', '_blank')
    if (ventana) ventana.opener = null
    void c.conectar().then((x) => {
      const url = x?.conectando?.url
      if (ventana && url) ventana.location.href = url
      else ventana?.close()
    })
  }
  const elegir = (que: string) => {
    const [accion, id] = que.split(':')
    if (accion === 'uso') window.open(cuenta?.uso ?? o.uso, '_blank', 'noreferrer')
    else if (accion === 'cambiar') o.como === 'llave' ? setPegando(true) : conectar()
    else if (id) void c.pedir(`/api/${p}/${accion}`, { id })
    else if (accion === 'quitar') void (o.como === 'llave' ? guardarLlave(null) : c.pedir(`/api/${p}/salir`, {}))
  }
  // Con varias cuentas (Antigravity), como OpenCode: conectar otra, quitar la que está en uso o cambiar a otra.
  const activa = cuenta?.cuentas?.find((x) => x.activa)
  const otras = cuenta?.cuentas?.filter((x) => !x.activa) ?? []
  const contenido = (
    <div className="item">
      <div className="fila">
        <Logo de={o.logo} nombre={o.titulo} />
        <div className="fila-nombre">
          <strong>
            {o.titulo}
            {o.beta && <span className="beta">Beta</span>}
          </strong>
          {cuenta?.conectada ? (
            <Picker
              className="sub"
              label={cuenta.quien || 'Cuenta conectada'}
              value=""
              disabled={c.ocupado}
              groups={[
                {
                  label: o.sinLlave ? 'Conexión' : o.como === 'llave' ? 'Llave' : 'Cuenta',
                  options: [
                    ...(cuenta.uso || o.uso ? [{ value: 'uso', label: o.como === 'llave' ? 'Ver tu saldo ↗' : 'Ver tu uso ↗' }] : []),
                    { value: 'cambiar', label: o.sinLlave ? 'Buscarlo otra vez o cambiar de dirección' : o.como === 'llave' ? 'Cambiar de llave' : activa ? 'Conectar otra cuenta' : 'Volver a autorizar' },
                    activa && otras.length
                      ? { value: `quitar:${activa.id}`, label: 'Quitar esta cuenta' }
                      : { value: 'quitar', label: o.sinLlave ? 'Desconectar' : o.como === 'llave' ? 'Quitar la llave' : 'Cerrar sesión' },
                  ],
                },
                ...(otras.length ? [{ label: 'Cambiar a', options: otras.map((x) => ({ value: `usar:${x.id}`, label: x.quien })) }] : []),
              ]}
              onChange={elegir}
            />
          ) : (
            <span>{o.texto}</span>
          )}
        </div>
        {a?.instalando ? <Bajando a={a} /> : a?.instalado && !aviso ? version.estado : null}
        {a?.instalando ? null : espera ? (
          <>
            <span className="estado moviendo">{o.como === 'ventana' ? 'Esperando a la ventana…' : 'Esperando al navegador…'}</span>
            {o.como === 'navegador' && (
              <button className="ghost small" disabled={c.ocupado} onClick={() => void c.pedir(`/api/${p}/cancelar`, {})}>
                Cancelar
              </button>
            )}
          </>
        ) : (
          cuenta &&
          !cuenta.conectada &&
          !pegando && (
            <button className="primary" disabled={c.ocupado} onClick={conectar}>
              {c.ocupado ? 'Conectando…' : o.como === 'llave' && !o.sinLlave ? 'Añadir llave' : `Conectar con ${o.titulo.split(' ·')[0]}`}
            </button>
          )
        )}
      </div>
      {p === 'antigravity' && activa && !aviso && (
        <p className="fila-extra muted small">
          {cuenta?.plan === 'gratis'
            ? 'Esta cuenta va con la cuota gratis de Antigravity, que se renueva cada semana. Si le pones Google AI Pro o Ultra, Sloth usa la cuota de tu plan sin conectar nada más.'
            : cuenta?.plan
              ? `Esta cuenta tiene ${cuenta.plan}: Sloth usa la cuota de tu plan.`
              : 'Si esta cuenta paga Google AI Pro o Ultra, Sloth usa la cuota de tu plan. Cuál tiene se sabe con su primer hilo.'}
        </p>
      )}
      {activa && !aviso && (
        <p className="fila-extra muted small">
          {otras.length
            ? `Trabaja con ${activa.quien}. Cuando a una cuenta se le acaba la cuota, Sloth sigue con la siguiente.`
            : 'Puedes conectar más cuentas de Google con «Conectar otra cuenta», en el menú de la tuya: cuando a una se le acaba la cuota, Sloth sigue con la siguiente.'}
        </p>
      )}
      {p === 'antigravity' && cuenta?.conectada && !aviso && !espera && <div className="fila-extra"><button type="button" className="boton" onClick={conectar} disabled={c.ocupado}>Agregar cuenta</button></div>}
      {p === 'muse' && cuenta?.conectada && !aviso && <Limites proveedor="muse" />}
      {o.beta && <p className="fila-extra muted small">Está en beta: puedes probarlo, pero puede tener errores. Si te topas con uno, repórtalo en la Comunidad, en Ayuda.</p>}
      {pegando && (
        <form className="fila-extra" onSubmit={(e) => (e.preventDefault(), o.sinLlave ? void guardarLlave(LLAVE_OLLAMA) : llave.trim() && void guardarLlave(llave.trim()))}>
          <div className="opcion-fila">
            {o.sinLlave ? (
              <input type="text" autoFocus placeholder={o.direccion} value={direccion} onChange={(e) => setDireccion(e.target.value)} autoComplete="off" spellCheck={false} />
            ) : (
              <input type="password" autoFocus placeholder="Pega tu llave de API" value={llave} onChange={(e) => setLlave(e.target.value)} autoComplete="off" />
            )}
            <button className="primary" disabled={c.ocupado || (!o.sinLlave && !llave.trim())}>
              {o.sinLlave ? (c.ocupado ? 'Buscando…' : 'Conectar') : c.ocupado ? 'Probando…' : 'Guardar'}
            </button>
            <button type="button" className="ghost" onClick={() => (setPegando(false), setLlave(''), setDireccion(''))}>
              Cancelar
            </button>
          </div>
          {o.direccion && !o.sinLlave && (
            <div className="opcion-fila">
              <input type="text" placeholder={o.direccion} value={direccion} onChange={(e) => setDireccion(e.target.value)} autoComplete="off" spellCheck={false} />
            </div>
          )}
          {o.ayuda && <p className="muted small">{o.ayuda}</p>}
        </form>
      )}
      {espera && o.como === 'ventana' && <p className="fila-extra small"><span>{o.ayuda ?? `Sigue lo que dice la ventana de ${o.titulo.split(' ·')[0]}. Al cerrarla, esto se actualiza solo.`}</span></p>}
      {espera && !espera.url && o.abreSolo && <div className="fila-extra small">{espera.arranque ? <Arranque texto={o.abreSolo} {...espera.arranque} /> : o.abreSolo}</div>}
      {espera?.url && (
        <p className="fila-extra small">
          Autoriza la cuenta en la pestaña que se abrió. Al terminar, esto se actualiza solo.{' '}
          <a href={espera.url} target="_blank" rel="noreferrer">
            Abrir la página de inicio de sesión ↗
          </a>
        </p>
      )}
      {!cuenta?.conectada && !espera && !pegando && o.como === 'ventana' && o.ayuda && !aviso && <p className="fila-extra muted small"><span>{o.ayuda}</span></p>}
      {cuenta?.llavesSloth && !!cuenta.llavesSloth.de.length && !aviso && (
        <div className="fila-extra pago">
          <span className="muted small">
            Tienes en Sloth llaves de {cuenta.llavesSloth.de.join(', ')}.{' '}
            {cuenta.llavesSloth.usar ? `${o.titulo} las usa, y lo que hagas con esos modelos se cobra por uso en ellas.` : `${o.titulo} no las ve: así no cobra en ellas sin que lo elijas.`}
          </span>
          <Interruptor on={cuenta.llavesSloth.usar} disabled={c.ocupado} onCambiar={(usar) => void c.pedir(`/api/${p}/llaves`, { usar })} etiqueta="Usarlas en Pi" />
        </div>
      )}
      <Fallo error={c.error || error || a?.error} />
      {version.aviso}
    </div>
  )
  return aviso ? <section className="panel cuenta-aviso">{contenido}</section> : contenido
}
