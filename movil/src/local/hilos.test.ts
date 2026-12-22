/** Los hilos del celular en su disco, con un `expo-file-system` de mentira: qué archivo se escribe, cuándo, y que lo de antes se abre igual. */
import assert from 'node:assert/strict'
import Module from 'node:module'
import { before, beforeEach, test } from 'node:test'

const disco = new Map<string, string>()
/** Lo que se escribió, en orden. */
let escritos: string[] = []
let sinEspacio = ''

class Ruta {
  uri: string
  constructor(...partes: (string | Ruta)[]) {
    this.uri = partes.map((p) => (typeof p === 'string' ? p : p.uri)).join('/')
  }
}
class Directory extends Ruta {
  exists = true
  create() {}
  delete() {}
}
class File extends Ruta {
  get nombre() { return this.uri.split('/').pop()! }
  get exists() { return disco.has(this.nombre) }
  create() { disco.set(this.nombre, '') }
  async text() { return disco.get(this.nombre)! }
  async write(t: string) {
    if (this.nombre === sinEspacio) throw new Error('Sin espacio')
    disco.set(this.nombre, t)
    escritos.push(this.nombre)
  }
  delete() { disco.delete(this.nombre) }
}
// Expo no está instalado en la raíz: quien lo pida recibe el de mentira.
const cargar = (Module as any)._load
;(Module as any)._load = (que: string, ...resto: unknown[]) => (que === 'expo-file-system' ? { Directory, File, Paths: { document: 'documentos' } } : cargar(que, ...resto))
let hilos: typeof import('./hilos.ts')
before(async () => void (hilos = await import('./hilos.ts')))

const json = (nombre: string) => JSON.parse(disco.get(nombre)!)
const texto = (delta: string) => ({ t: 'text' as const, id: 'a', delta })
const mensaje = (content: string) => ({ role: 'user' as const, content })
beforeEach(() => {
  escritos = []
  sinEspacio = ''
})

test('mientras el agente escribe solo se guardan los eventos; la conversación, cuando le llega un mensaje', async () => {
  await hilos.crearHilo({ id: 'nuevo', cardId: 'x', title: 'Uno', model: 'm' })
  await hilos.agregarMensajes('nuevo', mensaje('una foto enorme'))
  await hilos.guardarYa('nuevo')
  assert.deepEqual(json('nuevo.mensajes.json'), [mensaje('una foto enorme')])
  assert.deepEqual(json('nuevo.json'), { events: [] })

  escritos = []
  await hilos.agregar('nuevo', texto('Ho'))
  await hilos.guardarYa('nuevo')
  await hilos.agregar('nuevo', texto('la'))
  await hilos.guardarYa('nuevo')
  assert.deepEqual(escritos, ['nuevo.json', 'nuevo.json'])
  assert.deepEqual(json('nuevo.json').events, [texto('Ho'), texto('la')])

  await hilos.agregarMensajes('nuevo', mensaje('otro'))
  await hilos.guardarYa('nuevo')
  assert.equal(json('nuevo.mensajes.json').length, 2)

  await hilos.borrarHilo('nuevo')
  assert.deepEqual([...disco.keys()], ['indice.json'])
})

test('un hilo guardado como antes se abre igual, y su conversación pasa a su archivo antes de salir del viejo', async () => {
  const antes = JSON.stringify({ events: [texto('Hola')], messages: [mensaje('hazme un video')] })
  disco.set('viejo.json', antes)
  assert.deepEqual(await hilos.eventosDe('viejo'), [texto('Hola')])
  assert.deepEqual(await hilos.mensajesDe('viejo'), [mensaje('hazme un video')])
  assert.deepEqual(escritos, [], 'abrirlo no escribe nada')

  // Si la conversación no se pudo pasar a su archivo, el viejo se queda como estaba.
  sinEspacio = 'viejo.mensajes.json'
  await assert.rejects(hilos.guardarYa('viejo'))
  assert.equal(disco.get('viejo.json'), antes)

  sinEspacio = ''
  await hilos.guardarYa('viejo')
  assert.deepEqual(escritos, ['viejo.mensajes.json', 'viejo.json'])
  assert.deepEqual(json('viejo.mensajes.json'), [mensaje('hazme un video')])
  assert.deepEqual(json('viejo.json'), { events: [texto('Hola')] })
})

test('un archivo a medio escribir no tira el otro', async () => {
  disco.set('roto.json', JSON.stringify({ events: [texto('Hola')], messages: [mensaje('de antes')] }))
  disco.set('roto.mensajes.json', '[{"role":')
  assert.deepEqual(await hilos.mensajesDe('roto'), [mensaje('de antes')])

  disco.set('medio.json', '{"events":[')
  disco.set('medio.mensajes.json', JSON.stringify([mensaje('sigue aquí')]))
  assert.deepEqual(await hilos.eventosDe('medio'), [])
  assert.deepEqual(await hilos.mensajesDe('medio'), [mensaje('sigue aquí')])
})

test('dos que abren un hilo a la vez comparten lo que se le añade', async () => {
  disco.set('doble.json', JSON.stringify({ events: [], messages: [] }))
  await Promise.all([hilos.agregar('doble', texto('uno')), hilos.agregarMensajes('doble', mensaje('dos'))])
  assert.equal((await hilos.eventosDe('doble')).length, 1)
  assert.equal((await hilos.mensajesDe('doble')).length, 1)
  await hilos.guardarYa('doble')
})
