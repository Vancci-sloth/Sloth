import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { closeSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { aguantaCuda, bajar, carpetaPython, descargaDanada, elegirPython, ffmpegDeBtbN, motorDe, moverPython, noAbre, pasoDePip, ponerPrograma, sinRueda } from './requisitos.ts'

function carpetas() {
  const raiz = mkdtempSync(join(tmpdir(), 'sloth-mover-'))
  const de = join(raiz, 'bajando', 'python')
  mkdirSync(join(de, 'Lib'), { recursive: true })
  writeFileSync(join(de, 'python.exe'), 'exe')
  writeFileSync(join(de, 'Lib', 'os.py'), 'os')
  return { raiz, de, a: join(raiz, 'listo', 'python') }
}

test('mueve el Python y quita uno a medias que hubiera en el destino', async (t) => {
  const { raiz, de, a } = carpetas()
  t.after(() => rmSync(raiz, { recursive: true, force: true }))
  mkdirSync(a, { recursive: true })
  writeFileSync(join(a, 'viejo.txt'), 'sin python.exe')
  await moverPython(de, a, 1)
  assert.equal(readFileSync(join(a, 'python.exe'), 'utf8'), 'exe')
  assert.ok(existsSync(join(a, 'Lib', 'os.py')))
  assert.ok(!existsSync(join(a, 'viejo.txt')))
})

test('con un archivo abierto (el antivirus), lo copia en vez de moverlo', { skip: process.platform !== 'win32' }, async (t) => {
  const { raiz, de, a } = carpetas()
  const abierto = openSync(join(de, 'Lib', 'os.py'), 'r')
  t.after(() => (closeSync(abierto), rmSync(raiz, { recursive: true, force: true })))
  await moverPython(de, a, 1)
  assert.equal(readFileSync(join(a, 'python.exe'), 'utf8'), 'exe')
  assert.equal(readFileSync(join(a, 'Lib', 'os.py'), 'utf8'), 'os')
})

test('dice en qué va pip: qué baja y cuánto pesa, y los modelos', () => {
  assert.equal(pasoDePip('Downloading https://download.pytorch.org/whl/cu128/torch-2.8.0%2Bcu128-cp312-cp312-win_amd64.whl (3466.1 MB)'), 'Bajando torch (3,5 GB)')
  assert.equal(pasoDePip('  Downloading nvidia_cudnn_cu12-9.10.2.21-py3-none-manylinux_2_27_x86_64.whl (706.8 MB)'), 'Bajando nvidia_cudnn_cu12 (706,8 MB)')
  assert.equal(pasoDePip('Installing collected packages: torch, whisperx'), 'Instalando los paquetes')
  assert.equal(pasoDePip('Bajando large-v3'), 'Bajando el modelo large-v3')
  assert.equal(pasoDePip('Requirement already satisfied: numpy in c:\python'), undefined)
})

test('reconoce una descarga dañada de pip, aunque el error venga recortado', () => {
  assert.ok(descargaDanada('ERROR: THESE PACKAGES DO NOT MATCH THE HASHES FROM THE REQUIREMENTS FILE. If you have updated'))
  assert.ok(descargaDanada('    unknown package:\n        Expected sha256 0ad925202387f4e7314302a1b4f8860fa824357f9b1466d7992bf276370ebcbf\n             Got        06759c3286f1'))
  assert.ok(!descargaDanada('ERROR: Could not install packages due to an OSError: [Errno 28] No space left on device'))
})

test('pasa al Python de Sloth si no hay rueda para el tuyo, no por cualquier fallo de pip', () => {
  assert.ok(sinRueda('ERROR: Could not find a version that satisfies the requirement onnxruntime (from versions: none)'))
  assert.ok(sinRueda('ERROR: No matching distribution found for onnxruntime'))
  assert.ok(sinRueda('ERROR: ResolutionImpossible: for help visit https://pip.pypa.io/en/latest/topics/dependency-resolution/')) // el de Python 3.15
  assert.ok(!sinRueda('ERROR: Could not install packages due to an OSError: [Errno 28] No space left on device'))
  assert.ok(!sinRueda('WARNING: Retrying after connection broken by NewConnectionError'))
})

test('el torch de CUDA solo con una NVIDIA, un controlador y una memoria que lo aguantan', () => {
  assert.ok(aguantaCuda('8.6, 581.57, 6144'))
  assert.ok(aguantaCuda('6.1, 560.94, 4096\n7.5, 528.33, 4096')) // dos tarjetas: basta una
  assert.ok(!aguantaCuda('6.1, 581.57, 8192')) // una Pascal: el cu128 ya no la usa
  assert.ok(!aguantaCuda('8.6, 528.24, 6144'))
  assert.ok(!aguantaCuda('7.5, 581.57, 2048')) // una MX450 de 2 GB: Whisper no cabe, va Parakeet
  assert.ok(!aguantaCuda('Field "compute_cap" is not a valid field to query.'))
  assert.ok(!aguantaCuda(''))
})

test('el motor de la voz sale de la carpeta del Python de Sloth', () => {
  assert.equal(motorDe('3.12.15-cu128-sloth'), 'whisper')
  assert.equal(motorDe('3.12.14-cu128-2e23ffa6'), 'whisper') // el de la app de YouTube archivada
  assert.equal(motorDe('3.12.15-cpu-sloth'), 'parakeet')
  assert.equal(motorDe('3.12.15-onnx-sloth'), 'parakeet-solo')
})

test('el Python de Sloth se repara en la carpeta que ya hay, y uno nuevo estrena la de ahora', () => {
  assert.equal(carpetaPython([], 'cpu'), '3.12.16-cpu-sloth')
  assert.equal(carpetaPython(['3.12.15-cpu-sloth', '3.12.14-cu128-2e23ffa6'], 'cpu'), '3.12.15-cpu-sloth')
  // La de otra variante (cambió la tarjeta) o la de la app archivada no cuentan.
  assert.equal(carpetaPython(['3.12.15-cpu-sloth', '3.12.14-cu128-2e23ffa6'], 'cu128'), '3.12.16-cu128-sloth')
  assert.equal(carpetaPython(['3.12.15-onnx-sloth', '3.12.16-onnx-sloth', '3.12.16-onnx-sloth.bajando'], 'onnx'), '3.12.16-onnx-sloth')
})

test('de varios Python de Sloth se usa el suyo y, entre iguales, el más nuevo', () => {
  const fechas: Record<string, number> = { '3.12.14-cu128-2e23ffa6': 3, '3.12.15-cpu-sloth': 1, '3.12.15-cu128-sloth': 2 }
  assert.equal(elegirPython(Object.keys(fechas), (id) => fechas[id]), '3.12.15-cu128-sloth')
  assert.equal(elegirPython(['3.12.14-cu128-2e23ffa6'], () => 0), '3.12.14-cu128-2e23ffa6')
  assert.equal(elegirPython([], () => 0), undefined)
})

test('de BtbN se baja la rama estable más nueva que tenga hoy, y si no hay ninguna, la de master', () => {
  // Lo que tenía el 5 de diciembre de 2026: quitó la 9.0 al salir la 9.1, y la descarga con el nombre fijo dio 404.
  const hoy = ['8.1', '9.1'].flatMap((v) => ['linux64', 'linuxarm64'].flatMap((s) => [`ffmpeg-n${v}-latest-${s}-gpl-${v}.tar.xz`, `ffmpeg-n${v}-latest-${s}-gpl-shared-${v}.tar.xz`, `ffmpeg-n${v}-latest-${s}-lgpl-${v}.tar.xz`]))
  hoy.push('ffmpeg-n9.1-latest-winarm64-gpl-9.1.zip', 'ffmpeg-n9.1-latest-win64-gpl-9.1.zip', 'ffmpeg-master-latest-linux64-gpl.tar.xz', 'checksums.sha256')
  assert.equal(ffmpegDeBtbN(hoy, 'linux64'), 'ffmpeg-n9.1-latest-linux64-gpl-9.1.tar.xz')
  assert.equal(ffmpegDeBtbN(hoy, 'linuxarm64'), 'ffmpeg-n9.1-latest-linuxarm64-gpl-9.1.tar.xz')
  assert.equal(ffmpegDeBtbN(hoy, 'winarm64'), 'ffmpeg-n9.1-latest-winarm64-gpl-9.1.zip')
  // La 10.0 es más nueva que la 9.2, aunque por letras vaya antes.
  assert.equal(ffmpegDeBtbN(['ffmpeg-n9.2-latest-linux64-gpl-9.2.tar.xz', 'ffmpeg-n10.0-latest-linux64-gpl-10.0.tar.xz'], 'linux64'), 'ffmpeg-n10.0-latest-linux64-gpl-10.0.tar.xz')
  // Sin lista (GitHub no contestó) o sin ramas: el de master, que siempre está.
  assert.equal(ffmpegDeBtbN([], 'linux64'), 'ffmpeg-master-latest-linux64-gpl.tar.xz')
  assert.equal(ffmpegDeBtbN(['checksums.sha256'], 'winarm64'), 'ffmpeg-master-latest-winarm64-gpl.zip')
})

/** Un `fetch` de prueba: contesta desde `url` con `trozos` y, si `cierra`, acaba; si no, se queda callado. */
const respuesta = (url: string, trozos: string[], cierra = true) =>
  (async () => ({
    ok: true,
    status: 200,
    url,
    body: new ReadableStream({
      start(c) {
        for (const t of trozos) c.enqueue(new TextEncoder().encode(t))
        if (cierra) c.close()
      }
    })
  })) as unknown as typeof fetch

test('baja por https, y no si una redirección lo manda a http', async (t) => {
  const raiz = mkdtempSync(join(tmpdir(), 'sloth-bajar-'))
  t.after(() => rmSync(raiz, { recursive: true, force: true }))
  const destino = join(raiz, 'x.zip')
  await bajar('https://github.com/a/b.zip', destino, { pedir: respuesta('https://objects.githubusercontent.com/b.zip', ['ho', 'la']) })
  assert.equal(readFileSync(destino, 'utf8'), 'hola')
  await assert.rejects(bajar('https://github.com/a/b.zip', destino, { pedir: respuesta('http://espejo.example/b.zip', ['malo']) }), /sin cifrar/)
})

test('una descarga que se queda parada falla diciéndolo; una lenta que sigue llegando, no', async (t) => {
  const raiz = mkdtempSync(join(tmpdir(), 'sloth-bajar-'))
  t.after(() => rmSync(raiz, { recursive: true, force: true }))
  await assert.rejects(bajar('https://github.com/a/b.zip', join(raiz, 'x'), { quieto: 50, pedir: respuesta('https://github.com/a/b.zip', ['a'], false) }), /se quedó parada/)
  // Tarda más que `quieto` en total, pero nunca pasa tanto sin recibir nada.
  const lenta = (async () => ({
    ok: true,
    status: 200,
    url: 'https://github.com/a/b.zip',
    body: new ReadableStream({
      async start(c) {
        for (let i = 0; i < 6; i++) {
          await new Promise((r) => setTimeout(r, 30))
          c.enqueue(new TextEncoder().encode('x'))
        }
        c.close()
      }
    })
  })) as unknown as typeof fetch
  await bajar('https://github.com/a/b.zip', join(raiz, 'y'), { quieto: 100, pedir: lenta })
  assert.equal(readFileSync(join(raiz, 'y'), 'utf8'), 'xxxxxx')
})

test('cambia el FFmpeg aunque el viejo esté corriendo (Windows no deja sobrescribirlo)', { skip: process.platform !== 'win32' }, async (t) => {
  const raiz = mkdtempSync(join(tmpdir(), 'sloth-poner-'))
  // Un programa pequeño del sistema hace de FFmpeg viejo, y corre mientras se pone el nuevo.
  const viejo = join(raiz, 'ffmpeg.exe')
  copyFileSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'ping.exe'), viejo)
  const corriendo = spawn(viejo, ['-n', '30', '127.0.0.1'], { windowsHide: true, stdio: 'ignore' })
  await new Promise((r) => corriendo.once('spawn', r))
  t.after(async () => {
    const salio = new Promise((r) => corriendo.once('exit', r))
    corriendo.kill()
    await salio
    rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  })
  const nuevo = join(raiz, 'nuevo.exe')
  writeFileSync(nuevo, 'nuevo')
  await ponerPrograma(nuevo, viejo)
  assert.equal(readFileSync(viejo, 'utf8'), 'nuevo')
  assert.ok(!existsSync(`${viejo}.nuevo`))
})

test('un FFprobe que Windows no deja abrir lo dice, y manda a ver qué lo bloqueó', () => {
  const bloqueo = noAbre('ffprobe', new Error('spawn UNKNOWN\n    at ChildProcess.spawn'), true)
  assert.match(bloqueo, /^FFprobe se bajó pero Windows no lo deja abrir \(spawn UNKNOWN\)\./)
  assert.match(bloqueo, /Control inteligente de aplicaciones/)
  assert.equal(noAbre('ffmpeg', new Error('Permission denied'), false), 'FFmpeg se bajó pero no abre: Permission denied')
})
