#!/usr/bin/env node
/**
 * El puente entre el agente y el estudio de Modelos UGC de Sloth (`server/ugc-estudio.ts`).
 *
 * Habla con el Sloth que está corriendo, en `SLOTH_URL`. No llama a ninguna API de pago: de eso se encarga el
 * servidor, que es quien tiene las llaves. Aquí solo se mira, se cambia el guion o los ajustes, y se pide generar.
 *
 * Qué proveedores hay, qué estilos, formatos y detalle admite cada uno y qué piezas usa no está escrito aquí: lo dice
 * el servidor en `GET /api/ugc/estudio`, y con eso se comprueba cada cambio antes de mandarlo.
 */

const AYUDA = `Órdenes de ugc.mjs (el id es el del trabajo; sin id, «ver» los lista todos):
  ver [id]                          qué tiene, con qué se genera, qué falta y qué admite cada proveedor
  guion <id> "texto"                cambia el guion
  ajustes <id> [--estilo testimonio|ninguno] [--proveedor hedra] [--formato 9:16] [--detalle 720p] [--titulo "…"]
               [--audio <id|ninguno>]     adjunta un audio del Audio Studio (lo que dice va detrás del guion), o lo quita;
                                          el mismo id otra vez vuelve a copiar lo que el audio dice ahora
               [--prompt <modelo|directo>] quién escribe el prompt final antes de generar: el id de un modelo de IA, o
                                          «directo» para que vaya el estilo, el guion y el audio tal cual
               [--idioma es|en|pt|fr|it|de] en qué idioma habla (solo con clase referencia, que hace la voz); sin decirlo, español
  estimar <id>                      lo que costará, sin generar
  generar <id> [--nuevo] [--espera 30]   genera y espera. GASTA: solo cuando el usuario lo pida
  esperar <id> [--espera 30]        sigue esperando a uno que ya corre, sin generar nada
  cancelar <id>                     lo saca de la cola o corta al que corre
  quitar <id> foto|guia|voz         quita una pieza subida
  voz <id>                          le devuelve la voz del video guía a un video que salió mudo, sin generar`

const BASE = process.env.SLOTH_URL || `http://127.0.0.1:${process.env.PORT || 4848}`
/** Cada cuánto se mira por dónde va, y cuántas lecturas seguidas pueden fallar antes de dejar de esperar. */
const LATIDO = 4000
const FALLOS = 5
/** Lo que se espera a un trabajo, en minutos, si no se dice otra cosa con `--espera`. */
const ESPERA = 30
const CORRIENDO = ['cola', 'audio', 'subiendo', 'generando', 'bajando']

/** Lo que sale mal. `delServidor`: el mensaje lo escribió Sloth para quien mira la pantalla, y se le añade cómo se hace aquí. */
class Fallo extends Error {
  constructor(mensaje, delServidor = false) {
    super(mensaje)
    this.delServidor = delServidor
  }
}

function salir(mensaje) {
  console.error(mensaje)
  process.exit(1)
}

async function pedir(ruta, cuerpo) {
  let res
  try {
    res = await fetch(`${BASE}${ruta}`, cuerpo === undefined ? undefined : {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(cuerpo)
    })
  } catch (e) {
    throw new Fallo(`No se pudo hablar con Sloth en ${BASE}: ${e.message}. ¿Sigue abierto? Si usa otro puerto, va en SLOTH_URL.`)
  }
  const datos = await res.json().catch(() => null)
  if (!res.ok && datos?.error) throw new Fallo(datos.error, true)
  if (!res.ok) throw new Fallo(`Sloth respondió ${res.status} a ${ruta}. Si su backend es anterior a esta skill, pídele al usuario «Reiniciar backend».`)
  return datos
}

const estudio = () => pedir('/api/ugc/estudio')

async function trabajoDe(id) {
  const e = await estudio()
  const t = e.trabajos.find((x) => x.id === id)
  if (!t) throw new Fallo(`No hay ningún trabajo con el id «${id}». Los que hay: ${e.trabajos.map((x) => `${x.id} (${x.titulo})`).join(', ') || 'ninguno: se crean desde la pantalla de Modelos UGC'}.`)
  return { t, e }
}

/**
 * Las órdenes nuevas (cancelar, quitar, estimar, voz) solo existen en el backend que sirve `cola`. Uno anterior no las
 * conoce y no se le mandan: no se sabe qué haría con ellas.
 */
function pideBackendNuevo(e, orden) {
  if (!Array.isArray(e.cola)) throw new Fallo(`El Sloth que está corriendo es anterior a «${orden}» y no la entiende. Pídele al usuario que pulse «Reiniciar backend» y vuelve a intentarlo.`)
}

/** Si corre o espera su turno: lo dice la cola del servidor, y si no la sirve, el estado de la ficha. */
const corre = (t, e) => (Array.isArray(e.cola) ? e.cola.includes(t.id) : CORRIENDO.includes(t.estado))

const proveedorDe = (t, e) => e.proveedores.find((x) => x.id === t.proveedor)
const estiloDe = (e, id) => (e.estilos ?? []).find((x) => x.id === id)
const idiomaDe = (e, id) => (e.idiomas ?? []).find((x) => x.id === id)
const lista = (cosas) => cosas.join(', ')

/** Qué pide cada clase, que es lo que el agente tiene que saber para no prometer otra cosa. */
const CLASES = {
  habla: 'foto + voz (un audio, o un video del que se saca). Mueve la cara y la boca',
  movimiento: 'foto + video guía. Copia el cuerpo, la cara y los gestos del video',
  referencia: 'solo foto + texto, sin video ni audio. El video entero lo hace el proveedor desde el guion'
}

/** Lo que admite un proveedor, en una línea por cosa. Lo que el servidor no dice (un backend anterior) no se inventa. */
function capacidades(p) {
  const lineas = []
  if (Array.isArray(p.piezas)) lineas.push(`usa ${lista(p.piezas)}`)
  if (Array.isArray(p.formatos)) lineas.push(p.formatos.length ? `formatos ${lista(p.formatos)}` : 'formato: no se elige, sale con la forma del video guía')
  if (Array.isArray(p.resoluciones)) lineas.push(`detalle ${lista(p.resoluciones.map((r) => `${r.valor}${r.nota ? ` (${r.nota})` : ''}`))}`)
  if (p.usaGuion === false) lineas.push('NO lee el guion')
  if (p.usaEstilo === false) lineas.push('NO lee el estilo')
  if (Array.isArray(p.estilos)) lineas.push(`estilos ${lista(p.estilos)}`)
  if (p.limites?.maxSegundos) lineas.push(`guía de ${p.limites.minSegundos ?? 1} a ${p.limites.maxSegundos} s${p.limites.mbGuia ? ` y hasta ${p.limites.mbGuia} MB` : ''}`)
  return lineas
}

/** Lo que falta para poder generar, con las piezas que ese proveedor usa. Quien decide de verdad es el servidor. */
function falta(t, p) {
  if (!p) return `Su proveedor («${t.proveedor}») ya no está: cámbialo con «ajustes ${t.id} --proveedor …».`
  if (!t.piezas.foto) return 'Falta la foto: la sube el usuario desde la pantalla.'
  if (p.clase === 'movimiento' && !t.piezas.guia) return 'Falta el video guía (de ahí sale el movimiento; un audio solo no vale): lo sube el usuario desde la pantalla.'
  if (p.clase === 'habla' && !t.piezas.voz && !t.piezas.guia) return 'Falta la voz: el usuario sube un audio, o un video del que sacarla, desde la pantalla.'
  // Con un audio del Audio Studio adjunto, uno de «referencia» ya tiene qué decir: el guion puede ir vacío.
  const conAudio = p.clase === 'referencia' && !!t.audio?.dice
  if (p.usaGuion !== false && !(t.guion ?? '').trim() && !conAudio) return `Falta el guion: «guion ${t.id} "…"».`
  return undefined
}

/**
 * Los tramos de un trabajo encadenado, uno por clip, o ninguno si sale en un solo clip: solo con un proveedor de clase
 * referencia y un audio adjunto repartido en más de un tramo. Los tramos los calcula el servidor y vienen en la ficha.
 */
const tramosDe = (t, p) => (p?.clase === 'referencia' && t.audio?.tramos?.length > 1 ? t.audio.tramos : [])

/** Lo que se dice en un tramo: lo de dentro de sus «», sin la instrucción de cómo decirlo. */
const dichoEn = (dice) => [...(dice ?? '').matchAll(/«([^»]*)»/g)].map((m) => m[1]).join(' … ') || (dice ?? '')

/** Los clips de un trabajo encadenado: cuántos son, cuántos hay hechos y qué dice cada uno. */
function contarClips(t, p) {
  const tramos = tramosDe(t, p)
  if (!tramos.length) return
  const listo = (i) => !!t.clips?.[i]?.listo
  const hechos = tramos.filter((_, i) => listo(i)).length
  console.log(`Clips: ${tramos.length} encadenados (cada uno empieza en el último fotograma del anterior); hechos ${hechos} de ${tramos.length}`)
  tramos.forEach((x, i) => console.log(`  ${i + 1}. ${listo(i) ? 'hecho' : 'pendiente'}${t.clips?.[i]?.costo ? ` (${t.clips[i].costo})` : ''} · «${dichoEn(x.dice)}»`))
  if (hechos && hechos < tramos.length && t.estado !== 'listo') console.log(`  Los hechos están guardados y pagados: «generar ${t.id}» sigue desde el ${hechos + 1}; «generar ${t.id} --nuevo» los tira y paga todos otra vez.`)
}

/** Lo que el agente necesita saber de un trabajo, en texto corto. */
function contar(t, e) {
  const p = proveedorDe(t, e)
  const piezas = Object.entries(t.piezas).map(([k, v]) => `${k}: ${v}`)
  const estilo = estiloDe(e, t.estilo)
  console.log(`Trabajo ${t.id} · «${t.titulo}»`)
  console.log(`Estado: ${t.estado}${t.aviso ? ` (${t.aviso})` : ''}${corre(t, e) ? ' · corriendo o en cola' : ''}`)
  if (t.error) console.log(`Error: ${t.error}`)
  if (t.nota) console.log(`Nota: ${t.nota}`)
  if (t.hayVideo) console.log(t.estado === 'listo' ? 'Tiene video: resultado.mp4, en la carpeta del trabajo.' : 'Tiene guardado el video de un intento anterior (resultado.mp4).')
  if (t.remoto && t.remotoDe === t.proveedor && !corre(t, e)) console.log(`El proveedor conserva este trabajo a medias: «generar ${t.id}» lo recoge sin pagar otra vez; «generar ${t.id} --nuevo» lo manda de cero y paga de nuevo.`)
  console.log(`Tiene subido: ${piezas.length ? piezas.join(', ') : 'nada todavía'}`)
  if (Array.isArray(p?.piezas)) {
    const sobran = Object.keys(t.piezas).filter((k) => !p.piezas.includes(k))
    if (sobran.length) console.log(`  (${p.nombre} no usa ${lista(sobran)}: no se manda.)`)
  }
  console.log(`Guion: ${t.guion || '(vacío)'}${p?.usaGuion === false ? `\n  (${p.nombre} NO lee el guion: copia el video guía tal cual.)` : ''}`)
  if (t.audio) console.log(`Audio adjunto: «${t.audio.nombre}» (${t.audio.segundos} s): lo que dice va detrás del guion al generar${p && p.clase !== 'referencia' ? `
  (${p.nombre} no es de clase referencia: el audio adjunto no se manda.)` : ''}`)
  contarClips(t, p)
  if (p?.usaGuion !== false) console.log(t.orquestador ? `Prompt: lo escribe ${t.orquestador} antes de generar` : 'Prompt: directo')
  if (t.promptPreparado) console.log(`Prompt que se mandó: ${t.promptPreparado}`)
  if (p?.clase === 'referencia') console.log(`Idioma en que habla: ${idiomaDe(e, t.idioma ?? 'es')?.nombre ?? t.idioma ?? 'es'} (${t.idioma ?? 'es'}). La frase que lo fija se añade sola al prompt: no la escribas en el guion. Se cambia con «ajustes ${t.id} --idioma …».`)
  if (t.estilo) console.log(`Estilo: ${estilo?.nombre ?? t.estilo} (${t.estilo})${p?.usaEstilo === false ? ` · ${p.nombre} no lo lee` : estilo?.indicacion ? `. Al generar va delante del guion: «${estilo.indicacion}»` : '. Su indicación va delante del guion al generar'}`)
  else console.log('Estilo: ninguno')
  console.log(`Formato ${t.formato} · detalle ${t.resolucion} · con ${p?.nombre ?? t.proveedor} (clase ${p?.clase ?? '?'}${p && CLASES[p.clase] ? `: ${CLASES[p.clase]}` : ''})`)
  if (p) console.log(`Ese proveedor: ${p.que}`)
  if (p) for (const l of capacidades(p)) console.log(`  · ${l}`)
  if (p?.cobra) console.log(`Generar gasta: ${p.cobra}`)
  if (t.estimado) console.log(`Costará: ${t.estimado}`)
  if (t.segundos) console.log(`Dura ${t.segundos} s.`)
  if (t.costo) console.log(`Costo del último intento: ${t.costo}`)
  const f = corre(t, e) ? undefined : falta(t, p)
  console.log(f ? `Para generar: ${f}` : corre(t, e) ? '' : 'Para generar no falta nada. No generes sin que el usuario lo pida: gasta.')
  contarProveedores(e)
}

function contarProveedores(e) {
  console.log('\nProveedores con los que se puede generar:')
  for (const x of e.proveedores) console.log(`  ${x.id} (${x.clase}) · ${x.nombre}: ${x.que}${capacidades(x).length ? `\n      ${capacidades(x).join(' · ')}` : ''}${x.cobra ? `\n      ${x.cobra}` : ''}`)
  if (e.estilos?.length) console.log(`\nEstilos: ${lista(e.estilos.map((x) => x.id))} (o «ninguno»). Todos van con cualquier proveedor: el modo es el proveedor (flow = Google Flow; hedra, runway y replicate = Premium). «flow» es el estilo Natural.`)
  if (e.idiomas?.length) console.log(`Idiomas en que habla (solo clase referencia): ${lista(e.idiomas.map((x) => `${x.id} (${x.nombre})`))}.`)
}

/** El valor de una bandera (`--formato 9:16`), o nada si no está. Sin valor es un error, no un cambio vacío. */
function bandera(resto, nombre) {
  const i = resto.indexOf(`--${nombre}`)
  if (i < 0) return undefined
  const v = resto[i + 1]
  if (v === undefined || v.startsWith('--')) throw new Fallo(`A --${nombre} le falta el valor.`)
  return v
}

/**
 * Comprueba unos ajustes contra lo que admite el proveedor con que quedará el trabajo, y dice qué cambiar. El servidor
 * lo vuelve a comprobar: esto es para fallar antes y con el arreglo dicho en órdenes de este script.
 */
function revisarAjustes(t, e, cambios) {
  const avisos = []
  const destino = e.proveedores.find((x) => x.id === (cambios.proveedor ?? t.proveedor))
  if (cambios.proveedor && !destino) throw new Fallo(`No hay ningún proveedor «${cambios.proveedor}». Hay: ${lista(e.proveedores.map((x) => x.id))}.`)
  if (!destino) return avisos
  const otro = destino.id !== t.proveedor
  const ids = (e.estilos ?? []).map((x) => x.id)

  if (cambios.estilo !== undefined && cambios.estilo !== 'ninguno') {
    if (ids.length && !ids.includes(cambios.estilo)) throw new Fallo(`El estilo «${cambios.estilo}» no existe. Hay: ${lista(ids)} (o «ninguno» para quitarlo).`)
    if (Array.isArray(destino.estilos) && !destino.estilos.includes(cambios.estilo)) {
      const van = e.proveedores.filter((x) => x.estilos?.includes(cambios.estilo)).map((x) => x.id)
      throw new Fallo(`${destino.nombre} no va con el estilo «${cambios.estilo}» (los suyos: ${lista(destino.estilos)}). Ese estilo va con: ${lista(van) || 'ninguno'}. Añade «--proveedor ${van[0] ?? '…'}» a esta misma orden, o elige otro estilo.`)
    }
  }
  if (cambios.idioma !== undefined) {
    const idiomas = (e.idiomas ?? []).map((x) => x.id)
    if (idiomas.length && !idiomas.includes(cambios.idioma)) throw new Fallo(`El idioma «${cambios.idioma}» no está. Hay: ${lista(idiomas)}.`)
    if (destino.clase && destino.clase !== 'referencia') avisos.push(`${destino.nombre} no hace la voz (clase ${destino.clase}): el idioma se guarda, pero no cambia lo que sale.`)
  }
  // Al cambiar de proveedor sin decir el estilo, el servidor pone el que le toca («flow» va y viene con Google Flow).
  if (otro && cambios.estilo === undefined && Array.isArray(destino.estilos) && t.estilo && !destino.estilos.includes(t.estilo)) avisos.push(`El estilo «${t.estilo}» no va con ${destino.nombre}: el servidor pone el suyo.`)

  const formato = cambios.formato ?? t.formato
  if (cambios.formato && e.formatos && !e.formatos.includes(cambios.formato)) throw new Fallo(`El formato «${cambios.formato}» no está. Hay: ${lista(e.formatos)}.`)
  if (Array.isArray(destino.formatos)) {
    if (destino.formatos.length && !destino.formatos.includes(formato)) throw new Fallo(`${destino.nombre} solo hace ${destino.formatos.join(' o ')}, y el trabajo ${cambios.formato ? 'quedaría' : 'está'} en ${formato}. Añade «--formato ${destino.formatos[0]}» a esta misma orden.`)
    if (!destino.formatos.length && cambios.formato) avisos.push(`${destino.nombre} no elige formato: el video sale con la forma del video guía. Se guarda, pero no cambia lo que sale.`)
  }

  if (cambios.resolucion) {
    if (e.resoluciones && !e.resoluciones.includes(cambios.resolucion)) throw new Fallo(`El detalle «${cambios.resolucion}» no está. Hay: ${lista(e.resoluciones)}.`)
    const valores = (destino.resoluciones ?? []).map((r) => r.valor)
    if (valores.length === 1 && valores[0] !== cambios.resolucion) avisos.push(`${destino.nombre} solo saca ${valores[0]}: se queda en ${valores[0]}.`)
    if (valores.length > 1 && !valores.includes(cambios.resolucion)) throw new Fallo(`${destino.nombre} solo saca ${valores.join(' o ')}: usa «--detalle ${valores[0]}».`)
    const nota = destino.resoluciones?.find((r) => r.valor === cambios.resolucion)?.nota
    if (nota) avisos.push(`${cambios.resolucion} en ${destino.nombre}: ${nota}.`)
  }
  return avisos
}

/** Lo que dice el servidor está escrito para quien mira la pantalla: esto lo pasa a órdenes de este script. */
function conPista(mensaje, id) {
  const pistas = []
  if (/Reintentar|Generar/.test(mensaje)) pistas.push(`«Reintentar» o «Generar» en la pantalla es «generar ${id}» aquí; mandarlo de cero es «generar ${id} --nuevo».`)
  if (/Opciones →/.test(mensaje)) pistas.push('Lo de Opciones lo arregla el usuario, no tú: díselo y no reintentes hasta que lo haga.')
  if (/está corriendo|se está generando/.test(mensaje)) pistas.push(`Espéralo con «esperar ${id}» o córtalo con «cancelar ${id}».`)
  if (/cambia el formato/.test(mensaje)) pistas.push(`Se cambia con «ajustes ${id} --formato …».`)
  if (/cambia el detalle/.test(mensaje)) pistas.push(`Se cambia con «ajustes ${id} --detalle …».`)
  if (/estilo/.test(mensaje) && /proveedor|Google Flow/.test(mensaje)) pistas.push(`Estilo y proveedor se cambian juntos: «ajustes ${id} --estilo … --proveedor …».`)
  return pistas.length ? `${mensaje}\n${pistas.map((p) => `  → ${p}`).join('\n')}` : mensaje
}

/**
 * Se queda mirando un trabajo hasta que deja de correr, contando por dónde va. Sale cuando termina, cuando falla,
 * cuando lo cancelan (vuelve a borrador, o a listo con su nota) y, pase lo que pase, al cumplirse el tope.
 */
async function esperar(id, minutos) {
  const hasta = Date.now() + minutos * 60_000
  let ultimo = ''
  let fallos = 0
  for (;;) {
    await new Promise((r) => setTimeout(r, LATIDO))
    let ahora, e
    try {
      ;({ t: ahora, e } = await trabajoDe(id))
      fallos = 0
    } catch (error) {
      // Una lectura suelta que falla no es que el trabajo fallara: se insiste un poco.
      if (/No hay ningún trabajo/.test(error.message) || ++fallos >= FALLOS) throw error
      continue
    }
    const dice = ahora.aviso ?? ahora.estado
    if (dice !== ultimo) console.log(`· ${dice}`)
    ultimo = dice
    if (!corre(ahora, e)) return cerrar(ahora)
    if (Date.now() > hasta) {
      console.log(`Lleva más de ${minutos} min y sigue corriendo en Sloth (${dice}). No lo generes otra vez: se mira con «ver ${id}», se sigue esperando con «esperar ${id}» y se corta con «cancelar ${id}».`)
      return
    }
  }
}

/** Cómo quedó un trabajo que ya no corre. */
function cerrar(t) {
  if (t.estado === 'error') {
    const sigue = t.remoto && t.remotoDe === t.proveedor ? `\nEl proveedor conserva el trabajo: «generar ${t.id}» lo recoge sin pagar otra vez; «generar ${t.id} --nuevo» lo manda de cero.` : ''
    salir(`Falló: ${conPista(t.error ?? 'sin motivo', t.id)}${t.hayVideo ? '\nEl video de antes sigue guardado.' : ''}${sigue}`)
  }
  if (t.estado === 'listo') {
    // Lo que dura solo se sabe cuando lo marca una voz o un video guía: con Google Flow no se mide.
    console.log(`Listo${t.segundos ? `: ${t.segundos} s de video` : ''}${t.costo ? `${t.segundos ? ',' : ':'} ${t.costo}` : ''}. Está en resultado.mp4, en la carpeta del trabajo, y ya se ve en la pantalla.`)
    if (t.nota) console.log(`Nota (léela: puede ser que el video sea el de antes, o que saliera sin voz): ${conPista(t.nota, t.id)}`)
    return
  }
  console.log(`No se generó: quedó en ${t.estado}.${t.nota ? ` ${conPista(t.nota, t.id)}` : ''}`)
}

function minutosDe(resto) {
  const v = bandera(resto, 'espera')
  if (v === undefined) return ESPERA
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) throw new Fallo('--espera va en minutos: un número mayor que cero.')
  return n
}

async function hacer() {
  const [orden, ...args] = process.argv.slice(2)
  if (!orden || orden === 'ayuda' || orden === '--help' || orden === '-h') return console.log(AYUDA)
  const id = args[0] && !args[0].startsWith('--') ? args[0] : undefined
  const resto = id ? args.slice(1) : args

  if (orden === 'ver' && !id) {
    const e = await estudio()
    console.log(e.trabajos.length ? `Trabajos:\n${e.trabajos.map((t) => `  ${t.id} · «${t.titulo}» · ${t.estado} · ${t.proveedor}${t.estilo ? ` · ${t.estilo}` : ''}`).join('\n')}` : 'No hay ningún trabajo: se crean desde la pantalla de Modelos UGC.')
    return contarProveedores(e)
  }
  if (!['ver', 'guion', 'ajustes', 'estimar', 'generar', 'esperar', 'cancelar', 'quitar', 'voz'].includes(orden)) throw new Fallo(`No sé hacer «${orden}».\n${AYUDA}`)
  if (!id) throw new Fallo(`Falta el id del trabajo: «${orden} <id>». Con «ver» a secas salen todos.`)

  const { t, e } = await trabajoDe(id)
  const p = proveedorDe(t, e)

  if (orden === 'ver') return contar(t, e)

  if (orden === 'guion') {
    const texto = resto.join(' ').trim()
    if (!texto) throw new Fallo('Escribe el guion entre comillas.')
    const tope = e.topes?.guion
    if (tope && texto.length > tope) throw new Fallo(`El guion tiene ${texto.length} caracteres y el tope es ${tope}: acórtalo.`)
    await pedir('/api/ugc/estudio/editar', { id, guion: texto })
    console.log('Guion guardado.')
    if (p?.usaGuion === false) console.log(`Ojo: ${p.nombre} NO lee el guion (copia el video guía tal cual). Queda guardado por si se cambia de proveedor, pero no cambia lo que sale.`)
    else if (t.estilo && p?.usaEstilo !== false) console.log(`Al generar lleva delante la indicación del estilo «${t.estilo}»: que no la repita ni la contradiga.`)
    return
  }

  if (orden === 'ajustes') {
    const cambios = {}
    for (const [nombre, campo] of [['estilo', 'estilo'], ['proveedor', 'proveedor'], ['formato', 'formato'], ['detalle', 'resolucion'], ['titulo', 'titulo']]) {
      const v = bandera(resto, nombre)
      if (v !== undefined) cambios[campo] = v
    }
    // El audio adjunto y quién escribe el prompt: «ninguno» y «directo» los quitan, y lo demás lo comprueba el servidor.
    const audio = bandera(resto, 'audio')
    const prompt = bandera(resto, 'prompt')
    if (audio !== undefined) cambios.audio = audio
    if (prompt !== undefined) cambios.orquestador = prompt
    const idioma = bandera(resto, 'idioma')
    if (idioma !== undefined) cambios.idioma = idioma
    if (!Object.keys(cambios).length) throw new Fallo('Di qué cambiar: --estilo, --proveedor, --formato, --detalle, --titulo, --audio, --prompt o --idioma.')
    const avisos = revisarAjustes(t, e, cambios)
    const nuevo = await pedir('/api/ugc/estudio/editar', { id, ...cambios })
    // Un backend anterior a los adjuntos se calla lo que no conoce: se dice, para no dar por puesto lo que no se puso.
    if (audio !== undefined && audio !== 'ninguno' && !nuevo.audio) avisos.push('el audio no quedó adjunto: el Sloth que corre es anterior a esto. Pídele al usuario «Reiniciar backend».')
    if (prompt !== undefined && prompt !== 'directo' && !nuevo.orquestador) avisos.push('quién escribe el prompt no quedó guardado: el Sloth que corre es anterior a esto. Pídele al usuario «Reiniciar backend».')
    if (idioma !== undefined && nuevo.idioma !== idioma) avisos.push('el idioma no quedó guardado: el Sloth que corre es anterior a esto. Pídele al usuario «Reiniciar backend».')
    const q = e.proveedores.find((x) => x.id === nuevo.proveedor)
    console.log(`Ajustes guardados. Queda: ${q?.nombre ?? nuevo.proveedor} (clase ${q?.clase ?? '?'}) · estilo ${nuevo.estilo ?? 'ninguno'} · formato ${nuevo.formato} · detalle ${nuevo.resolucion}.`)
    if (audio !== undefined) console.log(nuevo.audio ? `Audio adjunto: «${nuevo.audio.nombre}» (${nuevo.audio.segundos} s): lo que dice va detrás del guion al generar${q && q.clase !== 'referencia' ? `, pero ${q.nombre} no es de clase referencia y no lo manda` : ''}.` : 'Sin audio adjunto.')
    if (prompt !== undefined) console.log(nuevo.orquestador ? `Prompt: lo escribe ${nuevo.orquestador} antes de generar.` : 'Prompt: directo.')
    if (idioma !== undefined && nuevo.idioma === idioma) console.log(`Idioma en que habla: ${idiomaDe(e, idioma)?.nombre ?? idioma} (${idioma}).`)
    for (const a of avisos) console.log(`Ojo: ${a}`)
    if (q?.id !== t.proveedor && q?.cobra) console.log(`Generar gasta: ${q.cobra}`)
    const f = falta(nuevo, q)
    if (f) console.log(`Para generar: ${f}`)
    return
  }

  if (orden === 'estimar') {
    pideBackendNuevo(e, orden)
    // Lo que se sabe sin preguntar ya viene en la ficha: preguntarlo otra vez sube archivos para nada.
    if (t.estimado) return console.log(`Costará: ${t.estimado}`)
    const r = await pedir('/api/ugc/estudio/estimar', { id })
    return console.log(r.estimado ? `Costará: ${r.estimado}` : 'El proveedor no dijo lo que cuesta.')
  }

  if (orden === 'generar') {
    const nuevo = resto.includes('--nuevo')
    const minutos = minutosDe(resto)
    if (corre(t, e)) console.log('Ya estaba corriendo: no se manda otra vez, se espera a que termine.')
    else {
      if (nuevo) pideBackendNuevo(e, 'generar --nuevo')
      if (p?.cobra) console.log(`Gasta: ${p.cobra}${t.estimado ? ` Costará: ${t.estimado}.` : ''}`)
      if (!nuevo && t.remoto && t.remotoDe === t.proveedor) console.log('El proveedor ya tenía este trabajo: se recoge lo que haya hecho, sin pagar otra vez.')
      else if (t.estado === 'listo' || t.hayVideo) console.log('Ya tenía video: esto es una toma nueva y vuelve a gastar. El video de ahora se conserva hasta que el nuevo esté entero.')
      await pedir('/api/ugc/estudio/generar', nuevo ? { id, nuevo: true } : { id })
    }
    // Se queda esperando y va contando, que es lo que el usuario ve en el chat.
    return esperar(id, minutos)
  }

  if (orden === 'esperar') {
    if (!corre(t, e)) {
      console.log('No está corriendo.')
      return cerrar(t)
    }
    return esperar(id, minutosDe(resto))
  }

  if (orden === 'cancelar') {
    pideBackendNuevo(e, orden)
    if (!corre(t, e)) throw new Fallo(`Ese trabajo no está corriendo ni en cola (está en ${t.estado}): no hay nada que cancelar.`)
    const r = await pedir('/api/ugc/estudio/cancelar', { id })
    // En cola sale al momento; al que corre se le corta en su siguiente latido.
    if (r.aviso === 'Cancelando') {
      console.log('Cancelando…')
      return esperar(id, 1)
    }
    return cerrar(r)
  }

  if (orden === 'quitar') {
    pideBackendNuevo(e, orden)
    const que = resto[0]
    const tiene = Object.keys(t.piezas)
    if (!que) throw new Fallo(`Di qué pieza quitar: «quitar ${id} ${tiene.join('|') || 'foto|guia|voz'}».`)
    if (!tiene.includes(que)) throw new Fallo(`Ese trabajo no tiene «${que}» subida. Tiene: ${lista(tiene) || 'nada'}.`)
    const r = await pedir('/api/ugc/estudio/quitar', { id, que })
    console.log(`Quitada: ${que}. Queda subido: ${lista(Object.keys(r.piezas)) || 'nada'}.`)
    const f = falta(r, p)
    if (f) console.log(`Para generar: ${f}`)
    return
  }

  if (orden === 'voz') {
    pideBackendNuevo(e, orden)
    const r = await pedir('/api/ugc/estudio/voz', { id })
    return console.log(r.nota ? `Sigue con nota: ${r.nota}` : 'El video ya tiene su voz. No se generó nada ni costó nada.')
  }
}

try {
  await hacer()
} catch (e) {
  if (!(e instanceof Fallo)) throw e
  const id = process.argv[3] && !process.argv[3].startsWith('--') ? process.argv[3] : '<id>'
  salir(e.delServidor ? conPista(e.message, id) : e.message)
}
