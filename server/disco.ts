import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, renameSync, rmSync, type Stats, statSync, writeFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, join, parse } from 'node:path'
import { promisify } from 'node:util'

/**
 * La carpeta con sus nombres largos, para vigilarla con `fs.watch` y `recursive`. Con un nombre corto de Windows
 * («C:\Users\RUNNER~1\AppData\…», como llega `%TEMP%` en muchas máquinas), libuv aborta el proceso entero al primer
 * cambio («Assertion failed: !_wcsnicmp(filename, dir, dirlen)», fs-event.c), sin un error que atrapar. Así fallaba
 * `modelos3d.test.ts` en Windows en GitHub, y así se habría caído Sloth con una carpeta que le llegara en esa forma.
 * Si la carpeta no existe, lanza, como `watch`.
 */
export const largo = (carpeta: string): string => realpathSync.native(carpeta)

/**
 * Escribe un archivo entero de una vez: primero en un temporal y después lo cambia por el bueno. Si se corta a la mitad
 * (se apaga la computadora, se llena el disco), queda el archivo de antes, no uno a medias que ya no se puede leer.
 */
export function guardar(archivo: string, texto: string | Uint8Array) {
  const tmp = `${archivo}.tmp`
  writeFileSync(tmp, texto)
  try {
    renombrar(tmp, archivo)
  } catch {
    // Windows no deja reemplazar un archivo que otro programa tiene abierto un buen rato (un editor, otro proceso que lo
    // lee): va directo. Si tampoco se puede, el temporal no se queda y el error llega a quien guardaba.
    try {
      writeFileSync(archivo, texto)
    } finally {
      rmSync(tmp, { force: true })
    }
  }
}

/** Los errores con que Windows dice que otro programa tiene abierto el archivo: suelen pasar en un momento. */
const OCUPADO = new Set(['EPERM', 'EACCES', 'EBUSY'])
/** Lo que se espera entre un intento y el siguiente: medio segundo en total, lo que suele tardar el antivirus. */
const ESPERAS = [10, 20, 40, 80, 150, 200]
const reloj = new Int32Array(new SharedArrayBuffer(4))

/**
 * `renameSync` que reintenta si el archivo o la carpeta está ocupado. En Windows, el antivirus o el indexador abren lo
 * recién escrito (un JSON, un video recién hecho) y mientras tanto no se deja reemplazar ni mover: falla con EPERM, EBUSY o
 * EACCES, y al momento ya se puede. En Mac y Linux no pasa, y el primer error vale.
 */
export function renombrar(de: string, a: string) {
  for (let intento = 0; ; intento++) {
    try {
      return renameSync(de, a)
    } catch (error) {
      if (intento >= ESPERAS.length || process.platform !== 'win32' || !OCUPADO.has((error as NodeJS.ErrnoException).code ?? '')) throw error
      Atomics.wait(reloj, 0, 0, ESPERAS[intento])
    }
  }
}

const execFileP = promisify(execFile)

/**
 * Manda archivos a la Papelera del sistema, de donde se pueden recuperar. Devuelve los que siguen en su sitio: en uso, o
 * porque cancelaste el aviso de Windows. En Windows, las rutas van por una variable de entorno y no dentro del comando,
 * para que ninguna comilla las rompa, de cien en cien para no pasar su límite.
 */
export async function aLaPapelera(rutas: string[]): Promise<string[]> {
  if (process.platform !== 'win32') {
    await aLaPapeleraFuera(rutas)
    return rutas.filter((r) => existsSync(r))
  }
  const ps =
    "Add-Type -AssemblyName Microsoft.VisualBasic; foreach ($r in ($env:SLOTH_PAPELERA | ConvertFrom-Json)) { try { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($r, 'OnlyErrorDialogs', 'SendToRecycleBin') } catch { [Console]::Error.WriteLine($_.Exception.Message) } }; exit 0"
  for (let i = 0; i < rutas.length; i += 100) {
    const { stderr } = await execFileP('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { env: { ...process.env, SLOTH_PAPELERA: JSON.stringify(rutas.slice(i, i + 100)) } })
    if (stderr.trim()) console.error('papelera:', stderr.trim())
  }
  return rutas.filter((r) => existsSync(r))
}

/**
 * En Mac, a la Papelera con `NSFileManager`, desde el JavaScript de `osascript`. Antes iba por el Finder, que pide el
 * permiso de controlarlo: la app que se vende no lo tiene (ni lo declara), macOS lo negaba sin avisar y ningún video se
 * borraba. Devuelve por la salida las rutas que no pudo mover. En Linux, con `gio trash`, la de GNOME y casi todos los
 * escritorios. Las rutas van como argumentos.
 */
const PAPELERA_MAC = [
  "ObjC.import('Foundation')",
  'function run(rutas) {',
  '  const fm = $.NSFileManager.defaultManager',
  '  return rutas.filter((r) => !fm.trashItemAtURLResultingItemURLError($.NSURL.fileURLWithPath(r), null, null)).join("\\n")',
  '}'
].join('\n')

async function aLaPapeleraFuera(rutas: string[]) {
  const mac = process.platform === 'darwin'
  for (let i = 0; i < rutas.length; i += 100) {
    const parte = rutas.slice(i, i + 100)
    try {
      const { stdout, stderr } = mac ? await execFileP('osascript', ['-l', 'JavaScript', '-e', PAPELERA_MAC, ...parte]) : await execFileP('gio', ['trash', '--', ...parte])
      const fallo = [stderr, mac ? stdout : ''].join('\n').trim()
      if (fallo) console.error('papelera:', fallo)
    } catch (error) {
      console.error('papelera:', error instanceof Error ? error.message : error)
    }
  }
  // Lo que macOS no movió va a mano a `~/.Trash`, con la hora en el nombre para no pisar otro que se llame igual. Solo
  // sirve en el disco del usuario; lo de otro disco se queda donde está y se avisa.
  if (mac) for (const r of rutas) if (existsSync(r)) aTrash(r)
}

function aTrash(ruta: string) {
  const { name, ext } = parse(ruta)
  try {
    renameSync(ruta, join(homedir(), '.Trash', `${name} ${new Date().toTimeString().slice(0, 8).replaceAll(':', '.')}${ext}`))
  } catch (error) {
    console.error('papelera:', error instanceof Error ? error.message : error)
  }
}

/** Lo que se leyó de una versión de un video (su tamaño y su fecha): su huella y su forma (`formaDe`, en etapas.ts). */
interface Leido {
  size: number
  mtime: number
  huella?: string
  forma?: { vertical?: boolean; segundos?: number }
}
const leidos = new Map<string, Leido>()
/** Cuántos videos se recuerdan de un arranque a otro. */
const MAX_LEIDOS = 5000
let archivoLeidos = ''
let porGuardar: NodeJS.Timeout | undefined

/** Lo ya leído de esta versión de un archivo, para completarlo. Si cambió su tamaño o su fecha, empieza de cero. */
export function leidoDe(ruta: string, st: Pick<Stats, 'size' | 'mtimeMs'>): Leido {
  let l = leidos.get(ruta)
  if (!l || l.size !== st.size || l.mtime !== st.mtimeMs) leidos.set(ruta, (l = { size: st.size, mtime: st.mtimeMs }))
  return l
}

/** Se leyó algo nuevo: se guarda en unos segundos, junto con lo que falte de la misma pasada. */
export function anotarLeido() {
  if (archivoLeidos) porGuardar ??= setTimeout(() => void guardarLeidos().catch((e) => console.error('videos leídos:', e)), 5000).unref()
}

/**
 * Recuerda entre un arranque y otro lo leído de cada video, en `archivo`: sin eso, la primera vez que se abría «Mis
 * videos» se leían 2 MB de cada uno, y con cientos el servidor se quedaba segundos sin contestar. Es solo un atajo: si
 * falta o está dañado, se vuelve a leer, y nada vale sin que el tamaño y la fecha del video sean los mismos.
 */
export function recordarLeidos(archivo: string) {
  archivoLeidos = archivo
  try {
    for (const [ruta, l] of Object.entries(JSON.parse(readFileSync(archivo, 'utf8')) as Record<string, Leido>))
      if (typeof l?.size === 'number' && typeof l.mtime === 'number' && /^[0-9a-f]{64}$/.test(l.huella ?? '') && !leidos.has(ruta)) leidos.set(ruta, l)
  } catch {}
}

/** Guarda lo leído, sin los videos que ya no están ni, si son demasiados, los que se leyeron primero. */
export async function guardarLeidos() {
  clearTimeout(porGuardar)
  porGuardar = undefined
  for (const ruta of [...leidos.keys()]) if (!(await stat(ruta).catch(() => undefined))) leidos.delete(ruta)
  for (const ruta of [...leidos.keys()].slice(0, Math.max(0, leidos.size - MAX_LEIDOS))) leidos.delete(ruta)
  mkdirSync(dirname(archivoLeidos), { recursive: true })
  // Una forma que no se pudo leer no se guarda: quizá solo falló esa vez.
  guardar(archivoLeidos, JSON.stringify(Object.fromEntries([...leidos].map(([ruta, l]) => [ruta, l.forma?.vertical === undefined ? { ...l, forma: undefined } : l]))))
}

const MIB = 1024 * 1024

/**
 * Lo que identifica el contenido de un video sin leerlo entero: sha256 de su tamaño, su primer MiB y su último MiB (en un
 * MP4 ahí van el índice, que cambia con cualquier cambio de un cuadro, y el final de los datos). Se calcula una vez por
 * versión del archivo (ruta, tamaño y fecha). `''` si no existe. La usan las redes, para saber qué se hizo con cada video,
 * y la galería de cada estilo, para enseñar una vez el mismo video copiado en dos carpetas.
 */
export function huella(ruta: string): string {
  let st: Stats
  try {
    st = statSync(ruta)
  } catch {
    return ''
  }
  const { size } = st
  const leido = leidoDe(ruta, st)
  if (leido.huella) return leido.huella
  const hash = createHash('sha256').update(String(size))
  const b = Buffer.alloc(Math.min(MIB, size))
  const fd = openSync(ruta, 'r')
  try {
    hash.update(b.subarray(0, readSync(fd, b, 0, b.length, 0)))
    hash.update(b.subarray(0, readSync(fd, b, 0, b.length, Math.max(0, size - MIB))))
  } finally {
    closeSync(fd)
  }
  leido.huella = hash.digest('hex')
  anotarLeido()
  return leido.huella
}
