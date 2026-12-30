// Los videos rehechos de un periodo del fondo de la comunidad (ADR 0019): los que tienen la portada de otro ya contado
// del mismo estilo y la misma computadora. Las apps de antes del 29 de diciembre de 2026 los avisan como nuevos.
// `node --import tsx scripts/repetidos-fondo.mjs 2026-12` solo los cuenta. Con `--aplicar` los descarta y los apunta en
// %APPDATA%\sloth\licencias\repetidos-<periodo>.json; con `--deshacer` los apuntados vuelven a contar. Un periodo cerrado
// ya no se toca. Necesita FFmpeg y la llave del creador (%APPDATA%\sloth\licencias\admin.txt).
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { mismaPortada, portadaChica } from '../server/estilos-usos.ts'

const COBRO = process.env.SLOTH_COBRO || 'https://api.sloth.vancci.org'
const periodo = process.argv[2]
if (!/^\d{4}-\d{2}$/.test(periodo ?? '')) {
  console.error('Falta el periodo: node --import tsx scripts/repetidos-fondo.mjs 2026-12 [--aplicar | --deshacer]')
  process.exit(1)
}
const carpeta = join(process.env.APPDATA ?? '', 'sloth', 'licencias')
const LLAVE = readFileSync(join(carpeta, 'admin.txt'), 'utf8').trim()
const apuntados = join(carpeta, `repetidos-${periodo}.json`)

async function comunidad(ruta, cuerpo) {
  const r = await fetch(`${COBRO}/comunidad${ruta}`, {
    method: cuerpo ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${LLAVE}`, ...(cuerpo ? { 'content-type': 'application/json' } : {}) },
    body: cuerpo && JSON.stringify(cuerpo)
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`La comunidad respondió ${r.status}: ${j.error ?? ''}`)
  return j
}
const reparto = () => comunidad(`/fondo/reparto?periodo=${periodo}`)
const leer = () => (existsSync(apuntados) ? JSON.parse(readFileSync(apuntados, 'utf8')) : {})
/** Que esos videos (`{publicacion: [{equipo, huella}]}`) cuenten o no. */
async function marcar(lista, descartado) {
  let n = 0
  for (const [publicacion, videos] of Object.entries(lista))
    for (let i = 0; i < videos.length; i += 100) n += (await comunidad('/estilos/descartar', { publicacion, periodo, videos: videos.slice(i, i + 100), descartado })).cambiados
  return n
}
const partes = (r) => new Map(r.partes.map((p) => [p.miembro.nombre, { puntos: p.puntos, monto: p.montos[0]?.monto ?? 0 }]))

const antes = await reparto()
if (antes.cerrado) {
  console.error(`${antes.mes} ya se cerró: su reparto no cambia.`)
  process.exit(1)
}
if (process.argv.includes('--deshacer')) {
  console.log(`Vuelven a contar ${await marcar(leer(), false)} videos.`)
  process.exit(0)
}

const tmp = mkdtempSync(join(tmpdir(), 'repetidos-'))
const lista = {}
let vistos = 0
try {
  for (const { id, titulo } of antes.partes.flatMap((p) => p.estilos)) {
    const videos = (await comunidad(`/estilos/pruebas?publicacion=${id}&periodo=${periodo}`)).videos.filter((v) => !v.descartado && v.prueba)
    const chicas = []
    for (let i = 0; i < videos.length; i += 8)
      chicas.push(
        ...(await Promise.all(
          videos.slice(i, i + 8).map(async (v, j) => {
            const r = await fetch(v.prueba)
            if (!r.ok) throw new Error(`Una portada de «${titulo}» respondió ${r.status}.`)
            const f = join(tmp, `${id}-${i + j}`)
            writeFileSync(f, Buffer.from(await r.arrayBuffer()))
            return portadaChica(f)
          })
        ))
      )
    vistos += videos.length
    // Del más viejo al más nuevo: cuenta el primero.
    const contados = []
    videos.forEach((v, i) => {
      const chica = chicas[i]
      if (chica && contados.some((c) => c.equipo === v.equipo && mismaPortada(chica, c.chica))) (lista[id] ??= []).push({ equipo: v.equipo, huella: v.huella })
      else if (chica) contados.push({ equipo: v.equipo, chica })
    })
    if (lista[id]) console.log(`${String(lista[id].length).padStart(4)} de ${videos.length}  ${titulo}`)
  }
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
const total = Object.values(lista).reduce((s, l) => s + l.length, 0)
console.log(`Repetidos: ${total} de ${vistos}.`)
if (!process.argv.includes('--aplicar')) process.exit(0)

// Se apuntan antes de descartar: si algo falla a medias, `--deshacer` los alcanza a todos.
const todos = leer()
for (const [id, l] of Object.entries(lista)) (todos[id] ??= []).push(...l)
writeFileSync(apuntados, JSON.stringify(todos))
console.log(`Descartados: ${await marcar(lista, true)}. Para deshacerlo, --deshacer (antes de cerrar el periodo).`)
const fueron = partes(antes)
for (const [nombre, p] of partes(await reparto())) console.log(`${nombre}: ${fueron.get(nombre)?.monto} → ${p.monto} (${fueron.get(nombre)?.puntos} → ${p.puntos} puntos)`)
