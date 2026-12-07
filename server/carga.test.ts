import assert from 'node:assert/strict'
import type { cpus } from 'node:os'
import test from 'node:test'
import { avisoDeCarga, cuantoAguanta, type Carga } from '../shared/limites.ts'
import { avisoAlLanzar, usoDeCpu, vigiaDeCarga } from './carga.ts'

const GB = 1e9
const holgada: Carga = { trabajando: [], cuantas: 0, aguanta: 5, libre: 6 * GB, memoria: 16 * GB, cpu: 0.2 }

test('cuánto aguanta sale del procesador y de la memoria, y nunca es menos de dos', () => {
  assert.equal(cuantoAguanta(12, 16.7 * GB), 5)
  assert.equal(cuantoAguanta(4, 8 * GB), 2)
  assert.equal(cuantoAguanta(2, 4 * GB), 2)
  assert.equal(cuantoAguanta(32, 64 * GB), 16)
})

test('una imagen, un modelo 3D y un video a la vez no avisan en un equipo que los aguanta, y sí en uno justo', () => {
  const tres = { ...holgada, trabajando: ['un video', 'un modelo 3D', 'una imagen'], cuantas: 3 }
  assert.equal(avisoDeCarga(tres), undefined)
  assert.equal(avisoDeCarga(tres, 1), undefined)
  const justo = { ...tres, aguanta: 2 }
  assert.match(avisoDeCarga(justo)!, /^Sloth ya está haciendo 3 cosas a la vez \(un video, un modelo 3D y una imagen\)\. Tu PC puede saturarse/)
  assert.match(avisoDeCarga(justo, 1)!, /y con esta serían 4\. Si sigues, tu PC puede saturarse.*continuar de todos modos\.$/)
})

test('avisa antes de lanzar lo que pasaría de lo que aguanta, diciendo qué hay ya', () => {
  const llena = { ...holgada, trabajando: ['3 videos', '2 chats'], cuantas: 5 }
  assert.equal(avisoDeCarga(llena), undefined, 'Justo en lo que aguanta no se pasó.')
  assert.match(avisoDeCarga(llena, 1)!, /^Sloth ya está haciendo 5 cosas a la vez \(3 videos y 2 chats\) y con esta serían 6\./)
  assert.match(avisoDeCarga(holgada, 7)!, /^Son 7 cosas a la vez\./)
})

test('con poca memoria o el procesador al tope avisa aunque sean pocas cosas, y dice cuáles', () => {
  const dos = { ...holgada, trabajando: ['un video', 'un audio transcribiéndose'], cuantas: 2 }
  assert.match(avisoDeCarga({ ...dos, libre: 0.6 * GB })!, /^A tu computadora le queda muy poca memoria libre \(0,6 GB de 16\)\. Sloth ya está haciendo 2 cosas a la vez \(un video y un audio transcribiéndose\)\./)
  assert.match(avisoDeCarga({ ...dos, cpu: 0.97 })!, /^El procesador de tu computadora está casi al tope \(97 %\)\./)
  // Antes de lanzar algo cuenta aunque Sloth esté quieto; quieto y sin lanzar nada, no es asunto suyo.
  assert.match(avisoDeCarga({ ...holgada, libre: 0.4 * GB }, 1)!, /muy poca memoria libre/)
  assert.equal(avisoDeCarga({ ...holgada, libre: 0.4 * GB }), undefined)
  // Donde la memoria libre no se sabe (Mac), no se inventa.
  assert.equal(avisoDeCarga({ ...dos, libre: undefined }), undefined)
})

test('antes de lanzar solo se pregunta a la interfaz, y una vez: un script o quien ya dijo que sí pasan', () => {
  const llena = { ...holgada, trabajando: ['3 videos', '2 chats'], cuantas: 5 }
  assert.match(avisoAlLanzar({ 'x-sloth-avisa': '1' }, llena)!, /con esta serían 6/)
  assert.equal(avisoAlLanzar({ 'x-sloth-avisa': '1', 'x-sloth-seguir': '1' }, llena), undefined)
  assert.equal(avisoAlLanzar({}, llena), undefined, 'Un script de una skill no tiene a quién preguntar.')
  assert.equal(avisoAlLanzar({ 'x-sloth-avisa': '1' }, holgada), undefined)
})

const nucleos =(ocupado: number, quieto: number) => [{ times: { user: ocupado, nice: 0, sys: 0, irq: 0, idle: quieto } }] as ReturnType<typeof cpus>

test('el uso del procesador sale de dos lecturas', () => {
  assert.equal(usoDeCpu(nucleos(0, 0), nucleos(75, 25)), 0.75)
  assert.equal(usoDeCpu(nucleos(10, 10), nucleos(10, 10)), 0)
})

test('el vigía avisa una vez cuando la carga lleva un rato pasada, y lo retira cuando vuelve a lo normal', (t) => {
  let n = 0
  let libre = 6 * GB
  let reloj = 0
  const avisos: (string | null)[] = []
  const cuatro = [...nucleos(10, 90), ...nucleos(10, 90), ...nucleos(10, 90), ...nucleos(10, 90)]
  const vigia = vigiaDeCarga(
    [{ cuantas: () => n, una: 'un video', varias: 'videos' }, { cuantas: () => 0, una: 'una imagen', varias: 'imágenes' }],
    (a) => avisos.push(a),
    { cpus: () => cuatro, freemem: () => libre, totalmem: () => 8 * GB, plataforma: 'win32', ahora: () => reloj }
  )
  t.after(vigia.parar)
  assert.deepEqual(vigia.carga().trabajando, [])
  n = 3
  assert.deepEqual([vigia.carga().trabajando, vigia.carga().cuantas, vigia.carga().aguanta], [['3 videos'], 3, 2])
  vigia.mirar()
  assert.deepEqual(avisos, [], 'Un pico no avisa.')
  vigia.mirar()
  assert.equal(avisos.length, 1)
  assert.match(avisos[0]!, /3 cosas a la vez \(3 videos\)/)
  vigia.mirar()
  assert.equal(avisos.length, 1, 'Mientras sigue pasada no repite.')
  n = 1
  vigia.mirar()
  assert.deepEqual(avisos.at(-1), null)
  // Vuelve a pasarse enseguida: no molesta otra vez hasta pasado un rato.
  n = 2
  libre = 0.5 * GB
  vigia.mirar()
  vigia.mirar()
  assert.equal(avisos.length, 2)
  reloj += 6 * 60_000
  vigia.mirar()
  assert.equal(avisos.length, 3)
  assert.match(avisos[2]!, /muy poca memoria libre/)
})
