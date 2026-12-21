import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Sessions } from './sessions.ts'
import type { Transcriptor } from './ugc-audios.ts'
import { actividadMedios, controlarMedio } from './actividad-medios.ts'
import { conTrozos } from './estaticos.ts'
import { cuerpo, json } from './http.ts'
import { redactar } from './redactar.ts'
import { guardar } from './disco.ts'
import { firma } from './flow/recuperar.ts'
import { pcmDeWav, segundosWav, wavDePcm } from '../shared/voz.ts'
import { esVids } from '../shared/flow.ts'
import { activo, type EscenaMedio } from '../shared/actividad-medios.ts'

/** El agente solo redacta. Ruta, modelo, formato, permisos y gasto los decide Sloth con la elección del usuario. */
export function escenasDe(respuesta: string) {
  let escenas: unknown
  try { escenas = JSON.parse(respuesta.replace(/^```(?:json)?\s*|\s*```$/gi, '')).escenas } catch { /* Se ofrece el borrador. */ }
  if (!Array.isArray(escenas) || !escenas.length || escenas.length > 24 || escenas.some((e) => typeof e !== 'string' || !e.trim() || e.length > 4000)) {
    return { escenas: [respuesta.slice(0, 4000)], aviso: 'El agente devolvió texto libre. Revísalo antes de generar.' }
  }
  return { escenas: escenas.map((e: string) => e.trim()) }
}

export function compararVoz(texto: string, dicho: string) {
  const palabras = (s: string) => s.replace(/<[^>]+>/g, '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) ?? []
  const a = palabras(texto)
  const b = palabras(dicho)
  let fila = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (const [i, p] of a.entries()) {
    const otra = [i + 1]
    for (const [j, q] of b.entries()) otra.push(p === q ? fila[j] : 1 + Math.min(fila[j+1], fila[j], otra[j]))
    fila = otra
  }
  const diferencias = fila[b.length]
  return diferencias ? 'Revisa la toma. Hay ' + diferencias + ' diferencias con la transcripción local: ' + dicho.slice(0, 900) : 'La voz coincide con el texto.'
}

export function unirTomas(archivos: string[]) {
  const tomas = archivos.map((archivo) => {
    const b = readFileSync(archivo)
    const pcm = pcmDeWav(b)
    if (!pcm || !segundosWav(b)) throw new Error('Falta una toma de voz completa.')
    return pcm
  })
  const primera = tomas[0]
  if (!primera || tomas.some((a) => a.frecuencia !== primera.frecuencia || a.canales !== primera.canales || a.bits !== primera.bits)) throw new Error('Las tomas deben tener el mismo formato.')
  return wavDePcm(tomas.map((a) => a.datos), primera.frecuencia, primera.canales, primera.bits, 0.18)
}

export function medios(sessions: Sessions, flow: ReturnType<typeof import('./flow/index.ts').flow>, voz: ReturnType<typeof import('./voz/index.ts').voz>, transcribir: Transcriptor, meta?: ReturnType<typeof import('./meta/index.ts').meta>, redactarEscenas = redactar) {
  const lista = () => actividadMedios([...flow.actividad(), ...voz.actividad(), ...(meta?.actividad() ?? [])])
  sessions.mediosDelHilo = (hilo) => {
    const pedidos = lista().filter((t) => t.hilo === hilo).slice(0, 24)
    if (!pedidos.length) return ''
    return '\nPedidos de medios de este hilo. Consulta los que siguen activos y recupera los pendientes sin regenerar.\n' +
      pedidos.map((t) => JSON.stringify({ id: t.id, nombre: t.nombre, estado: t.estado, archivo: t.archivo, recuperar: t.recuperable })).join('\n')
  }
  return async (req: IncomingMessage, res: ServerResponse, url: URL) => {
    const accion = url.pathname.slice('/api/medios/'.length)
    try {
      if (req.method === 'GET' && accion === 'archivo') {
        const hilo = url.searchParams.get('hilo') ?? ''
        const sesion = sessions.meta(hilo)
        const pedido = lista().find((p) => p.id === url.searchParams.get('id') && p.hilo === hilo && p.estado === 'lista')
        const ruta = pedido?.archivo
        if (!sesion || !ruta || ruta !== join(sesion.cwd, 'medios-sloth', sesion.id, basename(ruta)) ||
          !/^(voz|imagen|video)-\d{2}-[a-f0-9]{12}\.(wav|jpg|mp4)$/.test(basename(ruta)) || !existsSync(ruta)) return json(res, 404, { error: 'No está el archivo de esa escena.' })
        const tipo = ruta.endsWith('.mp4') ? 'video/mp4' : ruta.endsWith('.wav') ? 'audio/wav' : 'image/jpeg'
        conTrozos(req, res, ruta, { 'content-type': tipo, 'cache-control': 'no-store' })
        return true
      }
      if (req.method === 'GET' && accion === 'actividad') {
        const hilo = url.searchParams.get('hilo') || ''
        const todos = lista().filter((t) => !hilo || t.hilo === hilo)
        const ultimos = todos.slice(0, 100)
        return json(res, 200, {
          pedidos: todos.filter((t) => activo(t) || t.recuperable || ultimos.includes(t)),
          presupuesto: flow.presupuesto.resumen(hilo), voces: url.searchParams.has('voces') ? voz.vocesStudio() : undefined
        })
      }
      if (req.method !== 'POST') return json(res, 405, { error: 'Se necesita un pedido.' })
      if (accion === 'control') return controlarMedio(req, res)
      const d = await cuerpo<{ hilo: string; id: string; tipo: 'voz' | 'imagen' | 'video'; texto: string; escenas: EscenaMedio[]; formato: string; modelo: string; limite: number; ids: string[]; nueva?: boolean }>(req)
      if (accion === 'cancelar') {
        if (flow.cancelar(d.id) || voz.cancelar(d.id) || meta?.cancelar(d.id)) return json(res, 200, {})
        throw new Error('El pedido ya salió de la fila.')
      }
      if (accion === 'autorizar') {
        flow.autorizar(d.hilo, d.id)
        return json(res, 200, {})
      }
      const sesion = sessions.meta(d.hilo)
      if (accion === 'presupuesto' && (sesion || /^ugc-[\w-]+$/.test(d.hilo))) return json(res, 200, flow.presupuesto.fijar(d.hilo, d.limite))
      if (!sesion) throw new Error('Abre un hilo para crear escenas.')
      const dir = join(sesion.cwd, 'medios-sloth', sesion.id)
      if (accion === 'redactar') {
        if (!d.texto?.trim() || d.texto.length > 16000 || !['voz', 'imagen', 'video'].includes(d.tipo)) throw new Error('Escribe una descripción de hasta 16 000 letras.')
        const respuesta = await redactarEscenas(sesion.model, sesion.cwd, d.texto,
          'Prepara hasta 24 escenas en orden. ' + (d.tipo === 'voz' ? 'Solo el texto que debe leerse en cada toma, sin nombres ni encabezados.' : 'Escribe una instrucción autónoma por ' + d.tipo + ', manteniendo la continuidad.') +
          ' Devuelve solo un objeto JSON con escenas como lista de textos. No uses herramientas.',
          { type: 'object', properties: { escenas: { type: 'array', items: { type: 'string' } } }, required: ['escenas'] })
        return json(res, 200, escenasDe(respuesta.trim()))
      }
      if (accion === 'generar') {
        if (!['voz','imagen','video'].includes(d.tipo) || !Array.isArray(d.escenas) || !d.escenas.length || d.escenas.length > 24) throw new Error('Se admiten de 1 a 24 escenas.')
        const voces = voz.vocesStudio()
        for (const e of d.escenas) {
          if (!Number.isInteger(e.numero) || e.numero < 1 || e.numero > 24 || typeof e.texto !== 'string' || !e.texto.trim() || e.texto.length > 4000) throw new Error('Revisa el texto de cada escena. El máximo es de 4000 letras.')
          if (d.tipo === 'voz' && !voces.includes(e.voz)) throw new Error('Elige una voz de AI Studio por toma.')
        }
        if (d.tipo === 'video' && !esVids(d.modelo)) {
          if (!Number.isSafeInteger(d.limite) || d.limite < 0) throw new Error('Indica el presupuesto del hilo en créditos.')
          flow.presupuesto.fijar(d.hilo, d.limite)
        }
        const ext = d.tipo === 'voz' ? 'wav' : d.tipo === 'imagen' ? 'jpg' : 'mp4'
        const pedidos = d.escenas.map((e) => {
          const texto = e.texto.trim()
          const version = firma(JSON.stringify([texto, d.tipo === 'voz' ? e.voz : [d.modelo, d.formato]])).slice(0, 12)
          const ruta = join(dir, d.tipo + '-' + String(e.numero).padStart(2, '0') + '-' + version + '.' + ext)
          try {
            const t = d.tipo === 'voz' ? voz.crearEscena(d.hilo, texto, e.voz, ruta, d.nueva === true) : flow.crearEscena(d.hilo, d.tipo, texto, ruta, d.modelo, d.formato, d.limite)
            return { numero: e.numero, id: t.id, error: t.error }
          } catch (e1) {
            return { numero: e.numero, error: 'Escena ' + e.numero + '. ' + (e1 instanceof Error ? e1.message : String(e1)) }
          }
        })
        return json(res, 200, { pedidos })
      }
      if (accion === 'revisar' || accion === 'unir') {
        const trabajos = voz.actividad()
        if (!Array.isArray(d.ids) || !d.ids.length || d.ids.length > 24) throw new Error('Elige las tomas terminadas.')
        const rutas = d.ids.map((id) => {
          const t = trabajos.find((t) => t.hilo === d.hilo && t.id === id && t.estado === 'lista')
          if (!t?.archivo || !existsSync(t.archivo)) throw new Error('Espera a que estén todas las voces.')
          return t.archivo
        })
        if (accion === 'unir') {
          mkdirSync(dir, { recursive: true })
          const archivo = join(dir, 'dialogo-' + firma(d.ids.join('/')).slice(0,12) + '.wav')
          guardar(archivo, unirTomas(rutas))
          return json(res, 200, { archivo })
        }
        if (!d.texto || d.texto.length > 4000) throw new Error('Falta el guion de la toma.')
        const aparte = mkdtempSync(join(tmpdir(), 'sloth-revision-'))
        try {
          const palabras = await transcribir(rutas[0], aparte)
          return json(res, 200, { aviso: compararVoz(d.texto, palabras.map((p) => p.text).join(' ')) })
        } finally { rmSync(aparte, { recursive: true, force: true }) }
      }
      return json(res, 404, { error: 'Acción desconocida.' })
    } catch (e) {
      return json(res, 409, { error: e instanceof Error ? e.message : String(e) })
    }
  }
}
