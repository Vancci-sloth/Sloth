import { spawnSync } from 'node:child_process'
import { delimiter, join } from 'node:path'

/**
 * Para las pruebas que hacen videos de verdad con FFmpeg. Sloth pone su FFmpeg (`sloth/piezas/bin`,
 * `server/requisitos.ts`) en el PATH al arrancar (`scripts/start.mjs`), pero `npm test` no pasa por ahí: en una
 * computadora cuyo único FFmpeg es el que bajó Sloth, esas pruebas fallaban con ENOENT sin que nada estuviera roto.
 * Al importar esto se añade esa carpeta al PATH igual que hace el arranque, y `sinFfmpeg` dice si aun así no hay ninguno,
 * para saltarse la prueba en vez de darla por rota.
 */
if (process.env.APPDATA) process.env.PATH = [join(process.env.APPDATA, 'sloth', 'piezas', 'bin'), process.env.PATH ?? ''].join(delimiter)

const hay = (programa: string) => spawnSync(programa, ['-version'], { windowsHide: true, stdio: 'ignore' }).status === 0

/** El motivo para saltarse la prueba, o `false` si FFmpeg y ffprobe están. */
export const sinFfmpeg: string | false = hay('ffmpeg') && hay('ffprobe') ? false : 'falta FFmpeg: instálalo en Opciones → Requisitos'
