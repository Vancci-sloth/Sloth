import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { CAPACIDADES_UGC, LLAVES_UGC, PROVEEDORES_UGC, TIPOS_UGC, variableUgc, variableUgcSegunda } from './ugc.ts'

const web = (archivo: string) => readFileSync(join(import.meta.dirname, '..', 'web', 'src', archivo), 'utf8')

test('cada proveedor UGC está completo y no se repite', () => {
  const ids = new Set<string>()
  for (const p of PROVEEDORES_UGC) {
    assert.ok(!ids.has(p.id), `El id «${p.id}» sale dos veces.`)
    ids.add(p.id)
    assert.match(p.id, /^[a-z0-9]+$/, `El id «${p.id}» tiene que ser minúsculas y números: va en una variable de entorno.`)
    assert.ok(p.nombre.trim(), `${p.id} no tiene nombre.`)
    assert.ok(p.para.trim(), `${p.id} no dice qué hace.`)
    assert.ok(TIPOS_UGC[p.tipo], `${p.id} tiene un tipo que no existe.`)
    assert.ok(p.capacidades.length, `${p.id} no declara ninguna capacidad.`)
    for (const c of p.capacidades) assert.ok(CAPACIDADES_UGC[c], `${p.id} declara la capacidad «${c}», que no existe.`)
    // Las dos son enlaces que el usuario pulsa: si no son https, no llevan a ningún lado.
    for (const [campo, url] of [['url', p.url], ['docs', p.docs]] as const)
      assert.match(url, /^https:\/\/\S+$/, `El ${campo} de ${p.id} no es un enlace https.`)
  }
})

test('cada llave de cada proveedor tiene su propia variable y ninguna pisa a otra', () => {
  const vistas = new Set<string>()
  for (const p of PROVEEDORES_UGC) {
    for (let n = 1; n <= LLAVES_UGC; n++) {
      for (const v of [variableUgc(p.id, n), variableUgcSegunda(p.id, n)]) {
        assert.ok(!vistas.has(v), `La variable ${v} se usa dos veces.`)
        vistas.add(v)
      }
    }
  }
})

test('la primera llave sigue en la variable de siempre, que es la que leen las skills', () => {
  for (const p of PROVEEDORES_UGC) {
    assert.equal(variableUgc(p.id, 1), variableUgc(p.id))
    assert.ok(!variableUgc(p.id, 1).endsWith('_1'), `${p.id}: la primera no lleva número.`)
  }
})

test('el logo de cada proveedor UGC que va con imagen está en web/public', () => {
  const logos = web('Logos.tsx')
  const lista = logos.match(/const ICONOS = new Set\(\[([^\]]+)\]\)/)
  assert.ok(lista, 'No encontré ICONOS en Logos.tsx.')
  for (const id of lista[1].match(/'([a-z0-9]+)'/g)!.map((c) => c.slice(1, -1))) {
    assert.ok(PROVEEDORES_UGC.some((p) => p.id === id), `ICONOS nombra a «${id}», que ya no es un proveedor UGC.`)
    const archivo = join(import.meta.dirname, '..', 'web', 'public', `logo-${id}.png`)
    assert.ok(existsSync(archivo), `Falta web/public/logo-${id}.png: su cuadro saldría vacío.`)
  }
})

test('cada proveedor UGC tiene su color de marca, para el cristal de su botón y para su logo', () => {
  const cristal = web('temas/cristal.css')
  const estilos = web('styles.css')
  const opciones = web('Opciones.css')
  for (const p of PROVEEDORES_UGC) {
    assert.ok(cristal.includes(`[data-ugc="${p.id}"]`), `${p.id} no tiene su regla en temas/cristal.css: su botón saldría gris.`)
    assert.ok(estilos.includes(`--acento-${p.id}:`), `Falta --acento-${p.id} en styles.css.`)
    // Sin fondo propio, el cuadro del logo queda casi negro y el trazo blanco de encima no se ve.
    assert.match(opciones, new RegExp(`\\.logo-${p.id}[,)\\s{]`), `Falta el fondo .logo-${p.id} en Opciones.css.`)
  }
})
