/**
 * Lo que añade la carpeta `privado/` de la raíz, que no está en el repo público (su `LEEME.md`): un plan de pago con sus
 * modelos (el proveedor `sloth`), sus rutas `/api/…` y sus imágenes. Sin ella ese proveedor no tiene modelos ni arranca, y
 * todo lo demás va igual. `server/index.ts` la carga al arrancar (`cargarExtras`); los demás la leen al usarla
 * (`extras`), nunca al cargar su módulo: lo privado importa módulos de aquí.
 */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { CuentaClaude, Model } from '../shared/types.ts'
import type { AgentOptions, AgentRun } from './agent.ts'
import type { OtraApi } from './otra-api.ts'

/** Tu cuenta de Sloth (clave y equipo) o la llave del creador. */
export type Credencial = { clave: string; equipo: string } | { llave: string }

/** Un modelo de imagen del plan, con su prefijo (`sloth:…`). Los que no editan solo crean imágenes nuevas. */
export interface ImagenDelPlan {
  id: string
  edita: boolean
}

export interface ExtrasServidor {
  /** El proveedor `sloth`: sus hilos son Claude Code contra otra API (`api`), como los de `server/otra-api.ts`. */
  plan?: {
    start(opts: AgentOptions): AgentRun
    cuenta(fresco?: boolean): Promise<CuentaClaude>
    modelos(): Promise<Model[]>
    api: OtraApi
    imagenes: ImagenDelPlan[]
    /** Una imagen con uno de `imagenes`; con `referencia` (una ruta), la edita. Devuelve sus bytes. */
    imagen(modelo: string, prompt: string, formato: string, referencia?: string): Promise<Uint8Array>
  }
  /** Al arrancar: con qué cuenta de Sloth se entra y a quién avisar cuando su catálogo de modelos cambia. */
  conectar?(d: { credencial(): Promise<Credencial | undefined>; cambio(): void }): void
  /** Sus rutas de `/api/…`: `true` si la petición era suya. */
  rutas?(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean>
  /** Solo en desarrollo: un cobro en esta computadora, con su comunidad (`SLOTH_COMUNIDAD_LOCAL=1`, `server/comunidad.ts`). */
  cobroLocal?(): { url: string; token: string } | undefined
}

/**
 * La carpeta de la app (el repo, en desarrollo), para lo que `privado/` guarda en `data/`. Desde aquí y no desde su
 * propio archivo: compilado, todo el servidor es un solo `server/index.mjs`, y una ruta relativa a `privado/server/`
 * saldría de la app.
 */
export const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export let extras: ExtrasServidor = {}

/** Para las pruebas. */
export const ponerExtras = (e: ExtrasServidor) => void (extras = e)

export async function cargarExtras(): Promise<ExtrasServidor> {
  try {
    // @ts-ignore: sin privado/ no existe, y esbuild (`npm run compilar`) deja la importación sin resolver dentro de un try.
    extras = ((await import('../privado/servidor.ts')) as { default: ExtrasServidor }).default
  } catch (e) {
    const falta = (e as NodeJS.ErrnoException).code === 'ERR_MODULE_NOT_FOUND' && /privado[\\/]servidor\.ts/.test(String(e))
    if (!falta) throw e
  }
  return extras
}
