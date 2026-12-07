import assert from 'node:assert/strict'
import test from 'node:test'
import { arrobaDe, estiloNombreValido, normalizarRed, normalizarRedes, redesValidas, temaValido, textoSobre } from './redes-perfil.ts'

test('el usuario, con o sin arroba, queda como la URL https de su red', () => {
  assert.equal(normalizarRed('youtube', '@Sloth'), 'https://www.youtube.com/@Sloth')
  assert.equal(normalizarRed('youtube', 'sloth.mx'), 'https://www.youtube.com/@sloth.mx')
  assert.equal(normalizarRed('tiktok', ' tigrillo_99 '), 'https://www.tiktok.com/@tigrillo_99')
  assert.equal(normalizarRed('instagram', '@fabulas.de.vida'), 'https://www.instagram.com/fabulas.de.vida/')
  assert.equal(normalizarRed('x', '@vancci'), 'https://x.com/vancci')
})

test('un enlace no pasa, ni el de su propia red: solo el usuario', () => {
  for (const [red, valor] of [
    ['youtube', 'https://www.youtube.com/@sloth'],
    ['youtube', 'youtube.com/@sloth'],
    ['youtube', 'javascript:alert(1)'],
    ['tiktok', 'https://www.tiktok.com/@tigrillo'],
    ['instagram', 'instagram.com/tigrillo/'],
    ['instagram', 'tigrillo"onmouseover="x'],
    ['x', 'https://malo.com'],
    ['tiktok', 'tigrillo con espacios'],
    ['x', 'home'],
    ['x', 'un_usuario_demasiado_largo'],
    ['x', 42]
  ] as const)
    assert.equal(normalizarRed(red, valor), null, `${red}: ${valor}`)
  assert.equal(normalizarRed('nada' as 'x', 'vancci'), null)
})

test('vacío es quitar la red, no un error', () => {
  assert.equal(normalizarRed('x', ''), '')
  assert.equal(normalizarRed('x', '   '), '')
  assert.equal(normalizarRed('x', undefined), '')
  assert.equal(normalizarRed('x', null), '')
})

test('las redes de un perfil: se guardan las puestas, y una mala las para todas', () => {
  assert.deepEqual(normalizarRedes({ youtube: '@sloth', tiktok: '', x: 'vancci', otra: 'https://malo.com' }), {
    redes: { youtube: 'https://www.youtube.com/@sloth', x: 'https://x.com/vancci' }
  })
  assert.deepEqual(normalizarRedes({ youtube: '@sloth', instagram: 'https://malo.com/yo' }), { redes: {}, mala: 'instagram' })
  assert.deepEqual(normalizarRedes(undefined), { redes: {} })
  assert.deepEqual(normalizarRedes(['@a']), { redes: {} })
})

test('de lo guardado solo se dibuja lo que sigue siendo un perfil de su red', () => {
  assert.deepEqual(redesValidas({ youtube: 'https://www.youtube.com/@sloth', tiktok: 'javascript:alert(1)', instagram: 'https://malo.com/yo', x: 'http://x.com/vancci' }), {
    youtube: 'https://www.youtube.com/@sloth'
  })
  assert.deepEqual(redesValidas(null), {})
  assert.deepEqual(redesValidas('https://x.com/vancci'), {})
})

test('lo guardado se vuelve a leer como @usuario', () => {
  assert.equal(arrobaDe('youtube', 'https://www.youtube.com/@Sloth'), '@Sloth')
  assert.equal(arrobaDe('tiktok', 'https://www.tiktok.com/@tigrillo'), '@tigrillo')
  assert.equal(arrobaDe('instagram', 'https://www.instagram.com/tigrillo/'), '@tigrillo')
  assert.equal(arrobaDe('x', 'https://x.com/vancci'), '@vancci')
  assert.equal(arrobaDe('x', 'https://malo.com/vancci'), 'https://malo.com/vancci')
  assert.equal(arrobaDe('x', ''), '')
})

test('el estilo de un nombre: fuente y efecto de sus listas, y dos colores en #rrggbb; lo demás no entra', () => {
  assert.deepEqual(estiloNombreValido({ fuente: 'serif', efecto: 'brillo', colores: ['#B9AFF2', '#90d6cb'] }), { fuente: 'serif', efecto: 'brillo', colores: ['#b9aff2', '#90d6cb'] })
  // Lo de siempre (la fuente normal, liso) no se guarda.
  assert.deepEqual(estiloNombreValido({ fuente: 'normal', efecto: 'liso', colores: ['#b9aff2', '#90d6cb'] }), { colores: ['#b9aff2', '#90d6cb'] })
  assert.equal(estiloNombreValido({ fuente: 'normal', efecto: 'liso' }), null)
  // Nada de CSS de quien lo manda: ni una fuente con nombre propio, ni un efecto inventado, ni un color que no lo es.
  assert.equal(estiloNombreValido({ fuente: 'Comic Sans MS', efecto: 'parpadeo' }), null)
  assert.deepEqual(estiloNombreValido({ fuente: 'mono;color:red', efecto: 'sombra' }), { efecto: 'sombra' })
  for (const colores of [['red', '#000000'], ['#fff', '#000000'], ['#b9aff2'], ['#b9aff2', 'url(https://malo.com/x)'], ['#b9aff2', '#90d6cb;background:url(x)'], '#b9aff2', [1, 2]])
    assert.equal(estiloNombreValido({ colores }), null, JSON.stringify(colores))
  assert.equal(estiloNombreValido('neon'), null)
  assert.equal(estiloNombreValido(null), null)
})

test('el tema de un perfil: los colores de la tarjeta, el marco de la foto y el estilo del nombre', () => {
  assert.deepEqual(temaValido({ colores: ['#B9AFF2', '#90d6cb'], marco: 'aro', nombre: { efecto: 'degradado', colores: ['#e06c55', '#f5ab65'] }, otra: 1 }), {
    colores: ['#b9aff2', '#90d6cb'],
    nombre: { efecto: 'degradado', colores: ['#e06c55', '#f5ab65'] },
    marco: 'aro'
  })
  assert.deepEqual(temaValido({ nombre: { fuente: 'gruesa' } }), { nombre: { fuente: 'gruesa' } })
  assert.deepEqual(temaValido({ marco: 'doble' }), { marco: 'doble' })
  // Un marco que no existe, el estilo de antes (una palabra) o colores que no lo son: fuera.
  assert.equal(temaValido({ marco: 'fuego', nombre: 'neon', colores: ['red', 'blue'] }), null)
  assert.equal(temaValido({}), null)
  assert.equal(temaValido(null), null)
  assert.equal(temaValido(['#b9aff2', '#90d6cb']), null)
})

test('el texto de una tarjeta teñida va oscuro solo si sus colores la dejan clara', () => {
  assert.equal(textoSobre(['#ffffff', '#ffffff']), 'oscuro')
  assert.equal(textoSobre(['#ffe680', '#b9f2c8']), 'oscuro')
  assert.equal(textoSobre(['#000000', '#000000']), 'claro')
  assert.equal(textoSobre(['#e06c55', '#5b2a86']), 'claro')
  assert.equal(textoSobre(['#25f4ee', '#fe2c55']), 'claro')
  // Uno claro y otro oscuro: manda el medio.
  assert.equal(textoSobre(['#ffffff', '#000000']), 'claro')
})
