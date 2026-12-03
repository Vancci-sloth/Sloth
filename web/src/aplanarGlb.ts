import * as THREE from 'three'

/**
 * Junta lo que se puede dibujar de una vez en un modelo quieto (`visorGlbEscena.ts`). El visor de la biblioteca exporta
 * cada pieza con su propio material aunque sea igual a otro: la ciudad costera trae 1.720 piezas y 1.720 materiales, de
 * los que solo 147 son distintos, y eso eran 3.441 llamadas de dibujo por cuadro contando la sombra. Aquí:
 *
 * - Los materiales iguales se vuelven uno.
 * - La misma forma con el mismo material, repetida, va en un `InstancedMesh`: una llamada y la forma una vez.
 * - Lo demás de un mismo material se funde en una sola malla, ya en su lugar.
 * - Lo transparente no se toca: three lo ordena por pieza, y fundido se vería mal.
 * - Lo plano (un letrero, una franja, una marca en el piso) tampoco, y se dibuja después de lo sólido: va pegado a otra
 *   cara, y cuál de las dos se ve depende del orden. Antes lo decidía la distancia de cada pieza a la cámara (y podía
 *   cambiar al girarlo); así la calcomanía siempre queda encima.
 *
 * Las luces que trae se quedan. Todo queda colgado directo de la raíz, con su matriz fija: nada que recalcular en cada cuadro. Lo que da la vuelta
 * (escala negativa) va aparte, bajo un espejo, para que three siga sabiendo qué cara es la de enfrente.
 */

type Malla = THREE.Mesh<THREE.BufferGeometry, THREE.Material>
type Grupo = { material: THREE.Material; espejo: boolean; piezas: { geometria: THREE.BufferGeometry; matriz: THREE.Matrix4 }[] }

const ESPEJO = new THREE.Matrix4().makeScale(-1, 1, 1)
/** Los vértices que se copian antes de preferir instancias para una forma repetida. */
const COPIAR_HASTA = 20_000

/** Una forma sin grosor en algún eje: una calcomanía. */
function plana(g: THREE.BufferGeometry) {
  if (!g.boundingBox) g.computeBoundingBox()
  const t = g.boundingBox!.getSize(new THREE.Vector3())
  return Math.min(t.x, t.y, t.z) <= Math.max(t.x, t.y, t.z) * 1e-3
}

/** Lo que distingue a un material, o `null` si trae algo que no se sabe comparar (entonces no se junta con otro). */
export function firmaMaterial(m: THREE.Material): string | null {
  const partes: string[] = [m.type]
  const rec = m as unknown as Record<string, unknown>
  for (const k of Object.keys(rec).sort()) {
    // Lo que empieza con _ también cuenta: three guarda ahí el barniz, la transmisión o el corte de alfa (`_clearcoat`…).
    if (k === 'uuid' || k === 'name' || k === 'id' || k === 'userData' || k === 'version' || k === '_listeners') continue
    const v = rec[k] as { isColor?: boolean; isVector2?: boolean; isVector3?: boolean; isEuler?: boolean; isTexture?: boolean; uuid?: string; getHexString?: () => string; toArray?: () => unknown[] } | null | undefined
    if (v === null || v === undefined || typeof v !== 'object') {
      if (typeof v === 'function') return null
      partes.push(`${k}=${String(v)}`)
    } else if (v.isColor) partes.push(`${k}=${v.getHexString!()}`)
    else if (v.isVector2 || v.isVector3 || v.isEuler) partes.push(`${k}=${v.toArray!().join(',')}`)
    else if (v.isTexture) partes.push(`${k}=${v.uuid}`)
    else if (Array.isArray(v) && v.every((x) => typeof x === 'number')) partes.push(`${k}=${v.join(',')}`)
    // Como `defines` ({ STANDARD: '' }): un objeto simple de textos y números.
    else if (Object.getPrototypeOf(v) === Object.prototype && Object.values(v).every((x) => x === null || typeof x !== 'object')) partes.push(`${k}=${JSON.stringify(v)}`)
    else return null
  }
  return partes.join('|')
}

/**
 * Los atributos de una forma, si se pueden fundir: sin morfos, entera (sin `drawRange`) y sin atributos entrelazados. Sus
 * grupos no importan: con un solo material, three la dibuja entera.
 */
function firmaGeometria(g: THREE.BufferGeometry): string | null {
  if (Object.keys(g.morphAttributes).length || g.drawRange.start || g.drawRange.count !== Infinity) return null
  const partes: string[] = [g.index ? 'i' : 'n']
  for (const [nombre, a] of Object.entries(g.attributes).sort(([x], [y]) => x.localeCompare(y))) {
    if ((a as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) return null
    const b = a as THREE.BufferAttribute
    // La posición y la normal se transforman: tienen que venir en números de punto flotante.
    if ((nombre === 'position' || nombre === 'normal' || nombre === 'tangent') && (!(b.array instanceof Float32Array) || b.normalized)) return null
    partes.push(`${nombre}:${b.itemSize}:${b.normalized}:${b.array.constructor.name}`)
  }
  return partes.join('|')
}

/** Funde las piezas de un grupo en una forma, cada una ya movida a su lugar. */
function fundir(piezas: Grupo['piezas']): THREE.BufferGeometry {
  const primera = piezas[0].geometria
  const geometria = new THREE.BufferGeometry()
  const vertices = piezas.reduce((s, p) => s + p.geometria.attributes.position.count, 0)
  const normal = new THREE.Matrix3()
  const v = new THREE.Vector3()
  for (const nombre of Object.keys(primera.attributes)) {
    const base = primera.attributes[nombre] as THREE.BufferAttribute
    const Tipo = base.array.constructor as new (n: number) => THREE.TypedArray
    const destino = new Tipo(vertices * base.itemSize)
    let desde = 0
    for (const { geometria: g, matriz } of piezas) {
      const a = g.attributes[nombre] as THREE.BufferAttribute
      destino.set(a.array.subarray(0, a.count * a.itemSize) as never, desde * base.itemSize)
      if (nombre === 'position' || nombre === 'normal' || nombre === 'tangent') {
        if (nombre !== 'position') normal.getNormalMatrix(matriz)
        for (let i = 0; i < a.count; i++) {
          const o = (desde + i) * base.itemSize
          v.set(destino[o], destino[o + 1], destino[o + 2])
          if (nombre === 'position') v.applyMatrix4(matriz)
          else v.applyMatrix3(normal).normalize()
          destino[o] = v.x
          destino[o + 1] = v.y
          destino[o + 2] = v.z
        }
      }
      desde += a.count
    }
    geometria.setAttribute(nombre, new THREE.BufferAttribute(destino, base.itemSize, base.normalized))
  }
  if (primera.index) {
    const total = piezas.reduce((s, p) => s + p.geometria.index!.count, 0)
    const indice = vertices > 65535 ? new Uint32Array(total) : new Uint16Array(total)
    let i = 0
    let desde = 0
    for (const { geometria: g } of piezas) {
      const fuente = g.index!.array
      for (let j = 0; j < g.index!.count; j++) indice[i++] = fuente[j] + desde
      desde += g.attributes.position.count
    }
    geometria.setIndex(new THREE.BufferAttribute(indice, 1))
  }
  return geometria
}

/** Lo aplana y da la raíz nueva; `raiz` queda vacía. Las formas y materiales que ya nadie usa se liberan. */
export function aplanar(raiz: THREE.Object3D): THREE.Group {
  raiz.updateMatrixWorld(true)
  const salida = new THREE.Group()
  const materiales = new Map<string, THREE.Material>()
  const unico = (m: THREE.Material) => {
    const f = firmaMaterial(m)
    if (f === null) return m
    const ya = materiales.get(f)
    if (ya) return ya
    materiales.set(f, m)
    return m
  }
  // La misma forma con el mismo material (y el mismo lado del espejo): instancias. Lo demás, por material y atributos.
  const repetidas = new Map<string, Grupo & { geometria: THREE.BufferGeometry }>()
  const antes = new Set<THREE.BufferGeometry>()
  const materialesAntes = new Set<THREE.Material>()

  // Cada quien con la matriz que ya traía: lo que colgaba de él se reparte por su lado (o se funde) más abajo. Una luz
  // conserva su blanco, que cuelga de ella.
  const tal = (o: THREE.Object3D) => {
    const blanco = (o as THREE.DirectionalLight).target
    for (const h of [...o.children]) if (h !== blanco) o.remove(h)
    o.matrixAutoUpdate = false
    o.matrix.copy(o.matrixWorld)
    salida.add(o)
  }
  const objetos: THREE.Object3D[] = []
  raiz.traverse((o) => o !== raiz && objetos.push(o))
  for (const o of objetos) {
    const malla = o as Malla
    if (!malla.isMesh) {
      // Lo que no es malla: los grupos se quedan fuera (ya no hacen falta); las luces (el brillo dentro del cofre), los
      // puntos y las líneas, tal cual.
      if ((o as THREE.Light).isLight || (o as THREE.Points).isPoints || (o as THREE.Line).isLine) tal(o)
      continue
    }
    for (const m of Array.isArray(malla.material) ? malla.material : [malla.material]) materialesAntes.add(m)
    antes.add(malla.geometry)
    const matriz = malla.matrixWorld.clone()
    if (!matriz.elements.every(Number.isFinite)) continue
    const det = matriz.determinant()
    if (Math.abs(det) < 1e-18) continue
    if (Array.isArray(malla.material) || (malla as THREE.Mesh as THREE.InstancedMesh).isInstancedMesh || (malla as THREE.Mesh as THREE.SkinnedMesh).isSkinnedMesh || malla.material.transparent || firmaGeometria(malla.geometry) === null) {
      if (!Array.isArray(malla.material)) malla.material = unico(malla.material)
      tal(malla)
      continue
    }
    if (plana(malla.geometry)) {
      malla.material = unico(malla.material)
      malla.renderOrder = Math.max(malla.renderOrder, 1)
      tal(malla)
      continue
    }
    const material = unico(malla.material)
    const espejo = det < 0
    const llave = `${malla.geometry.uuid}|${material.uuid}|${espejo}`
    const g = repetidas.get(llave) ?? { geometria: malla.geometry, material, espejo, piezas: [] }
    g.piezas.push({ geometria: malla.geometry, matriz })
    repetidas.set(llave, g)
  }

  const fundibles = new Map<string, Grupo>()
  for (const g of repetidas.values()) {
    // Repetida y grande, instancias: la forma va una vez. Si es chica, copiarla cuesta menos que una llamada más.
    if (g.piezas.length > 1 && g.geometria.attributes.position.count * g.piezas.length > COPIAR_HASTA) {
      const im = new THREE.InstancedMesh(g.geometria, g.material, g.piezas.length)
      g.piezas.forEach((p, i) => im.setMatrixAt(i, g.espejo ? ESPEJO.clone().multiply(p.matriz) : p.matriz))
      if (g.espejo) im.matrix.copy(ESPEJO)
      im.matrixAutoUpdate = false
      im.computeBoundingSphere()
      salida.add(im)
      continue
    }
    const llave = `${g.material.uuid}|${g.espejo}|${firmaGeometria(g.geometria)}`
    const f = fundibles.get(llave) ?? { material: g.material, espejo: g.espejo, piezas: [] }
    for (const p of g.piezas) f.piezas.push(g.espejo ? { geometria: p.geometria, matriz: ESPEJO.clone().multiply(p.matriz) } : p)
    fundibles.set(llave, f)
  }
  for (const f of fundibles.values()) {
    const m = new THREE.Mesh(fundir(f.piezas), f.material)
    if (f.espejo) m.matrix.copy(ESPEJO)
    m.matrixAutoUpdate = false
    salida.add(m)
  }
  salida.updateMatrixWorld(true)

  // Lo de antes que ya no sale: su memoria (en la GPU no llegó a subir, pero sí en la página).
  const usadas = new Set<THREE.BufferGeometry>()
  const materialesUsados = new Set<THREE.Material>()
  salida.traverse((o) => {
    const m = o as Malla
    if (!m.isMesh) return
    usadas.add(m.geometry)
    for (const x of Array.isArray(m.material) ? m.material : [m.material]) materialesUsados.add(x)
  })
  for (const g of antes) if (!usadas.has(g)) g.dispose()
  for (const m of materialesAntes) if (!materialesUsados.has(m)) m.dispose()
  return salida
}
