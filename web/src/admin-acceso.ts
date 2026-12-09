import { useEffect, useState } from 'react'
import { api } from './api'

/**
 * Lo mínimo de Administrador que necesita `App.tsx` sin cargar el panel entero (`Admin.tsx` se carga solo si el creador
 * abre la sección): los ids de sus pestañas y si esta computadora es la del creador.
 */
export const PESTANAS_ADMIN = ['usuarios', 'llamadas', 'rifa', 'fondo', 'dictado', 'nube', 'mensuales', 'llaves', 'tal-cual'] as const
export type PestanaAdmin = (typeof PESTANAS_ADMIN)[number]
export const esPestanaAdmin = (x: string | undefined): x is PestanaAdmin => PESTANAS_ADMIN.includes(x as PestanaAdmin)

/**
 * Si esta Fábrica es la del creador: la barra enseña Administrador solo entonces. Arranca con lo último que se supo en
 * esta computadora (si no, «Administrador» salía un momento después y empujaba la lista de hilos) y el servidor lo confirma.
 */
export function useEsCreador(): boolean {
  const [si, setSi] = useState(() => {
    try {
      return localStorage.getItem('sloth-creador') === '1'
    } catch {
      return false
    }
  })
  useEffect(() => {
    const saber = (s: boolean) => {
      setSi(s)
      try {
        localStorage.setItem('sloth-creador', s ? '1' : '0')
      } catch {}
    }
    void api<{ creador: boolean }>('/api/admin').then(
      (r) => saber(!!r.creador),
      () => setSi(false)
    )
  }, [])
  return si
}
