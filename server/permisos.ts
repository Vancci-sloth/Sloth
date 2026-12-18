import type { CanUseTool, PermissionResult, SDKPermissionDenial } from '@anthropic-ai/claude-agent-sdk'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AgentEvent } from '../shared/types.ts'
import { guardar } from './disco.ts'

/**
 * Los permisos que pide Claude Code en un hilo. Sloth corre a Claude en `bypassPermissions`, pero desde Claude Code
 * 2.1.323–2.1.340 (nov–dic 2026) ese modo ya no aprueba todo: unos comandos de PowerShell, `cp`/`mv`, `rm` de rutas
 * críticas, lo que sale de la carpeta del hilo, `AskUserQuestion` y el inicio de sesión de un MCP **preguntan**. Sin
 * `canUseTool`, el SDK los niega sin avisar y el agente se atora diciendo que necesita permiso.
 *
 * Aquí cada pregunta sale en el hilo como una tarjeta (evento `permiso`, `web/src/Timeline.tsx`) con «Permitir»,
 * «Permitir siempre en este hilo» y «No permitir»; la respuesta llega por `POST /api/sessions/<id>/permiso` y
 * `responderPermiso`. En un lote nadie mira: se permite salvo lo que borra en grande (`peligroso`). Si nadie contesta en
 * `ESPERA`, se niega con un motivo que el agente entiende.
 *
 * «Permitir todo» (la cuarta respuesta, o Opciones → Permisos) deja de preguntar en todos los hilos, también en los que
 * se usan a distancia, donde nadie está frente a la tarjeta. Se guarda en `data/permisos.json` y sobrevive al reinicio.
 */

export type Decision = 'permitido' | 'siempre' | 'todo' | 'negado'

const ARCHIVO_TODO = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'data', 'permisos.json')
let todo = (() => {
  try {
    return existsSync(ARCHIVO_TODO) && JSON.parse(readFileSync(ARCHIVO_TODO, 'utf8')).todo === true
  } catch {
    return false
  }
})()

/** Si Sloth aprueba todo sin preguntar. */
export const todoPermitido = () => todo

/** Enciende o apaga «Permitir todo». Al encenderlo, lo que esperaba respuesta se permite. `guardarlo: false` en los tests. */
export function permitirTodo(si: boolean, guardarlo = true) {
  todo = si
  if (guardarlo) {
    mkdirSync(dirname(ARCHIVO_TODO), { recursive: true })
    guardar(ARCHIVO_TODO, JSON.stringify({ todo: si }))
  }
  if (si) for (const p of [...pendientes.values()]) p.resolver('permitido')
}

/** Lo más que se espera una respuesta. Después se niega y el agente sigue por otro lado. */
export const ESPERA = 30 * 60_000

/** Sloth enseña botones para las preguntas cerradas (`OPCIONES` en `server/claude.ts`): la herramienta de Claude no se ve. */
export const PREGUNTA_CON_OPCIONES =
  'Sloth no enseña esta herramienta. Haz la pregunta en un mensaje normal y, si tiene respuestas cerradas, termina con el bloque <opciones> (una respuesta por línea); luego termina tu turno y espera la respuesta.'

interface Pendiente {
  hilo: string
  resolver(d: Decision | 'vencido'): void
}

const pendientes = new Map<string, Pendiente>()
/** Lo que se permitió «siempre» en cada hilo, por `clave`. Vive mientras Sloth esté abierta. */
const siempre = new Map<string, Set<string>>()

/** La primera palabra de un comando: `npm run x` → `npm`. Sin ruta ni `.exe`. */
const programa = (comando: string) => (comando.trim().split(/\s+/)[0] ?? '').replace(/^.*[\\/]/, '').replace(/\.exe$/i, '').toLowerCase()

/** Lo que cuenta como «lo mismo» para «Permitir siempre en este hilo»: la herramienta y, en una terminal, el programa. */
export function clave(herramienta: string, entrada: Record<string, unknown>): string {
  const comando = typeof entrada.command === 'string' ? entrada.command : ''
  return comando && /^(Bash|PowerShell)$/.test(herramienta) ? `${herramienta}:${programa(comando)}` : herramienta
}

/** Lo que se enseña en la tarjeta: el comando, la ruta o, si no, la entrada resumida. */
export function detalle(entrada: Record<string, unknown>): string {
  for (const k of ['command', 'file_path', 'path', 'url', 'pattern']) if (typeof entrada[k] === 'string') return String(entrada[k]).slice(0, 600)
  const json = JSON.stringify(entrada)
  return json.length > 600 ? `${json.slice(0, 600)}…` : json
}

/**
 * Lo que un lote no aprueba solo: borrar recursivo o forzado, formatear o borrar fuera de una carpeta concreta. Lo demás
 * (mover, copiar, PowerShell que Claude Code no pudo revisar) se permite: los lotes ya corrían así antes de la 2.1.326.
 */
export function peligroso(herramienta: string, entrada: Record<string, unknown>): boolean {
  if (!/^(Bash|PowerShell)$/.test(herramienta)) return false
  const c = String(entrada.command ?? '')
  return /\b(rm|rmdir|rd|del|erase)\b[^|;&\n]*(\s-[a-z]*[rf]|\s\/[sq]\b|\s[\\/]\s*$|\s~|\s[A-Za-z]:[\\/]?\s*($|["']))/i.test(c) || /\bRemove-Item\b[^|;\n]*-(Recurse|Force)/i.test(c) || /\b(format|mkfs|diskpart)\b/i.test(c)
}

/** El `canUseTool` de un hilo. `emit` pone los eventos en el hilo. */
export function permisosDeHilo(o: { hilo?: string; lote?: boolean; emit(e: AgentEvent): void; espera?: number; guardarTodo?: boolean }): CanUseTool {
  return async (herramienta, entrada, { signal, suggestions, blockedPath, decisionReason, toolUseID, title, description, suppressAlwaysAllowRule }) => {
    const permitir = (): PermissionResult => ({ behavior: 'allow', updatedInput: entrada, ...(toolUseID ? { toolUseID } : {}) })
    if (herramienta === 'AskUserQuestion') return { behavior: 'deny', message: PREGUNTA_CON_OPCIONES }
    if (todo) return permitir()
    const k = clave(herramienta, entrada)
    if (o.hilo && siempre.get(o.hilo)?.has(k)) return permitir()
    if (o.lote || !o.hilo) {
      if (!peligroso(herramienta, entrada)) return permitir()
      o.emit({ t: 'info', text: `Sloth no dejó «${detalle(entrada).slice(0, 120)}»: en un lote nadie puede dar permiso para borrar en grande.` })
      return { behavior: 'deny', message: 'En este lote nadie puede dar permiso para borrar carpetas enteras. Borra solo los archivos concretos dentro de la carpeta del hilo, o sigue sin borrar.' }
    }
    const hilo = o.hilo
    const id = toolUseID ?? `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
    o.emit({
      t: 'permiso',
      id,
      herramienta,
      ...(title ? { titulo: title } : {}),
      detalle: detalle(entrada),
      motivo: description ?? decisionReason ?? (blockedPath ? `Fuera de la carpeta del hilo: ${blockedPath}` : undefined),
      ...(suppressAlwaysAllowRule ? { sinSiempre: true } : {}),
      at: Date.now()
    })
    const decision = await new Promise<Decision | 'vencido'>((resolver) => {
      const fin = (d: Decision | 'vencido') => {
        if (!pendientes.delete(id)) return
        clearTimeout(reloj)
        signal.removeEventListener('abort', cortar)
        resolver(d)
      }
      const cortar = () => fin('vencido')
      const reloj = setTimeout(cortar, o.espera ?? ESPERA)
      signal.addEventListener('abort', cortar, { once: true })
      pendientes.set(id, { hilo, resolver: fin })
    })
    o.emit({ t: 'permiso_fin', id, decision })
    if (decision === 'todo') {
      permitirTodo(true, o.guardarTodo ?? true)
      return permitir()
    }
    if (decision === 'siempre' && !suppressAlwaysAllowRule) {
      if (!siempre.has(hilo)) siempre.set(hilo, new Set())
      siempre.get(hilo)!.add(k)
      return { ...permitir(), ...(suggestions?.length ? { updatedPermissions: suggestions } : {}) }
    }
    if (decision === 'permitido' || decision === 'siempre') return permitir()
    return {
      behavior: 'deny',
      message: decision === 'vencido' ? 'Nadie contestó a tiempo el permiso en Sloth. Sigue sin esa acción o pregúntale al usuario en un mensaje.' : 'El usuario no lo permitió en Sloth. No lo intentes otra vez igual: sigue de otra forma o pregúntale qué prefiere.'
    }
  }
}

/** La respuesta de la persona. `false` si ese permiso ya no espera (se contestó, venció o el hilo se cerró). */
export function responderPermiso(hilo: string, id: string, decision: Decision): boolean {
  const p = pendientes.get(id)
  if (!p || p.hilo !== hilo) return false
  p.resolver(decision)
  return true
}

/** Lo que espera respuesta en un hilo: se niega al cerrar su agente. */
export function cancelarPermisos(hilo: string) {
  for (const p of [...pendientes.values()]) if (p.hilo === hilo) p.resolver('vencido')
}

/** Las negaciones de un turno (`result.permission_denials`), en una línea para el hilo. Vacío si no hubo. */
export function textoNegados(negados: SDKPermissionDenial[] | undefined): string {
  if (!negados?.length) return ''
  const lista = [...new Set(negados.map((n) => `${n.tool_name}${detalle(n.tool_input) ? ` (${detalle(n.tool_input).slice(0, 80)})` : ''}`))].slice(0, 4)
  return `Claude Code no dejó ${negados.length === 1 ? 'una acción' : `${negados.length} acciones`} en este turno: ${lista.join('; ')}. Si hace falta, pídeselo otra vez y dale permiso cuando Sloth te pregunte.`
}
