import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

// `agentes.ts` lee sus piezas al importarse: que no mire las de esta computadora.
process.env.APPDATA = mkdtempSync(join(tmpdir(), 'sloth-muse-'))
const { avisoReintento, finDeCompactar, sesionMuse, usoDeMuse } = await import('./muse.ts')

test('Muse Code está conectada solo si su auth.json tiene la credencial, y dice el correo', () => {
  // Así lo deja `muse logout` (y así estaba cuando Opciones decía «Cuenta conectada» por la lista de modelos).
  assert.deepEqual(sesionMuse({ schema_version: 1, providers: {} }, false), { conectada: false })
  assert.deepEqual(sesionMuse(null, false), { conectada: false })
  assert.deepEqual(sesionMuse({ schema_version: 1, providers: { meta: { api_key: 'x', user_email: 'yo@ejemplo.com', user_full_name: 'Yo' } } }, false), {
    conectada: true,
    quien: 'yo@ejemplo.com'
  })
  assert.deepEqual(sesionMuse({ providers: { meta: { api_key: 'x', user_full_name: 'Yo' } } }, false), { conectada: true, quien: 'Yo' })
})

test('Un META_API_KEY en las variables cuenta como conectada aunque no haya cuenta', () => {
  assert.deepEqual(sesionMuse({ providers: {} }, true), { conectada: true, quien: 'META_API_KEY de tus variables' })
})

test('Muse: el reintento de la petición al modelo también se avisa, con su causa', () => {
  assert.equal(avisoReintento({ attempt: 1, maxAttempts: 2, reason: 'no first model event' }), 'Muse no pudo hablar con el modelo; lo intenta otra vez (1 de 2).')
  assert.equal(avisoReintento({ attempt: 2, maxAttempts: 10, errorKind: 'server', httpStatus: 504 }), 'El modelo de Muse falló (HTTP 504); lo intenta otra vez (2 de 10).')
  assert.equal(avisoReintento({ attempt: 1, maxAttempts: 10, httpStatus: 429 }), 'El modelo de Muse llegó a su límite por ahora; lo intenta otra vez (1 de 10).')
  assert.equal(avisoReintento({ attempt: 1, maxAttempts: 10, httpStatus: 503 }), 'El modelo de Muse está saturado; lo intenta otra vez (1 de 10).')
  // Los Muse de antes decían el intento con otro nombre; sin él, no se inventa.
  assert.equal(avisoReintento({ nextAttempt: 3, maxAttempts: 5 }), 'Muse no pudo hablar con el modelo; lo intenta otra vez (3 de 5).')
  assert.equal(avisoReintento({}), 'Muse no pudo hablar con el modelo; lo intenta otra vez.')
})

test('Muse: «Compactar» acaba con su elemento de compactación, sin esperar el fin del turno', () => {
  assert.equal(finDeCompactar({ kind: 'compaction', status: 'inProgress' }), undefined)
  assert.equal(finDeCompactar({ kind: 'toolCall', status: 'completed' }), undefined)
  assert.deepEqual(finDeCompactar({ kind: 'compaction', status: 'completed' }), { ok: true })
  assert.deepEqual(finDeCompactar({ kind: 'compaction', status: 'completed', outcome: 'compacted' }), { ok: true })
  assert.deepEqual(finDeCompactar({ kind: 'compaction', status: 'failed', failureReason: 'sin contexto' }), { ok: false, error: 'sin contexto' })
  assert.deepEqual(finDeCompactar({ kind: 'compaction', status: 'cancelled' }), { ok: false, error: 'lo detuviste' })
  assert.equal(finDeCompactar({ kind: 'compaction', status: 'completed', outcome: 'skipped' })?.ok, false)
})

test('Muse: el aviso de uso del plan da la sesión y la semana, con su duración para el ritmo', () => {
  const aviso = { observedAtMs: 1797000000000, tier: 'Pro', window: { usedPercent: 42.5, windowDurationMins: 300, resetsAtMs: 1797010800000 }, weekly: { usedPercent: 130, resetsAtMs: 1797500000000 } }
  assert.deepEqual(usoDeMuse(aviso), {
    ventanas: [
      { nombre: 'Sesión de 5 horas', uso: 42.5, reinicia: new Date(1797010800000).toISOString(), dura: 300 },
      { nombre: 'Semana', uso: 100, reinicia: new Date(1797500000000).toISOString(), dura: 10080 }
    ]
  })
  // Otra duración se llama solo «Sesión»; sin fecha válida, sin fecha.
  assert.deepEqual(usoDeMuse({ window: { usedPercent: 5, windowDurationMins: 180, resetsAtMs: 0 } }), { ventanas: [{ nombre: 'Sesión', uso: 5, reinicia: undefined, dura: 180 }] })
  // Un aviso con otra forma no borra lo que ya se sabía.
  assert.equal(usoDeMuse({ usedPercent: 10 }), undefined)
  assert.equal(usoDeMuse(undefined), undefined)
})
