import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { alReiniciar, pagadoSinArchivo, type RegistroFlow } from '../../shared/flow.ts'
import { guardar } from '../disco.ts'

/**
 * El registro de los pedidos a Flow en disco (`data/flow/trabajos.json`, #33): su fase, su cuenta, su cobro y dónde
 * fallaron. La fila vive en memoria; esto es lo que queda si Sloth se apaga a medias. Al arrancar, lo que iba en camino
 * se cierra con `alReiniciar` (si su archivo ya está, lista; si pudo cobrarse, `incierto`), y un pedido igual a uno que
 * pudo pagarse sin dejar su MP4 no se repite sin permiso (`pagado`).
 *
 * Guarda los últimos `MAXIMO` pedidos de `DIAS` días, y las capturas de sus fallos (`fallos/<id>.png`), las últimas
 * `CAPTURAS`.
 */
const MAXIMO = 300
const DIAS = 30
const CAPTURAS = 20

export function registroFlow(carpeta: string, ahora = Date.now()) {
  const archivo = join(carpeta, 'trabajos.json')
  const fallos = join(carpeta, 'fallos')
  let lista: RegistroFlow[] = []
  try {
    lista = JSON.parse(readFileSync(archivo, 'utf8'))
  } catch {
    // Aún no se usó.
  }
  const escribir = () => {
    const desde = Date.now() - DIAS * 86_400_000
    lista = lista.filter((r) => r.cambio >= desde).slice(-MAXIMO)
    mkdirSync(dirname(archivo), { recursive: true })
    guardar(archivo, JSON.stringify(lista, null, 1))
  }
  // Lo que iba en camino cuando se apagó.
  let cerrados = 0
  lista = lista.map((r) => {
    const cerrado = alReiniciar(r, existeConHuella(r.salida, r.huella), ahora)
    if (cerrado !== r) cerrados++
    return cerrado
  })
  if (cerrados) escribir()

  return {
    /** Apunta (o pone al día) un pedido. */
    apuntar(r: RegistroFlow) {
      const i = lista.findIndex((x) => x.id === r.id)
      if (i >= 0) lista[i] = r
      else lista.push(r)
      escribir()
    },
    buscar: (id: string) => lista.find((r) => r.id === id),
    /** El último pedido igual (misma salida y huella) que pudo pagarse sin dejar su archivo. */
    pagado: (salida: string, huella: string) => lista.findLast((r) => r.salida === salida && r.huella === huella && pagadoSinArchivo(r)),
    /** Dónde va la captura del fallo de `id`. Borra las más viejas. */
    captura(id: string) {
      mkdirSync(fallos, { recursive: true })
      const viejas = readdirSync(fallos).filter((n) => n.endsWith('.png')).sort((a, b) => fechaDe(fallos, a) - fechaDe(fallos, b))
      for (const n of viejas.slice(0, Math.max(0, viejas.length - CAPTURAS + 1))) rmSync(join(fallos, n), { force: true })
      return join(fallos, `${id}.png`)
    }
  }
}

const fechaDe = (carpeta: string, nombre: string) => statSync(join(carpeta, nombre), { throwIfNoEntry: false })?.mtimeMs ?? 0

/** Si lo generado ya está en `salida`, con la huella del pedido. */
export function existeConHuella(salida: string, huella: string) {
  try {
    return existsSync(salida) && readFileSync(`${salida}.huella`, 'utf8') === huella
  } catch {
    return false
  }
}
