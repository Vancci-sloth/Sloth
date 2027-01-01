/** Rutas HTTP de agentes, cuentas, accesos con llave, límites, requisitos y opciones (`server/index.ts`). */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { PROVEEDORES, proveedorDe, type Proveedor } from '../shared/providers.ts'
import type { Card } from '../shared/types.ts'
import { cambiarAcceso } from './acceso.ts'
import { actualizarAgentes, agentesAlDia, asegurarAgente, estadoAgentes } from './agentes.ts'
import { elegirNavegador, navegadorDeFuera } from './chromium.ts'
import { conectarCodex, cuentaCodex, limitesCodex, quitarPerfilCodex, salirCodex, usarPerfilCodex } from './cuenta-codex.ts'
import { cancelarOpenCode, conectarOpenCode, cuentaOpenCode, limitesOpenCode, quitarCuentaOpenCode, usarCuentaOpenCode } from './cuenta-opencode.ts'
import { conectarClaude, cuentaClaude, limitesClaude, quitarPerfilClaude, salirClaude, usarPerfilClaude } from './cuenta.ts'
import { cuerpo as body, json as send } from './http.ts'
import { limitesMuse } from './muse.ts'
import { guardarMeta, guardarYoutube, opciones } from './opciones.ts'
import { permitirTodo } from './permisos.ts'
import { ORIGINAL, perfilesAgente } from './perfiles-agentes.ts'
import { OTROS, sinLimites } from './proveedores.ts'
import { instalar, requisitos } from './requisitos.ts'
import type { Sessions } from './sessions.ts'
import { guardarSobreTi, sobreTi } from './sobre-ti.ts'
import { type Agente, version } from './version.ts'

export interface CtxAgentes {
  app: string
  cards(): Card[]
  sessions: Sessions
  remoto(req: IncomingMessage): boolean
  pedirModelos(): void
  usoAgente(p: Proveedor): Promise<unknown>
}

export function rutasAgentes(ctx: CtxAgentes) {
  const { app, cards, sessions, remoto, pedirModelos, usoAgente } = ctx

  return async function atenderAgentes(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname
    const method = req.method ?? 'GET'

    if (path === '/api/actividad-agentes' && method === 'GET') {
      const p = url.searchParams.get('agente') as Proveedor
      return PROVEEDORES.includes(p) ? send(res, 200, await usoAgente(p)) : send(res, 400, { error: 'Ese agente no existe.' })
    }

    if (path === '/api/opciones' && method === 'GET') {
      send(res, 200, opciones())
      return true
    }

    // Opciones → Permisos: «Permitir todo» encendido o apagado.
    if (path === '/api/opciones/permisos' && method === 'POST') {
      const { todo } = await body<{ todo: boolean }>(req)
      permitirTodo(todo === true)
      send(res, 200, opciones())
      return true
    }

    // El navegador donde se entra con Google (`server/chromium.ts`): cuál se usa y, con POST, el que eliges (`null`: el de siempre).
    if (path === '/api/navegador-de-fuera' && method === 'GET') return send(res, 200, navegadorDeFuera()), true
    if (path === '/api/navegador-de-fuera' && method === 'POST') {
      const { exe } = await body<{ exe: string | null }>(req)
      try {
        elegirNavegador(typeof exe === 'string' && exe ? exe : null)
        send(res, 200, navegadorDeFuera())
      } catch (error) {
        send(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }

    if (path === '/api/codex/cuenta' && method === 'GET') {
      send(res, 200, await cuentaCodex())
      return true
    }
    if (path === '/api/codex/conectar' && method === 'POST') {
      const { perfil } = await body<{ perfil?: string }>(req)
      const id = perfil ?? perfilesAgente('codex').leer().activa
      if (id !== 'nueva' && sessions.cuentaOcupada('codex', id)) return send(res, 409, { error: 'Espera a que acaben los hilos de esta cuenta de ChatGPT.' }), true
      send(res, 200, await conectarCodex(remoto(req), perfil))
      pedirModelos()
      return true
    }
    if (path === '/api/codex/salir' && method === 'POST') {
      if (sessions.cuentaOcupada('codex', perfilesAgente('codex').leer().activa)) return send(res, 409, { error: 'Espera a que acaben los hilos de esta cuenta de ChatGPT.' }), true
      try {
        send(res, 200, await salirCodex())
        pedirModelos()
      } catch (error) {
        send(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }

    // La cuenta de OpenCode (`server/cuenta-opencode.ts`): mirarla, conectar otra, dejar de esperar al navegador, usar otra
    // de las conectadas o quitarla. Sus modelos dependen de la cuenta: cada cambio los vuelve a pedir.
    const oc = /^\/api\/opencode\/(cuenta|conectar|cancelar|usar|quitar)$/.exec(path)
    if (oc && method === (oc[1] === 'cuenta' ? 'GET' : 'POST')) {
      try {
        const id = oc[1] === 'usar' || oc[1] === 'quitar' ? (await body<{ id: string }>(req)).id : ''
        const { cambio, ...cuenta } = await { cuenta: cuentaOpenCode, conectar: conectarOpenCode, cancelar: cancelarOpenCode, usar: () => usarCuentaOpenCode(id), quitar: () => quitarCuentaOpenCode(id) }[oc[1] as 'cuenta']()
        send(res, 200, cuenta)
        if (cambio || id) pedirModelos()
      } catch (error) {
        send(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }

    // La cuenta de los demás agentes (`server/proveedores.ts`): mirarla (`?fresco` vuelve a mirar), conectarla, dejar de
    // esperarla, quitarla, darle las llaves de Sloth (`{usar}`) o, con varias cuentas, usar o quitar una (`{id}`).
    const otro = /^\/api\/(\w+)\/(cuenta|conectar|cancelar|salir|llaves|usar|quitar)$/.exec(path)
    const o = otro && OTROS[otro[1] as Proveedor]
    if (otro && o && method === (otro[2] === 'cuenta' ? 'GET' : 'POST')) {
      try {
        const datos = otro[2] === 'llaves' || otro[2] === 'usar' || otro[2] === 'quitar' ? await body<{ usar?: boolean; id?: string }>(req) : {}
        const { llaves, usar, quitar } = o
        const id = String(datos.id ?? '')
        const hacer = {
          cuenta: () => o.cuenta(url.searchParams.has('fresco')),
          conectar: o.conectar && (() => o.conectar!(remoto(req))),
          cancelar: o.cancelar,
          salir: o.salir,
          llaves: llaves && (() => llaves(!!datos.usar)),
          usar: usar && (() => usar(id)),
          quitar: quitar && (() => quitar(id))
        }[otro[2] as 'cuenta']
        if (!hacer) throw new Error('Este agente no admite eso.')
        send(res, 200, await hacer())
        if (otro[2] !== 'cuenta' || url.searchParams.has('fresco')) pedirModelos()
      } catch (error) {
        send(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }

    // `meta` es un token, no una llave, pero llega igual: `{ llave }`.
    const op = /^\/api\/opciones\/(youtube|meta)$/.exec(path)
    if (op && method === 'POST') {
      const { llave } = await body<{ llave: string | null }>(req)
      try {
        send(res, 200, await { youtube: guardarYoutube, meta: guardarMeta }[op[1] as 'youtube' | 'meta'](llave?.trim() || null))
      } catch (error) {
        send(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }

    // `?fresco` (Opciones) vuelve a mirar; sin él vale lo último que se vio bien.
    if (path === '/api/claude/cuenta' && method === 'GET') {
      send(res, 200, await cuentaClaude(app, url.searchParams.has('fresco')))
      return true
    }

    if (path === '/api/claude/conectar' && method === 'POST') {
      const { perfil } = await body<{ perfil?: string }>(req)
      const id = perfil ?? perfilesAgente('claude').leer().activa
      if (id !== 'nueva' && sessions.cuentaOcupada('claude', id)) return send(res, 409, { error: 'Espera a que acaben los hilos de esta cuenta de Claude.' }), true
      send(res, 200, await conectarClaude(app, remoto(req), perfil))
      return true
    }

    // Las cuentas de Claude o de ChatGPT (`server/perfiles-agentes.ts`): cuáles hay, cuál usan los hilos nuevos, quitar una.
    const cuentasDe = /^\/api\/(claude|codex)\/perfiles$/.exec(path)
    if (cuentasDe && (method === 'GET' || method === 'POST')) {
      const p = cuentasDe[1] as 'claude' | 'codex'
      if (method === 'GET') return send(res, 200, perfilesAgente(p).leer()), true
      const { usar, quitar } = await body<{ usar?: string; quitar?: string }>(req)
      try {
        if (usar) (p === 'claude' ? usarPerfilClaude : usarPerfilCodex)(usar)
        if (quitar) {
          if (sessions.cuentaOcupada(p, quitar)) throw new Error('Espera a que acaben los hilos de esa cuenta.')
          ;(p === 'claude' ? quitarPerfilClaude : quitarPerfilCodex)(quitar)
          sessions.soltarQuietos(p, quitar)
        }
      } catch (error) {
        return send(res, 400, { error: error instanceof Error ? error.message : String(error) }), true
      }
      pedirModelos()
      return send(res, 200, perfilesAgente(p).leer()), true
    }

    // Las otras cuentas de Claude con que puede seguir un hilo que llegó al límite de la suya (`LimiteClaude.tsx`).
    const cuentaHilo = /^\/api\/sessions\/([\w-]+)\/cuenta-claude$/.exec(path)
    if (cuentaHilo && (method === 'GET' || method === 'POST')) {
      const meta = sessions.meta(cuentaHilo[1])
      if (!meta || proveedorDe(meta.model) !== 'claude') return send(res, 404, { error: 'Este hilo no es de Claude.' }), true
      if (method === 'POST') {
        try {
          const pide = String((await body<{ id?: string }>(req)).id ?? '')
          sessions.cambiarCuentaClaude(meta.id, pide === 'activa' ? perfilesAgente('claude').leer().activa : pide)
        } catch (error) {
          return send(res, 400, { error: error instanceof Error ? error.message : String(error) }), true
        }
        return send(res, 200, {}), true
      }
      const suya = meta.perfilClaude ?? ORIGINAL
      const { perfiles } = perfilesAgente('claude').leer()
      const otras = perfiles.filter((c) => c.id !== suya && c.quien && !c.bloqueado).map((c) => ({ id: c.id, quien: c.quien! }))
      return send(res, 200, { alternativas: suya === ORIGINAL ? otras : [{ id: ORIGINAL, quien: 'La cuenta original' }, ...otras] }), true
    }

    if (path === '/api/claude/salir' && method === 'POST') {
      if (sessions.cuentaOcupada('claude', perfilesAgente('claude').leer().activa)) return send(res, 409, { error: 'Espera a que acaben los hilos de esta cuenta de Claude.' }), true
      send(res, 200, await salirClaude(app))
      return true
    }

    // Pagar con la cuenta o con una llave de API (`server/acceso.ts`). Devuelve la cuenta como queda.
    const acceso = /^\/api\/(claude|codex|deepseek|openrouter|freellmapi|ollama|gemini)\/acceso$/.exec(path)
    if (acceso && method === 'POST') {
      const { api, llave, direccion } = await body<{ api: boolean; llave?: string | null; direccion?: string }>(req)
      const p = acceso[1] as Proveedor
      try {
        await cambiarAcceso(p, !!api, llave, direccion)
        const soloLlave = OTROS[p]?.como === 'llave'
        send(res, 200, await (p === 'codex' ? cuentaCodex() : soloLlave ? OTROS[p]!.cuenta() : cuentaClaude(app, true)))
        if (soloLlave) pedirModelos()
      } catch (error) {
        send(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }

    // Opciones y hover del contexto: cuotas reales de cada plan, como mucho una consulta por minuto.
    const lim = /^\/api\/(\w+)\/limites$/.exec(path)
    if (lim && PROVEEDORES.includes(lim[1] as Proveedor) && method === 'GET') {
      try {
        // Los de Claude, de la cuenta del hilo si se pide (`?hilo=`): un hilo puede ir con otra que la activa.
        const hilo = lim[1] === 'claude' ? sessions.meta(url.searchParams.get('hilo') ?? '') : undefined
        send(res, 200, await (lim[1] === 'codex' ? limitesCodex() : lim[1] === 'opencode' ? limitesOpenCode() : lim[1] === 'claude' ? limitesClaude(hilo ? (hilo.perfilClaude ?? ORIGINAL) : undefined) : lim[1] === 'muse' ? limitesMuse() : sinLimites()))
      } catch (error) {
        send(res, 500, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }

    // Un estilo tuyo pide lo mismo que el de Sloth del que partió (`basadoEn`).
    const pide = (skill?: string) => (skill && cards().find((c) => c.skill === skill)?.basadoEn) || skill
    if (path === '/api/requisitos' && method === 'GET') {
      send(res, 200, await requisitos(app, url.searchParams.has('fresco'), pide(url.searchParams.get('skill') ?? undefined)))
      return true
    }

    // Sin `ids`, todo lo que falta; con `skill`, de lo que pide esa skill.
    if (path === '/api/requisitos/instalar' && method === 'POST') {
      const { ids, skill } = await body<{ ids?: string[]; skill?: string }>(req)
      send(res, 200, await instalar(app, ids, pide(skill)))
      return true
    }

    // «Sobre ti»: lo que cada quien cuenta de sí, para todos los agentes (`server/sobre-ti.ts`).
    if (path === '/api/sobre-ti' && method === 'GET') return send(res, 200, { texto: sobreTi() }), true
    if (path === '/api/sobre-ti' && method === 'POST') {
      const { texto } = await body<{ texto?: string }>(req)
      return send(res, 200, { texto: guardarSobreTi(texto ?? '') }), true
    }

    // El programa de cada agente, que se baja al elegirlo (`server/agentes.ts`). Al acabar, su catálogo de modelos.
    if (path === '/api/agentes' && method === 'GET') return send(res, 200, estadoAgentes()), true
    const baja = /^\/api\/(\w+)\/descargar$/.exec(path)
    if (baja && PROVEEDORES.includes(baja[1] as Proveedor) && method === 'POST') {
      void asegurarAgente(baja[1] as Proveedor).catch(() => {})
      return send(res, 200, estadoAgentes()), true
    }

    const ver = /^\/api\/(\w+)\/version$/.exec(path)
    if (ver && PROVEEDORES.includes(ver[1] as Proveedor) && method === 'GET') return send(res, 200, version(ver[1] as Agente)), true
    // «Actualizar los agentes», arriba del hilo nuevo: Claude Code, Codex y OpenCode en su versión más nueva.
    if (path === '/api/agentes/al-dia' && method === 'GET') return send(res, 200, await agentesAlDia()), true
    if (path === '/api/agentes/actualizar' && method === 'POST') return send(res, 200, await actualizarAgentes()), true

    return false
  }
}
