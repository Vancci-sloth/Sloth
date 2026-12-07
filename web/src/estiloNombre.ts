import type { CSSProperties } from 'react'
import { type EfectoNombre, type EstiloNombre, estiloNombreValido, type FuenteNombre } from '../../shared/redes-perfil'
import './EstiloNombre.css'

/**
 * Cómo se escribe el nombre de alguien en la comunidad: su fuente, su efecto y sus dos colores (`EstiloNombre`, de
 * `shared/redes-perfil.ts`). De ahí solo llegan identificadores de listas cerradas y colores `#rrggbb`; el CSS de cada
 * fuente y cada efecto es de la app (`EstiloNombre.css`).
 *
 * `conEstilo` da las clases y los colores para quien dibuja el nombre: el feed y los comentarios (`Nombre` en
 * `Comunidad.tsx`), la tarjeta del perfil (`Perfil.tsx`) y el editor (`EditorNombre.tsx`).
 *
 * Las fuentes son las del sistema (Sloth no trae archivos de fuentes): cada una es una lista de las que suelen venir
 * en Windows, Mac y Linux, así que el mismo nombre puede verse algo distinto en otra computadora.
 */
export const NOMBRE_FUENTE: Record<FuenteNombre, string> = {
  normal: 'Sloth',
  redonda: 'Redonda',
  condensada: 'Condensada',
  gruesa: 'Gruesa',
  serif: 'Serif',
  clasica: 'Clásica',
  mono: 'Código',
  maquina: 'Máquina',
  manuscrita: 'A mano'
}
export const NOMBRE_EFECTO: Record<EfectoNombre, string> = { liso: 'Liso', degradado: 'Degradado', brillo: 'Brillo', contorno: 'Contorno', sombra: 'Sombra', multicolor: 'Multicolor' }

const canales = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
const aHex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`
function luminancia(hex: string): number {
  const [r, g, b] = canales(hex).map((c) => (c / 255 <= 0.03928 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const hacia = (hex: string, destino: number, cuanto: number) => aHex(canales(hex).map((c) => c + (destino - c) * cuanto))

/**
 * Un color del nombre, que se lea: sobre lo oscuro (el feed, una tarjeta de texto claro), uno muy oscuro se aclara; sobre
 * una tarjeta clara (de texto oscuro), uno muy claro se oscurece. Los demás quedan como se eligieron.
 */
export function legible(hex: string, sobre: 'claro' | 'oscuro' = 'claro'): string {
  const l = luminancia(hex)
  if (sobre === 'claro') return l < 0.16 ? hacia(hex, 245, 0.25 + (0.16 - l) * 3) : hex
  return l > 0.3 ? hacia(hex, 13, Math.min(0.75, 0.3 + (l - 0.3))) : hex
}

/**
 * Las clases y los colores con los que se dibuja un nombre con ese estilo; sin estilo, nada. `sobre`: de qué color va el
 * texto de alrededor (`textoSobre`), para que los colores del nombre se lean ahí.
 */
export function conEstilo(estilo: unknown, sobre: 'claro' | 'oscuro' = 'claro'): { className: string; style?: CSSProperties } {
  const e: EstiloNombre | null = estiloNombreValido(estilo)
  if (!e) return { className: '' }
  return {
    className: ` nombre-estilo efecto-${e.efecto ?? 'liso'}${e.fuente ? ` fuente-${e.fuente}` : ''}${e.colores ? ' con-color' : ''}`,
    style: e.colores ? ({ '--n-a': legible(e.colores[0], sobre), '--n-b': legible(e.colores[1], sobre) } as CSSProperties) : undefined
  }
}
