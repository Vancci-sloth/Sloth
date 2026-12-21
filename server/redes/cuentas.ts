import { randomUUID } from 'node:crypto'
import { PRINCIPAL, type Publicacion, type RedId } from '../../shared/types.ts'

/**
 * Varias cuentas por red: cada red tiene su lista (la principal primero) y una por defecto. Cada cuenta tiene su sesión
 * aparte (en TikTok, su perfil del navegador; en Instagram, su token en la nube) y su calendario: la cola, los huecos del
 * ritmo y lo hecho van por cuenta. Lo de antes de que hubiera varias (`cuentas: { tiktok: '@yo' }` y las publicaciones
 * sin `cuenta`) es de la principal, que conserva su sesión de siempre: nadie tiene que volver a entrar.
 */

/** Una cuenta en `data/redes/redes.json`: su nombre (el tuyo, puede ir vacío) y con quién quedó la sesión. */
export interface CuentaGuardada {
  id: string
  nombre: string
  cuenta: string | null
}

export type Cuentas = Partial<Record<RedId, CuentaGuardada[]>>

const ID = /^[a-z0-9]{1,24}$/
/** Lo más largo que puede ser el nombre de una cuenta. */
export const NOMBRE_MAX = 40

/** La cuenta de una publicación: sin `cuenta`, la principal (lo que ya estaba en la cola sigue yendo a la de siempre). */
export const cuentaDe = (p: Pick<Publicacion, 'cuenta'>) => p.cuenta ?? PRINCIPAL

/** Es de esa red y esa cuenta. */
export const deLaCuenta = (p: Pick<Publicacion, 'red' | 'cuenta'>, red: RedId, cuenta: string) => p.red === red && cuentaDe(p) === cuenta

/**
 * Las cuentas guardadas, en la forma de ahora. Las de antes eran una por red (`{ tiktok: '@yo', instagram: null }`): pasan
 * a ser la principal de su red, con la misma sesión. Lo que no se entiende se deja fuera; cada red lleva su principal.
 */
export function migrarCuentas(crudo: unknown): Cuentas {
  const salida: Cuentas = {}
  if (!crudo || typeof crudo !== 'object' || Array.isArray(crudo)) return salida
  for (const [red, valor] of Object.entries(crudo as Record<string, unknown>)) {
    let lista: CuentaGuardada[] = []
    if (typeof valor === 'string' || valor === null) lista = [{ id: PRINCIPAL, nombre: '', cuenta: valor }]
    else if (Array.isArray(valor))
      for (const c of valor) {
        if (!c || typeof c !== 'object') continue
        const { id, nombre, cuenta } = c as Record<string, unknown>
        if (typeof id !== 'string' || !ID.test(id) || lista.some((x) => x.id === id)) continue
        lista.push({ id, nombre: typeof nombre === 'string' ? nombre.slice(0, NOMBRE_MAX) : '', cuenta: typeof cuenta === 'string' ? cuenta : null })
      }
    salida[red as RedId] = conPrincipal(lista)
  }
  return salida
}

/** La lista con la principal delante, creándola si falta. */
export function conPrincipal(lista: CuentaGuardada[] = []): CuentaGuardada[] {
  const principal = lista.find((c) => c.id === PRINCIPAL) ?? { id: PRINCIPAL, nombre: '', cuenta: null }
  return [principal, ...lista.filter((c) => c.id !== PRINCIPAL)]
}

/** La de por defecto guardada, si sigue en la lista; si no, la principal. */
export const defectoDe = (lista: CuentaGuardada[], guardada?: string) => (guardada && lista.some((c) => c.id === guardada) ? guardada : PRINCIPAL)

/** El nombre con que se enseña una cuenta: el tuyo; si no le pusiste, con quién está la sesión; si no, «Cuenta N». */
export function nombreDe(lista: CuentaGuardada[], id: string) {
  const i = lista.findIndex((c) => c.id === id)
  const c = lista[i]
  return c?.nombre.trim() || c?.cuenta || `Cuenta ${i < 0 ? lista.length + 1 : i + 1}`
}

/** Un id nuevo, que no esté en la lista: corto, para la carpeta de su perfil y el nombre de su página. */
export function idNuevo(lista: CuentaGuardada[]) {
  for (;;) {
    const id = randomUUID().replace(/-/g, '').slice(0, 8)
    if (id !== PRINCIPAL && !lista.some((c) => c.id === id)) return id
  }
}

/** El nombre que escribiste, limpio: sin saltos ni espacios de más, y no más largo que `NOMBRE_MAX`. */
export const limpiarNombre = (nombre: unknown) => (typeof nombre === 'string' ? nombre.replace(/\s+/g, ' ').trim().slice(0, NOMBRE_MAX) : '')

/**
 * En qué cuenta va un video que programas en una red: la que elegiste si está conectada; si no, la de por defecto si lo
 * está; si no, la primera conectada. `undefined` si la red no tiene ninguna.
 */
export function elegirCuenta(conectadas: string[], defecto: string, pedida?: string) {
  if (pedida && conectadas.includes(pedida)) return pedida
  return conectadas.includes(defecto) ? defecto : conectadas[0]
}

/** Las horas que ya tiene una cuenta, sin lo que falló ni lo de `sin` (lo que se va a mover). */
export function ocupadasDe(publicaciones: Publicacion[], red: RedId, cuenta: string, sin = new Set<Publicacion>()) {
  return publicaciones.filter((p) => deLaCuenta(p, red, cuenta) && p.cuando && p.estado !== 'error' && !sin.has(p)).map((p) => p.cuando!)
}
