import { DECORACIONES, EFECTOS_PERFIL, type ColeccionPerfil, type Decoracion, type Efecto } from '../../shared/redes-perfil'
import type { Autor } from '../../shared/types'
import { api } from './api'

/**
 * Todo lo que se guarda de tu perfil pasa por aquí (las rutas, en `docs/agents/perfil-api.md`). Ninguna petición dice
 * de quién es: el servidor lo sabe por tu cuenta, así que nadie cambia el perfil de otro.
 */
const RUTA = '/api/comunidad/decoraciones'

/** Guarda lo que cambió de tu perfil; lo que no va, se queda como estaba. */
export const guardaPerfil = (cambios: Record<string, unknown>) => api<Autor>('/api/comunidad/perfil', cambios)

/** Sube la foto o el banner. Un GIF que pesa de más, el servidor de esta computadora lo reduce según `que`. */
export async function subeImagen(que: 'foto' | 'banner', imagen: Blob): Promise<{ llave: string; url: string }> {
  const r = await fetch(`/api/comunidad/archivo?tipo=${encodeURIComponent(imagen.type)}&que=${que}`, { method: 'POST', body: imagen })
  const j = (await r.json().catch(() => ({}))) as { llave?: string; url?: string; error?: string }
  if (!r.ok || !j.llave || !j.url) throw new Error(j.error ?? (que === 'foto' ? 'No se pudo subir tu foto.' : 'No se pudo subir tu banner.'))
  return { llave: j.llave, url: j.url }
}

/** `muestra`: es un inventario de ejemplo, no el de tu cuenta. */
export type Coleccion = ColeccionPerfil & { muestra?: boolean }

/**
 * Inventario de ejemplo, solo en la copia de desarrollo y solo mientras el servidor de la comunidad no tenga la tienda:
 * para ver cómo queda lo guardado. No va a la app compilada; en cuanto el servidor responda, manda lo suyo.
 */
let ejemplo: Coleccion = {
  muestra: true,
  saldo: 120,
  propias: ['felino', 'laurel', 'orbita', 'mariposas', 'auriculares', 'ef-luces', 'ef-nevada', 'ef-alas', 'ef-kitsune', 'ef-estrellas']
}
const sinTienda = (e: unknown) => !!import.meta.env.DEV && e instanceof Error && e.message === 'No existe'

export async function pideColeccion(): Promise<Coleccion> {
  try {
    return await api<ColeccionPerfil>(RUTA)
  } catch (e) {
    if (sinTienda(e)) return ejemplo
    throw e
  }
}

export async function compraArticulo(articulo: Decoracion | Efecto): Promise<Coleccion> {
  try {
    return await api<ColeccionPerfil>(RUTA, { articulo })
  } catch (e) {
    if (!sinTienda(e)) throw e
    // En la muestra la compra es de mentira: descuenta fichas y lo guarda hasta que recargues.
    const precio = [...DECORACIONES, ...EFECTOS_PERFIL].find((a) => a.id === articulo)?.precio ?? 0
    if (precio > ejemplo.saldo) throw new Error('Saldo insuficiente')
    if (!ejemplo.propias.includes(articulo)) ejemplo = { ...ejemplo, saldo: ejemplo.saldo - precio, propias: [...ejemplo.propias, articulo] }
    return ejemplo
  }
}

/** Pone o quita una favorita en tu cuenta. */
export const marcaFavorita = (articulo: Decoracion | Efecto, favorita: boolean) => api<ColeccionPerfil>(`${RUTA}/favorita`, { articulo, favorita })
