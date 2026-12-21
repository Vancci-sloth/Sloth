// Las texturas de los bloques, pintadas en un lienzo de 12 × 12 píxeles con los colores de la paleta del video y
// dibujadas sin suavizar: píxeles grandes. El sello del estilo es el bisel de un píxel (claro arriba a la izquierda,
// oscuro abajo a la derecha) y unas pocas motas de tres tonos; nada de vetas ni de dibujos de otros juegos.
import * as THREE from "three";
import { PAL, mezcla } from "../plan";
import type { Tipo } from "./terreno";

const N = 12;

const hash = (x: number, y: number, s: number) => {
  let h = (x * 73856093) ^ (y * 19349663) ^ (s * 83492791);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};

type Pintor = (x: number, y: number) => string;

const lienzo = (pintar: Pintor): THREE.CanvasTexture => {
  const c = document.createElement("canvas");
  c.width = N;
  c.height = N;
  const g = c.getContext("2d")!;
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      g.fillStyle = pintar(x, y);
      g.fillRect(x, y, 1, 1);
    }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

/** Un color con motas y el bisel de un píxel. `motas`: cuánto varía (0 a 1). */
const bloque = (color: string, s: number, motas = 0.5, bisel = true): Pintor => (x, y) => {
  const r = hash(x, y, s);
  let c = r < 0.14 * motas ? mezcla(color, "#000000", 0.07) : r > 1 - 0.12 * motas ? mezcla(color, "#ffffff", 0.1) : color;
  if (bisel && (x === 0 || y === 0)) c = mezcla(c, "#ffffff", 0.26);
  if (bisel && (x === N - 1 || y === N - 1)) c = mezcla(c, "#000000", 0.22);
  return c;
};

const tablas = (color: string, s: number): Pintor => (x, y) => {
  const fila = Math.floor(y / 4);
  const junta = y % 4 === 3 || (x + fila * 5) % 12 === 0;
  return junta ? mezcla(color, "#000000", 0.3) : bloque(color, s + fila, 0.4, false)(x, y);
};

const teja = (color: string, s: number): Pintor => (x, y) => {
  const borde = y % 3 === 2 || (x + (Math.floor(y / 3) % 2) * 3) % 6 === 0;
  return borde ? mezcla(color, "#000000", 0.28) : bloque(color, s, 0.3, false)(x, y);
};

const ventana = (marco: string): Pintor => (x, y) => {
  if (x <= 1 || y <= 1 || x >= N - 2 || y >= N - 2 || x === 6 || y === 6) return mezcla(marco, "#000000", 0.1);
  return mezcla(PAL.cielo, "#ffffff", x + y < 10 ? 0.55 : 0.2);
};

const tronco = (color: string, s: number): Pintor => (x, y) => {
  const veta = x % 4 === 1 ? 0.16 : 0;
  return mezcla(bloque(color, s, 0.4, false)(x, y), "#000000", veta);
};

export type Caras = { lado: THREE.Texture; arriba: THREE.Texture; abajo: THREE.Texture };

let cache: Record<Tipo, Caras> | null = null;

/** Las tres caras (lado, arriba, abajo) de cada tipo de bloque. */
export const texturas = (): Record<Tipo, Caras> => {
  if (cache) return cache;
  const igual = (p: Pintor): Caras => {
    const t = lienzo(p);
    return { lado: t, arriba: t, abajo: t };
  };
  const pastoLado = lienzo(bloque(mezcla(PAL.pasto, PAL.tierra, 0.35), 3, 0.6));
  cache = {
    pasto: { lado: pastoLado, arriba: lienzo(bloque(PAL.pasto, 1, 0.7)), abajo: lienzo(bloque(PAL.tierra, 2)) },
    tierra: igual(bloque(PAL.tierra, 2)),
    piedra: igual(bloque(PAL.piedra, 4, 0.8)),
    arena: igual(bloque(PAL.arena, 5, 0.6)),
    nieve: { lado: lienzo(bloque(mezcla(PAL.nieve, PAL.piedra, 0.25), 6)), arriba: lienzo(bloque(PAL.nieve, 7, 0.3)), abajo: lienzo(bloque(PAL.piedra, 4)) },
    madera: { lado: lienzo(tronco(PAL.madera, 8)), arriba: lienzo(bloque(mezcla(PAL.madera, "#ffffff", 0.25), 9)), abajo: lienzo(bloque(mezcla(PAL.madera, "#ffffff", 0.25), 9)) },
    hojas: igual(bloque(PAL.hojas, 10, 1)),
    tablas: igual(tablas(PAL.tablas, 11)),
    teja: igual(teja(PAL.teja, 12)),
    ventana: igual(ventana(PAL.tablas)),
  };
  return cache;
};

/** Una cara de personaje u objeto: un lienzo de píxeles que se pinta con una función. */
export const pixeles = (ancho: number, alto: number, pintar: (x: number, y: number) => string | null): THREE.CanvasTexture => {
  const c = document.createElement("canvas");
  c.width = ancho;
  c.height = alto;
  const g = c.getContext("2d")!;
  for (let y = 0; y < alto; y++)
    for (let x = 0; x < ancho; x++) {
      const color = pintar(x, y);
      if (!color) continue;
      g.fillStyle = color;
      g.fillRect(x, y, 1, 1);
    }
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};
