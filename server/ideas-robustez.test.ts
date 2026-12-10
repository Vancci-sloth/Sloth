import assert from 'node:assert/strict'
import { getEventListeners } from 'node:events'
import { test } from 'node:test'
import { comoIdeas } from './ideas/index.ts'
import { cuentaInstagram, LimiteMeta } from './ideas/instagram.ts'
import { ControlInstagram, leer } from './ideas/instagram-web.ts'
import { dormir } from './ideas/navegador-investigacion.ts'
import { Detenido } from './ideas/youtube.ts'

test('dormir no deja su aviso en la señal al despertar', async () => {
  const c = new AbortController()
  for (let i = 0; i < 30; i++) await dormir(1, c.signal)
  assert.equal(getEventListeners(c.signal, 'abort').length, 0)
  // Y sigue cortándose al detener.
  const d = dormir(60_000, c.signal)
  c.abort()
  await assert.rejects(d, Detenido)
})

/** Un `fetch` de mentira: responde según la ruta de la Graph API. */
function conFetch(responder: (url: URL) => Response) {
  const antes = globalThis.fetch
  globalThis.fetch = (async (u: string | URL) => responder(new URL(String(u)))) as typeof fetch
  return () => (globalThis.fetch = antes)
}
const cuentas = () => Response.json({ data: [{ instagram_business_account: { id: '17', username: 'yo' } }] })

test('un Reel sin timestamp no tumba la cuenta de Instagram', async () => {
  const volver = conFetch((u) =>
    u.pathname.endsWith('/me/accounts')
      ? cuentas()
      : Response.json({
          business_discovery: {
            username: 'otra',
            media: {
              data: [
                { id: '1', media_product_type: 'REELS', view_count: 100, permalink: 'https://www.instagram.com/reel/AAA/' },
                { id: '2', media_product_type: 'REELS', view_count: 50, permalink: 'https://www.instagram.com/reel/BBB/', timestamp: '2026-12-01T10:00:00+0000' }
              ]
            }
          }
        })
  )
  try {
    const c = await cuentaInstagram('otra', 'token-a', new AbortController().signal)
    assert.deepEqual(
      c.videos.map((h) => [h.video.id, h.video.fecha]),
      [
        ['AAA', undefined],
        ['BBB', '2026-12-01']
      ]
    )
  } finally {
    volver()
  }
})

test('un 429 de Meta sin JSON es el límite, no un fallo cualquiera', async () => {
  const volver = conFetch((u) => (u.pathname.endsWith('/me/accounts') ? cuentas() : new Response('Too Many Requests', { status: 429 })))
  try {
    await assert.rejects(cuentaInstagram('otra', 'token-b', new AbortController().signal), LimiteMeta)
  } finally {
    volver()
  }
})

/** Una respuesta de la página de Instagram, como la da Playwright. */
const respuesta = (status: number, cuerpo: string) => ({ status: () => status, text: async () => cuerpo, request: () => ({ postData: () => null }) }) as unknown as Parameters<typeof leer>[0]

test('la búsqueda de Instagram reconoce cuando la frenan', async () => {
  const a = await leer(respuesta(200, JSON.stringify({ message: 'Please wait a few minutes before you try again.', status: 'fail' })))
  assert.ok(a && 'aviso' in a && a.aviso instanceof ControlInstagram)
  const b = await leer(respuesta(429, '<html>Too many requests</html>'))
  assert.ok(b && 'aviso' in b && b.aviso instanceof ControlInstagram)
  // Lo que no es la búsqueda ni un aviso se sigue ignorando.
  assert.equal(await leer(respuesta(200, JSON.stringify({ data: { otra_cosa: 1 } }))), null)
  const c = await leer(respuesta(200, JSON.stringify({ data: { xdt_fbsearch__top_serp_graphql: { edges: [] } } })))
  assert.ok(c && 'serp' in c && c.cursor === '')
})

test('un ideas.json con otra forma es como si no hubiera', () => {
  assert.equal(comoIdeas([{ id: 'a' }]), null)
  assert.equal(comoIdeas({ propuestas: [] }), null)
  assert.equal(comoIdeas(null), null)
  assert.deepEqual(comoIdeas({ ideas: [{ id: 'a', titulo: 'A' }, null, { titulo: 'sin id' }] })?.ideas, [{ id: 'a', titulo: 'A' }])
})
