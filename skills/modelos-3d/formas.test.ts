// Lo que formas.ts promete, medido: mallas cerradas (cada arista, de dos caras y en sentidos opuestos), con las caras
// hacia fuera (volumen positivo), sin trozos sueltos en las uniones finas, iguales en cada llamada y rápidas al montar.
// `three` no está en el repo: lo corre server/modelos3d-formas.test.ts (npm test) en una carpeta temporal con los
// módulos compartidos de los videos, y se salta si todavía no hay ninguno.
import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { envolver, escamas, extruir, mezcla, type Parte, pintar, piel, relieve, ruido, TOPE_PIEL, torno, tubo } from "./formas";

/** Caras, volumen con signo, aristas que no son de dos caras opuestas, trozos sueltos y caras que miran al revés que sus normales. */
const medir = (geo: THREE.BufferGeometry, porPosicion = false) => {
  const pos = geo.getAttribute("position");
  const nor = geo.getAttribute("normal");
  let idx = geo.index ? Array.from(geo.index.array) : Array.from({ length: pos.count }, (_, i) => i);
  if (porPosicion) {
    // Las mallas de cantos vivos repiten vértices: se sueldan por posición antes de mirar las aristas.
    const vistos = new Map<string, number>();
    idx = idx.map((i) => {
      const k = [pos.getX(i), pos.getY(i), pos.getZ(i)].map((v) => Math.round(v * 1e5)).join(",");
      if (!vistos.has(k)) vistos.set(k, i);
      return vistos.get(k)!;
    });
  }
  const aristas = new Map<number, number>();
  const N = pos.count;
  const padre = new Map<number, number>();
  const raiz = (i: number): number => {
    let r = i;
    while (padre.get(r) !== undefined && padre.get(r) !== r) r = padre.get(r)!;
    // Lo recorrido apunta ya a la raíz: sin esto, una malla de miles de caras tarda segundos.
    while (i !== r) {
      const sigue = padre.get(i)!;
      padre.set(i, r);
      i = sigue;
    }
    return r;
  };
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), m = new THREE.Vector3();
  let volumen = 0, alReves = 0, caras = 0;
  for (let t = 0; t < idx.length; t += 3) {
    const [i, j, k] = [idx[t], idx[t + 1], idx[t + 2]];
    if (i === j || j === k || i === k) continue;
    caras++;
    for (const [p, q] of [[i, j], [j, k], [k, i]]) {
      aristas.set(p * N + q, (aristas.get(p * N + q) ?? 0) + 1);
      padre.set(raiz(p), raiz(q));
    }
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, j);
    c.fromBufferAttribute(pos, k);
    volumen += a.dot(n.crossVectors(b, c)) / 6;
    n.crossVectors(b.sub(a), c.sub(a));
    if (nor && !porPosicion) {
      m.fromBufferAttribute(nor, idx[t]).add(a.fromBufferAttribute(nor, idx[t + 1])).add(a.fromBufferAttribute(nor, idx[t + 2]));
      if (n.lengthSq() > 1e-16 && n.dot(m) < 0) alReves++;
    }
  }
  let abiertas = 0;
  for (const [k, veces] of aristas) {
    if (veces !== 1 || aristas.get((k % N) * N + Math.floor(k / N)) !== 1) abiertas++;
  }
  const trozos = new Set([...padre.keys()].map(raiz)).size;
  return { caras, vertices: pos.count, volumen, abiertas, trozos, alReves };
};

const cerca = (v: number, esperado: number, margen: number, que: string) => assert.ok(Math.abs(v - esperado) <= margen * Math.abs(esperado), `${que}: ${v}, se esperaba ${esperado} ± ${margen * 100} %`);

// Un cuadrúpedo de cuello largo, como el del pedido que salió mal: torso, cadera, cuello que se afina, cabeza, cola y patas.
const SAUROPODO: Parte[] = [
  { c: [0, 0.78, 0], r: [0.24, 0.24, 0.42] },
  { c: [0, 0.8, -0.3], r: [0.22, 0.23, 0.26] },
  { a: [0, 0.9, 0.34], b: [0, 1.5, 0.82], r: 0.15, r2: 0.07 },
  { c: [0, 1.53, 0.9], r: [0.06, 0.055, 0.1], giro: [0.3, 0, 0] },
  { a: [0, 0.8, -0.5], b: [0, 0.55, -1.25], r: 0.14, r2: 0.03 },
  { a: [0.17, 0.7, 0.26], b: [0.18, 0.36, 0.3], r: 0.1, r2: 0.07 },
  { a: [0.18, 0.36, 0.3], b: [0.18, 0.05, 0.27], r: 0.07, r2: 0.075 },
  { a: [0.17, 0.72, -0.3], b: [0.19, 0.38, -0.24], r: 0.12, r2: 0.075 },
  { a: [0.19, 0.38, -0.24], b: [0.19, 0.05, -0.28], r: 0.075, r2: 0.08 },
];

test("piel: una esfera sale cerrada, hacia fuera, con su volumen y sus normales", () => {
  const geo = piel([{ c: [0.1, 0.5, -0.2], r: 0.5 }], { resolucion: 32 });
  const m = medir(geo);
  assert.deepEqual([m.abiertas, m.trozos, m.alReves], [0, 1, 0]);
  cerca(m.volumen, (4 / 3) * Math.PI * 0.5 ** 3, 0.02, "volumen");
  const pos = geo.getAttribute("position"), nor = geo.getAttribute("normal");
  const p = new THREE.Vector3(), n = new THREE.Vector3(), centro = new THREE.Vector3(0.1, 0.5, -0.2);
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).sub(centro);
    assert.ok(Math.abs(p.length() - 0.5) < 0.004, `el vértice ${i} está a ${p.length()} del centro`);
    assert.ok(n.fromBufferAttribute(nor, i).dot(p.normalize()) > 0.999, `la normal ${i} no sale del centro`);
  }
});

test("piel: un cuadrúpedo simétrico es una sola malla cerrada, y rápida", () => {
  const t0 = performance.now();
  const geo = piel(SAUROPODO, { simetrica: true });
  const tardo = performance.now() - t0;
  const m = medir(geo);
  console.log(`  cuadrúpedo a 48: ${m.caras} caras, ${m.vertices} vértices, ${m.volumen.toFixed(4)} m³, ${tardo.toFixed(0)} ms`);
  assert.deepEqual([m.abiertas, m.trozos, m.alReves], [0, 1, 0]);
  assert.ok(m.volumen > 0.15 && m.volumen < 0.6, `volumen ${m.volumen}`);
  assert.ok(m.caras > 3000 && m.caras < 40000, `${m.caras} caras`);
  assert.ok(tardo < 3000, `tardó ${tardo} ms`);
  geo.computeBoundingBox();
  const caja = geo.boundingBox!;
  assert.ok(Math.abs(caja.min.x + caja.max.x) < 1e-4, "no es simétrica en x");
  // La segunda vez sale de la memoria, y es otra geometría con los mismos números.
  const t1 = performance.now();
  const otra = piel(SAUROPODO, { simetrica: true });
  assert.ok(performance.now() - t1 < 100, "la segunda llamada no salió de la memoria");
  assert.notEqual(otra, geo);
  assert.deepEqual(otra.getAttribute("position").array, geo.getAttribute("position").array);
});

test("piel: la resolución tiene tope y a tope sigue siendo ligera", () => {
  const t0 = performance.now();
  const tope = medir(piel(SAUROPODO, { simetrica: true, resolucion: 500 }));
  const tardo = performance.now() - t0;
  console.log(`  cuadrúpedo a ${TOPE_PIEL}: ${tope.caras} caras, ${tardo.toFixed(0)} ms`);
  assert.equal(tope.caras, medir(piel(SAUROPODO, { simetrica: true, resolucion: TOPE_PIEL })).caras);
  assert.deepEqual([tope.abiertas, tope.trozos, tope.alReves], [0, 1, 0]);
  assert.ok(tope.caras < 70000 && tardo < 5000, `${tope.caras} caras en ${tardo} ms`);
  assert.equal(medir(piel(SAUROPODO, { resolucion: 1 })).abiertas, 0);
});

test("piel: una unión fina (pata delgada en un cuerpo grueso) no deja agujeros ni trozos", () => {
  for (const suave of [0, 0.03, 0.08, 0.2])
    for (const r of [0.03, 0.045, 0.08]) {
      const m = medir(piel([{ c: [0, 0.8, 0], r: [0.3, 0.3, 0.6] }, { a: [0.2, 0.7, 0.3], b: [0.25, 0.02, 0.35], r, r2: r * 0.8 }], { suave }));
      assert.deepEqual([m.abiertas, m.trozos, m.alReves], [0, 1, 0], `suave ${suave}, radio ${r}`);
    }
  // Dos partes que no se tocan: dos trozos, cada uno cerrado.
  const dos = medir(piel([{ c: [0, 0, 0], r: 0.2 }, { c: [1, 0, 0], r: 0.2 }], { suave: 0.05 }));
  assert.deepEqual([dos.abiertas, dos.trozos], [0, 2]);
  assert.equal(piel([]).getAttribute("position").count, 0);
});

test("piel: una pieza chica con un `suave` grande no infla la rejilla", () => {
  // La celda sale del tamaño de la pieza y el margen del `suave`, en metros: una oreja de 3 cm pedía millones de celdas.
  const padre: Parte[] = [{ c: [0, 0.6, 0.2], r: [0.19, 0.21, 0.27], suave: 0.1 }];
  const casos: [string, () => THREE.BufferGeometry][] = [
    ["3 cm con suave 0.08", () => piel([{ c: [0, 1, 0], r: 0.03 }], { resolucion: 64 })],
    ["4 cm sobre un tronco", () => piel([{ c: [0.1, 0.8, 0.3], r: 0.04 }], { resolucion: 64, sobre: padre })],
    ["1 cm con suave 0.2", () => piel([{ c: [0, 1, 0], r: 0.01 }], { resolucion: 64, suave: 0.2 })],
  ];
  for (const [que, hacer] of casos) {
    const t0 = performance.now();
    const m = medir(hacer());
    const tardo = performance.now() - t0;
    assert.ok(tardo < 1500, `${que}: tardó ${tardo.toFixed(0)} ms`);
    assert.deepEqual([m.trozos, m.alReves], [1, 0], que);
    assert.ok(m.caras > 50 && m.caras < 30000, `${que}: ${m.caras} caras`);
  }
  cerca(medir(casos[0][1]()).volumen, (4 / 3) * Math.PI * 0.03 ** 3, 0.05, "volumen de la pieza de 3 cm");
  // Y una parte sin radio no es un error: no deja nada.
  assert.equal(piel([{ c: [0, 0, 0], r: 0 }]).getAttribute("position").count, 0);
});

test("piel simétrica: cada vértice tiene su reflejo, también donde los dos lados se funden", () => {
  // La unión suave depende del orden: sumando un lado y luego el otro, lo que se funde cerca del medio salía distinto en -x.
  const casos: [string, Parte[], number][] = [
    ["cabeza con cejas y cuernos", [{ c: [0, 0.9, 0], r: [0.08, 0.075, 0.105] }, { c: [0.035, 0.95, 0.05], r: [0.03, 0.02, 0.04] }, { a: [0.03, 0.95, -0.05], b: [0.05, 1.05, -0.08], r: 0.02, r2: 0.01 }], 0.05],
    ["tronco con patas juntas", [{ c: [0, 0.7, 0], r: [0.25, 0.25, 0.45] }, { a: [0.08, 0.6, 0.2], b: [0.08, 0.08, 0.2], r: 0.08 }], 0.1],
    ["lados que no se tocan", SAUROPODO, 0.08],
  ];
  for (const [que, partes, suave] of casos) {
    const pos = piel(partes, { simetrica: true, suave }).getAttribute("position");
    const llave = (x: number, y: number, z: number) => [x, y, z].map((v) => Math.round(v * 1e4)).join(",");
    const estan = new Set<string>();
    for (let i = 0; i < pos.count; i++) estan.add(llave(pos.getX(i), pos.getY(i), pos.getZ(i)));
    let sin = 0;
    for (let i = 0; i < pos.count; i++) if (!estan.has(llave(-pos.getX(i), pos.getY(i), pos.getZ(i)))) sin++;
    // Unos pocos caen justo en el redondeo de la llave (0,1 mm); antes eran uno de cada cinco, con hasta 12 mm de diferencia.
    assert.ok(sin <= pos.count * 0.01, `${que}: ${sin} de ${pos.count} vértices sin su reflejo`);
  }
});

test("piel: sin suavizado se corta en arista y con él crece poco", () => {
  const partes: Parte[] = [{ c: [0, 0, 0], r: 0.3 }, { c: [0.35, 0, 0], r: 0.3 }];
  const duro = medir(piel(partes, { suave: 0 })).volumen, blando = medir(piel(partes, { suave: 0.1 })).volumen;
  assert.ok(blando > duro && blando < duro * 1.1, `${duro} → ${blando}`);
});

test("piel con `curva`: un tubo de grosor variable dentro de la piel, liso donde una cadena de cápsulas hace anillos", () => {
  // Recta y de un radio, es una cápsula: cerrada y con su volumen.
  const recta = medir(piel([{ curva: [[0, 0, 0], [0, 0, 0.5], [0, 0, 1]], r: 0.1 }], { resolucion: 64 }));
  assert.deepEqual([recta.abiertas, recta.trozos, recta.alReves], [0, 1, 0]);
  cerca(recta.volumen, Math.PI * 0.1 ** 2 + (4 / 3) * Math.PI * 0.1 ** 3, 0.03, "volumen de la curva recta");
  // Un cuello que se arquea y se afina, fundido con un tronco: una sola malla, y simétrica si se pide.
  const cuello: Parte = { curva: [[0, 0.8, 0.2], [0, 0.85, 0.6], [0, 0.6, 0.9], [0, 0.3, 0.8]], r: [0.15, 0.12, 0.09, 0.07], suave: 0.1 };
  const m = medir(piel([{ c: [0, 0.7, 0], r: [0.2, 0.22, 0.35] }, cuello, { curva: [[0.15, 0.6, 0.1], [0.16, 0.3, 0.12], [0.16, 0.05, 0.1]], r: [0.08, 0.06, 0.06] }], { simetrica: true }));
  assert.deepEqual([m.abiertas, m.trozos, m.alReves], [0, 1, 0]);
  // El grosor a media curva es el que se pidió: ni anillo ni cintura (el radio ahí va de 0.12 a 0.09).
  const geo = piel([cuello], { resolucion: 64 });
  const pos = geo.getAttribute("position"), p = new THREE.Vector3();
  const linea = new THREE.CatmullRomCurve3(cuello.curva.map((q) => new THREE.Vector3(...q)), false, "centripetal");
  const centro = linea.getPoint(0.5), eje = linea.getTangent(0.5);
  let cerca_ = 0;
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i).sub(centro);
    if (Math.abs(p.dot(eje)) > 0.01) continue;
    cerca_++;
    assert.ok(Math.abs(p.length() - 0.105) < 0.006, `a media curva el radio es ${p.length()}`);
  }
  assert.ok(cerca_ > 8, "no hay vértices a media curva");
  assert.throws(() => piel([{ curva: [[0, 0, 0]], r: 0.1 }]));
});

test("piel con `sobre`: la pata nace de la piel del padre y de él no se dibuja nada", () => {
  const padre: Parte[] = [{ c: [0, 0.8, 0], r: [0.3, 0.3, 0.6], suave: 0.1 }];
  const pata: Parte[] = [{ a: [0.2, 0.7, 0.3], b: [0.22, 0.05, 0.32], r: 0.08, r2: 0.06 }];
  const sola = medir(piel(pata, { suave: 0.06 }));
  const geo = piel(pata, { suave: 0.06, sobre: padre });
  const m = medir(geo);
  // Abierta solo por arriba, bajo el padre: un trozo, hacia fuera, y sin la cáscara del cuerpo.
  assert.deepEqual([m.trozos, m.alReves], [1, 0]);
  assert.ok(m.abiertas > 0 && m.caras > sola.caras * 0.5 && m.caras < sola.caras * 2.5, `${m.caras} caras con el padre, ${sola.caras} sola`);
  // Ningún vértice queda lejos de la pata (el padre mide 1,2 m) ni más hondo que el faldón (2 cm) bajo su piel.
  const pos = geo.getAttribute("position"), p = new THREE.Vector3();
  const dentro = (i: number) => 1 - Math.hypot(p.fromBufferAttribute(pos, i).x / 0.3, (p.y - 0.8) / 0.3, p.z / 0.6);
  for (let i = 0; i < pos.count; i++) {
    assert.ok(dentro(i) < 0.1, `el vértice ${i} está muy dentro del padre (${dentro(i)})`);
    assert.ok(p.z > 0.05 && p.z < 0.6 && p.x > -0.05, `el vértice ${i} es del padre: ${p.toArray()}`);
  }
  // El borde abierto queda hondo (más de 1 cm bajo la piel del padre, que ahí son 0,04 de su radio): a 2 mm, en cuanto
  // el grupo giraba asomaba como un labio.
  const idx = geo.index!.array, veces = new Map<number, number>();
  for (let t = 0; t < idx.length; t += 3)
    for (const [a, b] of [[idx[t], idx[t + 1]], [idx[t + 1], idx[t + 2]], [idx[t + 2], idx[t]]]) {
      const k = Math.min(a, b) * pos.count + Math.max(a, b);
      veces.set(k, (veces.get(k) ?? 0) + 1);
    }
  const borde = [...veces].filter(([, n]) => n === 1).flatMap(([k]) => [Math.floor(k / pos.count), k % pos.count]);
  assert.ok(borde.length > 20, "no hay borde abierto");
  for (const i of borde) assert.ok(dentro(i) > 0.04, `el vértice ${i} del borde está a ras de la piel del padre (${dentro(i)})`);
  assert.deepEqual(piel(pata, { suave: 0.06, sobre: padre }).getAttribute("position").array, pos.array);
});

test("tubo: cerrado con tapas o en punta, abierto sin ellas, con el volumen de un cilindro", () => {
  const recto = medir(tubo([[0, 0, 0], [0, 0, 1]], 0.1, { lados: 32 }));
  assert.deepEqual([recto.abiertas, recto.trozos, recto.alReves], [0, 1, 0]);
  cerca(recto.volumen, Math.PI * 0.1 ** 2 + (4 / 3) * Math.PI * 0.1 ** 3, 0.04, "volumen del tubo recto");
  const cola: [number, number, number][] = [[0, 0.8, -0.5], [0, 0.7, -0.9], [0.1, 0.45, -1.3], [0.25, 0.3, -1.6], [0.2, 0.28, -1.9]];
  const punta = medir(tubo(cola, [0.14, 0.1, 0.06, 0.03, 0]));
  assert.deepEqual([punta.abiertas, punta.trozos, punta.alReves], [0, 1, 0]);
  assert.ok(punta.volumen > 0);
  assert.equal(punta.caras, medir(tubo(cola, [0.14, 0.1, 0.06, 0.03, 0])).caras);
  const abierto = medir(tubo(cola, 0.05, { tapas: false, lados: 12 }));
  assert.equal(abierto.abiertas, 24);
  const chato = tubo([[0, 0, 0], [0, 0, 1]], 0.1, { achatado: 0.5, tapas: false });
  chato.computeBoundingBox();
  cerca(chato.boundingBox!.max.x, 0.05, 0.01, "ancho del tubo achatado");
  cerca(chato.boundingBox!.max.y, 0.1, 0.01, "alto del tubo achatado");
  // Vertical: la sección no se pierde cuando la curva sube derecha.
  assert.equal(medir(tubo([[0, 0, 0], [0, 1, 0]], [0.1, 0.05])).abiertas, 0);
});

test("torno: cerrado y hacia fuera, venga el perfil de abajo arriba o al revés", () => {
  // El borde de una tapa plana repite sus vértices (canto vivo): se suelda por posición para mirar si cierra.
  const cono: [number, number][] = [[0.3, 0], [0, 0.9]];
  for (const perfil of [cono, [...cono].reverse()]) {
    const m = medir(torno(perfil, { lados: 48 }), true);
    assert.deepEqual([m.abiertas, m.trozos], [0, 1]);
    cerca(m.volumen, (Math.PI * 0.3 ** 2 * 0.9) / 3, 0.02, "volumen del cono");
  }
  const jarron = medir(torno([[0.2, 0], [0.35, 0.3], [0.15, 0.7], [0.2, 0.9]]), true);
  assert.deepEqual([jarron.abiertas, jarron.trozos], [0, 1]);
  assert.ok(jarron.volumen > 0);
  // En punta por los dos lados no hay canto: sigue soldada, un vértice por punto.
  const huso = medir(torno([[0, 0], [0.2, 0.4], [0, 0.8]]));
  assert.deepEqual([huso.abiertas, huso.trozos, huso.alReves], [0, 1, 0]);
});

test("torno: una tapa plana se ilumina plana, y la pared, derecha", () => {
  // Con un solo anillo en el borde, su normal era la media de la tapa y la pared: la tapa parecía una cúpula.
  const geo = torno([[0.1, 0], [0.1, 0.3]], { curva: false, lados: 24 });
  const pos = geo.getAttribute("position"), nor = geo.getAttribute("normal");
  const idx = geo.index!.array;
  const n = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  let tapas = 0, pared = 0;
  for (let t = 0; t < idx.length; t += 3) {
    a.fromBufferAttribute(pos, idx[t]);
    const cara = b.fromBufferAttribute(pos, idx[t + 1]).sub(a).cross(c.fromBufferAttribute(pos, idx[t + 2]).sub(a)).normalize();
    for (let k = 0; k < 3; k++) assert.ok(n.fromBufferAttribute(nor, idx[t + k]).dot(cara) > 0.95, `la normal del vértice ${idx[t + k]} no es la de su cara`);
    if (Math.abs(cara.y) > 0.99) tapas++;
    else pared++;
  }
  assert.deepEqual([tapas, pared], [48, 48]);
});

test("extruir: una silueta con grosor, cerrada y centrada en z", () => {
  const cuadro: [number, number][] = [[0, 0], [1, 0], [1, 0.5], [0, 0.5]];
  const liso = extruir(cuadro, { fondo: 0.2, bisel: 0 });
  const m = medir(liso, true);
  assert.deepEqual([m.abiertas, m.trozos], [0, 1]);
  cerca(m.volumen, 0.1, 0.001, "volumen de la caja");
  liso.computeBoundingBox();
  assert.ok(Math.abs(liso.boundingBox!.min.z + 0.1) < 1e-6 && Math.abs(liso.boundingBox!.max.z - 0.1) < 1e-6);
  const aleta = extruir([[0, 0], [0.5, 0.1], [0.3, 0.6], [0.05, 0.4]], { fondo: 0.08, bisel: 0.02, curva: true });
  const a = medir(aleta, true);
  assert.deepEqual([a.abiertas, a.trozos], [0, 1]);
  assert.ok(a.volumen > 0);
  aleta.computeBoundingBox();
  cerca(aleta.boundingBox!.max.z - aleta.boundingBox!.min.z, 0.08, 0.01, "fondo con bisel");
});

test("relieve, pintar y envolver: la malla sigue cerrada y sale igual cada vez", () => {
  const hacer = () => relieve(piel(SAUROPODO, { simetrica: true }), { fuerza: 0.012, escala: 9, semilla: 3 });
  const lisa = piel(SAUROPODO, { simetrica: true });
  const geo = hacer();
  const m = medir(geo);
  assert.deepEqual([m.abiertas, m.trozos, m.alReves, m.vertices], [0, 1, 0, lisa.getAttribute("position").count]);
  assert.notDeepEqual(geo.getAttribute("position").array, lisa.getAttribute("position").array);
  assert.deepEqual(hacer().getAttribute("position").array, geo.getAttribute("position").array);

  assert.equal(pintar(geo, (p, n) => mezcla("#d9c9a3", "#4a5a3a", n.y * 0.5 + 0.5 + 0.2 * ruido(p, 6))), geo);
  const color = geo.getAttribute("color");
  assert.equal(color.count, m.vertices);
  assert.ok(Array.from(color.array).every((v) => v >= 0 && v <= 1));

  const con = envolver(geo, 3);
  const e = medir(con, true);
  assert.deepEqual([e.abiertas, e.trozos, e.caras], [0, 1, m.caras]);
  assert.equal(con.getAttribute("uv").count, con.getAttribute("position").count);
  assert.equal(con.getAttribute("color").count, con.getAttribute("position").count);
  assert.ok(con.getAttribute("position").count < m.vertices * 1.5, "envolver repite demasiados vértices");
  assert.ok(Math.abs(ruido([0.3, 0.2, 0.1], 5, 2)) <= 1);
});

test("escamas: una textura que se repite, con relieve y la misma con la misma semilla", () => {
  const t = escamas({ lado: 64, celdas: 8, semilla: 4 });
  assert.deepEqual([t.image.width, t.image.height, t.wrapS], [64, 64, THREE.RepeatWrapping]);
  const datos = t.image.data as Uint8Array;
  let min = 255, max = 0;
  for (let i = 0; i < datos.length; i += 4) {
    min = Math.min(min, datos[i]);
    max = Math.max(max, datos[i]);
  }
  assert.ok(min < 10 && max > 150, `de ${min} a ${max}`);
  assert.deepEqual(escamas({ lado: 64, celdas: 8, semilla: 4 }).image.data, datos);
  assert.notDeepEqual(escamas({ lado: 64, celdas: 8, semilla: 5 }).image.data, datos);
  // El borde derecho sigue en el izquierdo: la celda de un lado es la misma del otro.
  const salto = (x0: number, x1: number) => Array.from({ length: 64 }, (_, y) => Math.abs(datos[(y * 64 + x0) * 4] - datos[(y * 64 + x1) * 4])).reduce((a, b) => a + b) / 64;
  assert.ok(salto(63, 0) < salto(31, 32) * 2 + 12, `el borde salta ${salto(63, 0)} y el centro ${salto(31, 32)}`);
});
