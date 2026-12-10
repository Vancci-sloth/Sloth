import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pideElArchivo, sinTagsEnTexto } from './redes/index.ts'
import { captionInstagram } from './redes/instagram.ts'

test('los #hashtags del texto pasan a los hashtags, sin repetir', () => {
  assert.deepEqual(sinTagsEnTexto('Prometió frenar a los hackers #IA y le salió al revés #CallOfDuty\n#ia #Gaming', ['ElDiff', 'IA']), {
    texto: 'Prometió frenar a los hackers y le salió al revés',
    tags: ['ElDiff', 'IA', 'CallOfDuty', 'Gaming']
  })
})

test('un # que no es hashtag se queda en el texto', () => {
  assert.deepEqual(sinTagsEnTexto('Es el número #1 y C# no cambia', []), { texto: 'Es el número #1 y C# no cambia', tags: [] })
})

test('lo ya programado en YouTube o en la nube vuelve a la cola sin pedir su archivo; lo nuevo, sí', () => {
  const tiktok = {}
  const instagram = { enLaNube: true, mueve: true }
  const youtube = { mueve: true }
  assert.equal(pideElArchivo({}, youtube), true)
  assert.equal(pideElArchivo({}, instagram), true)
  assert.equal(pideElArchivo({ ref: 'r1' }, tiktok), true)
  // «Pasar al ritmo nuevo» con el archivo ya en la Papelera: YouTube solo le cambia la hora.
  assert.equal(pideElArchivo({ ref: 'r1' }, youtube), false)
  assert.equal(pideElArchivo({ ref: 'r1' }, instagram), false)
})

test('Instagram: el texto que no cabe (2200 caracteres, 30 hashtags) falla al programarlo, no a su hora en la nube', () => {
  assert.equal(captionInstagram('Hola', ['IA', 'Claude']), 'Hola\n\n#IA #Claude')
  assert.throws(() => captionInstagram('a'.repeat(2190), ['IA', 'Claude']), /2200/)
  assert.throws(() => captionInstagram('Hola', Array.from({ length: 31 }, (_, i) => `t${i}`)), /más de 30/)
  // Los que vienen escritos en el texto también cuentan.
  assert.throws(() => captionInstagram(Array.from({ length: 20 }, (_, i) => `#a${i}`).join(' '), Array.from({ length: 11 }, (_, i) => `b${i}`)), /más de 30/)
})
