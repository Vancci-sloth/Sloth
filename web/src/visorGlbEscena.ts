import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { aplanar } from './aplanarGlb'
import { PESO_GLB } from './exportarGlb'

/**
 * La escena de `VisorGlb.tsx`, aparte para que three.js solo se baje al abrir un modelo. El `.glb` de una publicación de
 * la comunidad (lo exportó el visor de la biblioteca de su autor) con la misma luz de estudio y el mismo encuadre que ese
 * visor (`skills/modelos-3d/visor.tsx`): a tres cuartos, un poco desde arriba, ocupando el 90 %. Se gira y se mueve con
 * el ratón o el dedo; la rueda desplaza la página, y acerca con Ctrl (o pellizcando). Dibuja solo cuando algo se mueve.
 *
 * Para que gire suave gastando poco: lo que se puede dibujar junto se junta (`aplanarGlb.ts`), la sombra se calcula una
 * vez (ni el modelo ni la luz se mueven, solo la cámara), los shaders se compilan sin detener la página, y lo que ya subió
 * a la GPU se suelta de la memoria de la página. Por eso, si la GPU pierde el lienzo, no se puede volver a subir:
 * `alPerder` avisa para montarlo de nuevo.
 *
 * El `.glb` lo subió un miembro: son datos, no código, y lo que pida de fuera (una textura por URL) no se carga.
 */

const FOV = 30
const AZIMUT = THREE.MathUtils.degToRad(28)
const ELEVACION = THREE.MathUtils.degToRad(18)
const OCUPA = 0.9

const direccion = (azimut: number) => new THREE.Vector3(Math.sin(azimut) * Math.cos(ELEVACION), Math.sin(ELEVACION), Math.cos(azimut) * Math.cos(ELEVACION))

/**
 * La caja de lo que se ve, sin lo que no es número: una instancia escondida con escala cero (un .glb exportado antes de
 * que el visor las arreglara) trae su giro en NaN, y con ella toda la caja salía NaN y no se veía nada.
 */
function cajaDe(raiz: THREE.Object3D) {
  const caja = new THREE.Box3()
  const finita = (b: THREE.Box3) => [b.min.x, b.min.y, b.min.z, b.max.x, b.max.y, b.max.z].every(Number.isFinite)
  const instancia = new THREE.Matrix4()
  raiz.updateMatrixWorld(true)
  raiz.traverse((x) => {
    const malla = x as THREE.Mesh
    if (!malla.isMesh) return
    malla.geometry.computeBoundingBox()
    const base = malla.geometry.boundingBox
    if (!base || !finita(base)) return
    const im = malla as THREE.InstancedMesh
    if (!im.isInstancedMesh) return void caja.union(base.clone().applyMatrix4(malla.matrixWorld))
    for (let i = 0; i < im.count; i++) {
      im.getMatrixAt(i, instancia)
      if (!instancia.elements.every(Number.isFinite) || Math.abs(instancia.determinant()) < 1e-12) continue
      caja.union(base.clone().applyMatrix4(instancia).applyMatrix4(im.matrixWorld))
    }
  })
  return caja
}

/** El `.glb`, sin pasar de `PESO_GLB` ya descomprimido: llega con gzip (`exportarGlb.ts`), y se corta en cuanto se pasa. */
async function bajar(url: string, senal: AbortSignal): Promise<ArrayBuffer> {
  const r = await fetch(url, { signal: senal })
  if (!r.ok || !r.body) throw new Error(`El modelo no llegó (${r.status}).`)
  const lector = r.body.getReader()
  const trozos: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await lector.read()
    if (done) break
    total += value.byteLength
    if (total > PESO_GLB) {
      void lector.cancel()
      throw new Error('El modelo pesa de más.')
    }
    trozos.push(value)
  }
  const bytes = new Uint8Array(total)
  let i = 0
  for (const t of trozos) bytes.set(t, (i += t.byteLength) - t.byteLength)
  return bytes.buffer
}

/**
 * Deja a la página hacer lo suyo entre paso y paso de la carga: juntos, en una compu lenta, la congelaban más de un
 * segundo (se desplaza y se puede hacer clic mientras tanto).
 */
const respirar = (senal: AbortSignal) =>
  new Promise<void>((listo, mal) => setTimeout(() => (senal.aborted ? mal(new DOMException('Cancelado', 'AbortError')) : listo()), 0))

/** Una vez en la GPU, su copia en la página ya no hace falta. */
function soltarAlSubir(raiz: THREE.Object3D) {
  const soltar = function (this: { array: unknown }) {
    this.array = null
  }
  const texturas = new Map<unknown, Set<THREE.Texture>>()
  raiz.traverse((x) => {
    const malla = x as THREE.Mesh
    if (!malla.isMesh) return
    const g = malla.geometry
    for (const a of [...Object.values(g.attributes), ...(g.index ? [g.index] : [])]) (a as THREE.BufferAttribute).onUpload?.(soltar)
    for (const m of Array.isArray(malla.material) ? malla.material : [malla.material])
      for (const v of Object.values(m)) if ((v as THREE.Texture)?.isTexture) texturas.set((v as THREE.Texture).source, (texturas.get((v as THREE.Texture).source) ?? new Set()).add(v as THREE.Texture))
  })
  // La imagen ya decodificada (un ImageBitmap del .glb), si solo una textura la usa: otra la volvería a subir.
  for (const [, ts] of texturas) if (ts.size === 1) for (const tx of ts) tx.onUpdate = () => (tx.image as ImageBitmap | undefined)?.close?.()
}

export interface AlMontar {
  /** La primera vez que alguien lo mueve. */
  alTocar?: () => void
  /** La GPU perdió el lienzo: hay que montarlo otra vez. */
  alPerder?: () => void
}

/** Lo pinta en `caja` y da con qué quitarlo. */
export async function montarGlb(caja: HTMLElement, url: string, senal: AbortSignal, { alTocar, alPerder }: AlMontar = {}): Promise<() => void> {
  const bytes = await bajar(url, senal)
  // Solo lo que viene dentro del .glb (sus texturas llegan como blob:); nada de internet ni de esta computadora.
  const gestor = new THREE.LoadingManager()
  gestor.setURLModifier((u) => (/^(data|blob):/.test(u) ? u : 'data:,'))
  const gltf = await new GLTFLoader(gestor).parseAsync(bytes, '')
  await respirar(senal)
  // La caja, antes de aplanarlo: medida igual que en el visor de la biblioteca, el encuadre es el de su foto.
  const caja3d = cajaDe(gltf.scene)
  if (caja3d.isEmpty()) throw new Error('El modelo viene vacío.')
  const modelo = aplanar(gltf.scene)
  await respirar(senal)

  const lienzo = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  lienzo.setPixelRatio(Math.min(devicePixelRatio, 2))
  // Como React Three Fiber en el visor: tonos ACES y sombras suaves.
  lienzo.toneMapping = THREE.ACESFilmicToneMapping
  lienzo.shadowMap.enabled = true
  // PCFSoftShadowMap ya no existe en three: lo cambia por este al dibujar, y los shaders compilados antes no servían.
  lienzo.shadowMap.type = THREE.PCFShadowMap
  // Nada de la escena se mueve: la sombra se calcula en el primer cuadro y ya.
  lienzo.shadowMap.autoUpdate = false
  lienzo.shadowMap.needsUpdate = true
  const escena = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(lienzo)
  const entorno = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  pmrem.dispose()
  escena.environment = entorno
  escena.environmentIntensity = 0.8
  try {
    await respirar(senal)
  } catch (e) {
    entorno.dispose()
    lienzo.dispose()
    lienzo.forceContextLoss()
    throw e
  }
  escena.add(modelo)

  // Lo que three necesita de cada forma antes de soltarla: su esfera, para no dibujar lo que queda fuera del cuadro.
  modelo.traverse((x) => {
    const malla = x as THREE.Mesh
    if (!malla.isMesh) return
    malla.castShadow = true
    malla.geometry.computeBoundingSphere()
    if ((malla as THREE.InstancedMesh).isInstancedMesh) (malla as THREE.InstancedMesh).computeBoundingSphere()
  })
  soltarAlSubir(modelo)
  const centro = caja3d.getCenter(new THREE.Vector3())
  const radio = Math.max(caja3d.getSize(new THREE.Vector3()).length() / 2, 1e-3)
  const k = Math.max(1, radio)

  // La luz de estudio del visor: la principal (con sombra), el relleno que sigue a la cámara, la de contra y la del cielo.
  const blanco = new THREE.Object3D()
  blanco.position.copy(centro)
  escena.add(blanco)
  const luz = new THREE.DirectionalLight('#fff4e6', 2.4)
  luz.position.set(centro.x - 2.5 * k, centro.y + 10 * k, centro.z + 3 * k)
  luz.target = blanco
  luz.castShadow = true
  luz.shadow.mapSize.set(2048, 2048)
  luz.shadow.bias = -0.0004
  luz.shadow.radius = 8
  Object.assign(luz.shadow.camera, { left: -2.5 * k, bottom: -2.5 * k, right: 2.5 * k, top: 2.5 * k, far: 30 * k })
  luz.shadow.camera.updateProjectionMatrix()
  const relleno = new THREE.DirectionalLight('#dfe8ff', 0.9)
  relleno.target = blanco
  const ambar = getComputedStyle(document.documentElement).getPropertyValue('--amber').trim() || '#e8a33d'
  const contra = new THREE.DirectionalLight(ambar, 2.6)
  contra.position.set(centro.x - 4 * k, centro.y + 4 * k, centro.z - 7 * k)
  contra.target = blanco
  escena.add(luz, relleno, contra, new THREE.HemisphereLight('#ffffff', '#3a3228', 0.45))
  // Solo la sombra en el piso, como en el visor.
  const piso = new THREE.Mesh(new THREE.PlaneGeometry(200 * k, 200 * k), new THREE.ShadowMaterial({ opacity: 0.42 }))
  piso.rotation.x = -Math.PI / 2
  piso.position.y = 0.002
  piso.receiveShadow = true
  escena.add(piso)

  const camara = new THREE.PerspectiveCamera(FOV, 1, Math.max(0.01, radio / 100), radio * 200)
  const controles = new OrbitControls(camara, lienzo.domElement)
  controles.enableDamping = true
  controles.target.copy(centro)
  lienzo.domElement.style.touchAction = 'none'

  /** La distancia a la que lo más ancho de la caja ocupa el 90 % del cuadro, de frente a tres cuartos. */
  function encuadrar() {
    const esquinas = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? caja3d.max.x : caja3d.min.x, i & 2 ? caja3d.max.y : caja3d.min.y, i & 4 ? caja3d.max.z : caja3d.min.z))
    let d = radio / Math.sin(THREE.MathUtils.degToRad(FOV / 2))
    for (let i = 0; i < 4; i++) {
      camara.position.copy(centro).addScaledVector(direccion(AZIMUT), d)
      camara.lookAt(centro)
      camara.updateMatrixWorld()
      let ancho = 0
      for (const e of esquinas) {
        const p = e.clone().project(camara)
        ancho = Math.max(ancho, Math.abs(p.x), Math.abs(p.y))
      }
      d *= ancho / OCUPA
    }
    camara.position.copy(centro).addScaledVector(direccion(AZIMUT), d)
    controles.minDistance = d * 0.25
    controles.maxDistance = d * 3
    controles.update()
  }

  let cuadro = 0
  const lado = new THREE.Vector3()
  const dibujar = () => {
    cuadro = 0
    // Mientras sigue la inercia del arrastre, otro cuadro; luego, nada.
    const sigue = controles.update()
    relleno.position.copy(camara.position).add(lado.set(-1, 1, 0).applyQuaternion(camara.quaternion))
    lienzo.render(escena, camara)
    if (sigue) pedirCuadro()
  }
  // Hasta que los shaders estén, nada: un cuadro antes los compilaría de golpe.
  let listo = false
  const pedirCuadro = () => void (listo && (cuadro ||= requestAnimationFrame(dibujar)))
  controles.addEventListener('change', pedirCuadro)
  let tocado = false
  controles.addEventListener('start', () => {
    if (!tocado) (tocado = true), alTocar?.()
  })

  const medir = () => {
    const { width, height } = caja.getBoundingClientRect()
    if (!width || !height) return
    lienzo.setSize(width, height)
    camara.aspect = width / height
    camara.updateProjectionMatrix()
    pedirCuadro()
  }
  medir()
  encuadrar()
  // Los shaders, en paralelo y sin detener la página (si la GPU lo permite); el lienzo entra ya con el modelo listo.
  await lienzo.compileAsync(escena, camara).catch(() => undefined)
  if (senal.aborted) {
    controles.dispose()
    entorno.dispose()
    lienzo.dispose()
    lienzo.forceContextLoss()
    throw new DOMException('Cancelado', 'AbortError')
  }
  caja.append(lienzo.domElement)
  const observador = new ResizeObserver(medir)
  observador.observe(caja)
  listo = true
  pedirCuadro()
  const perdido = (e: Event) => {
    e.preventDefault()
    alPerder?.()
  }
  lienzo.domElement.addEventListener('webglcontextlost', perdido)

  // La rueda es de la página (la publicación se desplaza); con Ctrl, o pellizcando el panel táctil, acerca.
  const rueda = (e: WheelEvent) => {
    if (!e.ctrlKey) e.stopImmediatePropagation()
  }
  lienzo.domElement.addEventListener('wheel', rueda, { capture: true })
  // Doble clic: como abrió.
  const deNuevo = () => (encuadrar(), pedirCuadro())
  lienzo.domElement.addEventListener('dblclick', deNuevo)

  return () => {
    cancelAnimationFrame(cuadro)
    observador.disconnect()
    lienzo.domElement.removeEventListener('wheel', rueda, { capture: true })
    lienzo.domElement.removeEventListener('dblclick', deNuevo)
    lienzo.domElement.removeEventListener('webglcontextlost', perdido)
    controles.dispose()
    escena.traverse((x) => {
      const malla = x as THREE.Mesh
      if (!malla.isMesh) return
      malla.geometry.dispose()
      for (const m of Array.isArray(malla.material) ? malla.material : [malla.material]) {
        for (const v of Object.values(m)) if ((v as THREE.Texture)?.isTexture) (v as THREE.Texture).dispose()
        m.dispose()
      }
    })
    entorno.dispose()
    lienzo.dispose()
    lienzo.forceContextLoss()
    lienzo.domElement.remove()
  }
}
