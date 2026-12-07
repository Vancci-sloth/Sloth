import { type ReactNode, useEffect, useRef, useState } from 'react'
import { type Proveedor, proveedorDe } from '../../shared/providers'
import { ritmoLimite, textoRitmo } from '../../shared/ritmo-limite'
import type { CuentaClaude as Cuenta, EstadoAgente, LimitesClaude, Model, VersionClaude } from '../../shared/types'
import { api, leerCuenta } from './api'
import { Picker } from './Composer'
import { Logo } from './Logos'
import { Fallo } from './OpcionesBase'
import { Segmento } from './Segmento'
import { ALLA, enLaWeb } from './web'

/** Opciones abierta en la sección de Agentes: a ella lleva el aviso de la cuenta que falta. */
const AGENTES = '/opciones/agentes'

/** Los agentes que llegaron después de Claude, Codex y OpenCode (`server/proveedores.ts`), en el orden de Opciones. */
export const OTROS_AGENTES = ['deepseek', 'openrouter', 'freellmapi', 'ollama', 'grok', 'antigravity', 'gemini', 'cursor', 'muse', 'pi', 'omp'] as const satisfies readonly Proveedor[]
export type OtroAgente = (typeof OTROS_AGENTES)[number]

const CUENTA_CONECTADA = 'sloth-cuenta-conectada'

/**
 * La cuenta de Claude con la que trabaja Sloth (la de Claude Code en esta computadora). «Conectar con Claude» abre el
 * navegador para autorizarla; si no se abrió, el enlace de respaldo da un código que se pega aquí. Sirve también para
 * cambiar de cuenta: vuelve a autorizar.
 */
export function useCuenta(fresco = false, proveedor = 'claude') {
  const [cuenta, setCuenta] = useState<Cuenta | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')

  // El servidor recuerda la cuenta conectada; `fresco` (Opciones) le pide mirarla otra vez.
  const leer = (de = '') => leerCuenta<Cuenta>(`/api/${proveedor}/cuenta${de}`).then((cuenta) => { setCuenta(cuenta); setError('') }, (e) => setError(e.message))
  useEffect(() => void leer(fresco ? '?fresco' : ''), [])

  // Mientras autorizas en el navegador, se mira cada dos segundos si ya entraste.
  const conectando = !!cuenta?.conectando
  useEffect(() => {
    if (!conectando) return
    const id = setInterval(() => leer(), 2000)
    return () => clearInterval(id)
  }, [conectando])
  // Al entrar o al cerrar sesión, el inicio vuelve a mirar qué cuentas hay (`useCuentas`).
  const antes = useRef<boolean>(undefined)
  useEffect(() => {
    if (!cuenta) return
    if (antes.current !== undefined && antes.current !== cuenta.conectada) dispatchEvent(new Event(CUENTA_CONECTADA))
    antes.current = cuenta.conectada
  }, [cuenta?.conectada])

  function pedir(ruta: string, datos: unknown) {
    setOcupado(true)
    setError('')
    return api<Cuenta>(ruta, datos)
      .then((cuenta) => { setCuenta(cuenta); return cuenta })
      .catch((e) => setError(e.message))
      .finally(() => setOcupado(false))
  }

  return { cuenta, ocupado, error: error || cuenta?.error, conectar: () => pedir(`/api/${proveedor}/conectar`, {}), pedir }
}

type UsoCuenta = ReturnType<typeof useCuenta>

/**
 * Mientras autorizas: qué hacer. El código de respaldo se pega en la ventana de Claude Code, no aquí: el inicio de sesión
 * es todo de Anthropic (ver `server/cuenta.ts`).
 */
function Autorizando({ c }: { c: UsoCuenta }) {
  if (!c.cuenta?.conectando) return null
  // Desde la web, el inicio de sesión sale en el panel de abajo a la derecha (`VentanasRemotas.tsx`).
  if (enLaWeb)
    return (
      <div className="fila-extra">
        <p className="small">Sigue los pasos en el panel «En {ALLA}», abajo a la derecha: abre el enlace, entra con tu cuenta y pega ahí el código que te da. Al terminar, esto se actualiza solo.</p>
      </div>
    )
  return (
    <div className="fila-extra">
      <p className="small">Autoriza a Claude Code en la pestaña que se abrió. Al terminar, esto se actualiza solo.</p>
      <p className="muted small">¿No se abrió el navegador? Sigue lo que dice la ventana de Claude Code: ahí mismo te da el enlace y te pide el código.</p>
    </div>
  )
}

/**
 * Dónde se sacan las llaves de API de cada agente, dónde se ve lo que gastan y qué pasa con los hilos al cambiar: los de
 * Codex siguen con lo que empezaron (`SessionMeta.conLlave`).
 */
const API = {
  claude: {
    marca: 'Anthropic',
    llaves: 'https://console.anthropic.com/settings/keys',
    uso: 'https://console.anthropic.com/usage',
    hilos: 'Los hilos que trabajan ahora siguen como empezaron; los demás cambian con su siguiente mensaje.'
  },
  codex: {
    marca: 'OpenAI',
    llaves: 'https://platform.openai.com/api-keys',
    uso: 'https://platform.openai.com/usage',
    hilos: 'Cada hilo de Codex sigue con lo que empezó, cuenta o llave; los nuevos usan lo que elijas.'
  }
}

/**
 * Pagar con una llave de API en vez de con la suscripción (`server/acceso.ts`): en Opciones, `selector`, a la vista
 * bajo cada agente; en los avisos, `boton`; y el campo donde se pega la llave. La llave se queda guardada al volver a la
 * suscripción, para cambiar sin pegarla otra vez.
 */
function useLlave(c: UsoCuenta, proveedor: 'claude' | 'codex') {
  const [pegando, setPegando] = useState(false)
  const [llave, setLlave] = useState('')
  /** Claude: otra dirección compatible con la API de Anthropic (un proxy), como el «custom base URL» de Cline. */
  const [direccion, setDireccion] = useState('')
  const l = c.cuenta?.llave
  const a = API[proveedor]
  const cambiar = (api: boolean, nueva?: string | null) =>
    c.pedir(`/api/${proveedor}/acceso`, { api, llave: nueva, ...(nueva ? { direccion } : {}) }).then((cuenta) => cuenta && (setPegando(false), setLlave('')))
  const otra = proveedor === 'claude' && !!direccion.trim()
  const host = (d?: string) => d?.replace(/^https?:\/\//, '')
  // Con la llave, el menú de la cuenta lleva a lo que se gasta; lo demás está en `selector`.
  const menu = l?.activa && !l.direccion ? [{ label: 'Llave de API', options: [{ value: 'uso-api', label: 'Ver lo que gastas ↗' }] }] : []
  /** Lo que toca hacer con lo elegido en el menú; `false` si no es de la llave. */
  const elegir = (que: string) => que === 'uso-api' && (window.open(a.uso, '_blank', 'noreferrer'), true)
  /** Elegir la llave sin ninguna guardada abre el campo; volver a la suscripción lo cierra. */
  const elegirPago = (pago: 'cuenta' | 'api') => {
    if (pago === 'cuenta') {
      setPegando(false)
      if (l?.activa) void cambiar(false)
    } else if (!l) setPegando(true)
    else if (!l.activa) void cambiar(true)
  }
  const selector = (
    <div className="fila-extra pago">
      <span className="muted small">Paga con</span>
      <Segmento
        label="Cómo paga"
        valor={pegando || l?.activa ? 'api' : 'cuenta'}
        opciones={[
          { id: 'cuenta', texto: 'Tu suscripción', disabled: c.ocupado },
          { id: 'api', texto: l ? `Llave de API …${l.final}${l.direccion ? ` · ${host(l.direccion)}` : ''}` : 'Llave de API', disabled: c.ocupado },
        ]}
        onCambio={elegirPago}
      />
      {l && !pegando && (
        <>
          <button className="ghost small" disabled={c.ocupado} onClick={() => (setDireccion(l.direccion ?? ''), setPegando(true))}>
            Cambiar de llave
          </button>
          <button className="ghost small" disabled={c.ocupado} onClick={() => void cambiar(false, null)}>
            Quitar
          </button>
        </>
      )}
    </div>
  )
  const boton = !pegando && (
    <button className="ghost" disabled={c.ocupado} onClick={() => (l ? void cambiar(true) : setPegando(true))}>
      Usar llave de API
    </button>
  )
  const formulario = pegando && (
    <form className="fila-extra" onSubmit={(e) => (e.preventDefault(), llave.trim() && void cambiar(true, llave))}>
      <div className="opcion-fila">
        <input type="password" autoFocus placeholder={`Pega tu llave de ${a.marca}`} value={llave} onChange={(e) => setLlave(e.target.value)} autoComplete="off" />
        <button className="primary" disabled={c.ocupado || !llave.trim()}>
          {c.ocupado ? 'Probando…' : 'Guardar'}
        </button>
        <button type="button" className="ghost" onClick={() => (setPegando(false), setLlave(''))}>
          Cancelar
        </button>
      </div>
      {proveedor === 'claude' && (
        <input
          type="url"
          placeholder="Otra dirección (opcional), como https://api.ejemplo.com"
          value={direccion}
          onChange={(e) => setDireccion(e.target.value)}
          autoComplete="off"
          spellCheck={false}
        />
      )}
      <p className="muted small">
        {otra ? (
          <>Se cobra en el servicio de esa dirección, que debe ser compatible con la API de Anthropic. </>
        ) : (
          <>
            Se cobra por uso en tu cuenta de{' '}
            <a href={a.llaves} target="_blank" rel="noreferrer">
              {a.marca}
            </a>
            , no en tu plan.{' '}
          </>
        )}
        Se guarda solo en Sloth, en esta computadora. {a.hilos}
      </p>
    </form>
  )
  return { activa: !!l?.activa, menu, elegir, selector, boton, formulario }
}

/**
 * Con qué va un hilo nuevo si no está la cuenta de Claude (`undefined` mientras no se sabe; `false`, con Claude o sin
 * ninguno): con ChatGPT si está su cuenta, con OpenCode si está la suya y, si no, con el primero de los demás agentes que
 * tenga modelos (solo los tiene con su cuenta). «Optimizado» se midió con Claude y no podría empezar. Se vuelve a mirar
 * al conectar una cuenta.
 */
export function useSinClaude(models: Model[] = []) {
  const { cuentas, otro } = useCuentas(models)
  const sin: Proveedor | false | undefined = cuentas === 'ninguna' ? (otro ?? false) : cuentas === 'claude' ? false : cuentas
  return sin
}

/** Si hay alguna IA conectada, la que sea (`undefined` mientras no se sabe): la bienvenida pide la primera si no. */
export function useConAgente(models: Model[] = [], habilitado = true) {
  const { cuentas, otro } = useCuentas(models, habilitado)
  return cuentas && (cuentas !== 'ninguna' || !!otro)
}

type Cuentas = 'claude' | 'codex' | 'opencode' | 'ninguna'
/**
 * Lo último que se supo de las cuentas, en memoria y en esta computadora: cada «Nuevo chat» monta el inicio otra vez, y
 * sin esto se dibujaba con «Optimizado» hasta que respondía el servidor, y la barra del compositor saltaba.
 */
let cuentasSabidas: Cuentas | undefined = (() => {
  try {
    return (localStorage.getItem('sloth-cuentas') as Cuentas | null) ?? undefined
  } catch {
    return undefined
  }
})()

/** Qué cuenta hay de Claude, ChatGPT u OpenCode, por ese orden, y el primero de los demás agentes que tenga modelos. */
function useCuentas(models: Model[], habilitado = true) {
  const [cuentas, setCuentas] = useState<Cuentas | undefined>(cuentasSabidas)
  // El plan no tiene fila de cuenta, pero con él también se puede trabajar.
  const otro = ([...OTROS_AGENTES, 'sloth'] as const).find((p) => models.some((m) => proveedorDe(m.id) === p))
  useEffect(() => {
    if (!habilitado) return
    let vivo = true
    const saber = (c: Cuentas) => {
      cuentasSabidas = c
      try {
        localStorage.setItem('sloth-cuentas', c)
      } catch {}
      if (vivo) setCuentas(c)
    }
    const leer = () =>
      Promise.all([leerCuenta<Cuenta>('/api/claude/cuenta'), leerCuenta<Cuenta>('/api/codex/cuenta'), leerCuenta<Cuenta>('/api/opencode/cuenta')]).then(
        ([claude, codex, opencode]) => saber(claude.conectada ? 'claude' : codex.conectada ? 'codex' : opencode.conectada ? 'opencode' : 'ninguna'),
        () => vivo && setCuentas('claude')
      )
    void leer()
    addEventListener(CUENTA_CONECTADA, leer)
    return () => {
      vivo = false
      removeEventListener(CUENTA_CONECTADA, leer)
    }
  }, [habilitado])
  return { cuentas, otro }
}

/**
 * Si el programa de cada agente ya se bajó (`server/agentes.ts`). Mientras se baja alguno, o con `vigilar` (se está
 * conectando una cuenta, que lo baja antes), se mira cada dos segundos. Al acabar, avisa como al conectar una cuenta.
 */
let agentesSabidos: Record<Proveedor, EstadoAgente> | undefined
let consultaAgentes: Promise<Record<Proveedor, EstadoAgente>> | undefined
function consultarAgentes() {
  return consultaAgentes ??= api<Record<Proveedor, EstadoAgente>>('/api/agentes')
    .then((estado) => { agentesSabidos = estado; return estado })
    .finally(() => { consultaAgentes = undefined })
}
export function useAgentes(vigilar = false) {
  const [agentes, setAgentes] = useState<Record<Proveedor, EstadoAgente> | undefined>(agentesSabidos)
  const [error, setError] = useState('')
  const leer = () => consultarAgentes().then((agentes) => { setAgentes(agentes); setError('') }, (e) => setError(e.message))
  // Comprueba también al terminar de conectar: una descarga rápida puede acabar entre dos sondeos.
  useEffect(() => void leer(), [vigilar])
  const bajando = !!agentes && Object.values(agentes).some((a) => a.instalando)
  useEffect(() => {
    if (!bajando && !vigilar) return
    const id = setInterval(() => { if (!document.hidden) void leer() }, 2000)
    return () => clearInterval(id)
  }, [bajando, vigilar])
  const antes = useRef(bajando)
  useEffect(() => {
    if (antes.current && !bajando) dispatchEvent(new Event(CUENTA_CONECTADA))
    antes.current = bajando
  }, [bajando])
  const bajar = (p: Proveedor) => {
    setError('')
    return api<Record<Proveedor, EstadoAgente>>(`/api/${p}/descargar`, {}).then(setAgentes, (e) => setError(e.message))
  }
  return { agentes, error, bajar }
}

/** «Descargando Claude Code (290 MB)…», mientras se baja el programa del agente; si no, nada. */
export function Bajando({ a }: { a?: EstadoAgente }) {
  return a?.instalando ? <span className="estado moviendo">Descargando {a.nombre} ({a.pesa})…</span> : null
}

/**
 * A quien empieza no se le habla de Claude ni de llaves: se le manda a elegir su IA, en Opciones → Agentes. Lo ven el
 * compositor y la bienvenida, que se cierra al ir (`onIr`).
 */
export function AvisoPrimerAgente({ onIr }: { onIr?(): void }) {
  return (
    <section className="panel cuenta-aviso">
      <div className="item">
        <div className="fila">
          <Logo de="python-sloth" />
          <div className="fila-nombre">
            <strong>Conecta tu primer agente</strong>
            <span>Sloth hace los videos con una IA: Claude, ChatGPT, OpenCode (gratis) u otra. Elige una en Opciones y conéctala una sola vez.</span>
          </div>
          <button className="primary" onClick={() => (onIr?.(), (location.hash = AGENTES))}>
            Conectar la IA
          </button>
        </div>
      </div>
    </section>
  )
}

export function AvisoClaude({ onFalta, aAgentes }: { onFalta?(falta?: boolean): void; aAgentes?: boolean }) {
  const c = useCuenta()
  const { agentes } = useAgentes(!!c.cuenta?.conectando)
  const llave = useLlave(c, 'claude')
  const falta = c.cuenta ? !c.cuenta.conectada : undefined
  useEffect(() => onFalta?.(falta), [falta])
  if (!c.cuenta || !falta) return null
  if (aAgentes) return <AvisoPrimerAgente />
  return (
    <section className="panel cuenta-aviso">
      <div className="item">
        <div className="fila">
          <Logo de="claude" />
          <div className="fila-nombre">
            <strong>Conecta tu cuenta de Claude</strong>
            {!c.cuenta.conectando && <span>Sloth trabaja con tu plan de pago de Claude (Pro o Max), o con una llave de API. La cuenta se autoriza una sola vez en el navegador.</span>}
          </div>
          {agentes?.claude.instalando ? (
            <Bajando a={agentes.claude} />
          ) : c.cuenta.conectando ? (
            <span className="estado moviendo">Esperando al navegador…</span>
          ) : (
            <>
              {llave.boton}
              <button className="primary" disabled={c.ocupado} onClick={c.conectar}>
                {c.ocupado ? 'Abriendo el navegador…' : 'Conectar con Claude'}
              </button>
            </>
          )}
        </div>
        {llave.formulario}
        <Autorizando c={c} />
        <Fallo error={c.error} />
      </div>
    </section>
  )
}

/**
 * La misma cuenta de ChatGPT que usa Codex en esta computadora. El navegador termina la autorización. En Opciones se ve
 * como Claude Code: la cuenta con su menú, la versión y los límites del plan.
 */
export function CuentaCodex({ aviso = false, onFalta }: { aviso?: boolean; onFalta?(falta?: boolean): void }) {
  const c = useCuenta(true, 'codex')
  const { agentes } = useAgentes(c.ocupado)
  const llave = useLlave(c, 'codex')
  const version = useVersion('codex', !aviso, agentes?.codex.instalado)
  const falta = c.cuenta ? !c.cuenta.conectada : undefined
  useEffect(() => onFalta?.(falta), [falta])
  if (aviso && !falta) return null
  const cuenta = c.cuenta
  const url = cuenta?.conectando?.url
  const conectar = (perfil?: string) => {
    // Se abre en el clic para que el navegador no bloquee la pestaña mientras llega la URL.
    const ventana = window.open('about:blank', '_blank')
    if (ventana) ventana.opener = null
    void c.pedir('/api/codex/conectar', { perfil }).then((cuenta) => {
      if (ventana && cuenta?.conectando?.url) ventana.location.href = cuenta.conectando.url
      else ventana?.close()
    })
  }
  const contenido = (
    <div className="item">
      <div className="fila">
        <Logo de="codex" />
        <div className="fila-nombre">
          <strong>Codex · ChatGPT</strong>
          {cuenta?.conectada ? (
            <Picker
              className="sub"
              label={[cuenta.quien, conMayuscula(cuenta.plan)].filter(Boolean).join(' · ') || 'Cuenta conectada'}
              value=""
              disabled={c.ocupado}
              groups={[
                ...(llave.activa
                  ? []
                  : [
                      {
                        label: 'Cuenta',
                        options: [
                          { value: 'uso', label: 'Ver tu uso ↗' },
                          { value: 'cambiar', label: 'Cambiar de cuenta' },
                          { value: 'salir', label: 'Cerrar sesión' },
                        ],
                      },
                    ]),
                ...llave.menu,
              ]}
              onChange={(que) =>
                llave.elegir(que) ||
                (que === 'uso' ? window.open('https://chatgpt.com/codex/settings/usage', '_blank', 'noreferrer') : que === 'salir' ? void c.pedir('/api/codex/salir', {}) : conectar())
              }
            />
          ) : (
            <span>Sloth trabaja con tu plan de pago de ChatGPT (Plus o Pro), o con una llave de API, y con ella hace las imágenes de los videos: portadas y personajes. La cuenta se autoriza en el navegador.</span>
          )}
        </div>
        {agentes?.codex.instalando ? <Bajando a={agentes.codex} /> : version.estado}
        {agentes?.codex.instalando ? null : cuenta?.conectando ? (
          <span className="estado moviendo">Esperando al navegador…</span>
        ) : (
          cuenta &&
          !cuenta.conectada && (
            <>
              {aviso && llave.boton}
              <button className="primary" disabled={c.ocupado} onClick={() => conectar()}>
                {c.ocupado ? 'Conectando…' : 'Conectar con ChatGPT'}
              </button>
            </>
          )
        )}
      </div>
      {!aviso && cuenta && llave.selector}
      {llave.formulario}
      {url && <p className="fila-extra small"><a href={url} target="_blank" rel="noreferrer">Abrir inicio de sesión de ChatGPT ↗</a>{cuenta?.conectando?.codigo ? <> y escribe este código: <strong className="mono">{cuenta.conectando.codigo}</strong></> : null}. Vuelve aquí después de autorizar.</p>}
      {!aviso && cuenta?.conectada && <Limites key={cuenta.quien} proveedor="codex" />}
      <Fallo error={c.error} />
      {version.aviso}
    </div>
  )
  return aviso ? <section className="panel cuenta-aviso">{contenido}</section> : <>{contenido}{cuenta && !llave.activa && <CuentasDelAgente c={c} p="codex" conectar={conectar} />}</>
}

/** `plus` → `Plus`: el plan como lo escribe su marca. */
const conMayuscula = (s?: string) => s && s[0].toUpperCase() + s.slice(1)

/**
 * La versión de un agente (`estado`, a la derecha de su fila), la que trae Sloth: llega al día con cada versión de Sloth.
 * `aviso`, debajo, si no se pudo leer.
 */
export function useVersion(de: Proveedor, mirar = true, instalado?: boolean) {
  const [p, setVersion] = useState<VersionClaude | null>(null)
  const [error, setError] = useState('')

  // Se vuelve a preguntar al terminar de bajarse el agente: si no, seguiría diciendo «No está instalado».
  useEffect(() => {
    if (mirar) void api<VersionClaude>(`/api/${de}/version`).then(setVersion, (e) => setError(e.message))
  }, [instalado])

  let estado: ReactNode
  if (!mirar) estado = null
  else if (!p) estado = <span className="muted small">{error ? '' : 'Buscando versión…'}</span>
  else if (!p.instalada) estado = <span className="estado apagado">No está instalado</span>
  else estado = <span className="estado">{p.instalada}</span>
  const aviso = error && <p className="bad small fila-extra">{error}</p>
  return { estado, aviso }
}

/** Claude Code: con qué cuenta trabaja y qué versión tiene. */
export function Agentes() {
  const c = useCuenta(true)
  const { agentes } = useAgentes(!!c.cuenta?.conectando)
  const llave = useLlave(c, 'claude')
  const version = useVersion('claude', true, agentes?.claude.instalado)
  const cuenta = c.cuenta
  return (
    <>
      <div className="item">
        <div className="fila">
          <Logo de="claude" />
          <div className="fila-nombre">
            <strong>Claude Code</strong>
            {!cuenta ? (
              <span>{c.error ? 'No se pudo ver la cuenta' : 'Mirando la cuenta…'}</span>
            ) : cuenta.conectada ? (
              <Picker
                className="sub"
                label={[cuenta.quien, conMayuscula(cuenta.plan)].filter(Boolean).join(' · ')}
                value=""
                disabled={c.ocupado}
                groups={[
                  ...(llave.activa
                    ? []
                    : [
                        {
                          label: 'Cuenta',
                          options: [
                            { value: 'uso', label: 'Ver tu uso ↗' },
                            { value: 'cambiar', label: 'Volver a autorizar' },
                            { value: 'salir', label: 'Cerrar sesión' },
                          ],
                        },
                      ]),
                  ...llave.menu,
                ]}
                onChange={(que) =>
                  llave.elegir(que) ||
                  (que === 'uso' ? window.open('https://claude.ai/settings/usage', '_blank', 'noreferrer') : que === 'salir' ? void c.pedir('/api/claude/salir', {}) : c.conectar())
                }
              />
            ) : cuenta.conectando ? (
              <span className="falta">Esperando al navegador…</span>
            ) : (
              <span className="falta">Sin cuenta: Sloth trabaja con tu plan de pago de Claude (Pro o Max) o con una llave de API</span>
            )}
          </div>
          {agentes?.claude.instalando ? <Bajando a={agentes.claude} /> : version.estado}
          {cuenta && !cuenta.conectada && !cuenta.conectando && (
            <button className="primary" disabled={c.ocupado} onClick={c.conectar}>
              {c.ocupado ? 'Abriendo el navegador…' : 'Conectar con Claude'}
            </button>
          )}
        </div>
        {cuenta && llave.selector}
        {llave.formulario}
        <Autorizando c={c} />
        {/* Con una llave de API no hay plan ni límites: se paga por uso. */}
        {cuenta?.conectada && cuenta.plan && <Limites key={cuenta.quien} proveedor="claude" />}
        <Fallo error={c.error} />
        {version.aviso}
      </div>
      {cuenta && !llave.activa && <CuentasDelAgente c={c} p="claude" conectar={(perfil) => void c.pedir('/api/claude/conectar', { perfil })} />}
    </>
  )
}

/**
 * Las cuentas de Claude o de ChatGPT (`server/perfiles-agentes.ts`): la original y las que agregues, cada una con su
 * sesión. La activa es la de los hilos nuevos; cada hilo sigue con la suya. Con una sola, solo «Agregar otra cuenta».
 */
function CuentasDelAgente({ c, p, conectar }: { c: UsoCuenta; p: 'claude' | 'codex'; conectar(perfil: string): void }) {
  const [datos, setDatos] = useState<{ activa: string; perfiles: { id: string; quien?: string; bloqueado?: boolean }[] }>()
  const [error, setError] = useState('')
  const ruta = `/api/${p}/perfiles`
  const conectando = !!c.cuenta?.conectando
  const leer = () => api<NonNullable<typeof datos>>(ruta).then((d) => (setDatos(d), setError('')), (e) => setError(e.message))
  useEffect(() => void leer(), [conectando, c.cuenta?.quien])
  const cambiar = (cuerpo: { usar?: string; quitar?: string }) =>
    api<NonNullable<typeof datos>>(ruta, cuerpo).then((d) => {
      setDatos(d)
      setError('')
      // La cuenta que se ve arriba es la activa: se vuelve a mirar.
      void c.pedir(`/api/${p}/cuenta?fresco`, undefined)
    }, (e) => setError(e.message))
  const bloqueado = c.ocupado || conectando
  const nombre = p === 'claude' ? 'Claude' : 'ChatGPT'
  const lista = datos ? [{ id: 'original', quien: 'La cuenta original' as string | undefined, bloqueado: false }, ...datos.perfiles] : []
  return (
    <div className="item cuentas-agente">
      <div className="fila">
        <div className="fila-nombre">
          <strong>Otras cuentas de {nombre}</strong>
          <span>Los hilos nuevos usan la activa; cada hilo sigue con la suya. Si una llega a su límite, el hilo puede seguir con otra.</span>
        </div>
        <button className="boton" disabled={bloqueado || !datos} onClick={() => conectar('nueva')}>Agregar otra cuenta</button>
      </div>
      {datos && datos.perfiles.length > 0 && (
        <ul className="cuentas-agente-lista">
          {lista.map(({ id, quien, bloqueado: otroCorreo }) => {
            const autorizada = !!quien && !otroCorreo
            return (
              <li key={id}>
                <span title={quien}>{quien ?? 'Sin autorizar'}{otroCorreo && ' · entró otro correo'}</span>
                {datos.activa === id && autorizada ? (
                  <span className="estado">Activa</span>
                ) : autorizada ? (
                  <button className="ghost small" disabled={bloqueado} onClick={() => void cambiar({ usar: id })}>Usar en los hilos nuevos</button>
                ) : (
                  <button className="ghost small" disabled={bloqueado} onClick={() => conectar(id)}>Autorizar</button>
                )}
                {id !== 'original' && <button className="ghost small" disabled={bloqueado} title="Quita la cuenta y su sesión de esta computadora" onClick={() => confirm(`¿Quitar ${quien ?? 'esta cuenta'} de Sloth?`) && void cambiar({ quitar: id })}>Quitar</button>}
              </li>
            )
          })}
        </ul>
      )}
      <Fallo error={error} />
    </div>
  )
}

/**
 * Cuánto va de los límites del plan de Claude o de ChatGPT, debajo de la cuenta: una barra por ventana, verde con holgura,
 * ámbar si se acerca y roja casi al tope, con cuándo vuelve a cero y si a ese paso alcanza (`shared/ritmo-limite.ts`).
 * Preguntarlo abre Claude Code (o Codex): solo aquí, y el servidor lo guarda un minuto. Los de Muse son lo último que
 * avisó mientras trabajaba; sin eso, no sale nada.
 */
export function Limites({ proveedor }: { proveedor: Proveedor }) {
  const [limites, setLimites] = useState<LimitesClaude | null>(null)
  const [fallo, setFallo] = useState(false)
  useEffect(() => void api<LimitesClaude>(`/api/${proveedor}/limites`).then(setLimites, () => setFallo(true)), [])
  if (fallo) return <p className="muted small fila-extra">No se pudo ver cuánto llevas de los límites del plan.</p>
  if (!limites) return <p className="muted small fila-extra">Mirando los límites del plan…</p>
  if (!limites.ventanas.length) return null
  return (
    <div className="fila-extra limites">
      {limites.ventanas.map((v) => (
        <div key={v.nombre} className="limite">
          <div className="limite-nombre">
            <span>{v.nombre}</span>
            <span>{Math.round(v.uso)} %</span>
          </div>
          <div className={`limite-barra${v.uso >= 90 ? ' lleno' : v.uso >= 70 ? ' alto' : ''}`} role="meter" aria-label={v.nombre} aria-valuenow={Math.round(v.uso)} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${Math.min(v.uso, 100)}%` }} />
          </div>
          {v.reinicia && (
            <span className="muted" title={new Date(v.reinicia).toLocaleString('es-MX', { dateStyle: 'full', timeStyle: 'short' })}>
              Se reinicia {cuandoReinicia(new Date(v.reinicia))}
            </span>
          )}
          <Paso v={v} />
        </div>
      ))}
    </div>
  )
}

/** Si a ese paso el límite alcanza hasta que se restablezca. */
function Paso({ v }: { v: LimitesClaude['ventanas'][number] }) {
  const paso = ritmoLimite(v, Date.now())
  return paso ? <span className={paso.paso === 'rapido' ? 'rapido' : 'muted'}>{textoRitmo(paso)}</span> : null
}

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

/** Cuándo vuelve a cero un límite, dicho en llano: «hoy a las 21:09», «mañana a la 1:30», «el miércoles 14». */
function cuandoReinicia(d: Date) {
  const hora = `${d.getHours() === 1 ? 'la' : 'las'} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`
  const manana = new Date()
  manana.setDate(manana.getDate() + 1)
  if (d.toDateString() === new Date().toDateString()) return `hoy a ${hora}`
  if (d.toDateString() === manana.toDateString()) return `mañana a ${hora}`
  return `el ${DIAS[d.getDay()]} ${d.getDate()}`
}
