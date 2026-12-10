// En GitHub, antes de compilar la rama `venta` (.github/workflows/venta.yml): si la versión de package.json no es más
// nueva que la publicada, sube la última cifra de la publicada (0.2.2 → 0.2.3). Así cada push a `venta` sale como versión
// nueva sin tocar package.json a mano. Solo cambia la copia de GitHub; para saltar a 0.3.0, ponla en package.json. La
// calcula una vez el primer paso del flujo, y cada sistema la recibe en `VERSION`: si no, el que publicara antes
// cambiaría la que ven los demás.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const COBRO = 'https://api.sloth.vancci.org'
const PAQUETE = join(dirname(fileURLToPath(import.meta.url)), '..', 'package.json')

const cifras = (v) => v.split('.').map(Number)
const masNueva = (a, b) => {
  const [x, y] = [cifras(a), cifras(b)]
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i]
  return false
}

const texto = readFileSync(PAQUETE, 'utf8')
const propia = JSON.parse(texto).version
let version = process.env.VERSION
if (!version) {
  // Con la llave de publicar, la última de verdad: sin ella, durante sus 7 días de quien apoya, daría la anterior.
  const r = await fetch(`${COBRO}/version`, { headers: process.env.PUBLICAR ? { authorization: `Bearer ${process.env.PUBLICAR.trim()}` } : {} })
  // Sin la publicada no se adivina: con 0.0.0 saldría la de package.json, que suele ir atrás (0.5.4 con la 0.5.9 ya
  // publicada), y el cobro la pondría de última.
  if (!r.ok) throw new Error(`El cobro no dio la versión publicada (${COBRO}/version respondió ${r.status}): vuelve a correr el flujo.`)
  const publicada = (await r.json()).version
  const [a, b, c] = cifras(publicada)
  version = masNueva(propia, publicada) ? propia : `${a}.${b}.${c + 1}`
  console.error(`Publicada: ${publicada}. Esta sale como ${version}.`)
}
// La escrita a mano en «Completar Mac de Sloth» también: otra cosa iría tal cual a package.json y a los nombres.
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`Versión inválida: «${version}» (debe ser como 0.5.9).`)
writeFileSync(PAQUETE, texto.replace(/"version": "[^"]+"/, `"version": "${version}"`))
// Para $GITHUB_OUTPUT: los tres sistemas salen con la misma.
console.log(`version=${version}`)
