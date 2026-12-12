import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizarDireccion, sinAppImage } from './acceso.ts'

test('en Linux, lo que lanza Sloth no hereda el entorno del AppImage, salvo su Node en el PATH', () => {
  const montaje = '/tmp/.mount_SlothAb12'
  const node = `${montaje}/resources/node/bin/node`
  const env = {
    APPIMAGE: '/home/ana/Sloth.AppImage',
    APPDIR: `${montaje}/`,
    ARGV0: 'Sloth.AppImage',
    OWD: '/home/ana',
    PATH: `${montaje}/resources/node/bin:/home/ana/.local/share/sloth/node_modules/.bin:${montaje}:${montaje}/usr/sbin:/usr/bin`,
    LD_LIBRARY_PATH: `${montaje}/usr/lib`,
    XDG_DATA_DIRS: `${montaje}/usr/share/:/usr/share/`,
    GSETTINGS_SCHEMA_DIR: `${montaje}/usr/share/glib-2.0/schemas:`,
    HOME: '/home/ana'
  }
  assert.deepEqual(sinAppImage(env, node), {
    PATH: `${montaje}/resources/node/bin:/home/ana/.local/share/sloth/node_modules/.bin:/usr/bin`,
    XDG_DATA_DIRS: '/usr/share/',
    HOME: '/home/ana'
  })
  // Sin AppImage (Windows, Mac, la copia donde se programa) no se toca nada.
  const fuera = { PATH: '/usr/bin', LD_LIBRARY_PATH: '/opt/lib' }
  assert.equal(sinAppImage(fuera, '/usr/bin/node'), fuera)
})

test('la dirección de Claude queda como la espera Claude Code', () => {
  assert.equal(normalizarDireccion('https://api.bedrock.com.do/v1/'), 'https://api.bedrock.com.do')
  assert.equal(normalizarDireccion(' api.proxy.com/anthropic '), 'https://api.proxy.com/anthropic')
  assert.equal(normalizarDireccion('http://localhost:8080'), 'http://localhost:8080')
})

test('vacía o la de Anthropic es la de siempre', () => {
  assert.equal(normalizarDireccion(''), undefined)
  assert.equal(normalizarDireccion(undefined), undefined)
  assert.equal(normalizarDireccion('https://api.anthropic.com/v1'), undefined)
})

test('una dirección que no es web no se guarda', () => {
  assert.throws(() => normalizarDireccion('ftp://proxy.com'), /https/)
  assert.throws(() => normalizarDireccion('https://api proxy.com'), /no es válida/)
})
