import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { abrirBase, buscarEn } from './radar/base.ts'
import { CADA, lasQueTocan, leerFuentes, nombreDe } from './radar/fuentes.ts'
import { docDePost, fechaDe, type Post } from './radar/post.ts'

test('una fecha en el futuro no sube al principio ni divide entre cero', () => {
  const db = abrirBase(':memory:')
  const ins = db.prepare('insert into docs (url, fuente, titulo, fecha, visto, completo, extra, texto) values (?, ?, ?, ?, ?, 0, null, ?)')
  const ahora = Date.now()
  ins.run('https://a/reciente', 'rss:A', 'OpenAI lanza GPT', ahora - 3600e3, ahora, 'OpenAI lanza GPT hoy, con un texto algo más largo')
  // A 10 días exactos, `1 + edad / 10` era 0: SQLite da NULL, y NULL va primero.
  ins.run('https://a/futuro10', 'rss:A', 'OpenAI lanza GPT', ahora + 10 * 864e5, ahora, 'OpenAI lanza GPT hoy, con un texto algo más largo')
  ins.run('https://a/futuro5', 'rss:A', 'OpenAI lanza GPT', ahora + 5 * 864e5, ahora, 'OpenAI lanza GPT hoy, con un texto algo más largo')
  ins.run('https://a/viejo', 'rss:A', 'OpenAI lanza GPT', ahora - 20 * 864e5, ahora, 'OpenAI lanza GPT hoy, con un texto algo más largo')
  const urls = buscarEn(db, 'OpenAI GPT', { n: 4 }).map((h) => h.url)
  assert.equal(urls.at(-1), 'https://a/viejo')
  assert.ok(urls.slice(0, 3).includes('https://a/reciente'))
  db.close()
})

test('fechaDe no acepta fechas de más de un día en el futuro', () => {
  const ahora = Date.parse('2026-12-09T12:00:00Z')
  assert.equal(fechaDe('2026-12-08T10:00:00Z', ahora), Date.parse('2026-12-08T10:00:00Z'))
  // Una zona horaria adelantada sigue valiendo.
  assert.equal(fechaDe('Thu, 10 Dec 2026 01:00:00 +1400', ahora), Date.parse('2026-12-09T11:00:00Z'))
  assert.equal(fechaDe('2027-03-01', ahora), null)
  assert.equal(fechaDe('no es fecha', ahora), null)
  assert.equal(fechaDe(undefined, ahora), null)
})

test('un post sin fecha o sin el texto de su cita no tumba la cuenta', () => {
  const desde = Date.now() - 30 * 864e5
  const base = { url: 'https://x.com/a/status/1', id: '1', text: 'hola', author: { screen_name: 'a', name: 'A' }, created_timestamp: Math.floor(Date.now() / 1000) } as Post
  // Antes: `new Date(NaN).toISOString()` lanzaba RangeError.
  assert.equal(docDePost({ ...base, created_timestamp: undefined as unknown as number }, 'x:@a', desde), null)
  // Antes: `p.quote.text.replace` lanzaba TypeError.
  const conCita = docDePost({ ...base, quote: { url: 'https://x.com/b/status/2', author: { screen_name: 'b', name: 'B' } } as Post }, 'x:@a', desde)
  assert.ok(conCita?.texto.includes('Cita a @b'))
  assert.equal(docDePost({ ...base, author: undefined as unknown as Post['author'] }, 'x:@a', desde), null)
  assert.equal(docDePost({ ...base, created_timestamp: 1 }, 'x:@a', desde), null)
  const bien = docDePost(base, 'x:@a', desde)
  assert.equal(bien?.titulo, 'Post de @a')
  assert.match(bien!.texto, /^@a \(A\) · \d{4}-\d\d-\d\d \d\d:\d\d UTC · 0 likes/)
})

test('una fuente recién leída no toca hasta que pasa lo suyo: sin ninguna, el radar no abre otro proceso', () => {
  const db = abrirBase(':memory:')
  const app = join(tmpdir(), 'sin-fuentes-elegidas')
  const ahora = Date.now()
  const { fuentes } = leerFuentes(app)
  assert.equal(lasQueTocan(app, db, ahora).length, fuentes.length, 'la primera vez, todas')
  const leida = db.prepare('insert into fuentes (nombre, ultima) values (?, ?)')
  for (const f of fuentes) leida.run(nombreDe(f), ahora)
  assert.deepEqual(lasQueTocan(app, db, ahora + 5 * 60_000), [])
  assert.deepEqual(lasQueTocan(app, db, ahora + CADA.hn).map((f) => f.tipo), ['hn'])
  db.close()
})
