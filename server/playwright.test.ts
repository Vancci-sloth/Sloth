import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { WebSocketServer } from 'ws'
import { conectarCDP } from './playwright.ts'

test('conectarCDP reintenta con noDefaults si el navegador rechaza Browser.setDownloadBehavior', async (t) => {
  let conexiones = 0
  let rechazosDescarga = 0
  const http = createServer((req, res) => {
    if (req.url?.startsWith('/json/version')) {
      const { port } = http.address() as AddressInfo
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/browser/test` }))
    }
    res.writeHead(404)
    res.end()
  })
  const wss = new WebSocketServer({ server: http })
  wss.on('connection', (ws) => {
    conexiones++
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw)) as { id: number; method: string }
      const responder = (cuerpo: Record<string, unknown>) => ws.send(JSON.stringify({ id: msg.id, ...cuerpo }))
      if (msg.method === 'Browser.getVersion')
        return responder({ result: { protocolVersion: '1.3', product: 'Chrome/140.0.0.0', revision: '1', userAgent: 'Mozilla/5.0 Chrome/140.0.0.0', jsVersion: '14' } })
      if (msg.method === 'Target.setAutoAttach') return responder({ result: {} })
      if (msg.method === 'Target.getTargetInfo')
        return responder({ result: { targetInfo: { targetId: 'browser', type: 'browser', title: '', url: '', attached: true, canAccessOpener: false } } })
      if (msg.method === 'Browser.setDownloadBehavior') {
        rechazosDescarga++
        return responder({ error: { code: -32000, message: 'Browser context management is not supported.' } })
      }
      responder({ result: {} })
    })
  })
  await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok))
  t.after(async () => {
    wss.close()
    await new Promise<void>((ok) => http.close(() => ok()))
  })

  const { port } = http.address() as AddressInfo
  const browser = await conectarCDP(`http://127.0.0.1:${port}`)
  try {
    assert.equal(browser.isConnected(), true)
    // Primer intento falla con Browser.setDownloadBehavior; el segundo conecta con noDefaults sin enviarlo.
    assert.equal(rechazosDescarga, 1)
    assert.equal(conexiones, 2)
  } finally {
    await browser.close().catch(() => {})
  }
})
