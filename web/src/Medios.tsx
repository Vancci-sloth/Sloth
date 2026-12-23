import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { activo, type ActividadMedio, type EscenaMedio } from '../../shared/actividad-medios'
import { MODELOS_IMAGEN, MODELOS_VIDEO, esVids } from '../../shared/flow'
import { api } from './api'
import { Picker } from './Composer'
import { Desplegable } from './Desplegable'
import { Icono } from './Iconos'
import { abrirRuta } from './web'
import './Medios.css'

type Datos = { pedidos: ActividadMedio[]; presupuesto: { limite?: number; gastado: number; pendiente: number }; voces: string[] }
type Opcion = { foto: string; clave: string }
const estados = { 'en-fila': 'En espera', generando: 'En curso', lista: 'Listo', error: 'Revisar' }
const pasos: Record<string, string> = { turno: 'En espera', configurar: 'Preparando', enviando: 'Enviando', enviado: 'Generando', descargar: 'Descargando' }
const opciones = (valores: string[]) => valores.map((value) => ({ value, label: value }))
const errorDe = (e: unknown) => e instanceof Error ? e.message : String(e)
const control = (id: string, accion: string, x?: number, y?: number) => api('/api/medios/control', { id, accion, x, y })

export function BotonMedios({ hilo, agente }: { hilo?: string; agente?: string }) {
  const [abierto, abrir] = useState(false)
  return <>
    <button type="button" className="boton small" title="Actividad de Flow, voz y video" onClick={() => abrir(true)}><Icono de="carpeta" /> Medios</button>
    {abierto && createPortal(<Panel key={hilo} hilo={hilo} agente={agente} cerrar={() => abrir(false)} />, document.body)}
  </>
}

function Pagina({ pedido, salir }: { pedido: ActividadMedio; salir(): void }) {
  const { id, vista } = pedido
  const [pistas, guiar] = useState<{x: number; y: number; w: number; h: number}[]>([])
  const [ayuda, mostrar] = useState(true)
  const [foto, poner] = useState('')
  const [error, avisar] = useState('')
  useEffect(() => {
    let vivo = true
    let reloj: ReturnType<typeof setTimeout>
    async function ver() {
      try {
        if (!document.hidden) {
          const r = await control(id, 'ver')
          if (vivo) { poner(r.foto); guiar(r.pistas ?? []) }
        }
      } catch (e) { if (vivo) { poner(''); avisar(errorDe(e)) } }
      if (vivo) reloj = setTimeout(ver, vista === 'manual' ? 850 : 2200)
    }
    void ver()
    return () => { vivo = false; clearTimeout(reloj) }
  }, [id, vista])
  const hacer = (accion: string, x?: number, y?: number) => {
    avisar('')
    void control(id, accion, x, y).catch((e) => avisar(errorDe(e)))
  }
  return <div className="medios-pagina">
    <div className="medios-linea">
      <button className="ghost" onClick={salir}>Volver</button>
      <strong>{pedido.paso}</strong>
      {vista === 'manual' && <>
        <label><input type="checkbox" checked={ayuda} onChange={(e) => mostrar(e.target.checked)} /> Señalar controles</label>
        <button className="boton" onClick={() => hacer('arriba')}>Subir</button>
        <button className="boton" onClick={() => hacer('abajo')}>Bajar</button>
        <button className="boton" onClick={() => hacer('cerrar')}>Cerrar menú</button>
      </>}
      <button className="primary" onClick={() => hacer(vista === 'activa' ? 'pausar' : 'continuar')}>{vista === 'activa' ? 'Tomar control' : 'Continuar'}</button>
      <button className="ghost" title="Lo ya enviado podría seguir en Google" onClick={() => hacer('detener')}>Detener espera</button>
    </div>
    <p className="muted">{vista === 'manual' ? 'Puedes explorar los menús y reproducir contenido. Pulsa Continuar para devolver el control.' : vista === 'pausando' ? 'Se pausará en el siguiente paso seguro.' : 'Solo lectura. Para intervenir, toma el control.'} Detener la espera no cancela lo que la página ya recibió.</p>
    {error && <p role="status">{error}</p>}
    {foto && <div className="medios-marco"><img alt="Vista actual del pedido" src={foto} onClick={(e) => {
      if (vista !== 'manual') return
      const r = e.currentTarget.getBoundingClientRect()
      hacer('pulsar', (e.clientX-r.left)/r.width, (e.clientY-r.top)/r.height)
    }} />
      {vista === 'manual' && ayuda && pistas.map((p,i) => <i key={i} aria-hidden style={{ left: p.x*100+'%', top: p.y*100+'%', width: p.w*100+'%', height: p.h*100+'%' }} />)}
    </div>}
  </div>
}

function Panel({ hilo, agente, cerrar }: { hilo?: string; agente?: string; cerrar(): void }) {
  const [datos, poner] = useState<Datos>()
  const [error, avisar] = useState('')
  const [nota, informar] = useState('')
  const [ocupado, ocupar] = useState(false)
  const [ver, mirar] = useState('')
  const [crear, preparando] = useState(false)
  const [elegir, opcionesDe] = useState<{id: string; opciones: Opcion[]}>()
  const [confirmacion, confirmar] = useState('')
  const [tope, fijar] = useState<string>()
  const [todos, mostrarTodos] = useState(false)
  const [archivo, resultado] = useState('')
  const [tipo, cambiar] = useState<'voz' | 'imagen' | 'video'>('voz')
  const [modelo, usar] = useState(MODELOS_VIDEO[0])
  const [formato, encuadrar] = useState('9:16')
  const [texto, escribir] = useState('')
  const [escenas, editar] = useState<EscenaMedio[]>([])
  const clave = 'medios-borrador-' + hilo
  const lector = useRef(0)
  const catalogo = useRef<string[] | undefined>(undefined)
  const cargar = async () => {
    const turno = ++lector.current
    const r = await api<Datos>('/api/medios/actividad?hilo=' + encodeURIComponent(todos ? '' : hilo ?? '') + (agente && !catalogo.current ? '&voces=1' : ''))
    if (lector.current === turno) {
      if (r.voces) catalogo.current = r.voces
      const nuevo = { ...r, voces: catalogo.current ?? [] }
      // Igual que antes, no se vuelve a dibujar; con algo en marcha sí, porque enseña sus segundos.
      poner((d) => (d && !nuevo.pedidos.some(activo) && JSON.stringify(d) === JSON.stringify(nuevo) ? d : nuevo))
    }
  }
  useEffect(() => {
    let vivo = true
    let reloj: ReturnType<typeof setTimeout>
    async function leer() {
      try { if (!document.hidden) await cargar() } catch (e) { if (vivo) avisar(errorDe(e)) }
      if (vivo) reloj = setTimeout(leer, ver ? 900 : 3000)
    }
    void leer()
    return () => { vivo = false; clearTimeout(reloj); lector.current++ }
  }, [todos, ver])
  useEffect(() => {
    if (!agente) return
    try {
      const b = JSON.parse(localStorage.getItem(clave) || 'null')
      if (b) { cambiar(b.tipo); usar(b.modelo); encuadrar(b.formato); escribir(b.texto); editar(b.escenas) }
    } catch { /* El borrador no está disponible. */ }
  }, [])
  useEffect(() => {
    if (agente && (texto || escenas.length)) {
      try { localStorage.setItem(clave, JSON.stringify({ tipo, modelo, formato, texto, escenas })) } catch { /* El trabajo queda en el servidor. */ }
    }
  }, [tipo, modelo, formato, texto, escenas])
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('.picker-menu')) cerrar() }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [])
  const hacer = async (fn: () => Promise<void>) => {
    if (ocupado) return
    ocupar(true); avisar(''); informar('')
    try { await fn(); await cargar() } catch (e) { avisar(errorDe(e)) } finally { ocupar(false) }
  }
  const pedidos = datos?.pedidos ?? []
  const recientes = pedidos.slice(0, 100)
  const pagina = pedidos.find((t) => t.id === ver && t.vista)
  const cobrar = tipo === 'video' && !esVids(modelo)
  const limite = tope ?? String(datos?.presupuesto.limite ?? '')
  const recuperar = (id: string, clave?: string) => hacer(async () => {
    const r = await api('/api/flow/recuperar', { id, clave })
    opcionesDe(r.opciones ? { id, opciones: r.opciones } : undefined)
    informar(r.opciones ? 'Elige la creación correcta. Solo se descargará.' : r.aviso || 'Archivo recuperado sin repetir la generación.')
  })
  const preparar = (lineas: string[]) => {
    if (!lineas.length || lineas.length > 24) throw new Error('Escribe entre 1 y 24 escenas.')
    editar(lineas.map((texto, i) => ({ texto, numero: i+1, voz: escenas[i]?.voz || datos?.voces[0] || '' })))
    resultado('')
  }
  const cambiarToma = (e: EscenaMedio, cambios: Partial<EscenaMedio>) => {
    editar(escenas.map((t) => t === e ? { ...t, ...cambios, id: undefined } : t))
    resultado('')
  }
  const generar = (lista: EscenaMedio[], nueva = false) => hacer(async () => {
    if (cobrar && !limite.trim()) throw new Error('Indica el presupuesto máximo del hilo.')
    const r = await api<{ pedidos: { id?: string; numero: number; error?: string }[] }>('/api/medios/generar', { escenas: lista, tipo, modelo, formato, hilo, limite: Number(limite), nueva })
    editar(escenas.map((e) => ({ ...e, id: r.pedidos.find((p) => p.numero === e.numero)?.id ?? e.id })))
    resultado('')
    informar(r.pedidos.map((p) => p.error).filter(Boolean).join('\n') || 'Pedido registrado. Puedes cerrar este panel mientras trabaja.')
  })
  const listo = (e: EscenaMedio) => pedidos.some((p) => p.id === e.id && p.estado === 'lista')
  const diagnostico = (voz: boolean) => hacer(async () => {
    const r = await api(voz ? '/api/voz/diagnostico' : '/api/flow/diagnostico', voz ? {} : { tipo: tipo === 'voz' ? 'video' : tipo, formato, modelo: esVids(modelo) ? undefined : modelo })
    informar(r.aviso ?? r.cuentas.map((c: { pasos: { ok: boolean; paso: string; detalle: string }[] }, i: number) => 'Cuenta ' + (i+1) + ' · ' + c.pasos.map((p) => p.paso + ' ' + (p.ok ? 'bien' : p.detalle)).join(' · ')).join('\n'))
  })
  return <div className="medios-velo" onMouseDown={(e) => { if (e.target === e.currentTarget) cerrar() }}>
    <section role="dialog" aria-modal="true" aria-label="Medios" className="medios-panel">
      <header className="medios-linea">
        <h2>Medios</h2>
        <button className={crear ? 'ghost' : 'boton'} onClick={() => { preparando(false); mirar('') }}>Actividad</button>
        {agente && <button className={crear ? 'boton' : 'ghost'} onClick={() => { preparando(true); mostrarTodos(false); mirar('') }}>Preparar escenas</button>}
        <span className="spacer" />
        <button className="ghost" aria-label="Cerrar medios" onClick={cerrar}><Icono de="cerrar" /></button>
      </header>
      <div className="medios-contenido">
        {error && <p role="alert">{error}</p>}
        {nota && <p role="status">{nota}</p>}
        {ocupado && <p className="muted" role="status">Trabajando…</p>}
        {pagina ? <Pagina pedido={pagina} salir={() => mirar('')} /> : <>
          {hilo && !todos && datos && <div className="medios-linea medios-presupuesto">
            <label>Tope de Flow <input type="number" min="0" step="1" placeholder="Sin fijar" value={limite} onChange={(e) => fijar(e.target.value)} /></label>
            <button className="boton" disabled={ocupado || !limite} onClick={() => hacer(async () => {
              await api('/api/medios/presupuesto', { hilo, limite: Number(limite) })
              informar('Presupuesto guardado.')
            })}>Guardar</button>
            <span className="muted">{datos.presupuesto.gastado} créditos usados · {datos.presupuesto.pendiente} reservados</span>
          </div>}
          {crear ? <>
            <div className="medios-linea">
              {(['voz','imagen','video'] as const).map((t) => <button key={t} disabled={ocupado} className={tipo === t ? 'boton' : 'ghost'} onClick={() => {
                if (t === tipo) return
                cambiar(t); usar(t === 'imagen' ? MODELOS_IMAGEN[0] : MODELOS_VIDEO[0]); editar([]); resultado('')
              }}>{t === 'voz' ? 'Voz' : t === 'imagen' ? 'Imagen' : 'Video'}</button>)}
              {tipo !== 'voz' && <>
                <Desplegable nombre="Modelo" valor={modelo} opciones={opciones(tipo === 'video' ? MODELOS_VIDEO : MODELOS_IMAGEN)} onCambio={(v) => { usar(v); editar(escenas.map((e) => ({ ...e, id: undefined }))) }} />
                <Desplegable nombre="Formato" valor={formato} opciones={opciones(['9:16','16:9'])} onCambio={(v) => { encuadrar(v); editar(escenas.map((e) => ({ ...e, id: undefined }))) }} />
              </>}
            </div>
            <p className="muted">{tipo === 'voz' ? 'AI Studio · Una toma por párrafo. Puedes elegir un personaje distinto en cada una.' : tipo === 'video' ? 'Un clip de 8 segundos por escena. ' + (cobrar ? 'El tope incluye todo el hilo.' : 'Vids consume el cupo de tu cuenta.') : 'Una imagen de Flow por escena.'}</p>
            <textarea rows={4} placeholder="Describe el trabajo o pega tu guion. Separa escenas con una línea en blanco." value={texto} maxLength={16000} onChange={(e) => escribir(e.target.value)} />
            <div className="medios-linea">
              <button className="boton" disabled={!texto.trim() || ocupado} onClick={() => hacer(async () => preparar(texto.trim().split(/\n\s*\n/)))}>Usar mi texto</button>
              <button className="boton" disabled={!texto.trim() || ocupado} onClick={() => hacer(async () => {
                const r = await api('/api/medios/redactar', { hilo, tipo, texto })
                preparar(r.escenas); informar(r.aviso || 'Revisa el borrador antes de generar.')
              })}>Redactar con {agente}</button>
              {!!escenas.length && <button className="ghost" onClick={() => { editar([]); escribir(''); resultado(''); localStorage.removeItem(clave) }}>Limpiar borrador</button>}
            </div>
            {tipo === 'voz' && !datos?.voces.length && <p>Conecta AI Studio y actualiza las voces en Opciones → Voz.</p>}
            {escenas.map((e) => {
              const pedido = pedidos.find((p) => p.id === e.id)
              const fuente = pedido?.archivo && hilo ? '/api/medios/archivo?hilo=' + encodeURIComponent(hilo) + '&id=' + encodeURIComponent(pedido.id) : ''
              return <article key={e.numero}>
                <div className="medios-linea">
                  <strong>Escena {e.numero}</strong>
                  {tipo === 'voz' && <Picker flotante buscar="Buscar voz…" etiqueta="Voz" value={e.voz} label={e.voz || 'Elige voz'} groups={[{ label: 'AI Studio', options: opciones(datos?.voces ?? []) }]} onChange={(voz) => cambiarToma(e, { voz })} />}
                  {pedido && <span className="muted">{estados[pedido.estado]}</span>}
                  <span className="spacer" />
                  {pedido?.archivo && <button className="ghost" onClick={() => hacer(() => abrirRuta(pedido.archivo!, hilo))}>Archivo</button>}
                  {tipo === 'voz' && listo(e) && <button className="boton" disabled={ocupado} onClick={() => hacer(async () => informar((await api('/api/medios/revisar', { hilo, texto: e.texto, ids: [e.id] })).aviso))}>Revisar transcripción</button>}
                  <button className="boton" disabled={ocupado || !e.texto.trim() || !!(pedido && activo(pedido))} onClick={() => generar([e], tipo === 'voz' && listo(e))}>{tipo === 'voz' && listo(e) ? 'Rehacer voz' : 'Generar'}</button>
                </div>
                <textarea rows={2} aria-label={'Texto de escena ' + e.numero} maxLength={4000} value={e.texto} onChange={(ev) => cambiarToma(e, { texto: ev.target.value })} />
                {fuente && (tipo === 'voz' ? <audio controls preload="none" src={fuente} /> : tipo === 'imagen' ? <img loading="lazy" alt={'Escena ' + e.numero} src={fuente} /> : <video controls preload="none" src={fuente} />)}
                {pedido?.aviso && <p>{pedido.aviso}</p>}
              </article>
            })}
            {!!escenas.length && <div className="medios-linea">
              <button className="primary" disabled={ocupado || escenas.some((e) => !e.texto.trim()) || (tipo === 'voz' && escenas.some((e) => !e.voz))} onClick={() => generar(escenas)}>Generar {escenas.length === 1 ? 'la escena' : 'las ' + escenas.length + ' escenas'}</button>
              {tipo === 'voz' && escenas.length > 1 && escenas.every(listo) && <button className="boton" disabled={ocupado} onClick={() => hacer(async () => resultado((await api('/api/medios/unir', { hilo, ids: escenas.map((e) => e.id) })).archivo))}>Unir voces</button>}
              {archivo && <button className="boton" onClick={() => hacer(() => abrirRuta(archivo, hilo))}>Mostrar diálogo</button>}
            </div>}
          </> : <>
            <div className="medios-linea">
              {hilo && <button className="ghost" onClick={() => { mostrarTodos(!todos); poner(undefined) }}>{todos ? 'Solo este trabajo' : 'Toda la actividad'}</button>}
              <button className="ghost" disabled={ocupado} onClick={() => diagnostico(false)}>Comprobar Flow</button>
              <button className="ghost" disabled={ocupado} onClick={() => diagnostico(true)}>Comprobar AI Studio</button>
            </div>
            {elegir && <article>
              <strong>Elige el resultado para descargar</strong>
              <div className="medios-linea">
                {elegir.opciones.map((o, i) => <button key={o.clave} className="ghost" disabled={ocupado} onClick={() => recuperar(elegir.id, o.clave)}><img width={130} src={o.foto} alt={'Resultado ' + (i+1)} /></button>)}
                <button className="ghost" onClick={() => opcionesDe(undefined)}>Cancelar</button>
              </div>
            </article>}
            {!!recientes.length && <small className="muted">Últimos {recientes.length} pedidos · {recientes.filter(activo).length} activos · {recientes.filter((p) => p.estado === 'lista').length} listos · {recientes.filter((p) => p.recuperado).length} recuperados · {recientes.filter((p) => p.estado === 'error').length} para revisar</small>}
            {!pedidos.length && <p className="muted">{datos ? 'Todavía no hay pedidos. Las comprobaciones no generan contenido.' : 'Leyendo los pedidos…'}</p>}
            {pedidos.map((p) => <article key={p.id}>
              <div className="medios-linea">
                <strong>{p.nombre}</strong>
                <span data-estado={p.estado}>{activo(p) && p.paso ? pasos[p.paso] || p.paso : estados[p.estado]}</span>
                <span className="spacer" />
                {p.vista && <button className="boton" onClick={() => mirar(p.id)}>{p.vista === 'manual' ? 'En pausa · Ver' : 'Ver navegador'}</button>}
                {p.cancelar && <button className="ghost" disabled={ocupado} onClick={() => hacer(async () => { await api('/api/medios/cancelar', { id: p.id }) })}>Cancelar</button>}
                {p.recuperable && <button className="boton" disabled={ocupado} onClick={() => recuperar(p.id)}>Recuperar archivo</button>}
                {p.repetible && p.hilo && p.hilo === hilo && !todos && <button disabled={ocupado} className="ghost" onClick={() => confirmar(p.id)}>Autorizar otro envío</button>}
                {p.archivo && <button className="boton" onClick={() => hacer(() => abrirRuta(p.archivo!, p.hilo))}>Ver archivo</button>}
              </div>
              <small className="muted">{[p.cuenta, p.creditos !== undefined && p.creditos + ' créditos', new Date(p.cambio).toLocaleString(), p.creado && Math.max(0, Math.round(((activo(p) ? Date.now() : p.cambio) - p.creado)/1000)) + ' s', p.id].filter(Boolean).join(' · ')}</small>
              {confirmacion === p.id && p.repetible && <div className="medios-linea">
                <p>El pedido anterior pudo cobrarse. Otro envío puede volver a consumir créditos o cupo. Esta autorización vale una vez durante cinco minutos.</p>
                <button className="boton" disabled={ocupado} onClick={() => hacer(async () => {
                  await api('/api/medios/autorizar', { hilo, id: p.id })
                  confirmar(''); informar('Autorizado. Vuelve a solicitar esa misma escena para enviarla.')
                })}>Confirmar autorización</button>
                <button className="ghost" onClick={() => confirmar('')}>Cancelar</button>
              </div>}
              {p.aviso && <p>{p.aviso}</p>}
            </article>)}
          </>}
        </>}
      </div>
    </section>
  </div>
}
