import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PROVEEDORES_UGC, type ProveedorUgc } from '../shared/ugc.ts'
import { descubrir } from './ugc-oauth.ts'

/**
 * Lo que de verdad protege este flujo: que Sloth solo entre con la cuenta donde el proveedor diga que la cuenta
 * abre SU API. Si lo que protege es otra cosa (su servidor MCP, como pasa en Akool, Creatify, HeyGen o Runway), el
 * token no serviría para generar y hay que quedarse con la llave.
 */

/** Un proveedor de mentira, para no depender de los de verdad. Cada prueba con el suyo: los metadatos se recuerdan por id. */
const falso = (id: string, oauth: string): ProveedorUgc => ({
  id, nombre: 'Prueba', tipo: 'avatares', para: '', url: 'https://x.test/', docs: 'https://x.test/', capacidades: ['avatar'], oauth
})

/** Contesta a los dos `/.well-known` sin salir a internet. */
function conMetadatos(t: { after(f: () => void): void }, recurso: unknown, servidor: unknown) {
  const original = globalThis.fetch
  globalThis.fetch = (async (url: string) => {
    if (String(url).includes('/.well-known/oauth-protected-resource')) return Response.json(recurso)
    if (String(url).includes('/.well-known/oauth-authorization-server')) return Response.json(servidor)
    return new Response('no', { status: 404 })
  }) as typeof fetch
  t.after(() => { globalThis.fetch = original })
}

const SERVIDOR = {
  issuer: 'https://auth.ejemplo.test',
  authorization_endpoint: 'https://auth.ejemplo.test/oauth2/authorize',
  token_endpoint: 'https://auth.ejemplo.test/oauth2/token',
  registration_endpoint: 'https://auth.ejemplo.test/oauth2/register',
  code_challenge_methods_supported: ['S256']
}

test('entra solo si el proveedor dice que la cuenta abre su propia API', async (t) => {
  // Lo que protege es su MCP, no la API que Sloth usa: no se entra.
  conMetadatos(t, { resource: 'https://mcp.ejemplo.test', authorization_servers: ['https://auth.ejemplo.test'] }, SERVIDOR)
  await assert.rejects(() => descubrir(falso('solo-mcp', 'https://api.ejemplo.test')), /no se pueda abrir con tu cuenta|otra cosa, no su API/)
})

test('con los metadatos en regla, saca sus extremos', async (t) => {
  conMetadatos(t, { resource: 'https://api.ejemplo.test', authorization_servers: ['https://auth.ejemplo.test'] }, SERVIDOR)
  const s = await descubrir(falso('en-regla', 'https://api.ejemplo.test'))
  assert.equal(s.authorization_endpoint, SERVIDOR.authorization_endpoint)
  assert.equal(s.token_endpoint, SERVIDOR.token_endpoint)
})

test('sin PKCE no se entra, aunque todo lo demás esté', async (t) => {
  conMetadatos(t, { resource: 'https://api.otra.test', authorization_servers: ['https://auth.otra.test'] }, { ...SERVIDOR, issuer: 'https://auth.otra.test', code_challenge_methods_supported: ['plain'] })
  await assert.rejects(() => descubrir(falso('sin-pkce', 'https://api.otra.test')), /PKCE/)
})

test('el campo oauth de cada proveedor es la dirección de su API', () => {
  for (const p of PROVEEDORES_UGC) {
    if (!p.oauth) continue
    assert.match(p.oauth, /^https:\/\/[^/]+$/, `El oauth de ${p.id} tiene que ser solo el origen de su API, sin ruta.`)
  }
})
