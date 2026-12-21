import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { guardar } from '../disco.ts'

interface SaldoProyecto {
  limite?: number
  gastado: number
  reservas: Record<string, number>
}

/** La comprobación y reserva son síncronas. Dos cuentas no pueden gastar el mismo saldo. */
export function presupuestos(carpeta: string) {
  const ruta = join(carpeta, 'presupuestos.json')
  const saldos = new Map<string, SaldoProyecto>()
  let bloqueado = false
  if (existsSync(ruta)) {
    try {
      const registros = JSON.parse(readFileSync(ruta, 'utf8'))
      if (!Array.isArray(registros)) throw new Error()
      for (const [id, saldo] of registros) {
        const valores = [saldo.gastado, ...(saldo.limite === undefined ? [] : [saldo.limite]), ...Object.values(saldo.reservas)]
        if (typeof id !== 'string' || valores.some((n) => !Number.isSafeInteger(n) || n < 0)) throw new Error()
        saldos.set(id, saldo)
      }
    } catch { bloqueado = true; saldos.clear() }
  }
  const leer = (hilo: string): SaldoProyecto => saldos.get(hilo) ?? { gastado: 0, reservas: {} }
  const guardarSaldo = (hilo: string, saldo: SaldoProyecto) => {
    if (bloqueado) throw new Error('No se pudo leer presupuestos.json. Revisa el archivo antes de gastar créditos.')
    const copia = new Map(saldos)
    copia.set(hilo, saldo)
    mkdirSync(carpeta, { recursive: true })
    guardar(ruta, JSON.stringify([...copia]))
    saldos.set(hilo, saldo)
  }
  const resumen = (hilo: string) => {
    const { limite, gastado, reservas } = leer(hilo)
    return { limite, gastado, pendiente: Object.values(reservas).reduce((a, b) => a + b, 0) }
  }
  return {
    resumen,
    fijar(hilo: string, limite?: number) {
      if (!hilo || (limite !== undefined && (!Number.isSafeInteger(limite) || limite < 0))) throw new Error('Escribe un tope de créditos válido.')
      guardarSaldo(hilo, { ...leer(hilo), limite })
      return resumen(hilo)
    },
    reservar(hilo: string, id: string, precio: number) {
      const { gastado, pendiente, limite } = resumen(hilo)
      const previo = leer(hilo)
      const total = gastado + pendiente + precio - (previo.reservas[id] ?? 0)
      if (limite !== undefined && total > limite) throw new Error('El pedido supera el presupuesto de ' + limite + ' créditos. No se envió.')
      guardarSaldo(hilo, { ...previo, reservas: { ...previo.reservas, [id]: precio } })
    },
    cerrar(hilo: string, id: string, cobrado: boolean) {
      const previo = leer(hilo)
      if (!Object.hasOwn(previo.reservas, id)) return
      const { [id]: precio, ...reservas } = previo.reservas
      guardarSaldo(hilo, { ...previo, gastado: previo.gastado + (cobrado ? precio : 0), reservas })
    }
  }
}
