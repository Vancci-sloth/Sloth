import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Card } from '../shared/types.ts'
import { mismaPortada, pendientes, type UsoEstilo, usosDeEstilos } from './estilos-usos.ts'

const card = (id: string, publicacion?: string): Card =>
  ({ id, title: id, description: '', icon: 'video', etapas: [{ nombre: 'Video', listo: '*.mp4' }], ...(publicacion ? { origen: { publicacion, sloth: '0.4.0' } } : {}) }) as unknown as Card

test('solo se avisan los videos de estilos de la comunidad, una vez cada archivo', () => {
  const videos = (c: Card) => (c.id === 'tuyo' ? ['a.mp4'] : ['x.mp4', 'y.mp4', 'copia-de-x.mp4']).map((archivo) => ({ ruta: archivo, archivo }))
  // La copia de un video tiene su misma huella.
  const huellas: Record<string, string> = { 'a.mp4': 'aaaa', 'x.mp4': 'xxxx', 'copia-de-x.mp4': 'xxxx', 'y.mp4': 'yyyy' }
  const enviados = new Set(['pub1:yyyy'])
  const lista = pendientes([card('tuyo'), card('de-ana', 'pub1')], videos, enviados, (r) => huellas[r])
  assert.deepEqual(lista.map(({ grupo: _, ...u }) => u), [{ publicacion: 'pub1', tipo: 'video', huella: 'xxxx', llave: 'pub1:xxxx', ruta: 'x.mp4' }])
})

test('un video sin huella (se borró a medio camino) no se avisa', () => {
  assert.deepEqual(pendientes([card('de-ana', 'pub1')], () => [{ ruta: 'ido.mp4', archivo: 'ido.mp4' }], new Set(), () => ''), [])
})

/** Una portada de rayas: `mueve` le cambia tanto el brillo a cada punto. */
const rayas = (ancho: number, mueve = 0) => Buffer.from(Array.from({ length: 1024 }, (_, i) => (Math.floor(i / ancho) % 2 ? 200 : 50) + mueve))

test('la misma portada, aunque cambie un poco al comprimirse; una lisa no dice de qué video es', () => {
  assert.equal(mismaPortada(rayas(4), rayas(4, 2)), true)
  assert.equal(mismaPortada(rayas(4), rayas(4, 5)), false)
  assert.equal(mismaPortada(rayas(4), rayas(8)), false)
  assert.equal(mismaPortada(Buffer.alloc(1024), Buffer.alloc(1024)), false)
  assert.equal(mismaPortada(Buffer.alloc(0), Buffer.alloc(0)), false)
})

test('un video rehecho en su carpeta no se avisa otra vez; en otra carpeta, con otra portada o si el de antes no contó, sí', async () => {
  const app = mkdtempSync(join(tmpdir(), 'estilos-usos-'))
  try {
    mkdirSync(join(app, 'data'))
    const portadas: Record<string, Buffer> = {}
    const lista: { ruta: string; archivo: string }[] = []
    const video = (carpeta: string, archivo: string, portada: Buffer) => {
      const ruta = join(app, carpeta, archivo)
      mkdirSync(join(app, carpeta), { recursive: true })
      writeFileSync(ruta, `${carpeta}/${archivo}`.padEnd(4096, archivo))
      portadas[ruta] = portada
      lista.push({ ruta, archivo })
    }
    const mandados: string[] = []
    const subidas: string[] = []
    let cuenta = true
    const nuevo = () =>
      usosDeEstilos(app, {
        cards: () => [card('de-ana', 'pub1')],
        videos: () => lista,
        prueba: async (r) => (subidas.push(r), r),
        portada: async (r) => portadas[r],
        enviar: async (usos: UsoEstilo[]) => (mandados.push(...usos.map((u) => u.prueba!.slice(app.length + 1).replaceAll('\\', '/'))), cuenta ? usos.length : 0)
      })
    video('uno', 'v1.mp4', rayas(4))
    video('uno', 'v2.mp4', rayas(4, 1))
    video('uno', 'otro.mp4', rayas(8))
    video('dos', 'v1.mp4', rayas(4))
    await nuevo().revisar()
    assert.deepEqual(mandados, ['uno/v1.mp4', 'uno/otro.mp4', 'dos/v1.mp4'])
    // Otro día, con Sloth recién abierta: se acuerda. Del rehecho tampoco sube su portada.
    video('uno', 'v3.mp4', rayas(4, 2))
    await nuevo().revisar()
    assert.equal(mandados.length, 3)
    assert.equal(subidas.length, 3)
    // El de una cuenta que aún no suma no contó: rehecho, sí se avisa.
    cuenta = false
    video('tres', 'v1.mp4', rayas(16))
    await nuevo().revisar()
    cuenta = true
    video('tres', 'v2.mp4', rayas(16))
    await nuevo().revisar()
    assert.deepEqual(mandados.slice(3), ['tres/v1.mp4', 'tres/v2.mp4'])
  } finally {
    rmSync(app, { recursive: true, force: true })
  }
})
