/** Lo que se enseña del pedido. El control del navegador queda en la computadora. */
export interface ActividadMedio {
  id: string
  hilo?: string
  nombre: string
  estado: 'en-fila' | 'generando' | 'lista' | 'error'
  paso?: string
  cambio: number
  creado?: number
  recuperado?: boolean
  aviso?: string
  archivo?: string
  cuenta?: string
  creditos?: number
  repetible?: boolean
  recuperable?: boolean
  cancelar?: boolean
  vista?: 'activa' | 'pausando' | 'manual'
}

export const cuentaBreve = (correo?: string) => correo?.replace(/^(.).*@/, '$1…@')
export const activo = (t: Pick<ActividadMedio, 'estado'>) => t.estado === 'generando' || t.estado === 'en-fila'

export interface EscenaMedio { numero: number; texto: string; voz: string; id?: string }
