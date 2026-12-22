import { globSync, readdirSync, type Stats, statSync } from 'node:fs'
import { join, matchesGlob } from 'node:path'

/** Un nombre de carpeta o de archivo escrito tal cual, sin comodines ni formas raras de ruta (`..`, un punto al final). */
const NOMBRE = /^[\p{L}\p{N}_-](?:[\p{L}\p{N}_. -]*[\p{L}\p{N}_-])?$/u

/**
 * Lo que coincide con un glob dentro de `folder`, con su `stat`: lo mismo que `globSync`, y en el mismo orden. Casi todos
 * los de una card son un archivo fijo (`guion.md`, `out/final.mp4`) o un comodín en el último tramo (`out/*.mp4`), y para
 * eso basta mirar ese archivo o listar esa carpeta: con cientos de videos, `globSync` se llevaba casi todo el tiempo de
 * «Mis videos» y del avance de los hilos. Lo demás (llaves, `**`, `./`) va por `globSync`.
 */
export function encontrados(folder: string, pattern: string): { ruta: string; st: Stats }[] {
  const tramos = pattern.split('/')
  const ultimo = tramos.pop()!
  const fijos = tramos.every((t) => NOMBRE.test(t))
  if (fijos && NOMBRE.test(ultimo)) return conStat(folder, [pattern])
  if (!fijos || !ultimo || /[{}\\]|\*\*|^\.+$/.test(ultimo)) return conStat(folder, globSync(pattern, { cwd: folder }))
  const dentro = tramos.length ? `${tramos.join('/')}/` : ''
  let nombres: string[]
  try {
    nombres = readdirSync(join(folder, dentro))
  } catch {
    return []
  }
  return conStat(folder, nombres.filter((n) => coincide(n, ultimo)).map((n) => dentro + n))
}

/** `matchesGlob` arma el patrón en cada llamada (hasta 0,1 ms), y los nombres se repiten de un video a otro. */
const vistos = new Map<string, boolean>()
function coincide(nombre: string, patron: string): boolean {
  const clave = `${patron}/${nombre}`
  let si = vistos.get(clave)
  if (si === undefined) {
    if (vistos.size > 5000) vistos.clear()
    vistos.set(clave, (si = matchesGlob(nombre, patron)))
  }
  return si
}

const conStat = (folder: string, rutas: string[]) =>
  rutas.flatMap((ruta) => {
    const st = statSync(join(folder, ruta), { throwIfNoEntry: false })
    return st ? [{ ruta: ruta.replaceAll('\\', '/'), st }] : []
  })
