import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { EstadoVozLocal, VozLocal } from '../../shared/types.ts'
import { MOTORES, segundosWav, trozosParaVoz } from '../../shared/voz.ts'
import { guardar } from '../disco.ts'
import { aguantaCuda, ARQUITECTURA, BANDERAS, ejecutar, encolar, instalacionDe, motorSloth, type Pieza, PIP_WINDOWS, ponerPaso, pythonStandalone, rutaPythonSloth, TORCH, verPaso } from '../requisitos.ts'
import { correr } from '../version.ts'

/**
 * Clonar tu voz gratis, en tu computadora: Chatterbox multilingüe de Resemble AI (MIT, 23 idiomas con español), que copia
 * una voz de unos segundos de grabación sin entrenar nada. Lo pidió la comunidad: clonar la voz en Fish Audio,
 * ElevenLabs o Voices Cloning cuesta. ADR 0038 dice por qué este y no F5-TTS, XTTS u OpenVoice.
 *
 * Es opcional y no viene con Sloth: Opciones → Voz e imágenes → «Clonar tu voz gratis» lo baja a `RAIZ` (unos 3,6 GB)
 * en la misma fila que los requisitos (`encolar` de `server/requisitos.ts`), con su avance, y lo quita entero. Chatterbox
 * pide otro transformers que el Python de Sloth (el de WhisperX), así que va en un entorno aparte (`RAIZ/python`): si el
 * Python de Sloth ya tiene torch, el entorno lo reusa (`--system-site-packages`, sin bajar torch otra vez); si no, baja
 * su propio Python y su torch (con CUDA si hay una NVIDIA que aguante, `aguantaCuda`). Los modelos van en `RAIZ/modelos`.
 *
 * Las voces son `local:<id>` y entran por donde se elige cualquier voz (el menú «Voz», la línea `Voz:` y el MCP): no hay
 * que tocar ningún estilo. La grabación de cada una se guarda en `data/voz/locales/<id>.wav` (24 kHz, mono, hasta 60 s)
 * y su lista en `data/voz/locales.json`; `data/` no entra al repo y nada de esto sale de la computadora. Cada voz guarda
 * su `respaldo`, la que estaba elegida antes: si Chatterbox no está instalado o falla, la voz sale con esa y lo dice
 * (`resolver`, y el `aviso` del trabajo en `index.ts`).
 *
 * Genera `python/procesos/voz_local.py servir`, que carga el modelo una vez y atiende un pedido por renglón; se cierra a
 * los `OCIOSO` sin pedidos, para soltar la memoria. Medido el 21-dic-2026 en una RTX 3050 de 6 GB: ver ADR 0038.
 *
 * Sistemas (ADR 0006): Windows x64 (NVIDIA o procesador), Mac con Apple Silicon (su GPU, `mps`, o el procesador) y
 * Linux x64 o ARM. En Mac con Intel no hay torch nuevo, y en Windows con ARM torch no se ha probado: ahí no se ofrece
 * (`noSePuede`).
 */

const WINDOWS = process.platform === 'win32'
export const RAIZ = join(process.env.APPDATA ?? '', 'sloth', 'piezas', 'voz-local')
const CHATTERBOX = 'chatterbox-tts==0.1.7'
/**
 * Lo que pide `chatterbox-tts` (se instala con `--no-deps`) menos torch, que ya está, y gradio, que solo es para su demo
 * y pesa cientos de MB. Las versiones son las suyas; numpy no se fija (con el de Sloth, el 2, también anda). Más
 * setuptools anterior a la 81: la marca de agua (perth) importa `pkg_resources`, que ya no trae la 81, y sin él Chatterbox
 * no carga (visto el 21-dic-2026).
 */
const DEPENDENCIAS = ['setuptools<81', 'librosa==0.11.0', 's3tokenizer', 'transformers==5.2.0', 'diffusers==0.29.0', 'resemble-perth>=1.0.0', 'conformer==0.3.2', 'safetensors==0.5.3', 'spacy-pkuseg', 'pykakasi==2.3.0', 'pyloudnorm', 'omegaconf', 'huggingface_hub', 'hf_xet']
/** torch y torchaudio, los mismos que el Python de Sloth (sin torchvision, que Chatterbox no usa). */
const TORCH_VOZ = TORCH.filter((t) => !t.startsWith('torchvision'))
/** Lo que pesa lo que se baja, en GB: el modelo (medido en Hugging Face), los paquetes y, si no lo hay, Python con torch. */
const PESO = { modelo: 3.2, paquetes: 0.45, python: 0.05, torchNvidia: 3.4, torchCpu: 0.3 }
/** Lo más largo que se le pide de una vez: Chatterbox corta a los ~40 s de voz, y en trozos cortos se equivoca menos. */
const TROZO = 300
/** Sin pedidos este rato, el modelo se cierra y suelta la memoria (unos 3 GB de la GPU o 6 de RAM). */
const OCIOSO = 5 * 60_000
/** Lo más que se espera a que cargue el modelo: en un procesador lento y la primera vez, más de un minuto. */
const CARGA = 10 * 60_000
export const PIEZA_VOZ = 'voz-local'

/** Por qué no se puede en esta computadora, dicho para el usuario; `null` si se puede. */
export function noSePuede(plataforma: string = process.platform, arquitectura: string = ARQUITECTURA): string | null {
  if (plataforma === 'darwin' && arquitectura !== 'arm64') return 'En Mac con Intel no se puede: PyTorch, con que corre el modelo, ya no sale para esos Mac. Funciona en los Mac con Apple Silicon (M1 en adelante).'
  if (plataforma === 'win32' && arquitectura !== 'x64') return 'En Windows con procesador ARM todavía no se puede: el modelo no se ha probado ahí. Funciona en Windows con Intel o AMD.'
  if (!['win32', 'darwin', 'linux'].includes(plataforma)) return 'Solo se puede en Windows, Mac con Apple Silicon y Linux.'
  return null
}

/**
 * Con qué voz sale una `local:<id>`: con ella si Chatterbox está instalado; si no, con su `respaldo` (si se puede usar),
 * y el aviso para el usuario. Sin respaldo, el error para el agente.
 */
export function conRespaldo(nombre: string, instalado: boolean, respaldo: string | undefined, puede: (voz: string) => boolean, motivo?: string): { voz: string; aviso?: string } | { error: string } {
  if (instalado && !motivo) return { voz: nombre }
  const por = `La voz de tu computadora (${MOTORES.local}) ${motivo ? `falló (${motivo})` : 'no está instalada'}`
  if (respaldo && puede(respaldo)) return { voz: respaldo, aviso: `${por}: salió con la que tenías antes, ${respaldo}. Instálala o revísala en Opciones → Voz e imágenes → Clonar tu voz gratis.` }
  const sin = respaldo ? `, y la que tenía de respaldo (${respaldo}) tampoco está conectada` : ' y no tiene otra de respaldo'
  return { error: `${por}${sin}: que el usuario la instale en Opciones → Voz e imágenes → Clonar tu voz gratis. Mientras, pídele la voz.` }
}

interface Opciones {
  /** Donde va el Python y los modelos (`RAIZ`). */
  raiz?: string
  /** Lanza el proceso que genera; los tests lo simulan. */
  lanzar?: (python: string, procesos: string, env: NodeJS.ProcessEnv) => ChildProcessWithoutNullStreams
  ocioso?: number
}

/** Lo que el servidor de la voz (`index.ts`) usa de aquí. `carpeta`: `data/voz`; `app`: la carpeta de la app. */
export function vozLocal(carpeta: string, app: string, { raiz = RAIZ, lanzar = lanzarPython, ocioso = OCIOSO }: Opciones = {}) {
  const procesos = join(app, 'python', 'procesos')
  const entorno = join(raiz, 'python')
  const python = WINDOWS ? join(entorno, 'Scripts', 'python.exe') : join(entorno, 'bin', 'python3')
  const marca = join(raiz, 'listo.json')
  const grabaciones = join(carpeta, 'locales')
  const archivoLista = join(carpeta, 'locales.json')
  const porQueNo = noSePuede()

  let voces: VozLocal[] = []
  try {
    voces = JSON.parse(readFileSync(archivoLista, 'utf8')).voces ?? []
  } catch {
    // Aún no hay ninguna.
  }
  const guardarLista = () => (mkdirSync(carpeta, { recursive: true }), guardar(archivoLista, JSON.stringify({ voces }, null, 1)))
  const grabacion = (id: string) => join(grabaciones, `${id.replace(/[^\w-]/g, '')}.wav`)

  /** Si hay una NVIDIA que aguante (Windows y Linux): se mira una vez, de fondo. */
  let nvidia = false
  if (!porQueNo && process.platform !== 'darwin')
    void correr('nvidia-smi --query-gpu=compute_cap,driver_version,memory.total --format=csv,noheader,nounits', app).then((s) => void (nvidia = aguantaCuda(s)), () => {})
  /** El Python de Sloth, si ya trae torch: el entorno lo reusa. */
  const baseConTorch = () => {
    const motor = motorSloth()
    return motor && motor !== 'parakeet-solo' ? rutaPythonSloth() : null
  }
  /** El Python del que salió el entorno sigue ahí (si se reinstala el de Sloth, el entorno queda roto). */
  const baseViva = () => {
    try {
      const casa = /^home\s*=\s*(.+)$/m.exec(readFileSync(join(entorno, 'pyvenv.cfg'), 'utf8'))?.[1]?.trim()
      return !casa || existsSync(casa)
    } catch {
      return false
    }
  }
  const instalado = () => !porQueNo && existsSync(python) && existsSync(marca) && baseViva()
  const variables = (sinRed: boolean): NodeJS.ProcessEnv => ({
    ...process.env,
    HF_HOME: join(raiz, 'modelos'),
    HF_HUB_DISABLE_TELEMETRY: '1',
    PYTORCH_ENABLE_MPS_FALLBACK: '1',
    ...(sinRed ? { HF_HUB_OFFLINE: '1' } : {})
  })

  /** Baja e instala todo. Corre en la fila de los requisitos, que muestra `ponerPaso` y lo que dice pip. */
  async function instalar() {
    if (porQueNo) throw new Error(porQueNo)
    rmSync(marca, { force: true })
    const base = baseConTorch()
    if (!existsSync(python)) {
      ponerPaso('Preparando el Python de la voz')
      const desde = base ?? (await pythonStandalone(join(raiz, 'base'), app))
      await ejecutar(desde, ['-E', '-s', '-m', 'venv', ...(base ? ['--system-site-packages'] : []), entorno], app)
    }
    const pip = (...args: string[]) => ejecutar(python, ['-E', '-s', '-X', 'utf8', '-m', 'pip', 'install', '--disable-pip-version-check', '--no-warn-script-location', ...args], app, verPaso)
    if (!base) {
      // Como en el Python de Sloth: del espejo de PyTorch solo torch (con CUDA, o el de CPU en Linux), lo demás de PyPI.
      const indice = nvidia ? 'cu128' : process.platform === 'linux' ? 'cpu' : null
      if (indice) await pip(...TORCH_VOZ, '--no-deps', '--index-url', `https://download.pytorch.org/whl/${indice}`)
      await pip(...TORCH_VOZ, 'numpy', ...PIP_WINDOWS)
    }
    await pip('--no-deps', CHATTERBOX)
    await pip(...DEPENDENCIAS)
    ponerPaso(`Bajando el modelo de voz (${PESO.modelo.toLocaleString('es-MX')} GB)`)
    await ejecutar(python, [...BANDERAS, 'voz_local.py', 'bajar'], procesos, verPaso, variables(false))
  }

  /** Comprueba que carga sin red; si sí, deja la marca de instalado. `null` si no. */
  async function comprobar(): Promise<string | null> {
    if (porQueNo || !existsSync(python)) return null
    try {
      const salida = await ejecutar(python, [...BANDERAS, 'voz_local.py', 'comprobar'], procesos, undefined, variables(true))
      const dicho = JSON.parse(salida.split(/\r?\n/).reverse().find((l) => l.startsWith('@@sloth '))?.slice(8) ?? '{}') as { dispositivo?: string }
      guardar(marca, JSON.stringify({ chatterbox: CHATTERBOX, dispositivo: dicho.dispositivo, cuando: Date.now() }))
      return dicho.dispositivo ?? ''
    } catch {
      return null
    }
  }

  const pieza: Pieza = {
    id: PIEZA_VOZ,
    nombre: 'Clonar tu voz gratis',
    para: 'Chatterbox, el modelo que clona tu voz en tu computadora.',
    mirar: comprobar,
    instalar: async () => (await instalar(), '')
  }

  // ── El proceso que genera ──────────────────────────────────────────────────────────────────────────────────────
  let proc: ChildProcessWithoutNullStreams | null = null
  let cargando: Promise<void> | null = null
  let dispositivoUsado = ''
  const esperando = new Map<string, { ok(segundos: number): void; mal(e: Error): void }>()
  let reloj: ReturnType<typeof setTimeout> | undefined
  let generando = 0
  let fila: Promise<unknown> = Promise.resolve()

  function cerrar() {
    clearTimeout(reloj)
    proc?.kill()
    proc = null
    cargando = null
  }

  function arrancar(): Promise<void> {
    if (cargando) return cargando
    const p = lanzar(python, procesos, variables(true))
    proc = p
    let ultimas: string[] = []
    cargando = new Promise<void>((ok, mal) => {
      const fin = (motivo: string) => {
        if (proc === p) (proc = null), (cargando = null)
        const e = new Error(`${motivo}${ultimas.length ? `: ${ultimas.slice(-3).join(' · ')}` : ''}`.slice(0, 600))
        mal(e)
        for (const x of esperando.values()) x.mal(e)
        esperando.clear()
      }
      const alRenglon = (l: string) => {
        if (!l.startsWith('@@sloth ')) return void (l.trim() && (ultimas = [...ultimas, l.trim()].slice(-8)))
        const d = JSON.parse(l.slice(8)) as { listo?: boolean; dispositivo?: string; id?: string; ok?: boolean; segundos?: number; error?: string }
        if (d.listo) return (dispositivoUsado = d.dispositivo ?? ''), ok()
        const x = d.id ? esperando.get(d.id) : undefined
        if (!x || (!d.ok && !d.error)) return
        esperando.delete(d.id!)
        if (d.ok) x.ok(d.segundos ?? 0)
        else x.mal(new Error(d.error))
      }
      const porRenglones = (alGuno: (l: string) => void) => {
        let resto = ''
        return (trozo: Buffer) => {
          const r = (resto + trozo.toString('utf8')).split(/\r?\n/)
          resto = r.pop()!
          r.forEach(alGuno)
        }
      }
      p.stdout.on('data', porRenglones(alRenglon))
      p.stderr.on('data', porRenglones((l) => l.trim() && (ultimas = [...ultimas, l.trim()].slice(-8))))
      p.on('error', (e) => fin(`No se pudo abrir el modelo de voz (${e.message})`))
      p.on('close', (codigo) => fin(`El modelo de voz se cerró (código ${codigo})`))
    })
    return cargando
  }

  /** Espera `promesa` hasta `ms`; si no llega, cierra el proceso (está trabado) y falla con `aviso`. */
  const conTope = <T>(promesa: Promise<T>, ms: number, aviso: string) =>
    new Promise<T>((ok, mal) => {
      const t = setTimeout(() => (cerrar(), mal(new Error(aviso))), ms)
      promesa.then((v) => (clearTimeout(t), ok(v)), (e: unknown) => (clearTimeout(t), mal(e)))
    })

  /** La voz de un guion con tu voz `id`, como WAV. De una en una: el modelo es uno. */
  function generar(id: string, texto: string): Promise<{ wav: Uint8Array; segundos: number }> {
    if (porQueNo) return Promise.reject(new Error(porQueNo))
    if (!instalado()) return Promise.reject(new Error('no está instalada'))
    const referencia = grabacion(id)
    if (!existsSync(referencia)) return Promise.reject(new Error('ya no está la grabación de esa voz en esta computadora'))
    const turno = fila.then(async () => {
      generando++
      clearTimeout(reloj)
      const pedido = randomBytes(4).toString('hex')
      const salida = join(carpeta, 'locales-temp', `${pedido}.wav`)
      try {
        await conTope(arrancar(), CARGA, 'El modelo de voz tardó demasiado en cargar')
        const listo = new Promise<number>((ok, mal) => esperando.set(pedido, { ok, mal }))
        mkdirSync(dirname(salida), { recursive: true })
        proc!.stdin.write(`${JSON.stringify({ id: pedido, trozos: trozosParaVoz(texto, TROZO), referencia, salida, idioma: 'es' })}\n`)
        // En el procesador va más lento que en tiempo real: se le da de sobra, unos 2 s por letra.
        const segundos = await conTope(listo, 2 * 60_000 + texto.length * 2000, 'El modelo de voz tardó demasiado')
        return { wav: new Uint8Array(readFileSync(salida)), segundos }
      } finally {
        esperando.delete(pedido)
        rmSync(salida, { force: true })
        generando--
        if (!generando) reloj = setTimeout(cerrar, ocioso)
      }
    })
    fila = turno.catch(() => {})
    return turno
  }

  /** Lleva la grabación a WAV de 24 kHz, mono y hasta 60 s con FFmpeg. Sin FFmpeg, solo un WAV pasa tal cual. */
  async function aWav(audio: Uint8Array, destino: string) {
    const entrada = `${destino}.entrada`
    guardar(entrada, audio)
    try {
      await ejecutar('ffmpeg', ['-y', '-v', 'error', '-i', entrada, '-ac', '1', '-ar', '24000', '-t', '60', destino], carpeta)
    } catch (e) {
      const esWav = String.fromCharCode(...audio.subarray(0, 4)) === 'RIFF'
      if (!esWav) throw new Error(`No pude leer la grabación (${String(e instanceof Error ? e.message : e).split('\n')[0].slice(0, 160)}). Prueba con un WAV o un MP3.`)
      guardar(destino, audio)
    } finally {
      rmSync(entrada, { force: true })
    }
    const segundos = segundosWav(readFileSync(destino))
    if (!segundos || segundos < 3) {
      rmSync(destino, { force: true })
      throw new Error('La grabación dura menos de 3 segundos: con 10 segundos o más hablando tú sale mejor.')
    }
  }

  return {
    instalado,
    /** Lo que se ve en Opciones y en el menú «Voz». */
    estado(): EstadoVozLocal {
      const enCurso = instalacionDe(PIEZA_VOZ)
      const base = !!baseConTorch()
      const descarga = PESO.modelo + PESO.paquetes + (base ? 0 : PESO.python + (nvidia ? PESO.torchNvidia : PESO.torchCpu))
      const dispositivo = process.platform === 'darwin' ? 'apple' : dispositivoUsado === 'cuda' || (!dispositivoUsado && (nvidia || motorSloth() === 'whisper')) ? 'nvidia' : 'procesador'
      return {
        ...(porQueNo ? { noSePuede: porQueNo } : {}),
        instalado: instalado(),
        ...(enCurso.estado ? { instalando: enCurso.estado, ...(enCurso.paso ? { paso: enCurso.paso } : {}) } : {}),
        ...(enCurso.error ? { error: enCurso.error } : {}),
        descarga: Math.round(descarga * 10) / 10,
        dispositivo,
        generando: generando > 0,
        voces
      }
    },
    /** La pone en la fila de los requisitos; el avance se ve en `estado`. */
    instalar() {
      if (porQueNo) throw new Error(porQueNo)
      encolar(app, pieza)
    },
    /** Quita el modelo y su Python. Tus voces se quedan (son tuyas): salen con su respaldo hasta que lo vuelvas a instalar. */
    desinstalar() {
      if (instalacionDe(PIEZA_VOZ).estado) throw new Error('Se está instalando: espera a que termine para quitarlo.')
      if (generando) throw new Error('Está generando una voz: espera a que termine.')
      cerrar()
      rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
    },
    generar,
    /** Guarda una voz tuya de una grabación (la convierte a WAV) y devuelve su id. */
    async clonar(nombre: string, audio: Uint8Array, respaldo?: string): Promise<string> {
      const id = `${nombre.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 24) || 'voz'}-${Date.now().toString(36)}`
      mkdirSync(grabaciones, { recursive: true })
      await aWav(audio, grabacion(id))
      voces = [{ id, nombre, descripcion: 'Tu voz, en esta computadora', propia: true, ...(respaldo ? { respaldo } : {}) }, ...voces]
      guardarLista()
      return id
    },
    /** Quita una voz tuya, con su grabación. */
    borrar(id: string) {
      rmSync(grabacion(id), { force: true })
      voces = voces.filter((v) => v.id !== id)
      guardarLista()
    },
    /** Con qué voz sale `id` si Chatterbox no está o falla (la que tenías elegida antes de esta). */
    ponerRespaldo(id: string, respaldo: string) {
      if (respaldo.startsWith('local:')) return
      voces = voces.map((v) => (v.id === id ? { ...v, respaldo } : v))
      guardarLista()
    },
    respaldo: (id: string) => voces.find((v) => v.id === id)?.respaldo,
    nombre: (id: string) => voces.find((v) => v.id === id)?.nombre,
    /** Por qué no se puede reiniciar: cortaría una voz a medias. */
    ocupado: () => (generando ? 'Sloth está generando una voz en tu computadora. Espera a que termine.' : null),
    cerrar
  }
}

/** El proceso que genera, con el Python del entorno y sin ventana. */
function lanzarPython(python: string, procesos: string, env: NodeJS.ProcessEnv): ChildProcessWithoutNullStreams {
  return spawn(python, [...BANDERAS, 'voz_local.py', 'servir'], { cwd: procesos, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
}
