import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { activo } from '../../shared/actividad-medios.ts'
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
  let error: string | undefined
  if (existsSync(archivo)) {
    try {
      lista = JSON.parse(readFileSync(archivo, 'utf8'))
      if (!Array.isArray(lista) || lista.some((r) => !r?.id || typeof r.salida !== 'string')) throw new Error()
    } catch {
      lista = []
      error = 'No se pudo leer el historial de Flow. Revisa flow/trabajos.json antes de generar.'
    }
  }
  const retomar: RegistroFlow[] = []
  const recuperar: RegistroFlow[] = []
  const escribir = () => {
    const desde = Date.now() - DIAS * 86_400_000
    const conservar = (r: RegistroFlow) => activo(r) || pagadoSinArchivo(r)
    const ultimos = lista.filter((r) => !conservar(r) && r.cambio >= desde).slice(-MAXIMO)
    lista = lista.filter((r) => conservar(r) || ultimos.includes(r))
    mkdirSync(dirname(archivo), { recursive: true })
    guardar(archivo, JSON.stringify(lista, null, 1))
  }
  // Lo que iba en camino cuando se apagó.
  let cerrados = 0
  lista = lista.map((r) => {
    const cerrado = alReiniciar(r, existeConHuella(r.salida, r.huella), ahora)
    if (cerrado !== r) {
      cerrados++
      if (cerrado.estado === 'error' && r.pendiente && r.fase === 'turno' && ahora - r.creado < 24 * 3600_000) retomar.push(r)
      if (cerrado.estado === 'error' && r.proyecto && r.tarjeta && r.fase === 'descargar' && ahora - r.creado < 24 * 3600_000) recuperar.push(r)
      delete cerrado.pendiente
    }
    return cerrado
  })
  if (cerrados) escribir()

  return {
    /** Apunta (o pone al día) un pedido. */
    error,
    apuntar(r: RegistroFlow) {
      if (error) throw new Error(error)
      const i = lista.findIndex((x) => x.id === r.id)
      if (i >= 0) lista[i] = r
      else lista.push(r)
      escribir()
    },
    retomar, recuperar,
    todos: () => lista.slice(),
    buscar: (id: string) => lista.find((r) => r.id === id),
    /** El último pedido igual (misma salida y huella) que pudo pagarse sin dejar su archivo. */
    pagado: (salida: string, huella: string, hilo?: string) => lista.findLast((r) => (r.salida === salida || (!!hilo && r.hilo === hilo)) && r.huella === huella && pagadoSinArchivo(r)),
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
