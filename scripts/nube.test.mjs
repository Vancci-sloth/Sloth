// La lista de publicaciones de la nube de Instagram (`nube/src/index.ts`), con un R2 de mentira: sale de los metadatos, sin
// abrir cada registro, y los de una nube de antes se siguen leyendo. Va aquí porque `npm test` no mira en `nube/`.
//   node --import tsx --test scripts/nube.test.mjs
import assert from 'node:assert/strict'
import { timingSafeEqual } from 'node:crypto'
import test from 'node:test'
import nube from '../nube/src/index.ts'

// La trae el Worker; Node, en otro sitio.
crypto.subtle.timingSafeEqual ??= (a, b) => timingSafeEqual(Buffer.from(a), Buffer.from(b))

const REF = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`

function montar() {
  const archivos = new Map()
  const abiertos = []
  const objeto = (key, a) => ({ key, size: a.datos.length, uploaded: new Date(), customMetadata: a.customMetadata })
  const VIDEOS = {
    async put(key, datos, o = {}) {
      // Como R2: los metadatos viajan en cabeceras, sin acentos ni emojis, y tienen tope.
      const metadatos = Object.values(o.customMetadata ?? {}).join('')
      assert.match(metadatos, /^[\x20-\x7e]*$/)
      assert.ok(metadatos.length < 2000)
      archivos.set(key, { datos, customMetadata: o.customMetadata })
    },
    async get(key) {
      abiertos.push(key)
      const a = archivos.get(key)
      return a ? { ...objeto(key, a), json: async () => JSON.parse(a.datos) } : null
    },
    head: async (key) => (archivos.has(key) ? objeto(key, archivos.get(key)) : null),
    delete: async (keys) => [keys].flat().forEach((k) => archivos.delete(k)),
    // De dos en dos, para que la lista siga el cursor; los metadatos, solo si se piden.
    async list({ prefix, cursor, include }) {
      const llaves = [...archivos.keys()].filter((k) => k.startsWith(prefix)).sort()
      const desde = Number(cursor ?? 0)
      const objects = llaves.slice(desde, desde + 2).map((k) => ({ ...objeto(k, archivos.get(k)), customMetadata: include?.includes('customMetadata') ? archivos.get(k).customMetadata : undefined }))
      return desde + 2 < llaves.length ? { objects, truncated: true, cursor: String(desde + 2) } : { objects, truncated: false }
    }
  }
  const env = { VIDEOS, SECRETO: 'secreto', ORIGEN: 'https://nube.x' }
  const pedir = async (ruta, init = {}) => {
    const r = await nube.fetch(new Request(`https://nube.x${ruta}`, { ...init, headers: { authorization: 'Bearer secreto' } }), env)
    return { status: r.status, json: await r.json() }
  }
  const programar = (ref, caption, cuando) => {
    archivos.set(`videos/${ref}.mp4`, { datos: 'video' })
    return pedir(`/publicaciones/${ref}`, { method: 'PUT', body: JSON.stringify({ caption, cuando }) })
  }
  const lista = async () => {
    abiertos.length = 0
    return (await pedir('/publicaciones')).json.sort((a, b) => a.ref.localeCompare(b.ref))
  }
  return { archivos, abiertos, env, pedir, programar, lista }
}

test('la lista sale de los metadatos: no abre lo programado, con su texto entero de acentos y emojis', async () => {
  const n = montar()
  const cuando = Date.now() + 3600_000
  const largo = `Así nació el «meme» 🐕 ${'ñ😀'.repeat(100)}`
  assert.equal((await n.programar(REF(1), largo, cuando)).status, 200)
  // Un emoji partido a la mitad no impide guardarlo.
  assert.equal((await n.programar(REF(2), 'roto \ud83d aquí', cuando)).status, 200)
  for (const i of [3, 4, 5]) await n.programar(REF(i), `Video ${i}`, cuando + i)
  const items = await n.lista()
  assert.deepEqual(n.abiertos, [])
  assert.deepEqual(items[0], { ref: REF(1), caption: [...largo].slice(0, 80).join(''), cuando, estado: 'espera' })
  assert.deepEqual(items.map((i) => [i.ref, i.estado, i.cuando]), [1, 2, 3, 4, 5].map((i) => [REF(i), 'espera', i > 2 ? cuando + i : cuando]))
  // Lo que se guarda sigue entero: es lo que se publica.
  assert.equal(JSON.parse(n.archivos.get(`cola/${REF(1)}.json`).datos).caption, largo)
})

test('lo que falló dice por qué, y lo de una nube de antes se sigue leyendo entero', async () => {
  const n = montar()
  const cuando = Date.now() - 86400_000
  const viejo = (donde, item) => n.archivos.set(`${donde}/${item.ref}.json`, { datos: JSON.stringify(item), customMetadata: { cuando: String(item.cuando), estado: item.estado } })
  viejo('hechas', { ref: REF(1), caption: 'Ya salió', cuando, estado: 'publicado', media: '99' })
  viejo('cola', { ref: REF(2), caption: 'Falló después de salir', cuando, estado: 'error', media: '98', error: 'No se borró' })
  // Uno sin metadatos siquiera.
  n.archivos.set(`cola/${REF(3)}.json`, { datos: JSON.stringify({ ref: REF(3), caption: 'Pelón', cuando, estado: 'espera' }) })
  await n.programar(REF(4), 'Nuevo', cuando + 172800_000)
  // Y uno nuevo que falla en el cron: sin token no se puede publicar.
  await n.programar(REF(5), 'Le toca', Date.now())
  n.archivos.delete(`cola/${REF(3)}.json`)
  await nube.scheduled({}, n.env)
  n.archivos.set(`cola/${REF(3)}.json`, { datos: JSON.stringify({ ref: REF(3), caption: 'Pelón', cuando, estado: 'espera' }) })
  const items = await n.lista()
  assert.deepEqual(items.map((i) => [i.caption, i.estado, i.media]), [
    ['Ya salió', 'publicado', '99'],
    ['Falló después de salir', 'error', '98'],
    ['Pelón', 'espera', undefined],
    ['Nuevo', 'espera', undefined],
    ['Le toca', 'error', undefined]
  ])
  assert.match(items[4].error, /Falta el token de Instagram/)
  assert.equal(n.abiertos.some((k) => k.includes(REF(4))), false)
})
