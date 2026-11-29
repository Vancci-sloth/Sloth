/**
 * Varios paquetes de modelos 3D en una sola respuesta del cobro (`POST /comunidad/modelos/paquetes`), para que la app de
 * quien apoya baje los que usa en una petición y no en una por modelo (ADR 0031). Lo junta el Worker
 * (`licencias/src/comunidad.ts`) y lo separa la app (`server/modelos3d-comunidad.ts`).
 *
 * El formato: 4 bytes con el largo de la cabecera, la cabecera (JSON: la llave y el tamaño de cada paquete, en orden) y
 * los paquetes uno tras otro.
 */

export function juntarPaquetes(partes: { llave: string; bytes: Uint8Array }[]): Uint8Array {
  const cabeza = new TextEncoder().encode(JSON.stringify(partes.map((p) => ({ llave: p.llave, bytes: p.bytes.length }))))
  const todo = new Uint8Array(4 + cabeza.length + partes.reduce((n, p) => n + p.bytes.length, 0))
  new DataView(todo.buffer).setUint32(0, cabeza.length)
  todo.set(cabeza, 4)
  let desde = 4 + cabeza.length
  for (const p of partes) todo.set(p.bytes, desde), (desde += p.bytes.length)
  return todo
}

/** Los paquetes que trae, enteros: si llegó cortado, los que alcanzaron a llegar; si no es esto, ninguno. */
export function separarPaquetes(todo: Uint8Array): { llave: string; bytes: Uint8Array }[] {
  if (todo.length < 4) return []
  const largo = new DataView(todo.buffer, todo.byteOffset, todo.byteLength).getUint32(0)
  let cabeza: unknown
  try {
    cabeza = JSON.parse(new TextDecoder().decode(todo.subarray(4, 4 + largo)))
  } catch {
    return []
  }
  let desde = 4 + largo
  const partes: { llave: string; bytes: Uint8Array }[] = []
  for (const c of Array.isArray(cabeza) ? (cabeza as { llave?: unknown; bytes?: unknown }[]) : []) {
    if (typeof c?.llave !== 'string' || typeof c.bytes !== 'number' || !Number.isInteger(c.bytes) || c.bytes < 0 || desde + c.bytes > todo.length) break
    partes.push({ llave: c.llave, bytes: todo.subarray(desde, desde + c.bytes) })
    desde += c.bytes
  }
  return partes
}
