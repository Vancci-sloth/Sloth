import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Publicacion, RedId } from '../shared/types.ts'
import { huella } from './disco.ts'
import { marcasDeVideos } from './redes/index.ts'

test('cada video lleva sus publicaciones por su contenido, y se sabe cuál ya salió y cuál es otra versión', () => {
  const d = mkdtempSync(join(tmpdir(), 'marcas-'))
  try {
    const video = (n: string, texto = n) => (writeFileSync(join(d, n), texto), join(d, n))
    const [a, copia, rehecho, nuevo, descartado] = [video('a.mp4'), video('copia.mp4', 'a.mp4'), video('rehecho.mp4'), video('nuevo.mp4'), video('descartado.mp4')]
    const p = (red: RedId, ruta: string, estado: Publicacion['estado'], h = huella(ruta)) => ({ red, ruta, huella: h, estado }) as Publicacion
    const todas = [p('instagram', a, 'publicado'), p('tiktok', a, 'programado'), p('tiktok', rehecho, 'programado', 'otra'), p('tiktok', descartado, 'descartado', 'otra'), p('tiktok', a, 'error')]
    const redes: RedId[] = ['tiktok', 'instagram', 'youtube']
    const rutas = [a, copia, rehecho, nuevo, descartado, join(d, 'no-esta.mp4')]
    const m = marcasDeVideos(rutas, todas, redes, ['tiktok', 'instagram'])
    // En el orden de las redes, y de cada red la primera. La copia es el mismo video.
    assert.deepEqual(m.publicaciones, { [a]: [todas[1], todas[0]], [copia]: [todas[1], todas[0]] })
    assert.deepEqual(m.otraVersion, [rehecho])
    assert.deepEqual(m.programados, [], 'con un error de por medio, su archivo aún hace falta')
    const sinError = todas.slice(0, -1)
    assert.deepEqual(marcasDeVideos(rutas, sinError, redes, ['tiktok', 'instagram']).programados, [a, copia])
    assert.deepEqual(marcasDeVideos(rutas, sinError, redes, redes).programados, [])
    assert.deepEqual(marcasDeVideos(rutas, sinError, redes, []).programados, [])
  } finally {
    rmSync(d, { recursive: true, force: true })
  }
})
