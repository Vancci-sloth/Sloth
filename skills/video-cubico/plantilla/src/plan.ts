// Lo que dibuja el video: src/datos/plan.json, que escribe hacer.py desde momentos.json y la voz. Nada de aquí se
// escribe a mano en un video: lo que cambia de un video a otro está en el plan.
import plan from "./datos/plan.json";

export type Paleta = {
  cielo: string;
  bruma: string;
  pasto: string;
  tierra: string;
  piedra: string;
  arena: string;
  nieve: string;
  agua: string;
  madera: string;
  hojas: string;
  tablas: string;
  teja: string;
  acento: string;
  texto: string;
};

export type PersonajeDatos = { id: string; nombre?: string; piel: string; ropa: string; pelo: string; pantalon: string };

/** Lo que pasa en una palabra: `desde` es el cuadro en que se dice. */
export type Momento = {
  desde: number;
  en: string;
  quien?: string;
  hace?: string;
  construye?: string;
  modelo?: string;
  props?: Record<string, unknown>;
  alto?: number;
  texto?: string;
  camara?: "cerca" | "lejos";
};

export type Palabra = { w: string; s: number; e: number };

export type Plan = {
  formato: "vertical" | "horizontal";
  fps: number;
  duracion: number;
  titulo: string;
  semilla: number;
  paleta: Paleta;
  personajes: PersonajeDatos[];
  momentos: Momento[];
  palabras: Palabra[];
  /** Cuántos cuadros dura cada cosa: los mismos con que hacer.py pone los sonidos. */
  ritmo: { construye: number; camina: number; aparece: number; vuelo: number; accion: number };
  audio: string | null;
};

export const PLAN = plan as unknown as Plan;
export const HORIZONTAL = PLAN.formato === "horizontal";
export const ANCHO = HORIZONTAL ? 1920 : 1080;
export const ALTO = HORIZONTAL ? 1080 : 1920;
export const FPS = PLAN.fps;
export const PAL = PLAN.paleta;

/** Un número fijo por texto y semilla: lo que parece al azar sale igual en cada render. */
export const azar = (semilla: number) => {
  let s = (semilla * 2654435761) >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 100000) / 100000;
  };
};

/** Mezcla dos colores #rrggbb: `t` = 0 es `a`, 1 es `b`. */
export const mezcla = (a: string, b: string, t: number) => {
  const c = (h: string, i: number) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16);
  return "#" + [0, 1, 2].map((i) => Math.round(c(a, i) + (c(b, i) - c(a, i)) * t).toString(16).padStart(2, "0")).join("");
};

/** De 0 a 1 entre dos cuadros, suave en las puntas. */
export const tramo = (f: number, desde: number, dura: number) => {
  const t = Math.min(1, Math.max(0, (f - desde) / Math.max(1, dura)));
  return t * t * (3 - 2 * t);
};
