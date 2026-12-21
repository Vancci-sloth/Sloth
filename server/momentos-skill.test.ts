import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

/**
 * El motor común de los estilos que se hacen con `momentos.json` (`skills/video-base/MOTOR.md`): lo que comparten sus
 * `hacer.py` (`skills/video-base/scripts/momentos.py`) y el `--revisa` del documental, que dice todo lo que falla de una
 * vez. Con el Python del sistema; sin él (o sin numpy y OpenCV, que pide el documental) se saltan.
 */
const REPO = join(import.meta.dirname, '..')
const BASE = join(REPO, 'skills', 'video-base', 'scripts')
const python = ['python', 'python3'].find((p) => spawnSync(p, ['--version']).status === 0)
const py = (codigo: string, cwd = REPO) => spawnSync(python!, ['-I', '-B', '-X', 'utf8', '-c', codigo], { cwd, encoding: 'utf8' })
const conNumpy = python && py('import numpy, cv2').status === 0

test('momentos.py ancla cada momento a su palabra y dice lo que falla', { skip: !python }, () => {
  const r = py(`
import json, sys
sys.path.insert(0, r"${BASE}")
from momentos import anclar, busca, normal, palabras_de
dichas = palabras_de("Tu tamal lleva cal. Sí, la de pintar paredes. Y tu tamal, feliz.")
indices, errores = anclar([{"palabra": "Tu tamal"}, {"palabra": "la de pintar"}, {"palabra": "tu tamal", "vez": 2},
                           {"palabra": "paredes"}, {"palabra": "no se dice"}], dichas, "el guion")
print(json.dumps({"normal": normal("¿Niñez, CAFÉ al 50 %?"), "busca": busca(dichas, "tu tamal", 2), "indices": indices, "errores": errores}))
`)
  assert.equal(r.status, 0, r.stderr)
  const d = JSON.parse(r.stdout)
  assert.equal(d.normal, 'ninezcafeal50%')
  assert.equal(d.busca, 10)
  assert.deepEqual(d.indices, [0, 5, 10, -1, -1])
  assert.equal(d.errores.length, 2, 'un momento fuera de orden y una palabra que no se dice')
  assert.match(d.errores[0], /momento 4 .*antes que el momento anterior/)
  assert.match(d.errores[1], /momento 5 .*no dice «no se dice»/)
})

test('Reloj deja los segundos de cada paso en revision/tiempos.json, acabe bien o mal', { skip: !python }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-reloj-'))
  try {
    const r = py(`
import sys
from pathlib import Path
sys.path.insert(0, r"${BASE}")
from momentos import Reloj
r = Reloj(Path("."))
r.paso("material")
r.nota("espera", "la GPU")
r.paso("render")
sys.exit("✗ falló")
`, dir)
    assert.equal(r.status, 1)
    const t = JSON.parse(readFileSync(join(dir, 'revision', 'tiempos.json'), 'utf8'))
    assert.equal(t.listo, false)
    assert.deepEqual(t.pasos.map((p: { paso: string }) => p.paso), ['material', 'render'])
    assert.equal(t.pasos[0].espera, 'la GPU')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('la portada con IA de todo estilo: recuerda con qué, y si no llega o falla va la de respaldo', { skip: !python }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-portada-'))
  try {
    // Flow sin contestar (nadie escucha en ese puerto): el pedido es de verdad y falla al momento, sin gastar nada.
    const r = spawnSync(
      python!,
      [
        '-I',
        '-B',
        '-X',
        'utf8',
        '-c',
        `
import json, sys, time
from pathlib import Path
sys.path.insert(0, r"${BASE}")
from momentos import con_imagenes, esperar_portada, opcion, pedir_portada
raiz, dichos = Path(r"${dir}"), []
args = ["--studio", "Kore", "--imagenes", "Nano Banana 2.1"]
con = con_imagenes(raiz, opcion(args, "--imagenes"))
sin = pedir_portada(raiz, "", "El ciclo del agua", "Style.", "What.", decir=dichos.append)
p = pedir_portada(raiz, con, "El ciclo del agua.", "Style.", "What.", decir=dichos.append)
hecha = esperar_portada(raiz, p, time.time(), "la del cuadro del video", tope=60, decir=dichos.append)
print(json.dumps({"con": con, "args": args, "recordada": con_imagenes(raiz, None), "chatgpt": con_imagenes(raiz, "Codex"), "sin": sin is None,
                  "hecha": hecha is None, "dichos": dichos, "estado": json.loads((raiz / "portada" / "ia.png.json").read_text(encoding="utf-8"))}))
`,
      ],
      { encoding: 'utf8', env: { ...process.env, SLOTH_URL: 'http://127.0.0.1:9' } }
    )
    assert.equal(r.status, 0, r.stderr)
    const d = JSON.parse(r.stdout)
    assert.equal(d.con, 'Nano Banana 2.1')
    assert.deepEqual(d.args, ['--studio', 'Kore'])
    assert.equal(d.recordada, 'Nano Banana 2.1')
    assert.equal(d.chatgpt, 'chatgpt')
    assert.ok(d.sin && d.hecha)
    assert.equal(d.estado.estado, 'fallo')
    assert.match(d.dichos[0], /^portada con IA \(Flow, Nano Banana 2\.1\), de fondo/)
    assert.match(d.dichos[1], /^la portada con IA no salió \(no contesta Sloth en .*\): va la del cuadro del video$/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('el --revisa del documental dice todo lo que falla de una vez, y ✓ cuando está bien', { skip: !conNumpy }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-doc-'))
  try {
    mkdirSync(join(dir, 'work', 'tx'), { recursive: true })
    writeFileSync(join(dir, 'remotion.config.ts'), '')
    // Veintiuna palabras, una cada 0,4 s: 8,3 s de grabación.
    const dicho = 'Hoy tres empresas pelean por lo mismo y nadie gana nada pero yo creo que la respuesta es otra muy distinta'.split(' ')
    writeFileSync(join(dir, 'work', 'tx', 'words.json'), JSON.stringify(dicho.map((w, k) => ({ w, s: k * 0.4, e: k * 0.4 + 0.3 }))))
    const hacer = (m: unknown) => {
      writeFileSync(join(dir, 'momentos.json'), JSON.stringify(m))
      return spawnSync(python!, ['-I', '-B', '-X', 'utf8', join(REPO, 'skills', 'video-documental', 'scripts', 'hacer.py'), '--revisa'], { cwd: dir, encoding: 'utf8' })
    }
    const material = { carrera: { clip: 'mixkit:9024' }, sede: { foto: 'commons:File:Sede.jpg' } }
    const mal = hacer({
      // `sobra` no la usa nadie: no se baja ni es un error.
      material: { ...material, sobra: { foto: 'https://example.com/a.jpg' }, raro: { clip: 'https://example.com/pagina' } },
      momentos: [
        { palabra: 'Hoy', ve: ['carrera', 'raro'] },
        { palabra: 'empresas', ve: 'no-existe' },
        { palabra: 'nadie gana', ve: 'negro', grande: 'un eslogan' },
        { palabra: 'pelean', ve: 'sede' },
        { palabra: 'yo creo', ve: 'cara', forma: 'espiral' },
      ],
    })
    assert.equal(mal.status, 1)
    const errores = mal.stderr.split('\n').filter((l) => l.startsWith('  '))
    for (const esperado of [/no hay «no-existe» en `material`/, /«un eslogan»\) no se dice/, /momento 4 .*antes que el momento anterior/, /no hay forma «espiral»/,
      /material «raro»: `clip` con una URL/])
      assert.ok(errores.some((e) => esperado.test(e)), `falta ${esperado} en:\n${mal.stderr}`)
    const bien = hacer({
      material: { carrera: material.carrera, marca: { pagina: 'https://example.com/precios', marca: 'veinte' } },
      momentos: [
        { palabra: 'Hoy', ve: 'carrera' },
        { palabra: 'empresas', ve: 'marca', grande: 'empresas' },
        { palabra: 'nadie gana', ve: 'negro' },
        { palabra: 'nada pero', ve: 'cara', mega: 'yo' },
        // Una referencia puesta tal cual en `ve` es una cosa más, sin nombrarla en `material`.
        { palabra: 'la respuesta', ve: 'mixkit:4939' },
      ],
    })
    assert.equal(bien.status, 0, bien.stderr)
    assert.match(bien.stdout, /^✓ momentos\.json bien: 5 momentos/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('el --revisa de Low-Poly dice todo lo que falla de una vez, y ✓ cuando está bien', { skip: !python }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-lowpoly-'))
  try {
    writeFileSync(join(dir, 'guion.md'), '# El ciclo del agua\n\nEl sol calienta el mar. El vapor sube y se junta en una nube. Llueve en el monte y un río lo devuelve al mar otra vez.\n')
    const hacer = (m: unknown) => {
      writeFileSync(join(dir, 'momentos.json'), JSON.stringify(m))
      return spawnSync(python!, ['-I', '-B', '-X', 'utf8', join(REPO, 'skills', 'video-low-poly', 'scripts', 'hacer.py'), '--revisa'], { cwd: dir, encoding: 'utf8' })
    }
    const mal = hacer({
      momentos: [
        { palabra: 'el mar', en: 'mar', bandera: 'Una bandera demasiado larga', entra: ['vapor'] },
        { palabra: 'se junta', en: 'cielo', entra: ['casas', 'dragon'] },
        { palabra: 'Llueve', en: 'montaña', entra: [{ tipo: 'camion', a: 'mar' }] },
        { palabra: 'no se dice', en: 'rio' },
      ],
    })
    assert.equal(mal.status, 1)
    const errores = mal.stderr.split('\n').filter((l) => l.startsWith('  '))
    for (const esperado of [/momento 1 .*su palabra va al principio/, /bandera «Una bandera demasiado larga» es larga/, /«casas» no va en «cielo»/, /no hay cosa «dragon»/,
      /«camion» no va en «montaña»/, /el camión dice `a`/, /momento 4 .*no dice «no se dice»/, /el último momento va `en: "todo"`/])
      assert.ok(errores.some((e) => esperado.test(e)), `falta ${esperado} en:\n${mal.stderr}`)
    const bien = hacer({
      formato: 'horizontal',
      momentos: [
        { palabra: 'El sol', en: 'mar', bandera: 'Evaporación', entra: ['vapor'] },
        { palabra: 'se junta', en: 'cielo', bandera: 'Condensación', entra: ['nube'] },
        { palabra: 'Llueve', en: 'montaña', bandera: 'Lluvia', entra: ['lluvia'] },
        { palabra: 'un río', en: 'río', bandera: 'Río', entra: ['rio'] },
        { palabra: 'otra vez', en: 'todo', entra: ['anillo'] },
      ],
    })
    assert.equal(bien.status, 0, bien.stderr)
    assert.match(bien.stdout, /^✓ momentos\.json bien: 5 momentos, de mar → cielo → montaña → rio → todo/)
    // Sin voz, como la referencia: cada momento en su segundo, sin palabras del guion.
    const sinVoz = hacer({ voz: false, momentos: [{ segundo: 0, en: 'mar', bandera: 'Evaporación', entra: ['vapor'] }, { segundo: 1.2, en: 'cielo', entra: ['nube'] }, { segundo: 1.0, en: 'todo' }] })
    assert.equal(sinVoz.status, 1)
    assert.match(sinVoz.stderr, /momento 3: su `segundo` \(1\) va antes que el del anterior/)
    const sinVozBien = hacer({ voz: false, momentos: [{ segundo: 0, en: 'mar', bandera: 'Evaporación', entra: ['vapor'] }, { segundo: 1.2, en: 'cielo', entra: ['nube'] }, { segundo: 6.85, en: 'todo', entra: ['anillo'] }] })
    assert.equal(sinVozBien.status, 0, sinVozBien.stderr)
    assert.match(sinVozBien.stdout, /8\.5 s sin voz/)
    // Una pieza a la medida: tiene que estar su archivo, con registrarPieza.
    const conPieza = { voz: false, momentos: [{ segundo: 0, en: 'llanura', bandera: 'Taza', entra: [{ pieza: 'taza' }] }, { segundo: 2, en: 'todo' }] }
    assert.match(hacer(conPieza).stderr, /falta piezas\/taza\.js/)
    mkdirSync(join(dir, 'piezas'))
    writeFileSync(join(dir, 'piezas', 'taza.js'), "registrarPieza('taza', { crear() { return { objeto: null } } })")
    assert.equal(hacer(conPieza).status, 0)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('el --revisa del tutorial de una página dice todo lo que falla de una vez, sin datos de nadie, y ✓ cuando está bien', { skip: !python }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-tutorial-'))
  try {
    writeFileSync(join(dir, 'guion.md'), '# Crea tu cuenta\n\nEntra a la página. Da clic en Registrarse. Escribe tu correo y tu teléfono. Y listo.\n')
    const hacer = (m: unknown) => {
      writeFileSync(join(dir, 'momentos.json'), JSON.stringify(m))
      return spawnSync(python!, ['-I', '-B', '-X', 'utf8', join(REPO, 'skills', 'tutorial-web', 'scripts', 'hacer.py'), '--revisa'], { cwd: dir, encoding: 'utf8' })
    }
    const mal = hacer({
      formato: 'horizontal',
      vista: 'celular',
      url: 'ejemplo',
      momentos: [
        { palabra: 'Registrarse', accion: 'clic', rotulo: 'Un rótulo demasiado largo para leerse de un vistazo' },
        { palabra: 'tu correo', accion: 'escribir', en: 'Correo', texto: 'ana.perez@gmail.com' },
        { palabra: 'tu teléfono', accion: 'escribir', en: 'Teléfono', texto: '55 3187 4420' },
        { palabra: 'listo', accion: 'volar' },
      ],
    })
    assert.equal(mal.status, 1)
    for (const esperado of [/en horizontal la página se ve como en la computadora/, /`url`: la dirección/, /su palabra va al principio/, /el primer paso es `"accion": "abrir"`/,
      /rótulo .* es largo/, /el correo «ana\.perez@gmail\.com» no es de ejemplo/, /lleva un número largo/, /`accion` es una de/])
      assert.match(mal.stderr, esperado)
    const bien = hacer({
      formato: 'vertical',
      url: 'https://ejemplo.com',
      momentos: [
        { palabra: 'Entra a', accion: 'abrir', rotulo: 'Entra a la página' },
        { palabra: 'Registrarse', accion: 'clic', en: 'Registrarse', rotulo: 'Da clic en Registrarse' },
        { palabra: 'tu correo', accion: 'escribir', en: 'Correo', texto: 'ana@ejemplo.com' },
        { palabra: 'tu teléfono', accion: 'escribir', en: 'Teléfono', texto: '55 0000 0000' },
        { palabra: 'listo', accion: 'mirar', en: 'Cuenta', marca: 'subrayado' },
      ],
    })
    assert.equal(bien.status, 0, bien.stderr)
    assert.match(bien.stdout, /^✓ momentos\.json bien: 5 pasos \(abrir → clic → escribir → escribir → mirar\)/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

/**
 * El estilo libre (`skills/estilo-libre`): cada momento dice su `estilo`, la mezcla lo parte en escenas y cada estilo
 * revisa la suya con su `hacer.py --revisa --tramo`. Antes de gastar dice todo lo que falla de una vez, también lo que
 * choca, y lo que va a gastar cada escena.
 */
test('el estilo libre parte en escenas por estilo y revisa cada una antes de gastar', { skip: !python }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-libre-'))
  const hacer = (momentos: object) => {
    writeFileSync(join(dir, 'momentos.json'), JSON.stringify(momentos))
    return spawnSync(python!, ['-I', '-B', '-X', 'utf8', join(REPO, 'skills', 'estilo-libre', 'scripts', 'hacer.py'), '--revisa'], { cwd: dir, encoding: 'utf8' })
  }
  try {
    writeFileSync(join(dir, 'guion.md'), '# El viaje del agua\n\nEl agua nunca se acaba. Solo viaja. El sol calienta el mar y el vapor sube. Arriba se junta en nubes. Cada gota hace este viaje miles de veces. Y vuelve a empezar.\n')
    const momentos = [
      { estilo: 'motion', palabra: 'El agua', plano: 'titular', texto: 'El agua no se acaba' },
      { palabra: 'Solo viaja', plano: 'titular', texto: 'Solo viaja' },
      { estilo: 'low-poly', palabra: 'El sol', en: 'mar', bandera: 'Evaporación', entra: ['vapor'] },
      { palabra: 'se junta', en: 'cielo', entra: ['nube'] },
      { estilo: 'Motion Graphics', palabra: 'Cada gota', transicion: 'blanco', plano: 'cifra', texto: 'Miles' },
      { palabra: 'vuelve a empezar', plano: 'cierre', pie: 'el ciclo del agua' },
    ]
    const bien = hacer({ formato: 'vertical', momentos })
    assert.equal(bien.status, 0, bien.stderr)
    assert.match(bien.stdout, /✓ momentos\.json bien: 3 escenas/)
    assert.match(bien.stdout, /2\. Low-Poly, ~\d+ s: no gasta créditos/)
    // La escena de Low-Poly tiene su parte del guion y sus momentos, con la voz y el formato de la mezcla.
    const escena = JSON.parse(readFileSync(join(dir, 'escenas', '02-video-low-poly', 'momentos.json'), 'utf8'))
    assert.equal(escena.voz, true)
    assert.equal(escena.momentos.length, 2)
    assert.equal(escena.momentos[0].estilo, undefined)
    assert.match(readFileSync(join(dir, 'escenas', '02-video-low-poly', 'guion.md'), 'utf8'), /\n\nEl sol calienta .* en nubes\.\n$/)
    // Lo que choca y lo de cada estilo, de una vez, con los momentos contados desde el principio del archivo.
    const mal = hacer({
      formato: 'vertical',
      estilos: { motion: { formato: 'horizontal' } },
      momentos: [momentos[0], momentos[1], { ...momentos[2], en: 'playa' }, momentos[3], { ...momentos[4], transicion: 'remolino' }, momentos[5]],
    })
    assert.equal(mal.status, 1)
    assert.match(mal.stderr, /momento 5: no hay transición «remolino»/)
    assert.match(mal.stderr, /dice formato «horizontal» y el video es vertical/)
    assert.match(mal.stderr, /escena 2 \(Low-Poly, desde el momento 3\):\r?\n\s+momento 3 .*no hay lugar «playa»/)
    assert.match(hacer({ momentos: [{ estilo: 'explicativo', palabra: 'El agua' }] }).stderr, /«explicativo» aún no se puede mezclar/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
