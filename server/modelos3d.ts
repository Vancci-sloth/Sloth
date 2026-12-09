import { existsSync, type FSWatcher, readdirSync, readFileSync, statSync, watch } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, join, normalize, sep } from 'node:path'
import type { Biblioteca3D, Modelo3D } from '../shared/types.ts'
import { MODELO3D_CARD } from '../shared/modelos3d.ts'
import { largo } from './disco.ts'
import { servir } from './etapas.ts'
import { ejecutar } from './modelos3d-acciones.ts'

/**
 * La biblioteca de modelos 3D (`skills/modelos-3d`), para verla en La Fábrica: cada modelo (`modelos/<id>`) con su foto, su
 * giro, qué es y qué puede hacer, sus etiquetas y de qué video salió, y los tipos en que se agrupan (`categorias.json`); y
 * el visor 3D de todos (`visor/`, que arma `modelos.py visor`), donde la ficha gira el modelo de verdad. Solo se lee:
 * los videos la llenan con `modelos.py guardar` y el agente busca en ella antes de hacer uno. Quitarlo es borrar este archivo, sus líneas en `server/index.ts` y las marcadas
 * «modelos 3D» en `web/src`. Junto a los de la carpeta van los que instalaste de la comunidad (`comunidad`, que viven en la
 * memoria: `server/modelos3d-comunidad.ts`).
 */
export function modelos3d(
  raiz: string,
  opciones: { python?: () => string; sesiones?: () => { cardId?: string; modelo3d?: { resultado?: string } }[]; editado?: (id: string) => boolean; comunidad?: () => Modelo3D[] } = {}
) {
  const dir = join(raiz, 'modelos')
  /** La URL de un archivo de la vista, con su fecha: si se vuelve a sacar, cambia y el navegador no usa la vieja. */
  function url(id: string, archivo: string) {
    const ruta = join(dir, id, archivo)
    return existsSync(ruta) ? `/api/modelos3d/${id}/${archivo}?t=${Math.floor(statSync(ruta).mtimeMs)}` : undefined
  }

  const visor = join(raiz, 'visor')
  /** Los que trae el visor 3D, y su fecha: si se vuelve a armar, la dirección cambia. */
  function enElVisor() {
    try {
      const ruta = join(visor, 'lista.json')
      return { ids: new Set((JSON.parse(readFileSync(ruta, 'utf8')) as { ids: string[] }).ids), v: Math.floor(statSync(ruta).mtimeMs) }
    } catch {
      return { ids: new Set<string>(), v: 0 }
    }
  }

  /**
   * Si al visor le falta algún modelo, o uno cambió después de armarlo (o el visor de la skill), se vuelve a armar solo, de
   * fondo y uno a la vez: `modelos.py visor` tarda unos segundos y no vuelve a sacar ninguna vista. Así una biblioteca
   * guardada antes del visor lo tiene en cuanto se abre la sección. Si no sale (sin los módulos de los videos), no se
   * reintenta con los mismos modelos hasta que algo cambie; y si en 5 minutos no acabó, se le termina.
   */
  let armando = false
  let intentado = ''
  let reparandoVistas = false
  let vistasIntentado = ''
  function repararVistas(ids: string[]) {
    if (!opciones.python || armando || reparandoVistas) return
    const faltan = ids.filter((id) => !existsSync(join(dir, id, 'vista.webp')))
    if (!faltan.length) {
      vistasIntentado = ''
      return
    }
    const ultimo = Math.max(...faltan.map((id) => join(dir, id, 'modelo.json')).filter(existsSync).map((ruta) => statSync(ruta).mtimeMs))
    if (!Number.isFinite(ultimo)) return
    const firma = `${faltan.join(',')}@${Math.floor(ultimo)}`
    if (firma === vistasIntentado) return
    reparandoVistas = true
    vistasIntentado = firma
    void ejecutar(opciones.python(), ['-B', '-X', 'utf8', join(raiz, 'scripts', 'modelos.py'), 'reparar-vistas', ...faltan], raiz, { SLOTH_SKILLS: dirname(raiz) }, 5 * 60_000).finally(() => {
      reparandoVistas = false
      armada = null
    })
  }
  function alDia(ids: string[], v: number) {
    repararVistas(ids)
    if (!opciones.python || armando || reparandoVistas) return
    const archivos = [join(raiz, 'visor.tsx'), ...ids.map((id) => join(dir, id, `${id}.tsx`))]
    const ultimo = Math.max(...archivos.map((a) => (existsSync(a) ? statSync(a).mtimeMs : 0)))
    const conVisor = enElVisor()
    const firma = `${ids.join(',')}@${Math.floor(ultimo)}`
    if ((ids.every((id) => conVisor.ids.has(id)) && ultimo <= v) || firma === intentado) return
    armando = true
    intentado = firma
    void ejecutar(opciones.python(), ['-B', '-X', 'utf8', join(raiz, 'scripts', 'modelos.py'), 'visor'], raiz, { SLOTH_SKILLS: dirname(raiz) }, 5 * 60_000).finally(() => {
      armando = false
      armada = null
    })
  }

  function lista(): Modelo3D[] {
    if (!existsSync(dir)) return []
    const todos: Modelo3D[] = []
    const conVisor = enElVisor()
    // Los que creó el usuario en «Nuevo modelo»: tienen un chat de esa card cuyo resultado es el modelo.
    const creados = new Set((opciones.sesiones?.() ?? []).filter((s) => s.cardId === MODELO3D_CARD.id && s.modelo3d?.resultado).map((s) => s.modelo3d!.resultado!))
    for (const id of readdirSync(dir)) {
      try {
        const ficha = JSON.parse(readFileSync(join(dir, id, 'modelo.json'), 'utf8')) as Omit<Modelo3D, 'id' | 'vista' | 'giro' | 'vuelta' | 'visor'>
        const visor3d = conVisor.ids.has(id) ? `/api/modelos3d/visor/index.html?id=${encodeURIComponent(id)}&v=${conVisor.v}` : undefined
        const propia = url(id, 'vista.webp')
        // Una variante puede estar lista antes de que termine su render. Enseñamos la vista del modelo base mientras se repara,
        // para que la card siga siendo reconocible y no quede como un bloque vacío.
        const deBase = !propia && Array.isArray(ficha.usa) ? ficha.usa.map((base) => url(base, 'vista.webp')).find(Boolean) : undefined
        const procedencia = ficha.origen === 'importado' ? 'importado' : creados.has(id) ? 'creado' : 'video'
        todos.push({ ...ficha, id, vista: propia ?? deBase, giro: url(id, 'vista.webm'), vuelta: url(id, 'vuelta.webm'), visor: visor3d, procedencia, editado: opciones.editado?.(id) ?? false })
      } catch {
        // Una carpeta sin modelo.json (o a medio escribir) no es un modelo todavía.
      }
    }
    if (todos.length) alDia(todos.map((m) => m.id), conVisor.v)
    // Los más nuevos primero: lo último que se sumó es lo que más se busca.
    return todos.sort((a, b) => (b.actualizado ?? '').localeCompare(a.actualizado ?? '') || a.nombre.localeCompare(b.nombre))
  }

  function categorias(): Biblioteca3D['categorias'] {
    try {
      return JSON.parse(readFileSync(join(raiz, 'categorias.json'), 'utf8'))
    } catch {
      return []
    }
  }

  /**
   * La respuesta ya armada: leer las 103 fichas y mirar la fecha de 206 archivos tardaba más de 100 ms, y la página
   * nueva de «Modelos 3D» los esperaba. Se vuelve a armar cuando algo cambia en la biblioteca (un modelo que se guarda,
   * se importa o se borra, o `categorias.json`). Donde no se puede vigilar la carpeta, se arma en cada pedido. Y si cambió
   * cuántos hay (un modelo nuevo o importado, por si el aviso de la carpeta llega tarde), también: contarlos es una sola
   * lectura de la carpeta.
   */
  let armada: { b: Biblioteca3D; texto: string } | null = null
  let cuantos = -1
  let vigilante: FSWatcher | null = null
  function respuesta() {
    if (!vigilante) {
      try {
        vigilante = watch(largo(raiz), { recursive: true, persistent: false }, () => (armada = null)).on('error', () => {
          armada = null
          vigilante?.close()
          vigilante = null
        })
      } catch {
        // La carpeta aún no existe: sin guardar, hasta que exista.
      }
    }
    const ahora = existsSync(dir) ? readdirSync(dir).length : 0
    if (ahora !== cuantos) armada = null
    cuantos = ahora
    const local = armada ?? ((b: Biblioteca3D) => ({ b, texto: JSON.stringify(b) }))({ categorias: categorias(), modelos: lista() })
    if (vigilante) armada = local
    // Los de la comunidad cambian sin tocar la carpeta (al instalar, al acabarse el apoyo): se suman en cada pedido. Uno
    // tuyo con el mismo id manda, como en `modelos.py`.
    const tuyos = new Set(local.b.modelos.map((m) => m.id))
    const deLaComunidad = (opciones.comunidad?.() ?? []).filter((m) => !tuyos.has(m.id))
    return deLaComunidad.length ? JSON.stringify({ ...local.b, modelos: [...local.b.modelos, ...deLaComunidad] } satisfies Biblioteca3D) : local.texto
  }

  /** `GET /api/modelos3d`: los tipos y todos los modelos. `GET /api/modelos3d/<id>/vista.webp` (o `.webm`, o `vuelta.webm`): la foto, el vaivén o la vuelta entera de uno. */
  async function api(req: IncomingMessage, res: ServerResponse, pedido: URL): Promise<boolean> {
    const vista = /^\/api\/modelos3d\/([\w-]+)\/(vista\.(?:webp|webm)|vuelta\.webm)$/.exec(pedido.pathname)
    if (vista) return servir(req, res, join(dir, vista[1], vista[2]))
    // El visor 3D: su página, su código y los archivos de los modelos, sin salir de su carpeta.
    if (pedido.pathname.startsWith('/api/modelos3d/visor/')) {
      let ruta = ''
      try {
        ruta = decodeURIComponent(pedido.pathname.slice('/api/modelos3d/visor/'.length))
      } catch {
        // Un % mal escrito: no hay tal archivo.
      }
      const archivo = normalize(join(visor, ruta))
      // Solo archivos: una carpeta (o lo que no está) leída como archivo tumbaba el servidor.
      let esArchivo = false
      try {
        esArchivo = statSync(archivo, { throwIfNoEntry: false })?.isFile() ?? false
      } catch {
        // Una ruta que no puede ser (un byte nulo): no hay tal archivo.
      }
      if (!archivo.startsWith(visor + sep) || !esArchivo) {
        res.writeHead(404).end()
        return true
      }
      // El visor corre en sandbox (origen `null`): CORS permite cargar sus módulos/assets y la CSP lo confina a `/api/modelos3d/visor/`.
      const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'
      const raizVisor = req.headers.host ? `${proto}://${req.headers.host}/api/modelos3d/visor/` : "'self'"
      res.setHeader('access-control-allow-origin', '*')
      res.setHeader(
        'content-security-policy',
        `sandbox allow-scripts; default-src 'none'; script-src ${raizVisor} 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src ${raizVisor} 'unsafe-inline'; img-src ${raizVisor} data: blob:; connect-src ${raizVisor} data: blob:; worker-src ${raizVisor} blob:`
      )
      return servir(req, res, archivo, 'no-cache')
    }
    if (pedido.pathname !== '/api/modelos3d') return false
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(respuesta())
    return true
  }

  return { api, cerrar: () => vigilante?.close() }
}
