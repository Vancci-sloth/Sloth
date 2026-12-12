/**
 * Sacar un archivo terminado arrastrándolo de Sloth al Explorador, al Finder o a otra app (el editor, WhatsApp, un
 * correo), como T3 Code. La interfaz dice qué archivo (`window.sloth.arrastrar`) y la ventana (main.ts) empieza el
 * arrastre nativo con `webContents.startDrag`; aquí solo se decide si ese archivo se puede sacar.
 */
import { statSync } from 'node:fs'
import { isAbsolute } from 'node:path'

/** Lo que Sloth entrega: video, audio, imagen, subtítulos y documentos. Nada de sus datos (`.json`, llaves, registros). */
const SE_SACA = /\.(?:mp4|mov|webm|mkv|mp3|wav|m4a|ogg|png|jpe?g|webp|gif|srt|vtt|pdf|zip)$/i

/**
 * La ruta, si se puede sacar arrastrando: una entera (no relativa), de un archivo que existe y de un tipo que Sloth
 * entrega. Lo que mande la página no basta: se mira aquí, en el proceso de la ventana.
 */
export function arrastrable(ruta: unknown, esArchivo = (r: string) => statSync(r).isFile()): string | null {
  if (typeof ruta !== 'string' || !isAbsolute(ruta) || ruta.includes('\0') || !SE_SACA.test(ruta)) return null
  try {
    return esArchivo(ruta) ? ruta : null
  } catch {
    return null
  }
}
