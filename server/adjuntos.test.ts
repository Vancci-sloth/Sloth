import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { REGLA_IMAGEN, conRutas, nombreAdjunto, tipoImagen } from './agent.ts'
import { Sessions } from './sessions.ts'

test('el nombre de un adjunto queda sin espacios, comillas, paréntesis ni acentos', () => {
  assert.equal(nombreAdjunto('WhatsApp Image 2026-10-26 at 10.46.24 PM (1).jpeg'), 'WhatsApp-Image-2026-10-26-at-10.46.24-PM-1.jpeg')
  assert.equal(nombreAdjunto(`Foto de "Juan" y María's.png`), 'Foto-de-Juan-y-Maria-s.png')
  assert.equal(nombreAdjunto('Generated Audio October 27, 2026 - 8_28PM.wav'), 'Generated-Audio-October-27-2026-8_28PM.wav')
  assert.equal(nombreAdjunto('año.png'), 'ano.png')
  assert.equal(nombreAdjunto('“”'), 'archivo')
})

test('el agente recibe la ruta de cada imagen adjunta, y el hilo enseña el mensaje tal cual', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-adjuntos-'))
  const mandado: string[] = []
  const mostrado: string[] = []
  const sessions = new Sessions(dir, (_, __, events) => events.forEach((e) => e.t === 'user' && mostrado.push(e.text)), () => {}, () => {}, () => {}, () => ({
    send(text) { mandado.push(text) },
    steer(text) { mandado.push(text) },
    async interrupt() {},
    close() {}
  }))
  t.after(() => {
    sessions.closeAll()
    rmSync(dir, { recursive: true, force: true })
  })
  const meta = sessions.create({ cardId: 'sloth', cwd: dir, title: 'Prueba', model: 'codex:gpt-prueba' })
  const imagen = join(dir, '1-foto.png')
  sessions.send(meta.id, 'Ponla en el video', undefined, [imagen])
  assert.equal(mandado[0], `Ponla en el video\n\nImagen adjunta: ${imagen}\n${REGLA_IMAGEN}`)
  assert.equal(mostrado[0], 'Ponla en el video')
  sessions.send(meta.id, 'Sin imagen')
  assert.equal(mandado.at(-1), 'Sin imagen')
})

test('el tipo de una imagen sale de sus bytes, no de su extensión', () => {
  assert.equal(tipoImagen(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10])), 'image/jpeg')
  assert.equal(tipoImagen(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0])), 'image/png')
  assert.equal(tipoImagen(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')])), 'image/webp')
  assert.equal(tipoImagen(Buffer.from('GIF89a......')), 'image/gif')
  // Sin firma conocida (un .jfif sin cabeza reconocible, un archivo vacío): vale la extensión, que mira quien la usa.
  assert.equal(tipoImagen(Buffer.from('????')), undefined)
  assert.equal(tipoImagen(Buffer.alloc(0)), undefined)
})

test('las rutas de las imágenes llevan la regla: la imagen manda sobre lo guardado', () => {
  const texto = conRutas('hazme el dinosaurio', ['/adjuntos/dino.png'])
  assert.ok(texto.includes('Imagen adjunta: /adjuntos/dino.png\n(Es la referencia del usuario'))
  assert.equal(conRutas('sin imagen', []), 'sin imagen')
})
