import { esEditor, observar, ocultarCuenta } from '../actividad-medios.ts'
import { activo, cuentaBreve, type ActividadMedio } from '../../shared/actividad-medios.ts'
import { buscarResultado, firma, revisarVideo } from './recuperar.ts'
import { presupuestos } from './presupuesto.ts'
import type { RegistroFlow } from '../../shared/flow.ts'
import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { open, readFile, readdir, rm } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import { moverProyectos } from '../borrar-hilo.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { McpStdioServerConfig } from '@anthropic-ai/claude-agent-sdk'
import type { Browser, Page } from 'playwright-core'
import { A_LA_VEZ, AVISO_FRENADA, AVISO_INUSUAL, CALIDADES_CLIP, type CalidadClip, CALMA, CALMA_INUSUAL, type CargoFlow, cargoDeFallo, type Descanso, descansoNuevo, descansoVids, elegirCuenta, espacioEntrePedidos, esCalidadClip, esVids, etiquetaDeFallo, type FalloFlow, type FaseFlow, FORMATOS_IMAGEN, FORMATOS_VIDEO, INGREDIENTES_VIDS, ladoCortoDeMp4, type Motivo, MODELOS_IMAGEN, MODELOS_VIDEO, modeloDeImagen, motivoDeAviso, motivoDeVids, esOmni, PAUSA_CUENTA, puede, referenciasDeVideo, RESOLUCIONES_OMNI, type Saldo, SEGUNDOS_OMNI, SEGUNDOS_VIDS, tipoDeArchivo, TOPE_CREDITOS, type TrabajoFlowPublico, VIDEO_MAS_BARATO } from '../../shared/flow.ts'
import type { EstadoFlow, GastoFlow, SaldoFlow, TrabajoFlow } from '../../shared/types.ts'
import { VENTA } from '../../shared/venta.ts'
import type { ImagenDelPlan } from '../extras.ts'
import { AJUSTES_EDICION_IMAGEN, areaDeContorno, ESTILOS_IMAGEN, HERRAMIENTAS_IMAGEN, LIMITE_MARCAS, LIMITE_PUNTOS_MARCA, MODELO_RECORTE, MODELO_SUBIDA, PEDIDO_RECORTE, planDeFusion, REGLA_ZONAS_IMAGEN, REGLAS_EDICION_IMAGEN, type EstiloImagen, type ImagenEstudio, type MarcaImagen, type PasoImagen, type PlanFusion } from '../../shared/estilos-imagen.ts'
import { ESCALAS_MAGNIFIC, IMAGEN_MYSTIC, MODELO_MEJORA, PROPORCIONES_MYSTIC, pedidoMejora, type TrabajoMagnific } from '../../shared/magnific.ts'
import { guardar } from '../disco.ts'
import { cuerpo, json } from '../http.ts'
import { type CuentaFlow, cuentasFlow, nombreNavegador } from './cuentas.ts'
import { registroFlow } from './registro.ts'
import { Atascado, bajar, diagnosticarEnFlow, generarEnFlow, leerSaldo, paginaFlow, type PasoDiagnostico, ponerAportar, Rechazado, saldoEnFlow, SinConexion, SinEmpezar, SinModelo, URL_FLOW } from './pagina.ts'
import { arbolDe } from '../curar.ts'
import { avisarVigia } from '../vigia.ts'
import { esDeLaPagina } from '../../shared/vigia.ts'
import type { PromptPreparado, registroDeImagen } from './hilo-imagen.ts'
import { generarEnVids, paginaVids } from './vids.ts'

/**
 * Las imágenes (Nano Banana) y los videos (Veo) de Google Flow, en las cuentas de Google del usuario, como los generaría
 * él a mano: Flow no tiene API. Los agentes los piden con el MCP `flow` (`mcp.mjs`), que habla con la API de aquí.
 *
 * Genera con la cuenta de la voz (`server/voz/`, en su Edge y en su turno) y con las que se agreguen en Opciones
 * (`cuentas.ts`, cada una en su Edge), hasta `A_LA_VEZ` a la vez. Cada pedido va a la cuenta libre que lleva más sin
 * generar (`elegirCuenta`), para gastar parejo. Si Flow no lo empieza (sin créditos, frenada, sin sesión) no gastó: la
 * cuenta descansa (`descansos`) y el pedido pasa a otra que no lo haya probado. Si ninguna puede, falla diciendo cuándo
 * vuelven. La sesión de Google no la tiene ningún agente. Lo generado queda en un proyecto de Flow para Sloth
 * (`proyectos`, uno por cuenta), y lo que dura cada pedido está en `pagina.ts`.
 *
 * Si Flow muestra «actividad inusual», la cuenta descansa. Solo se retoma el pedido si se sabe que no gastó.
 * Cuando el saldo es incierto se conserva la reserva. Un video que Flow rechazó sin cobrar se
 * pide solo una vez más, porque el sonido se genera de nuevo y suele pasar (cerca de 1 de cada 5 de Veo 3.1 - Lite cae
 * en el filtro de audio, según useapi.net). Si la cuenta no tiene el modelo (`SinModelo`), pasa a otra sin descansarla.
 * Los pedidos van con ritmo (`espacioEntrePedidos`, `PAUSA_CUENTA`), y tras una frenada, de uno en uno durante `CALMA`
 * (`CALMA_INUSUAL` si fue «actividad inusual»): todas las cuentas salen de la misma conexión, y Google las ve juntas.
 *
 * Si la conexión no da antes de pedir nada (una subida que no entra, una página que no carga: `SinConexion`), no gastó y
 * la cuenta no tiene la culpa: el pedido vuelve al frente de la fila y se reintenta solo, cada vez más espaciado
 * (`ESPERAS_RED`). Con dos fallos de red seguidos la fila va de uno en uno —hasta que uno salga bien o pase un rato sin más
 * fallos (`CALMA_RED`)—, para no saturar la conexión. El agente solo espera; se le avisa cuándo será el siguiente intento
 * (`TrabajoFlow.aviso`).
 *
 * Gasta los créditos del usuario, y por eso: cada pedido lee el costo antes de generar y no pasa de `tope`; si no cambió
 * nada desde el último archivo de esa ruta (`.huella`), no pide nada, y uno igual que ya está en fila no se repite. Cada
 * pedido queda en disco con su fase (`registro.ts`, ADR 0035): un video que pudo cobrarse sin bajar queda `incierto` y
 * no se pide otra vez sin `repetir`, ni tras un reinicio. `cuenta` fija la cuenta; `/api/flow/diagnostico` revisa cada
 * cuenta sin generar.
 *
 * Lo que le queda a cada cuenta (`saldos`) se lee del menú de su cuenta en Flow tras cada video, y de todas al pedirlo
 * (`/api/flow/saldos`, desde Opciones). Con menos de lo que cuesta el video más barato, la cuenta descansa hasta que se
 * renueve. Lo gastado en videos se apunta por día y por cuenta (`uso`), para verlo en Opciones.
 *
 * `aportar` es «Ayudar a mejorar Flow»: que Google use lo generado para sus productos. Sale apagado aunque en Flow venga
 * encendido, y cada quien lo cambia en Opciones. Se pone en cada cuenta antes de su primer pedido; si no se puede, no se
 * genera.
 *
 * Google Vids (`vids.ts`, `MODELO_VIDS`) es un modelo más de video, en la misma fila y con las mismas cuentas: no gasta
 * créditos de Flow sino el cupo de Vids de cada cuenta, que va aparte. Por eso su descanso también (`descansosVids`): una
 * cuenta sin cupo de Vids sigue haciendo videos en Flow, y al revés. Vids no dice cuánto le queda a una cuenta.
 *
 * `derechos` es la fecha en que el usuario confirmó que tiene los derechos de las imágenes que manda (referencias y
 * fotogramas) y que cumple la política de Google. Al subir una imagen, Flow pide aceptar eso mismo, y solo con esta
 * confirmación Sloth acepta por él (`subir` en `pagina.ts`): sin ella, un pedido con imágenes no se hace.
 *
 * El estudio de Imágenes (`/api/flow/estudio`, `web/src/EstudioImagenes.tsx`): cada quien pide una imagen sin agente, con un
 * estilo (`shared/estilos-imagen.ts`), un modelo de Flow (por la misma fila y las mismas cuentas de aquí), ChatGPT
 * (`imagen-codex.ts`), Mystic de Magnific, o el recorte local que quita el fondo (`recorte.ts`); Magnific también le sube
 * la resolución a una (`MODELO_MEJORA`), por su propia fila (`server/magnific.ts`). Editar una de la galería la manda como
 * referencia, con las zonas que marcaste (cambiar, quitar, conservar) y los ajustes de un clic (`AJUSTES_EDICION_IMAGEN`)
 * dichos en el pedido; también una imagen tuya, subida con `/api/flow/estudio/subir`. Con un modelo de «Prompt», un
 * agente escribe antes el pedido (`preparar`) y el estudio lo guarda como un chat de la imagen (`hilo-imagen.ts`). Todo
 * queda en `data/imagenes`: la imagen, su `.huella` y sus datos en un `.json`. Hasta `LIMITE_ESTUDIO` pedidos a la vez.
 */

type Trabajo = TrabajoFlow & {
  hilo?: string
  proyecto?: string
  tarjeta?: string
  anteriores?: string[]
  reservado?: number
  pausas?: number
  estudio?: EncargoImagen
  prompt: string
  salida: string
  huella: string
  tope: number
  formato: string
  referencias: string[]
  cuadros: string[]
  /** Las cuentas donde Flow no lo empezó, y lo último que dijo. */
  probadas: string[]
  ultimo?: string
  /** Las veces que no salió por la conexión, y desde cuándo puede volver a probar. */
  fallosDeRed?: number
  desde?: number
  /** En qué va, lo que se sabe de su cobro si falló y dónde falló (`registro.ts`, #33). */
  fase: FaseFlow
  cargo?: CargoFlow
  fallo?: FalloFlow
  /** La única cuenta con que se genera, si el pedido la fijó: no pasa a otra. */
  cuentaFija?: string
  /** Ya se pidió otra vez tras un rechazo que no cobró: no se repite más. */
  repetido?: boolean
  creado: number
  /** Si falló solo porque Google pausó las cuentas: cuándo acaba la pausa. No gastó, y entonces se puede pedir otra vez. */
  vuelve?: number
}
interface Ajustes {
  calmaHasta?: number
  aportar?: boolean
  derechos?: string
  /** Con qué calidad se bajan los clips (`CALIDADES_CLIP`); sin ella, 720p. */
  calidad?: CalidadClip
  proyectos?: Record<string, string>
  descansos?: Record<string, Descanso>
  /** Los de Google Vids, que tiene su propio cupo, y su archivo para Sloth en cada cuenta. */
  descansosVids?: Record<string, Descanso>
  proyectosVids?: Record<string, string>
  saldos?: Record<string, SaldoFlow>
  /** Por día (AAAA-MM-DD, del equipo) y por cuenta, los videos hechos y sus créditos. */
  uso?: Record<string, Record<string, GastoFlow>>
}
/** Lo que Flow toma de la voz (`voz()`): su cuenta de Google y su Edge. */
export interface Google {
  cuenta(): string | null
  enEdge<T>(fn: (b: Browser) => Promise<T>): Promise<T>
  abrirEnEdge(url: string): Promise<void>
}

const ESPERA_MAXIMA = 50_000
/** Lo que espera un pedido antes de reintentar tras cada fallo de la conexión. Tras el último, falla. */
const ESPERAS_RED = [30_000, 60_000, 120_000, 240_000]
/** Tras 2 fallos de red seguidos la fila va de uno en uno; vuelve a la normalidad si pasa este rato sin más fallos. */
const CALMA_RED = 120_000
const SIN_CUENTA =
  'No hay cuenta de Google conectada: que el usuario conecte una en Opciones → Voz o agregue una en Opciones → Google Flow. En cuanto la conecte, vuelve a pedirlo en este mismo hilo: Sloth la toma al momento, sin abrir otro chat.'
/** Mientras se agrega una cuenta en Opciones → Google Flow: cuenta al cerrar la ventana del navegador donde se entró. */
const AGREGANDO =
  'El usuario está agregando una cuenta de Google en Opciones → Google Flow: cuenta en cuanto cierre la ventana del navegador donde entró (ya dentro de Flow). Pídele que la cierre y vuelve a pedirlo en este mismo hilo.'
const SIN_DERECHOS = 'Para mandar imágenes a Flow (referencias o fotogramas), el usuario debe confirmar que tiene sus derechos, en Opciones → Google Flow. No se generó nada.'
const IMAGEN = /\.(png|jpe?g|webp)$/i
const POR_QUE: Record<Motivo, string> = { creditos: 'sin créditos de video', frenada: 'Google la pausó un rato por «actividad inusual»', sesion: 'perdió la sesión' }
const hora = (ms: number) => new Date(ms).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })
const dia = (ms: number) => new Date(ms).toLocaleDateString('sv')
/** Los días de `uso` que se guardan. */
const DIAS_DE_USO = 62
const sumar = (a: GastoFlow, b: GastoFlow): GastoFlow => ({ videos: a.videos + b.videos, creditos: a.creditos + b.creditos })
const NADA: GastoFlow = { videos: 0, creditos: 0 }

interface MotoresEstudio {
  preparar(modelo: string, prompt: string, formato: string, carpeta: string): Promise<PromptPreparado>
  chatgpt(prompt: string, formato: string, carpeta: string, referencia?: string): Promise<Uint8Array>
  /** Los modelos de imágenes del plan de `privado/` (`server/extras.ts`), y dibujar con uno. */
  premium?: { imagenes: ImagenDelPlan[]; dibujar(modelo: string, prompt: string, formato: string, referencia?: string): Promise<Uint8Array> }
  quitarFondo?(referencia: string, marcas: MarcaImagen[]): Promise<Uint8Array>
  /**
   * Magnific (`server/magnific.ts`): mejorar una imagen o crear con Mystic. Escribe la salida y su `.huella` él mismo, así
   * que lo ya pagado sale en la galería aunque Sloth se cierre a medias.
   */
  magnific?: { conectada(): boolean; hacer(p: Pick<TrabajoMagnific, 'tipo' | 'entrada' | 'salida' | 'huella' | 'escala' | 'prompt' | 'formato'>): Promise<unknown> }
  /** Funde la editada sobre su original según el plan (`server/flow/fundir.ts`); `null` si no se pudo. */
  fundir?(original: string, editada: string, plan: PlanFusion, png: boolean): Promise<Uint8Array | null>
  registrar?: ReturnType<typeof registroDeImagen>
}
type EncargoImagen = ImagenEstudio & { estado: 'en-fila' | 'preparando' | 'generando' | 'error'; error?: string; paso?: PasoImagen }
const LIMITE_ESTUDIO = 6
const ID_IMAGEN = /^\d{13}-[a-f0-9]{12}$/
const MAX_SUBIDA = 25 * 1024 * 1024

/** El ancho y el alto de un PNG o de un JPEG, leídos de sus cabeceras (sin decodificarlo). */
function tamanoDeImagen(b: Uint8Array): { ancho: number; alto: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  if (b[0] === 0x89) return b.length >= 24 ? { ancho: v.getUint32(16), alto: v.getUint32(20) } : null
  let i = 2
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null
    const marca = b[i + 1]!
    if (marca === 0xff) { i++; continue }
    // Marcas sin longitud: SOI, EOI, RSTn y TEM.
    if (marca === 0x01 || marca === 0xd8 || marca === 0xd9 || (marca >= 0xd0 && marca <= 0xd7)) { i += 2; continue }
    // SOF0 a SOF15, sin DHT (c4), JPG (c8) ni DAC (cc): ahí van el alto y el ancho.
    if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc)
      return { alto: v.getUint16(i + 5), ancho: v.getUint16(i + 7) }
    i += 2 + v.getUint16(i + 2)
  }
  return null
}

/** El formato de la galería (`FORMATOS_IMAGEN`) cuya proporción se parece más a la de la imagen subida. */
function formatoMasCercano({ ancho, alto }: { ancho: number; alto: number }): string {
  const proporcion = Math.log(ancho / alto)
  return Object.keys(FORMATOS_IMAGEN).reduce((mejor, f) => {
      const [w, h] = f.split(':').map(Number) as [number, number]
      const distancia = Math.abs(proporcion - Math.log(w / h))
      return distancia < mejor.distancia ? { f, distancia } : mejor
    }, { f: '1:1', distancia: Infinity }).f
}
function marcaValida(m: MarcaImagen | null) {
  return !!m && [m.x, m.y, m.ancho, m.alto].every((n) => Number.isFinite(n) && n >= 0 && n <= 100)
    && m.ancho > 0 && m.alto > 0 && m.x + m.ancho <= 100.001 && m.y + m.alto <= 100.001
    && (m.herramienta === undefined || (typeof m.herramienta === 'string' && Object.hasOwn(HERRAMIENTAS_IMAGEN, m.herramienta)))
    && (m.contorno === undefined || (Array.isArray(m.contorno) && m.contorno.length >= 3 && m.contorno.length <= LIMITE_PUNTOS_MARCA
      && m.contorno.every((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y)
        && p.x >= m.x && p.x <= Math.min(100, m.x + m.ancho + .001)
        && p.y >= m.y && p.y <= Math.min(100, m.y + m.alto + .001))
      && areaDeContorno(m.contorno) >= .5))
}

function describirMarca(m: MarcaImagen, i: number): string {
  const instruccion = m.herramienta ? HERRAMIENTAS_IMAGEN[m.herramienta].instruccion : ''
  const zona = m.contorno
    ? `Contorno cerrado, pares (x,y) en % desde la esquina superior izquierda: ${m.contorno.map(({ x, y }) => `(${x},${y})`).join(' ')}. Solo el interior delimitado por este contorno pertenece a la zona.`
    : `x=${m.x}%, y=${m.y}%, ancho=${m.ancho}%, alto=${m.alto}% desde la esquina superior izquierda.`
  return `Zona ${i + 1}: ${zona} ${instruccion}`.trimEnd()
}

/** Lo de fuera que usa la fila: la página de Flow y las cuentas agregadas. Las pruebas ponen lo suyo (`flow-red.test.ts`). */
const EN_FLOW = { cuentasFlow, diagnosticarEnFlow, generarEnFlow, leerSaldo, paginaFlow, ponerAportar, saldoEnFlow }
export type EnFlow = typeof EN_FLOW

export function flow(app: string, google: Google, motores?: MotoresEstudio, deFuera: Partial<EnFlow> = {}) {
  // Con los nombres de lo importado, para que lo demás no cambie.
  const { cuentasFlow, diagnosticarEnFlow, generarEnFlow, leerSaldo, paginaFlow, ponerAportar, saldoEnFlow } = { ...EN_FLOW, ...deFuera }
  const carpeta = join(app, 'data', 'flow')
  const estudio = join(app, 'data', 'imagenes')
  const metadatosEstudio = new Map<string, ImagenEstudio>()
  async function leerImagenEstudio(nombre: string) {
    const cache = metadatosEstudio.get(nombre)
    if (cache) return cache
    try {
      const datos = JSON.parse(await readFile(join(estudio, nombre), 'utf8')) as ImagenEstudio
      metadatosEstudio.set(nombre, datos)
      if (metadatosEstudio.size > 120) metadatosEstudio.delete(metadatosEstudio.keys().next().value!)
      return datos
    } catch { return null }
  }
  function guardarMetadatos({ estado, error, paso, ...imagen }: EncargoImagen) {
    const nombre = `${imagen.id}.json`
    guardar(join(estudio, nombre), JSON.stringify(imagen))
    metadatosEstudio.delete(nombre)
  }

  async function imagenDePartida(actual: ImagenEstudio): Promise<ImagenEstudio> {
    let base = actual
    const visitadas = new Set<string>()
    while (base.origen) {
      visitadas.add(base.id)
      const id = base.raiz ?? base.origen
      if (!ID_IMAGEN.test(id) || visitadas.has(id)) break
      const anterior = await leerImagenEstudio(`${id}.json`)
      if (!anterior) return base.raiz ? { ...base, id } : base
      base = anterior
    }
    return base
  }
  const encargos = new Map<string, EncargoImagen>()
  /**
   * El estudio atiende en tres carriles, cada uno de uno en uno: lo que va a Google Flow, lo de Magnific, y lo demás
   * (ChatGPT y quitar fondo, que corre en esta computadora). Con uno solo, un recorte esperaba detrás de todo lo que Flow
   * tuviera en fila, también los videos de un Modelo UGC o de un agente.
   */
  const procesandoEstudio = { flow: false, local: false, magnific: false }
  const delPlan = (modelo: string | undefined) => motores?.premium?.imagenes.find((x) => x.id === modelo)
  const carrilDe = (p: EncargoImagen) =>
    p.modelo === IMAGEN_MYSTIC || p.modelo === MODELO_MEJORA ? 'magnific' : p.modelo === 'chatgpt' || p.modelo === MODELO_RECORTE || delPlan(p.modelo) ? 'local' : 'flow'
  const estudioOcupado = () => Object.values(procesandoEstudio).some(Boolean) || [...encargos.values()].some((p) => p.estado === 'en-fila')
  const descargas = join(carpeta, 'descargas')
  const archivoAjustes = join(carpeta, 'ajustes.json')
  let ajustes: Ajustes = {}
  try {
    ajustes = JSON.parse(readFileSync(archivoAjustes, 'utf8'))
  } catch {
    // Aún no se usó.
  }
  const guardarAjustes = () => (mkdirSync(carpeta, { recursive: true }), guardar(archivoAjustes, JSON.stringify(ajustes, null, 1)))
  const otras = cuentasFlow(carpeta)
  const sinCuenta = () => (otras.agregando() ? AGREGANDO : SIN_CUENTA)

  /** Todas las cuentas con que genera: primero la de la voz. */
  function cuentas(): CuentaFlow[] {
    const voz = google.cuenta()
    const suya: CuentaFlow[] = voz ? [{ correo: voz, deLaVoz: true, enEdge: google.enEdge, abrir: google.abrirEnEdge }] : []
    return [...suya, ...otras.lista().filter((c) => c.correo !== voz)]
  }

  const trabajos = new Map<string, Trabajo>()
  const fila: Trabajo[] = []
  /** Los pedidos en disco: lo que iba en camino si Sloth se apagó, y lo que pudo pagarse sin dejar su archivo. */
  const registro = registroFlow(carpeta)
  const presupuesto = presupuestos(carpeta)
  const anotar = (t: Trabajo) => {
    const pendiente = !t.estudio && t.hilo && !t.hilo.startsWith('ugc-') && t.estado === 'en-fila' && t.fase === 'turno'
      ? { prompt: t.prompt, formato: t.formato, tope: t.tope, referencias: t.referencias, cuadros: t.cuadros, desde: t.desde, pausas: t.pausas, cuentas: cuentas().map((c) => c.correo) }
      : undefined
    registro.apuntar({ ...publico(t), hilo: t.hilo, proyecto: t.proyecto, tarjeta: t.tarjeta, anteriores: t.anteriores, reservado: t.reservado, pendiente, indicacion: firma(t.prompt), formato: t.formato, fase: t.fase, salida: t.salida, huella: t.huella, creado: t.creado, cambio: Date.now() })
  }
  /** Las cuentas que están generando, cuándo empezó cada una su último pedido y cuándo acabó. */
  const ocupadas = new Set<string>()
  const usada = new Map<string, number>()
  const acabo = new Map<string, number>()
  /** Las cuentas donde ya se puso `aportar` desde que arrancó el servidor, con su valor. */
  const aplicado = new Map<string, boolean>()
  /** Cuándo puede empezar el siguiente pedido, y hasta cuándo se va con calma tras una frenada. */
  let siguiente = 0
  let calmaHasta = ajustes.calmaHasta ?? 0
  /** Los fallos de red seguidos (de cualquier pedido) y cuándo fue el último: con dos recientes, la fila va de uno en uno. */
  let fallosDeRed = 0
  let ultimoFalloRed = 0
  let despertar: NodeJS.Timeout | undefined

  // Una cuenta que acaba de generar cuenta como ocupada durante su pausa. Para Vids cuenta su propio descanso, y de los
  // de Flow, el de la sesión y el de una frenada (Google ve las dos páginas juntas), no el de sus créditos.
  const usos = (ahora: number, vids = false) =>
    cuentas().map((c) => {
      const flow = ajustes.descansos?.[c.correo]
      const deFlow = vids && flow?.motivo === 'creditos' ? undefined : flow
      const d = [deFlow, vids ? ajustes.descansosVids?.[c.correo] : undefined].filter((x): x is Descanso => !!x && x.hasta > ahora).sort((a, b) => b.hasta - a.hasta)[0]
      const ocupada = ocupadas.has(c.correo) || (acabo.get(c.correo) ?? 0) + PAUSA_CUENTA > ahora
      return { correo: c.correo, ocupada, usada: usada.get(c.correo) ?? 0, descansa: d && d.hasta > ahora ? d : undefined }
    })

  /**
   * Sin créditos, descansa hasta que se renueven, si se sabe cuándo. Una frenada calma a todas: Google las ve juntas.
   * `inusual`: fue «actividad inusual», cosa de esa cuenta: la calma de las demás es más corta, y no acorta una ya puesta.
   */
  function descansar(correo: string, motivo: Motivo, inusual = false) {
    const ahora = Date.now()
    ajustes.descansos = { ...ajustes.descansos, [correo]: descansoNuevo(motivo, ahora, ajustes.descansos?.[correo], ajustes.saldos?.[correo]?.renueva) }
    if (motivo === 'frenada') ajustes.calmaHasta = calmaHasta = Math.max(calmaHasta, ahora + (inusual ? CALMA_INUSUAL : CALMA))
    guardarAjustes()
  }

  /** Descansa solo de Vids. Su frenada no calma a Flow: es un límite de un minuto, no «actividad inusual». */
  function descansarVids(correo: string, motivo: Motivo) {
    if (motivo === 'sesion') return descansar(correo, motivo)
    ajustes.descansosVids = { ...ajustes.descansosVids, [correo]: descansoVids(motivo, Date.now()) }
    guardarAjustes()
  }

  /** Lo que se leyó que le queda: sin para un video, descansa; con, deja de descansar por créditos. */
  function apuntarSaldo(correo: string, s: Saldo | null) {
    if (!s) return
    // Leer el saldo confirma acceso real a Flow; no levanta un bloqueo temporal de Google.
    if (ajustes.descansos?.[correo]?.motivo === 'sesion') {
      const { [correo]: _, ...resto } = ajustes.descansos
      ajustes.descansos = resto
    }
    const maximo = Math.max(ajustes.saldos?.[correo]?.maximo ?? 0, s.creditos)
    ajustes.saldos = { ...ajustes.saldos, [correo]: { ...s, leido: Date.now(), maximo } }
    if (s.creditos < VIDEO_MAS_BARATO && !frenada(correo)) return descansar(correo, 'creditos')
    if (ajustes.descansos?.[correo]?.motivo === 'creditos') {
      const { [correo]: _, ...resto } = ajustes.descansos
      ajustes.descansos = resto
    }
    guardarAjustes()
  }

  /** `videos`: 0 si Flow lo rechazó y aun así cobró. */
  function apuntarUso(correo: string, creditos: number, videos = 1) {
    const hoy = dia(Date.now())
    const desde = dia(Date.now() - DIAS_DE_USO * 86_400_000)
    const uso = Object.fromEntries(Object.entries(ajustes.uso ?? {}).filter(([d]) => d >= desde))
    uso[hoy] = { ...uso[hoy], [correo]: sumar(uso[hoy]?.[correo] ?? NADA, { videos, creditos }) }
    ajustes.uso = uso
    guardarAjustes()
  }

  /** Lo que queda entre las cuentas cuyo saldo sigue valiendo: leído, y sin renovarse desde entonces. */
  const quedan = (ahora: number) =>
    cuentas().reduce((n, c) => {
      const s = ajustes.saldos?.[c.correo]
      return s && !(s.renueva && s.renueva <= ahora) ? n + s.creditos : n
    }, 0)

  /** Las cuentas que pueden tomar `t`: todas, o solo la que fijó. */
  const usosDe = (t: Trabajo, ahora: number) => usos(ahora, esVids(t.modelo)).filter((c) => !t.cuentaFija || c.correo === t.cuentaFija)

  /** Por qué ninguna cuenta puede con `t` ahora, dicho para el agente. */
  function porQueNinguna(t: Trabajo): string {
    const ahora = Date.now()
    const vids = esVids(t.modelo)
    if (t.cuentaFija && !usosDe(t, ahora).length) return `${t.ultimo ? `${t.ultimo} ` : ''}La cuenta ${t.cuentaFija} ya no está en Sloth y el pedido la fijó. No se gastó nada.`
    if (t.cuentaFija && t.probadas.includes(t.cuentaFija)) return `${t.ultimo ?? ''} Se pidió solo con ${t.cuentaFija}: no pasa a otra cuenta. No se gastó nada.`.trim()
    const descansan = usosDe(t, ahora).filter((c) => !puede(c, t.tipo, ahora) && c.descansa)
    const vuelve = Math.min(...descansan.map((c) => c.descansa!.hasta))
    const motivo = (m: Motivo) => (vids && m === 'creditos' ? 'sin cupo de Google Vids este mes' : vids && m === 'frenada' ? 'Google Vids pidió esperar' : POR_QUE[m])
    const cuales = descansan.map((c) => `${c.correo} (${motivo(c.descansa!.motivo)})`).join(', ')
    // Con todas en pausa por lo mismo, lo que dijo la tarjeta de Flow (cortado y en bruto) sobra: el motivo ya va dicho.
    const soloPausas = descansan.length > 0 && descansan.every((c) => c.descansa!.motivo === 'frenada')
    const antes = t.ultimo && !soloPausas ? `${t.ultimo} ` : ''
    // El cupo de Vids vuelve el día 1: más allá de hoy, con su fecha. La hora no cierra la frase: «12:38 p.m.» ya acaba en punto.
    const cuando = vuelve - ahora > 20 * 60 * 60_000 ? `el ${new Date(vuelve).toLocaleString('es-MX', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : `las ${hora(vuelve)}`
    return `${antes}Ninguna cuenta de Google puede generarlo ahora${cuales ? `: ${cuales}` : ''}.${descansan.length ? ` Desde ${cuando} vuelven a probar.` : ''} No se gastó nada. Para tener más, el usuario puede agregar cuentas en Opciones → Google Flow.`
  }

  async function generar(t: Trabajo, c: CuentaFlow) {
    t.estado = 'generando'
    t.cuenta = c.correo
    t.fase = 'configurar'
    t.cargo = undefined
    t.aviso = undefined
    t.vuelve = undefined
    const bajada = join(descargas, t.id)
    const vids = esVids(t.modelo)
    try {
      anotar(t)
      await c.enEdge(async (b) => {
        const page = await (vids ? paginaVids(b) : paginaFlow(b))
        const soltar = observar(t.id, vids ? 'Vids' : 'Flow', page)
        try {
          if ((t.referencias.length || t.cuadros.length) && !ajustes.derechos) throw new Error(SIN_DERECHOS)
          if (vids) {
            const pedido = { prompt: t.prompt, formato: t.formato, segundos: t.segundos ?? SEGUNDOS_VIDS.porDefecto, referencias: t.referencias,
              avanzar(fase: 'enviando' | 'descargar') { t.fase = fase; anotar(t) }
            }
            const hecho = await generarEnVids(page, ajustes.proyectosVids?.[c.correo], pedido, bajada, (archivo) => {
              if (ajustes.proyectosVids?.[c.correo] === archivo) return
              ajustes.proyectosVids = { ...ajustes.proyectosVids, [c.correo]: archivo }
              guardarAjustes()
            })
            mkdirSync(dirname(t.salida), { recursive: true })
            if (t.fase === 'descargar') t.aviso = await revisarVideo(hecho.archivo, t.formato, pedido.segundos)
            copyFileSync(hecho.archivo, t.salida)
            guardar(`${t.salida}.huella`, t.huella)
            t.creditos = 0
            apuntarUso(c.correo, 0)
            t.archivo = t.salida
            t.estado = 'lista'
            return
          }
          const aportar = ajustes.aportar === true
          if (aplicado.get(c.correo) !== aportar) {
            await ponerAportar(page, aportar)
            aplicado.set(c.correo, aportar)
          }
          const pedido = {
            tipo: t.tipo, prompt: t.prompt, formato: t.formato, modelo: t.modelo, resolucion: t.resolucion, segundos: t.segundos, tope: t.tope, referencias: t.referencias, cuadros: t.cuadros, calidad: ajustes.calidad,
            reservar(creditos: number, anteriores: string[]) {
              if (t.hilo && creditos) presupuesto.reservar(t.hilo, t.id, creditos)
              t.reservado = creditos
              t.anteriores = anteriores
              t.fase = 'enviando'
              anotar(t)
            },
            identificar(clave: string) { t.tarjeta = clave }
          }
          const hecho = await generarEnFlow(b, page, ajustes.proyectos?.[c.correo], pedido, bajada, (proyecto) => {
            t.proyecto = proyecto
            if (ajustes.proyectos?.[c.correo] === proyecto) return
            ajustes.proyectos = { ...ajustes.proyectos, [c.correo]: proyecto }
            guardarAjustes()
          }, (paso) => {
            if (t.estudio) t.estudio.paso = paso
            // `generar` llega tras pulsar la flecha: desde aquí un video pudo cobrarse.
            t.fase = paso === 'generar' ? 'enviado' : paso
            anotar(t)
          })
          if (t.estudio) t.estudio.paso = 'guardar'
          const datos = readFileSync(hecho.archivo)
          if (tipoDeArchivo(datos) !== t.tipo) throw new Error('Lo que bajó de Flow no es lo pedido (¿se fue la sesión?).')
          if (t.tipo === 'video') {
            // La calidad, la del archivo: el menú de Flow puede decir una cosa y dar otra.
            const lado = ladoCortoDeMp4(datos)
            t.calidad = lado ? `${lado}p` : undefined
            const pedida = ajustes.calidad === '1080p'
            const sinElla = pedida && lado !== null && lado < 1000
            t.nota = pedida && (hecho.nota || sinElla) ? `Se pidió en 1080p y bajó en ${t.calidad ?? '720p'}${hecho.nota ? `: ${hecho.nota.replace(/\.$/, '')}` : ''}. El video sigue bien.` : undefined
            if (t.nota) console.warn(`Flow, pedido ${t.id} (${c.correo}): ${t.nota}`)
          }
          mkdirSync(dirname(t.salida), { recursive: true })
          if (t.tipo === 'video' && t.proyecto) t.aviso = await revisarVideo(hecho.archivo, t.formato, t.segundos ?? 8, t.resolucion ?? '720p')
          guardar(t.salida, datos)
          guardar(`${t.salida}.huella`, t.huella)
          t.creditos = hecho.creditos
          if (t.tipo === 'video') {
            apuntarUso(c.correo, hecho.creditos)
            // En la misma página y antes de darlo por hecho: así el agente sabe cuánto queda.
            apuntarSaldo(c.correo, await leerSaldo(page).catch(() => null))
            t.quedan = quedan(Date.now())
          }
          t.archivo = t.salida
          t.estado = 'lista'
          fallosDeRed = 0
        } catch (e) {
          await apuntarFallo(t, page, e).catch(() => {})
          throw e
        } finally {
          soltar()
          await page.close().catch(() => {})
        }
      })
    } catch (e) {
      if (e instanceof SinConexion) return reintentarPorRed(t, e)
      if (vids) return fallaVids(t, c, e)
      // Tras pulsar la flecha, un video que no bajó pudo cobrarse: si no se puede demostrar, `incierto`, y no se repite solo.
      // `as`: la fase la cambia `alAvanzar` desde la página, y TypeScript la cree aún en `configurar`.
      const fase = t.fase as FaseFlow
      const frenada = e instanceof Rechazado && AVISO_FRENADA.test(e.aviso)
      const inusual = (e instanceof Rechazado || e instanceof SinEmpezar) && AVISO_INUSUAL.test(e.aviso)
      const gasto = e instanceof Rechazado ? e.gasto : undefined
      const cargo = e instanceof SinEmpezar || e instanceof SinModelo ? 'ninguno' : cargoDeFallo(t.tipo, e instanceof Rechazado && fase !== 'descargar' ? 'enviado' : fase, gasto)
      const motivo = e instanceof SinEmpezar ? e.sesion ? 'sesion' : motivoDeAviso(e.aviso, t.tipo) : undefined
      try {
        if (e instanceof Rechazado) {
          if (e.saldo) apuntarSaldo(c.correo, e.saldo)
          if (e.gasto) apuntarUso(c.correo, e.gasto, 0)
          if (frenada) descansar(c.correo, 'frenada', inusual)
        }
        if (motivo) descansar(c.correo, motivo, inusual)
      } catch (disco) {
        // Si no se pudo apuntar (disco lleno), el pedido acaba igual en su error: en «generando» se quedaba para siempre.
        console.error(`Flow no pudo guardar sus ajustes: ${mensaje(disco)}`)
      }
      const alFrente = () => {
        t.estado = 'en-fila'
        t.fase = 'turno'
        if (t.estudio) t.estudio.paso = 'turno'
        t.cuenta = undefined
        fila.unshift(t)
      }
      if ((frenada || motivo === 'frenada') && cargo === 'ninguno') {
        const hasta = ajustes.descansos?.[c.correo]?.hasta ?? Date.now() + CALMA
        t.cuentaFija = c.correo
        if (esperarPausa(t, hasta)) return
        t.estado = 'error'
        t.vuelve = hasta
        t.error = 'Flow pausó la cuenta. Vuelve a probar después de las ' + hora(hasta) + '.'
      } else if (e instanceof SinEmpezar || e instanceof SinModelo) {
        // No gastó: el pedido vuelve al frente de la fila, para otra cuenta.
        t.probadas.push(c.correo)
        t.ultimo = `${c.correo}: ${mensaje(e)}`
        alFrente()
      } else if (e instanceof Rechazado && t.tipo === 'video' && gasto === 0 && !t.repetido) {
        // Flow lo rechazó sin cobrar (casi siempre, el filtro de audio): el mismo pedido suele pasar a la segunda.
        t.repetido = true
        t.aviso = `${mensaje(e)} No gastó créditos: Sloth lo pide una vez más, no lo pidas tú.`
        alFrente()
      } else {
        t.estado = 'error'
        t.aviso = undefined
        t.error = e instanceof Rechazado ? `${mensaje(e)} ${cuantoGasto(gasto, frenada, t.repetido)}` : mensaje(e)
        if (cargo !== 'ninguno') t.cargo = cargo
        if (cargo === 'incierto' && !/No lo pidas otra vez/.test(t.error)) t.error += ' No se pudo demostrar si Flow lo cobró: no lo pidas otra vez sin decírselo al usuario.'
        else if (cargo === 'cobrado' && !/no lo pidas otra vez/i.test(t.error)) t.error += ' Flow ya lo cobró: no lo pidas otra vez sin decírselo al usuario.'
      }
    } finally {
      acabo.set(c.correo, Date.now())
      rmSync(bajada, { recursive: true, force: true })
      anotar(t)
      if (t.hilo && t.cargo !== 'incierto') presupuesto.cerrar(t.hilo, t.id, !!t.archivo || t.cargo === 'cobrado')
    }
  }

  /** Cómo se llama cada fase para la vigía. */
  const PASO_DE_FASE: Record<FaseFlow, string> = { turno: 'abrir Flow', configurar: 'preparar el pedido', enviando: 'enviar el pedido', enviado: 'esperar lo generado', descargar: 'descargar' }

  /**
   * Dónde falló `t`: la fase, lo que no se pudo pulsar, la página y su captura, con la cuenta tapada (su botón lleva el
   * correo y la foto). Queda en el registro, para ver qué cambió Flow sin volver a pedirlo.
   */
  async function apuntarFallo(t: Trabajo, page: Page, e: unknown) {
    const texto = String(e instanceof Error ? e.message : e)
    const url = (() => { try { return page.url().split(/[?#]/)[0] } catch { return undefined } })()
    const captura = registro.captura(t.id)
    const hecha = url && esEditor(esVids(t.modelo) ? 'Vids' : 'Flow', url) &&
      await page.screenshot({ path: captura, mask: [page.locator(ocultarCuenta)] }).then(() => existsSync(captura), () => false)
    t.fallo = { fase: t.fase, mensaje: texto.split('\n')[0], etiqueta: etiquetaDeFallo(texto), ...(url ? { url } : {}), ...(hecha ? { captura } : {}), cuando: Date.now() }
    // Si la página de Flow cambió (no la red, la sesión, la cuota o un rechazo de Google), la vigía abre el hilo que lo
    // arregla. Google Vids no es de Flow.
    const otraCosa = e instanceof SinConexion || e instanceof SinEmpezar || e instanceof SinModelo || e instanceof Rechazado
    if (!esVids(t.modelo) && (e instanceof Atascado || (!otraCosa && esDeLaPagina(texto)))) {
      const detalle = e instanceof Atascado ? `${texto}\n${e.detalle}` : texto
      avisarVigia({ fuente: 'local', servicio: 'flow', paso: PASO_DE_FASE[t.fase], mensaje: t.fallo.mensaje, detalle, etiqueta: etiquetaDeFallo(detalle), url, ...(hecha ? { captura } : {}), arbol: await arbolDe(page).catch(() => undefined), cuando: t.fallo.cuando })
    }
  }

  /**
   * La conexión no dio y no se gastó nada: el pedido vuelve al frente de la fila para dentro de un rato (`ESPERAS_RED`, cada
   * vez más), en la cuenta que esté libre entonces: la que falló no descansa, porque la culpa fue de la red. Tras los
   * intentos de la lista, se rinde. No se pide de nuevo: se le avisa al agente.
   */
  function reintentarPorRed(t: Trabajo, e: SinConexion) {
    const ahora = Date.now()
    // Decaimiento: un fallo de hace rato no suma, para no dejar la fila frenada después de que la conexión se recuperó.
    if (ahora - ultimoFalloRed > CALMA_RED) fallosDeRed = 0
    fallosDeRed++
    ultimoFalloRed = ahora
    const n = (t.fallosDeRed = (t.fallosDeRed ?? 0) + 1)
    t.cuenta = undefined
    if (n > ESPERAS_RED.length) {
      t.estado = 'error'
      t.aviso = undefined
      t.error = `${mensaje(e)} Lo intenté ${n} veces y la conexión con Flow no dio. Espera a que mejore y pídelo otra vez.`
      return
    }
    t.desde = ahora + ESPERAS_RED[n - 1]
    t.aviso = `${mensaje(e)} Sloth lo reintenta solo a las ${hora(t.desde)} (intento ${n + 1} de ${ESPERAS_RED.length + 1}), sin gastar créditos: no lo pidas otra vez.`
    t.estado = 'en-fila'
    t.fase = 'turno'
    if (t.estudio) t.estudio.paso = 'turno'
    fila.unshift(t)
  }

  /**
   * Un pedido de Vids que no salió. Sin empezar (sin cupo, un límite corto o sin sesión) no gastó: la cuenta descansa de
   * Vids y el pedido pasa a otra. Un rechazo (una política, un error de Vids) tampoco gasta y falla diciéndolo. Lo demás
   * (un tiempo vencido, una descarga que no salió) falla sin saber si lo descontó.
   */
  function fallaVids(t: Trabajo, c: CuentaFlow, e: unknown) {
    if (e instanceof SinEmpezar) {
      descansarVids(c.correo, e.sesion ? 'sesion' : (motivoDeVids(e.aviso) ?? 'creditos'))
      t.probadas.push(c.correo)
      t.ultimo = `${c.correo}: ${mensaje(e)}`
      t.estado = 'en-fila'
      t.fase = 'turno'
      t.cuenta = undefined
      fila.unshift(t)
      return
    }
    t.estado = 'error'
    if (!(e instanceof Rechazado) && (t.fase === 'enviando' || t.fase === 'descargar')) t.cargo = 'incierto'
    // Vids no descuenta de su cupo un pedido que rechaza (useapi.net, 8 de diciembre de 2026): no queda como incierto.
    t.error = e instanceof Rechazado ? `${mensaje(e)} Google Vids no descuenta de su cupo lo que rechaza: se puede pedir otra vez cambiando lo que no aceptó.` : mensaje(e)
  }

  /** Lo que se le dice al agente de un pedido rechazado: si gastó y si puede pedirlo otra vez. */
  function cuantoGasto(gasto: number | null | undefined, frenada: boolean, repetido = false): string {
    const descanso = frenada ? ' Flow frenó esa cuenta: descansa un rato y los pedidos siguientes van más despacio.' : ''
    if (gasto === 0) return `${repetido ? 'Sloth ya lo pidió dos veces. ' : ''}No gastó créditos: se puede pedir otra vez cambiando lo que Flow no aceptó.${descanso}`
    if (gasto) return `Flow cobró ${gasto} créditos aunque no lo hizo. No lo pidas otra vez sin decírselo al usuario.${descanso}`
    return `No se pudo comprobar si gastó créditos. No lo pidas otra vez sin decírselo al usuario.${descanso}`
  }

  let leyendo = false
  const sinLeer = () => cuentas().filter((c) => !ajustes.saldos?.[c.correo])
  async function leerSaldoCuenta(c: CuentaFlow) {
    try {
      const s = await c.enEdge(async (b) => {
        const page = await paginaFlow(b)
        try {
          return await saldoEnFlow(page)
        } finally {
          await page.close().catch(() => {})
        }
      })
      apuntarSaldo(c.correo, s)
    } catch (e) {
      if (e instanceof SinEmpezar && e.sesion && !frenada(c.correo)) descansar(c.correo, 'sesion')
    }
  }

  function frenada(correo: string) {
    const d = ajustes.descansos?.[correo]
    return d?.motivo === 'frenada' && d.hasta > Date.now()
  }

  /** Al volver de iniciar sesión se comprueba el acceso. Una pausa por actividad inusual conserva su hora. */
  async function comprobarCuentaVideo() {
    const disponible = () => usos(Date.now()).some((c) => puede(c, 'video', Date.now()))
    if (disponible()) return
    if (otras.agregando()) throw new Error('Termina de vincular la cuenta en el navegador y cierra su ventana.')
    for (const c of cuentas()) {
      if (ajustes.descansos?.[c.correo]?.motivo !== 'sesion') continue
      await leerSaldoCuenta(c)
      if (disponible()) return
    }
    const descansos = usos(Date.now()).flatMap((c) => c.descansa ?? [])
    if (descansos.length && descansos.every((d) => d.motivo === 'frenada')) {
      throw new Error(`Google mantiene la pausa hasta las ${hora(Math.min(...descansos.map((d) => d.hasta)))}.`)
    }
    throw new Error('Flow necesita una cuenta con sesión abierta y créditos de video. Revisa la cuenta y vuelve a pulsar Continuar.')
  }

  /** Lee lo que le queda a cada cuenta (`faltan`: solo a las que nunca se leyeron), `A_LA_VEZ` a la vez. No gasta. */
  async function leerSaldos(faltan: boolean) {
    const pendientes = faltan ? sinLeer() : cuentas()
    if (leyendo || !pendientes.length) return
    leyendo = true
    try {
      await Promise.all(
        Array.from({ length: A_LA_VEZ }, async () => {
          for (let c = pendientes.shift(); c; c = pendientes.shift()) await leerSaldoCuenta(c)
        })
      )
    } finally {
      leyendo = false
    }
  }

  /** Vuelve a repartir en `ms`, si hay algo en fila (una pausa o el espacio entre pedidos lo detuvo). */
  function repartirEn(ms: number) {
    clearTimeout(despertar)
    if (fila.length) despertar = setTimeout(repartir, Math.max(1000, ms)).unref()
  }

  /**
   * Reparte lo que hay en fila entre las cuentas libres, en orden y de uno en uno, con su espacio entre pedidos. Lo que
   * ninguna puede hacer, falla.
   */
  function esperarPausa(t: Trabajo, hasta: number) {
    // UGC conserva su propio reloj, incluso entre reinicios.
    if ((!t.hilo && !t.estudio) || t.hilo?.startsWith('ugc-') || hasta - Date.now() > 2 * 3600_000 || (t.pausas ?? 0) >= 3) return false
    t.pausas = (t.pausas ?? 0) + 1
    t.estado = 'en-fila'
    t.fase = 'turno'
    t.error = undefined
    t.aviso = 'Flow pausó la cuenta. Continuará a las ' + hora(hasta) + '.'
    t.desde = hasta + 20_000
    t.probadas = []
    if (t.estudio) t.estudio.paso = 'turno'
    fila.push(t)
    return true
  }

  function repartir() {
    const ahora = Date.now()
    if (ahora < siguiente) return repartirEn(siguiente - ahora)
    const calma = calmaHasta > ahora || (fallosDeRed >= 2 && ahora - ultimoFalloRed < CALMA_RED)
    for (const t of [...fila]) {
      if (ocupadas.size >= (calma ? 1 : A_LA_VEZ)) return
      // Un pedido que espera su reintento por la red: aún no.
      if (t.desde && t.desde > ahora) continue
      const elegida = elegirCuenta(usosDe(t, ahora), t.tipo, ahora, t.probadas)
      if (elegida === 'esperar') continue
      fila.splice(fila.indexOf(t), 1)
      if (elegida === 'ninguna') {
        t.estado = 'error'
        t.error = porQueNinguna(t)
        // Si lo único que lo impide es una pausa de Google, se dice hasta cuándo: quien lo pidió puede esperar y
        // pedirlo otra vez él solo, en vez de darle el fallo al usuario (no se gastó nada).
        const pausadas = usosDe(t, ahora).filter((c) => !puede(c, t.tipo, ahora) && c.descansa)
        if (pausadas.length && pausadas.every((c) => c.descansa!.motivo === 'frenada')) t.vuelve = Math.min(...pausadas.map((c) => c.descansa!.hasta))
        if (t.vuelve) esperarPausa(t, t.vuelve)
        anotar(t)
        continue
      }
      const c = cuentas().find((x) => x.correo === elegida)!
      ocupadas.add(c.correo)
      usada.set(c.correo, ahora)
      siguiente = ahora + espacioEntrePedidos(calma, Math.random())
      void generar(t, c).catch((e) => {
        t.estado = 'error'
        t.error = mensaje(e)
        t.cargo = cargoDeFallo(t.tipo, t.fase)
      }).finally(() => {
        ocupadas.delete(c.correo)
        repartir()
      })
      return repartirEn(siguiente - ahora)
    }
    // Lo que queda espera a que acabe la pausa de alguna cuenta.
    repartirEn(5000)
  }

  /** `repetir`: el usuario aprobó pedir otra vez un video que pudo pagarse sin dejar su MP4 (`registro.pagado`). */
  function huellaDe(d: Pick<Trabajo, 'tipo' | 'prompt' | 'formato' | 'modelo' | 'resolucion' | 'segundos' | 'referencias' | 'cuadros'>) {
    // Sin resolución (Veo) ni segundos (Flow), la huella de siempre: lo ya hecho no se repite.
    const suma = createHash('sha1').update(`${d.tipo}\n${d.modelo}${d.resolucion ? ` ${d.resolucion}` : ''}${d.segundos ? ` ${d.segundos} s` : ''}\n${d.formato}\n${d.prompt}`)
    // Lo que importa de una imagen es lo que tiene, no dónde está. Los fotogramas, aparte: no son referencias.
    for (const r of d.referencias) suma.update(readFileSync(r))
    if (d.cuadros.length) suma.update('\nfotogramas\n')
    for (const r of d.cuadros) suma.update(readFileSync(r))
    return suma.digest('hex')
  }

  const autorizados = new Map<string, number>()
  function pedir(d: Pick<Trabajo, 'tipo' | 'prompt' | 'formato' | 'modelo' | 'resolucion' | 'segundos' | 'salida' | 'tope' | 'referencias' | 'cuadros' | 'estudio' | 'cuentaFija' | 'hilo'>, repetir = false): Trabajo {
    if (registro.error) throw new Error(registro.error)
    const huella = huellaDe(d)
    const igual = [...trabajos.values()].find((o) => o.salida === d.salida && activo(o))
    if ([...recuperando].some((id) => registro.buscar(id)?.salida === d.salida)) throw new Error('Se está recuperando esa salida.')
    if (igual) {
      if (igual.huella !== huella) throw new Error('Ya hay otro pedido escribiendo ese archivo.')
      return igual
    }
    if (d.hilo && d.tipo === 'video' && [...trabajos.values()].some((o) => o.hilo === d.hilo && o.huella === huella && activo(o))) {
      throw new Error('Ese video ya está en curso en el hilo. Espera su archivo antes de enviar otra copia.')
    }
    const t: Trabajo = { ...d, id: randomBytes(6).toString('hex'), estado: 'en-fila', huella, probadas: [], fase: 'turno', creado: Date.now() }
    trabajos.set(t.id, t)
    // Los de hace rato ya los recogió su agente. Uno que sigue en fila o generando no se olvida: preguntar por él daría
    // «Sloth se reinició», y pedirlo otra vez lo pagaría dos veces.
    for (const id of [...trabajos.keys()].slice(0, -100)) if (!['en-fila', 'generando'].includes(trabajos.get(id)!.estado)) trabajos.delete(id)
    if (existsSync(d.salida) && existsSync(`${d.salida}.huella`) && readFileSync(`${d.salida}.huella`, 'utf8') === huella) {
      t.estado = 'lista'
      t.archivo = d.salida
      t.creditos = 0
      anotar(t)
      return t
    }
    // El mismo video ya se pidió, pudo pagarse y no bajó (un tiempo vencido, un reinicio): pedirlo solo lo pagaría dos veces.
    const previo = registro.pagado(d.salida, huella, d.hilo)
    const permiso = previo && (previo.hilo || d.hilo
      ? previo.hilo === d.hilo && (autorizados.get(previo.id) ?? 0) > Date.now()
      : repetir)
    if (previo && permiso) autorizados.delete(previo.id)
    if (previo && !permiso) {
      if (previo.hilo || d.hilo) {
        trabajos.delete(t.id)
        return { ...t, id: previo.id, estado: 'error', cargo: previo.cargo,
          error: 'Este video ya se pidió y puede haberse cobrado. Revisa el pedido ' + previo.id + ' en Medios. Para repetirlo autoriza otro envío allí.' }
      }
      const cobro = previo.cargo === 'cobrado' ? 'ya se cobró' : 'pudo cobrarse'
      return Object.assign(t, {
        estado: 'error', cargo: previo.cargo, cuenta: previo.cuenta,
        error: `Este mismo pedido ya se hizo (pedido ${previo.id}${previo.cuenta ? `, con ${previo.cuenta}` : ''}), ${cobro} y no dejó el archivo. Está en el proyecto de Flow de Sloth: el usuario lo baja en Opciones → Google Flow → Abrir Flow. Para pedirlo otra vez, pregúntale al usuario y, si acepta, pide con repetir: true.`
      })
    }
    if (t.estudio && calmaHasta > Date.now()) {
      t.desde = calmaHasta
      t.aviso = 'Flow está en pausa hasta las ' + hora(calmaHasta) + '.'
    }
    try { anotar(t) } catch (e) { trabajos.delete(t.id); throw e }
    fila.push(t)
    repartir()
    return t
  }

  function publico(t: TrabajoFlowPublico): TrabajoFlowPublico {
    const { id, estado, tipo, modelo, resolucion, segundos, cuenta, archivo, creditos, quedan, error, vuelve, aviso, fase, cargo, fallo, cuentaFija } = t
    return { id, estado, tipo, modelo, resolucion, segundos, cuenta, archivo, creditos, quedan, error, vuelve, aviso, fase, cargo, fallo, cuentaFija }
  }
  const estado = (): EstadoFlow => {
    const ahora = Date.now()
    const hoy = dia(ahora)
    const deHoy = ajustes.uso?.[hoy] ?? {}
    const delMes = Object.entries(ajustes.uso ?? {}).filter(([d]) => d.startsWith(hoy.slice(0, 7)))
    return {
      cuentas: cuentas().map((c) => {
        const d = ajustes.descansos?.[c.correo]
        const dv = ajustes.descansosVids?.[c.correo]
        const saldo = ajustes.saldos?.[c.correo]
        return {
          correo: c.correo,
          deLaVoz: c.deLaVoz,
          generando: ocupadas.has(c.correo),
          ...(d && d.hasta > ahora ? { descansa: d } : {}),
          ...(dv && dv.hasta > ahora ? { descansaVids: dv } : {}),
          ...(saldo ? { saldo } : {}),
          hoy: deHoy[c.correo] ?? NADA
        }
      }),
      uso: { hoy: Object.values(deHoy).reduce(sumar, NADA), mes: delMes.flatMap(([, d]) => Object.values(d)).reduce(sumar, NADA) },
      quedan: quedan(ahora),
      leyendo,
      agregando: otras.agregando(),
      navegador: nombreNavegador(),
      enFila: fila.length + ocupadas.size,
      aportar: ajustes.aportar === true,
      derechos: !!ajustes.derechos,
      calidad: ajustes.calidad ?? '720p',
      error: otras.error()
    }
  }

  /** Una imagen que manda el agente: ruta absoluta de un .png, .jpg o .webp que existe. */
  const imagenMala = (rutas: string[]) => rutas.find((r) => !isAbsolute(r) || !IMAGEN.test(r) || !existsSync(r))


  function archivosDelHilo(raiz: string) {
    const ids = new Set([raiz])
    if (!ID_IMAGEN.test(raiz) || !existsSync(estudio)) return { ids, archivos: [], ocupado: false }
    const imagenes = readdirSync(estudio).flatMap((nombre) => {
      if (!nombre.endsWith('.json') || !ID_IMAGEN.test(nombre.slice(0, -5))) return []
      const archivo = join(estudio, nombre)
      if (!lstatSync(archivo, { throwIfNoEntry: false })?.isFile()) return []
      try {
        const imagen = JSON.parse(readFileSync(archivo, 'utf8')) as ImagenEstudio
        return imagen.id === nombre.slice(0, -5) ? [imagen] : []
      } catch { return [] }
    })
    for (const imagen of imagenes.sort((a, b) => a.creada - b.creada)) {
      if (imagen.raiz === raiz || (imagen.origen && ids.has(imagen.origen))) ids.add(imagen.id)
    }
    const pedidos = join(estudio, 'pedidos')
    const directorioPedidos = lstatSync(pedidos, { throwIfNoEntry: false })?.isDirectory()
    const archivos = [...ids].flatMap((id) => [
      ...['.jpg', '.jpg.huella', '.json'].map((ext) => join(estudio, id + ext)),
      ...(directorioPedidos ? [join(pedidos, id)] : [])
    ]).filter((ruta) => lstatSync(ruta, { throwIfNoEntry: false }))
    const ocupado = [...encargos.values()].some((p) => p.estado !== 'error'
      && (ids.has(p.id) || (p.origen && ids.has(p.origen)) || p.raiz === raiz))
    return { ids, archivos, ocupado }
  }

  function moverImagenesDelHilo(plan: ReturnType<typeof archivosDelHilo>) {
    if (plan.ocupado) throw new Error('Espera a que terminen las imágenes de este chat antes de eliminarlas.')
    const movidas = moverProyectos(plan.archivos)
    return {
      restaurar: movidas.restaurar,
      limpiar() {
        for (const id of plan.ids) {
          metadatosEstudio.delete(id + '.json')
          encargos.delete(id)
        }
        return movidas.limpiar()
      }
    }
  }

  const procesarEstudio = () => Promise.all([procesarCarril('flow'), procesarCarril('local'), procesarCarril('magnific')])

  async function procesarCarril(carril: keyof typeof procesandoEstudio) {
    if (procesandoEstudio[carril]) return
    procesandoEstudio[carril] = true
    try {
      for (const actual of encargos.values()) {
        if (actual.estado !== 'en-fila' || carrilDe(actual) !== carril) continue
        const { id, prompt, estilo, modelo, formato, orquestador, origen, marcas, ajustesEdicion, escala } = actual
        const chatgpt = modelo === 'chatgpt'
        const recorte = modelo === MODELO_RECORTE
        const premium = !!delPlan(modelo)
        const mystic = modelo === IMAGEN_MYSTIC
        const mejora = modelo === MODELO_MEJORA
        const deFlow = !chatgpt && !recorte && !premium && !mystic && !mejora
        let registro: ReturnType<NonNullable<MotoresEstudio['registrar']>>
        let referencia: string | undefined
        try {
          if (origen) {
            actual.estado = 'preparando'
            actual.paso = 'referencia'
          }
          const base = origen ? await imagenDePartida(actual) : actual
          if (origen) {
            actual.raiz = base.id
            guardarMetadatos(actual)
          }
          registro = motores?.registrar?.(base, actual)
          if (deFlow && !cuentas().length) throw new Error(sinCuenta())
          const salida = join(estudio, `${id}.jpg`)
          if (recorte) {
            actual.estado = 'generando'
            actual.paso = 'recortar'
            const bytes = await motores!.quitarFondo!(join(estudio, `${origen}.jpg`), marcas ?? [])
            if (bytes[0] !== 0x89 || tipoDeArchivo(bytes) !== 'imagen') throw new Error('El recorte no devolvió un PNG válido.')
            actual.paso = 'guardar'
            guardar(salida, bytes)
            guardar(`${salida}.huella`, MODELO_RECORTE)
            registro?.terminar()
            encargos.delete(id)
            continue
          }
          if (mejora) {
            actual.estado = 'generando'
            actual.paso = 'mejorar'
            await motores!.magnific!.hacer({ tipo: 'imagen', entrada: join(estudio, `${origen}.jpg`), salida, escala: escala as 2 | 4, huella: MODELO_MEJORA })
            registro?.terminar()
            encargos.delete(id)
            continue
          }
          const carpetaPedido = join(estudio, 'pedidos', id)
          if (chatgpt || orquestador || origen) mkdirSync(carpetaPedido, { recursive: true })
          if (origen) {
            actual.estado = 'preparando'
            actual.paso = 'referencia'
            const bytes = await readFile(join(estudio, `${origen}.jpg`))
            if (tipoDeArchivo(bytes) !== 'imagen') throw new Error('La imagen original no está disponible.')
            referencia = join(carpetaPedido, bytes[0] === 0x89 ? 'original.png' : 'original.jpg')
            guardar(referencia, bytes)
          }
          const guia = ESTILOS_IMAGEN[estilo].guia
          const descripcion = [
            origen ? REGLAS_EDICION_IMAGEN : '',
            origen && (marcas ?? []).some((m) => m.herramienta !== 'conservar') ? REGLA_ZONAS_IMAGEN : '',
            `Instrucción original del usuario: ${prompt}`,
            ...(ajustesEdicion ?? []).map((id) => AJUSTES_EDICION_IMAGEN[id]),
            guia && !origen ? `Dirección visual: ${guia}` : '',
            ...(marcas ?? []).map(describirMarca)
          ].filter(Boolean).join('\n\n')
          actual.estado = orquestador ? 'preparando' : 'generando'
          if (orquestador) actual.paso = 'prompt'
          const preparado = orquestador ? await motores!.preparar(orquestador, descripcion, formato, carpetaPedido) : undefined
          if (preparado) {
            actual.promptPreparado = preparado.texto
            guardarMetadatos(actual)
            registro?.promptListo(preparado)
          }
          const texto = preparado ? `${descripcion}\n\nSugerencias de composición (solo si respetan la instrucción original): ${preparado.texto}` : descripcion
          actual.estado = 'generando'
          if (chatgpt) {
            actual.paso = 'generar'
            const bytes = await motores!.chatgpt(texto, formato, carpetaPedido, referencia)
            if (tipoDeArchivo(bytes) !== 'imagen') throw new Error('ChatGPT devolvió un archivo de imagen inválido.')
            actual.paso = 'guardar'
            guardar(salida, bytes)
            guardar(`${salida}.huella`, 'chatgpt')
          } else if (mystic) {
            actual.paso = 'generar'
            await motores!.magnific!.hacer({ tipo: 'mystic', prompt: texto.slice(0, 4000), formato, salida, huella: IMAGEN_MYSTIC })
          } else if (premium) {
            actual.paso = 'generar'
            const bytes = await motores!.premium!.dibujar(modelo, texto, formato, referencia)
            if (tipoDeArchivo(bytes) !== 'imagen') throw new Error('El modelo devolvió un archivo de imagen inválido.')
            actual.paso = 'guardar'
            guardar(salida, bytes)
            guardar(`${salida}.huella`, modelo)
          } else {
            actual.paso = 'turno'
            const trabajo = pedir({ tipo: 'imagen', prompt: texto, modelo, formato, salida, tope: 0, referencias: referencia ? [referencia] : [], cuadros: [], estudio: actual, hilo: registro?.hilo })
            while (trabajo.estado === 'en-fila' || trabajo.estado === 'generando') {
              await new Promise((r) => setTimeout(r, 600))
            }
            if (trabajo.estado !== 'lista') throw new Error(trabajo.error || 'Google Flow no terminó la imagen.')
          }
          // Con zonas marcadas, lo de fuera vuelve a ser el original píxel a píxel: editar muchas veces no gasta el fondo.
          const plan = origen && motores?.fundir ? planDeFusion(marcas, ajustesEdicion) : undefined
          if (plan) {
            actual.paso = 'guardar'
            const hecha = await readFile(salida)
            const fundida = await motores!.fundir!(join(estudio, `${origen}.jpg`), salida, plan, hecha[0] === 0x89).catch(() => null)
            if (fundida && tipoDeArchivo(fundida) === 'imagen') guardar(salida, fundida)
          }
          registro?.terminar()
          encargos.delete(id)
        } catch (e) {
          actual.estado = 'error'
          actual.error = mensaje(e)
          registro?.terminar(actual.error)
          const errores = [...encargos.values()].filter((p) => p.estado === 'error')
          for (const anterior of errores.slice(0, -12)) encargos.delete(anterior.id)
        } finally {
          if (referencia) await rm(referencia, { force: true }).catch(() => {})
        }
      }
    } finally { procesandoEstudio[carril] = false }
  }

  const recuperando = new Set<string>()
  const recuperable = (r: RegistroFlow) => r.estado === 'error' && !!r.proyecto && !!r.cuenta && ['enviando', 'enviado', 'descargar'].includes(r.fase) && !esVids(r.modelo)
  const actividad = (): ActividadMedio[] => registro.todos().map((r) => ({
    id: r.id, hilo: r.hilo, nombre: (esVids(r.modelo) ? 'Vids' : r.tipo === 'imagen' ? 'Imagen' : 'Video') + ' · ' + r.modelo,
    estado: r.estado, cambio: r.cambio, creado: r.creado, recuperado: r.recuperado, cuenta: cuentaBreve(r.cuenta), archivo: r.archivo, creditos: r.creditos ?? r.reservado,
    paso: recuperando.has(r.id) ? 'Recuperando' : r.fase, aviso: r.error || r.aviso,
    repetible: !!r.hilo && r.estado === 'error' && (r.cargo === 'cobrado' || r.cargo === 'incierto') && !recuperando.has(r.id),
    recuperable: recuperable(r) && !recuperando.has(r.id), cancelar: fila.some((t) => t.id === r.id)
  }))

  /** Este recorrido solo visita la galería guardada y descarga. No tiene ninguna operación de envío. */
  async function recuperar(id: string, elegir?: string, automatica = false) {
    const r = registro.buscar(id)
    if (r?.estado === 'lista' && r.archivo && existsSync(r.archivo)) return { archivo: r.archivo }
    if (!r || !recuperable(r)) throw new Error('El pedido no tiene una descarga pendiente.')
    const c = cuentas().find((x) => x.correo === r.cuenta)
    if (!c) throw new Error('Reconecta la cuenta original del pedido.')
    if (ocupadas.has(c.correo) || frenada(c.correo)) throw new Error('Espera a que la cuenta quede libre.')
    const disponible = () => ![...trabajos.values()].some((t) => activo(t) && t.salida === r.salida) &&
      !registro.todos().some((otro) => otro.salida === r.salida && otro.id !== id && otro.creado > r.creado && otro.estado === 'lista')
    if (!disponible()) throw new Error('La salida ya tiene una versión más reciente o en curso.')
    const bajada = join(descargas, id)
    ocupadas.add(c.correo)
    recuperando.add(id)
    try {
      return await c.enEdge(async (b) => {
        const page = await paginaFlow(b)
        const soltar = observar(id, 'Flow', page)
        try {
          const resultado = await buscarResultado(page, r, elegir, automatica)
          if (!resultado.tarjeta) return { opciones: resultado.opciones }
          const ruta = await bajar(page, resultado.tarjeta, bajada)
          const bytes = readFileSync(ruta)
          if (tipoDeArchivo(bytes) !== r.tipo) throw new Error('La descarga no es del tipo esperado.')
          const aviso = r.tipo === 'video' ? await revisarVideo(ruta, r.formato ?? '9:16', r.segundos ?? 8, r.resolucion ?? '720p') : undefined
          if (!disponible()) throw new Error('Cambió la salida durante la descarga.')
          mkdirSync(dirname(r.salida), { recursive: true })
          guardar(r.salida, bytes)
          guardar(r.salida + '.huella', r.huella)
          const lista: RegistroFlow = { ...r, estado: 'lista', tarjeta: resultado.clave, recuperado: true, archivo: r.salida,
            fase: 'descargar', cambio: Date.now(), creditos: r.reservado, aviso, cargo: undefined, error: undefined, fallo: undefined }
          registro.apuntar(lista)
          trabajos.delete(id)
          if (r.hilo) presupuesto.cerrar(r.hilo, id, true)
          return { archivo: r.salida, aviso }
        } finally {
          soltar()
          await page.close().catch(() => {})
        }
      })
    } finally {
      recuperando.delete(id)
      ocupadas.delete(c.correo)
      rmSync(bajada, { recursive: true, force: true })
      repartir()
    }
  }

  async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<boolean> {
    if (!path.startsWith('/api/flow')) return false
    const metodo = req.method ?? 'GET'
    if (path === '/api/flow/estudio' && metodo === 'GET') {
      const pedidos = [...encargos.values()].map((p) => ({ ...p }))
      const nombres = await readdir(estudio).catch((e) => {
        if (e.code === 'ENOENT') return []
        throw e
      })
      const disponibles = new Set(nombres)
      const completa = (id: string) => disponibles.has(`${id}.jpg.huella`) && disponibles.has(`${id}.jpg`) && disponibles.has(`${id}.json`)
      const imagenId = new URL(req.url ?? path, 'http://localhost').searchParams.get('imagen')
      const seleccionada = imagenId && ID_IMAGEN.test(imagenId) && completa(imagenId)
        ? leerImagenEstudio(`${imagenId}.json`) : null
      const imagenes = await Promise.all(nombres.filter((n) => /^\d{13}-[a-f0-9]{12}\.json$/.test(n))
        .filter((n) => completa(n.slice(0, -5)))
        .sort().reverse().slice(0, 60).map((n) => n === `${imagenId}.json` ? seleccionada : leerImagenEstudio(n)))
      const terminadas = new Set(imagenes.flatMap((imagen) => imagen ? [imagen.id] : []))
      return json(res, 200, { imagenes: imagenes.filter(Boolean), pedidos: pedidos.filter((p) => !terminadas.has(p.id)), conectado: cuentas().length > 0, chatgpt: !!motores, recorte: !!motores?.quitarFondo, magnific: !!motores?.magnific?.conectada(), derechos: !!ajustes.derechos,
        ...(imagenId === null ? {} : { imagen: await seleccionada }) })
    }
    if (path === '/api/flow/estudio' && metodo === 'POST') {
      const d = await cuerpo<(Partial<ImagenEstudio> & { esperarPausa?: boolean }) | null>(req) ?? {}
      const { estilo, formato, orquestador, origen, marcas, ajustesEdicion } = d
      const modelo = typeof d.modelo === 'string' ? modeloDeImagen(d.modelo) : d.modelo
      const chatgpt = modelo === 'chatgpt'
      const recorte = modelo === MODELO_RECORTE
      const premium = delPlan(modelo)
      const mystic = modelo === IMAGEN_MYSTIC
      const mejora = modelo === MODELO_MEJORA
      const deFlow = !chatgpt && !recorte && !premium && !mystic && !mejora
      const escala = mejora ? (d.escala ?? 2) : undefined
      const prompt = recorte ? PEDIDO_RECORTE : mejora ? pedidoMejora(Number(escala)) : typeof d.prompt === 'string' ? d.prompt.trim() : ''
      if (!prompt || prompt.length > 4000) return json(res, 400, { error: 'Escribe una descripción de hasta 4000 caracteres.' })
      if (typeof estilo !== 'string' || !Object.hasOwn(ESTILOS_IMAGEN, estilo) || !modelo || (deFlow && !MODELOS_IMAGEN.includes(modelo)) ||
          typeof formato !== 'string' || !Object.hasOwn(FORMATOS_IMAGEN, formato))
        return json(res, 400, { error: 'Elige un estilo, modelo y formato disponibles.' })
      if (orquestador !== undefined && (typeof orquestador !== 'string' || orquestador.length > 160))
        return json(res, 400, { error: 'Elige un orquestador de la lista.' })
      if ((chatgpt || orquestador) && !motores) return json(res, 409, { error: 'Los agentes del estudio no están disponibles.' })
      if (origen !== undefined && (typeof origen !== 'string' || !ID_IMAGEN.test(origen) || !existsSync(join(estudio, `${origen}.jpg.huella`))))
        return json(res, 400, { error: 'Elige una imagen de la galería para editar.' })
      if (marcas !== undefined && (!origen || !Array.isArray(marcas) || marcas.length > LIMITE_MARCAS || !marcas.every(marcaValida)))
        return json(res, 400, { error: 'Las zonas marcadas no son válidas.' })
      if (ajustesEdicion !== undefined && (!origen || recorte || !Array.isArray(ajustesEdicion)
        || ajustesEdicion.length > Object.keys(AJUSTES_EDICION_IMAGEN).length
        || !ajustesEdicion.every((id) => typeof id === 'string' && Object.hasOwn(AJUSTES_EDICION_IMAGEN, id))))
        return json(res, 400, { error: 'Los ajustes de edición no son válidos.' })
      if (recorte && (!origen || orquestador || marcas?.some((m) => m.herramienta !== 'conservar')))
        return json(res, 400, { error: 'Elige una imagen y usa solo marcas de conservación para el recorte local.' })
      if (premium && origen && !premium.edita) return json(res, 400, { error: 'Ese modelo solo crea imágenes nuevas. Para editar usa GPT Image, ChatGPT o Google Flow.' })
      if (recorte && !motores?.quitarFondo) return json(res, 409, { error: 'El recorte local no está disponible.' })
      if (mejora && (!origen || orquestador || marcas?.length || ajustesEdicion?.length || !(ESCALAS_MAGNIFIC as readonly unknown[]).includes(escala)))
        return json(res, 400, { error: `Elige una imagen de la galería y una escala (${ESCALAS_MAGNIFIC.map((e) => `×${e}`).join(' o ')}) para mejorarla con Magnific.` })
      if (mystic && origen) return json(res, 400, { error: 'Mystic solo crea imágenes nuevas. Para editar usa ChatGPT o Google Flow; para subir la resolución, «Mejorar con Magnific».' })
      if (mystic && !Object.hasOwn(PROPORCIONES_MYSTIC, formato as string)) return json(res, 400, { error: 'Mystic no tiene ese formato.' })
      if ((mystic || mejora) && !motores?.magnific?.conectada()) return json(res, 409, { error: 'Conecta tu llave de Magnific en Opciones → Voz e imágenes → Magnific.' })
      if (origen && deFlow && !ajustes.derechos) return json(res, 409, { error: SIN_DERECHOS })
      if (deFlow && !cuentas().length) return json(res, 409, { error: sinCuenta() })
      if (deFlow && calmaHasta > Date.now() && !d.esperarPausa)
        return json(res, 429, { error: 'Google Flow limitó temporalmente la generación. Prueba después de las ' + hora(calmaHasta) + '.' })
      if ([...encargos.values()].filter((p) => p.estado !== 'error').length >= LIMITE_ESTUDIO)
        return json(res, 409, { error: 'La cola está llena. Espera a que termine alguna imagen.' })
      const creada = Date.now()
      const id = `${creada}-${randomBytes(6).toString('hex')}`
      const imagen = { id, prompt, estilo: estilo as EstiloImagen, modelo, formato, creada,
        ...(orquestador ? { orquestador } : {}), ...(origen ? { origen, marcas } : {}), ...(ajustesEdicion?.length ? { ajustesEdicion: [...new Set(ajustesEdicion)] } : {}), ...(escala ? { escala } : {}) }
      mkdirSync(estudio, { recursive: true })
      guardar(join(estudio, `${id}.json`), JSON.stringify(imagen))
      const actual: EncargoImagen = { ...imagen, estado: 'en-fila' }
      encargos.set(id, actual)
      void procesarEstudio()
      return json(res, 200, actual)
    }
    // Una imagen que el usuario sube (ya en `data/attachments` por `/api/upload`): entra a la galería como una más, lista
    // para editarla. Los archivos son los mismos que los de un pedido (`.jpg`, su `.huella` y su `.json`).
    if (path === '/api/flow/estudio/subir' && metodo === 'POST') {
      const { ruta } = await cuerpo<{ ruta?: unknown }>(req)
      const carpeta = join(app, 'data', 'attachments')
      const archivo = typeof ruta === 'string' ? resolve(ruta) : ''
      const relativo = archivo ? relative(carpeta, archivo) : '..'
      if (!archivo || relativo.startsWith('..') || isAbsolute(relativo)) return json(res, 400, { error: 'Esa imagen no está subida a Sloth.' })
      const bytes = await readFile(archivo).catch(() => null)
      if (!bytes || bytes.length > MAX_SUBIDA) return json(res, 400, { error: 'La imagen no se pudo leer o pesa más de 25 MB.' })
      const tamano = tamanoDeImagen(bytes)
      if (tipoDeArchivo(bytes) !== 'imagen' || !tamano) return json(res, 400, { error: 'Sube una imagen PNG o JPG.' })
      const creada = Date.now()
      const id = `${creada}-${randomBytes(6).toString('hex')}`
      const imagen: ImagenEstudio = { id, prompt: 'Imagen subida', estilo: 'libre', modelo: MODELO_SUBIDA, formato: formatoMasCercano(tamano), creada }
      mkdirSync(estudio, { recursive: true })
      guardar(join(estudio, `${id}.jpg`), bytes)
      guardar(join(estudio, `${id}.jpg.huella`), MODELO_SUBIDA)
      guardar(join(estudio, `${id}.json`), JSON.stringify(imagen))
      return json(res, 200, imagen)
    }
    const borrarImagen = /^\/api\/flow\/estudio\/(\d{13}-[a-f0-9]{12})\/borrar$/.exec(path)
    if (borrarImagen && metodo === 'POST') {
      const id = borrarImagen[1]
      const encargo = encargos.get(id)
      if ([...encargos.values()].some((p) => p.origen === id && p.estado !== 'error'))
        return json(res, 409, { error: 'Esta imagen se está usando para una edición. Espera a que termine para borrarla.' })
      if (encargo && encargo.estado !== 'en-fila' && encargo.estado !== 'error')
        return json(res, 409, { error: 'Este pedido ya empezó. Podrás borrarlo cuando termine.' })
      const datos = join(estudio, `${id}.json`)
      const imagen = join(estudio, `${id}.jpg`)
      if (!encargo && !existsSync(`${imagen}.huella`))
        return json(res, 404, { error: 'El pedido ya no está en la galería.' })
      rmSync(imagen, { force: true })
      rmSync(`${imagen}.huella`, { force: true })
      rmSync(datos, { force: true })
      metadatosEstudio.delete(`${id}.json`)
      encargos.delete(id)
      return json(res, 200, { ok: true })
    }
    const foto = /^\/api\/flow\/estudio\/(\d{13}-[a-f0-9]{12})$/.exec(path)
    if (foto && metodo === 'GET') {
      const ruta = join(estudio, `${foto[1]}.jpg`)
      if (!existsSync(`${ruta}.huella`)) return json(res, 404, { error: 'No encuentro esta imagen.' })
      const archivo = await open(ruta, 'r').catch(() => null)
      if (!archivo) return json(res, 404, { error: 'No encuentro esta imagen.' })
      try {
        const { size } = await archivo.stat()
        const firma = Buffer.alloc(8)
        await archivo.read(firma, 0, firma.length, 0)
        if (tipoDeArchivo(firma) !== 'imagen') return json(res, 404, { error: 'El archivo no es una imagen válida.' })
        const png = firma[0] === 0x89
        res.writeHead(200, {
          'Content-Type': png ? 'image/png' : 'image/jpeg',
          'Content-Length': size,
          'Content-Disposition': `inline; filename="sloth-${foto[1]}.${png ? 'png' : 'jpg'}"`,
          'Cache-Control': 'private, max-age=86400'
        })
        await pipeline(archivo.createReadStream({ start: 0, autoClose: false }), res).catch(() => {})
      } finally { await archivo.close() }
      return true
    }
    if (path === '/api/flow/recuperar' && metodo === 'POST') {
      const { id, clave, hilo, desdeAgente } = await cuerpo<{ id: string; clave?: string; hilo?: string; desdeAgente?: boolean }>(req)
      if (desdeAgente && (!hilo || registro.buscar(id)?.hilo !== hilo || clave)) return json(res, 403, { error: 'El pedido debe ser del mismo hilo.' })
      try {
        const resultado = await recuperar(id, clave)
        return json(res, 200, desdeAgente && 'opciones' in resultado && resultado.opciones ? { opciones: true } : resultado)
      }
      catch (e) { return json(res, 409, { error: mensaje(e) }) }
    }
    if (path === '/api/flow' && metodo === 'GET') return json(res, 200, estado())
    if (path === '/api/flow/ajustes' && metodo === 'POST') {
      const d = await cuerpo<{ aportar?: boolean; derechos?: boolean; calidad?: string }>(req)
      if (d.calidad !== undefined && !esCalidadClip(d.calidad)) return json(res, 400, { error: `La calidad es ${CALIDADES_CLIP.join(' o ')}.` })
      if (d.calidad !== undefined) ajustes.calidad = d.calidad === '1080p' ? '1080p' : undefined
      if (d.aportar !== undefined) ajustes.aportar = d.aportar
      if (d.derechos !== undefined) ajustes.derechos = d.derechos ? new Date().toISOString() : undefined
      guardarAjustes()
      return json(res, 200, estado())
    }
    if (path === '/api/flow/abrir' && metodo === 'POST') {
      const { correo } = await cuerpo<{ correo?: string }>(req)
      const c = correo ? cuentas().find((x) => x.correo === correo) : cuentas()[0]
      if (correo && !c) return json(res, 409, { error: 'Esa cuenta ya no está vinculada. Actualiza la lista y elige la cuenta que quieres revisar.' })
      if (!c) return json(res, 409, { error: sinCuenta() })
      if (ocupadas.has(c.correo)) return json(res, 409, { error: `${c.correo} está generando: ábrela cuando acabe.` })
      await c.abrir(URL_FLOW)
      return json(res, 200, estado())
    }
    if (path === '/api/flow/saldos' && metodo === 'POST') {
      const { faltan } = await cuerpo<{ faltan?: boolean }>(req)
      const habia = faltan ? sinLeer().length : cuentas().length
      void leerSaldos(faltan === true)
      return json(res, 200, { ...estado(), leyendo: leyendo || habia > 0 })
    }
    // El diagnóstico sin generar (#33): cada cuenta (o la pedida), de una en una, sin tocar las que están generando.
    if (path === '/api/flow/diagnostico' && metodo === 'POST') {
      const d = await cuerpo<{ correo?: string; tipo?: string; modelo?: string; formato?: string; resolucion?: string; fotogramas?: boolean }>(req)
      const tipo = d.tipo === 'imagen' ? 'imagen' : 'video'
      const modelo = d.modelo?.trim() || (tipo === 'video' ? MODELOS_VIDEO : MODELOS_IMAGEN)[0]
      if (esVids(modelo)) return json(res, 400, { error: 'El diagnóstico es de Google Flow; Google Vids no tiene.' })
      const elegidas = cuentas().filter((c) => !d.correo || c.correo === d.correo)
      if (!elegidas.length) return json(res, 409, { error: d.correo ? `No hay una cuenta ${d.correo} en Flow.` : sinCuenta() })
      const pedido = { tipo, prompt: '', modelo, formato: d.formato?.trim() || '9:16', resolucion: esOmni(modelo) ? d.resolucion?.trim() || RESOLUCIONES_OMNI[0] : undefined, cuadros: tipo === 'video' && d.fotogramas ? ['(diagnóstico)'] : [] } as const
      const informe: { correo: string; pasos: PasoDiagnostico[] }[] = []
      for (const c of elegidas) {
        if (frenada(c.correo)) {
          informe.push({ correo: c.correo, pasos: [{ paso: 'cuenta', ok: false, detalle: 'En pausa por actividad inusual.' }] })
          continue
        }
        if (ocupadas.has(c.correo)) {
          informe.push({ correo: c.correo, pasos: [{ paso: 'libre', ok: false, detalle: 'Está generando: diagnostícala cuando acabe.' }] })
          continue
        }
        ocupadas.add(c.correo)
        try {
          const pasos = await c.enEdge(async (b) => {
            const page = await paginaFlow(b)
            try {
              return await diagnosticarEnFlow(page, ajustes.proyectos?.[c.correo], { ...pedido, cuadros: [...pedido.cuadros] }, (proyecto) => {
                if (ajustes.proyectos?.[c.correo] === proyecto) return
                ajustes.proyectos = { ...ajustes.proyectos, [c.correo]: proyecto }
                guardarAjustes()
              })
            } finally {
              await page.close().catch(() => {})
            }
          })
          informe.push({ correo: c.correo, pasos })
        } catch (e) {
          informe.push({ correo: c.correo, pasos: [{ paso: 'abrir Flow', ok: false, detalle: mensaje(e) }] })
        } finally {
          ocupadas.delete(c.correo)
          repartir()
        }
      }
      return json(res, 200, { cuentas: informe })
    }
    if (path === '/api/flow/cuentas/agregar' && metodo === 'POST') {
      otras.agregar(google.cuenta(), (correo) => {
        // Una sesión nueva no cambia una pausa activa de Google.
        const { [correo]: _d, ...descansos } = ajustes.descansos ?? {}
        const { [correo]: _s, ...saldos } = ajustes.saldos ?? {}
        if (!frenada(correo)) ajustes.descansos = descansos
        ajustes.saldos = saldos
        guardarAjustes()
        void leerSaldos(true)
      })
      return json(res, 200, estado())
    }
    if (path === '/api/flow/cuentas/quitar' && metodo === 'POST') {
      const { correo } = await cuerpo<{ correo?: string }>(req)
      if (!correo) return json(res, 400, { error: 'Falta el correo.' })
      if (ocupadas.has(correo)) return json(res, 409, { error: `${correo} está generando: quítala cuando acabe.` })
      await otras.quitar(correo)
      return json(res, 200, estado())
    }
    if (path === '/api/flow/generar' && metodo === 'POST') {
      const d = await cuerpo<{ hilo?: string; tipo?: string; prompt?: string; formato?: string; modelo?: string; resolucion?: string; segundos?: number; salida?: string; tope?: number; referencias?: string[]; primerCuadro?: string; ultimoCuadro?: string; cuenta?: string; repetir?: boolean }>(req)
      if (d.tipo !== 'imagen' && d.tipo !== 'video') return json(res, 400, { error: 'El tipo es imagen o video.' })
      const cuentaFija = d.cuenta?.trim() || undefined
      if (cuentaFija && !cuentas().some((c) => c.correo === cuentaFija)) return json(res, 400, { error: `No hay una cuenta ${cuentaFija} en Flow. Hay: ${cuentas().map((c) => c.correo).join(', ') || 'ninguna'}.` })
      const video = d.tipo === 'video'
      const modelos = video ? MODELOS_VIDEO : MODELOS_IMAGEN
      const formatos = video ? FORMATOS_VIDEO : FORMATOS_IMAGEN
      // Un modelo de imagen que Flow retiró (lo nombra una skill vieja o una elección guardada) va al que lo reemplazó.
      const modelo = modeloDeImagen(d.modelo?.trim() || modelos[0])
      const formato = d.formato?.trim() || '9:16'
      if (!modelos.includes(modelo)) return json(res, 400, { error: `Flow no tiene ese modelo. Hay: ${modelos.join(', ')}.` })
      if (!formatos[formato]) return json(res, 400, { error: `Esa proporción no está. Hay: ${Object.keys(formatos).join(', ')}.` })
      const resolucion = esOmni(modelo) ? d.resolucion?.trim() || RESOLUCIONES_OMNI[0] : undefined
      if (resolucion && !RESOLUCIONES_OMNI.includes(resolucion)) return json(res, 400, { error: `Omni sale en ${RESOLUCIONES_OMNI.join(' o ')}.` })
      if (!resolucion && d.resolucion && d.resolucion !== '720p') return json(res, 400, { error: 'Solo Omni deja elegir la resolución: Veo sale en 720p.' })
      if (!d.prompt?.trim() || !d.salida || !isAbsolute(d.salida) || !(video ? /\.mp4$/i : /\.jpe?g$/i).test(d.salida))
        return json(res, 400, { error: `Pide el prompt y la ruta absoluta del ${video ? '.mp4' : '.jpg'} donde va.` })
      if (!cuentas().length) return json(res, 409, { error: sinCuenta() })
      const referencias = d.referencias ?? []
      const cuadros = video && d.primerCuadro ? [d.primerCuadro, ...(d.ultimoCuadro ? [d.ultimoCuadro] : [])] : []
      if (!video && (d.primerCuadro || d.ultimoCuadro)) return json(res, 400, { error: 'Los fotogramas son para generar_video.' })
      if (d.ultimoCuadro && !d.primerCuadro) return json(res, 400, { error: 'Para acabar en una imagen, pasa también primerCuadro.' })
      if (cuadros.length && referencias.length)
        return json(res, 400, { error: 'Flow hace un video desde fotogramas o con referencias, no las dos: pon a los personajes en el primer cuadro (generar_imagen con sus referencias) y anímalo.' })
      const mala = imagenMala([...referencias, ...cuadros])
      if (mala) return json(res, 400, { error: `No encuentro la imagen ${mala}: pasa la ruta absoluta de un .png, .jpg o .webp.` })
      const vids = esVids(modelo)
      const omni = video && esOmni(modelo)
      if (video && !vids && !omni && d.segundos !== undefined && d.segundos !== 8)
        return json(res, 400, { error: 'Los videos de Veo duran 8 s: la duración se elige con Omni 1.2 Flash (3 a 15 s) o con Google Vids.' })
      const rango = vids ? SEGUNDOS_VIDS : omni ? SEGUNDOS_OMNI : undefined
      const pedidos = rango ? (d.segundos ?? rango.porDefecto) : undefined
      if (rango && pedidos !== undefined && (!Number.isInteger(pedidos) || pedidos < rango.min || pedidos > rango.max))
        return json(res, 400, { error: `Un video de ${vids ? 'Google Vids' : 'Omni 1.2 Flash'} dura de ${rango.min} a ${rango.max} s.` })
      if (omni && cuadros.length === 2 && pedidos! > SEGUNDOS_OMNI.gratis) return json(res, 400, { error: `Con primer y último cuadro, Omni dura hasta ${SEGUNDOS_OMNI.gratis} s.` })
      // En Omni, sin pedir otra duración, la huella de siempre: lo ya hecho de 8 s no se repite.
      const segundos = vids || pedidos !== SEGUNDOS_OMNI.porDefecto ? pedidos : undefined
      if (video && !vids && referencias.length > referenciasDeVideo(modelo)) return json(res, 400, { error: `${modelo} toma hasta ${referenciasDeVideo(modelo)} referencias.` })
      if (vids && cuadros.length)
        return json(res, 400, { error: 'Google Vids no parte de un primer cuadro: pasa la imagen en referencias y di en el prompt que el video empieza en «Imagen 1».' })
      if (vids && referencias.length > INGREDIENTES_VIDS) return json(res, 400, { error: `Google Vids toma hasta ${INGREDIENTES_VIDS} referencias.` })
      const webp = vids && referencias.find((r) => /\.webp$/i.test(r))
      if (webp) return json(res, 400, { error: `Google Vids solo toma PNG y JPEG: convierte ${webp}.` })
      if ((referencias.length || cuadros.length) && !ajustes.derechos) return json(res, 409, { error: SIN_DERECHOS })
      return json(res, 200, publico(pedir({ hilo: typeof d.hilo === 'string' ? d.hilo : undefined, tipo: d.tipo, prompt: d.prompt.trim(), formato, modelo, resolucion, segundos, salida: resolve(d.salida), tope: d.tope ?? TOPE_CREDITOS, referencias, cuadros, cuentaFija }, d.repetir === true)))
    }
    const t = /^\/api\/flow\/trabajos\/(\w+)$/.exec(path)
    if (t && metodo === 'GET') {
      const trabajo = trabajos.get(t[1])
      if (!trabajo) {
        // De antes de reiniciar: lo que quedó en el registro.
        const r = registro.buscar(t[1])
        if (r) return json(res, 200, publico(r))
        return json(res, 404, { error: 'No conozco ese pedido. Vuelve a pedirlo (si ya estaba hecho, sale al momento y sin gastar).' })
      }
      const hasta = Date.now() + Math.min(ESPERA_MAXIMA, Number(new URL(req.url ?? '', 'http://x').searchParams.get('esperar') ?? 0) * 1000)
      while ((trabajo.estado === 'en-fila' || trabajo.estado === 'generando') && Date.now() < hasta) await new Promise((r) => setTimeout(r, 500))
      return json(res, 200, publico(trabajo))
    }
    return false
  }

  // Volver a descargar nunca autoriza otro envío. Solo la fila sin enviar conserva el texto.
  for (const r of registro.todos()) {
    if (r.hilo && r.cargo !== 'incierto') presupuesto.cerrar(r.hilo, r.id, r.estado === 'lista' || r.cargo === 'cobrado')
  }
  for (const r of registro.retomar) {
    const p = r.pendiente!
    if (!p.cuentas.length || cuentas().some((c) => !p.cuentas.includes(c.correo))) continue
    const { cuentas: _cuentas, ...pedido } = p
    const { pendiente: _p, ...resto } = r
    const t: Trabajo = { ...resto, ...pedido, estado: 'en-fila', probadas: [] }
    try {
      if (huellaDe(t) !== r.huella || (t.cuentaFija && !p.cuentas.includes(t.cuentaFija))) continue
      anotar(t)
      trabajos.set(t.id, t)
      fila.push(t)
    } catch { /* Un adjunto borrado no se puede volver a subir. */ }
  }
  if (registro.recuperar.length || fila.length) void (async () => {
    for (const r of registro.recuperar) await recuperar(r.id, undefined, true).catch(() => {})
    repartir()
  })()

  return {
    actividad, recuperar,
    autorizar(hilo: string, id: string) {
      const r = registro.buscar(id)
      if (!hilo || !r || r.hilo !== hilo || registro.pagado(r.salida, r.huella, hilo)?.id !== id || recuperando.has(id)) throw new Error('El pedido ya cambió.')
      autorizados.set(id, Date.now() + 5 * 60_000)
    },
    crearEscena(hilo: string, tipo: 'imagen' | 'video', prompt: string, salida: string, modelo: string, formato: string, tope: number) {
      if (!cuentas().length) throw new Error(sinCuenta())
      if (!(tipo === 'imagen' ? MODELOS_IMAGEN : MODELOS_VIDEO).includes(modelo) || !Object.hasOwn(FORMATOS_VIDEO, formato)) throw new Error('Elige el modelo y formato de Flow.')
      if (!Number.isSafeInteger(tope) || tope < 0) throw new Error('Falta el presupuesto.')
      return publico(pedir({ hilo, tipo, prompt, salida, modelo, formato, tope: tipo === 'video' ? tope : 0, resolucion: esOmni(modelo) ? '720p' : undefined, referencias: [], cuadros: [] }))
    },
    cancelar(id: string) {
      const i = fila.findIndex((t) => t.id === id)
      if (i < 0) return false
      const t = fila.splice(i, 1)[0]
      t.estado = 'error'
      t.error = 'Pedido cancelado antes de enviarlo.'
      t.aviso = undefined
      anotar(t)
      return true
    },
    api, presupuesto, archivosDelHilo, moverImagenesDelHilo, comprobarCuentaVideo,
    /** Cuántas imágenes del estudio se hacen o esperan ahora, para el aviso de carga. Lo que piden a Flow un agente o un Modelo UGC ya lo cuentan ellos. */
    cuantas: () => [...encargos.values()].filter((p) => p.estado !== 'error').length,
    /** Por qué no se puede reiniciar el servidor: cortaría un pedido ya pagado o en fila, o la ventana donde entras con Google. */
    ocupado: () => (estudioOcupado() ? 'Hay un pedido en curso en Imágenes.' : ocupadas.size || fila.length ? 'Sloth está generando en Google Flow. Espera a que termine.' : otras.agregando() ? 'Hay una ventana abierta para entrar con Google en Flow: termina o ciérrala.' : null)
  }
}

/** El MCP `flow` para los agentes (`mcp.mjs`): lo corre el Node de Sloth y habla con la API de este servidor. */
export function mcpFlow(hilo?: string): Record<string, McpStdioServerConfig> {
  const aqui = dirname(fileURLToPath(import.meta.url))
  // Compilada (`scripts/compilar.mjs`), el servidor va en un solo archivo, server/index.mjs, y el MCP a su lado.
  const script = VENTA ? join(aqui, 'flow', 'mcp.mjs') : join(aqui, 'mcp.mjs')
  if (!existsSync(script) || !process.env.SLOTH_URL) return {}
  return { flow: { type: 'stdio', command: process.execPath, args: [script], env: { SLOTH_URL: process.env.SLOTH_URL, ...(hilo ? { SLOTH_HILO: hilo } : {}) } } }
}

const mensaje = (e: unknown) => String(e instanceof Error ? e.message : e).split('\n')[0]
