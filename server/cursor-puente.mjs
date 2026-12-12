// El puente con el SDK de Cursor (`@cursor/sdk`). Sloth lo copia a la carpeta donde bajó el SDK y lo corre con su Node
// (server/cursor.ts): así el SDK encuentra sus ayudantes de cada sistema (los busca desde el script que se corre), y si
// falla algo suyo (T3 Code vio promesas sin atender que tumbaban el proceso) cae este proceso, no el servidor de Sloth.
//
// Uno por vez: `estado`, `modelos`, `login` y `salir` escriben su resultado y acaban; `agente` es un hilo, que lee
// órdenes por su entrada (una por línea) y escribe por su salida lo que pasa.
import { Agent, Cursor, createAgentPlatform } from '@cursor/sdk'

const decir = (m) => process.stdout.write(`${JSON.stringify(m)}\n`)
const mensajeDe = (e) => (e instanceof Error ? e.message : String(e))
// Lo que el SDK deja sin atender no tumba el puente a mitad de un turno (T3 Code, `CursorSdk.ts`).
process.on('unhandledRejection', (e) => decir({ type: 'aviso', error: mensajeDe(e) }))

const modo = process.argv[2]

if (modo === 'estado') {
  const s = await Cursor.auth.status()
  decir(s.status === 'logged-in' ? { conectada: true, quien: s.email } : { conectada: false })
} else if (modo === 'modelos') {
  try {
    decir({ modelos: await Cursor.models.list() })
  } catch (e) {
    decir({ modelos: [], error: mensajeDe(e) })
  }
} else if (modo === 'login') {
  try {
    await Cursor.auth.login({ openBrowser: false, apiKeyName: 'Sloth', onLoginUrl: (url) => decir({ type: 'url', url }) })
    decir({ type: 'listo' })
  } catch (e) {
    decir({ type: 'error', error: mensajeDe(e) })
  }
} else if (modo === 'salir') {
  await Cursor.auth.logout()
  decir({ ok: true })
} else if (modo === 'agente') {
  let agente
  let run
  /** El almacén del SDK para esta carpeta, si se pudo abrir sin que guarde los eventos (`almacenSinEventos`). */
  let almacen
  const aqui = () => ({ runtime: 'local', cwd: process.cwd(), ...(almacen ? { store: almacen } : {}) })
  const ordenes = { abrir, mandar, resumir, steer, cancelar, cerrar }
  let resto = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', (d) => {
    resto += d
    let i
    while ((i = resto.indexOf('\n')) >= 0) {
      const linea = resto.slice(0, i)
      resto = resto.slice(i + 1)
      if (!linea.trim()) continue
      const o = JSON.parse(linea)
      Promise.resolve(ordenes[o.type]?.(o)).catch((e) => decir({ type: 'fin', status: 'error', error: mensajeDe(e) }))
    }
  })
  // Sin Sloth del otro lado, nadie va a terminar el árbol: sale solo.
  process.stdin.on('end', () => void cerrar().finally(() => process.exit(0)))

  /**
   * El almacén de la carpeta, abierto aquí para decirle que no guarde los eventos de cada turno: Sloth lleva su propio
   * historial y no los vuelve a leer, y el SDK escribía cada trozo de texto en su `index.db`, que crecía a gigas (T3
   * Code). La opción es del SDK 1.5; si algo falla, el SDK usa el suyo como antes.
   */
  async function almacenSinEventos() {
    try {
      const { SqliteLocalAgentStore } = await import('@cursor/sdk/sqlite')
      return Object.assign(await SqliteLocalAgentStore.open({ workspaceRef: process.cwd() }), { persistRunEvents: false })
    } catch {
      return undefined
    }
  }

  async function abrir({ opciones, resume }) {
    almacen = await almacenSinEventos()
    const con = (a) => (a ? { ...opciones, local: { ...opciones.local, store: a } } : opciones)
    if (!resume) agente = await Agent.create(con(almacen))
    else {
      try {
        agente = await Agent.resume(resume, con(almacen))
      } catch {
        // Sin el almacén propio, como antes, por si era eso (y entonces se cierra); si ya no está, uno nuevo, con él.
        try {
          agente = await Agent.resume(resume, opciones)
          await Promise.resolve(almacen?.dispose?.()).catch(() => {})
          almacen = undefined
        } catch {
          agente = await Agent.create(con(almacen))
        }
      }
    }
    decir({ type: 'abierto', agentId: agente.agentId })
  }

  /** Cancela la ejecución que quedó trabada de un cierre anterior. Falso si no hay ninguna. */
  async function soltar() {
    // El almacén local las lista de la más antigua a la más nueva: la que sigue viva está en la última página (T3 Code).
    let viva
    let cursor
    do {
      const pagina = await Agent.listRuns(agente.agentId, { ...aqui(), ...(cursor ? { cursor } : {}) })
      viva = pagina.items?.findLast((r) => r.status === 'running') ?? viva
      cursor = pagina.nextCursor
    } while (cursor)
    if (viva) await Agent.cancelRun(viva.id, aqui())
    return !!viva
  }

  /** Espera a que acabe la ejecución y lo dice, con lo que ocupa ya la conversación. */
  async function esperar(resumen) {
    const r = await run.wait()
    run = undefined
    decir({ type: 'fin', status: r.status, error: r.error?.message, usage: r.usage, result: r.result, ...(resumen ? { resumen } : {}) })
    await contexto()
  }

  /** Cuánto ocupa la conversación, del último punto guardado del agente (T3 Code). Si no se puede leer, no se dice. */
  let plataforma
  async function contexto() {
    try {
      plataforma ??= await createAgentPlatform({ workspaceRef: process.cwd(), ...(almacen ? { localStore: almacen } : {}) })
      const d = (await plataforma.checkpointStore.loadLatest(agente.agentId))?.tokenDetails
      // Un punto sin datos se lee como ceros.
      if (d?.maxTokens > 0) decir({ type: 'contexto', used: d.usedTokens ?? 0, max: d.maxTokens })
    } catch {}
  }

  async function mandar({ mensaje, modelo }) {
    const enviar = () => agente.send(mensaje, { ...(modelo ? { model: modelo } : {}), onDelta: ({ update }) => decir({ type: 'update', update }) })
    try {
      run = await enviar()
    } catch (e) {
      // Uno que quedó trabado de un cierre anterior: se cancela y se vuelve a mandar (T3 Code).
      if (!/already has active run/i.test(mensajeDe(e)) || !(await soltar())) throw e
      run = await enviar()
    }
    await esperar()
  }

  /** Resume la conversación para liberar contexto (`agent.summarize()`): no avisa de lo que va pasando, solo acaba. */
  async function resumir() {
    run = await agente.summarize()
    await esperar(true)
  }

  async function steer({ texto }) {
    // Si el SDK no lo mete en el turno, va como un mensaje más al acabar. Desde el SDK 1.5 también puede decir que lo
    // dejó en cola (`{ outcome: 'queued', run }`, solo en la nube): ya es suyo, y su `run` no se puede escribir en JSON.
    const r = run?.steer ? await run.steer(texto).catch(() => 'revert_to_followup') : 'revert_to_followup'
    decir({ type: 'steer', ack: typeof r === 'string' ? r : r?.outcome === 'queued' ? 'queued' : 'revert_to_followup', texto })
  }

  async function cancelar() {
    await run?.cancel().catch(() => {})
  }

  /**
   * Deja que el SDK cierre lo suyo (con tope) y avisa, sin salir: Sloth termina el árbol del puente mientras sigue vivo.
   * En Windows, los hijos de un proceso que ya salió (los MCP, los comandos del agente) quedan huérfanos y `taskkill /T`
   * ya no los alcanza. Si nadie lo termina, sale solo al rato.
   */
  async function cerrar() {
    try {
      await Promise.race([Promise.resolve(agente?.close()), new Promise((ok) => setTimeout(ok, 3000))])
    } catch {}
    try {
      await Promise.race([Promise.resolve(almacen?.dispose?.()), new Promise((ok) => setTimeout(ok, 1000))])
    } catch {}
    decir({ type: 'cerrado' })
    setTimeout(() => process.exit(0), 10_000).unref()
  }
}
