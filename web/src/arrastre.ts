import type { DragEvent } from 'react'

/** Si aquí se puede sacar un archivo arrastrándolo: solo en la ventana de Sloth, no en un navegador ni en el celular. */
export const seArrastra = typeof window !== 'undefined' && !!window.sloth?.arrastrar

/** Lo que se añade al `title` de lo que se puede arrastrar, para que se sepa. */
export const PISTA_ARRASTRE = seArrastra ? 'Arrástralo para llevarlo a una carpeta o a otra app.' : ''

/**
 * Las propiedades que hacen que un elemento se pueda arrastrar fuera de Sloth con el archivo de `ruta` (su ruta entera
 * en esta computadora): al Explorador, al Finder, a un editor o a un chat. La ventana cambia el arrastre de la página
 * por uno del sistema (`electron/arrastre.ts`). Donde no se puede, nada: el elemento queda como estaba.
 */
export function arrastrable(ruta: string | undefined): { draggable?: true; onDragStart?: (e: DragEvent<HTMLElement>) => void } {
  if (!seArrastra || !ruta) return {}
  return {
    draggable: true,
    onDragStart: (e) => {
      e.preventDefault()
      window.sloth?.arrastrar?.(ruta)
    }
  }
}
