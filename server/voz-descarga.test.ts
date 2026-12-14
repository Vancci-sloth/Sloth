import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { Download } from 'playwright-core'
import { wavDePcm } from '../shared/voz.ts'
import { bajarWav } from './voz/index.ts'

/** Un WAV PCM válido de 24 kHz mono con ~1 s de silencio. */
const wavValido = () => wavDePcm([new Uint8Array(24_000 * 2)], 24_000)

function paginaFalsa() {
  const emisor = new EventEmitter()
  const movimientos: [number, number][] = []
  return {
    emisor,
    movimientos,
    page: {
      mouse: { move: async (x: number, y: number) => void movimientos.push([x, y]) },
      on: (ev: string, fn: (...a: unknown[]) => void) => emisor.on(ev, fn),
      off: (ev: string, fn: (...a: unknown[]) => void) => emisor.off(ev, fn)
    } as unknown as Parameters<typeof bajarWav>[0]
  }
}

function descargaFalsa(bytes: Uint8Array | null, fallo: string | null = null) {
  let cancelada = false
  return {
    cancelada: () => cancelada,
    download: {
      saveAs: async (ruta: string) => {
        if (bytes) writeFileSync(ruta, bytes)
      },
      failure: async () => fallo,
      cancel: async () => {
        cancelada = true
      }
    } as unknown as Download
  }
}

test('bajarWav recibe el WAV por evento download de Playwright (Edge 159 con blob:null)', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-voz-dl-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const { page, emisor } = paginaFalsa()
  let clics = 0
  const boton = {
    click: async () => {
      clics++
      const { download } = descargaFalsa(wavValido())
      emisor.emit('download', download)
    }
  }
  const r = await bajarWav(page, boton, dir, () => null, 5)
  assert.equal(clics, 1)
  assert.equal(r.ruta, join(dir, 'playwright.wav'))
  assert.equal(r.segundos, 1)
  assert.equal(emisor.listenerCount('download'), 0)
})

test('bajarWav reintenta si el primer clic no dispara descarga y baja en el segundo', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-voz-dl-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const { page, emisor } = paginaFalsa()
  let clics = 0
  const boton = {
    click: async () => {
      clics++
      if (clics === 2) emisor.emit('download', descargaFalsa(wavValido()).download)
    }
  }
  const r = await bajarWav(page, boton, dir, () => null, 2)
  assert.equal(clics, 2)
  assert.equal(r.segundos, 1)
})

test('bajarWav sigue aceptando un WAV guardado directo en disco por Electron (will-download)', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-voz-dl-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const { page } = paginaFalsa()
  const ruta = join(dir, 'electron.wav')
  let clics = 0
  let listo = false
  const boton = {
    click: async () => {
      clics++
      writeFileSync(ruta, wavValido())
      listo = true
    }
  }
  const r = await bajarWav(page, boton, dir, () => (listo ? { ruta, segundos: 1 } : null), 2)
  assert.equal(clics, 1)
  assert.equal(r.ruta, ruta)
  assert.equal(r.segundos, 1)
})

test('bajarWav informa el motivo si la descarga de Playwright falla', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-voz-dl-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const { page, emisor } = paginaFalsa()
  const boton = {
    click: async () => {
      emisor.emit('download', descargaFalsa(null, 'canceled').download)
    }
  }
  await assert.rejects(() => bajarWav(page, boton, dir, () => null, 1), /El WAV de AI Studio no bajó \(canceled\)\./)
  assert.equal(emisor.listenerCount('download'), 0)
})
