// Las formas orgánicas de los modelos 3D de la biblioteca (skills/modelos-3d): lo que no sale bien apilando cajas, esferas
// y cilindros. `piel` funde esferas, elipsoides, cápsulas y curvas con grosor en una sola malla sin costuras (cuerpo,
// cuello, cola, patas); `tubo` barre una sección por una curva, suelto (cuernos, garras, un látigo); `torno` y `extruir` levantan
// una silueta; `relieve`, `pintar`, `escamas` y `envolver` le dan arrugas, color por vértice y escamas.
// Todo se mide en metros, da lo mismo en cada render (sin Math.random) y se llama dentro de `useMemo`. `piel`, `tubo` y
// `torno` devuelven una malla soldada (un vértice por punto, con índice; `torno` repite el borde de una tapa plana) y sin
// uv: `envolver` se las pone al final.
// Un modelo que se mueve lleva una piel por grupo (cuerpo, cabeza y cuello, cada pata): la del hijo recibe en `sobre` las
// partes del padre y nace de su piel sin costura.
// El orden: forma → `relieve` → `pintar` → `envolver`. `modelos.py usar` lo copia a src/modelos/formas.ts junto con los
// modelos, igual que comun.tsx. No se cambia desde un video: lo de un solo modelo va en su archivo.
import * as THREE from "three";
import { ImprovedNoise } from "three/examples/jsm/math/ImprovedNoise.js";

/** Un punto, en metros. El piso es y = 0 y la cara del modelo mira a +z. */
export type P3 = [number, number, number];

/**
 * Una parte de una piel. Con `c` y `r`: una esfera (r, un número) o un elipsoide (r, sus tres semiejes; `giro`, en
 * radianes, como `rotation`). Con `a` y `b`: una cápsula de `a` a `b` que se afina de `r` a `r2` (0 acaba en punta).
 * Con `curva`: un tubo que pasa suave por esos puntos, con el radio de cada uno en `r` (o uno para todos): un cuello,
 * una cola o una pata de una pieza, sin los anillos que deja una cadena de cápsulas.
 * `suave`: cuánto se funde esta parte con las anteriores, si no es lo de toda la piel.
 */
export type Parte =
  | { c: P3; r: number | P3; giro?: P3; suave?: number }
  | { a: P3; b: P3; r: number; r2?: number; suave?: number }
  | { curva: P3[]; r: number | number[]; suave?: number };

/** La resolución más alta de una piel: más celdas traban el visor, que monta varios modelos a la vez. */
export const TOPE_PIEL = 64;
/** Las celdas que caben en la rejilla de una piel. Una pieza chica con un `suave` grande pediría muchas más: su celda crece. */
const TOPE_CELDAS = 1e6;
/** Con `sobre`: los metros que se hunde bajo la piel del padre el borde abierto de la malla. */
const FALDON = 0.025;

type Hecha = { d: (x: number, y: number, z: number) => number; min: P3; max: P3; k: number };

/** La parte del otro lado: la misma, reflejada en x. */
const reflejada = (p: Parte): Parte =>
  "curva" in p
    ? { ...p, curva: p.curva.map(([x, y, z]): P3 => [-x, y, z]) }
    : "a" in p
    ? { ...p, a: [-p.a[0], p.a[1], p.a[2]], b: [-p.b[0], p.b[1], p.b[2]] }
    : { ...p, c: [-p.c[0], p.c[1], p.c[2]], giro: p.giro && [p.giro[0], -p.giro[1], -p.giro[2]] };

/** Si la parte no está en el plano del medio (x = 0): su reflejo es otra parte. */
const deLado = (p: Parte) => ("curva" in p ? p.curva.some((q) => q[0] !== 0) : "a" in p ? p.a[0] !== 0 || p.b[0] !== 0 : p.c[0] !== 0 || !!(p.giro && (p.giro[1] || p.giro[2])));

/** La distancia con signo a una parte (negativa dentro) y la caja que la contiene. */
const hacer = (p: Parte, suave: number): Hecha => {
  const k = Math.max(0, p.suave ?? suave);
  if ("curva" in p) {
    if (p.curva.length < 2) throw new Error("piel: una parte con `curva` lleva al menos dos puntos.");
    // La curva, en tramos cortos (8 por punto) con el radio que les toca: la distancia es la del tramo más cercano. Entre
    // ellos no hay unión suave, que es lo que engorda una cadena de cápsulas en cada junta.
    const rs = p.curva.map((_, i) => Math.max(0, typeof p.r === "number" ? p.r : (p.r[Math.min(i, p.r.length - 1)] ?? 0)));
    const linea = new THREE.CatmullRomCurve3(p.curva.map((q) => new THREE.Vector3(...q)), false, "centripetal");
    const T = (p.curva.length - 1) * 8;
    const pts = Array.from({ length: T + 1 }, (_, i) => linea.getPoint(i / T));
    const rad = pts.map((_, i) => Math.max(0, entre(rs, (i / T) * (p.curva.length - 1))));
    // Por tramo: su origen, su dirección, su radio al empezar, cuánto cambia y 1 / largo².
    const S = new Float64Array(T * 9);
    for (let i = 0; i < T; i++) {
      const a = pts[i], b = pts[i + 1];
      const l2 = a.distanceToSquared(b);
      S.set([a.x, a.y, a.z, b.x - a.x, b.y - a.y, b.z - a.z, rad[i], rad[i + 1] - rad[i], l2 > 0 ? 1 / l2 : 0], i * 9);
    }
    // Por trecho (los 8 tramos entre dos puntos): la bola que lo envuelve con su grosor. Lo que queda más lejos de ella que
    // lo mejor ya encontrado no se mira: sin esto una cola de diez puntos tardaba el doble que todo el tronco.
    const N = p.curva.length - 1;
    const B = new Float64Array(N * 4);
    const cota = new Float64Array(N);
    for (let n = 0; n < N; n++) {
      const c = pts[n * 8].clone().add(pts[n * 8 + 8]).multiplyScalar(0.5);
      let R = 0;
      for (let i = n * 8; i <= n * 8 + 8; i++) R = Math.max(R, c.distanceTo(pts[i]) + rad[i]);
      B.set([c.x, c.y, c.z, R], n * 4);
    }
    const de = (e: 0 | 1 | 2, signo: number) => signo * Math.max(...pts.map((q, i) => signo * q.getComponent(e) + rad[i]));
    return {
      k,
      min: [de(0, -1), de(1, -1), de(2, -1)],
      max: [de(0, 1), de(1, 1), de(2, 1)],
      d: (x, y, z) => {
        // Primero el trecho cuya bola queda más cerca; de los demás, solo los que podrían ganarle.
        let cerca = 0;
        for (let n = 0; n < N; n++) {
          cota[n] = Math.sqrt((x - B[n * 4]) ** 2 + (y - B[n * 4 + 1]) ** 2 + (z - B[n * 4 + 2]) ** 2) - B[n * 4 + 3];
          if (cota[n] < cota[cerca]) cerca = n;
        }
        let m = 1e9;
        for (let paso = -1; paso < N; paso++) {
          const n = paso < 0 ? cerca : paso;
          if (paso === cerca || cota[n] >= m) continue;
          for (let o = n * 72; o < n * 72 + 72; o += 9) {
            const px = x - S[o], py = y - S[o + 1], pz = z - S[o + 2];
            const t = Math.min(1, Math.max(0, (px * S[o + 3] + py * S[o + 4] + pz * S[o + 5]) * S[o + 8]));
            const qx = px - S[o + 3] * t, qy = py - S[o + 4] * t, qz = pz - S[o + 5] * t;
            const v = Math.sqrt(qx * qx + qy * qy + qz * qz) - (S[o + 6] + S[o + 7] * t);
            if (v < m) m = v;
          }
        }
        return m;
      },
    };
  }
  if ("a" in p) {
    const [ax, ay, az] = p.a;
    const bx = p.b[0] - ax, by = p.b[1] - ay, bz = p.b[2] - az;
    const largo2 = bx * bx + by * by + bz * bz;
    const r1 = Math.max(0, p.r), dr = Math.max(0, p.r2 ?? p.r) - r1;
    const R = Math.max(r1, r1 + dr);
    return {
      k,
      min: [Math.min(ax, p.b[0]) - R, Math.min(ay, p.b[1]) - R, Math.min(az, p.b[2]) - R],
      max: [Math.max(ax, p.b[0]) + R, Math.max(ay, p.b[1]) + R, Math.max(az, p.b[2]) + R],
      d: (x, y, z) => {
        const px = x - ax, py = y - ay, pz = z - az;
        const t = largo2 > 0 ? Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / largo2)) : 0;
        const qx = px - bx * t, qy = py - by * t, qz = pz - bz * t;
        return Math.sqrt(qx * qx + qy * qy + qz * qz) - (r1 + dr * t);
      },
    };
  }
  if (!p.c) throw new Error("piel: cada parte lleva `c` y `r`, `a` y `b`, o `curva`. Esta no: " + JSON.stringify(p));
  const [cx, cy, cz] = p.c;
  if (typeof p.r === "number") {
    const r = Math.max(0, p.r);
    return {
      k,
      min: [cx - r, cy - r, cz - r],
      max: [cx + r, cy + r, cz + r],
      d: (x, y, z) => Math.sqrt((x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2) - r,
    };
  }
  const rx = Math.max(1e-6, p.r[0]), ry = Math.max(1e-6, p.r[1]), rz = Math.max(1e-6, p.r[2]);
  const e = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...(p.giro ?? [0, 0, 0]))).elements;
  // Girado, su caja es la de la esfera que lo envuelve: de más, pero segura.
  const R = p.giro ? Math.max(rx, ry, rz) : 0;
  const menor = Math.min(rx, ry, rz);
  return {
    k,
    min: R ? [cx - R, cy - R, cz - R] : [cx - rx, cy - ry, cz - rz],
    max: R ? [cx + R, cy + R, cz + R] : [cx + rx, cy + ry, cz + rz],
    d: (x, y, z) => {
      const dx = x - cx, dy = y - cy, dz = z - cz;
      const lx = (e[0] * dx + e[1] * dy + e[2] * dz) / rx, ly = (e[4] * dx + e[5] * dy + e[6] * dz) / ry, lz = (e[8] * dx + e[9] * dy + e[10] * dz) / rz;
      const k0 = Math.sqrt(lx * lx + ly * ly + lz * lz);
      const k1 = Math.sqrt((lx / rx) ** 2 + (ly / ry) ** 2 + (lz / rz) ** 2);
      return k1 < 1e-9 ? -menor : (k0 * (k0 - 1)) / k1;
    },
  };
};

/** La unión suave de dos distancias: como `min`, pero redondea el encuentro en un ancho `k`. */
const une = (a: number, b: number, k: number) => {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

type Malla = { pos: Float32Array; nor: Float32Array; idx: Uint16Array | Uint32Array };
// Las últimas pieles: el visor y Remotion montan el mismo modelo muchas veces, y la segunda sale de aquí.
const hechas = new Map<string, Malla>();
// Las 12 aristas de una celda, por sus esquinas (bit 0 = x, 1 = y, 2 = z).
const ARISTAS = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];

const esculpir = (partes: Parte[], resolucion: number, suave: number, simetrica: boolean, sobre: Parte[], hundido: number): Malla => {
  // Con `simetrica`, una parte de lado y su reflejo se funden primero entre sí (de dos, la unión suave da lo mismo en
  // cualquier orden) y entran juntas: sumadas una tras otra, donde los dos lados se tocan la malla salía distinta en -x.
  const propias = partes.map((p): Hecha => {
    const h = hacer(p, suave);
    if (!simetrica || !deLado(p)) return h;
    const r = hacer(reflejada(p), suave);
    return {
      k: h.k,
      min: [Math.min(h.min[0], r.min[0]), Math.min(h.min[1], r.min[1]), Math.min(h.min[2], r.min[2])],
      max: [Math.max(h.max[0], r.max[0]), Math.max(h.max[1], r.max[1]), Math.max(h.max[2], r.max[2])],
      d: (x, y, z) => une(h.d(x, y, z), r.d(x, y, z), h.k),
    };
  });
  // Las del padre, hundidas: van primero, para que las propias se fundan con ellas con su `suave`.
  const apoyos = sobre.map((p) => hacer(p, suave)).map((h) => ({ ...h, d: (x: number, y: number, z: number) => h.d(x, y, z) + hundido }));
  const hs = [...apoyos, ...propias];
  const kMax = Math.max(0, ...hs.map((h) => h.k));
  // La rejilla solo cubre las partes propias: del padre entra lo que cae dentro.
  const min = [0, 1, 2].map((e) => Math.min(...propias.map((h) => h.min[e])));
  const max = [0, 1, 2].map((e) => Math.max(...propias.map((h) => h.max[e])));
  let lado = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2], 1e-6) / resolucion;
  // La unión suave engorda la piel y a cada parte se la mira hasta `margen` de su caja: fuera no cambia nada. El margen
  // va en metros: una pieza de 3 cm con un `suave` de 8 pediría millones de celdas (segundos, o una rejilla que no
  // cabe), así que su celda crece hasta que caben.
  let margen = kMax + 2 * lado;
  let n = [0, 0, 0];
  for (;;) {
    margen = kMax + 2 * lado;
    n = [0, 1, 2].map((e) => Math.ceil((max[e] - min[e] + 2 * margen) / lado) + 1);
    if (n[0] * n[1] * n[2] <= TOPE_CELDAS) break;
    lado *= 1.1;
  }
  // La rejilla, centrada en la caja: si la piel es simétrica, su malla también.
  const o = [0, 1, 2].map((e) => (min[e] + max[e]) / 2 - ((n[e] - 1) * lado) / 2);
  const [nx, ny, nz] = n;
  const paso = [1, nx, nx * ny];
  const campo = new Float32Array(nx * ny * nz).fill(1e9);
  const desde = (h: Hecha, e: number) => Math.max(0, Math.floor((h.min[e] - margen - o[e]) / lado));
  const hasta = (h: Hecha, e: number) => Math.min(n[e] - 1, Math.ceil((h.max[e] + margen - o[e]) / lado));
  for (const h of hs) {
    const i0 = desde(h, 0), i1 = hasta(h, 0), j0 = desde(h, 1), j1 = hasta(h, 1), k0 = desde(h, 2), k1 = hasta(h, 2);
    for (let k = k0; k <= k1; k++)
      for (let j = j0; j <= j1; j++)
        for (let i = i0, m = i0 + j * nx + k * paso[2]; i <= i1; i++, m++) campo[m] = une(campo[m], h.d(o[0] + i * lado, o[1] + j * lado, o[2] + k * lado), h.k);
  }
  // Donde lo de dentro solo se toca en diagonal por una cara de la rejilla, la arista saldría de cuatro caras: se rellena
  // la esquina de fuera más cercana a la superficie, hasta que no quede ninguna.
  for (let vuelta = 0, cambios = 1; cambios && vuelta < 8; vuelta++) {
    cambios = 0;
    for (let eje = 0; eje < 3; eje++) {
      const u = (eje + 1) % 3, w = (eje + 2) % 3;
      const q = [0, 0, 0];
      for (q[2] = 0; q[2] < nz; q[2]++)
        for (q[1] = 0; q[1] < ny; q[1]++)
          for (q[0] = 0; q[0] < nx; q[0]++) {
            if (q[u] >= n[u] - 1 || q[w] >= n[w] - 1) continue;
            const a = q[0] + q[1] * nx + q[2] * paso[2], b = a + paso[u], c = b + paso[w], d = a + paso[w];
            const dentro = campo[a] < 0;
            if (campo[c] < 0 !== dentro || campo[b] < 0 === dentro || campo[d] < 0 === dentro) continue;
            const [p, r] = dentro ? [b, d] : [a, c];
            campo[campo[p] <= campo[r] ? p : r] = -1e-4 * lado;
            cambios++;
          }
    }
  }
  /** El campo de unas partes en cualquier punto, con las mismas cuentas que la rejilla. */
  const campoDe = (de: Hecha[]) => (x: number, y: number, z: number) => {
    let f = 1e9;
    for (const h of de) {
      if (x < h.min[0] - margen || x > h.max[0] + margen || y < h.min[1] - margen || y > h.max[1] + margen || z < h.min[2] - margen || z > h.max[2] + margen) continue;
      f = une(f, h.d(x, y, z), h.k);
    }
    return f;
  };
  const en = campoDe(hs);

  // Redes de superficie: un vértice en cada celda que la superficie cruza, en la media de sus cruces con las aristas.
  const celda = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  const nor: number[] = [];
  const v = new Float64Array(8);
  const e = lado * 0.25;
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const m = i + j * nx + k * paso[2];
        let mascara = 0;
        for (let c = 0; c < 8; c++) {
          v[c] = campo[m + (c & 1) + ((c >> 1) & 1) * nx + ((c >> 2) & 1) * paso[2]];
          if (v[c] < 0) mascara |= 1 << c;
        }
        if (mascara === 0 || mascara === 255) continue;
        let x = 0, y = 0, z = 0, cruces = 0;
        for (let a = 0; a < 24; a += 2) {
          const p = ARISTAS[a], q = ARISTAS[a + 1];
          if (((mascara >> p) & 1) === ((mascara >> q) & 1)) continue;
          const t = v[p] / (v[p] - v[q]);
          x += (p & 1) + ((q & 1) - (p & 1)) * t;
          y += ((p >> 1) & 1) + (((q >> 1) & 1) - ((p >> 1) & 1)) * t;
          z += ((p >> 2) & 1) + (((q >> 2) & 1) - ((p >> 2) & 1)) * t;
          cruces++;
        }
        x = o[0] + (i + x / cruces) * lado;
        y = o[1] + (j + y / cruces) * lado;
        z = o[2] + (k + z / cruces) * lado;
        // La normal es la pendiente del campo, no la de las caras: sale lisa aunque la malla sea gruesa. Y con ella el
        // vértice se acerca a la superficie de verdad (medio paso de celda como mucho), que quita el escalonado.
        const gx = (en(x + e, y, z) - en(x - e, y, z)) / (2 * e), gy = (en(x, y + e, z) - en(x, y - e, z)) / (2 * e), gz = (en(x, y, z + e) - en(x, y, z - e)) / (2 * e);
        const g2 = gx * gx + gy * gy + gz * gz;
        if (g2 > 1e-12) {
          const g = Math.sqrt(g2);
          const d = Math.max(-0.5 * lado, Math.min(0.5 * lado, en(x, y, z) / g));
          x -= (gx / g) * d;
          y -= (gy / g) * d;
          z -= (gz / g) * d;
          nor.push(gx / g, gy / g, gz / g);
        } else nor.push(0, 1, 0);
        celda[m] = pos.length / 3;
        pos.push(x, y, z);
      }

  // Una cara de cuatro lados por cada arista de la rejilla que cruza la superficie, entre las cuatro celdas que la tocan.
  const idx: number[] = [];
  const largo2 = (a: number, b: number) => (pos[a * 3] - pos[b * 3]) ** 2 + (pos[a * 3 + 1] - pos[b * 3 + 1]) ** 2 + (pos[a * 3 + 2] - pos[b * 3 + 2]) ** 2;
  const ijk = [0, 0, 0];
  for (ijk[2] = 0; ijk[2] < nz; ijk[2]++)
    for (ijk[1] = 0; ijk[1] < ny; ijk[1]++)
      for (ijk[0] = 0; ijk[0] < nx; ijk[0]++) {
        const m = ijk[0] + ijk[1] * nx + ijk[2] * paso[2];
        const dentro = campo[m] < 0;
        for (let eje = 0; eje < 3; eje++) {
          const u = (eje + 1) % 3, w = (eje + 2) % 3;
          if (ijk[eje] >= n[eje] - 1 || ijk[u] < 1 || ijk[w] < 1 || campo[m + paso[eje]] < 0 === dentro) continue;
          const a = celda[m - paso[u] - paso[w]], c = celda[m];
          let b = celda[m - paso[w]], d = celda[m - paso[u]];
          // Las caras miran hacia fuera: de lo de dentro a lo de fuera.
          if (!dentro) [b, d] = [d, b];
          if (a < 0 || b < 0 || c < 0 || d < 0) continue;
          if (largo2(a, c) <= largo2(b, d)) idx.push(a, b, c, a, c, d);
          else idx.push(a, b, d, b, c, d);
        }
      }
  // En una arista viva o en algo de una celda o dos de grosor la pendiente del campo engaña: donde no va con sus caras, la
  // normal es la de las caras.
  const deCaras = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const wx = pos[c] - pos[a], wy = pos[c + 1] - pos[a + 1], wz = pos[c + 2] - pos[a + 2];
    const x = uy * wz - uz * wy, y = uz * wx - ux * wz, z = ux * wy - uy * wx;
    for (const i of [a, b, c]) {
      deCaras[i] += x;
      deCaras[i + 1] += y;
      deCaras[i + 2] += z;
    }
  }
  for (let i = 0; i < pos.length; i += 3) {
    const l = Math.hypot(deCaras[i], deCaras[i + 1], deCaras[i + 2]);
    if (l > 0 && (nor[i] * deCaras[i] + nor[i + 1] * deCaras[i + 1] + nor[i + 2] * deCaras[i + 2]) / l < 0.5) {
      nor[i] = deCaras[i] / l;
      nor[i + 1] = deCaras[i + 1] / l;
      nor[i + 2] = deCaras[i + 2] / l;
    }
  }
  if (!apoyos.length) return { pos: new Float32Array(pos), nor: new Float32Array(nor), idx: pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx) };
  // Con `sobre`, lo que queda bajo la piel del padre no se dibuja: solo las caras con algún vértice que asoma (el padre
  // está a `hundido` de sus partes hundidas) y un faldón por debajo. El faldón iba todo a 2 mm de la piel del padre, y en
  // cuanto el grupo giraba su borde abierto asomaba como un labio: ahora se hunde más cuanto más se aleja de la unión
  // (hasta FALDON en el borde), y al girar lo que asoma es piel que entra en el padre, no un corte.
  const delPadre = campoDe(apoyos);
  const asoma = new Uint8Array(pos.length / 3);
  // Cuánto está cada vértice bajo la piel del padre: 0 en ella o por fuera, 1 a `hundido`, donde ya no llega la unión.
  const bajo = new Float32Array(asoma.length);
  for (let i = 0; i < asoma.length; i++) {
    bajo[i] = Math.min(1, Math.max(0, 1 - delPadre(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]) / hundido));
    asoma[i] = bajo[i] < 0.95 ? 1 : 0;
  }
  // Lo que se ve y las caras que lo tocan no se mueven: ahí se cruzan las dos pieles, y un escalón (o su sombreado) se notaría.
  const quieto = new Uint8Array(asoma.length);
  for (let t = 0; t < idx.length; t += 3)
    if (bajo[idx[t]] < 0.3 || bajo[idx[t + 1]] < 0.3 || bajo[idx[t + 2]] < 0.3) quieto[idx[t]] = quieto[idx[t + 1]] = quieto[idx[t + 2]] = 1;
  // Y el faldón sigue dos caras más allá: en una malla gruesa su borde quedaba pegado a lo que se ve, sin sitio para bajar.
  for (let vuelta = 0; vuelta < 2; vuelta++) {
    const antes = asoma.slice();
    for (let t = 0; t < idx.length; t += 3)
      if (antes[idx[t]] || antes[idx[t + 1]] || antes[idx[t + 2]]) asoma[idx[t]] = asoma[idx[t + 1]] = asoma[idx[t + 2]] = 1;
  }
  const nuevo = new Int32Array(asoma.length).fill(-1);
  const P: number[] = [], N: number[] = [], I: number[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    if (!asoma[idx[t]] && !asoma[idx[t + 1]] && !asoma[idx[t + 2]]) continue;
    for (let k = 0; k < 3; k++) {
      const i = idx[t + k];
      if (nuevo[i] < 0) {
        nuevo[i] = P.length / 3;
        const f = quieto[i] ? 0 : FALDON * Math.max(0, (bajo[i] - 0.6) / 0.4) ** 2;
        P.push(pos[i * 3] - nor[i * 3] * f, pos[i * 3 + 1] - nor[i * 3 + 1] * f, pos[i * 3 + 2] - nor[i * 3 + 2] * f);
        N.push(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]);
      }
      I.push(nuevo[i]);
    }
  }
  return { pos: new Float32Array(P), nor: new Float32Array(N), idx: P.length / 3 > 65535 ? new Uint32Array(I) : new Uint16Array(I) };
};

/**
 * Una sola malla continua con las `partes` fundidas: lo que quita las costuras entre el torso, el cuello, la cadera y
 * las patas. `resolucion`: celdas en el lado más largo (48; 64 como mucho). Una celda mide ese lado ÷ resolución, y lo
 * que tiene menos de dos celdas de grosor (su diámetro) sale en trozos: va con `tubo`, o en una piel aparte. Lo largo que
 * se dobla (cuello, cola, pata) es una parte con `curva`, no una fila de cápsulas, que sale con anillos. `suave`: el
 * ancho, en metros, en que dos partes se funden (0, se cortan en arista). `simetrica`: escribes el centro y un lado (+x)
 * y sale el otro. Una piel por grupo que se anima (cuerpo, cabeza, cada pata): la piel no se dobla sola.
 * `sobre`: las partes de la piel del padre (todas, o las de esa zona, cada una con el `suave` de su piel): esta piel se
 * funde con ellas y nace de la del padre sin costura. De ellas solo se dibuja un faldón alrededor de la unión, que entra
 * `hundido` metros bajo la piel del padre (0.003) y de ahí baja unos 2 cm hasta su borde, donde la malla queda abierta: el
 * grupo puede girar sin que asome el corte mientras la unión no se mueva más de 1 cm (0.08 rad a 12 cm del eje). Las dos
 * pieles llevan el mismo `relieve` (fuerza, escala y semilla): con otro, se cruzan en la unión. La resolución se reparte
 * solo entre las partes propias.
 */
export const piel = (
  partes: Parte[],
  { resolucion = 48, suave = 0.08, simetrica = false, sobre = [], hundido = 0.003 }: { resolucion?: number; suave?: number; simetrica?: boolean; sobre?: Parte[]; hundido?: number } = {},
) => {
  const res = Math.round(Math.min(TOPE_PIEL, Math.max(8, resolucion)));
  const dentro = Math.max(0.001, hundido);
  const clave = JSON.stringify([partes, res, suave, simetrica, sobre, sobre.length ? dentro : 0]);
  let m = hechas.get(clave);
  if (!m) {
    m = partes.length ? esculpir(partes, res, suave, simetrica, sobre, dentro) : { pos: new Float32Array(0), nor: new Float32Array(0), idx: new Uint16Array(0) };
    if (hechas.size >= 24) hechas.delete(hechas.keys().next().value as string);
    hechas.set(clave, m);
  }
  // Cada quien con su copia: `relieve` y `pintar` cambian la geometría que reciben.
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(m.pos.slice(), 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(m.nor.slice(), 3));
  geo.setIndex(new THREE.BufferAttribute(m.idx.slice(), 1));
  return geo;
};

/** Un anillo de la malla (centro y sus dos ejes, ya con su radio) o, sin ejes, una punta. `canto`: no se cose con el siguiente, que es el mismo repetido (un canto vivo). */
type Anillo = { c: THREE.Vector3; u?: THREE.Vector3; v?: THREE.Vector3; canto?: boolean };

/** Cose anillos seguidos, cerrados por índice (sin vértice repetido), con las caras hacia fuera si u × v apunta al siguiente. */
const coser = (anillos: Anillo[], lados: number) => {
  const pos: number[] = [];
  const idx: number[] = [];
  const base: number[] = [];
  for (const { c, u, v } of anillos) {
    base.push(pos.length / 3);
    if (!u || !v) pos.push(c.x, c.y, c.z);
    else
      for (let j = 0; j < lados; j++) {
        const g = (j / lados) * Math.PI * 2, cos = Math.cos(g), sen = Math.sin(g);
        pos.push(c.x + u.x * cos + v.x * sen, c.y + u.y * cos + v.y * sen, c.z + u.z * cos + v.z * sen);
      }
  }
  for (let i = 0; i + 1 < anillos.length; i++) {
    if (anillos[i].canto) continue;
    const abajo = !!anillos[i].u, arriba = !!anillos[i + 1].u;
    for (let j = 0; j < lados; j++) {
      const k = (j + 1) % lados;
      const a = base[i] + (abajo ? j : 0), b = base[i] + (abajo ? k : 0), c = base[i + 1] + (arriba ? j : 0), d = base[i + 1] + (arriba ? k : 0);
      if (abajo) idx.push(a, b, c);
      if (arriba) idx.push(b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
};

/** El valor de una lista en la posición `t` (de 0 a su último índice), con una curva que pasa por todos. */
const entre = (lista: number[], t: number) => {
  const i = Math.min(lista.length - 2, Math.max(0, Math.floor(t)));
  const f = t - i;
  const p0 = lista[Math.max(0, i - 1)], p1 = lista[i], p2 = lista[i + 1], p3 = lista[Math.min(lista.length - 1, i + 2)];
  return 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (3 * p1 - p0 - 3 * p2 + p3) * f * f * f);
};

/**
 * Un tubo que pasa por `puntos` (una curva suave) con el radio de cada uno en `radios` (o uno para todos): cola, cuello
 * fino, cuernos, garras, patas con codo y rodilla. Radio 0 en un extremo acaba en punta. `lados`: los de la sección (16).
 * `tramos`: anillos a lo largo (6 por punto). `tapas`: cierra los extremos, redondeados; sin ellas queda abierto.
 * `achatado`: el ancho de lado sobre el alto de la sección (1, redonda; 0.6, estrecha de lado). No se retuerce en las curvas.
 */
export const tubo = (
  puntos: P3[],
  radios: number | number[],
  { lados = 16, tramos, tapas = true, achatado = 1 }: { lados?: number; tramos?: number; tapas?: boolean; achatado?: number } = {},
) => {
  if (puntos.length < 2) throw new Error("tubo: hacen falta al menos dos puntos.");
  const rs = puntos.map((_, i) => Math.max(0, typeof radios === "number" ? radios : (radios[Math.min(i, radios.length - 1)] ?? 0)));
  const n = Math.round(Math.min(256, Math.max(1, tramos ?? (puntos.length - 1) * 6)));
  const L = Math.round(Math.min(64, Math.max(3, lados)));
  const curva = new THREE.CatmullRomCurve3(puntos.map((p) => new THREE.Vector3(...p)), false, "centripetal");
  const anillos: Anillo[] = [];
  const lado = new THREE.Vector3();
  const antes = new THREE.Vector3();
  const giro = new THREE.Quaternion();
  const anillo = (c: THREE.Vector3, t: THREE.Vector3, r: number): Anillo => ({ c, u: lado.clone().multiplyScalar(r * achatado), v: t.clone().cross(lado).multiplyScalar(r) });
  // La tapa: dos anillos que se cierran en media esfera y la punta. `s` es -1 al empezar y 1 al acabar.
  const tapa = (c: THREE.Vector3, t: THREE.Vector3, r: number, s: number) => {
    const t_ = [60, 30].map((g) => anillo(c.clone().addScaledVector(t, s * r * Math.sin((g * Math.PI) / 180)), t, r * Math.cos((g * Math.PI) / 180)));
    const punta: Anillo = { c: c.clone().addScaledVector(t, s * r) };
    return s < 0 ? [punta, ...t_] : [...t_.reverse(), punta];
  };
  for (let i = 0; i <= n; i++) {
    const c = curva.getPoint(i / n);
    const t = curva.getTangent(i / n).normalize();
    const r = Math.max(0, entre(rs, (i / n) * (puntos.length - 1)));
    if (i === 0) {
      // El lado de la sección: el horizontal que cruza la curva (o +x, si la curva sube derecha).
      lado.set(0, 1, 0).cross(t);
      if (lado.lengthSq() < 1e-6) lado.set(1, 0, 0);
    } else lado.applyQuaternion(giro.setFromUnitVectors(antes, t));
    lado.addScaledVector(t, -lado.dot(t)).normalize();
    antes.copy(t);
    const extremo = i === 0 || i === n;
    if (extremo && r < 1e-5) anillos.push({ c });
    else if (extremo && tapas) anillos.push(...(i === 0 ? [...tapa(c, t, r, -1), anillo(c, t, r)] : [anillo(c, t, r), ...tapa(c, t, r, 1)]));
    else anillos.push(anillo(c, t, Math.max(r, 1e-5)));
  }
  return coser(anillos, L);
};

/**
 * Lo que tiene eje: gira el `perfil` ([radio, altura], de abajo arriba) alrededor de y. Radio 0 en un extremo lo cierra en
 * punta; si no, con una tapa plana, de canto vivo (ese borde repite sus vértices: con `relieve` se abriría). `curva`: el
 * perfil pasa suave por sus puntos (false: tramos rectos). Lo demás sale de normales suaves; para más cantos vivos,
 * `toCreasedNormals` de three.
 */
export const torno = (perfil: [number, number][], { lados = 32, curva = true }: { lados?: number; curva?: boolean } = {}) => {
  if (perfil.length < 2) throw new Error("torno: hacen falta al menos dos puntos de perfil.");
  let pts = perfil.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y));
  if (pts[0].y > pts[pts.length - 1].y) pts.reverse();
  if (curva && pts.length > 2) pts = new THREE.SplineCurve(pts).getPoints((pts.length - 1) * 6).map((p) => p.set(Math.max(0, p.x), p.y));
  const anillos: Anillo[] = [];
  pts.forEach((p, i) => {
    const c = new THREE.Vector3(0, p.y, 0);
    const extremo = i === 0 || i === pts.length - 1;
    const r = Math.max(p.x, 1e-5);
    const a: Anillo = { c, u: new THREE.Vector3(0, 0, r), v: new THREE.Vector3(r, 0, 0) };
    if (extremo && p.x < 1e-5) anillos.push({ c });
    // La tapa plana lleva su propio anillo en el borde: con uno solo, su normal se promediaba con la de la pared y la
    // tapa se iluminaba como una cúpula.
    else if (extremo) anillos.push(...(i === 0 ? [{ c }, { ...a, canto: true }, a] : [{ ...a, canto: true }, a, { c }]));
    else anillos.push(a);
  });
  return coser(anillos, Math.round(Math.min(96, Math.max(3, lados))));
};

/**
 * Una silueta con grosor: el `contorno` ([x, y], cerrado solo) levantado `fondo` metros en z, centrado, con el canto
 * redondeado `bisel`. `curva`: el contorno pasa suave por sus puntos. Para aletas, crestas, placas, orejas. Es de cantos
 * vivos y trae sus uv: no pasa por `relieve` ni `envolver`.
 */
export const extruir = (contorno: [number, number][], { fondo = 0.2, bisel = 0.02, curva = false }: { fondo?: number; bisel?: number; curva?: boolean } = {}) => {
  if (contorno.length < 3) throw new Error("extruir: hacen falta al menos tres puntos de contorno.");
  let pts = contorno.map(([x, y]) => new THREE.Vector2(x, y));
  // Una curva cerrada por sus puntos, sin repetir el primero al final: ExtrudeGeometry la cierra sola.
  if (curva) pts = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p.x, p.y, 0)), true, "centripetal").getPoints(pts.length * 8).slice(0, -1).map((p) => new THREE.Vector2(p.x, p.y));
  const forma = new THREE.Shape(pts);
  const b = Math.max(0, Math.min(bisel, fondo / 2 - 1e-4));
  const geo = new THREE.ExtrudeGeometry(forma, { depth: fondo - 2 * b, steps: 1, curveSegments: 12, bevelEnabled: b > 0, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 3 });
  geo.translate(0, 0, -(fondo - 2 * b) / 2);
  return geo;
};

const perlin = new ImprovedNoise();

/** Ruido suave entre -1 y 1 en un punto, el mismo en cada render. `escala`: bultos por metro. */
export const ruido = (p: THREE.Vector3 | P3, escala = 1, semilla = 0) => {
  const [x, y, z] = Array.isArray(p) ? p : [p.x, p.y, p.z];
  return perlin.noise(x * escala + semilla * 17.31, y * escala - semilla * 5.77, z * escala + semilla * 29.13);
};

/**
 * Arrugas y bultos: mueve cada vértice por su normal según un ruido. `fuerza`: cuánto, en metros (0.01); `escala`: bultos
 * por metro (8). Cambia la geometría que recibe y la devuelve. Solo para mallas soldadas (`piel`, `tubo`, `torno` sin
 * tapa plana), y antes de `envolver`. Las pieles unidas con `sobre` llevan el mismo (fuerza, escala y semilla) que su
 * padre: mueve hasta 1,5 × fuerza, y lo que las separa bajo la unión son 3 mm.
 */
export const relieve = <G extends THREE.BufferGeometry>(geo: G, { fuerza = 0.01, escala = 8, semilla = 1 }: { fuerza?: number; escala?: number; semilla?: number } = {}) => {
  if (!geo.getAttribute("normal")) geo.computeVertexNormals();
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const nor = geo.getAttribute("normal") as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    p.fromBufferAttribute(pos, i);
    const d = (ruido(p, escala, semilla) + 0.5 * ruido(p, escala * 2.1, semilla + 7)) * fuerza;
    pos.setXYZ(i, p.x + nor.getX(i) * d, p.y + nor.getY(i) * d, p.z + nor.getZ(i) * d);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.boundingBox = geo.boundingSphere = null;
  return geo;
};

/** Un color entre `a` y `b` (t de 0 a 1), para `pintar`. */
export const mezcla = (a: THREE.ColorRepresentation, b: THREE.ColorRepresentation, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), Math.min(1, Math.max(0, t)));

/**
 * Color por vértice: `color(p, n)` da el de cada uno según su punto y su normal (vientre claro donde n.y < 0, lomo oscuro).
 * `p` y `n` se reutilizan: no los guardes. El material lleva `vertexColors` y color blanco. Cambia la geometría y la devuelve.
 */
export const pintar = <G extends THREE.BufferGeometry>(geo: G, color: (p: THREE.Vector3, n: THREE.Vector3) => THREE.ColorRepresentation) => {
  if (!geo.getAttribute("normal")) geo.computeVertexNormals();
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const nor = geo.getAttribute("normal") as THREE.BufferAttribute;
  const datos = new Float32Array(pos.count * 3);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.set(color(p.fromBufferAttribute(pos, i), n.fromBufferAttribute(nor, i)));
    datos[i * 3] = c.r;
    datos[i * 3 + 1] = c.g;
    datos[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(datos, 3));
  return geo;
};

/**
 * Le pone uv a una malla sin ellas, para que una textura (`escamas`) no se estire: cada cara toma las del lado del cubo
 * al que mira. `escala`: repeticiones por metro. Devuelve otra geometría (solo repite vértices donde cambian de lado, con
 * la misma posición y normal): es el último paso, después de `relieve` y `pintar`.
 */
export const envolver = (geo: THREE.BufferGeometry, escala = 1) => {
  if (!geo.getAttribute("normal")) geo.computeVertexNormals();
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const nor = geo.getAttribute("normal") as THREE.BufferAttribute;
  const col = geo.getAttribute("color") as THREE.BufferAttribute | undefined;
  const de = geo.index ? geo.index.array : Array.from({ length: pos.count }, (_, i) => i);
  const nuevo = new Map<number, number>();
  const P: number[] = [], N: number[] = [], C: number[] = [], UV: number[] = [], idx: number[] = [];
  for (let t = 0; t < de.length; t += 3) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 3; k++) {
      x += nor.getX(de[t + k]);
      y += nor.getY(de[t + k]);
      z += nor.getZ(de[t + k]);
    }
    const eje = Math.abs(x) >= Math.abs(y) && Math.abs(x) >= Math.abs(z) ? 0 : Math.abs(y) >= Math.abs(z) ? 1 : 2;
    for (let k = 0; k < 3; k++) {
      const i = de[t + k];
      let j = nuevo.get(i * 3 + eje);
      if (j === undefined) {
        j = P.length / 3;
        nuevo.set(i * 3 + eje, j);
        const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
        P.push(px, py, pz);
        N.push(nor.getX(i), nor.getY(i), nor.getZ(i));
        if (col) C.push(col.getX(i), col.getY(i), col.getZ(i));
        UV.push((eje === 0 ? pz : px) * escala, (eje === 1 ? pz : py) * escala);
      }
      idx.push(j);
    }
  }
  const fuera = new THREE.BufferGeometry();
  fuera.setAttribute("position", new THREE.BufferAttribute(new Float32Array(P), 3));
  fuera.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(N), 3));
  if (col) fuera.setAttribute("color", new THREE.BufferAttribute(new Float32Array(C), 3));
  fuera.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(UV), 2));
  fuera.setIndex(idx);
  return fuera;
};

/** Un número fijo entre 0 y 1 para cada (i, j, semilla), con cuentas de enteros: el mismo en cualquier máquina. */
const fijo = (i: number, j: number, s: number) => {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(s + 1, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const tejidas = new Map<string, Uint8Array>();

/**
 * Una textura de escamas (celdas abultadas con surco entre ellas) para `bumpMap`, que se repite sin corte. `lado`: sus
 * pixeles (256); `celdas`: escamas por lado (24). La malla necesita uv (`envolver(geo, 3)`: tres repeticiones por metro) y
 * el material un `bumpScale` (de 1 a 4).
 */
export const escamas = ({ lado = 256, celdas = 24, semilla = 1 }: { lado?: number; celdas?: number; semilla?: number } = {}) => {
  const L = Math.round(Math.min(512, Math.max(16, lado)));
  const N = Math.round(Math.min(L / 4, Math.max(2, celdas)));
  const clave = `${L},${N},${semilla}`;
  let datos = tejidas.get(clave);
  if (!datos) {
    datos = new Uint8Array(L * L * 4);
    for (let y = 0; y < L; y++)
      for (let x = 0; x < L; x++) {
        const px = ((x + 0.5) / L) * N, py = ((y + 0.5) / L) * N;
        const ci = Math.floor(px), cj = Math.floor(py);
        // Las dos semillas de celda más cercanas: el surco está donde quedan igual de lejos.
        let d1 = 9, d2 = 9;
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const i = (((ci + di) % N) + N) % N, j = (((cj + dj) % N) + N) % N;
            const d = Math.hypot(ci + di + 0.15 + 0.7 * fijo(i, j, semilla) - px, cj + dj + 0.15 + 0.7 * fijo(j, i, semilla + 101) - py);
            if (d < d1) [d1, d2] = [d, d1];
            else if (d < d2) d2 = d;
          }
        const s = Math.min(1, Math.max(0, (d2 - d1 - 0.02) / 0.28));
        const alto = Math.round(255 * s * s * (3 - 2 * s) * (1 - 0.35 * Math.min(1, d1)));
        datos.set([alto, alto, alto, 255], (y * L + x) * 4);
      }
    if (tejidas.size >= 8) tejidas.delete(tejidas.keys().next().value as string);
    tejidas.set(clave, datos);
  }
  const t = new THREE.DataTexture(datos, L, L);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
};
