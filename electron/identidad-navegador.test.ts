import assert from 'node:assert/strict'
import test from 'node:test'
import { agenteChrome, cabecerasConMarcas, conMarcas, marcasChrome } from './identidad-navegador.ts'

test('el User-Agent es el de Chrome reducido: sin la app, sin Electron y solo la versión mayor', () => {
  const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) sloth-2/0.5.4 Chrome/156.0.8078.129 Electron/45.7.0 Safari/537.36'
  assert.equal(agenteChrome(windows, '156.0.8078.129'), 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36')
  const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Sloth/0.5.4 Chrome/156.0.8078.129 Electron/45.7.0 Safari/537.36'
  assert.equal(agenteChrome(mac, '156.0.8078.129'), 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36')
  // Ya reducido, queda igual: la segunda vez no cambia nada.
  assert.equal(agenteChrome(agenteChrome(windows, '156.0.8078.129'), '156.0.8078.129'), agenteChrome(windows, '156.0.8078.129'))
  // Uno que no es de Chromium no se toca.
  assert.equal(agenteChrome('Prueba', '156'), 'Prueba')
})

test('las marcas son las que manda el motor en sus fetch: Chromium y el relleno, en el orden de esa versión', () => {
  assert.deepEqual(marcasChrome('156.0.8078.129', 'win32'), { 'sec-ch-ua': '"Not:A-Brand";v="8", "Chromium";v="156"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"Windows"' })
  assert.deepEqual(marcasChrome('157.0.0.0', 'darwin'), { 'sec-ch-ua': '"Chromium";v="157", "Not-A.Brand";v="99"', 'sec-ch-ua-mobile': '?0', 'sec-ch-ua-platform': '"macOS"' })
  assert.equal(marcasChrome('158.0.0.0', 'linux')['sec-ch-ua-platform'], '"Linux"')
})

test('las marcas van solo al abrir una página o un marco, por https o en esta computadora, y si no las trae ya', () => {
  const marcas = marcasChrome('156', 'win32')
  const pedir = (url: string, resourceType: string, requestHeaders: Record<string, string> = { Accept: '*/*' }) => cabecerasConMarcas({ url, resourceType, requestHeaders }, marcas)
  assert.deepEqual(pedir('https://ejemplo.com/', 'mainFrame'), { Accept: '*/*', ...marcas })
  assert.deepEqual(pedir('http://localhost:5173/', 'subFrame'), { Accept: '*/*', ...marcas })
  assert.equal(pedir('https://ejemplo.com/a.js', 'script'), null)
  assert.equal(pedir('http://ejemplo.com/', 'mainFrame'), null)
  assert.equal(pedir('https://ejemplo.com/', 'mainFrame', { 'Sec-CH-UA': '"x"' }), null)
  assert.equal(conMarcas('http://127.0.0.1:4848/'), true)
  assert.equal(conMarcas('no es una dirección'), false)
})
