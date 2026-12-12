/**
 * Lo que se dibuja sobre una imagen adjunta antes de mandarla (`Anotar.tsx`): trazos a mano y flechas. Los puntos van en
 * porcentaje de la imagen (0 a 100), como los de `LienzoZonas`, así valen igual en pantalla que en la imagen entera.
 */
import type { PuntoImagen } from '../../shared/estilos-imagen'

export interface Marca {
  tipo: 'trazo' | 'flecha'
  puntos: PuntoImagen[]
}

/** El grosor del trazo y el largo de la punta de una flecha, en píxeles de pantalla. */
export const GROSOR = 4
export const PUNTA = 18

/**
 * La punta de una flecha de `a` a `b`: sus dos alas y el vértice, en porcentaje. Se calcula en píxeles (`ancho` y `alto`
 * de la imagen como se ve) porque el porcentaje no mide lo mismo a lo ancho que a lo alto. Una flecha muy corta lleva
 * una punta más corta, para que no sea más grande que su asta.
 */
export function puntaDeFlecha(a: PuntoImagen, b: PuntoImagen, ancho: number, alto: number, largo = PUNTA): PuntoImagen[] {
  const dx = ((b.x - a.x) * ancho) / 100
  const dy = ((b.y - a.y) * alto) / 100
  const asta = Math.hypot(dx, dy)
  if (!asta || !ancho || !alto) return []
  const l = Math.min(largo, asta * 0.6)
  const angulo = Math.atan2(dy, dx)
  const ala = (giro: number): PuntoImagen => ({
    x: b.x - ((l * Math.cos(angulo + giro)) / ancho) * 100,
    y: b.y - ((l * Math.sin(angulo + giro)) / alto) * 100
  })
  return [ala(Math.PI / 7), b, ala(-Math.PI / 7)]
}

/** Las líneas de una marca: su trazo, o el asta y la punta de la flecha. */
export function lineasDe(marca: Marca, ancho: number, alto: number): PuntoImagen[][] {
  if (marca.tipo === 'trazo') return [marca.puntos]
  const a = marca.puntos[0]
  const b = marca.puntos[marca.puntos.length - 1]
  return [[a, b], puntaDeFlecha(a, b, ancho, alto)].filter((l) => l.length > 1)
}

/** El nombre con que se sube la imagen ya marcada: el suyo, con `-marcada` y la extensión de lo que se exporta. */
export function nombreMarcada(ruta: string, tipo: string): string {
  const nombre = ruta.split(/[\\/]/).pop() ?? ''
  const base = nombre.replace(/\.[^.]*$/, '').replace(/-marcada$/, '') || 'imagen'
  return `${base}-marcada.${tipo === 'image/jpeg' ? 'jpg' : 'png'}`
}
