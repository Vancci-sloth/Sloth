// El mapa del mundo de bloques: un islote de 48 × 48 bloques con seis lugares (el pueblo al centro, el lago al oeste
// con su playa, el monte al norte, el bosque al noreste y el campo al sureste). Un bloque mide 1; la cima de una columna
// de altura h está en y = h. Todo sale de la semilla del video: el mismo plan da el mismo mundo.
import { HORIZONTAL, PLAN, azar } from "../plan";

export const LADO = 48;
export const AGUA = 2.45; // la superficie del agua: las columnas de altura 2 o menos quedan bajo ella

export type Lugar = { x: number; z: number; azimut: number; alto?: number; radio: number };

/** Dónde está cada lugar y desde qué lado lo mira la cámara (azimut en grados, 0 = desde +z). */
export const LUGARES: Record<string, Lugar> = {
  pueblo: { x: 0, z: 1, azimut: 20, radio: 5.5 },
  lago: { x: -13, z: 0, azimut: 70, radio: 6 },
  playa: { x: -7, z: 8, azimut: 35, radio: 3.5 },
  monte: { x: -3, z: -14, azimut: 10, alto: 8, radio: 3.5 },
  bosque: { x: 12, z: -9, azimut: -25, radio: 4.5 },
  campo: { x: 12, z: 10, azimut: -30, radio: 5 },
};

export type Tipo = "pasto" | "tierra" | "piedra" | "arena" | "nieve" | "madera" | "hojas" | "tablas" | "teja" | "ventana";

const hash = (x: number, z: number, s: number) => {
  let h = (x * 374761393 + z * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

const suave = (t: number) => t * t * (3 - 2 * t);

/** Ruido de valor: colinas suaves, de 0 a 1. */
const ruido = (x: number, z: number, escala: number, s: number) => {
  const gx = x / escala;
  const gz = z / escala;
  const x0 = Math.floor(gx);
  const z0 = Math.floor(gz);
  const fx = suave(gx - x0);
  const fz = suave(gz - z0);
  const a = hash(x0, z0, s) + (hash(x0 + 1, z0, s) - hash(x0, z0, s)) * fx;
  const b = hash(x0, z0 + 1, s) + (hash(x0 + 1, z0 + 1, s) - hash(x0, z0 + 1, s)) * fx;
  return a + (b - a) * fz;
};

const S = PLAN.semilla;
const dist = (x: number, z: number, l: Lugar) => Math.hypot(x - l.x, z - l.z);

/** La altura de la columna (x, z): un número entero de bloques. */
export const altura = (x: number, z: number): number => {
  const borde = Math.max(Math.abs(x), Math.abs(z)) / (LADO / 2);
  let h = 3 + ruido(x, z, 7, S) * 2.2 + ruido(x, z, 3, S + 1) * 0.8;
  // El monte: sube hacia el norte con su cima detrás del rellano.
  const m = LUGARES.monte;
  const dm = Math.hypot(x - m.x, (z - (m.z - 3)) * 1.15);
  h += Math.max(0, 11 - dm * 1.25);
  // El lago: una taza bajo el agua.
  const dl = dist(x, z, LUGARES.lago);
  if (dl < 7.5) h = Math.min(h, 1 + Math.max(0, dl - 5.2) * 1.1);
  // Los lugares planos, para que lo que se pone ahí se pare en el piso; el borde se funde con el terreno.
  for (const [nombre, l] of Object.entries(LUGARES)) {
    if (nombre === "lago") continue;
    const d = dist(x, z, l);
    const piso = l.alto ?? 3;
    if (d < l.radio) h = piso;
    else if (d < l.radio + 3) h = piso + (h - piso) * ((d - l.radio) / 3);
  }
  // Fuera del islote, el mar.
  if (borde > 0.86) h = Math.min(h, 1 + (1 - borde) * 20);
  return Math.max(0, Math.round(h));
};

/** El tipo de bloque de la cima: arena junto al agua y en la playa, piedra y nieve en lo alto. */
export const cima = (x: number, z: number, h: number): Tipo => {
  if (h <= 3 && (dist(x, z, LUGARES.lago) < 8.6 || dist(x, z, LUGARES.playa) < LUGARES.playa.radio + 1.5)) return "arena";
  if (h <= 2) return "arena";
  if (h >= 11) return "nieve";
  if (h >= 8 && hash(x, z, S + 5) > 0.35 && dist(x, z, LUGARES.monte) > LUGARES.monte.radio) return "piedra";
  return "pasto";
};

export type Bloque = { x: number; y: number; z: number; tipo: Tipo };

/** Los árboles del mundo (sin contar los que se construyen): muchos en el bosque, algunos sueltos. */
export const ARBOLES: { x: number; z: number; alto: number }[] = (() => {
  const r = azar(S + 11);
  const lista: { x: number; z: number; alto: number }[] = [];
  // Por donde la cámara mira cada lugar no crece nada: un árbol ahí taparía la toma.
  const enLaToma = (x: number, z: number) =>
    Object.values(LUGARES).some((l) => {
      const d = dist(x, z, l);
      const a = (l.azimut * Math.PI) / 180;
      return d < 20 && ((x - l.x) * Math.sin(a) + (z - l.z) * Math.cos(a)) / Math.max(d, 0.01) > 0.6;
    });
  const libre = (x: number, z: number) =>
    !enLaToma(x, z) &&
    Object.entries(LUGARES).every(([n, l]) => dist(x, z, l) > l.radio + (n === "bosque" ? 0.5 : 1.5)) &&
    lista.every((a) => Math.hypot(a.x - x, a.z - z) > 2.6);
  for (let i = 0; i < 400 && lista.length < 46; i++) {
    const x = Math.round((r() - 0.5) * (LADO - 10));
    const z = Math.round((r() - 0.5) * (LADO - 10));
    const h = altura(x, z);
    if (h < 3 || h > 8 || cima(x, z, h) !== "pasto" || !libre(x, z)) continue;
    const enBosque = dist(x, z, LUGARES.bosque) < LUGARES.bosque.radio + 6;
    if (!enBosque && r() > 0.22) continue;
    lista.push({ x, z, alto: 3 + Math.floor(r() * 2) });
  }
  return lista;
})();

/** Un árbol: tronco de madera y copa de hojas en escalones (no una esfera: bloques). Relativo a su pie. */
export const arbol = (alto: number): Bloque[] => {
  const b: Bloque[] = [];
  for (let y = 0; y < alto; y++) b.push({ x: 0, y, z: 0, tipo: "madera" });
  for (let y = alto - 1; y <= alto + 1; y++) {
    const r = y === alto + 1 ? 1 : 2;
    for (let x = -r; x <= r; x++)
      for (let z = -r; z <= r; z++) {
        if (Math.abs(x) === r && Math.abs(z) === r && r > 1) continue;
        if (x === 0 && z === 0 && y < alto) continue;
        b.push({ x, y, z, tipo: "hojas" });
      }
  }
  b.push({ x: 0, y: alto + 2, z: 0, tipo: "hojas" });
  return b;
};

/** Todos los bloques del terreno y de los árboles, sin los que no se ven (rodeados por todos lados). */
export const BLOQUES: Bloque[] = (() => {
  const b: Bloque[] = [];
  const mitad = LADO / 2;
  const h = (x: number, z: number) => (Math.abs(x) >= mitad || Math.abs(z) >= mitad ? 0 : altura(x, z));
  for (let x = -mitad; x < mitad; x++) {
    for (let z = -mitad; z < mitad; z++) {
      const alto = h(x, z);
      if (alto <= 0) continue;
      const vecino = Math.min(h(x + 1, z), h(x - 1, z), h(x, z + 1), h(x, z - 1));
      const desde = Math.max(0, Math.min(alto - 1, vecino));
      const tope = cima(x, z, alto);
      for (let y = desde; y < alto; y++) {
        const tipo: Tipo = y === alto - 1 ? tope : tope === "arena" ? "arena" : alto - y > 3 || tope === "piedra" || tope === "nieve" ? "piedra" : "tierra";
        b.push({ x, y, z, tipo });
      }
    }
  }
  for (const a of ARBOLES) {
    const base = altura(a.x, a.z);
    for (const p of arbol(a.alto)) b.push({ x: a.x + p.x, y: base + p.y, z: a.z + p.z, tipo: p.tipo });
  }
  return b;
})();

/**
 * Dónde va lo que entra en un lugar, visto desde su cámara: los personajes delante, los modelos en medio y lo que se
 * construye detrás, de un lado y del otro según cuántos haya. Devuelve el punto en el piso (x, y, z) y hacia dónde mira
 * (radianes, de frente a la cámara).
 */
export const hueco = (lugar: string, fila: "personaje" | "modelo" | "obra", n: number): { p: [number, number, number]; giro: number } => {
  const l = LUGARES[lugar] ?? LUGARES.pueblo;
  const a = (l.azimut * Math.PI) / 180;
  const frente: [number, number] = [Math.sin(a), Math.cos(a)];
  const lado: [number, number] = [Math.cos(a), -Math.sin(a)];
  const fondo = { personaje: 1.2, modelo: -0.6, obra: -3.4 }[fila];
  const lados = {
    personaje: [0, -1.5, 1.5, -3],
    modelo: [1.8, -1.9, 3.6, -3.6],
    obra: [-2.4, 2.8, 0, 5],
  }[fila];
  // En vertical cabe menos a lo ancho: todo más junto.
  const l2 = lados[n % lados.length] * (HORIZONTAL ? 1 : 0.68);
  const x = l.x + frente[0] * fondo + lado[0] * l2;
  const z = l.z + frente[1] * fondo + lado[1] * l2;
  return { p: [x, l.alto ?? 3, z], giro: a };
};
