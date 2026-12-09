import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, symlinkSync, unlinkSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Card, CambiosCard, Marcas, Serie } from '../shared/types.ts'
import { VENTA } from '../shared/venta.ts'
import type { SkillRef } from './agent.ts'
import { guardar } from './disco.ts'
import { carpetaTrabajo } from './trabajo.ts'
import { cambiosDe, nombreCopia, respaldar, restaurar } from './originales.ts'

/**
 * Donde los agentes buscan las skills. En la app que se vende, ~/.claude/skills, donde las enlaza `enlazarSkills`. Desde
 * el repo, las del repo: su Claude tiene su propia configuración (`configClaudeDev`) y no toca ~/.claude, que es de
 * La Fábrica instalada en esta computadora; así esa funciona igual que en la de cualquier cliente. `SLOTH_SKILLS`, si ya viene
 * puesta, manda (las pruebas imitan así la app que se vende).
 */
/** Donde la app que se vende enlaza sus skills (`enlazarSkills`, `enlazarSkillsCodex`): la carpeta de Claude del usuario. */
const CASA = join(homedir(), '.claude', 'skills')
/**
 * `<app>/skills`, donde están de verdad. En la app que se vende guarda también las de los estilos instalados de la
 * comunidad, que no se enlazan donde las buscan los agentes (ADR 0030): La Fábrica les da su ruta (`skillRef`).
 */
const DE_LA_APP = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'skills')
export const SKILLS = process.env.SLOTH_SKILLS || (VENTA ? CASA : DE_LA_APP)

/**
 * Las skills de los estilos instalados de la comunidad (`origen.publicacion` en `data/tus-cards.json`). No se enlazan en
 * las carpetas de Claude ni de Codex: así el Claude Code de cada quien, fuera de La Fábrica, no las encuentra (ADR 0030).
 */
export function skillsDeLaTienda(app: string): Set<string> {
  try {
    const cards = JSON.parse(readFileSync(join(app, 'data', 'tus-cards.json'), 'utf8').replace(/^﻿/, '')) as Partial<Card>[]
    return new Set((Array.isArray(cards) ? cards : []).flatMap((c) => (c?.origen?.publicacion && (c.skill ?? c.id) ? [c.skill ?? c.id!] : [])))
  } catch {
    return new Set()
  }
}

/** Quita el enlace que lleva a `dir` (o a ninguna parte). Una carpeta de verdad, o un enlace a otro sitio, no se tocan. */
function quitarEnlaceA(enlace: string, dir: string) {
  try {
    if (!lstatSync(enlace).isSymbolicLink()) return
    if (existsSync(enlace) && realpathSync(enlace) !== realpathSync(dir)) return
    unlinkSync(enlace)
  } catch { /* No había enlace. */ }
}

/**
 * La configuración de Claude de la copia del repo, en su `data/claude` (`CLAUDE_CONFIG_DIR`), con sus `skills` enlazadas
 * a las del repo. Su cuenta se conecta aparte, una vez, desde La Fábrica.
 */
export function configClaudeDev(app: string): string {
  const dir = join(app, 'data', 'claude')
  mkdirSync(dir, { recursive: true })
  const enlace = join(dir, 'skills')
  try {
    if (!existsSync(enlace)) symlinkSync(join(app, 'skills'), enlace, 'junction')
  } catch (error) {
    console.error(`No se pudieron enlazar las skills del repo en ${enlace}: ${error instanceof Error ? error.message : error}`)
  }
  return dir
}

/**
 * La app que se vende trae sus skills en `<app>/skills`, y Claude las busca en ~/.claude/skills: enlaza ahí, con una
 * unión, cada una que falte. Las que ya están no se tocan, que pueden ser del usuario; solo se rehace la unión que apunta
 * a una carpeta que ya no existe (La Fábrica se movió de sitio). Las de la tienda no se enlazan, y se quita la unión que les
 * puso una versión de antes (`skillsDeLaTienda`).
 */
export function enlazarSkills(app: string) {
  mkdirSync(CASA, { recursive: true })
  const tienda = skillsDeLaTienda(app)
  // Sin las que van de paso (`.instalando-`, `.viejo-`, `.borrando-`).
  for (const nombre of readdirSync(join(app, 'skills')).filter((n) => !n.startsWith('.'))) {
    const destino = join(CASA, nombre)
    if (tienda.has(nombre)) {
      quitarEnlaceA(destino, join(app, 'skills', nombre))
      continue
    }
    if (existsSync(destino)) continue
    try {
      try {
        if (lstatSync(destino).isSymbolicLink()) unlinkSync(destino)
      } catch { /* No había nada. */ }
      symlinkSync(join(app, 'skills', nombre), destino, 'junction')
    } catch (error) {
      console.error(`No se pudo enlazar la skill ${nombre} en ${CASA}: ${error instanceof Error ? error.message : error}`)
    }
  }
}

/**
 * Codex no mira ~/.claude/skills: busca en las suyas (`$CODEX_HOME/skills` y `~/.agents/skills`), y si dos skills se
 * llaman igual no gana ninguna. Cada skill de La Fábrica se enlaza en las dos a la misma de Claude, para que los dos agentes
 * lean los mismos archivos y un cambio valga para ambos; Codex cuenta una sola vez lo que lleva al mismo sitio. Una copia
 * suelta con el nombre de una skill de La Fábrica (la de una versión de antes) sale a `skills-viejas`, donde Codex ya no la ve.
 * Las de la tienda tampoco se enlazan aquí.
 */
export function enlazarSkillsCodex(app: string, bases = basesCodex()) {
  const tienda = skillsDeLaTienda(app)
  for (const base of bases) {
    const carpeta = join(base, 'skills')
    mkdirSync(carpeta, { recursive: true })
    for (const nombre of readdirSync(join(app, 'skills')).filter((n) => !n.startsWith('.'))) {
      if (tienda.has(nombre)) {
        quitarEnlaceA(join(carpeta, nombre), join(app, 'skills', nombre))
        continue
      }
      // También las que no son una skill sino lo que comparten (`video-base`), que las demás leen a su lado.
      const de = join(CASA, nombre)
      if (!existsSync(de) || !statSync(de).isDirectory()) continue
      const destino = join(carpeta, nombre)
      try {
        const origen = realpathSync(de)
        let enlace = false
        try {
          enlace = lstatSync(destino).isSymbolicLink()
        } catch { /* No había nada. */ }
        if (enlace && existsSync(destino) && realpathSync(destino) === origen) continue
        if (enlace) unlinkSync(destino)
        else if (existsSync(destino)) {
          mkdirSync(join(base, 'skills-viejas'), { recursive: true })
          renameSync(destino, join(base, 'skills-viejas', `${nombre}-${Date.now()}`))
        }
        symlinkSync(origen, destino, 'junction')
      } catch (error) {
        console.error(`No se pudo enlazar la skill ${nombre} en ${carpeta}: ${error instanceof Error ? error.message : error}`)
      }
    }
  }
}

/** Donde busca Codex sus skills. */
const basesCodex = () => [process.env.CODEX_HOME || join(homedir(), '.codex'), join(homedir(), '.agents')]

/** Donde la app que se vende enlaza cada skill: la carpeta de Claude y las dos de Codex. En el repo, ninguna. */
export const carpetasDeEnlaces = () => (VENTA ? [CASA, ...basesCodex().map((b) => join(b, 'skills'))] : [])

/** Quita de esas carpetas el enlace de la skill, si se quedó sin ella. */
function soltarEnlaces(skill: string, enlaces: string[]) {
  for (const carpeta of enlaces) {
    const enlace = join(carpeta, skill)
    try {
      if (lstatSync(enlace).isSymbolicLink() && !existsSync(enlace)) unlinkSync(enlace)
    } catch { /* No había enlace. */ }
  }
}

/**
 * Borra de `<app>/skills` la skill de un estilo de la comunidad, sin copia (`server/estilos-apoyo.ts`), y sus enlaces.
 * Sale de una vez: si algo tiene abierto uno de sus archivos, no se toca y da `false`, para intentarlo luego.
 */
export function borrarSkill(app: string, skill: string, enlaces = carpetasDeEnlaces()): boolean {
  const dir = join(app, 'skills', skill)
  const fuera = join(app, 'skills', `.borrando-${skill}`)
  try {
    // También la de antes que dejó al actualizarse (`instalar`), si algo la tenía abierta.
    for (const resto of [fuera, join(app, 'skills', `.viejo-${skill}`)]) rmSync(resto, { recursive: true, force: true })
    if (existsSync(dir)) {
      renameSync(dir, fuera)
      rmSync(fuera, { recursive: true, force: true })
    }
  } catch {
    return false
  }
  soltarEnlaces(skill, enlaces)
  return true
}

/**
 * Al borrar un estilo tuyo, su skill sale de `<app>/skills` a una copia en `data/skills-tuyas`, por si te arrepientes, y
 * se quitan los enlaces de Claude y Codex que se quedaron sin ella. Una que trae La Fábrica no se toca. Devuelve la copia.
 */
export function guardarSkillTuya(app: string, skill: string, datos: string, enlaces = carpetasDeEnlaces()) {
  const dir = join(app, 'skills', skill)
  if (!existsSync(dir) || (ORIGINALES && existsSync(join(ORIGINALES, skill)))) return undefined
  const copia = join(datos, 'skills-tuyas', nombreCopia(`estilo borrado ${skill}`))
  mkdirSync(copia, { recursive: true })
  try {
    renameSync(dir, join(copia, skill))
  } catch (error) {
    rmdirSync(copia)
    throw new Error(`No se pudo quitar su skill: algo tiene abierto un archivo de ${dir}. Ciérralo y vuelve a intentarlo. (${error instanceof Error ? error.message : error})`)
  }
  soltarEnlaces(skill, enlaces)
  return copia
}

/**
 * La carpeta de la skill que usan los agentes (la de `SKILLS`), si está. Lo que una skill guarda al trabajar va ahí, que
 * en la app que se vende puede no ser `<app>/skills`: la de una instalación de antes, o una del usuario con ese nombre.
 * La de un estilo de la tienda no está en `SKILLS`: es la de `<app>/skills` (`skillsDeLaTienda`).
 */
export function carpetaSkill(name: string): string | undefined {
  return [join(SKILLS, name), ...(VENTA ? [join(DE_LA_APP, name)] : [])].find((dir) => existsSync(dir))
}

/** La skill, si está instalada. `undefined` si no. */
export function skillRef(name: string): SkillRef | undefined {
  const dir = carpetaSkill(name)
  return dir && existsSync(join(dir, 'SKILL.md')) ? { name, path: join(dir, 'SKILL.md') } : undefined
}

/** Si el agente encuentra la skill solo, por su nombre (`/<skill>` en Claude): la que está en `SKILLS`. */
export const porSuNombre = (name: string) => existsSync(join(SKILLS, name, 'SKILL.md'))

/** El SKILL.md de la skill que invoca un mensaje: el de su ruta o, sin ella, el que se encuentra por su nombre. */
export const rutaSkill = (skill: SkillRef) => skill.path ?? skillRef(skill.name)?.path ?? join(SKILLS, skill.name, 'SKILL.md')

/**
 * El mensaje con la skill que invoca, por su ruta: los agentes que no conocen las skills de La Fábrica la leen de ahí, los que
 * las conocen no usan otra copia con ese nombre, y así llega también la de un estilo de la tienda, que ninguno encuentra
 * por su nombre. Falla si la skill no está.
 */
export function conSkill(text: string, skill?: SkillRef): string {
  if (!skill) return text
  const path = rutaSkill(skill)
  if (!existsSync(path)) throw new Error(`No se encontró la skill ${skill.name}.`)
  return `Usa la skill ${skill.name} de La Fábrica, la de ${path} (no otra copia con ese nombre).\n\n${text}`
}

/** En la app que se vende, las skills como las trae esta versión (`server/originales.ts`). En el repo no hay. */
const ORIGINALES = process.env.SLOTH_SKILLS_ORIGINALES

/**
 * Las skills de una card que tienen original: la suya y las bases que nombra su SKILL.md (video-base, modelos-3d), que
 * no son de ninguna card. Un cambio en video-base también cambia sus videos.
 */
function skillsDeCard(card: Card, todas: Card[]): string[] {
  if (!ORIGINALES || !card.skill || !existsSync(join(ORIGINALES, card.skill))) return []
  const deCards = new Set(todas.flatMap((c) => (c.skill ? [c.skill] : [])))
  let texto = ''
  try {
    texto = readFileSync(join(ORIGINALES, card.skill, 'SKILL.md'), 'utf8')
  } catch { /* Sin SKILL.md no nombra ninguna. */ }
  const bases = readdirSync(ORIGINALES, { withFileTypes: true }).filter((d) => d.isDirectory() && !deCards.has(d.name) && texto.includes(d.name))
  return [card.skill, ...bases.map((d) => d.name)]
}

/** Lo que cambiaste en las skills de una card y tu copia más nueva de ellas. `null` sin original con qué comparar. */
export async function cambiosDeCard(card: Card, todas: Card[], datos: string): Promise<CambiosCard | null> {
  if (!ORIGINALES) return null
  const skills = skillsDeCard(card, todas)
  const cambios = (await Promise.all(skills.map((s) => {
    const dir = carpetaSkill(s)
    return dir ? cambiosDe(join(ORIGINALES, s), dir, s) : []
  }))).flat()
  const tuyas = join(datos, 'skills-tuyas')
  const copia = existsSync(tuyas)
    ? readdirSync(tuyas).sort().reverse().find((c) => skills.some((s) => existsSync(join(tuyas, c, s))))
    : undefined
  return { cambios, ...(copia ? { copia: join(tuyas, copia) } : {}) }
}

/**
 * Vuelve a la original las skills de una card, o solo `uno` de sus archivos. Lo que se pisa se copia antes a
 * `data/skills-tuyas`, por si te arrepientes.
 */
export async function volverAOriginal(card: Card, todas: Card[], datos: string, uno?: { skill: string; archivo: string }) {
  const cambios = ((await cambiosDeCard(card, todas, datos))?.cambios ?? []).filter((c) => !uno || (c.skill === uno.skill && c.archivo === uno.archivo))
  if (!ORIGINALES || !cambios.length) return
  respaldar(cambios, (s) => carpetaSkill(s)!, join(datos, 'skills-tuyas', nombreCopia('antes de volver a la original')))
  for (const s of new Set(cambios.map((c) => c.skill))) {
    restaurar(join(ORIGINALES, s), carpetaSkill(s)!, cambios.filter((c) => c.skill === s).map((c) => c.archivo))
  }
}

/**
 * Las series de una skill: cada `series/<id>.md` de su carpeta, con el título de su primera línea `# `. Un estilo de
 * video tiene además las de `video-base/series` (`video-base/SERIES.md`); con el mismo id, la suya manda.
 */
export function seriesDe(skill: string, estilo: boolean): Serie[] {
  const series = new Map<string, Serie>()
  for (const carpeta of [...(estilo ? ['video-base'] : []), skill]) {
    const dir = join(carpetaSkill(carpeta) ?? join(SKILLS, carpeta), 'series')
    if (!existsSync(dir)) continue
    for (const f of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
      const id = f.slice(0, -3)
      const nombre = /^# (.+)$/m.exec(readFileSync(join(dir, f), 'utf8'))?.[1].trim() ?? id
      series.set(id, { id, nombre, archivo: `${carpeta}/series/${f}` })
    }
  }
  return [...series.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
}

/**
 * Las marcas de la carpeta de trabajo de una card: `marca.json` (la de siempre) y `marcas/<nombre>.json`, una por canal
 * (`MARCA.md` del explicativo, «La marca» de El Diff). Se leen cada vez: las escribe el agente.
 */
export function marcasDe(cwd: string): Marcas {
  const dir = join(cwd, 'marcas')
  const otras = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : []
  let base: string | undefined
  try {
    const m = JSON.parse(readFileSync(join(cwd, 'marca.json'), 'utf8'))
    base = (typeof m.nombre === 'string' && m.nombre) || (typeof m.cierre?.nombre === 'string' && m.cierre.nombre) || ''
  } catch {}
  return { base, otras: otras.sort((a, b) => a.localeCompare(b, 'es')) }
}

export function readCards(file: string, appDir: string): Card[] {
  // Con BOM, como lo deja PowerShell.
  const cards = JSON.parse(readFileSync(file, 'utf8').replace(/^﻿/, '')) as Partial<Card>[]
  if (!Array.isArray(cards)) throw new Error(`${file} no es una lista de cards`)
  // Sin `cwd`, la card trabaja en su propia carpeta de `carpetaTrabajo`. Una etapa sin `muestra` enseña lo de `listo`.
  // Una sin `id` (a medio escribir por un agente) no cuenta.
  return cards.filter((c) => typeof c?.id === 'string' && c.id).map((c) => ({
    ...c,
    cwd: c.cwd ? c.cwd.replace('{app}', appDir) : join(carpetaTrabajo(appDir), c.id!),
    ...(c.etapas ? { etapas: c.etapas.map((e) => ({ ...e, muestra: e.muestra ?? e.listo })) } : {})
  }) as Card)
}

/** Copia la card justo después de la original, con un id libre (`<id>-2`, `<id>-3`…). La skill es la misma. */
export function duplicateCard(file: string, id: string): string {
  const cards = JSON.parse(readFileSync(file, 'utf8')) as Partial<Card>[]
  const i = cards.findIndex((c) => c.id === id)
  if (i < 0) throw new Error('No existe esa card')
  let n = 2
  while (cards.some((c) => c.id === `${id}-${n}`)) n++
  const copy = { ...cards[i], id: `${id}-${n}`, title: `${cards[i].title} (copia)` }
  cards.splice(i + 1, 0, copy)
  guardar(file, JSON.stringify(cards, null, 2) + '\n')
  return copy.id
}

/** Quita la card de su archivo (cards.json o tus-cards.json). La skill y los hilos que se hicieron con ella se quedan. */
export function removeCard(file: string, id: string) {
  const cards = JSON.parse(readFileSync(file, 'utf8')) as Partial<Card>[]
  if (!cards.some((c) => c.id === id)) throw new Error('No existe esa card')
  guardar(file, JSON.stringify(cards.filter((c) => c.id !== id), null, 2) + '\n')
}
