import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { NUEVO_ESTILO } from '../../shared/crear-estilo'
import { clipsPosible, imagenPosible, lineaClips, lineaImagenes } from '../../shared/flow'
import type { Afinado, Card, Marcas, Model, Previa, Serie, SessionMeta, VideoHecho } from '../../shared/types'
import { VENTA } from '../../shared/venta'
import { lineaEfectos, lineaMusica, lineaVoz, type NivelEfectos } from '../../shared/voz'
import { api } from './api'
import { AyudaCrearVideo } from './AyudaVideo'
import { CampoAscii } from './CampoAscii'
import { Composer, Icon, Picker, type Choice, type Draft } from './Composer'
import { Confirm } from './Confirm'
import { TarjetasEnlaces } from './Enlaces'
import { LoQueLeFalta, useRevisado } from './EstiloRevisado'
import { abrirBorrador, CompartirEstilo, ImportarEstilo } from './Estilos'
import { LINK } from './etiquetas'
import { SelectorClips, SelectorImagenes, useChatGPT, useFlow } from './Flow'
import { GuiaVista } from './Guia'
import { Icono } from './Iconos'
import { useHayMeta } from './Meta'
import { Rejilla, VideoDe } from './MisVideos'
import { CON_CHATGPT, conOpenCode, conPrimero, elegirModelos, lineaSubagentes, Modelos, type Avanzado } from './Modelos'
import { useEntradaEstilo } from './Movimiento'
import { CuentaClaude, useSinClaude } from './Opciones'
import { PrimerVideo } from './PrimerVideo'
import { useRecordado } from './recordado'
import { usePublicar } from './Redes'
import { Segmento } from './Segmento'
import { useSoltar } from './Soltar'
import { TusCambios } from './TusCambios'
import { nombreDeVoz, SelectorVoz, useVoz, vozPosible } from './Voz'
import { CalendarioYoutube } from './YoutubeCalendario'
import { YoutubeLote } from './YoutubeProgramar'

/**
 * Lo último que elegiste a mano: en «Avanzado» o en el compositor de un hilo. Es lo que usa «Optimizado» en una card sin
 * medir, y lo hereda la sección Ideas. Mandar no lo cambia: si no, lo optimizado de una card pisaba tu elección.
 */
export function lastChoice(models: Model[]): Choice | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem('choice') ?? 'null') as Choice | null
    // Una elección guardada antes puede decir `claude-opus-5-5[1m]`: es el mismo modelo.
    const model = saved?.model.replace('[1m]', '')
    if (saved && model && models.some((m) => m.id === model)) return { model, effort: saved.effort }
  } catch {}
  return undefined
}
export const elegidoAMano = (c: Choice) => localStorage.setItem('choice', JSON.stringify(c))

/** Un estado que sobrevive a las recargas en localStorage. */
export function useStored<T>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? 'null') ?? initial
    } catch {
      return initial
    }
  })
  return [value, (next) => (localStorage.setItem(key, JSON.stringify(next)), setValue(next))]
}

/** Los enlaces de un texto, sin repetir, en su orden. */
const enlacesDe = (text: string) => [...new Set(text.match(new RegExp(LINK, 'g')) ?? [])]

/** El único inicio: la card elegida arriba, el compositor y debajo las cards para cambiar de skill. */
export function NewSession(props: {
  card: Card
  cards: Card[]
  sessions: SessionMeta[]
  models: Model[]
  draft?: Draft
  onDraft(draft: Draft): void
  onNuevoEstilo(): void
  onPick(c: Card): void
  /** `todos`: los videos de un lote, que nacen varios a la vez. */
  onCreated(id: string, todos?: string[]): void
}) {
  const { card, models } = props
  // El nombre y la descripción del estilo elegido entran al cambiarlo, en los temas con movimiento.
  const cabecera = useRef<HTMLDivElement>(null)
  useEntradaEstilo(cabecera, card.id)
  // Si la revisión de la comunidad leyó este estilo y no lo aprobó: su ficha dice qué le falta (`EstiloRevisado.tsx`).
  const revisado = useRevisado(card.tuya ? card.id : undefined)
  // El modelo: «Optimizado» usa lo medido para esta card (el hilo y cada subagente) o, sin medir, lo último que elegiste
  // a mano; «Avanzado», lo que elegiste para ella.
  const [avanzados, setAvanzados] = useStored<Record<string, Avanzado>>('modelos', {})
  // Sin Claude, lo medido no podría empezar: sin elección tuya, la card va en «Avanzado» con ChatGPT, con OpenCode o con
  // el primer modelo del agente que tengas.
  const sinClaude = useSinClaude(models)
  const avanzado = avanzados[card.id] ?? (sinClaude === 'codex' ? CON_CHATGPT : sinClaude === 'opencode' ? conOpenCode(models) : sinClaude ? conPrimero(models, sinClaude) : undefined)
  const { choice, tareas } = useMemo(() => elegirModelos(card.modelos, models, avanzado, lastChoice(models)), [card.modelos, models, avanzado])
  function cambiarModelos(a: Avanzado | undefined) {
    const { [card.id]: _, ...resto } = avanzados
    setAvanzados(a ? { ...resto, [card.id]: a } : resto)
    // Cambiar el modelo del hilo en «Avanzado» es elegirlo a mano; pasar a «Avanzado» o cambiar un subagente, no.
    if (a?.principal && avanzado && a.principal !== avanzado.principal) elegidoAMano(a.principal)
  }
  const [borrando, setBorrando] = useState<Card | null>(null)
  const [compartiendo, setCompartiendo] = useState<Card | null>(null) // estilos compartidos
  // Duplicar no pregunta: la copia no rompe nada y se quita con ✕. Si falla, se dice junto a las skills.
  const [fallo, setFallo] = useState('')
  async function duplicar(c: Card) {
    setFallo('')
    try {
      const { id } = await api<{ id: string }>(`/api/cards/${c.id}/duplicate`, {})
      props.onPick({ ...c, id })
    } catch (e) {
      setFallo(`No se pudo duplicar «${c.title}»: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  // Al elegir un estilo de video, sus videos ocupan el sitio de las cards hasta volver a «Todos los estilos».
  const [enEstilo, setEnEstilo] = useState(() => location.hash.endsWith('/videos'))
  useEffect(() => {
    const ver = () => location.hash.endsWith('/videos') && setEnEstilo(true)
    addEventListener('hashchange', ver)
    return () => removeEventListener('hashchange', ver)
  }, []) // redes
  const hilos = props.sessions.filter((s) => s.cardId === card.id).sort((a, b) => b.createdAt - a.createdAt)
  const videos = useTerminados(enEstilo && card.etapas ? card : null, hilos)
  const publicar = usePublicar(enEstilo && card.etapas ? card : null, videos) // redes
  // El video de una carpeta de fuera, sin hilo que abrir, se ve en grande.
  const [viendo, setViendo] = useState<string | null>(null)
  const enlaces = enlacesDe(props.draft?.text ?? '')
  const [porEnlace, setPorEnlace] = useStored<Record<string, boolean>>('porEnlace', {})
  const series = useSeries(card)
  const [serie, setSerie] = useState('')
  useEffect(() => setSerie(''), [card.id])
  const laSerie = series.find((s) => s.id === serie)
  const marcas = useMarcas(card)
  const [marca, setMarca] = useState('')
  useEffect(() => setMarca(''), [card.id])
  const conMarcas = (marcas.base !== undefined ? 1 : 0) + marcas.otras.length > 1
  const laMarca = conMarcas && marcas.otras.includes(marca) ? marca : ''
  const lote = !!card.lote && enlaces.length > 1 && !!porEnlace[card.id]
  const [formatos, setFormatos] = useStored<Record<string, 'vertical' | 'horizontal'>>('formato', {})
  const formatoEscrito = /^Formato: (vertical|horizontal)\s*$/m.exec(props.draft?.text ?? '')?.[1] as 'vertical' | 'horizontal' | undefined
  const formato = formatoEscrito ?? formatos[card.id] ?? 'vertical'
  const conFormato = !!card.etapas
  const voz = useVoz()
  const [voces, setVoces] = useStored<Record<string, string>>('voz', {})
  const vozElegida = vozPosible(voz.estado, voces[card.id] ?? '') ? voces[card.id] : ''
  const [musicas, setMusicas] = useStored<Record<string, boolean>>('musica', {})
  const musica = !!card.musica && !!musicas[card.id]
  const [efectosPor, setEfectosPor] = useStored<Record<string, NivelEfectos>>('efectos', {})
  const efectos = efectosPor[card.id] ?? 'normales'
  const hayChatGPT = useChatGPT()
  const [imagenes, setImagenes] = useStored<string>('imagenes', '')
  const flow = useFlow()
  const imagenElegida = imagenPosible(imagenes, { chatgpt: hayChatGPT, google: !!voz.estado?.cuenta || !!flow.estado?.cuentas.length })
  const [clips, setClips] = useStored<string>('clips', '')
  const hayMeta = useHayMeta()
  const clipsElegidos = clipsPosible(clips, hayMeta)
  const soltar = useSoltar()

  const [sinCuenta, setSinCuenta] = useState<boolean>()

  const alCartel = useRef<AccionesCartel>(null as never)
  alCartel.current = {
    elegir: (c) => (props.onPick(c), setEnEstilo(false)),
    duplicar: (c) => void duplicar(c),
    borrar: setBorrando,
    compartir: setCompartiendo
  }
  const accionesCartel = useMemo<AccionesCartel>(
    () => ({ elegir: (c) => alCartel.current.elegir(c), duplicar: (c) => alCartel.current.duplicar(c), borrar: (c) => alCartel.current.borrar(c), compartir: (c) => alCartel.current.compartir(c) }),
    []
  )

  const opcionesBarra = useMemo(() => props.cards.map((c) => ({ id: c.id, titulo: c.title, skill: c.skill, icono: c.icon, detalle: c.description })), [props.cards])
  const composer = (
    <Composer
      models={models}
      choice={choice}
      autoFocus
      draft={props.draft}
      onDraft={props.onDraft}
      bloqueo={sinCuenta ? 'Primero conecta tu cuenta (arriba)' : undefined}
      placeholder={card.id === NUEVO_ESTILO ? 'Describe el estilo de video que quieres crear o adjunta referencias…'
        : card.skill ? `Qué quieres de ${card.title}… o escribe / para cambiar de estilo` : 'Qué cambio quieres en Sloth…'}
      estilos={opcionesBarra}
      onEstilo={(id) => {
        const c = props.cards.find((x) => x.id === id)
        if (c) props.onPick(c)
      }}
      afinar={card.skill ? { para: card.title, pedir: (texto, c) => api<Afinado>('/api/afinar', { card: card.id, texto, model: c.model, marca: laMarca || undefined }) } : undefined}
      modelos={<Modelos conf={card.modelos} models={models} avanzado={avanzado} choice={choice} tareas={tareas} sinClaude={sinClaude} onAvanzado={cambiarModelos} />}
      extra={
        <>
          {series.length > 0 && (
            <Picker
              label={laSerie ? laSerie.nombre : 'Tema libre'}
              value={serie}
              groups={[
                { label: 'Tú eliges el tema', options: [{ value: '', label: 'Tema libre' }] },
                { label: 'Tema automático si dejas el mensaje vacío', options: series.map((s) => ({ value: s.id, label: s.nombre })) }
              ]}
              onChange={setSerie}
            />
          )}
          {conMarcas && (
            <Picker
              label={`Marca: ${laMarca || (marcas.base !== undefined ? 'la de siempre' : 'sin elegir')}`}
              value={laMarca}
              groups={[
                {
                  label: 'El tono, el nicho y el cierre del canal',
                  options: [
                    { value: '', label: marcas.base === undefined ? 'Sin elegir' : marcas.base ? `La de siempre (${marcas.base})` : 'La de siempre' },
                    ...marcas.otras.map((m) => ({ value: m, label: m }))
                  ]
                }
              ]}
              onChange={setMarca}
            />
          )}
          {conFormato && (
            <div className="formato-con-ayuda">
              <Segmento
                dispositivo
                label="Formato"
                valor={formato}
                opciones={[
                  { id: 'vertical', texto: 'Vertical', title: formatoEscrito ? 'Lo trae la idea' : '1080x1920, para TikTok', disabled: !!formatoEscrito },
                  { id: 'horizontal', texto: 'Horizontal', title: formatoEscrito ? 'Lo trae la idea' : '1920x1080, para YouTube', disabled: !!formatoEscrito }
                ]}
                onCambio={(f) => setFormatos({ ...formatos, [card.id]: f })}
              />
              <AyudaCrearVideo clips={!!card.clips} />
            </div>
          )}
          {conFormato && (
            <SelectorVoz
              card={card}
              voz={voz}
              valor={vozElegida}
              musica={{ encendida: musica, onCambio: (m) => setMusicas({ ...musicas, [card.id]: m }) }}
              onCambio={(v) => setVoces({ ...voces, [card.id]: v })}
            />
          )}
          {conFormato && card.efectos && (
            <Picker
              label={`Efectos: ${efectos}`}
              nombre="Efectos de sonido"
              titulo="Los sonidos del estilo bajo las voces (en la frutinovela, los de telenovela): bajan solos cuando hablan"
              value={efectos}
              groups={[
                {
                  label: 'Efectos de sonido',
                  options: [
                    { value: 'normales', label: 'Normales' },
                    { value: 'bajos', label: 'Más bajos' },
                    { value: 'apagados', label: 'Apagados' }
                  ]
                }
              ]}
              onChange={(v) => setEfectosPor({ ...efectosPor, [card.id]: v as NivelEfectos })}
            />
          )}
          {conFormato && <SelectorImagenes valor={imagenElegida} hayChatGPT={hayChatGPT} voz={voz} flow={flow} onCambio={setImagenes} />}
          {conFormato && card.clips && <SelectorClips valor={clipsElegidos} meta={hayMeta} onCambio={setClips} />}
          {card.lote && enlaces.length > 1 && (
            <Segmento
              label="Lote"
              valor={lote ? 'varios' : 'uno'}
              opciones={[
                { id: 'uno', texto: '1 video', title: 'Un solo hilo: los enlaces son las fuentes de un mismo video' },
                {
                  id: 'varios',
                  texto: `${enlaces.length} videos`,
                  title: `Se crean ${enlaces.length} hilos, uno por enlace, cada uno con su carpeta. Arrancan solos, tantos a la vez como aguante la máquina`
                }
              ]}
              onCambio={(n) => setPorEnlace({ ...porEnlace, [card.id]: n === 'varios' })}
            />
          )}
        </>
      }
      vacio={!!laSerie}
      onSend={async (text, choice, images) => {
        const enlaces = enlacesDe(text)
        const porEnlace = lote && enlaces.length > 1
        localStorage.setItem('card', card.id)
        if (porEnlace) text = enlaces.reduce((t, e) => t.replaceAll(e, ''), text).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
        const pide = [
          laSerie && `Serie: ${laSerie.nombre} (${laSerie.archivo}; cómo se usa, en video-base/SERIES.md)${text ? '' : '. Elige tú el tema.'}`,
          laMarca && `Marca: ${laMarca}`,
          conFormato && !formatoEscrito && `Formato: ${formato}`,
          conFormato && lineaVoz(card, vozElegida, nombreDeVoz(voz.estado, vozElegida)),
          conFormato && lineaMusica(card, musica),
          conFormato && lineaEfectos(card, efectos),
          conFormato && lineaImagenes(imagenElegida),
          conFormato && card.clips && lineaClips(clipsElegidos),
          lineaSubagentes(tareas)
        ]
        text = [text, ...pide].filter(Boolean).join('\n\n')
        if (porEnlace) {
          const metas = await api<SessionMeta[]>('/api/lotes', { cardId: card.id, text, enlaces, images, ...choice })
          return props.onCreated(metas[0].id, metas.map((m) => m.id))
        }
        const meta = await api<SessionMeta>('/api/sessions', { cardId: card.id, text, images, ...choice })
        props.onCreated(meta.id)
      }}
    />
  )

  return (
    <div className={`new-session fondo-ramas${enEstilo && card.etapas ? ' viendo-estilo' : ''}${revisado ? ' con-revision' : ''}`} {...soltar.props}>
      <CampoAscii variante="ramas" />
      {soltar.aviso}
      <div className="new-top">
        {enEstilo && card.etapas ? (
          <div className="estilo">
            <header className="estilo-galeria-cabecera">
              <button className="estilo-volver" onClick={() => setEnEstilo(false)}>
                <Icono de="izquierda" /> Todos los estilos
              </button>
              <span>Videos de {card.title}</span>
            </header>
            {!!videos?.length && publicar.barra}
            {videos && <YoutubeLote videos={videos} cardId={card.id} />}
            <CalendarioYoutube />
            {!videos ? null : videos.length ? (
              <Rejilla videos={videos}>{(v) => <VideoDe key={v.src} video={v} onVer={() => setViendo(v.src)} insignia={publicar.insignia(v.ruta)} />}</Rejilla>
            ) : (
              <div className="estilo-galeria-vacia">
                <Icono de="video" />
                <strong>Tu primer video empieza aquí</strong>
                <p>Escribe una idea abajo. Los videos terminados de {card.title} aparecerán en esta galería.</p>
              </div>
            )}
            {viendo && (
              <div className="lightbox" onClick={() => setViendo(null)}>
                <video src={viendo} controls autoPlay onClick={(e) => e.stopPropagation()} />
              </div>
            )}
          </div>
        ) : (
          <section className="estante">
            <header>
              <h2>Estilos</h2>
              {props.cards.some((c) => c.id === NUEVO_ESTILO) && card.id !== NUEVO_ESTILO && (
                <button type="button" className="estilo-importar" onClick={props.onNuevoEstilo}>
                  <Icono de="mas" className="icon-trazo" /> Nuevo estilo
                </button>
              )}
              <ImportarEstilo />
            </header>
            {fallo && <p className="bad small">{fallo}</p>}
            <Carteles cards={props.cards} activa={card.id} sessions={props.sessions} acciones={accionesCartel} />
          </section>
        )}
      </div>
      <div className="new-bottom">
        <PrimerVideo card={card} cards={props.cards} sessions={props.sessions} models={models} google={!!voz.estado?.cuenta || !!flow.estado?.cuentas.length} />
        <div ref={cabecera} className="new-head superficie-ascii">
          <CampoAscii variante="orbita" />
          <div className="new-head-fila">
            <h1>
              <span className="card-icon big" aria-hidden>
                <Icon icon={card.icon ?? '✦'} />
              </span>
              {card.title}{' '}
              {card.version && (
                <span className="estilo-version" title={`Versión ${card.version} de este estilo`}>
                  v{card.version}
                </span>
              )}
            </h1>
            {card.tuya && (
              <button className="compartir-boton" onClick={() => setCompartiendo(card)}>
                <Icono de="compartir" className="icon-trazo" /> Compartir en la comunidad
              </button>
            )}
          </div>
          {revisado && <LoQueLeFalta card={card} r={revisado} onCompartir={() => setCompartiendo(card)} />}
          <p>{card.description}</p>
          {!enEstilo && !!videos?.length && <button className="estilo-ver-videos" onClick={() => setEnEstilo(true)}>
            <Icono de="video" /> Ver videos de este estilo ({videos.length})
          </button>}
          {card.guia && <GuiaVista key={card.id} guia={card.guia} plegada={!card.origen} onEjemplo={() => abrirBorrador(card.id, card.guia!.ejemplo)} />}
          <TusCambios card={card} clave={hilos.map((s) => s.id + s.updatedAt).join()} />
        </div>
        {sinClaude !== undefined && <CuentaClaude model={choice?.model} onFalta={setSinCuenta} aAgentes />}
        {composer}
        <TarjetasEnlaces enlaces={enlaces} />
      </div>
      {compartiendo && <CompartirEstilo card={compartiendo} onCerrar={() => setCompartiendo(null)} />}
      {borrando && (
        <Confirm
          title={`¿Eliminar «${borrando.title}»?`}
          action="Eliminar"
          danger
          onClose={() => setBorrando(null)}
          onConfirm={() => api(`/api/cards/${borrando.id}/delete`, {})}
        >
          {borrando.tuya ? (
            <>
              Se quitan tu estilo y su skill{borrando.skill && <> <code>/{borrando.skill}</code></>}, que se guarda en una copia por si te arrepientes. Los hilos y los
              videos que hiciste con él se quedan.
            </>
          ) : (
            <>
              Se quita de las cards.{borrando.skill ? <> La skill <code>/{borrando.skill}</code> sigue instalada</> : ' Su carpeta de trabajo sigue ahí'} y los hilos
              que hiciste con ella se quedan.
            </>
          )}
        </Confirm>
      )}
    </div>
  )
}

/** Los estilos con una muestra en `web/public/muestras`, sacada de un video hecho con ellos, como las previas. */
const CON_MUESTRA = new Set(['motion-graphics'])

type AccionesCartel = { elegir(c: Card): void; duplicar(c: Card): void; borrar(c: Card): void; compartir(c: Card): void }

/**
 * Las skills del inicio, cada una un cartel. Memorizadas: escribir en el compositor de abajo no las vuelve a dibujar (ni a
 * sus videos de fondo).
 */
const Carteles = memo(function Carteles({ cards, activa, sessions, acciones }: { cards: Card[]; activa: string; sessions: SessionMeta[]; acciones: AccionesCartel }) {
  const inicioArrastre = useRef<number | null>(null)
  const arrastrado = useRef(false)
  const [mirando, setMirando] = useState('')
  const [previas, setPrevias] = useState<Record<string, Previa>>({})
  const espera = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(espera.current), [])
  const dejar = () => { clearTimeout(espera.current); setMirando('') }
  // previas: el servidor las da todas juntas (`server/previas.ts`), así que se piden una vez, al abrir el inicio.
  useEffect(() => {
    let vivo = true
    api<Record<string, Previa>>('/api/previas').then((p) => { if (vivo && p) setPrevias(p) }, () => {})
    return () => { vivo = false }
  }, [])
  const indice = Math.max(0, cards.findIndex((c) => c.id === activa))
  const desplazar = (direccion: number) => {
    if (cards.length > 1) acciones.elegir(cards[(indice + direccion + cards.length) % cards.length])
  }
  const carrusel = useRef<HTMLDivElement>(null)
  const desplazarRef = useRef(desplazar)
  desplazarRef.current = desplazar
  useEffect(() => {
    const el = carrusel.current!
    let suma = 0
    let ultimo = 0
    let paso = 0
    const rueda = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return
      e.preventDefault()
      const delta = (Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY) * (e.deltaMode === 1 ? 33 : 1)
      if (e.timeStamp - ultimo > 250 || Math.sign(delta) !== Math.sign(suma)) suma = 0
      ultimo = e.timeStamp
      if (e.timeStamp - paso < 90) return
      suma += delta
      if (Math.abs(suma) < 40) return
      paso = e.timeStamp
      desplazarRef.current(Math.sign(suma))
      suma = 0
    }
    el.addEventListener('wheel', rueda, { passive: false })
    return () => el.removeEventListener('wheel', rueda)
  }, [])
  return (
    <div className="estilos-carrusel" role="region" aria-label="Carrusel de estilos" aria-roledescription="carrusel">
      <div className="estilos-carrusel-controles">
        <span className="carrusel-posicion" aria-live="polite">{cards.length ? indice + 1 : 0} / {cards.length}</span>
        <button className="boton" aria-label="Estilo anterior" disabled={cards.length < 2} onClick={() => desplazar(-1)}><Icono de="izquierda" /></button>
        <button className="boton" aria-label="Estilo siguiente" disabled={cards.length < 2} onClick={() => desplazar(1)}><span className="carrusel-siguiente"><Icono de="izquierda" /></span></button>
      </div>
      <div
        ref={carrusel}
        className="cards cards-carrusel"
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault()
            desplazar(e.key === 'ArrowRight' ? 1 : -1)
          }
        }}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          inicioArrastre.current = e.clientX
          arrastrado.current = false
        }}
        onPointerUp={(e) => {
          if (inicioArrastre.current === null) return
          const distancia = e.clientX - inicioArrastre.current
          inicioArrastre.current = null
          if (Math.abs(distancia) > 40) {
            arrastrado.current = true
            desplazar(distancia < 0 ? 1 : -1)
          }
        }}
        onPointerLeave={() => { inicioArrastre.current = null }}
        onPointerCancel={() => { inicioArrastre.current = null }}
        onClickCapture={(e) => {
          if (arrastrado.current) {
            e.preventDefault()
            e.stopPropagation()
            arrastrado.current = false
          }
        }}
      >
        {cards.map((c, i) => {
          let distancia = (i - indice + cards.length) % cards.length
          if (distancia > cards.length / 2) distancia -= cards.length
          const profundidad = Math.abs(distancia)
          const muestra = c.cambio?.comparacion?.ahora
          // Tu último video con el estilo; si aún no tienes, la muestra que trae Sloth.
          const previa = previas[c.id]
            ?? (muestra?.video && muestra.portada ? { video: muestra.video, cuadro: muestra.portada } : undefined)
            ?? (CON_MUESTRA.has(c.id) ? { video: `/muestras/${c.id}.mp4`, cuadro: `/muestras/${c.id}.jpg` } : undefined)
          return (
            <button
              key={c.id}
              className={`card ${c.id === activa ? 'active' : ''}`}
              style={{
                transform: `translateX(calc(-50% + ${distancia} * var(--paso-carrusel))) translateY(${Math.min(profundidad, 3) * 13}px) translateZ(${-Math.min(profundidad, 3) * 90}px) rotateY(${-Math.sign(distancia) * 23}deg) scale(${1 - Math.min(profundidad, 3) * .09})`,
                zIndex: cards.length - profundidad,
                opacity: profundidad > 2 ? 0 : 1 - profundidad * .22,
                visibility: profundidad > 2 ? 'hidden' : 'visible',
                pointerEvents: profundidad > 2 ? 'none' : undefined
              }}
              onClick={() => acciones.elegir(c)}
              title={c.description}
              aria-pressed={c.id === activa}
              tabIndex={c.id === activa ? 0 : -1}
              onPointerEnter={(e) => {
                if (!c.etapas || e.pointerType === 'touch' || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return
                clearTimeout(espera.current)
                espera.current = setTimeout(() => setMirando(c.id), 380)
              }}
              onPointerLeave={dejar}
            >
              {profundidad <= 2 && (previa ? (
                mirando === c.id
                  ? <video className="card-previa" src={previa.video} poster={previa.cuadro} muted loop playsInline autoPlay />
                  : <img className="card-previa" src={previa.cuadro} alt="" decoding="async" />
              ) : (
                <>
                  <CampoAscii variante={c.icon === 'cubo' || c.icon === 'claqueta' ? 'malla' : c.icon === 'globo' || c.icon === 'risa' ? 'orbita' : 'onda'} />
                  <span className="card-fondo">
                    <span className="card-icon"><Icon icon={c.icon ?? '✦'} /></span>
                    <span className="card-desc">{c.description}</span>
                  </span>
                </>
              ))}
              {c.version && <span className="card-version" title={`Versión ${c.version} de este estilo`}>v{c.version}</span>}
              {c.id !== NUEVO_ESTILO && (!VENTA || c.tuya) && (
                <span className="card-actions">
                  {!VENTA && (
                    <span
                      role="button"
                      className="duplicar"
                      title={`Duplicar: sale una card nueva con la misma skill${c.skill ? ` /${c.skill}` : ''}, que puedes cambiar a tu gusto en cards.json`}
                      onClick={(e) => (e.stopPropagation(), acciones.duplicar(c))}
                    >
                      ⧉
                    </span>
                  )}
                  {c.tuya && (
                    <span role="button" className="compartir" title="Compartir: en la comunidad o como archivo" onClick={(e) => (e.stopPropagation(), acciones.compartir(c))}>
                      <Icono de="compartir" className="icon-trazo" />
                    </span>
                  )}
                  <span role="button" className="danger" title="Eliminar" onClick={(e) => (e.stopPropagation(), acciones.borrar(c))}>
                    ✕
                  </span>
                </span>
              )}
              <span className="card-pie">
                <span className="card-title">
                  {c.bloqueada && <Icono de="candadoCerrado" className="icon-trazo card-candado" />}
                  {c.title}
                </span>
                <Uso hilos={sessions.filter((s) => s.cardId === c.id && !s.archived)} />
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
})

/** Cuánto se usa una skill: los hilos que trabajan ahora, que es lo que más importa, o cuántos hay y cuándo fue el último. */
function Uso({ hilos }: { hilos: SessionMeta[] }) {
  const trabajando = hilos.filter((s) => s.running).length
  if (trabajando) return <span className="card-uso vivo">● {trabajando} trabajando</span>
  if (!hilos.length) return null
  return (
    <span className="card-uso">
      {hilos.length === 1 ? '1 hilo' : `${hilos.length} hilos`} · {hace(Math.max(...hilos.map((s) => s.updatedAt)))}
    </span>
  )
}

function hace(t: number) {
  const min = (Date.now() - t) / 60000
  if (min < 1) return 'ahora'
  if (min < 60) return `hace ${Math.round(min)} min`
  if (min < 24 * 60) return `hace ${Math.round(min / 60)} h`
  const dias = Math.round(min / 60 / 24)
  return dias === 1 ? 'ayer' : `hace ${dias} días`
}

/** Los videos terminados de un estilo, de sus hilos y de las carpetas de fuera que nombra la card. */
function useTerminados(card: Card | null, hilos: SessionMeta[]) {
  const [videos, setVideos] = useState<VideoHecho[] | null>(null)
  const [vuelta, setVuelta] = useState(0)
  useEffect(() => {
    const refrescar = () => setVuelta((n) => n + 1)
    addEventListener('sloth-videos', refrescar)
    return () => removeEventListener('sloth-videos', refrescar)
  }, [])
  useEffect(() => setVideos(null), [card?.id])
  const clave = hilos.map((s) => s.id + s.updatedAt).join()
  useEffect(() => {
    if (!card) return
    let vivo = true
    api<VideoHecho[]>(`/api/cards/${card.id}/videos`).then((v) => vivo && setVideos(v), () => vivo && setVideos([]))
    return () => {
      vivo = false
    }
  }, [card?.id, clave, vuelta])
  return videos
}

/** Las series de la skill de una card (`GET /api/cards/<id>/series`). */
function useSeries(card: Card) {
  return useRecordado<Serie[]>(`series:${card.id}`, [], () => (card.skill ? api<Serie[]>(`/api/cards/${card.id}/series`) : Promise.resolve([])), [card.id])
}

/** Las marcas de la carpeta de trabajo de una card (`GET /api/cards/<id>/marcas`). */
function useMarcas(card: Card) {
  return useRecordado<Marcas>(`marcas:${card.id}`, { otras: [] }, () => (card.etapas ? api<Marcas>(`/api/cards/${card.id}/marcas`) : Promise.resolve({ otras: [] })), [card.id])
}
