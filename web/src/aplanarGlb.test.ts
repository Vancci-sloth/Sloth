import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import { aplanar, firmaMaterial } from './aplanarGlb'

const material = (color = '#ff0000', extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...extra })
const pieza = (geometria: THREE.BufferGeometry, m: THREE.Material, x: number, escala = 1) => {
  const malla = new THREE.Mesh(geometria, m)
  malla.position.x = x
  malla.scale.set(escala, 1, 1)
  return malla
}
const mallas = (g: THREE.Object3D) => {
  const out: THREE.Mesh[] = []
  g.traverse((o) => (o as THREE.Mesh).isMesh && out.push(o as THREE.Mesh))
  return out
}
/** Dónde queda cada triángulo, ya en el mundo y con su cara de enfrente: así se compara antes y después. */
function triangulos(raiz: THREE.Object3D): string[] {
  raiz.updateMatrixWorld(true)
  const out: string[] = []
  const m = new THREE.Matrix4()
  for (const malla of mallas(raiz)) {
    const im = malla as THREE.InstancedMesh
    const veces = im.isInstancedMesh ? im.count : 1
    for (let k = 0; k < veces; k++) {
      if (im.isInstancedMesh) im.getMatrixAt(k, m).premultiply(malla.matrixWorld)
      else m.copy(malla.matrixWorld)
      const pos = malla.geometry.attributes.position
      const idx = malla.geometry.index
      const n = idx ? idx.count : pos.count
      for (let i = 0; i < n; i += 3) {
        const v = [0, 1, 2].map((j) => new THREE.Vector3().fromBufferAttribute(pos, idx ? idx.getX(i + j) : i + j).applyMatrix4(m))
        // Si la matriz da la vuelta, three voltea la cara: el orden de los vértices se invierte.
        if (m.determinant() < 0) v.reverse()
        const r = (x: number) => (Math.abs(x) < 1e-9 ? 0 : +x.toFixed(4))
        const t = v.map((p) => `${r(p.x)},${r(p.y)},${r(p.z)}`)
        // El mismo triángulo puede empezar por cualquiera de sus vértices.
        const i0 = t.indexOf([...t].sort()[0])
        out.push([...t.slice(i0), ...t.slice(0, i0)].join(' '))
      }
    }
  }
  return out.sort()
}

test('los materiales iguales se juntan aunque sean objetos distintos, y los distintos no', () => {
  assert.equal(firmaMaterial(material()), firmaMaterial(material()))
  assert.notEqual(firmaMaterial(material()), firmaMaterial(material('#00ff00')))
  const textura = new THREE.Texture()
  assert.notEqual(firmaMaterial(material('#ff0000', { map: textura })), firmaMaterial(material()))
  assert.equal(firmaMaterial(material('#ff0000', { map: textura })), firmaMaterial(material('#ff0000', { map: textura })))
})

test('cada material queda en una sola malla, con todo en su lugar, también lo que va en espejo', () => {
  const raiz = new THREE.Group()
  const caja = new THREE.BoxGeometry(1, 1, 1)
  const esfera = new THREE.SphereGeometry(0.5, 6, 4)
  const grupo = new THREE.Group()
  grupo.position.y = 2
  grupo.rotation.z = 0.3
  grupo.add(pieza(caja, material(), 0), pieza(esfera, material(), 3), pieza(caja, material(), 6, -1))
  raiz.add(grupo, pieza(new THREE.BoxGeometry(2, 1, 1), material('#00ff00'), -3))
  const antes = triangulos(raiz)

  const plano = aplanar(raiz)
  const quedan = mallas(plano)
  // Rojo derecho, rojo en espejo y verde.
  assert.equal(quedan.length, 3)
  assert.equal(quedan.filter((m) => m.matrixWorld.determinant() < 0).length, 1)
  assert.deepEqual(triangulos(plano), antes)
})

test('lo transparente no se funde, y lo que no se ve (escala cero o sin número) se quita', () => {
  const raiz = new THREE.Group()
  const caja = new THREE.BoxGeometry(1, 1, 1)
  const vidrio = material('#ffffff', { transparent: true, opacity: 0.5 })
  raiz.add(pieza(caja, vidrio, 0), pieza(caja, vidrio, 2), pieza(caja, material(), 0, 0))
  const roto = pieza(caja, material(), 4)
  roto.position.y = NaN
  raiz.add(roto)
  const quedan = mallas(aplanar(raiz))
  assert.equal(quedan.length, 2)
  assert.ok(quedan.every((m) => m.material === vidrio))
})

test('una forma grande repetida va en instancias, sin copiarla; las que van en espejo, aparte', () => {
  const raiz = new THREE.Group()
  const grande = new THREE.SphereGeometry(1, 96, 72)
  const m = material()
  for (let i = 0; i < 6; i++) raiz.add(pieza(grande, m, i * 3, i < 3 ? 1 : -1))
  const antes = triangulos(raiz)
  const plano = aplanar(raiz)
  const quedan = mallas(plano)
  assert.equal(quedan.length, 2)
  assert.ok(quedan.every((q) => (q as THREE.InstancedMesh).isInstancedMesh && q.geometry === grande))
  assert.deepEqual(triangulos(plano), antes)
})
