/**
 * Rutas HTTP de Modelos UGC (`server/index.ts`): las llaves de sus proveedores y entrar con su cuenta (`server/ugc.ts`,
 * `server/ugc-oauth.ts`), el Audio Studio (`server/ugc-audios.ts`) y el estudio con su chat (`server/ugc-estudio.ts`).
 * Solo en la copia de desarrollo: en la app que se vende (`VENTA`) no contesta ninguna.
 */
import { createReadStream, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { freemem } from 'node:os'
import { pipeline } from 'node:stream'
import { proveedorDe } from '../shared/providers.ts'
import type { Model } from '../shared/types.ts'
import { MODELOUGC_CARD } from '../shared/ugc-estudio.ts'
import { VENTA } from '../shared/venta.ts'
import { conTrozos } from './estaticos.ts'
import { cuerpo as body, json as send } from './http.ts'
import type { Sessions } from './sessions.ts'
import { skillRef, SKILLS } from './skills.ts'
import { agregarLlaveUgc, cuentasUgc, mirarUgc, quitarLlaveUgc, usarLlaveUgc } from './ugc.ts'
import { archivoAudioUgc, audiosUgc, borrarAudioUgc, crearAudioUgc, guardarAudioUgc } from './ugc-audios.ts'
import { archivoUgc, borrarUgc, chatUgc, continuarUgc, crearUgc, DemasiadoPeso, editarUgc, estimarUgc, estudioUgc, exportarMontajeUgc, generarUgc, pararUgc, puedeSubirUgc, quitarUgc, subirUgc, tipoDe as tipoDeArchivo, vozUgc } from './ugc-estudio.ts'
import { cancelarUgc, entrarUgc, salirUgc, volverUgc } from './ugc-oauth.ts'
import { mantenerVoz } from './voz-viva.ts'

export interface CtxUgc {
  sessions: Sessions
  /** Los modelos de los agentes, y si todavía se están pidiendo. */
  modelos(): Model[]
  cargandoModelos(): boolean
  /** Si la cuenta de Google tiene sesión y créditos de video (`server/flow/index.ts`). */
  comprobarCuentaVideo(): Promise<void>
}

export function rutasUgc(ctx: CtxUgc) {
  const { sessions } = ctx

  return async function atenderUgc(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname
    const method = req.method ?? 'GET'
    if (VENTA || !path.startsWith('/api/ugc/')) return false

    // Los proveedores UGC (Opciones → Agentes de IA → Proveedores UGC): su llave, probada contra su API antes de guardarla.
    if (path === '/api/ugc/llaves' && method === 'GET') {
      send(res, 200, cuentasUgc())
      return true
    }
    // Añade una llave (o cambia la del hueco `n`). Se pueden tener varias por proveedor, como las cuentas de Claude.
    if (path === '/api/ugc/llaves' && method === 'POST') {
      const { id, llave, segunda, n } = await body<{ id: string; llave?: string | null; segunda?: string | null; n?: number }>(req)
      try {
        const valor = typeof llave === 'string' ? llave.trim() : ''
        if (!valor) throw new Error('No llegó ninguna llave.')
        send(res, 200, await agregarLlaveUgc(id, valor, typeof segunda === 'string' && segunda.trim() ? segunda.trim() : null, n))
      } catch (error) {
        send(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }
    if (path === '/api/ugc/quitar' && method === 'POST') {
      const { id, n } = await body<{ id: string; n: number }>(req)
      try {
        send(res, 200, quitarLlaveUgc(id, n))
      } catch (error) {
        send(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }
    // Con cuál de tus llaves trabaja Sloth desde ahora.
    if (path === '/api/ugc/usar' && method === 'POST') {
      const { id, n } = await body<{ id: string; n: number }>(req)
      try {
        send(res, 200, usarLlaveUgc(id, n))
      } catch (error) {
        send(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }
    // Vuelve a preguntar por una llave ya guardada, para ver el saldo sin volver a pegarla.
    if (path === '/api/ugc/mirar' && method === 'POST') {
      const { id, n } = await body<{ id: string; n?: number }>(req)
      try {
        send(res, 200, await mirarUgc(id, n))
      } catch (error) {
        send(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }
    // Audio Studio (`server/ugc-audios.ts`): un audio transcrito con sus pausas, corregido y guardado con nombre.
    if (path === '/api/ugc/audios' && method === 'GET') {
      send(res, 200, { audios: audiosUgc() })
      return true
    }
    if (path.startsWith('/api/ugc/audios/') && method === 'POST') {
      const que = path.slice('/api/ugc/audios/'.length)
      // Al entrar al Audio Studio (y al ir a subir o grabar) se carga Whisper de fondo: cargarlo es lo que tarda, de uno
      // a varios minutos, y transcribir con él ya cargado, unos segundos. Se cierra solo a los 10 min sin uso (ADR 0008).
      // Al entrar llega con `si=holgado`: ocupa unos 2 GB de memoria, y con menos de 3 libres no se carga por si acaso
      // (ADR 0011: la memoria es lo que falta); al subir o grabar se carga siempre, porque ya hace falta.
      if (que === 'calentar') {
        if (url.searchParams.get('si') !== 'holgado' || freemem() > 3e9) void mantenerVoz(SKILLS).catch(() => {})
        return send(res, 200, { ok: true }), true
      }
      if (!['subir', 'guardar', 'borrar'].includes(que)) return false
      try {
        // El audio va tal cual en el cuerpo, como las piezas de un modelo; aquí además se transcribe antes de contestar.
        if (que === 'subir') send(res, 200, await crearAudioUgc(url.searchParams.get('tipo') ?? req.headers['content-type'] ?? '', url.searchParams.get('nombre') ?? '', req, Number(req.headers['content-length']) || 0, url.searchParams.get('huella')))
        else if (que === 'guardar') send(res, 200, guardarAudioUgc((await body<any>(req)) ?? {}))
        else (borrarAudioUgc(((await body<any>(req)) ?? {}).id), send(res, 200, { audios: audiosUgc() }))
      } catch (error) {
        if (que === 'subir') req.resume()
        send(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }
    if (path === '/api/ugc/audios/archivo' && method === 'GET') {
      const archivo = archivoAudioUgc(url.searchParams.get('id') ?? '')
      if (!archivo) return send(res, 404, { error: 'Eso no está.' }), true
      // Por trozos: sin ellos el audio suena, pero no se puede saltar a otro punto de su onda.
      conTrozos(req, res, archivo, { 'content-type': tipoDeArchivo(archivo), 'cache-control': 'no-store' })
      return true
    }
    // Modelos UGC (`server/ugc-estudio.ts`): la foto, la voz y el video que sale. Todo bajo `/api/ugc/estudio`.
    if (path === '/api/ugc/estudio' && method === 'GET') {
      send(res, 200, estudioUgc())
      return true
    }
    if (path.startsWith('/api/ugc/estudio/') && method === 'POST') {
      const que = path.slice('/api/ugc/estudio/'.length)
      try {
        if (que === 'exportar') {
          const copia = await exportarMontajeUgc(url.searchParams.get('id') ?? '', Number(url.searchParams.get('entrada')), Number(url.searchParams.get('salida')), req)
          if (res.destroyed) copia.limpiar()
          else {
            res.writeHead(200, { 'content-type': 'video/mp4', 'content-length': statSync(copia.archivo).size, 'cache-control': 'no-store' })
            pipeline(createReadStream(copia.archivo), res, copia.limpiar)
          }
          return true
        }
        // La subida va con el archivo tal cual en el cuerpo, como la de la comunidad: el id y la pieza, en la dirección.
        if (que === 'subir') {
          const id = url.searchParams.get('id') ?? ''
          const pieza = url.searchParams.get('que') as 'foto' | 'guia' | 'voz'
          const tipo = url.searchParams.get('tipo') ?? req.headers['content-type'] ?? ''
          const nombre = url.searchParams.get('nombre') ?? undefined
          // Se comprueba con lo que anuncia la petición, antes de leer nada: un video de varios GB se rechaza sin recibirlo
          // entero en memoria. El cuerpo va directo al disco, y `subirUgc` corta la cuenta si anunció menos de lo que manda.
          puedeSubirUgc(id, pieza, tipo, Number(req.headers['content-length']) || 0, nombre)
          send(res, 200, await subirUgc(id, pieza, tipo, req, nombre))
          return true
        }
        if (!['chat', 'crear', 'editar', 'generar', 'continuar', 'cancelar', 'quitar', 'estimar', 'voz', 'borrar'].includes(que)) return false
        const d = (await body<any>(req)) ?? {}
        // El hilo donde el agente ayuda con un trabajo: su card, su skill y la carpeta del trabajo, como Modelos 3D.
        if (que === 'chat') {
          send(res, 200, chatUgc(d.id, (t, cwd, mensaje) => {
            const catalogo = ctx.modelos()
            // Solo Claude o Codex llevan la skill de modelos UGC y sus herramientas; Antigravity, Gemini o Muse Code no hacen videos UGC.
            const modelo = catalogo.find((m) => proveedorDe(m.id) === 'claude') ?? catalogo.find((m) => proveedorDe(m.id) === 'codex')
            // Recién abierta la app el catálogo todavía llega: no es lo mismo que no tener ninguno conectado.
            if (!modelo) throw new Error(ctx.cargandoModelos() ? 'Los agentes todavía se están cargando: prueba en unos segundos.' : 'El chat de un modelo UGC va con Claude o con Codex: conecta uno en Opciones → Agentes de IA.')
            const meta = sessions.create({ cardId: MODELOUGC_CARD.id, title: `Modelo UGC: ${t.titulo}`.slice(0, 80), model: modelo.id, effort: modelo.defaultEffort, cwd })
            sessions.send(meta.id, mensaje, skillRef('modelos-ugc'))
            return meta.id
          // Si el hilo guardado se borró, se abre otro en vez de quedarse apuntando a uno que no está.
          }, (hilo) => !!sessions.meta(hilo)))
        }
        else if (que === 'crear') send(res, 200, crearUgc(d))
        else if (que === 'editar') send(res, 200, await editarUgc(d.id, d))
        // `nuevo` lo manda de cero aunque el proveedor tuviera uno a medias; sin él, lo que haya se recoge sin pagar otra vez.
        else if (que === 'generar') send(res, 200, await generarUgc(d.id, { nuevo: d.nuevo === true }))
        else if (que === 'continuar') send(res, 200, await continuarUgc(d.id, d.intento, ctx.comprobarCuentaVideo))
        else if (que === 'cancelar') send(res, 200, pararUgc(d.id))
        else if (que === 'quitar') send(res, 200, await quitarUgc(d.id, d.que))
        else if (que === 'estimar') send(res, 200, await estimarUgc(d.id))
        else if (que === 'voz') send(res, 200, await vozUgc(d.id))
        else (await borrarUgc(d.id), send(res, 200, estudioUgc()))
      } catch (error) {
        // Lo que quede por llegar de una subida rechazada se deja pasar sin guardarlo, para que el navegador lea el motivo.
        if (que === 'subir') req.resume()
        send(res, error instanceof DemasiadoPeso ? 413 : 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }
    // La foto, el video guía, la voz o el resultado de un trabajo, para verlos en la página.
    if (path === '/api/ugc/estudio/archivo' && method === 'GET') {
      const archivo = archivoUgc(url.searchParams.get('id') ?? '', (url.searchParams.get('que') ?? '') as 'foto')
      if (!archivo) return send(res, 404, { error: 'Eso no está.' }), true
      // Por trozos, como los audios: sin ellos el video se ve, pero no se puede saltar a otro punto de su línea.
      conTrozos(req, res, archivo, { 'content-type': tipoDeArchivo(archivo), 'cache-control': 'no-store' })
      return true
    }

    // Entrar con la cuenta del proveedor en vez de pegar su llave (`server/ugc-oauth.ts`). Devuelve su página
    // de permiso, que Opciones abre; el navegador vuelve solo al GET de abajo.
    if (path === '/api/ugc/entrar' && method === 'POST') {
      const { id } = await body<{ id: string }>(req)
      try {
        send(res, 200, await entrarUgc(id))
      } catch (error) {
        cancelarUgc()
        send(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }
    // La vuelta del navegador. Es una navegación, no una llamada de la app: `server/origen.ts` la deja pasar aparte.
    if (path === '/api/ugc/oauth' && method === 'GET') {
      try {
        const quien = await volverUgc(url.searchParams)
        // Con la sesión recién abierta se le pregunta el saldo, para que el panel ya lo enseñe al volver.
        await mirarUgc(quien).catch(() => {})
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
        res.end('Listo. Puedes cerrar esta pestaña y volver a Sloth.')
      } catch (error) {
        send(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }
    if (path === '/api/ugc/salir' && method === 'POST') {
      const { id } = await body<{ id: string }>(req)
      try {
        await salirUgc(id)
        send(res, 200, cuentasUgc())
      } catch (error) {
        send(res, 400, { error: error instanceof Error ? error.message : String(error) })
      }
      return true
    }

    return false
  }
}
