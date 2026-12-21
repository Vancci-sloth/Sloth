import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import test from 'node:test'
import { MODELO3D_CARD } from '../shared/modelos3d.ts'
import type { SessionMeta } from '../shared/types.ts'
import { baseDe, idDe, mensajeNuevo, modelos3dAcciones } from './modelos3d-acciones.ts'

test('el id sale del nombre, sin acentos ni signos', () => {
  assert.equal(idDe('Caja Fuerte Mágica!'), 'caja-fuerte-magica')
  assert.equal(idDe('¡¡'), 'modelo')
})

test('el primer mensaje lleva lo pedido y apunta a la skill', () => {
  const m = mensajeNuevo('  Una caja fuerte que se abre ', true)
  assert.match(m, /skill modelos-3d/)
  assert.match(m, /imagen que te mando/)
  // Con imagen manda al método escrito y a la revisión medida contra la foto.
  assert.match(m, /IMAGEN\.md/)
  assert.match(m, /--referencia/)
  assert.match(m, /\n\nUna caja fuerte que se abre$/)
  assert.doesNotMatch(mensajeNuevo('x', false), /imagen|IMAGEN/)
})

test('la carpeta de un pedido se llama como la cosa, sin las palabras de pedir', () => {
  assert.equal(baseDe('Créame este dinosaurio'), 'dinosaurio')
  assert.equal(baseDe('Hazme un modelo 3D de una caja fuerte con rueda dorada y patas'), 'caja-fuerte-con-rueda')
  assert.equal(baseDe('Caja fuerte con rueda'), 'caja-fuerte-con-rueda')
  // Si todo son palabras de pedir, se queda con ellas; sin letras, con «modelo».
  assert.equal(baseDe('Quiero un modelo'), 'quiero-un-modelo')
  assert.equal(baseDe('¡¡'), 'modelo')
  assert.ok(baseDe('x'.repeat(90)).length <= 40)
})

/** Un servidor con las rutas, una biblioteca de mentira y sesiones que apuntan lo que se les manda. */
async function montar() {
  const dir = mkdtempSync(join(tmpdir(), 'sloth-m3d-'))
  const biblioteca = join(dir, 'skills', 'modelos-3d')
  mkdirSync(join(biblioteca, 'modelos', 'moneda'), { recursive: true })
  writeFileSync(join(biblioteca, 'modelos', 'moneda', 'modelo.json'), '{}')
  const adjuntos = join(dir, 'adjuntos')
  mkdirSync(adjuntos)
  const trabajo = join(dir, 'trabajo', 'modelos-3d')
  const hilos: { meta: SessionMeta; texto?: string; imagenes?: string[] }[] = []
  const corridas: { args: string[]; cwd: string; glb: string }[] = []
  const api = modelos3dAcciones({
    sessions: {
      list: () => hilos.map(h => h.meta),
      setModel: (id, model) => { hilos.find(h => h.meta.id === id)!.meta.model = model },
      editarModelo3D: (id, modelo) => { hilos.find(h => h.meta.id === id)!.meta.modelo3d!.editando = modelo },
      steer: (id, texto, imagenes) => Object.assign(hilos.find(h => h.meta.id === id)!, { texto, imagenes }),
      create: (i) => {
        const meta = { id: `h${hilos.length + 1}`, ...i, createdAt: 0, updatedAt: 0, running: false } as SessionMeta
        hilos.push({ meta })
        return meta
      },
      send: (_id, texto, _skill, imagenes) => Object.assign(hilos[hilos.length - 1], { texto, imagenes })
    },
    skillRef: (name) => ({ name, path: '/skills/modelos-3d/SKILL.md' }),
    rutaHistorial: id => join(dir, id + '.jsonl'),
    modelos: () => ['claude-y', 'codex:gpt-prueba'].map((id) => ({ id, label: id, efforts: [] })),
    adjuntos,
    biblioteca,
    trabajo,
    python: () => 'python',
    ejecutar: async (_p, args, cwd) => {
      const glb = args[args.indexOf('importar') + 1]
      corridas.push({ args, cwd, glb: readFileSync(glb, 'latin1') })
      // Como modelos.py: arma el proyecto de prueba dentro de la carpeta temporal.
      mkdirSync(join(args[args.indexOf('--proyecto') + 1], 'public'), { recursive: true })
      if (args.includes('falla')) return { codigo: 1, salida: 'uno\nEl .glb pide KHR_x' }
      // Uno de Blockbench que trae algo que no se lee: modelos.py lo importa y lo dice en líneas «aviso:».
      const aviso = args.includes('Robot Blockbench') ? 'aviso: se dejó fuera 1 localizador de Blockbench (no se ve en el video)\n' : ''
      return { codigo: 0, salida: `${aviso}vista\nimportado: ${idDe(args[args.indexOf('--nombre') + 1])}\n` }
    }
  })
  const server: Server = createServer(async (req, res) => {
    if (!(await api.api(req, res, new URL(req.url!, 'http://x')))) res.writeHead(404).end('{}')
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const cerrar = async () => {
    await new Promise((ok) => server.close(ok))
    rmSync(dir, { recursive: true, force: true })
  }
  return { base, hilos, corridas, adjuntos, trabajo, cerrar }
}

const post = (url: string, cuerpo: unknown) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(cuerpo) })

test('POST /nuevo abre un hilo de la card oculta, cada uno en su carpeta', async () => {
  const m = await montar()
  try {
    const imagen = join(m.adjuntos, '1-ref.png')
    writeFileSync(imagen, 'png')
    assert.equal((await post(`${m.base}/api/modelos3d/nuevo`, { descripcion: 'Caja fuerte con rueda', referencia: imagen, model: 'codex:gpt-prueba' })).status, 200)
    assert.equal((await post(`${m.base}/api/modelos3d/nuevo`, { descripcion: 'Caja fuerte con rueda', model: 'codex:no-disponible' })).status, 409)
    assert.equal(m.hilos.length, 1)
    assert.equal((await post(`${m.base}/api/modelos3d/nuevo`, { descripcion: 'Caja fuerte con rueda' })).status, 200)
    const [a, b] = m.hilos
    assert.equal(a.meta.cardId, MODELO3D_CARD.id)
    assert.equal(a.meta.model, 'codex:gpt-prueba')
    assert.deepEqual(a.imagenes, [imagen])
    assert.match(a.texto ?? '', /Caja fuerte con rueda/)
    // Dos hilos a la vez no comparten proyecto.
    assert.equal(basename(a.meta.cwd), 'caja-fuerte-con-rueda')
    assert.equal(basename(b.meta.cwd), 'caja-fuerte-con-rueda-2')
    assert.ok(existsSync(a.meta.cwd) && existsSync(b.meta.cwd))
    // Sin descripción, o con una imagen que no se subió desde Sloth, no abre nada.
    assert.equal((await post(`${m.base}/api/modelos3d/nuevo`, { descripcion: '  ' })).status, 400)
    assert.equal((await post(`${m.base}/api/modelos3d/nuevo`, { descripcion: 'x', referencia: join(m.adjuntos, '..', 'fuera.png') })).status, 400)
    assert.equal((await post(`${m.base}/api/modelos3d/nuevo`, { descripcion: 'x', referencia: join(m.adjuntos, 'no-esta.png') })).status, 400)
    assert.equal(m.hilos.length, 2)
  } finally {
    await m.cerrar()
  }
})

test('POST /importar pasa el .glb a modelos.py y no deja nada temporal, salga bien o mal', async () => {
  const m = await montar()
  try {
    const glb = Buffer.from('glTF\x02\x00\x00\x00', 'latin1')
    const r = await fetch(`${m.base}/api/modelos3d/importar?nombre=${encodeURIComponent('Robot Rojo')}&categoria=Objetos&licencia=CC0`, { method: 'POST', body: glb })
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { id: 'robot-rojo' })
    const { args, glb: recibido } = m.corridas[0]
    assert.equal(recibido, glb.toString('latin1'))
    assert.ok(args.includes('Robot Rojo') && args.includes('CC0') && args.includes('--proyecto'))
    // Lo que se dejó fuera sin romper el modelo vuelve en `avisos`, para que la interfaz lo diga.
    const bb = await fetch(`${m.base}/api/modelos3d/importar?nombre=${encodeURIComponent('Robot Blockbench')}`, { method: 'POST', body: Buffer.from('{"meta":{},"elements":[]}') })
    assert.deepEqual(await bb.json(), { id: 'robot-blockbench', avisos: ['se dejó fuera 1 localizador de Blockbench (no se ve en el video)'] })

    const mal = await fetch(`${m.base}/api/modelos3d/importar?nombre=falla`, { method: 'POST', body: glb })
    assert.equal(mal.status, 500)
    assert.match(((await mal.json()) as { error: string }).error, /pide KHR_x/)
    // Ni la subida ni el proyecto de prueba se quedan: la única copia es la de la biblioteca.
    assert.deepEqual(readdirSync(m.trabajo), [])

    assert.equal((await fetch(`${m.base}/api/modelos3d/importar`, { method: 'POST', body: glb })).status, 400)
    assert.equal((await fetch(`${m.base}/api/modelos3d/importar?nombre=Moneda`, { method: 'POST', body: glb })).status, 409)
    assert.equal(m.corridas.length, 3)
  } finally {
    await m.cerrar()
  }
})

test('no se importa con el nombre que un chat ya reservó para el modelo que está generando', async () => {
  const m = await montar()
  try {
    assert.equal((await post(`${m.base}/api/modelos3d/nuevo`, { descripcion: 'Dinosaurio' })).status, 200)
    assert.equal(m.hilos[0].meta.modelo3d?.resultado, 'dinosaurio')
    // El agente aún no guardó nada en la biblioteca: lo único que hay es su carpeta de trabajo.
    const r = await fetch(`${m.base}/api/modelos3d/importar?nombre=Dinosaurio`, { method: 'POST', body: Buffer.from('glTF') })
    assert.equal(r.status, 409)
    assert.match(((await r.json()) as { error: string }).error, /ya usa el nombre «dinosaurio»/)
    assert.equal(m.corridas.length, 0)
    assert.equal((await fetch(`${m.base}/api/modelos3d/importar?nombre=${encodeURIComponent('Otro dinosaurio')}`, { method: 'POST', body: Buffer.from('glTF') })).status, 200)
  } finally {
    await m.cerrar()
  }
})

test('editar un modelo importado abre un chat y las correcciones retoman ese chat y ese modelo', async () => {
  const m = await montar()
  try {
    const frente = join(m.adjuntos, 'frente.png')
    const perfil = join(m.adjuntos, 'perfil.webp')
    for (const ruta of [frente, perfil]) writeFileSync(ruta, 'referencia')
    const endpoint = `${m.base}/api/modelos3d/nuevo`
    const pedido = { descripcion: 'Cambia el material a bronce', origen: 'moneda', referencias: [frente, perfil] }
    const respuesta = await post(endpoint, pedido)
    assert.equal(respuesta.status, 200)
    assert.deepEqual((await respuesta.json()).modelo3d, { editando: 'moneda', resultado: 'moneda' })
    assert.deepEqual(m.hilos[0].imagenes, [frente, perfil])
    assert.match(m.hilos[0].texto ?? '', /Guarda la corrección bajo el mismo id/)
    assert.doesNotMatch(m.hilos[0].texto ?? '', /Abrir en el editor 3D/)
    assert.equal((await post(endpoint, { ...pedido, origen: '../moneda' })).status, 404)
    assert.equal((await post(endpoint, { ...pedido, origen: 'no-existe' })).status, 404)
    assert.equal((await post(endpoint, { ...pedido, referencias: Array(5).fill(frente) })).status, 400)
    assert.equal((await post(endpoint, { ...pedido, referencias: [m.adjuntos] })).status, 400)
    const zonas = [[{ x: 10, y: 20 }, { x: 15, y: 22 }, { x: 12, y: 27 }, { x: 10, y: 20 }], [{ x: 75, y: 30 }], [{ x: 1, y: 2 }, { x: 3, y: 4 }]]
    assert.equal((await post(endpoint, { ...pedido, zonas: [[{ x: 102, y: 30 }]] })).status, 400)
    const segunda = await post(endpoint, { ...pedido, zonas })
    assert.equal((await segunda.json()).id, m.hilos[0].meta.id)
    assert.equal(m.hilos.length, 1)
    assert.match(m.hilos[0].texto ?? '', /Zona 1: 10,20 15,22 12,27 10,20\nPunto 2: 75,30\nTrazo 3: 1,2 3,4/)
    assert.doesNotMatch(m.hilos[0].texto ?? '', /Cámara de la vista fijada/)
    // Una operación sobre una zona no se manda sin marca; con ella, va la cámara desde la que se dibujó.
    assert.equal((await post(endpoint, { ...pedido, operacion: 'borrar' })).status, 400)
    assert.equal((await post(endpoint, { ...pedido, operacion: 'borrar', zonas, camara: { azimut: 40.5, elevacion: 18, ancho: 900, alto: 600 } })).status, 200)
    assert.match(m.hilos[0].texto ?? '', /Borrar una pieza/)
    assert.match(m.hilos[0].texto ?? '', /Cámara de la vista fijada: azimut 40\.5° .* elevación 18° .* visor de 900×600 px/)
    // Crear no es una edición: sobre un modelo abierto se queda en «Mejorar modelo».
    assert.equal((await post(endpoint, { ...pedido, operacion: 'texto' })).status, 200)
    assert.match(m.hilos[0].texto ?? '', /Operación elegida: «Mejorar modelo»/)
    assert.doesNotMatch(m.hilos[0].texto ?? '', /Texto → modelo/)
  } finally {
    await m.cerrar()
  }
})

test('las versiones antiguas de un modelo siguen en el chat más reciente y permiten corregir durante el turno', async () => {
  const m = await montar()
  try {
    const endpoint = m.base + '/api/modelos3d/nuevo'
    const guardar = (id: string, origen: string, resultado: string, updatedAt: number) =>
      m.hilos.push({ meta: { id, model: 'codex:gpt-prueba', createdAt: updatedAt, updatedAt, running: false, modelo3d: { origen, resultado } } as SessionMeta })
    guardar('anterior', 'moneda', 'version-antigua', 10)
    guardar('actual', 'version-antigua', 'ultima-version', 20)
    const pedido = { origen: 'moneda', descripcion: 'Corrige el relieve' }
    assert.equal((await (await post(endpoint, pedido)).json()).id, 'actual')
    assert.match(m.hilos[1].texto ?? '', /anterior\.jsonl/)
    assert.equal(m.hilos[1].meta.modelo3d?.editando, 'moneda')
    m.hilos[1].meta.running = true
    assert.equal((await (await post(endpoint, { ...pedido, descripcion: 'También el borde' })).json()).id, 'actual')
    assert.equal((await post(endpoint, { ...pedido, model: 'claude-y' })).status, 409)
    assert.equal(m.hilos.length, 2)
  } finally {
    await m.cerrar()
  }
})
