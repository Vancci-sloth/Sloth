import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { dirname, extname, join, resolve } from 'node:path'
import { finished } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { HUELLA_AUDIO, MAX_NOMBRE_AUDIO, MAX_TEXTO_AUDIO, MAX_TONO_AUDIO, RITMOS_UGC, ritmoMedido, textoConPausas, type AudioUgc, type PalabraUgc } from '../shared/ugc-audio.ts'
import { ID_UGC, PESOS_UGC, revisarPiezaUgc, TIPOS_UGC, tipoPiezaUgc } from '../shared/ugc-estudio.ts'
import { guardar } from './disco.ts'

/**
 * Los audios del Audio Studio (`shared/ugc-audio.ts`). Cada uno es una carpeta en `data/modelos-ugc-audios/<id>` con
 * el audio que subiste o grabaste (`voz.*`) y su ficha (`audio.json`): el nombre, el texto con sus pausas, el paso y el
 * tono. Al subirlo se transcribe aquí, con el transcriptor local de Sloth (el de los subtítulos), sin gastar ni
 * salir de la computadora. Va aparte de los trabajos (`server/ugc-estudio.ts`): un audio guardado llega a un modelo
 * como adjunto, y lo que se guarda en el trabajo es una copia de su texto (`audioUgcListo`), no el audio.
 */

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')
/** Dónde viven. La variable es para las pruebas. */
const CASA = process.env.SLOTH_UGC_AUDIOS || join(APP, 'data', 'modelos-ugc-audios')
const carpeta = (id: string) => join(CASA, id)
const ficha = (id: string) => join(carpeta(id), 'audio.json')

/**
 * Quien saca las palabras de un audio; `aparte` es una carpeta suya donde dejar lo que haga falta. Con `avisar` va
 * contando lo que hace, una línea cada vez: las de `sloth.py` («Cargo Whisper…», «Transcribiendo: 40 % (faltan…)»).
 * Con `corte` se le dice que lo deje: borraron el audio a medias.
 */
export type Transcriptor = (audio: string, aparte: string, avisar?: (linea: string) => void, corte?: AbortSignal) => Promise<PalabraUgc[]>
let transcriptor: Transcriptor | undefined
/** Lo pone el servidor al arrancar; las pruebas ponen uno de mentira. */
export const transcriptorAudios = (t: Transcriptor | undefined) => void (transcriptor = t)

/** El transcriptor local: `video-base/scripts/subtitulos.py` con el Python de Sloth. */
export function transcriptorPython(python: () => string | null, banderas: string[], scripts: string, arbol: () => boolean = () => true): Transcriptor {
  return async (audio, aparte, avisar, corte) => {
    const programa = python()
    if (!programa) throw new Error('Falta el transcriptor de Sloth: descárgalo en Opciones → Requisitos («Python de Sloth»).')
    const salida = join(aparte, 'palabras.json')
    const dicho = await new Promise<{ codigo: number; cola: string }>((listo) => {
      let cola = ''
      let resto = ''
      // Media hora: con la memoria llena, esperar el turno y cargar Whisper pueden llevarse 15 min cada uno
      // (`VOZ_ARRANQUE` de sloth.py). Quien no quiera esperar lo borra, y eso lo corta (`corte`).
      // En su propio grupo (fuera de Windows), para poder cortarlo con sus hijos.
      const p = spawn(programa, [...banderas, join(scripts, 'subtitulos.py'), audio, salida, '--sin-colas'], { windowsHide: true, env: { ...process.env, PYTHONUTF8: '1' }, detached: process.platform !== 'win32' })
      // Cortarlo (lo borraron, o venció) es cortar también lo que lanzó: sin Whisper cargado, `subtitulos.py` transcribe
      // en un proceso hijo, que seguía hasta el final con el turno de la GPU ya suelto, y el siguiente audio o video
      // transcribía a la vez que él. Donde Whisper va cargado aparte (`arbol` dice que no) solo se corta este: con su
      // árbol se iría también el `voz_viva.py` que hubiera arrancado, y habría que cargarlo otra vez.
      const cortar = () => {
        if (p.exitCode !== null || p.signalCode !== null || !p.pid) return
        try {
          if (process.platform !== 'win32') process.kill(-p.pid)
          else if (arbol()) spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 })
        } catch { /* Ya no estaba. */ }
        p.kill()
      }
      const limite = setTimeout(cortar, 30 * 60_000)
      limite.unref()
      if (corte?.aborted) cortar()
      else corte?.addEventListener('abort', cortar, { once: true })
      p.on('close', () => (clearTimeout(limite), corte?.removeEventListener('abort', cortar)))
      // Por líneas: cada una se avisa, y las últimas se guardan por si acaba mal.
      const leer = (d: Buffer) => {
        const lineas = (resto + d.toString('utf8')).split(/\r?\n/)
        resto = lineas.pop() ?? ''
        for (const l of lineas) {
          if (!l.trim()) continue
          cola = `${cola}\n${l}`.slice(-2000)
          avisar?.(l.trim())
        }
      }
      p.stdout.on('data', leer)
      p.stderr.on('data', leer)
      p.on('error', (e) => listo({ codigo: -1, cola: e.message }))
      p.on('close', (codigo) => listo({ codigo: codigo ?? -1, cola: `${cola}\n${resto}` }))
    })
    if (dicho.codigo !== 0 || !existsSync(salida)) throw new Error(`No se pudo transcribir el audio: ${dicho.cola.trim().split(/\r?\n/).at(-1) || 'el transcriptor no dijo por qué'}`)
    return JSON.parse(readFileSync(salida, 'utf8')) as PalabraUgc[]
  }
}

/** Lo que se enseña de una transcripción en marcha: qué hace y, cuando se sabe, cuánto lleva (de 0 a 1). */
export type AvisoAudio = { aviso: string; avance?: number }

/**
 * De una línea del transcriptor a lo que se enseña. Solo pasan las frases conocidas de `sloth.py`: una traza o el aviso
 * de una biblioteca dejan lo que había. Cargar Whisper y esperar turno no tienen porcentaje, y no se inventa.
 */
export function avisoDeTranscripcion(linea: string, antes: AvisoAudio): AvisoAudio {
  // Espera su turno también mientras Whisper se carga por haber entrado al Audio Studio: no siempre es «otro video».
  if (/^Esperando/.test(linea)) return { aviso: 'Esperando al transcriptor: se está cargando o lo usa un video; puede tardar unos minutos' }
  if (/^Cargo Whisper/.test(linea)) return { aviso: 'Cargando el transcriptor: puede tardar unos minutos; después va en segundos' }
  if (/^Whisper (no quedó cargado|ya cargado falló)/.test(linea)) return { aviso: 'Transcribiendo sin el transcriptor precargado: va más lento' }
  const empieza = /^Transcribo (\d+:\d\d) de voz/.exec(linea)
  if (empieza) return { aviso: `Transcribiendo ${empieza[1]} de voz`, avance: 0 }
  const va = /^Transcribiendo: (\d+) %(?: \(faltan (.+?)\))?/.exec(linea)
  // «unos 1 s» es lo menos que dice `_tiempo`: ahí ya casi está.
  if (va) return { aviso: !va[2] ? 'Transcribiendo' : va[2] === 'unos 1 s' ? 'Transcribiendo: ya casi está' : `Transcribiendo: faltan ${va[2]}`, avance: Math.min(1, Number(va[1]) / 100) }
  return antes
}

/** Los que se transcriben ahora en este proceso, con su promesa (que nunca rechaza): las pruebas la esperan. */
const enCurso = new Map<string, Promise<void>>()
export const esperarAudioUgc = (id: string) => enCurso.get(id) ?? Promise.resolve()
/** Por dónde va cada uno. Solo en memoria y solo en lo que se sirve: nunca llega a `audio.json`. */
const avisos = new Map<string, AvisoAudio>()
/** Con qué cortar cada una, si borran su audio antes de que acabe. */
const cortes = new Map<string, AbortController>()
/** Cuántos audios se transcriben (o esperan el turno del transcriptor) ahora: para el aviso de carga. */
export const audiosTranscribiendo = () => enCurso.size
/** Por qué no conviene reiniciar el servidor ahora: cortaría una transcripción a medias. */
export const ocupadoAudiosUgc = () => (enCurso.size ? 'Se está transcribiendo un audio del Audio Studio. Espera a que termine o bórralo.' : null)

function leer(id: unknown): AudioUgc | undefined {
  if (typeof id !== 'string' || !ID_UGC.test(id)) return undefined
  try {
    const a = JSON.parse(readFileSync(ficha(id), 'utf8')) as AudioUgc
    if (!a || a.id !== id) return undefined
    // Dice que se transcribe y nadie lo hace: Sloth se cerró a medias.
    if (a.estado === 'transcribiendo' && !enCurso.has(id)) return { ...a, estado: 'error', error: 'Sloth se cerró mientras se transcribía. Bórralo y súbelo otra vez.' }
    return a
  } catch {
    return undefined
  }
}

function pedir(id: unknown): AudioUgc {
  const a = leer(id)
  if (!a) throw new Error('Ese audio ya no está.')
  return a
}

/** Uno ya transcrito, para adjuntarlo a un modelo (`server/ugc-estudio.ts`). Lanza si no está o todavía no sirve. */
export function audioUgcListo(id: unknown): AudioUgc {
  const a = pedir(id)
  if (a.estado) throw new Error(a.estado === 'transcribiendo' ? 'Ese audio todavía se está transcribiendo: espera a que termine.' : 'Ese audio no se pudo transcribir: no se puede usar.')
  return a
}

/** Todos, del más nuevo al más viejo. */
export function audiosUgc(): AudioUgc[] {
  if (!existsSync(CASA)) return []
  // El avance se añade aquí y no en `leer`: lo que sale de `leer` se vuelve a guardar, y esto no se guarda.
  return readdirSync(CASA).flatMap((d) => leer(d) ?? []).map((a) => (a.estado === 'transcribiendo' ? { ...a, ...avisos.get(a.id) } : a)).sort((a, b) => b.creado - a.creado)
}

/** El archivo de audio de uno, si está. */
export function archivoAudioUgc(id: string): string | undefined {
  if (!leer(id)) return undefined
  const f = readdirSync(carpeta(id)).find((x) => x.startsWith('voz.'))
  return f && join(carpeta(id), f)
}

const nombreDe = (nombre: unknown, otro: string) => (typeof nombre === 'string' ? nombre.replace(/\s+/g, ' ').trim().slice(0, MAX_NOMBRE_AUDIO) : '') || otro

/**
 * Guarda un audio nuevo y lo deja transcribiéndose de fondo: contesta en cuanto el archivo está entero, con
 * `estado: 'transcribiendo'`, y el servidor sigue aunque se salga de la página. Los datos van a trozos directos al
 * disco; lo que pasa del tope se rechaza sin guardar nada. Si luego no se puede transcribir (o no se oye a nadie), el
 * audio queda con `estado: 'error'` y su motivo, para verlo y borrarlo.
 */
export async function crearAudioUgc(tipo: string, archivo: string, datos: AsyncIterable<Uint8Array>, anunciado = 0, huella?: string | null): Promise<AudioUgc> {
  const mal = revisarPiezaUgc('voz', tipo, anunciado, archivo)
  if (mal) throw new Error(mal)
  if (!transcriptor) throw new Error('El transcriptor todavía no está listo: reinicia el backend.')
  const limpio = tipoPiezaUgc('voz', tipo, archivo)!
  const id = randomBytes(5).toString('hex')
  const aparte = join(carpeta(id), 'transcribiendo')
  mkdirSync(aparte, { recursive: true })
  try {
    const voz = join(carpeta(id), `voz${TIPOS_UGC.voz[limpio] || extname(archivo).toLowerCase() || '.bin'}`)
    const salida = createWriteStream(voz)
    let peso = 0
    for await (const trozo of datos) {
      peso += trozo.length
      // Lo que sobra se deja pasar sin guardarlo: cortar aquí cerraría la conexión y el navegador no leería el motivo.
      if (peso > PESOS_UGC.voz) continue
      if (!salida.write(trozo)) await once(salida, 'drain')
    }
    salida.end()
    await finished(salida)
    if (!peso) throw new Error('El audio llegó vacío.')
    if (peso > PESOS_UGC.voz) throw new Error(revisarPiezaUgc('voz', limpio, peso, archivo) ?? 'Pesa demasiado.')
    const grabado = /^voz-grabada\./.test(archivo)
    const a: AudioUgc = {
      id, creado: Date.now(), nombre: nombreDe(grabado ? '' : archivo.replace(/\.[^.]+$/, ''), 'Audio nuevo'),
      texto: '', ritmo: 'normal', tono: '', segundos: 0, palabras: [], estado: 'transcribiendo',
      ...(huella && HUELLA_AUDIO.test(huella) ? { huella } : {})
    }
    guardar(ficha(id), JSON.stringify(a))
    const transcribir = transcriptor
    avisos.set(id, { aviso: 'Preparando el audio' })
    const corte = new AbortController()
    cortes.set(id, corte)
    enCurso.set(id, (async () => {
      let cambio: Partial<AudioUgc>
      try {
        const palabras = (await transcribir(voz, aparte, (linea) => {
          const antes = avisos.get(id)
          if (antes) avisos.set(id, avisoDeTranscripcion(linea, antes))
        }, corte.signal)).filter((p) => p.text.trim())
        if (!palabras.length) throw new Error('No se oye a nadie hablar en ese audio.')
        cambio = {
          texto: textoConPausas(palabras).slice(0, MAX_TEXTO_AUDIO), ritmo: ritmoMedido(palabras),
          segundos: Math.round(palabras.at(-1)!.end * 10) / 10, palabras, estado: undefined,
          // Una grabación no trae nombre: se llama como empieza.
          ...(grabado ? { nombre: nombreDe(palabras.slice(0, 5).map((p) => p.text.trim()).join(' '), a.nombre) } : {})
        }
      } catch (e) {
        cambio = { estado: 'error', error: e instanceof Error ? e.message : String(e) }
      }
      // Si lo borraron a medias la carpeta ya no está, o Windows aún la suelta: no pasa nada si no se puede.
      try { rmSync(aparte, { recursive: true, force: true }) } catch { /* se fue con su carpeta */ }
      enCurso.delete(id)
      avisos.delete(id)
      cortes.delete(id)
      // Pudieron borrarlo o renombrarlo mientras tanto: se parte de lo que haya ahora.
      const ahora = leer(id)
      if (ahora) guardar(ficha(id), JSON.stringify({ ...ahora, error: undefined, ...cambio }))
    })())
    return a
  } catch (e) {
    rmSync(carpeta(id), { recursive: true, force: true })
    throw e
  }
}

/** Guarda lo que se corrigió: el nombre, el texto con sus pausas, el paso y el tono. Lo que no viene no cambia. */
export function guardarAudioUgc(datos: { id?: unknown; nombre?: unknown; texto?: unknown; ritmo?: unknown; tono?: unknown }): AudioUgc {
  const a = pedir(datos?.id)
  if (a.estado) throw new Error(a.estado === 'transcribiendo' ? 'Ese audio todavía se está transcribiendo.' : 'Ese audio no se pudo transcribir: bórralo y súbelo otra vez.')
  if (datos.texto !== undefined && (typeof datos.texto !== 'string' || !datos.texto.trim())) throw new Error('El texto no puede quedar vacío.')
  if (typeof datos.texto === 'string' && datos.texto.length > MAX_TEXTO_AUDIO) throw new Error(`El texto pasa de ${MAX_TEXTO_AUDIO} caracteres: acórtalo.`)
  if (datos.ritmo !== undefined && !RITMOS_UGC.some((r) => r.id === datos.ritmo)) throw new Error(`Ese paso no está. Hay: ${RITMOS_UGC.map((r) => r.id).join(', ')}.`)
  const nuevo: AudioUgc = {
    ...a,
    nombre: nombreDe(datos.nombre, a.nombre),
    texto: typeof datos.texto === 'string' ? datos.texto.trim() : a.texto,
    ritmo: (datos.ritmo as AudioUgc['ritmo'] | undefined) ?? a.ritmo,
    tono: typeof datos.tono === 'string' ? datos.tono.replace(/\s+/g, ' ').trim().slice(0, MAX_TONO_AUDIO) : a.tono
  }
  guardar(ficha(a.id), JSON.stringify(nuevo))
  return nuevo
}

/**
 * Borra un audio guardado, con su archivo. Los modelos que ya llevan su texto no cambian. Si todavía se transcribe, se
 * corta: es la salida cuando el transcriptor se queda esperando. Primero se va la ficha, y con ella deja de existir
 * para la página; la carpeta se reintenta de fondo, porque en Windows no se puede borrar mientras Whisper (que sigue
 * vivo aunque se corte el script) termina de leer el audio que ya tenía abierto.
 */
export function borrarAudioUgc(id: unknown): void {
  const a = pedir(id)
  cortes.get(a.id)?.abort()
  rmSync(ficha(a.id), { force: true })
  quitarCarpeta(carpeta(a.id))
}

function quitarCarpeta(dir: string, intentos = 40) {
  try {
    rmSync(dir, { recursive: true, force: true })
  } catch {
    if (intentos) setTimeout(() => quitarCarpeta(dir, intentos - 1), 3000).unref()
  }
}
