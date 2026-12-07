import { Worker } from 'node:worker_threads'

/**
 * Corre un programa y devuelve lo que escribió, sin parar el servidor mientras arranca.
 *
 * Abrir un proceso ocurre en el hilo que lo pide, y con un programa grande (Claude Code pesa 300 MB) eso no es un
 * instante: medido aquí, de 2 a 22 segundos con la memoria justa y el antivirus mirándolo. Con `execFile` a secas, el
 * servidor entero deja de contestar ese rato, a todas las pantallas. Aquí el arranque lo paga un hilo aparte.
 *
 * Nunca rechaza: si el programa no se pudo abrir, vuelve `lanzo` con el motivo y su código (`EFTYPE` es un ejecutable
 * bajado a medias).
 */
export function correrFuera(programa: string, args: string[], opciones: { env?: NodeJS.ProcessEnv; timeout?: number } = {}): Promise<{ salida: string; lanzo?: { message: string; code?: string } }> {
  return new Promise((listo) => {
    let hilo: Worker
    try {
      hilo = new Worker(EN_EL_HILO, { eval: true, workerData: { programa, args, env: opciones.env, timeout: opciones.timeout ?? 10_000 }, stdout: false, stderr: false })
    } catch (e) {
      return listo({ salida: '', lanzo: { message: e instanceof Error ? e.message : String(e) } })
    }
    let dicho = false
    const decir = (r: { salida: string; lanzo?: { message: string; code?: string } }) => {
      if (dicho) return
      dicho = true
      listo(r)
      void hilo.terminate()
    }
    hilo.once('message', decir)
    hilo.once('error', (e: Error) => decir({ salida: '', lanzo: { message: e.message, code: (e as NodeJS.ErrnoException).code } }))
    hilo.once('exit', () => decir({ salida: '' }))
  })
}

/** Lo que corre en el hilo. En texto y con `require`: así vale igual con el servidor en TypeScript que compilado. */
const EN_EL_HILO = `
const { parentPort, workerData } = require('node:worker_threads')
const { execFile } = require('node:child_process')
try {
  execFile(workerData.programa, workerData.args, { timeout: workerData.timeout, windowsHide: true, env: workerData.env, maxBuffer: 8 * 1024 * 1024 },
    (_error, salida) => parentPort.postMessage({ salida: String(salida ?? '') }))
} catch (e) {
  parentPort.postMessage({ salida: '', lanzo: { message: String(e && e.message || e), code: e && e.code } })
}
`
