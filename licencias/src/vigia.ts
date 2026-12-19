/**
 * La vigía de Google Flow y AI Studio (ADR 0037), del lado del cobro. Cuando a la Sloth de un cliente le falla un paso
 * porque Google cambió su página, avisa aquí, y la Sloth del creador lo lee para abrir el hilo que lo arregla
 * (`server/vigia.ts`): así se entera aunque a él todavía no le haya fallado.
 *
 * Es anónimo. Llega lo de `SenalDeCliente` (`shared/vigia.ts`) y nada más, ya limpio en la app (`limpiarParaCobro`) y
 * otra vez aquí, por si acaso: sin correos, rutas ni enlaces con datos. No se guarda la clave, el correo ni la
 * computadora, solo un resumen de su `equipo` (`SAL`), para contar en cuántas pasó y poner su tope del día. Ni capturas,
 * ni texto de la página: el paso, lo que no encontró (`etiqueta`), la primera línea del error, la versión y el sistema.
 *
 * - `POST /vigia/senal` `{servicio, paso, etiqueta?, mensaje, version, so}`: entra quien entra a las voces (una cuenta
 *   o un apoyo activos en una computadora que los usa, o el creador: `quien` de `voz.ts`). Da `{ok: true}` también
 *   pasado el tope (`AL_DIA` por computadora), y la de más no se guarda: la app no tiene por qué reintentar.
 * - `GET /vigia/senales?desde=<ms>`: solo el creador. Una fila por servicio, paso y etiqueta de las últimas `VENTANA`,
 *   con en cuántas computadoras (`equipos`) y cuántas veces pasó, y el mensaje, la versión y el sistema de la última;
 *   solo las que tuvieron alguna después de `desde`, de la más reciente a la más vieja.
 *
 * En D1, `vigia_senales` (migración 0045). El cron de cada mañana borra lo de más de `GUARDAR` (`olvidarSenales`).
 */
import { limpiarParaCobro, type SenalDeCliente, type SenalDeClientes } from '../../shared/vigia.ts'
import { DIA, EQUIPO, Rechazo, cuerpo, delCreador, json, resumen, type Env } from './base.ts'
import { quien } from './voz.ts'

/** Las señales que se guardan de cada computadora en un día; las de más se reciben y se tiran. */
export const AL_DIA = 30
/** Lo que el creador mira hacia atrás. */
export const VENTANA = 2 * DIA
/** Lo que se guarda. */
export const GUARDAR = 14 * DIA
/** Las filas que le llegan al creador, como mucho. */
export const GRUPOS = 50
/** Va antes del `equipo` al resumirlo: el de aquí no se cruza con los de otras tablas. */
const SAL = 'sloth-vigia:'
const LARGO = { paso: 80, etiqueta: 200, mensaje: 300, version: 20, so: 12 }

/** Un campo de texto, limpio otra vez (correos, rutas, enlaces con datos y lo que no se imprime) y a su largo. */
const texto = (valor: unknown, largo: number) => (typeof valor === 'string' ? limpiarParaCobro(valor.replace(/[\u0000-\u001f\u007f]/g, ' '), largo) : '')

/** Lo que mandó la app, revisado: 400 si no es de un servicio que se vigila o le falta el paso o el mensaje. */
export function senalDe(c: Record<string, unknown>): SenalDeCliente {
  const servicio = c.servicio
  if (servicio !== 'flow' && servicio !== 'aistudio') throw new Rechazo(400, 'Ese servicio no lo vigila Sloth.')
  const s: SenalDeCliente = { servicio, paso: texto(c.paso, LARGO.paso), mensaje: texto(c.mensaje, LARGO.mensaje), version: texto(c.version, LARGO.version), so: texto(c.so, LARGO.so) }
  if (!s.paso || !s.mensaje) throw new Rechazo(400, 'Falta el paso o el mensaje.')
  const etiqueta = texto(c.etiqueta, LARGO.etiqueta)
  return etiqueta ? { ...s, etiqueta } : s
}

/** Anota la señal si su computadora (`?7`) lleva menos de `?10` desde `?9`: contar y anotar es un solo paso, como `CUPO`. */
const ANOTAR = `INSERT INTO vigia_senales (servicio, paso, etiqueta, mensaje, version, so, equipo, cuando)
  SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8 WHERE (SELECT COUNT(*) FROM vigia_senales WHERE equipo = ?7 AND cuando > ?9) < ?10`

/** La última de cada grupo es la de `id` más alto: crece con cada una que llega. */
const AGRUPAR = `WITH g AS (
  SELECT servicio, paso, etiqueta, COUNT(DISTINCT equipo) AS equipos, COUNT(*) AS veces, MIN(cuando) AS primera, MAX(cuando) AS ultima, MAX(id) AS id
  FROM vigia_senales WHERE cuando > ?1 GROUP BY servicio, paso, etiqueta HAVING MAX(cuando) > ?2)
SELECT g.servicio, g.paso, g.etiqueta, s.mensaje, s.version, s.so, g.equipos, g.veces, g.primera, g.ultima
FROM g JOIN vigia_senales s ON s.id = g.id ORDER BY g.ultima DESC, g.id DESC LIMIT ?3`

type Grupo = Omit<SenalDeClientes, 'etiqueta'> & { etiqueta: string | null }

export async function vigia(req: Request, env: Env, url: URL): Promise<Response> {
  if (req.method === 'POST' && url.pathname === '/vigia/senal') return json(await recibir(req, env))
  if (req.method === 'GET' && url.pathname === '/vigia/senales') {
    if (!delCreador(req, env)) throw new Rechazo(401, 'Esto solo lo ve el creador de Sloth.')
    return json({ senales: await senales(env, Number(url.searchParams.get('desde')) || 0) })
  }
  throw new Rechazo(404, 'No existe')
}

async function recibir(req: Request, env: Env, ahora = Date.now()): Promise<{ ok: true }> {
  await quien(req, env, 'mandó una señal de la vigía').catch((e) => {
    throw e instanceof Rechazo && e.status === 401 ? new Rechazo(401, 'Para avisar de un fallo, entra con tu clave de Sloth.') : e
  })
  const s = senalDe(await cuerpo(req))
  // `quien` ya revisó la computadora de los demás; el creador puede no mandarla, y entonces sus pruebas cuentan como una.
  const equipo = req.headers.get('x-sloth-equipo') ?? ''
  const de = await resumen(SAL + (EQUIPO.test(equipo) ? equipo : 'creador'))
  await env.DB.prepare(ANOTAR)
    .bind(s.servicio, s.paso, s.etiqueta ?? null, s.mensaje, s.version, s.so, de, ahora, ahora - DIA, AL_DIA)
    .run()
  return { ok: true }
}

/**
 * Lo que ve el creador (ver la cabecera). Sin nada nuevo desde `desde` no agrupa: lee una sola fila del índice, así que
 * preguntar seguido no gasta lecturas de D1 mientras nadie falle.
 */
export async function senales(env: Env, desde: number, ahora = Date.now()): Promise<SenalDeClientes[]> {
  const nueva = await env.DB.prepare('SELECT MAX(cuando) AS n FROM vigia_senales').first<{ n: number | null }>()
  if (!nueva?.n || nueva.n <= desde) return []
  const { results } = await env.DB.prepare(AGRUPAR).bind(ahora - VENTANA, desde, GRUPOS).all<Grupo>()
  return results.map(({ etiqueta, ...g }) => (etiqueta ? { ...g, etiqueta } : g))
}

/** Lo de más de `GUARDAR` se borra: cada mañana, con el cron. */
export const olvidarSenales = (env: Env, ahora = Date.now()) => env.DB.prepare('DELETE FROM vigia_senales WHERE cuando < ?').bind(ahora - GUARDAR).run()
