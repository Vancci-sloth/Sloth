import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { guardar } from '../disco.ts'
import { segundosWav } from '../../shared/voz.ts'
import type { TrabajoVoz } from '../../shared/types.ts'
import { activo } from '../../shared/actividad-medios.ts'

export type Trabajo = TrabajoVoz & {
  texto: string
  salida: string
  huella: string
  hilo?: string
  cuenta?: string
  cambio?: number
  creado?: number
  paso?: string
  enviado?: boolean
}

export function duracionGuardada(salida: string, huella: string) {
  try {
    if (readFileSync(salida + '.huella', 'utf8') === huella) return segundosWav(readFileSync(salida))
  } catch { /* Todavía no está entero. */ }
  return null
}

/** Solo AI Studio. Guardar el texto mientras esté pendiente, nunca en el historial. */
export function registroVoces(carpeta: string, cuenta: string | null) {
  const archivo = join(carpeta, 'trabajos.json')
  const trabajos = new Map<string, Trabajo>()
  const fila: Trabajo[] = []
  if (existsSync(archivo)) {
    let lista: Trabajo[]
    try {
      lista = JSON.parse(readFileSync(archivo, 'utf8'))
      if (!Array.isArray(lista) || lista.some((t) => !t?.id || typeof t.salida !== 'string')) throw new Error()
    } catch {
      return { trabajos, fila, guardarFila() { throw new Error('No se pudo leer el historial de voz. Revisa voz/trabajos.json antes de generar.') } }
    }
    for (const t of lista) {
      if (activo(t)) {
        const segundos = duracionGuardada(t.salida, t.huella)
        if (segundos) Object.assign(t, { estado: 'lista', archivo: t.salida, segundos })
        else if (cuenta && cuenta === t.cuenta && !t.enviado && t.texto) {
          t.estado = 'en-fila'
          fila.push(t)
        } else {
          t.estado = 'error'
          t.error = t.enviado ? 'Se interrumpió una voz ya enviada. Revisa el audio antes de volver a generarla.' : 'Conecta la cuenta de la voz para volver a pedirla.'
        }
        t.paso = undefined
      }
      trabajos.set(t.id, t)
    }
  }
  function guardarFila() {
    const lista = [...trabajos.values()].filter((t) => t.cuenta)
    const viejos = lista.filter((t) => !activo(t)).slice(0, -100)
    for (const t of viejos) trabajos.delete(t.id)
    mkdirSync(carpeta, { recursive: true })
    guardar(archivo, JSON.stringify(lista.filter((t) => trabajos.has(t.id)).map((t) => ({ ...t, texto: activo(t) && !t.enviado ? t.texto : '' }))))
  }
  if (trabajos.size) guardarFila()
  return { trabajos, fila, guardarFila }
}
