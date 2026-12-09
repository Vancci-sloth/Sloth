/** Rutas HTTP de cards: series, marcas, afinar pedidos, cambios de skill, versiones anteriores y borrado/duplicado. */
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Card } from '../shared/types.ts'
import { VENTA } from '../shared/venta.ts'
import { afinar } from './afinar.ts'
import { anteriorDe, conservarAnterior, olvidarAnterior } from './anteriores.ts'
import { deLaComunidad } from './estilos-apoyo.ts'
import { cuerpo as body, json as send } from './http.ts'
import type { Sessions } from './sessions.ts'
import { borrarSkill, cambiosDeCard, duplicateCard, guardarSkillTuya, marcasDe, removeCard, seriesDe, volverAOriginal } from './skills.ts'

export interface CtxCards {
  app: string
  cardsFile: string
  cardsTuyas: string
  cards(): Card[]
  sessions: Sessions
}

export function rutasCards(ctx: CtxCards) {
  const { app, cardsFile, cardsTuyas, cards, sessions } = ctx

  return async function atenderCards(req: IncomingMessage, res: ServerResponse, url: URL): Promise<boolean> {
    const path = url.pathname
    const method = req.method ?? 'GET'

    // Las series de la skill de una card, para elegir una al crear un video.
    const ser = /^\/api\/cards\/([\w-]+)\/series$/.exec(path)
    if (ser && method === 'GET') {
      const card = cards().find((c) => c.id === ser[1])
      return send(res, 200, card?.skill ? seriesDe(card.skill, !!card.etapas) : []), true
    }

    // Sus marcas (una por canal), para elegir cuál lleva el video: el compositor manda la línea `Marca:`.
    const mar = /^\/api\/cards\/([\w-]+)\/marcas$/.exec(path)
    if (mar && method === 'GET') {
      const card = cards().find((c) => c.id === mar[1])
      return send(res, 200, card ? marcasDe(card.cwd) : { otras: [] }), true
    }

    // «Afinar» en el hilo nuevo: el agente elegido reescribe el pedido para el estilo, con huecos (`server/afinar.ts`).
    if (path === '/api/afinar' && method === 'POST') {
      const { card: id, texto, model, marca } = await body<{ card?: string; texto?: string; model?: string; marca?: string }>(req)
      const card = cards().find((c) => c.id === id)
      if (!card?.skill) return send(res, 404, { error: 'Esa card no tiene estilo que afinar.' }), true
      if (!String(texto ?? '').trim()) return send(res, 400, { error: 'Escribe primero qué quieres.' }), true
      try {
        return send(res, 200, await afinar(card, String(texto).trim(), typeof model === 'string' ? model : undefined, typeof marca === 'string' ? marca : undefined)), true
      } catch (e) {
        return send(res, 502, { error: e instanceof Error ? e.message : String(e) }), true
      }
    }

    // «Con tus cambios»: lo que el usuario (o su agente) cambió en la skill de una card, y volver a la original.
    const cam = /^\/api\/cards\/([\w-]+)\/(cambios|original)$/.exec(path)
    if (cam) {
      const todas = cards()
      const card = todas.find((c) => c.id === cam[1])
      if (!card) return send(res, 404, { error: 'No existe esa card' }), true
      if (cam[2] === 'cambios' && method === 'GET') return send(res, 200, await cambiosDeCard(card, todas, join(app, 'data'))), true
      if (cam[2] === 'original' && method === 'POST') {
        const { skill, archivo } = await body<{ skill?: string; archivo?: string }>(req)
        await volverAOriginal(card, todas, join(app, 'data'), skill && archivo ? { skill, archivo } : undefined)
        return send(res, 200, await cambiosDeCard(card, todas, join(app, 'data'))), true
      }
    }

    // Un estilo de La Fábrica que cambió a fondo y del que se guardó el de antes al actualizar (`server/anteriores.ts`).
    const ant = /^\/api\/cards\/([\w-]+)\/anterior$/.exec(path)
    if (ant) {
      const card = cards().find((c) => c.id === ant[1])
      if (!card) return send(res, 404, { error: 'No existe esa card' }), true
      const datos = join(app, 'data')
      if (method === 'GET') return send(res, 200, anteriorDe(card, datos)), true
      if (method === 'POST') {
        const { accion } = await body<{ accion?: string }>(req)
        if (accion === 'olvidar') return olvidarAnterior(card, datos), send(res, 200, { ok: true }), true
        try {
          return send(res, 200, conservarAnterior({ card, datos, skills: join(app, 'skills'), tusCards: cardsTuyas })), true
        } catch (error) {
          return send(res, 409, { error: error instanceof Error ? error.message : String(error) }), true
        }
      }
    }

    // Duplicar y borrar, en el repo. En la app que se vende, solo se borran los estilos tuyos.
    const c = /^\/api\/cards\/([\w-]+)\/(duplicate|delete)$/.exec(path)
    if (c && method === 'POST') {
      const [, id, action] = c
      const todas = cards()
      const card = todas.find((t) => t.id === id)
      if (!card) return send(res, 404, { error: 'No existe esa card' }), true
      if (VENTA && !card.tuya) return send(res, 403, { error: 'Las cards de La Fábrica no se duplican ni se borran.' }), true
      const archivo = card.tuya ? cardsTuyas : cardsFile
      if (action === 'duplicate') return send(res, 200, { id: duplicateCard(archivo, id) }), true
      if (card.tuya) {
        if (sessions.list().some((s) => s.cardId === id && (s.running || s.background?.length))) {
          return send(res, 409, { error: 'Un hilo de este estilo está trabajando. Espera a que termine.' }), true
        }
        // La de un estilo de la comunidad se borra sin copia: se vuelve a instalar desde la tienda (`server/estilos-apoyo.ts`).
        if (card.skill && !todas.some((t) => t.id !== id && t.skill === card.skill)) {
          if (!deLaComunidad(card)) guardarSkillTuya(app, card.skill, join(app, 'data'))
          else if (!borrarSkill(app, card.skill)) return send(res, 409, { error: 'Algo tiene abierto un archivo de este estilo. Ciérralo y vuelve a intentarlo.' }), true
        }
      }
      removeCard(archivo, id)
      send(res, 200, { ok: true })
      return true
    }

    return false
  }
}
