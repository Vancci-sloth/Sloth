import { memo, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { gsap } from 'gsap'
import { MAX_NOMBRE_AUDIO, MAX_TEXTO_AUDIO, MAX_TONO_AUDIO, PAUSA_UGC, RITMOS_UGC, partesAudio, promptAudioUgc, textoConPausas, type AudioUgc, type PalabraUgc, type RitmoUgc } from '../../shared/ugc-audio'
import { revisarPiezaUgc, tipoPiezaUgc } from '../../shared/ugc-estudio'
import { Confirm } from './Confirm'
import { TOPE_GRABACION, useGrabadora } from './GrabarVoz'
import { Icono } from './Iconos'
import { api, subirConAviso } from './api'
import { usePicos } from './usePicos'

/**
 * Audio Studio, dentro de Modelos UGC (`shared/ugc-audio.ts`): subes o grabas un audio, se transcribe aquí con sus
 * pausas, lo ves sonar en su onda, corriges el texto y las pausas, y lo guardas con nombre. Lo guardado se usa en un
 * modelo como texto («Usar en un modelo»): el audio no se manda a ningún proveedor.
 */

const ACEPTA = 'audio/mpeg,audio/mp4,audio/wav,audio/webm,audio/aac,audio/ogg,.mp3,.m4a,.wav,.ogg,.aac,.opus'
/** Cuántas barras lleva la onda. */
const BARRAS = 96
const mensajeDe = (e: unknown) => (e instanceof Error ? e.message : String(e))
const coma = (n: number) => String(n).replace('.', ',')
const fuente = (id: string) => `/api/ugc/audios/archivo?id=${id}`

/** Un alto que parece voz y no cambia entre dibujos: sale del número de la barra. */
const altoDe = (i: number) => 30 + ((i * 53 + (i % 7) * 31 + (i % 3) * 17) % 70)
/** La onda de adorno del banner. */
const ADORNO = Array.from({ length: 72 }, (_, i) => Math.round(altoDe(i) * (0.35 + 0.65 * Math.sin((Math.PI * (i + 0.5)) / 72))))

/** La onda de una ficha, sin abrir el audio: alta donde se habla y baja en cada pausa, según los tiempos de sus palabras. */
function miniOnda(a: AudioUgc, barras = 44): { alto: number; pausa: boolean }[] {
  const total = a.segundos || 1
  return Array.from({ length: barras }, (_, i) => {
    const segundo = ((i + 0.5) / barras) * total
    const habla = a.palabras.some((p) => segundo >= p.start - 0.05 && segundo <= p.end + 0.05)
    return { alto: habla ? altoDe(i) : 10, pausa: !habla }
  })
}

/**
 * La carátula de un audio: un orbe de manchas de color que sale de su id y de los tiempos de sus palabras, así que cada
 * audio tiene el suyo y siempre es el mismo, como una huella. Es la única parte de la página con colores fuera de la
 * paleta: son su identidad, como los logos de otras marcas.
 */
function orbeDe(a: Pick<AudioUgc, 'id' | 'palabras' | 'huella'>): { capas: [string, string]; tinte: string } {
  // El número de partida: la huella de su sonido si se grabó aquí; si no, su id y sus tiempos (FNV-1a).
  if (a.huella) return orbeDeSemilla(Number.parseInt(a.huella, 16) | 0)
  let semilla = FNV
  for (const c of `${a.id}${a.palabras.map((p) => Math.round(p.start * 100)).join('')}`) semilla = Math.imul(semilla ^ c.charCodeAt(0), 16777619)
  return orbeDeSemilla(semilla)
}

const FNV = 2166136261
const huellaDe = (semilla: number) => (semilla >>> 0).toString(16).padStart(8, '0')

/** El orbe de un número: de él sale una serie que no cambia (mulberry32), y de la serie, sus manchas. */
function orbeDeSemilla(semilla: number): { capas: [string, string]; tinte: string } {
  const azar = () => {
    semilla = (semilla + 0x6d2b79f5) | 0
    let t = Math.imul(semilla ^ (semilla >>> 15), 1 | semilla)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const tono = azar() * 360
  // Cuatro o cinco manchas: tonos vecinos del primero y uno que contrasta, cada una en su sitio y de su tamaño.
  const manchas = Array.from({ length: 4 + Math.floor(azar() * 2) }, (_, i) => {
    const color = `hsl(${Math.round(tono + (i === 2 ? 150 + azar() * 60 : (azar() - 0.5) * 90))} ${Math.round(70 + azar() * 25)}% ${Math.round(38 + azar() * 34)}%)`
    return `radial-gradient(circle at ${Math.round(azar() * 100)}% ${Math.round(azar() * 100)}%, ${color} 0%, transparent ${Math.round(45 + azar() * 30)}%)`
  })
  // En dos capas, que al pasar el cursor giran cada una hacia un lado: las manchas se cruzan y el orbe se mueve.
  return { capas: [`${manchas.slice(0, 2).join(', ')}, hsl(${Math.round(tono)} 60% 14%)`, manchas.slice(2).join(', ')], tinte: `hsl(${Math.round(tono)} 48% 70%)` }
}

/** Cuántas barras lleva la onda de una fila. */
const ONDA_FILA = 110
const minutos = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`

const cuantasPausas = (a: AudioUgc) => {
  const n = partesAudio(a.texto).filter((p) => 'pausa' in p).length
  return n === 1 ? '1 pausa' : `${n} pausas`
}

/** Las pausas que se ponen con un botón, y los tonos que se añaden con otro. */
const PAUSAS_RAPIDAS = [
  { segundos: 0.5, nombre: 'Corta', que: 'una pausa de medio segundo' },
  { segundos: 1, nombre: 'Normal', que: 'una pausa de un segundo' },
  { segundos: 1.5, nombre: 'Larga', que: 'una pausa larga, de segundo y medio, para respirar' }
]
const TONOS_RAPIDOS = ['cercano', 'sonriendo', 'con energía', 'tranquilo', 'serio', 'emocionado', 'susurrando']

const sinMovimiento = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** Las barras del audio abierto. Memorizadas: el tiempo cambia 12 veces por segundo, y ellas solo cuando avanza una. */
const BarrasDeOnda = memo(function BarrasDeOnda({ picos, hablado, pasadas }: { picos: number[]; hablado: boolean[]; pasadas: number }) {
  return (picos.length ? picos : Array.from({ length: BARRAS }, () => 0.08)).map((pico, i) => {
    // Solo cuenta la voz: donde no cae ninguna palabra es silencio, aunque se oiga ruido de fondo.
    const callado = !hablado[i]
    return <i key={i} className={`${i < pasadas ? 'pasada' : ''}${callado ? ' pausa' : ''}`} style={{ height: callado ? '6%' : `${Math.max(6, pico * 100)}%` }} />
  })
})

/**
 * Lo que se va diciendo, tal como salió del audio: la palabra de ahora, y cada pausa mientras dura. `corte` es el último
 * principio o fin de palabra ya pasado: entre uno y otro nada cambia, y no se vuelve a dibujar.
 */
const LoQueSuena = memo(function LoQueSuena({ palabras, corte }: { palabras: PalabraUgc[]; corte: number }) {
  // Como la letra de Spotify: la línea de lo que suena queda arriba y, al acabarla, la siguiente sube a su sitio.
  const sigue = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    const p = sigue.current
    if (!p) return
    const dichas = p.querySelectorAll<HTMLElement>('.ahora, .dicha')
    const arriba = dichas.length ? dichas[dichas.length - 1].offsetTop : 0
    if (Math.abs(p.scrollTop - arriba) > 2) p.scrollTo({ top: arriba, behavior: sinMovimiento() ? 'auto' : 'smooth' })
  }, [corte])
  return (
    <p ref={sigue} className="audio-sigue" aria-hidden="true">
      {palabras.map((p, i) => {
        const antes = palabras[i - 1]
        const silencio = antes ? Math.round((p.start - antes.end) * 10) / 10 : 0
        return (
          <span key={i}>
            {silencio >= PAUSA_UGC && <mark className={corte >= antes.end && corte < p.start ? 'ahora' : ''}>{coma(silencio)} s</mark>}
            <span className={corte >= p.start && corte < p.end ? 'ahora' : corte >= p.end ? 'dicha' : ''}>{p.text.trim()} </span>
          </span>
        )
      })}
    </p>
  )
})

/**
 * La cabecera del audio abierto, con sus colores: su orbe, que es el botón de escuchar y late con el volumen; lo que
 * se le pase (`children`: el nombre y sus acciones); la onda, que avanza barra a barra y marca las pausas; y debajo, lo
 * que se va diciendo. Las entradas son de GSAP y finitas; con movimiento reducido no hay ninguna.
 */
function Onda({ audio, children }: { audio: AudioUgc; children: ReactNode }) {
  const picos = usePicos(fuente(audio.id), BARRAS)
  const sonido = useRef<HTMLAudioElement>(null)
  const raiz = useRef<HTMLElement>(null)
  const orbe = useRef<HTMLButtonElement>(null)
  const [ahora, setAhora] = useState(0)
  const [sonando, setSonando] = useState(false)
  const [total, setTotal] = useState(audio.segundos)
  // Qué barras son voz: las que caen en una palabra y suenan como ella. El transcriptor a veces estira una palabra
  // sobre el silencio que la sigue; esa cola, mucho más baja que la palabra, cuenta como pausa, igual que el ruido de
  // fondo entre palabras. Lo demás se dibuja plano.
  const hablado = useMemo(() => {
    const barrasDe = (p: PalabraUgc) => [Math.floor((p.start / (total || 1)) * BARRAS), Math.min(BARRAS - 1, Math.floor((p.end / (total || 1)) * BARRAS))]
    const voz = Array<boolean>(BARRAS).fill(false)
    for (const p of audio.palabras) {
      const [desde, hasta] = barrasDe(p)
      const tope = picos.length ? Math.max(...picos.slice(desde, hasta + 1)) : 0
      for (let i = desde; i <= hasta; i++) if (!picos.length || picos[i] >= tope * 0.35) voz[i] = true
    }
    return voz
  }, [audio.palabras, total, picos])
  const { capas, tinte } = useMemo(() => orbeDe(audio), [audio.id])
  // Mientras suena se mira el tiempo a saltos cortos: `timeupdate` llega cuatro veces por segundo y las palabras duran menos.
  useEffect(() => {
    if (!sonando) return
    const r = setInterval(() => setAhora(sonido.current?.currentTime ?? 0), 80)
    return () => clearInterval(r)
  }, [sonando])
  // Al abrir: la tarjeta sube, el orbe llega con rebote y lo de su lado entra en fila.
  useEffect(() => {
    if (!raiz.current || sinMovimiento()) return
    const ctx = gsap.context(() => {
      gsap.timeline({ defaults: { ease: 'power3.out' } })
        .from(raiz.current, { autoAlpha: 0, y: 18, duration: 0.45 })
        .from('.audio-orbe', { scale: 0.5, autoAlpha: 0, duration: 0.7, ease: 'back.out(1.8)' }, '<0.05')
        .from('.audio-heroe-datos > *', { autoAlpha: 0, x: 14, stagger: 0.06, duration: 0.4 }, '<0.1')
        .from('.audio-sigue', { autoAlpha: 0, y: 8, duration: 0.4 }, '<0.15')
    }, raiz)
    return () => ctx.revert()
  }, [])
  // Cuando llega la onda de verdad, sus barras crecen desde el centro.
  useEffect(() => {
    if (!picos.length || !raiz.current || sinMovimiento()) return
    const ctx = gsap.context(() => {
      gsap.from('.audio-barras i', { scaleY: 0, duration: 0.6, ease: 'power3.out', stagger: { each: 0.006, from: 'center' } })
    }, raiz)
    return () => ctx.revert()
  }, [picos.length])
  // El orbe late con el volumen de lo que suena: el pico de la barra por la que va.
  const barra = Math.min(BARRAS - 1, Math.floor((ahora / (total || 1)) * BARRAS))
  const nivel = sonando && hablado[barra] ? picos[barra] ?? 0 : 0
  useEffect(() => {
    if (!orbe.current || sinMovimiento()) return
    gsap.to(orbe.current, { scale: 1 + nivel * 0.16, duration: 0.18, ease: 'power2.out', overwrite: 'auto' })
  }, [nivel])
  let pasadas = 0
  while (pasadas < BARRAS && ((pasadas + 0.5) / BARRAS) * total <= ahora) pasadas++
  let corte = -1
  for (const p of audio.palabras) {
    if (p.start <= ahora) corte = Math.max(corte, p.start)
    if (p.end <= ahora) corte = Math.max(corte, p.end)
  }
  const ir = (segundo: number) => {
    if (!sonido.current) return
    sonido.current.currentTime = segundo
    setAhora(segundo)
  }
  /** Al punto de la onda que señala el puntero, sin pasarse de los extremos. */
  const irA = (e: React.PointerEvent<HTMLElement>) => {
    const caja = e.currentTarget.getBoundingClientRect()
    ir(Math.min(1, Math.max(0, (e.clientX - caja.left) / caja.width)) * total)
  }
  return (
    <section ref={raiz} className={`audio-heroe${sonando ? ' sonando' : ''}`} style={{ '--tinte': tinte } as React.CSSProperties}>
      <audio ref={sonido} src={fuente(audio.id)} preload="metadata"
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setTotal(e.currentTarget.duration)}
        onPlay={() => setSonando(true)} onPause={() => setSonando(false)} onEnded={() => (setSonando(false), setAhora(0))} />
      {/* Sus mismos colores, grandes y difuminados, de fondo. */}
      <span className="audio-heroe-brillo" aria-hidden="true">{capas.map((fondo, i) => <i key={i} style={{ background: fondo }} />)}</span>
      <div className="audio-heroe-cabeza">
        <button ref={orbe} type="button" className="audio-orbe" aria-pressed={sonando} aria-label={sonando ? 'Pausar' : 'Escuchar'} title={sonando ? 'Pausar' : 'Escuchar'}
          onClick={() => (sonando ? sonido.current?.pause() : void sonido.current?.play())}>
          <span className="audio-fila-caratula" aria-hidden="true">{capas.map((fondo, i) => <i key={i} style={{ background: fondo }} />)}</span>
          <span className="audio-orbe-play" aria-hidden="true"><Icono de={sonando ? 'pausa' : 'video'} /></span>
        </button>
        <div className="audio-heroe-datos">{children}</div>
      </div>
      <div className="audio-onda-fila">
        <div className="audio-barras" role="slider" tabIndex={0} aria-label="Dónde va el audio" aria-valuemin={0} aria-valuemax={Math.round(total)} aria-valuenow={Math.round(ahora)}
          // Un clic lleva a ese punto, y arrastrando se recorre: el puntero queda sujeto a la onda aunque se salga de ella.
          onPointerDown={(e) => { if (e.button !== 0) return; e.currentTarget.setPointerCapture(e.pointerId); irA(e) }}
          onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) irA(e) }}
          onKeyDown={(e) => { if (e.key === 'ArrowLeft') ir(Math.max(0, ahora - 1)); if (e.key === 'ArrowRight') ir(Math.min(total, ahora + 1)) }}>
          <BarrasDeOnda picos={picos} hablado={hablado} pasadas={pasadas} />
        </div>
        <span className="muted small audio-reloj">{coma(Math.round(ahora * 10) / 10)} / {coma(Math.round(total * 10) / 10)} s</span>
      </div>
      <LoQueSuena palabras={audio.palabras} corte={corte} />
    </section>
  )
}

/** La onda de una fila de la lista. La que suena lleva su propio reloj: la lista entera no se dibuja 10 veces por segundo. */
function OndaDeFila({ x, sonido }: { x: AudioUgc; sonido?: RefObject<HTMLAudioElement | null> }) {
  const [avance, setAvance] = useState(0)
  useEffect(() => {
    if (!sonido) return
    const r = setInterval(() => {
      const s = sonido.current
      if (s && s.duration) setAvance(s.currentTime / s.duration)
    }, 100)
    return () => (clearInterval(r), setAvance(0))
  }, [sonido])
  return miniOnda(x, ONDA_FILA).map((b, i) => <i key={i} className={sonido && (i + 0.5) / ONDA_FILA <= avance ? 'pasada' : ''} style={{ height: `${b.alto}%` }} />)
}

/** Los niveles grabados, en `BARRAS` barras: mientras caben, uno por barra y el resto vacías; luego, juntados. */
function barrasEnVivo(niveles: number[]): (number | null)[] {
  if (niveles.length <= BARRAS) return [...niveles, ...Array<null>(BARRAS - niveles.length).fill(null)]
  const paso = niveles.length / BARRAS
  return Array.from({ length: BARRAS }, (_, i) => Math.max(...niveles.slice(Math.floor(i * paso), Math.max(Math.floor(i * paso) + 1, Math.floor((i + 1) * paso)))))
}

/** Cuánto hay que hablar, en segundos, para que el orbe quede con todo su color. */
const HABLA_PARA_COLOR = 4
/** Cada cuánto hablar, en segundos, el orbe pasa al color que lleva la huella hasta ahí. */
const HABLA_POR_COLOR = 0.8

/** Las manchas de un orbe; al cambiar `n`, las nuevas se funden sobre las de antes. */
function CapasOrbe({ antes, ahora, n }: { antes?: string[]; ahora: string[]; n: number }) {
  return (
    <>
      {antes && <span className="orbe-capas">{antes.map((fondo, i) => <i key={i} style={{ background: fondo }} />)}</span>}
      <span key={n} className="orbe-capas nueva">{ahora.map((fondo, i) => <i key={i} style={{ background: fondo }} />)}</span>
    </>
  )
}

/**
 * Grabar en el estudio: la misma cabecera que un audio guardado, pero vacía y gris. Al hablar, la onda se llena de
 * izquierda a derecha con tu voz y el orbe late con el volumen. Su color es una huella de tu sonido: cada momento con
 * voz suma su volumen y lo agudo de la voz, y cada poco el orbe pasa, fundiéndose, al color de la huella hasta ahí.
 * El que tiene al pulsar «Terminar» se guarda con el audio (`huella`); «Descartar» lo tira todo.
 */
function Grabadora({ onAudio, onCerrar, onError }: { onAudio(f: File, huella: string): void; onCerrar(): void; onError(mensaje: string): void }) {
  const niveles = useRef<number[]>([])
  const hablado = useRef(0)
  const huella = useRef(FNV)
  const [nivel, setNivel] = useState(0)
  const [orbe, setOrbe] = useState<{ antes?: number; ahora: number; n: number }>({ ahora: FNV, n: 0 })
  const visto = useRef(FNV)
  const raiz = useRef<HTMLElement>(null)
  const g = useGrabadora((f) => onAudio(f, huellaDe(visto.current)), (m) => { onError(m); onCerrar() }, (n, agudo) => {
    niveles.current.push(n)
    if (n > 0.12) {
      const paso = Math.floor(hablado.current / HABLA_POR_COLOR)
      hablado.current += 0.066
      huella.current = Math.imul(huella.current ^ ((Math.round(n * 15) << 5) | Math.round(agudo * 31)), 16777619)
      if (Math.floor(hablado.current / HABLA_POR_COLOR) !== paso) {
        const nueva = huella.current
        visto.current = nueva
        setOrbe((o) => ({ antes: o.ahora, ahora: nueva, n: o.n + 1 }))
      }
    }
    setNivel(n)
  })
  const actual = useMemo(() => orbeDeSemilla(orbe.ahora), [orbe.ahora])
  const previo = useMemo(() => (orbe.antes === undefined ? undefined : orbeDeSemilla(orbe.antes)), [orbe.antes])
  const { tinte } = actual
  // Una sola vez, aunque React monte dos veces en desarrollo: el ref sobrevive al doble montaje.
  const empezado = useRef(false)
  useEffect(() => {
    if (empezado.current) return
    empezado.current = true
    void g.empezar()
  }, [])
  useEffect(() => {
    if (!raiz.current || sinMovimiento()) return
    const ctx = gsap.context(() => {
      gsap.timeline({ defaults: { ease: 'power3.out' } })
        .from(raiz.current, { autoAlpha: 0, y: 18, duration: 0.45 })
        .from('.audio-orbe', { scale: 0.5, autoAlpha: 0, duration: 0.7, ease: 'back.out(1.8)' }, '<0.05')
        .from('.audio-heroe-datos > *', { autoAlpha: 0, x: 14, stagger: 0.06, duration: 0.4 }, '<0.1')
    }, raiz)
    return () => ctx.revert()
  }, [])
  const color = Math.min(1, hablado.current / HABLA_PARA_COLOR)
  const s = g.segundos ?? 0
  const quedan = TOPE_GRABACION - s
  return (
    <section ref={raiz} className={`audio-heroe audio-grabando${g.grabando ? ' en-vivo' : ''}`}
      style={{ '--tinte': `color-mix(in srgb, ${tinte} ${Math.round(color * 100)}%, var(--gris-500))`, '--color': color } as React.CSSProperties}>
      <span className="audio-heroe-brillo" aria-hidden="true"><CapasOrbe antes={previo?.capas} ahora={actual.capas} n={orbe.n} /></span>
      <div className="audio-heroe-cabeza">
        <span className="audio-orbe" aria-hidden="true">
          <span className="audio-fila-caratula" style={sinMovimiento() ? undefined : { transform: `scale(${1 + nivel * 0.18})` }}><CapasOrbe antes={previo?.capas} ahora={actual.capas} n={orbe.n} /></span>
          <span className="audio-orbe-play"><Icono de="microfono" /></span>
        </span>
        <div className="audio-heroe-datos">
          <strong className="audio-grabando-titulo">
            <i className="audio-grabando-punto" aria-hidden="true" />
            {g.grabando ? 'Grabando' : 'Abriendo el micrófono…'}
            <span className="audio-grabando-reloj">{minutos(s)}</span>
          </strong>
          <span className="muted small">
            {!g.grabando ? 'Si el navegador pregunta, permite el micrófono.'
              : quedan <= 30 ? `Quedan ${quedan} s: se corta sola a los 5 minutos.`
              : color < 1 ? 'Habla con calma: tus pausas y tu ritmo se guardan tal cual.'
              : 'Cuando acabes, pulsa Terminar.'}
          </span>
          <span className="ugc-barra">
            <button type="button" className="audio-vidrio" onClick={() => { g.descartar(); onCerrar() }}><Icono de="cerrar" />Descartar</button>
            <button type="button" className="audio-vidrio grande fuerte" disabled={!g.grabando || s < 1} onClick={g.terminar}><Icono de="palomita" />Terminar</button>
          </span>
        </div>
      </div>
      <div className="audio-onda-fila">
        <div className="audio-barras" aria-hidden="true">
          {barrasEnVivo(niveles.current).map((n, i) => (
            <i key={i} className={n === null ? 'vacia' : 'pasada'} style={{ height: `${n === null ? 6 : Math.max(6, n * 100)}%` }} />
          ))}
        </div>
        <span className="muted small audio-reloj">{minutos(s)} / {minutos(TOPE_GRABACION)}</span>
      </div>
    </section>
  )
}

export function AudioStudio({ onUsar }: { onUsar(audio: AudioUgc): void }) {
  const [audios, setAudios] = useState<AudioUgc[]>()
  const [abierto, setAbierto] = useState<string>()
  const [borrador, setBorrador] = useState({ nombre: '', texto: '', ritmo: 'normal' as RitmoUgc, tono: '' })
  const [ocupado, setOcupado] = useState<'subiendo' | 'guardando'>()
  /** El que se acaba de subir: si sigues aquí cuando termine de transcribirse, se abre solo. */
  const [esperado, setEsperado] = useState<string>()
  const [error, setError] = useState('')
  const [grabar, setGrabar] = useState(false)
  const [borrar, setBorrar] = useState<string>()
  /** El que suena en la lista. Un solo reproductor para todas las filas. */
  const [suena, setSuena] = useState<string>()
  const sonido = useRef<HTMLAudioElement>(null)
  const tocar = (x: AudioUgc) => {
    const s = sonido.current
    if (!s) return
    if (suena === x.id) return (s.pause(), setSuena(undefined))
    s.src = fuente(x.id)
    setSuena(x.id)
    void s.play().catch(() => setSuena(undefined))
  }
  const porBorrar = audios?.find((x) => x.id === borrar)
  const raiz = useRef<HTMLDivElement>(null)
  const detalle = useRef<HTMLDivElement>(null)
  const hayLista = !!audios?.length && !abierto
  // Las filas entran una tras otra al llegar a la lista (no en cada sondeo), y lo de debajo de la cabecera al abrir uno.
  useEffect(() => {
    if (!hayLista || !raiz.current || sinMovimiento()) return
    const ctx = gsap.context(() => {
      gsap.from('.audio-banner', { autoAlpha: 0, y: 14, duration: 0.45, ease: 'power3.out' })
      gsap.from('.audio-banner-onda i', { scaleY: 0, duration: 0.7, ease: 'power3.out', stagger: { each: 0.008, from: 'end' } })
      gsap.from('.audio-fila', { autoAlpha: 0, y: 12, duration: 0.4, ease: 'power3.out', stagger: 0.05, delay: 0.12 })
    }, raiz)
    return () => ctx.revert()
  }, [hayLista])
  useEffect(() => {
    if (!abierto || !detalle.current || sinMovimiento()) return
    const ctx = gsap.context(() => {
      gsap.from(':scope > :not(.audio-heroe)', { autoAlpha: 0, y: 16, duration: 0.45, ease: 'power3.out', stagger: 0.08, delay: 0.25 })
    }, detalle)
    return () => ctx.revert()
  }, [abierto, !!detalle.current])
  const entrada = useRef<HTMLInputElement>(null)

  const leer = () => api<{ audios: AudioUgc[] }>('/api/ugc/audios').then((r) => setAudios(r.audios), (e: Error) => setError(e.message))
  /**
   * Carga el transcriptor de fondo, sin esperar: cargarlo es lo que tarda (uno o dos minutos) y transcribir con él ya
   * cargado, unos segundos. Se pide al entrar y al ir a subir o grabar; si ya está, solo le renueva sus 10 minutos.
   * Con `soloSiSobra` el servidor no lo carga si la memoria está justa (ADR 0011: ahí cargarlo estorba a todo lo demás).
   */
  const calentar = (soloSiSobra = false) => void api(`/api/ugc/audios/calentar${soloSiSobra ? '?si=holgado' : ''}`, {}).catch(() => {})
  // Al entrar, solo si sobra memoria: quien viene a copiar un prompt no tiene por qué cargar 2 GB. Al subir o grabar, siempre.
  useEffect(() => { void leer(); calentar(true) }, [])
  // Mientras alguno se transcribe se vuelve a mirar: lo hace el servidor, también si sales de aquí y vuelves. Cada
  // segundo y una tras otra (no a la vez): así una respuesta vieja no pisa a la nueva.
  const pendientes = !!audios?.some((x) => x.estado === 'transcribiendo')
  useEffect(() => {
    if (!pendientes) return
    let vivo = true
    let reloj: ReturnType<typeof setTimeout>
    const mirar = () => { reloj = setTimeout(() => void leer().then(() => { if (vivo) mirar() }), 1000) }
    mirar()
    return () => { vivo = false; clearTimeout(reloj) }
  }, [pendientes])

  const a = audios?.find((x) => x.id === abierto && !x.estado)
  const abrir = (x?: AudioUgc) => {
    setEsperado(undefined)
    // Al abrir uno la lista se quita, y con ella su reproductor.
    setSuena(undefined)
    setAbierto(x?.id)
    setError('')
    if (x) setBorrador({ nombre: x.nombre, texto: x.texto, ritmo: x.ritmo, tono: x.tono })
  }
  useEffect(() => {
    const listo = audios?.find((x) => x.id === esperado)
    if (!listo || listo.estado === 'transcribiendo') return
    if (listo.estado === 'error' || abierto) setEsperado(undefined)
    else abrir(listo)
  }, [audios, esperado])
  const cambiado = !!a && (a.nombre !== borrador.nombre.trim() || a.texto !== borrador.texto.trim() || a.ritmo !== borrador.ritmo || a.tono !== borrador.tono.trim())

  /** Un audio subido o grabado: se guarda y el servidor lo transcribe de fondo; aquí solo se espera a que suba. */
  const recibir = async (f: File, huella?: string) => {
    const mal = revisarPiezaUgc('voz', f.type, f.size, f.name)
    if (mal) return setError(`${f.name}: ${mal}`)
    setError('')
    setOcupado('subiendo')
    try {
      const q = new URLSearchParams({ tipo: tipoPiezaUgc('voz', f.type, f.name) ?? f.type, nombre: f.name, ...(huella ? { huella } : {}) })
      // Si la máquina ya va cargada, antes pregunta (el aviso de sobrecarga); si dicen que no, no se sube nada.
      const r = await subirConAviso(`/api/ugc/audios/subir?${q}`, f)
      if (!r) return
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error ?? `No se pudo subir ${f.name}.`)
      setEsperado((j as AudioUgc).id)
      await leer()
    } catch (e) {
      setError(mensajeDe(e))
    } finally {
      setOcupado(undefined)
    }
  }

  /** Guarda lo corregido. Devuelve el audio guardado, o nada si no se pudo. */
  const guardar = async (): Promise<AudioUgc | undefined> => {
    if (!a) return undefined
    if (!cambiado) return a
    setOcupado('guardando')
    setError('')
    try {
      const nuevo = await api<AudioUgc>('/api/ugc/audios/guardar', { id: a.id, ...borrador })
      setAudios((lista) => lista?.map((x) => (x.id === nuevo.id ? nuevo : x)))
      setBorrador({ nombre: nuevo.nombre, texto: nuevo.texto, ritmo: nuevo.ritmo, tono: nuevo.tono })
      if (botonGuardar.current && !sinMovimiento()) gsap.fromTo(botonGuardar.current, { scale: 0.9 }, { scale: 1, duration: 0.5, ease: 'back.out(3)' })
      return nuevo
    } catch (e) {
      setError(mensajeDe(e))
      return undefined
    } finally {
      setOcupado(undefined)
    }
  }

  const campoTexto = useRef<HTMLTextAreaElement>(null)
  const botonGuardar = useRef<HTMLButtonElement>(null)
  const [copiado, setCopiado] = useState(false)
  const [hayFoto, setHayFoto] = useState(true)
  const cambiarTexto = (texto: string) => setBorrador((b) => ({ ...b, texto: texto.slice(0, MAX_TEXTO_AUDIO) }))
  /** Pone una pausa donde está el cursor (o al final), con sus espacios, y deja el cursor detrás. */
  const ponerPausa = (segundos: number) => {
    const campo = campoTexto.current
    const texto = borrador.texto
    const en = campo && document.activeElement === campo ? campo.selectionStart : texto.length
    const antes = texto.slice(0, en).trimEnd()
    const marca = `${antes ? ' ' : ''}[${coma(segundos)} s] `
    cambiarTexto(antes + marca + texto.slice(en).trimStart())
    requestAnimationFrame(() => {
      campo?.focus()
      campo?.setSelectionRange(antes.length + marca.length, antes.length + marca.length)
    })
    if (!sinMovimiento()) gsap.fromTo('.audio-cuenta', { scale: 1.18 }, { scale: 1, duration: 0.45, ease: 'back.out(3)' })
  }
  /** El texto y las pausas tal como salieron del audio. */
  const original = a ? textoConPausas(a.palabras) : ''
  const tonos = borrador.tono.split(',').map((x) => x.trim()).filter(Boolean)
  const partes = partesAudio(borrador.texto)
  const pausas = partes.flatMap((p) => ('pausa' in p ? [p.pausa] : []))
  const prompt = promptAudioUgc(borrador)

  return (
    <div ref={raiz} className="audio-studio">
      <input ref={entrada} type="file" hidden tabIndex={-1} aria-hidden="true" accept={ACEPTA} onChange={(e) => {
        const f = e.target.files?.[0]
        e.target.value = ''
        if (f) void recibir(f)
      }} />

      {error && <p className="bad ugc-error" role="alert">{error}</p>}

      {!a && (
        <>
          {/* El banner: qué es, la onda de adorno y por dónde se empieza. Mientras grabas sigue aquí; la grabadora va abajo. */}
          <section className="audio-banner">
            {/* Su foto (`web/public/audio-studio.webp`); si no está, la onda de adorno. */}
            {hayFoto
              ? <img className="audio-banner-foto" src="/audio-studio.webp" alt="" aria-hidden="true" onError={() => setHayFoto(false)} />
              : <div className="audio-banner-onda" aria-hidden="true">{ADORNO.map((alto, i) => <i key={i} style={{ height: `${alto}%` }} />)}</div>}
            <div className="audio-banner-texto">
              <strong>Audio Studio</strong>
              <span>Di tu texto como quieres que suene. Sloth lo escucha aquí, marca cada pausa y lo deja listo para que tu modelo lo diga igual.</span>
            </div>
            <ol className="audio-pasos">
              <li><b>1</b>Sube o graba tu audio</li>
              <li><b>2</b>Corrige el texto y las pausas</li>
              <li><b>3</b>Guárdalo y úsalo en un modelo</li>
            </ol>
          </section>

          {audios && !audios.length && !ocupado && <p className="ugc-vacio">Todavía no hay audios guardados. El primero que subas o grabes aparece aquí.</p>}
          {/* Los guardados, en filas como una biblioteca de música: se oyen aquí mismo, sin abrirlos. */}
          {!!audios?.length && (
            <div className="audio-filas">
              <audio ref={sonido} hidden preload="none" onEnded={() => setSuena(undefined)} />
              {audios.map((x) => {
                const suenaEste = suena === x.id
                return (
                  <article key={x.id} className={`audio-fila${x.estado ? ` ${x.estado}` : ''}${suenaEste ? ' sonando' : ''}`}>
                    <span className="audio-fila-caratula" aria-hidden="true">{orbeDe(x).capas.map((fondo, i) => <i key={i} style={{ background: fondo }} />)}</span>
                    <button type="button" className="audio-fila-play" disabled={!!x.estado} aria-pressed={suenaEste} aria-label={`${suenaEste ? 'Pausar' : 'Escuchar'} ${x.nombre}`} onClick={() => tocar(x)}>
                      <Icono de={suenaEste ? 'pausa' : 'video'} />
                    </button>
                    <button type="button" className="audio-fila-nombre" disabled={!!x.estado} title={x.estado ? undefined : 'Abrir para corregir'} onClick={() => abrir(x)}>
                      <strong>{x.nombre}</strong>
                      <span className={x.estado === 'error' ? 'bad' : undefined}>
                        {x.estado === 'transcribiendo' ? `${x.aviso ?? 'Transcribiendo en tu computadora'}; puedes irte a otra parte`
                          : x.estado === 'error' ? x.error ?? 'No se pudo transcribir.'
                          : x.texto.replace(/\s*\[[^\]]*\]\s*/g, ' · ')}
                      </span>
                    </button>
                    <span className="audio-fila-datos">{x.estado ? '' : `${cuantasPausas(x)}, ${RITMOS_UGC.find((r) => r.id === x.ritmo)?.nombre.toLowerCase()}${x.tono ? `, ${x.tono}` : ''}`}</span>
                    <span className="audio-fila-tiempo">{/* Transcribiendo: su porcentaje y, mientras no lo hay (cargando, en cola), el tiempo que lleva esperando. */}
                      {x.estado === 'transcribiendo' ? (x.avance !== undefined ? `${Math.round(x.avance * 100)} %` : minutos(Math.max(0, Math.floor((Date.now() - x.creado) / 1000)))) : x.estado ? '' : minutos(x.segundos)}</span>
                    <span className="audio-fila-onda" aria-hidden="true">
                      {/* Con porcentaje, la barra lo marca; sin él (cargando, en cola) va y viene: no se inventa un avance. */}
                      {x.estado === 'transcribiendo' ? <span className={`ugc-progreso${x.avance !== undefined ? ' medido' : ''}`}><i style={x.avance !== undefined ? { width: `${Math.max(4, x.avance * 100)}%` } : undefined} /></span>
                        : x.estado ? null
                        : <OndaDeFila x={x} sonido={suenaEste ? sonido : undefined} />}
                    </span>
                    <span className="audio-fila-acciones">
                      {!x.estado && <button type="button" className="audio-fila-accion" title="Usar en un modelo" aria-label={`Usar ${x.nombre} en un modelo`} onClick={() => onUsar(x)}><Icono de="flechaArriba" /></button>}
                      {!x.estado && <button type="button" className="audio-fila-accion" title="Corregir" aria-label={`Corregir ${x.nombre}`} onClick={() => abrir(x)}><Icono de="lapiz" /></button>}
                      {/* También mientras se transcribe: borrarlo lo corta, por si el transcriptor se queda esperando. */}
                      <button type="button" className="audio-fila-accion" title={x.estado === 'transcribiendo' ? 'Cancelar y borrar' : 'Borrar'} aria-label={`${x.estado === 'transcribiendo' ? 'Cancelar y borrar' : 'Borrar'} ${x.nombre}`} onClick={() => setBorrar(x.id)}><Icono de="basura" /></button>
                    </span>
                  </article>
                )
              })}
            </div>
          )}
          {/* Abajo, flotando en vidrio como la caja de Modelos: subir o grabar y, mientras grabas, la grabadora en su sitio. */}
          {grabar
            ? <Grabadora onAudio={(f, huella) => { setGrabar(false); void recibir(f, huella) }} onCerrar={() => setGrabar(false)} onError={setError} />
            : (
              <div className="audio-dock">
                <button type="button" className="audio-dock-boton" disabled={!!ocupado} onClick={() => { calentar(); entrada.current?.click() }}><Icono de="importar" />Subir audio</button>
                <button type="button" className="audio-dock-boton fuerte" disabled={!!ocupado} onClick={() => { calentar(); setError(''); setGrabar(true) }}><Icono de="microfono" />Grabar voz</button>
                <span className="muted small">{ocupado === 'subiendo' ? 'Subiendo…' : 'Se transcribe en tu computadora, sin gastar, y puedes irte mientras tanto.'}</span>
              </div>
            )}
        </>
      )}

      {a && (
        <div ref={detalle} className="ugc-detalle audio-detalle" style={{ '--tinte': orbeDe(a).tinte } as React.CSSProperties}>
          {/* Volver a la lista va fuera de la cabecera del audio: dentro parecía un control más del reproductor. */}
          <button type="button" className="audio-volver" disabled={!!ocupado} onClick={() => abrir()}><Icono de="izquierda" />Tus audios</button>
          <Onda key={a.id} audio={a}>
            <input className="audio-heroe-nombre" value={borrador.nombre} maxLength={MAX_NOMBRE_AUDIO} aria-label="Cómo se llama este audio" disabled={!!ocupado}
              onChange={(e) => setBorrador((b) => ({ ...b, nombre: e.target.value }))} />
            <span className="audio-datos">
              <em>{minutos(a.segundos)}</em>
              <em>{pausas.length === 1 ? '1 pausa' : `${pausas.length} pausas`}</em>
              <em>{RITMOS_UGC.find((r) => r.id === borrador.ritmo)?.nombre}</em>
              {borrador.tono.trim() && <em>{borrador.tono.trim()}</em>}
            </span>
            <span className="ugc-barra">
              <button className="audio-vidrio" disabled={!!ocupado} onClick={() => setBorrar(a.id)}><Icono de="basura" />Borrar</button>
            </span>
          </Onda>

          <section className="audio-editor" aria-label="Lo que se dice, para corregir">
            <div className="audio-editor-cabeza">
              <label htmlFor="audio-texto">Lo que se dice</label>
              <span className="audio-cuenta muted small">
                {pausas.length ? `${pausas.length} ${pausas.length === 1 ? 'pausa' : 'pausas'} · la más larga, ${coma(Math.max(...pausas))} s` : 'Sin pausas'}
              </span>
            </div>
            <textarea ref={campoTexto} id="audio-texto" rows={2} value={borrador.texto} maxLength={MAX_TEXTO_AUDIO} disabled={!!ocupado}
              placeholder="Escribe lo que se dice. Una pausa va entre corchetes: [0,8 s]." title="Cada pausa va entre corchetes, en segundos: cámbiala, quítala o escribe otra a mano"
              onChange={(e) => setBorrador((b) => ({ ...b, texto: e.target.value }))} />
            {a.segundos > 8 && <p className="muted small">El audio dura {coma(a.segundos)} s y un clip de Google Flow, 8: acórtalo o quedará a medias.</p>}
            {/* Tres filas, cada una con su nombre y lo que hace: qué pausa añadir, a qué velocidad y con qué tono. */}
            <div className="audio-opciones">
              <div className="audio-opcion">
                <span className="audio-opcion-nombre"><strong>Añadir pausa</strong><small>donde está el cursor</small></span>
                <div className="ugc-barra">
                  {PAUSAS_RAPIDAS.map((p) => (
                    <button key={p.segundos} type="button" className="audio-vidrio" disabled={!!ocupado} title={`Pone ${p.que} donde está el cursor`} onClick={() => ponerPausa(p.segundos)}>
                      <Icono de="mas" />{p.nombre}<small>{coma(p.segundos)} s</small>
                    </button>
                  ))}
                  <span className="audio-opcion-fin">
                    <button type="button" className="audio-enlace" disabled={!!ocupado || !pausas.length} onClick={() => cambiarTexto(partes.flatMap((p) => ('dicho' in p ? [p.dicho] : [])).join(' '))}>Quitar todas</button>
                    <button type="button" className="audio-enlace" disabled={!!ocupado || borrador.texto.trim() === original} title="Vuelve al texto y las pausas que salieron del audio" onClick={() => cambiarTexto(original)}>Restaurar el original</button>
                  </span>
                </div>
              </div>
              <div className="audio-opcion">
                <span className="audio-opcion-nombre"><strong>Velocidad</strong><small>a qué paso habla</small></span>
                <div className="ugc-barra" role="group" aria-label="A qué velocidad se dice">
                  {RITMOS_UGC.map((r) => (
                    <button key={r.id} type="button" className="audio-vidrio" aria-pressed={borrador.ritmo === r.id} disabled={!!ocupado} onClick={() => setBorrador((b) => ({ ...b, ritmo: r.id }))}>{r.nombre}</button>
                  ))}
                </div>
              </div>
              <div className="audio-opcion">
                <span className="audio-opcion-nombre"><strong>Tono</strong><small>elige uno o varios</small></span>
                <div className="ugc-barra">
                  {TONOS_RAPIDOS.map((tono) => (
                    <button key={tono} type="button" className="audio-vidrio chico" disabled={!!ocupado} aria-pressed={tonos.includes(tono)}
                      onClick={() => setBorrador((b) => ({ ...b, tono: (tonos.includes(tono) ? tonos.filter((x) => x !== tono) : [...tonos, tono]).join(', ').slice(0, MAX_TONO_AUDIO) }))}>{tono}</button>
                  ))}
                  <input className="audio-tono" value={borrador.tono} maxLength={MAX_TONO_AUDIO} disabled={!!ocupado} aria-label="Con qué tono"
                    placeholder="o escribe el tuyo…" onChange={(e) => setBorrador((b) => ({ ...b, tono: e.target.value }))} />
                </div>
              </div>
            </div>
          </section>

          <div className="opcion-fila">
            <button ref={botonGuardar} className="audio-vidrio grande" disabled={!!ocupado || !cambiado || !borrador.texto.trim()} onClick={() => void guardar()}>
              <Icono de={cambiado ? 'guardar' : 'palomita'} />{ocupado === 'guardando' ? 'Guardando…' : cambiado ? 'Guardar' : 'Guardado'}
            </button>
            <button className="audio-vidrio grande fuerte" disabled={!!ocupado || !prompt} title="Guarda lo que cambiaste y lo adjunta al modelo"
              onClick={() => void guardar().then((x) => x && onUsar(x))}><Icono de="flechaArriba" />Usar en un modelo</button>
            {/* Lo que de verdad recibe el generador (el guion con sus pausas, paso y tono) no se enseña: se copia. */}
            <button type="button" className="audio-vidrio grande" disabled={!prompt} title="Copia el texto que irá por detrás en el prompt del modelo, con sus pausas"
              onClick={() => void navigator.clipboard.writeText(prompt).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1600) }, () => setError('No se pudo copiar.'))}>
              <Icono de={copiado ? 'palomita' : 'copiar'} />{copiado ? 'Copiado' : 'Copiar guion'}
            </button>
            <span className="muted small">El audio no se manda: se adjunta al modelo y lo que dice, con sus pausas, va por detrás en su prompt.</span>
          </div>
        </div>
      )}

      {porBorrar && (
        <Confirm title={`¿Borrar «${porBorrar.nombre}»?`} action="Borrar" danger enfocarCancelar
          onConfirm={() => api<{ audios: AudioUgc[] }>('/api/ugc/audios/borrar', { id: porBorrar.id }).then((r) => { if (suena === porBorrar.id) setSuena(undefined); setAudios(r.audios); abrir() })}
          onClose={() => setBorrar(undefined)}>
          <p>{porBorrar.estado === 'transcribiendo' ? 'Se deja de transcribir y se borra el audio. No se puede deshacer.' : 'Se borra el audio y lo que corregiste. Los modelos que ya llevan su texto no cambian. No se puede deshacer.'}</p>
        </Confirm>
      )}
    </div>
  )
}
