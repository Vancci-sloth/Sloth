/**
 * Lo que añade al cobro la carpeta `privado/` de la raíz, que no está en el repo público (su `LEEME.md`): sus rutas y los
 * avisos de Stripe que son suyos, con sus propios secretos. Sin ella el cobro va igual, así que se despliega desde una copia
 * que la tenga: si no, lo suyo deja de contestar.
 */
import type { Env } from './base.ts'

export interface ExtrasCobro {
  /** Lo que contesta a una ruta suya; `undefined` si no es suya. */
  rutas?(req: Request, env: Env, ctx: ExecutionContext, url: URL): Promise<Response | undefined>
  /** Un aviso de Stripe: `true` si era suyo y ya lo atendió. */
  avisoStripe?(env: Env, tipo: string, o: Record<string, unknown>): Promise<boolean>
}

async function cargar(): Promise<ExtrasCobro> {
  try {
    // @ts-ignore: sin privado/ no existe, y esbuild (wrangler) deja la importación sin resolver dentro de un try.
    return ((await import('../../privado/licencias.ts')) as { default: ExtrasCobro }).default
  } catch (e) {
    // Sin la carpeta, no la encuentra. Otro fallo de lo privado se anota (`wrangler tail`), y el cobro sigue sin ello.
    if (!/privado[\\/]licencias\.ts/.test(String(e))) console.error('privado/licencias.ts:', e)
    return {}
  }
}

let cargado: Promise<ExtrasCobro> | undefined
export const extras = () => (cargado ??= cargar())
