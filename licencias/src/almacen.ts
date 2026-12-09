/**
 * Qué ocupa el almacenamiento de R2 (`DESCARGAS`), por tipo: lo que el creador ve en Administrador → Nube
 * (`web/src/NubeAdmin.tsx`), junto a lo que cuesta, que da la analítica de Cloudflare (`server/nube-costos.ts`).
 *
 * Recorrer el bucket es una operación de clase A por cada mil archivos: se hace a lo más una vez cada 6 horas y se guarda
 * para todas las copias del Worker (`guardado`). Con `fresco`, se vuelve a contar ya. En el plan gratis cada petición hace
 * hasta 50 subpeticiones: se cuentan hasta `PAGINAS` mil archivos, y si hay más lo dice (`completo: false`).
 *
 * - `GET /comunidad/almacen` (solo el creador; `?fresco` lo vuelve a contar).
 */
import type { AlmacenR2 } from '../../shared/types.ts'
import { guardado } from './guardado.ts'
import type { Env } from './index.ts'

const CADA = 6 * 3600_000
const PAGINAS = 40

/** El tipo de un archivo del bucket, por dónde está y su extensión. */
export function grupoDe(llave: string): string {
  if (llave.startsWith('comunidad/')) {
    const ext = /\.([a-z0-9]+)$/.exec(llave)?.[1] ?? ''
    if (ext === 'modelo') return 'Modelos 3D'
    if (ext === 'estilo') return 'Estilos'
    if (ext === 'hilo') return 'Pruebas de los estilos'
    if (['mp4', 'webm', 'mov'].includes(ext)) return 'Videos de la comunidad'
    if (['png', 'jpg', 'webp', 'gif'].includes(ext)) return 'Imágenes de la comunidad'
    return 'Otros de la comunidad'
  }
  if (llave.startsWith('respaldos/')) return 'Respaldos (tu Fábrica en otra computadora)'
  if (llave.startsWith('anterior/')) return 'Versiones anteriores de La Fábrica'
  if (llave.startsWith('celular/')) return 'App del celular'
  if (/^La Fábrica-|^latest.*\.yml$|\.(exe|dmg|zip|AppImage|deb|blockmap)$/i.test(llave)) return 'Instaladores de La Fábrica'
  return 'Otros'
}

/** Junta los archivos por tipo, del que más ocupa al que menos. */
export function porGrupo(objetos: { key: string; size: number }[]): AlmacenR2['grupos'] {
  const grupos = new Map<string, { nombre: string; objetos: number; bytes: number }>()
  for (const o of objetos) {
    const nombre = grupoDe(o.key)
    const g = grupos.get(nombre) ?? { nombre, objetos: 0, bytes: 0 }
    g.objetos++
    g.bytes += o.size
    grupos.set(nombre, g)
  }
  return [...grupos.values()].sort((a, b) => b.bytes - a.bytes)
}

export function almacen(env: Pick<Env, 'DB' | 'DESCARGAS'>, fresco = false): Promise<AlmacenR2> {
  return guardado(
    env,
    'almacen',
    async () => {
      const objetos: { key: string; size: number }[] = []
      let cursor: string | undefined
      let paginas = 0
      do {
        const r = await env.DESCARGAS.list({ cursor, limit: 1000 })
        for (const o of r.objects) objetos.push({ key: o.key, size: o.size })
        cursor = r.truncated ? r.cursor : undefined
      } while (cursor && ++paginas < PAGINAS)
      const grupos = porGrupo(objetos)
      return { grupos, objetos: objetos.length, bytes: grupos.reduce((n, g) => n + g.bytes, 0), cuando: new Date().toISOString(), completo: !cursor }
    },
    fresco,
    CADA
  )
}
