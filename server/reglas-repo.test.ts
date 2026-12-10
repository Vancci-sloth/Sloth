import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, matchesGlob } from 'node:path'
import test from 'node:test'
import type { Card } from '../shared/types.ts'

/** Reglas del repo que se cumplen solas: escritas solo en AGENTS.md, los hilos las pasaban por alto. */
const REPO = join(import.meta.dirname, '..')

test('AGENTS.md no pasa de 1.000 palabras: entra en cada hilo que programa Sloth', () => {
  const palabras = readFileSync(join(REPO, 'AGENTS.md'), 'utf8').split(/\s+/).filter(Boolean).length
  assert.ok(palabras <= 1000, `AGENTS.md tiene ${palabras} palabras. Lo que entra, saca otra cosa (a docs/ con un puntero).`)
})

/** Los iconos son de trazo (`web/src/Iconos.tsx`), nunca emojis. Las flechas (↗) son texto y valen. */
const DEUDA: Record<string, string> = {}

test('la interfaz no usa emojis', () => {
  const web = join(REPO, 'web', 'src')
  for (const f of readdirSync(web).filter((f) => /\.tsx?$/.test(f))) {
    const nuevos = [...readFileSync(join(web, f), 'utf8').matchAll(/\p{Extended_Pictographic}/gu)]
      .map((m) => m[0])
      .filter((c) => !(c.codePointAt(0)! >= 0x2190 && c.codePointAt(0)! <= 0x21ff) && !(DEUDA[f] ?? '').includes(c))
    assert.deepEqual([...new Set(nuevos)], [], `web/src/${f} usa emojis: un icono de Iconos.tsx en su lugar`)
  }
})

/**
 * Un `<select>` lo pinta el sistema: su lista sale blanca y con otra letra, y cada pantalla lo disfrazaba a su manera.
 * Los desplegables son todos el mismo, `Desplegable` (`web/src/Desplegable.tsx`).
 */
test('la interfaz no usa el <select> del sistema: sus desplegables son `Desplegable`', () => {
  const web = join(REPO, 'web', 'src')
  for (const f of readdirSync(web).filter((f) => /\.tsx$/.test(f)))
    assert.doesNotMatch(readFileSync(join(web, f), 'utf8'), /(?<!`)<(select|option|optgroup)[\s>]/, `web/src/${f} usa un <select> nativo: usa <Desplegable> de Desplegable.tsx`)
})

test('cada estilo dice su versión, y el que cambió a fondo, también la de antes', () => {
  const cards: Card[] = JSON.parse(readFileSync(join(REPO, 'cards.json'), 'utf8'))
  for (const card of cards.filter((c) => c.etapas)) {
    assert.match(card.version ?? '', /^\d+\.\d+$/, `${card.id}: sin \`version\` (como "1.0"; ver Card.version)`)
    if (card.cambio) {
      const antes = String(card.cambio.antes?.version ?? '')
      assert.match(antes, /^\d+\.\d+$/, `${card.id}: su \`cambio.antes\` no dice la versión de antes`)
      assert.ok(Number(antes.split('.')[0]) < Number(card.version!.split('.')[0]), `${card.id}: un cambio a fondo sube el primer número de la versión`)
      const c = card.cambio.comparacion
      for (const ruta of c ? [c.antes.video, c.ahora.video, c.antes.portada, c.ahora.portada] : [])
        if (ruta) assert.ok(existsSync(join(REPO, 'web', 'public', ...ruta.split('/').filter(Boolean))), `${card.id}: falta ${ruta} en web/public`)
    }
  }
})

test('la etapa «Video» de cada card cuenta solo el video final, no los borradores ni las partes', () => {
  const cards: Card[] = JSON.parse(readFileSync(join(REPO, 'cards.json'), 'utf8'))
  const intermedios = ['out/borrador-a.mp4', 'out/render-1.mp4', 'out/_parte.mp4', 'out/partes/p1.mp4', 'out/borrador.mp4']
  for (const card of cards)
    for (const e of (card.etapas ?? []).filter((e) => e.nombre === 'Video'))
      for (const ruta of intermedios) assert.equal(matchesGlob(ruta, e.listo), false, `${card.id}: «${e.listo}» cuenta ${ruta} como terminado`)
})

/**
 * Los JSON se escriben con `guardar()` (`server/disco.ts`): por un temporal que se cambia por el bueno, con reintentos si
 * Windows lo tiene ocupado. Con `writeFileSync`, un corte a la mitad (se apaga la computadora, el disco se llena) dejaba
 * el archivo a medias, y lo que guardaba ya no se podía leer.
 */
test('el servidor escribe los JSON con guardar(), no con writeFileSync', () => {
  const malos: string[] = []
  const mirar = (carpeta: string) => {
    for (const e of readdirSync(carpeta, { withFileTypes: true })) {
      const ruta = join(carpeta, e.name)
      if (e.isDirectory()) mirar(ruta)
      else if (/\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name)) {
        const texto = readFileSync(ruta, 'utf8')
        for (const m of texto.matchAll(/\bwriteFile(?:Sync)?\(/g)) {
          // Los argumentos de la llamada, hasta su paréntesis de cierre.
          let fin = m.index + m[0].length
          for (let abiertos = 1; fin < texto.length && abiertos; fin++) abiertos += texto[fin] === '(' ? 1 : texto[fin] === ')' ? -1 : 0
          if (/JSON\.stringify\(|\.json['"`]/.test(texto.slice(m.index, fin)))
            malos.push(`${ruta.slice(REPO.length + 1)}:${texto.slice(0, m.index).split('\n').length}`)
        }
      }
    }
  }
  mirar(join(REPO, 'server'))
  mirar(join(REPO, 'shared'))
  assert.deepEqual(malos, [], 'escribe un JSON con writeFileSync: usa guardar() de server/disco.ts')
})
