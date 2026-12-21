import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { guardarPexels, guardarPixabay } from './opciones.ts'

/**
 * Las fotos y los clips de stock (`skills/video-base/scripts/stock.py`) contra un Pexels y un Pixabay de mentira en
 * 127.0.0.1, con respuestas de ejemplo: sin llaves reales ni internet. Con el Python del sistema; sin él se saltan, y lo
 * de recortar un clip, también sin FFmpeg.
 */
const REPO = join(import.meta.dirname, '..')
const BASE = join(REPO, 'skills', 'video-base', 'scripts')
const python = ['python', 'python3'].find((p) => spawnSync(p, ['--version']).status === 0)
const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0
const LLAVE_PEXELS = 'pexels-de-prueba-123'
const LLAVE_PIXABAY = 'pixabay-de-prueba-456'

interface Falso {
  url: string
  pedidos: { ruta: string; auth?: string; key?: string | null }[]
  cerrar(): Promise<void>
}

/** Un Pexels y un Pixabay de mentira: dos fotos y dos clips en cada uno, y sus archivos. */
async function falso(video?: Buffer): Promise<Falso> {
  const pedidos: Falso['pedidos'] = []
  let base = ''
  const server: Server = createServer((req: IncomingMessage, res) => {
    const u = new URL(req.url ?? '/', 'http://x')
    const json = (datos: unknown, estado = 200) => (res.writeHead(estado, { 'content-type': 'application/json', 'x-ratelimit-remaining': '150' }), res.end(JSON.stringify(datos)))
    if (u.pathname.startsWith('/archivos/')) {
      res.writeHead(200)
      return res.end(u.pathname.endsWith('.mp4') ? (video ?? Buffer.from('mp4')) : Buffer.from('jpg de prueba'))
    }
    pedidos.push({ ruta: u.pathname, auth: req.headers.authorization, key: u.searchParams.get('key') })
    if (u.pathname.startsWith('/pexels')) {
      if (req.headers.authorization !== LLAVE_PEXELS) return json({ error: 'Unauthorized' }, 401)
      if (u.pathname === '/pexels/v1/search')
        return json({
          photos: [
            { id: 11, width: 3000, height: 4000, url: 'https://www.pexels.com/photo/11/', photographer: 'Ana Ruiz', photographer_url: 'https://www.pexels.com/@ana', alt: 'café', src: { original: `${base}/archivos/p11.jpg` } },
            { id: 12, width: 4000, height: 3000, url: 'https://www.pexels.com/photo/12/', photographer: 'Beto Gil', photographer_url: 'https://www.pexels.com/@beto', src: { original: `${base}/archivos/p12.jpg` } },
          ],
        })
      return json({
        videos: [
          // Corto: no alcanza para un momento de 5 s.
          { id: 21, width: 1080, height: 1920, duration: 3, url: 'https://www.pexels.com/video/21/', user: { name: 'Ana Ruiz', url: 'https://www.pexels.com/@ana' }, video_files: [{ link: `${base}/archivos/v21.mp4`, file_type: 'video/mp4', width: 1080, height: 1920 }] },
          { id: 22, width: 1080, height: 1920, duration: 12, url: 'https://www.pexels.com/video/22/', user: { name: 'Caro Paz', url: 'https://www.pexels.com/@caro' }, video_files: [
            { link: `${base}/archivos/v22-sd.mp4`, file_type: 'video/mp4', width: 540, height: 960 },
            { link: `${base}/archivos/v22-hd.mp4`, file_type: 'video/mp4', width: 1080, height: 1920 },
            { link: `${base}/archivos/v22-4k.mp4`, file_type: 'video/mp4', width: 2160, height: 3840 },
          ] },
          { id: 23, width: 1080, height: 1920, duration: 9, url: 'https://www.pexels.com/video/23/', user: { name: 'Dani Sol', url: 'https://www.pexels.com/@dani' }, video_files: [{ link: `${base}/archivos/v23.mp4`, file_type: 'video/mp4', width: 1080, height: 1920 }] },
        ],
      })
    }
    if (u.searchParams.get('key') !== LLAVE_PIXABAY) return (res.writeHead(400), res.end('[ERROR 400] Invalid or missing API key'))
    if (u.pathname === '/pixabay/')
      return json({ hits: [{ id: 31, pageURL: 'https://pixabay.com/photos/31/', user: 'eli', user_id: 9, tags: 'café', imageWidth: 1200, imageHeight: 1800, largeImageURL: `${base}/archivos/x31.jpg` }] })
    return json({ hits: [{ id: 41, pageURL: 'https://pixabay.com/videos/41/', user: 'fer', user_id: 8, duration: 20, videos: { large: { url: `${base}/archivos/x41.mp4`, width: 1920, height: 1080 } } }] })
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { url: base, pedidos, cerrar: () => new Promise((ok) => server.close(() => ok())) }
}

/** Python sin bloquear el proceso: el servidor de mentira vive en este mismo. */
function py(codigo: string, env: Record<string, string>, cwd: string): Promise<{ status: number | null; stdout: string; stderr: string }> {
  return new Promise((ok) => {
    const p = spawn(python!, ['-I', '-B', '-X', 'utf8', '-c', `import sys; sys.path.insert(0, r"${BASE}")\n${codigo}`], { cwd, env: { ...process.env, ...env } })
    let stdout = ''
    let stderr = ''
    p.stdout.on('data', (d) => (stdout += d))
    p.stderr.on('data', (d) => (stderr += d))
    p.on('close', (status) => ok({ status, stdout, stderr }))
  })
}

function entorno(f: Falso, cache: string, llaves = true) {
  return {
    SLOTH_STOCK_PEXELS: `${f.url}/pexels`,
    SLOTH_STOCK_PIXABAY: `${f.url}/pixabay`,
    SLOTH_STOCK_CACHE: cache,
    PEXELS_API_KEY: llaves ? LLAVE_PEXELS : '',
    PIXABAY_API_KEY: llaves ? LLAVE_PIXABAY : '',
  }
}

test('stock sin llave: el estilo sigue con lo suyo y lo dice una sola vez', { skip: !python }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-stock-'))
  const f = await falso()
  try {
    const r = await py(
      `
from pathlib import Path
import stock
print(stock.para_momento(Path("."), "café en la calle", 4, 1080, 1920))
print(stock.para_momento(Path("."), "un perro", 4, 1080, 1920))
`,
      entorno(f, join(dir, 'cache'), false),
      dir
    )
    assert.equal(r.status, 0, r.stderr)
    assert.equal(r.stdout.match(/sin llave de Pexels ni de Pixabay/g)?.length, 1, r.stdout)
    assert.match(r.stdout, /Opciones → Voz e imágenes → Fotos y videos de stock/)
    assert.equal(r.stdout.match(/^None$/gm)?.length, 2)
    assert.equal(f.pedidos.length, 0, 'sin llave no se le pregunta a nadie')
  } finally {
    await f.cerrar()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('stock busca por orientación y duración, guarda la búsqueda un día y no la repite', { skip: !python }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-stock-'))
  const f = await falso()
  try {
    const codigo = `
import json, stock
clips = stock.buscar("café en la calle", "clip", "vertical", 5)
fotos = stock.buscar("café", "foto", "vertical")
print(json.dumps({"clips": [c["id"] for c in clips], "fotos": [c["id"] for c in fotos], "url": clips[0]["archivos"][1]["url"]}))
`
    const r = await py(codigo, entorno(f, join(dir, 'cache')), dir)
    assert.equal(r.status, 0, r.stderr)
    const d = JSON.parse(r.stdout)
    // El de 3 s no llega a 5; el de Pixabay es horizontal. Primero Pexels, luego Pixabay.
    assert.deepEqual(d.clips, ['pexels:clip:22', 'pexels:clip:23'])
    assert.deepEqual(d.fotos, ['pexels:foto:11', 'pixabay:foto:31'])
    const antes = f.pedidos.length
    assert.equal(antes, 4, 'una búsqueda en cada API por tipo')
    assert.ok(f.pedidos.filter((p) => p.ruta.startsWith('/pexels')).every((p) => p.auth === LLAVE_PEXELS), 'Pexels lleva la llave en Authorization')
    const otra = await py(codigo, entorno(f, join(dir, 'cache')), dir)
    assert.equal(otra.status, 0, otra.stderr)
    assert.equal(f.pedidos.length, antes, 'la misma búsqueda, del día, sale de la caché')
    assert.ok(!(r.stdout + r.stderr).includes(LLAVE_PIXABAY) && !(r.stdout + r.stderr).includes(LLAVE_PEXELS))
  } finally {
    await f.cerrar()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('una llave mala se dice sin repetirla, y los créditos quedan en la carpeta del video', { skip: !python }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-stock-'))
  const f = await falso()
  try {
    const mala = await py(
      `
import stock
stock.buscar("café", "foto", None, 0, "pixabay")
`,
      { ...entorno(f, join(dir, 'cache')), PIXABAY_API_KEY: 'llave-equivocada-789' },
      dir
    )
    assert.notEqual(mala.status, 0)
    assert.match(mala.stderr, /Pixabay no aceptó tu llave: revísala en Opciones/)
    assert.ok(!mala.stderr.includes('llave-equivocada-789'), 'la llave no sale en el error')

    const video = join(dir, 'video')
    mkdirSync(video)
    const r = await py(
      `
import json, stock
from pathlib import Path
raiz = Path(r"${video}")
a = stock.traer(raiz, "café en la calle, vertical", dura=5)
b = stock.traer(raiz, "café en la calle, vertical", dura=5)
c = stock.traer(raiz, "otra calle con café, vertical", dura=5)
print(json.dumps({"a": a["credito"]["id"], "b": b["credito"]["id"], "c": c["credito"]["id"], "archivo": str(a["archivo"])}))
`,
      entorno(f, join(dir, 'cache')),
      dir
    )
    assert.equal(r.status, 0, r.stderr)
    const d = JSON.parse(r.stdout)
    assert.equal(d.a, 'pexels:clip:22')
    assert.equal(d.b, d.a, 'la misma frase da lo mismo')
    assert.equal(d.c, 'pexels:clip:23', 'otra frase no repite lo que el video ya usa')
    assert.ok(d.archivo.includes('pexels-clip-22.mp4') && existsSync(d.archivo), 'en la caché, por su id')
    assert.ok(readFileSync(d.archivo, 'utf8') === 'mp4', 'el archivo de 1080 de ancho: ni el chico ni el de 4K')
    const creditos = JSON.parse(readFileSync(join(video, 'creditos-stock.json'), 'utf8'))
    assert.deepEqual(creditos.map((c: { autor: string }) => c.autor), ['Caro Paz', 'Dani Sol'])
    assert.equal(creditos[0].licencia, 'Licencia de Pexels')
    const md = readFileSync(join(video, 'CREDITOS.md'), 'utf8')
    assert.match(md, /> Fotos y videos: Caro Paz, Dani Sol en Pexels\./)
    assert.match(md, /\| café en la calle \| clip \| \[Caro Paz\]\(https:\/\/www\.pexels\.com\/@caro\) \|/)
  } finally {
    await f.cerrar()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('stock respeta el límite de pedidos de cada API, también entre procesos', { skip: !python }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-stock-'))
  try {
    const r = await py(
      `
import json, stock
t = [1000.0]
dormido = []
def dormir(s):
    dormido.append(round(s))
    t[0] += s
for _ in range(101):
    stock.turno("pixabay", ahora=lambda: t[0], dormir=dormir)
for _ in range(200):
    stock.turno("pexels", ahora=lambda: t[0], dormir=dormir)
try:
    stock.turno("pexels", ahora=lambda: t[0], dormir=dormir)
    falla = ""
except stock.Falla as e:
    falla = str(e)
print(json.dumps({"dormido": dormido, "falla": falla}))
`,
      { SLOTH_STOCK_CACHE: join(dir, 'cache') },
      dir
    )
    assert.equal(r.status, 0, r.stderr)
    const d = JSON.parse(r.stdout)
    assert.deepEqual(d.dormido, [60], 'la búsqueda 101 de Pixabay en un minuto espera a la siguiente ventana')
    assert.match(d.falla, /límite de búsquedas de Pexels \(200 cada hora\): vuelve en \d+ min/)
    assert.ok(JSON.parse(readFileSync(join(dir, 'cache', 'limites.json'), 'utf8')).pexels.pedidos.length === 200)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('para_momento recorta el clip al largo del momento y al tamaño del video', { skip: !python || !ffmpeg }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-stock-'))
  const fuente = join(dir, 'fuente.mp4')
  spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=540x960:rate=30', '-t', '12', '-pix_fmt', 'yuv420p', fuente])
  const f = await falso(readFileSync(fuente))
  try {
    const video = join(dir, 'video')
    mkdirSync(video)
    writeFileSync(join(video, '.vacio'), '')
    const r = await py(
      `
import json, subprocess, stock
from pathlib import Path
m = stock.para_momento(Path(r"${video}"), "café en la calle", 2.5, 1080, 1920)
mide = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=width,height:format=duration", "-of", "json", str(m["archivo"])], capture_output=True, text=True).stdout
print(json.dumps({"archivo": str(m["archivo"]), "tipo": m["tipo"], "mide": json.loads(mide)}))
`,
      entorno(f, join(dir, 'cache')),
      dir
    )
    assert.equal(r.status, 0, r.stderr)
    const d = JSON.parse(r.stdout)
    assert.equal(d.tipo, 'clip')
    assert.ok(d.archivo.startsWith(join(video, 'stock')), d.archivo)
    assert.equal(d.mide.streams[0].width, 1080)
    assert.equal(d.mide.streams[0].height, 1920)
    assert.ok(Math.abs(Number(d.mide.format.duration) - 2.5) < 0.15, `dura ${d.mide.format.duration}`)
  } finally {
    await f.cerrar()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Opciones no guarda una llave de stock que la API rechaza, ni la repite en el error', async () => {
  const rechaza = (async () => new Response('[ERROR 400] Invalid or missing API key', { status: 400 })) as unknown as typeof fetch
  await assert.rejects(guardarPixabay('llave-secreta-1', rechaza), (e: Error) => /Pixabay no aceptó esa llave/.test(e.message) && !e.message.includes('llave-secreta-1'))
  const noAutoriza = (async () => new Response('{}', { status: 401 })) as unknown as typeof fetch
  await assert.rejects(guardarPexels('llave-secreta-2', noAutoriza), /Pexels no aceptó esa llave/)
  const sinRed = (async () => {
    throw new Error('sin red')
  }) as unknown as typeof fetch
  await assert.rejects(guardarPexels('llave-secreta-3', sinRed), /No contesta Pexels/)
})

const conNumpy = python && spawnSync(python, ['-I', '-c', 'import numpy, cv2']).status === 0

test('el documental: con llave, `stock` es lo que se ve; sin llave, va `ve`, y si no hay, lo dice', { skip: !conNumpy }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-stock-doc-'))
  try {
    mkdirSync(join(dir, 'work', 'tx'), { recursive: true })
    writeFileSync(join(dir, 'remotion.config.ts'), '')
    const dicho = 'Hoy tres empresas pelean por lo mismo y nadie gana nada pero yo creo que la respuesta es otra muy distinta'.split(' ')
    writeFileSync(join(dir, 'work', 'tx', 'words.json'), JSON.stringify(dicho.map((w, k) => ({ w, s: k * 0.4, e: k * 0.4 + 0.3 }))))
    const momentos = (respaldo: boolean) => ({
      sin_paginas: 'una prueba: no afirma nada de nadie',
      momentos: [
        { palabra: 'Hoy', stock: 'oficina llena de gente, clip', ...(respaldo ? { ve: 'mixkit:9024' } : {}) },
        { palabra: 'nadie gana', ve: 'negro' },
        { palabra: 'nada pero', ve: 'cara', mega: 'yo' },
        { palabra: 'la respuesta', stock: { buscar: 'calle de noche', tipo: 'gif' }, ve: 'mixkit:4939' },
      ],
    })
    const revisa = (m: unknown, llave: string) => {
      writeFileSync(join(dir, 'momentos.json'), JSON.stringify(m))
      return spawnSync(python!, ['-I', '-B', '-X', 'utf8', join(REPO, 'skills', 'video-documental', 'scripts', 'hacer.py'), '--revisa'], {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, PEXELS_API_KEY: llave, PIXABAY_API_KEY: '', SLOTH_STOCK_CACHE: join(dir, 'cache') },
      })
    }
    const sinLlave = revisa(momentos(false), '')
    assert.equal(sinLlave.status, 1)
    assert.equal(sinLlave.stdout.match(/sin llave de Pexels ni de Pixabay/g)?.length, 1, sinLlave.stdout)
    assert.match(sinLlave.stderr, /momento 1 .*pide `stock` y no hay llave de Pexels ni de Pixabay: ponle también `ve`/)
    assert.match(sinLlave.stderr, /momento 4 .*el `tipo` de `stock` es foto o clip/)

    const conLlave = revisa({ ...momentos(false), momentos: momentos(false).momentos.map((m, k) => (k === 3 ? { ...m, stock: 'calle de noche' } : m)) }, LLAVE_PEXELS)
    assert.equal(conLlave.status, 0, conLlave.stderr)
    assert.match(conLlave.stdout, /✓ momentos\.json bien: 4 momentos/)
    assert.ok(!conLlave.stdout.includes('sin llave'))

    const respaldo = revisa({ ...momentos(true), momentos: momentos(true).momentos.map((m, k) => (k === 3 ? { ...m, stock: 'calle de noche' } : m)) }, '')
    assert.equal(respaldo.status, 0, respaldo.stderr)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('el explicativo: `stock` en un momento es la foto de su tarjeta `imagen`', { skip: !python }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-stock-exp-'))
  const f = await falso()
  try {
    const hacer = join(REPO, 'skills', 'video-explicativo', 'scripts', 'hacer.py')
    const r = await py(
      `
import json, re
from pathlib import Path
fuente = Path(r"${hacer}").read_text(encoding="utf-8")
ns = {"__file__": r"${hacer}", "__name__": "hacer"}
exec(compile(re.sub(r"\\nmain\\(\\)\\s*$", "\\n", fuente), "hacer.py", "exec"), ns)
m = {"momentos": [{"palabra": "hola", "stock": "taza de café"}, {"palabra": "mundo", "stock": "perro", "tarjeta": {"tipo": "cifra"}}]}
errores = ns["poner_stock"](m)
print(json.dumps({"errores": errores, "tarjeta": m["momentos"][0].get("tarjeta")}))
`,
      entorno(f, join(dir, 'cache')),
      dir
    )
    assert.equal(r.status, 0, r.stderr)
    const d = JSON.parse(r.stdout)
    assert.equal(d.tarjeta.tipo, 'imagen')
    assert.match(d.tarjeta.src, /^img\/stock\/pexels-foto-12\.jpg$/, 'una foto horizontal, como la tarjeta')
    assert.ok(existsSync(join(dir, 'public', d.tarjeta.src)))
    assert.equal(d.errores.length, 1)
    assert.match(d.errores[0], /momento 2 .*`stock` es la foto de una tarjeta `imagen`/)
    assert.ok(existsSync(join(dir, 'CREDITOS.md')))
  } finally {
    await f.cerrar()
    rmSync(dir, { recursive: true, force: true })
  }
})
