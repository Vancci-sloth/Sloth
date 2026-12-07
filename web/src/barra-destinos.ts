import { VENTA } from '../../shared/venta'
import type { NombreIcono } from './Iconos'

/**
 * Los destinos de la barra lateral (Redes, Mis videos…) y lo que cada quien decide de ellos en Opciones → Barra
 * lateral: cuáles salen sueltos, cuáles van dentro de un grupo que se abre (como «Herramientas») y cuáles se ocultan.
 * Lo oculto sigue abriéndose desde esa misma sección. Se guarda en localStorage (`barraDestinos`).
 */
const TODOS = [
  { id: 'redes', nombre: 'Redes', icono: 'compartir', ruta: '#/redes' },
  { id: 'videos', nombre: 'Mis videos', icono: 'video', ruta: '#/mis-videos' },
  { id: 'estilos', nombre: 'Estilos', icono: 'claqueta', ruta: '#/estilos' },
  { id: 'imagenes', nombre: 'Imágenes', icono: 'imagen', ruta: '#/imagenes' },
  { id: 'modelos3d', nombre: 'Modelos 3D', icono: 'cubo', ruta: '#/modelos-3d' },
  { id: 'modelosugc', nombre: 'Modelos UGC', icono: 'personas', ruta: '#/modelos-ugc' },
  { id: 'comunidad', nombre: 'Comunidad', icono: 'personas', ruta: '#/comunidad' }
] as const satisfies readonly { id: string; nombre: string; icono: NombreIcono; ruta: string }[]

export type DestinoId = (typeof TODOS)[number]['id']
export type Destino = (typeof TODOS)[number]
/** Modelos UGC solo sale en la copia de desarrollo: en la app que se vende no es un destino. */
export const DESTINOS: readonly Destino[] = TODOS.filter((d) => !(VENTA && d.id === 'modelosugc'))
export type GrupoBarra = { id: string; nombre: string; destinos: DestinoId[] }
export type AjusteBarra = { ocultos: DestinoId[]; grupos: GrupoBarra[] }

export const BARRA_INICIAL: AjusteBarra = { ocultos: [], grupos: [] }
/** Dónde está un destino: suelto en la barra, oculto, o el id de su grupo. */
export const EN_BARRA = 'barra'
export const OCULTO = 'oculto'
const MAX_GRUPOS = 6

const esDestino = (id: unknown): id is DestinoId => DESTINOS.some((d) => d.id === id)
export const destinoDe = (id: DestinoId): Destino => DESTINOS.find((d) => d.id === id)!

/** Lo guardado, sin lo que ya no existe ni repetidos: un destino está en un solo sitio. */
export function limpiarBarra(guardado: unknown): AjusteBarra {
  const g = (guardado ?? {}) as Partial<AjusteBarra>
  const vistos = new Set<DestinoId>()
  const unaVez = (ids: unknown): DestinoId[] =>
    (Array.isArray(ids) ? ids : []).filter((id): id is DestinoId => esDestino(id) && !vistos.has(id) && !!vistos.add(id))
  const grupos = (Array.isArray(g.grupos) ? g.grupos : [])
    .filter((x) => x && typeof x.id === 'string' && x.id !== EN_BARRA && x.id !== OCULTO)
    .slice(0, MAX_GRUPOS)
    .map((x) => ({ id: x.id, nombre: String(x.nombre ?? '').slice(0, 24), destinos: unaVez(x.destinos) }))
  return { grupos, ocultos: unaVez(g.ocultos) }
}

export function dondeEsta(a: AjusteBarra, id: DestinoId): string {
  if (a.ocultos.includes(id)) return OCULTO
  return a.grupos.find((g) => g.destinos.includes(id))?.id ?? EN_BARRA
}

/** Lleva un destino a la barra, a lo oculto o a un grupo. Dentro del grupo queda en el orden de siempre. */
export function moverDestino(a: AjusteBarra, id: DestinoId, donde: string): AjusteBarra {
  const orden = (ids: DestinoId[]) => DESTINOS.map((d) => d.id).filter((d) => ids.includes(d))
  return {
    ocultos: orden([...a.ocultos.filter((d) => d !== id), ...(donde === OCULTO ? [id] : [])]),
    grupos: a.grupos.map((g) => ({ ...g, destinos: orden([...g.destinos.filter((d) => d !== id), ...(donde === g.id ? [id] : [])]) }))
  }
}

export function nuevoGrupo(a: AjusteBarra): AjusteBarra {
  if (a.grupos.length >= MAX_GRUPOS) return a
  const nombre = a.grupos.some((g) => g.nombre === 'Herramientas') ? `Grupo ${a.grupos.length + 1}` : 'Herramientas'
  return { ...a, grupos: [...a.grupos, { id: `g${Date.now().toString(36)}`, nombre, destinos: [] }] }
}
export const puedeMasGrupos = (a: AjusteBarra) => a.grupos.length < MAX_GRUPOS

export const renombrarGrupo = (a: AjusteBarra, id: string, nombre: string): AjusteBarra => ({
  ...a,
  grupos: a.grupos.map((g) => (g.id === id ? { ...g, nombre: nombre.slice(0, 24) } : g))
})

/** Quitar un grupo devuelve lo suyo a la barra. */
export const quitarGrupo = (a: AjusteBarra, id: string): AjusteBarra => ({ ...a, grupos: a.grupos.filter((g) => g.id !== id) })

/** Las filas de la barra, en orden: los destinos sueltos y, debajo, los grupos que tienen algo. */
export function filasBarra(a: AjusteBarra): { sueltos: DestinoId[]; grupos: GrupoBarra[] } {
  return {
    sueltos: DESTINOS.map((d) => d.id).filter((id) => dondeEsta(a, id) === EN_BARRA),
    grupos: a.grupos.filter((g) => g.destinos.length)
  }
}
