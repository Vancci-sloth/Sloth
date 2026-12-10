/**
 * El enlace del QR de Opciones → Tu celular (`enlaceDe` en `server/celular.ts`): `slothmovil://conectar?d=<ip:puerto>,…&llave=…`.
 * Sin dependencias de React Native: lo prueba `enlace.test.ts`.
 */

export interface Destino {
  /** `http://ip:puerto`, en el orden en que se prueban. */
  direcciones: string[]
  llave: string
}

/** `192.168.1.5:4849`, `http://192.168.1.5:4849/` o `192.168.1.5` → `http://192.168.1.5:4849`. Vacía si no parece una dirección. */
export function normalizarDireccion(texto: string, puerto = 4849): string {
  let t = texto.trim().replace(/\/+$/, '')
  if (!t) return ''
  if (!/^https?:\/\//i.test(t)) t = `http://${t}`
  try {
    const u = new URL(t)
    if (!u.hostname) return ''
    // URL quita el puerto por defecto (80 en http, 443 en https): si venía escrito, se respeta.
    const escrito = /^[^/?#]*:(\d+)$/.exec(t.replace(/^https?:\/\//i, '').split(/[/?#]/)[0])?.[1]
    return `${u.protocol}//${u.hostname}:${u.port || (escrito ? Number(escrito) : puerto)}`
  } catch {
    return ''
  }
}

/** Lo que trae un QR o un enlace pegado; `null` si no es de Sloth. */
export function leerEnlace(texto: string): Destino | null {
  const m = /^slothmovil:\/\/conectar\?(.*)$/i.exec(texto.trim())
  if (!m) return null
  const params = new URLSearchParams(m[1])
  const llave = params.get('llave') ?? ''
  const direcciones = (params.get('d') ?? '')
    .split(',')
    .map((d) => normalizarDireccion(d))
    .filter(Boolean)
  return llave && direcciones.length ? { direcciones, llave } : null
}

/**
 * Si un enlace que llega de fuera (el QR leído con la cámara, pero también cualquier página, mensaje u otra app) conecta
 * sin preguntar: solo si es la computadora con la que ya estás, con su misma llave. Si no, un enlace ajeno cambiaba en
 * silencio tu computadora por la de otro, y tu voz, tus fotos y lo que pides le llegaban a él.
 */
export const conectaSinPreguntar = (destino: Destino, actual: { llave: string } | null | undefined) => !!actual && actual.llave === destino.llave

/** Las direcciones de un enlace, para decir a dónde se va a conectar: `192.168.1.20:4849, 100.64.0.7:4849`. */
export const lugaresDe = (destino: Destino) => destino.direcciones.map((d) => d.replace(/^https?:\/\//, '')).join(', ')

/** La dirección del WebSocket de Sloth desde la de la API. */
export const wsDe = (base: string, llave: string) => `${base.replace(/^http/, 'ws')}/ws?llave=${encodeURIComponent(llave)}`

/** Una ruta de la API con la llave, para lo que no deja poner cabeceras: un video, una imagen, una descarga. */
export function conLlave(base: string, llave: string, ruta: string): string {
  if (/^https?:\/\//i.test(ruta)) {
    try {
      // Nunca mandar la llave de tu computadora a otro origen distinto de `base`.
      if (new URL(ruta).origin !== new URL(base).origin) return ruta
    } catch {
      return ruta
    }
    return `${ruta}${ruta.includes('?') ? '&' : '?'}llave=${encodeURIComponent(llave)}`
  }
  const url = `${base}${ruta.startsWith('/') ? '' : '/'}${ruta}`
  return `${url}${url.includes('?') ? '&' : '?'}llave=${encodeURIComponent(llave)}`
}
