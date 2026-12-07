import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { PlanFusion } from '../../shared/estilos-imagen.ts'

const ejecutar = promisify(execFile)

/**
 * Funde la imagen editada sobre su original (`fundir.py` de video-base): de la editada solo queda lo de dentro de las
 * zonas del plan (`planDeFusion`), y lo demás son los píxeles del original. Devuelve los bytes fundidos, o `null` si no
 * se pudo (sin Python, o la IA cambió la proporción): entonces se queda la editada tal cual, nunca falla la edición.
 */
export async function fundirEdicion(app: string, original: string, editada: string, plan: PlanFusion, png: boolean): Promise<Uint8Array | null> {
  const script = join(process.env.SLOTH_SKILLS ?? join(app, 'skills'), 'video-base', 'scripts', 'fundir.py')
  const carpeta = await mkdtemp(join(tmpdir(), 'sloth-fundir-'))
  const salida = join(carpeta, png ? 'fundida.png' : 'fundida.jpg')
  try {
    await ejecutar('python', ['-B', script, original, editada, salida, `--plan=${JSON.stringify(plan)}`], {
      cwd: app, windowsHide: true, timeout: 60_000
    })
    return await readFile(salida)
  } catch {
    return null
  } finally {
    await rm(carpeta, { recursive: true, force: true }).catch(() => {})
  }
}
