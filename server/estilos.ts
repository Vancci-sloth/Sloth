import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { homedir } from 'node:os'
import { dirname, join, relative, sep } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { acentosBien } from '../shared/acentos.ts'
import { guiaDe } from '../shared/guia.ts'
import type { Card, GuiaEstilo, OrigenEstilo } from '../shared/types.ts'
import { VENTA } from '../shared/venta.ts'
import { guardar } from './disco.ts'
import { bytes, json as enviar } from './http.ts'
import { comprobar } from './estilos-requisitos.ts'
import { huella, nombreCopia } from './originales.ts'

/**
 * Si la card es de un estilo instalado de la comunidad (ADR 0030; `estilos-apoyo.ts` la usa y la reexporta). Vive aquí y
 * no allá porque la ventana de Electron llega a este módulo (`anteriores.ts` → `estilos-perdidos.ts`), y `estilos-apoyo.ts`
 * trae `skills.ts`, que usa `import.meta.url` al cargarse: en la ventana (CJS) no existe y la 0.5.3 tronaba al abrir.
 */
export const deLaComunidad = (c: Pick<Card, 'tuya' | 'origen'>): boolean => !!c.tuya && !!c.origen?.publicacion

/**
 * Un estilo tuyo, en un archivo para compartirlo (`.sloth-estilo`): su skill y su card, para que otra Sloth lo instale
 * entre sus estilos. Se pasa como archivo o por la comunidad, en la sección Estilos, donde solo sale lo que el creador
 * aprobó (`licencias/src/comunidad.ts`).
 *
 * El archivo es gzip de: 4 bytes con el largo del manifiesto, el manifiesto (JSON) y los archivos uno tras otro, en el
 * orden y con el tamaño que dice. Lo que entra y lo que no:
 * - Solo la carpeta de su skill: ni `video-base` ni otra skill. Sin lo que cada quien junta al usarlo (`PERSONALES`) y sin
 *   lo que se instala o se rehace (`REHECHO`), y solo archivos de los tipos de `TIPOS`: nada de programas.
 * - Solo los paquetes de npm que ya usan los estilos de Sloth (`ajenos`): un estilo no trae dependencias nuevas. Los de
 *   Python son los del estilo del que partió (`basadoEn`, que lee `server/requisitos.ts`).
 * - `sloth`: la versión donde se hizo, que es la mínima para instalarlo. `usa`: la huella de cada archivo de `video-base`
 *   que nombra. Si al instalar alguno ya no es igual, Sloth ofrece adaptarlo a tu versión con «Nuevo estilo».
 * - Su guía de uso (`guia` de su card, `shared/guia.ts`), si la tiene; la de su publicación en la comunidad manda.
 * Instalar escribe solo en `<app>/skills/<id>` y en `data/tus-cards.json`. Lo de antes, al actualizar, va a
 * `data/skills-tuyas` como al borrar un estilo, menos el de la comunidad: ese solo está aquí mientras se apoya, no deja
 * copia y no sale como archivo (`server/estilos-apoyo.ts`).
 */

export const FORMATO = 1
export const EXTENSION = '.sloth-estilo'
export const TIPO = 'application/x-sloth-estilo'

/** Lo más que pesa un paquete ya comprimido (lo mismo topa el Worker) y lo que ocupa abierto. */
export const PESO = 15 * 1024 * 1024
const ABIERTO = 60 * 1024 * 1024
const MAX_ARCHIVOS = 3000

/** Lo que junta quien usa el estilo: sus videos, su banco, sus huellas. Las poses del reel son de su persona. */
export const PERSONALES = ['huellas', 'series/banco', 'modelos']
const PERSONALES_DE: Record<string, string[]> = { 'reel-collage': ['personaje'] }
/** Lo que se instala o se rehace solo. */
const REHECHO = new Set(['node_modules', 'out', '__pycache__', '.git', '.cache', '.venv'])
const TIPOS = new Set(['md', 'txt', 'json', 'py', 'mjs', 'cjs', 'js', 'ts', 'tsx', 'jsx', 'css', 'html', 'svg', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'woff', 'woff2', 'ttf', 'otf', 'wav', 'mp3', 'm4a', 'ogg', 'glb', 'gltf', 'ps1', 'sh', 'yml', 'yaml', 'csv'])
const SIN_TIPO = new Set(['LICENSE', 'README', 'NOTICE', '.gitkeep', '.gitignore'])
const TEXTO = new Set(['md', 'txt', 'json', 'py', 'mjs', 'cjs', 'js', 'ts', 'tsx', 'jsx', 'css', 'html', 'svg', 'ps1', 'sh', 'yml', 'yaml', 'csv'])
/** Lo de la card que viaja; `cwd` no: el estilo trabaja donde todos los tuyos. */
const CAMPOS = ['title', 'description', 'icon', 'version', 'etapas', 'lote', 'editor', 'modelos', 'voz', 'clips', 'musica', 'efectos', 'guia'] as const
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/

export interface Manifiesto {
  formato: number
  id: string
  titulo: string
  /** La versión de Sloth donde se hizo. */
  sloth: string
  basadoEn?: string
  card: Partial<Card>
  /** La huella de cada archivo de video-base que nombra, como era en `sloth`. */
  usa: Record<string, string>
  archivos: { ruta: string; bytes: number }[]
}

/** Los estilos de Sloth que hay aquí: su skill y su carpeta. De ellos salen los paquetes de npm que se permiten. */
export interface DeSloth {
  skill: string
  carpeta: string
}

export class EstiloMalo extends Error {}

const extension = (ruta: string) => (/\.([a-z0-9]+)$/i.exec(ruta)?.[1] ?? '').toLowerCase()
const sirve = (ruta: string) => {
  const nombre = ruta.split('/').at(-1)!
  return SIN_TIPO.has(nombre) || TIPOS.has(extension(nombre))
}

/** Los archivos de una carpeta, con su ruta relativa (con `/`), sin lo que no viaja. También arma la copia de `server/respaldo.ts`. */
export function archivosDe(carpeta: string, fuera: string[]): string[] {
  const lista: string[] = []
  const ver = (dir: string) => {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const ruta = relative(carpeta, join(dir, d.name)).split(sep).join('/')
      if (d.isDirectory()) {
        if (!REHECHO.has(d.name) && !d.name.startsWith('_') && !fuera.some((f) => ruta === f || ruta.endsWith(`/${f}`))) ver(join(dir, d.name))
      } else if (d.isFile() && sirve(ruta)) lista.push(ruta)
    }
  }
  ver(carpeta)
  return lista.sort()
}

/**
 * El estilo de Sloth del que partió un estilo tuyo: el que dice su card y, si no lo dice (uno de antes), el que comparte
 * más archivos con él, que «Nuevo estilo» copia uno y lo cambia.
 */
export function baseDe(card: Card, carpeta: string, deSloth: DeSloth[]): string | undefined {
  if (card.basadoEn && deSloth.some((s) => s.skill === card.basadoEn)) return card.basadoEn
  const suyos = new Set(archivosDe(carpeta, []))
  let mejor: { skill: string; n: number } | undefined
  for (const s of deSloth) {
    const n = archivosDe(s.carpeta, []).filter((r) => suyos.has(r)).length
    if (n && (!mejor || n > mejor.n)) mejor = { skill: s.skill, n }
  }
  return mejor?.skill
}

/** Los paquetes de npm que piden sus `package.json` y que ningún estilo de Sloth usa. */
export function ajenos(archivos: Map<string, Buffer>, deSloth: DeSloth[]): string[] {
  const nombres = (texto: string) => {
    try {
      const p = JSON.parse(texto) as Record<string, Record<string, string> | undefined>
      return Object.keys({ ...p.dependencies, ...p.devDependencies, ...p.optionalDependencies, ...p.peerDependencies })
    } catch {
      return []
    }
  }
  const permitidos = new Set(
    deSloth.flatMap((s) => {
      const p = join(s.carpeta, 'plantilla', 'package.json')
      return existsSync(p) ? nombres(readFileSync(p, 'utf8')) : []
    })
  )
  const pide = [...archivos].filter(([r]) => r.split('/').at(-1) === 'package.json').flatMap(([, b]) => nombres(b.toString('utf8')))
  return [...new Set(pide.filter((n) => !permitidos.has(n)))].sort()
}

/** Lo que puede llevar el package.json de un estilo: lo de los de Sloth. Sin `workspaces`, `overrides` ni `bin`. */
const CAMPOS_NPM = new Set(['name', 'version', 'private', 'type', 'description', 'license', 'author', 'engines', 'scripts', 'dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies', 'allowScripts'])
const DEPENDENCIAS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
/** Un script de su package.json: remotion y sus argumentos, sin nada que la consola lea como otro comando. */
const SCRIPT_NPM = /^remotion(?: [\w./*=@,-]+)*$/
const LOCKS = ['package-lock.json', 'npm-shrinkwrap.json']
const CLAVE_LOCK = /^(?:node_modules\/(?:@[\w.-]+\/)?[\w.-]+\/)*node_modules\/((?:@[\w.-]+\/)?[\w.-]+)$/

/**
 * Lo que npm haría solo con su plantilla: `npm ci` (`video-base/scripts/espacio.py`) corre los scripts de su package.json
 * y baja lo que diga su lock, de donde diga. Nada de eso son scripts, así que no pasa por las señales de la revisión
 * (`server/estilos-requisitos.ts`): se mira aquí. `malos`: lo que no se instala ni se aprueba (un script que no es
 * remotion, una dependencia de una URL o de git, un lock que baja de otro lado). `nuevos`: paquetes del registro de npm
 * que ningún lock de Sloth trae; con ellos lo decide una persona.
 */
export function npmDe(archivos: Map<string, Buffer>, deSloth: DeSloth[]): { malos: string[]; nuevos: string[] } {
  const malos: string[] = []
  const nuevos: string[] = []
  const leer = (b: Buffer): Record<string, unknown> | undefined => {
    try {
      const j = JSON.parse(b.toString('utf8')) as unknown
      return j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, unknown>) : undefined
    } catch {
      return undefined
    }
  }
  const conocidos = new Set(
    deSloth.flatMap((s) => {
      const p = join(s.carpeta, 'plantilla', 'package-lock.json')
      const lock = existsSync(p) ? leer(readFileSync(p)) : undefined
      return Object.keys((lock?.packages as Record<string, unknown> | undefined) ?? {}).flatMap((k) => CLAVE_LOCK.exec(k)?.[1] ?? [])
    })
  )
  for (const [ruta, datos] of archivos) {
    const nombre = ruta.split('/').at(-1)!
    if (nombre === 'package.json') {
      const p = leer(datos)
      if (!p) {
        malos.push(`${ruta} no se entiende`)
        continue
      }
      for (const k of Object.keys(p)) if (!CAMPOS_NPM.has(k)) malos.push(`${ruta} lleva «${k}»`)
      const scripts = p.scripts ?? {}
      if (typeof scripts !== 'object') malos.push(`${ruta}: sus scripts no son una lista`)
      else for (const [k, v] of Object.entries(scripts)) if (typeof v !== 'string' || !SCRIPT_NPM.test(v) || /executable/i.test(v)) malos.push(`${ruta}: el script «${k}» no es solo remotion`)
      for (const campo of DEPENDENCIAS) {
        const deps = p[campo] ?? {}
        if (typeof deps !== 'object') malos.push(`${ruta}: «${campo}» no es una lista`)
        else for (const [n, v] of Object.entries(deps)) if (typeof v !== 'string' || /[:/\\#]/.test(v)) malos.push(`${ruta}: «${n}» no sale del registro de npm (${String(v).slice(0, 60)})`)
      }
    } else if (LOCKS.includes(nombre)) {
      const paquetes = leer(datos)?.packages
      if (!paquetes || typeof paquetes !== 'object') {
        malos.push(`${ruta} no es un lock de npm 7 o más nuevo`)
        continue
      }
      for (const [clave, v] of Object.entries(paquetes as Record<string, Record<string, unknown>>)) {
        if (clave === '') continue
        const n = CLAVE_LOCK.exec(clave)?.[1]
        const resuelto = typeof v?.resolved === 'string' ? v.resolved : ''
        if (!n || clave.split('/').includes('..') || v?.link || (v?.name !== undefined && v.name !== n)) malos.push(`${ruta}: «${clave.slice(0, 80)}» no es un paquete de npm`)
        else if (!resuelto.startsWith(`https://registry.npmjs.org/${n}/-/`) || resuelto.includes('..') || !resuelto.endsWith('.tgz')) malos.push(`${ruta}: «${n}» se bajaría de ${resuelto.slice(0, 80) || 'otro lado'}, no del registro de npm`)
        else if (!conocidos.has(n)) nuevos.push(`${ruta}: npm bajaría «${n}», que ningún estilo de Sloth usa${v.hasInstallScript ? ' y corre un script al instalarse' : ''}`)
      }
    }
  }
  return { malos, nuevos: [...new Set(nuevos)] }
}

const npmMalo = (malos: string[]) => `Lo que npm haría con su plantilla no es de un estilo: ${malos.slice(0, 5).join('; ')}${malos.length > 5 ? '…' : ''}. Un estilo solo corre remotion y usa los paquetes de npm de Sloth.`

/** Los archivos de video-base que nombra el estilo y que existen en `base`, con su huella. */
function usaDe(archivos: Map<string, Buffer>, base: string): Record<string, string> {
  const usa: Record<string, string> = {}
  for (const [ruta, datos] of archivos) {
    if (!TEXTO.has(extension(ruta))) continue
    for (const m of datos.toString('utf8').matchAll(/video-base\/([\w.\/-]+\.[a-z0-9]+)/gi)) {
      const archivo = m[1]
      const donde = join(base, ...archivo.split('/'))
      if (!usa[archivo] && !archivo.includes('..') && existsSync(donde) && statSync(donde).isFile()) usa[archivo] = huella(donde)
    }
  }
  return Object.fromEntries(Object.entries(usa).sort(([a], [b]) => a.localeCompare(b)))
}

/**
 * Lo que viaja de la card, sin lo de esta computadora. Lo que se lee de ella (su título, qué hace, los nombres de sus
 * etapas, su guía) va con sus acentos bien aunque su autor la tenga con ellos rotos (`shared/acentos.ts`): así sale del
 * paquete, y así queda al instalar o revisar uno que ya venía mal.
 */
function cardLimpia(card: Partial<Card>): Partial<Card> {
  const limpia: Record<string, unknown> = {}
  for (const k of CAMPOS) if (card[k] !== undefined) limpia[k] = card[k]
  if (typeof limpia.title !== 'string' || !limpia.title.trim()) throw new EstiloMalo('El estilo no tiene título.')
  limpia.title = acentosBien(String(limpia.title)).slice(0, 80)
  limpia.description = acentosBien(String(limpia.description ?? '')).slice(0, 400)
  // Su guía de uso, limpia; una que no dice nada no viaja.
  const guia = guiaDe(limpia.guia)
  if (guia) limpia.guia = guia
  else delete limpia.guia
  if (limpia.etapas !== undefined && !Array.isArray(limpia.etapas)) throw new EstiloMalo('Las etapas del estilo no son una lista.')
  // En una copia: la card de su autor no se toca.
  if (limpia.etapas) limpia.etapas = (limpia.etapas as Record<string, unknown>[]).map((e) => (e && typeof e.nombre === 'string' ? { ...e, nombre: acentosBien(e.nombre) } : e))
  // Lo que `listo` y `muestra` buscan, y lo que el editor lee (son globs: `server/etapas.ts`), es dentro de la carpeta del video.
  const fuera = (v: unknown) => typeof v === 'string' && (v.includes('..') || /^!?([a-z]:|[\\/])/i.test(v))
  for (const e of (limpia.etapas ?? []) as Record<string, unknown>[]) {
    for (const k of ['listo', 'muestra']) if (fuera(e?.[k])) throw new EstiloMalo('Una etapa del estilo busca fuera de su carpeta.')
  }
  const ed = limpia.editor as Record<string, unknown> | undefined
  if (ed !== undefined && (!ed || typeof ed !== 'object')) throw new EstiloMalo('El editor del estilo no es válido.')
  if (ed && [ed.guion, ed.linea, ed.video, ed.cuadros, ed.vivo, ...(Array.isArray(ed.entradas) ? ed.entradas : [ed.entradas])].some(fuera)) throw new EstiloMalo('El editor del estilo lee fuera de su carpeta.')
  return limpia as Partial<Card>
}

/**
 * Empaqueta un estilo tuyo. `carpeta` es su skill; `base`, la carpeta de video-base. `avisos`: lo que no cumple de lo que
 * necesita todo estilo (`comprobar`, `server/estilos-requisitos.ts`). No impide compartirlo: se le enseña a su autor
 * antes de mandarlo, para que no espere una revisión que ya se sabe cómo acaba.
 */
export function empaquetar(o: { card: Card; carpeta: string; sloth: string; base: string; deSloth: DeSloth[] }): { paquete: Buffer; manifiesto: Manifiesto; avisos: string[] } {
  const { card } = o
  if (!card.tuya || !card.skill) throw new EstiloMalo('Solo se comparten los estilos tuyos.')
  if (!existsSync(join(o.carpeta, 'SKILL.md'))) throw new EstiloMalo(`La skill de «${card.title}» no tiene SKILL.md.`)
  const basadoEn = baseDe(card, o.carpeta, o.deSloth)
  const rutas = archivosDe(o.carpeta, [...PERSONALES, ...(basadoEn ? (PERSONALES_DE[basadoEn] ?? []) : [])])
  if (rutas.length > MAX_ARCHIVOS) throw new EstiloMalo(`Tiene ${rutas.length} archivos; un estilo lleva hasta ${MAX_ARCHIVOS}.`)
  const archivos = new Map(rutas.map((r) => [r, readFileSync(join(o.carpeta, ...r.split('/')))]))
  const npm = ajenos(archivos, o.deSloth)
  if (npm.length) throw new EstiloMalo(`Usa paquetes de npm que Sloth no trae (${npm.join(', ')}). Un estilo compartido solo usa lo que ya usan los de Sloth.`)
  const { malos } = npmDe(archivos, o.deSloth)
  if (malos.length) throw new EstiloMalo(npmMalo(malos))
  const limpia = cardLimpia(card)
  const manifiesto: Manifiesto = {
    formato: FORMATO,
    id: card.skill,
    titulo: limpia.title!,
    sloth: o.sloth,
    ...(basadoEn ? { basadoEn } : {}),
    card: limpia,
    usa: usaDe(archivos, o.base),
    archivos: rutas.map((ruta) => ({ ruta, bytes: archivos.get(ruta)!.length }))
  }
  const cabeza = Buffer.from(JSON.stringify(manifiesto), 'utf8')
  const largo = Buffer.alloc(4)
  largo.writeUInt32BE(cabeza.length)
  const paquete = gzipSync(Buffer.concat([largo, cabeza, ...rutas.map((r) => archivos.get(r)!)]), { level: 9 })
  if (paquete.length > PESO) throw new EstiloMalo(`Pesa ${mb(paquete.length)}; un estilo pesa hasta ${mb(PESO)}. Quita de su carpeta lo que no haga falta (videos de ejemplo, imágenes grandes).`)
  return { paquete, manifiesto, avisos: comprobar({ id: card.skill, card: manifiesto.card, basadoEn, archivos, base: o.base, deSloth: o.deSloth }).fallas.map((f) => f.texto) }
}

const mb = (b: number) => `${(b / 1024 ** 2).toFixed(1)} MB`

/** Abre un paquete y comprueba que es un estilo y que no escribe fuera de su carpeta. */
export function leerPaquete(paquete: Buffer): { manifiesto: Manifiesto; archivos: Map<string, Buffer> } {
  if (paquete.length > PESO) throw new EstiloMalo(`Pesa más de ${mb(PESO)}: no es un estilo de Sloth.`)
  let todo: Buffer
  try {
    todo = gunzipSync(paquete, { maxOutputLength: ABIERTO })
  } catch {
    throw new EstiloMalo('Ese archivo no es un estilo de Sloth, o está dañado.')
  }
  const largo = todo.length >= 4 ? todo.readUInt32BE(0) : 0
  let m: Manifiesto
  try {
    m = JSON.parse(todo.subarray(4, 4 + largo).toString('utf8'))
  } catch {
    throw new EstiloMalo('Ese archivo no es un estilo de Sloth, o está dañado.')
  }
  if (typeof m?.formato !== 'number') throw new EstiloMalo('Ese archivo no es un estilo de Sloth.')
  if (m.formato > FORMATO) throw new EstiloMalo('Ese estilo es de una Sloth más nueva: actualiza la tuya para instalarlo.')
  if (typeof m.id !== 'string' || !ID.test(m.id) || m.id.length > 60) throw new EstiloMalo('El nombre del estilo no es válido.')
  if (typeof m.sloth !== 'string' || !/^\d+\.\d+\.\d+$/.test(m.sloth)) throw new EstiloMalo('El estilo no dice de qué versión de Sloth es.')
  if (!Array.isArray(m.archivos) || m.archivos.length > MAX_ARCHIVOS) throw new EstiloMalo('La lista de archivos del estilo no es válida.')
  const archivos = new Map<string, Buffer>()
  let desde = 4 + largo
  for (const a of m.archivos) {
    const ruta = String(a?.ruta ?? '')
    const partes = ruta.split('/')
    // Con punto o espacio al final, Windows recorta el nombre al abrirlo («.. » acaba en «..»): no entra.
    if (!ruta || ruta.includes('\\') || ruta.includes(':') || partes.some((p) => !p || p === '.' || p === '..' || /[. ]$/.test(p)) || !sirve(ruta))
      throw new EstiloMalo(`El estilo trae un archivo que no se instala: ${ruta.slice(0, 120)}`)
    if (!Number.isInteger(a.bytes) || a.bytes < 0 || desde + a.bytes > todo.length) throw new EstiloMalo('El estilo está dañado: faltan archivos.')
    archivos.set(ruta, todo.subarray(desde, desde + a.bytes))
    desde += a.bytes
  }
  if (!archivos.has('SKILL.md')) throw new EstiloMalo('El estilo no trae su SKILL.md.')
  m.card = cardLimpia(m.card ?? {})
  m.titulo = m.card.title!
  if (typeof m.usa !== 'object' || !m.usa) m.usa = {}
  if (m.basadoEn !== undefined && (typeof m.basadoEn !== 'string' || !ID.test(m.basadoEn))) delete m.basadoEn
  return { manifiesto: m, archivos }
}

/** -1, 0 o 1, como `a` frente a `b` (versiones x.y.z). */
export function compararVersion(a: string, b: string): number {
  const x = a.split('.').map(Number)
  const y = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0) ? -1 : 1
  return 0
}

/** Los archivos de video-base que el estilo usa y que en esta Sloth ya no son como cuando se hizo (o ya no están). */
export function cambiadosDesde(m: Manifiesto, base: string): string[] {
  return Object.entries(m.usa)
    .filter(([archivo, h]) => {
      const donde = join(base, ...archivo.split('/'))
      return archivo.includes('..') || !existsSync(donde) || huella(donde) !== h
    })
    .map(([archivo]) => archivo)
}

export interface Instalado {
  id: string
  titulo: string
  /** Si ya lo tenías y se puso al día. */
  actualizado: boolean
  /** Lo de video-base que cambió desde la Sloth donde se hizo: si hay algo, conviene adaptarlo. */
  adaptar: string[]
  sloth: string
}

/**
 * Instala un paquete entre tus estilos. Uno que ya tienes con el mismo nombre se pone al día si vino de lo mismo (la misma
 * publicación, o los dos de un archivo); si es tuyo o de otro, no se toca.
 */
export function instalar(o: {
  paquete: Buffer
  app: string
  tusCards: string
  cards: Card[]
  sloth: string
  base: string
  deSloth: DeSloth[]
  origen?: Omit<OrigenEstilo, 'sloth'>
  /** La guía de uso de su publicación en la comunidad: es la que su autor revisó al compartirlo. */
  guia?: GuiaEstilo
  /** Esta Sloth va por delante de toda versión publicada (el repo): no se frena el que viene de una más nueva. */
  alDia?: boolean
}): Instalado {
  const { manifiesto: m, archivos } = leerPaquete(o.paquete)
  if (!o.alDia && compararVersion(o.sloth, m.sloth) < 0) throw new EstiloMalo(`Este estilo se hizo con Sloth ${m.sloth} y tienes la ${o.sloth}: actualiza Sloth para instalarlo.`)
  const npm = ajenos(archivos, o.deSloth)
  if (npm.length) throw new EstiloMalo(`Usa paquetes de npm que Sloth no trae (${npm.join(', ')}). No se instala.`)
  const { malos } = npmDe(archivos, o.deSloth)
  if (malos.length) throw new EstiloMalo(`${npmMalo(malos)} No se instala.`)
  const ya =o.cards.find((c) => c.id === m.id || c.skill === m.id)
  const mismo = !!ya?.tuya && !!ya.origen && ya.skill === m.id && (ya.origen.publicacion ?? '') === (o.origen?.publicacion ?? '')
  if (ya && !mismo) throw new EstiloMalo(ya.tuya ? `Ya tienes un estilo «${ya.title}» con el nombre ${m.id}. Bórralo o cámbiale el nombre para instalar este.` : `${m.id} es un estilo de Sloth.`)
  const skills = join(o.app, 'skills')
  const destino = join(skills, m.id)
  if (!mismo && existsSync(destino)) throw new EstiloMalo(`Ya hay una skill ${m.id} en tu Sloth. Bórrala o cámbiale el nombre para instalar este.`)

  // Se escribe aparte y entra de una vez: un estilo a medias no se ve nunca.
  const nuevo = join(skills, `.instalando-${m.id}`)
  // El de la comunidad no deja copia: solo está aquí mientras se apoya (`server/estilos-apoyo.ts`).
  const viejo = join(skills, `.viejo-${m.id}`)
  rmSync(nuevo, { recursive: true, force: true })
  try {
    for (const [ruta, datos] of archivos) {
      const a = join(nuevo, ...ruta.split('/'))
      mkdirSync(dirname(a), { recursive: true })
      writeFileSync(a, datos)
    }
    if (mismo && existsSync(destino)) {
      if (o.origen?.publicacion) {
        rmSync(viejo, { recursive: true, force: true })
        renameSync(destino, viejo)
      } else {
        const copia = join(o.app, 'data', 'skills-tuyas', nombreCopia(`antes de actualizar ${m.id}`))
        mkdirSync(copia, { recursive: true })
        renameSync(destino, join(copia, m.id))
      }
    }
    renameSync(nuevo, destino)
    try {
      rmSync(viejo, { recursive: true, force: true })
    } catch { /* Lo que quede lo borra `borrarSkill`. */ }
  } catch (error) {
    rmSync(nuevo, { recursive: true, force: true })
    // Si el nuevo no entró, se queda el de antes.
    if (existsSync(viejo) && !existsSync(destino)) renameSync(viejo, destino)
    if (error instanceof EstiloMalo) throw error
    throw new EstiloMalo(`No se pudo instalar: ${error instanceof Error ? error.message : error}. Si algo tiene abierto un archivo del estilo, ciérralo y vuelve a intentarlo.`)
  }

  const card = { ...m.card, id: m.id, skill: m.id, ...(m.basadoEn ? { basadoEn: m.basadoEn } : {}), ...(o.guia ? { guia: o.guia } : {}), origen: { ...o.origen, sloth: m.sloth } } as Partial<Card>
  const lista = existsSync(o.tusCards) ? (JSON.parse(readFileSync(o.tusCards, 'utf8')) as Partial<Card>[]) : []
  const i = lista.findIndex((c) => c.id === m.id)
  if (i >= 0) lista[i] = card
  else lista.push(card)
  mkdirSync(dirname(o.tusCards), { recursive: true })
  guardar(o.tusCards, JSON.stringify(lista, null, 2) + '\n')
  return { id: m.id, titulo: m.titulo, actualizado: mismo, adaptar: cambiadosDesde(m, o.base), sloth: m.sloth }
}

/**
 * Lo de esta computadora: tus estilos, guardar uno como archivo, instalar el que llega y abrir uno para revisarlo.
 * - `GET /api/estilos`: tus estilos, con de dónde vino cada uno (`origen`).
 * - `POST /api/estilos/<card>/archivo`: lo guarda en Descargas como `<id>.sloth-estilo`. Da `{ruta}`.
 * - `POST /api/estilos/importar`, con el archivo de cuerpo: lo instala (`Instalado`).
 * Lo de la comunidad (subirlo, instalarlo de una publicación) está en `server/comunidad.ts`, que usa este; que el Claude
 * del creador lo lea antes de aprobarlo, en `server/estilos-revision.ts` (`abrir`).
 */
export function estilos(app: string, cards: () => Card[]) {
  const tusCards = join(app, 'data', 'tus-cards.json')
  const sloth = (JSON.parse(readFileSync(join(app, 'package.json'), 'utf8')) as { version: string }).version
  // En el repo, package.json se queda en la versión de antes (la sube `scripts/version-venta.mjs` al compilar), pero su
  // código va por delante de toda versión publicada: el creador instala y revisa los estilos que se hicieron con ellas.
  const alDia = !VENTA
  const skills = join(app, 'skills')
  const base = () => join(skills, 'video-base')
  const deSloth = (): DeSloth[] =>
    cards()
      .filter((c) => !c.tuya && c.skill && c.etapas?.length && existsSync(join(skills, c.skill)))
      .map((c) => ({ skill: c.skill!, carpeta: join(skills, c.skill!) }))

  function empaquetarCard(id: string) {
    const card = cards().find((c) => c.id === id)
    if (!card) throw new EstiloMalo('Ese estilo ya no está.')
    return empaquetar({ card, carpeta: join(skills, card.skill ?? id), sloth, base: base(), deSloth: deSloth() })
  }

  const instalarPaquete = (paquete: Buffer, origen?: Omit<OrigenEstilo, 'sloth'>, guia?: GuiaEstilo) =>
    instalar({ paquete, app, tusCards, cards: cards(), sloth, alDia, base: base(), deSloth: deSloth(), origen, guia })

  async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const ruta = url.pathname
    if (ruta !== '/api/estilos' && !ruta.startsWith('/api/estilos/')) return false
    const metodo = req.method ?? 'GET'
    try {
      if (ruta === '/api/estilos' && metodo === 'GET') {
        return enviar(res, 200, cards().filter((c) => c.tuya).map((c) => ({ id: c.id, title: c.title, description: c.description, icon: c.icon, ...(c.origen ? { origen: c.origen } : {}), ...(c.guia ? { guia: c.guia } : {}) })))
      }
      const archivo = /^\/api\/estilos\/([\w-]+)\/archivo$/.exec(ruta)
      if (archivo && metodo === 'POST') {
        const card = cards().find((c) => c.id === archivo[1])
        if (card && deLaComunidad(card)) throw new EstiloMalo(`«${card.title}» es de la comunidad: no sale como archivo. Quien lo quiera lo instala desde la tienda, apoyando a Sloth.`)
        const { paquete, manifiesto } = empaquetarCard(archivo[1])
        const carpeta = join(homedir(), 'Downloads')
        mkdirSync(carpeta, { recursive: true })
        const destino = join(carpeta, `${manifiesto.id}${EXTENSION}`)
        writeFileSync(destino, paquete)
        return enviar(res, 200, { ruta: destino })
      }
      if (ruta === '/api/estilos/importar' && metodo === 'POST') return enviar(res, 200, instalarPaquete(await bytes(req)))
      return false
    } catch (e) {
      return enviar(res, e instanceof EstiloMalo ? 400 : 500, { error: e instanceof Error ? e.message : String(e) })
    }
  }

  /** Abre un paquete en `destino`, sin instalarlo, y dice lo que se sabe de él frente a esta Sloth (`desempacar`). */
  const abrir = (paquete: Buffer, destino: string) => desempacar(paquete, destino, { sloth, alDia, base: base(), deSloth: deSloth() })

  return { api, empaquetarCard, instalarPaquete, abrir, base }
}

/** Esta Sloth, para comparar un paquete con ella: su versión, su video-base y sus estilos. */
export interface EstaSloth {
  sloth: string
  /** Va por delante de toda versión publicada (el repo): que el estilo venga de una más nueva no es una falla. */
  alDia?: boolean
  base: string
  deSloth: DeSloth[]
}

/** Un paquete abierto para leerlo: lo que Sloth ya sabe de él (`notas`) y, de eso, lo que decide si se aprueba solo. */
export interface Abierto {
  manifiesto: Manifiesto
  notas: string[]
  /** Lo que no cumple de lo que necesita todo estilo: con alguna, no se aprueba. */
  fallas: string[]
  /** Lo que su autor añadió y pide que lo vea una persona: con alguno, no se aprueba solo. */
  riesgos: string[]
}

/**
 * Abre un paquete en `destino`, sin instalarlo: para leerlo antes de aprobarlo (`server/estilos-revision.ts`). Da también
 * lo que Sloth ya sabe de él sin leer su código: cómo queda frente a esta Sloth y lo que comprueba de lo que necesita
 * todo estilo (`comprobar`, `server/estilos-requisitos.ts`).
 */
export function desempacar(paquete: Buffer, destino: string, esta: EstaSloth): Abierto {
  const { manifiesto: m, archivos } = leerPaquete(paquete)
  rmSync(destino, { recursive: true, force: true })
  for (const [ruta, datos] of archivos) {
    const a = join(destino, ...ruta.split('/'))
    mkdirSync(dirname(a), { recursive: true })
    writeFileSync(a, datos)
  }
  guardar(join(destino, 'estilo.json'), JSON.stringify({ ...m, archivos: undefined }, null, 2) + '\n')

  const notas = [`Trae ${archivos.size} archivos (${mb([...archivos.values()].reduce((s, b) => s + b.length, 0))}).`]
  const fallas: string[] = []
  if (!esta.alDia && compararVersion(m.sloth, esta.sloth) > 0) fallas.push(`Se hizo con Sloth ${m.sloth}, más nueva que la que lo revisa (${esta.sloth}).`)
  else notas.push(`Se hizo con Sloth ${m.sloth}; esta es la ${esta.sloth}.`)
  const usa = Object.keys(m.usa)
  const cambiados = cambiadosDesde(m, esta.base)
  if (!usa.length) notas.push('No nombra ningún archivo de video-base.')
  else if (cambiados.length) notas.push(`De video-base nombra ${usa.length} archivos; ${cambiados.length} ya no son como cuando se hizo, o ya no están: ${cambiados.join(', ')}. Mira si lo que usa de ellos sigue igual.`)
  else notas.push(`De video-base nombra ${usa.length} archivos, todos iguales a los de esta Sloth.`)
  const c = comprobar({ id: m.id, card: m.card, basadoEn: m.basadoEn, archivos, base: esta.base, deSloth: esta.deSloth, npm: ajenos(archivos, esta.deSloth) })
  if (c.frente) {
    const lista = (rutas: string[]) => (rutas.length ? `${rutas.length} (${rutas.slice(0, 30).join(', ')}${rutas.length > 30 ? '…' : ''})` : 'ninguno')
    notas.push(`Frente a ${c.frente.de}, el estilo de Sloth del que partió: ${c.frente.iguales} archivos iguales; cambiados, ${lista(c.frente.cambiados)}; nuevos, ${lista(c.frente.nuevos)}. Lo de su autor está en los cambiados y los nuevos.`)
  }
  fallas.push(...c.fallas.map((f) => f.texto))
  // Lo que npm correría o bajaría solo al hacer su primer video: no son scripts, y las señales de `comprobar` no lo ven.
  const npm = npmDe(archivos, esta.deSloth)
  if (npm.malos.length) fallas.push(npmMalo(npm.malos))
  return { manifiesto: m, notas, fallas, riesgos: [...npm.nuevos, ...c.riesgos].slice(0, 40) }
}
