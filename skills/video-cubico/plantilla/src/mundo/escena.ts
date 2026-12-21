// El director: de los momentos del plan saca quién está dónde, qué se construye, qué modelo entra y adónde mira la
// cámara en cada cuadro. Determinista: el mismo plan da el mismo video.
import * as THREE from "three";
import { HORIZONTAL, PLAN } from "../plan";
import { BLOQUES, LUGARES, hueco } from "./terreno";

/** Lo más alto de cada columna (terreno y árboles): la cámara nunca pasa por debajo ni mira a través. */
const TECHO = new Map<string, number>();
for (const b of BLOQUES) TECHO.set(`${b.x},${b.z}`, Math.max(TECHO.get(`${b.x},${b.z}`) ?? 0, b.y + 1));
const techo = (x: number, z: number) => TECHO.get(`${Math.floor(x)},${Math.floor(z)}`) ?? 0;

const R = PLAN.ritmo;

export type Tramo = { desde: number; lugar: string; p: [number, number, number]; giro: number; llega: "camina" | "cae" | "queda"; de?: [number, number, number]; hace?: string };
export type Obra = { tipo: string; desde: number; p: [number, number, number]; giro: number; lugar: string };
export type ModeloEnEscena = { id: string; desde: number; p: [number, number, number]; giro: number; props: Record<string, unknown>; alto: number; lugar: string };
export type Toma = { desde: number; lugar: string; mira: THREE.Vector3; distancia: number; alto: number; azimut: number; todo: boolean };

const huecos: Record<string, number> = {};
const siguiente = (lugar: string, fila: string) => {
  const k = `${lugar}/${fila}`;
  huecos[k] = (huecos[k] ?? -1) + 1;
  return huecos[k];
};

export const TRAMOS: Record<string, Tramo[]> = {};
export const OBRAS: Obra[] = [];
export const MODELOS_EN_ESCENA: ModeloEnEscena[] = [];
export const TOMAS: Toma[] = [];
/** Quién habla en cada momento (el último `quien`): a ese se le mueve la boca mientras suena la voz. */
export const HABLA: { desde: number; quien: string }[] = [];

const lejos = HORIZONTAL ? 1 : 1.32;

(() => {
  let lugar = "pueblo";
  for (const m of PLAN.momentos) {
    if (m.en) lugar = m.en;
    const todo = lugar === "todo";
    let foco: [number, number, number] | null = null;
    let distancia = 10;
    if (m.quien && !todo) {
      const lista = (TRAMOS[m.quien] ??= []);
      const ultimo = lista.at(-1);
      if (ultimo && ultimo.lugar === lugar) {
        lista.push({ ...ultimo, desde: m.desde, llega: "queda", hace: m.hace, de: undefined });
      } else {
        const h = hueco(lugar, "personaje", siguiente(lugar, "personaje"));
        const camina = m.hace === "camina";
        // Entra caminando desde un lado (cuatro bloques a su izquierda) o cae del cielo con un rebote.
        const de: [number, number, number] = camina ? [h.p[0] - Math.cos(h.giro) * 4, h.p[1], h.p[2] + Math.sin(h.giro) * 4] : [h.p[0], h.p[1] + 5, h.p[2]];
        lista.push({ desde: m.desde, lugar, p: h.p, giro: h.giro, llega: camina ? "camina" : "cae", de, hace: camina ? undefined : m.hace });
      }
      HABLA.push({ desde: m.desde, quien: m.quien });
      foco = lista.at(-1)!.p;
      distancia = 6.2;
    }
    if (m.construye && !todo) {
      const h = hueco(lugar, "obra", siguiente(lugar, "obra"));
      OBRAS.push({ tipo: m.construye, desde: m.desde, p: [Math.round(h.p[0]), h.p[1], Math.round(h.p[2])], giro: h.giro, lugar });
      foco = [Math.round(h.p[0]), h.p[1] + 1.5, Math.round(h.p[2])];
      distancia = 11;
    }
    if (m.modelo && !todo) {
      const h = hueco(lugar, "modelo", siguiente(lugar, "modelo"));
      MODELOS_EN_ESCENA.push({ id: m.modelo, desde: m.desde, p: h.p, giro: h.giro, props: m.props ?? {}, alto: m.alto ?? 1.5, lugar });
      foco = h.p;
      distancia = 7;
    }
    const l = LUGARES[lugar] ?? LUGARES.pueblo;
    const previa = TOMAS.at(-1);
    if (!foco && previa && previa.lugar === lugar && !m.camara) continue; // nada nuevo que mirar: la cámara sigue
    const base = foco ?? [l.x, l.alto ?? 3, l.z];
    const k = m.camara === "cerca" ? 0.62 : m.camara === "lejos" ? 1.7 : 1;
    TOMAS.push(
      todo
        ? { desde: m.desde, lugar, mira: new THREE.Vector3(0, 4, -3), distancia: 44 * lejos, alto: 0.78, azimut: 30, todo: true }
        : { desde: m.desde, lugar, mira: new THREE.Vector3(base[0], base[1] + 0.9, base[2]), distancia: distancia * k * lejos, alto: 0.42, azimut: l.azimut, todo: false },
    );
  }
  if (!TOMAS.length) TOMAS.push({ desde: 0, lugar: "pueblo", mira: new THREE.Vector3(0, 4, 1), distancia: 12 * lejos, alto: 0.42, azimut: 20, todo: false });
})();

const suave = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Dónde va la cámara en el segundo `seg` de una toma, con su giro extra y su altura: se mece despacio alrededor de lo que mira. */
const situar = (t: Toma, seg: number, i: number, extra: number, alto: number) => {
  const giro = t.todo ? t.azimut + seg * 7 : t.azimut + extra + (i % 2 ? -1 : 1) * Math.min(seg, 6) * 2.2;
  const a = (giro * Math.PI) / 180;
  const d = t.distancia * (t.todo ? 1 : 1 - Math.min(seg, 5) * 0.012);
  const horizontal = Math.cos(alto) * d;
  return new THREE.Vector3(t.mira.x + Math.sin(a) * horizontal, t.mira.y + Math.sin(alto) * d, t.mira.z + Math.cos(a) * horizontal);
};

/** Que ningún bloque se meta entre la cámara y lo que mira. Cerca de la lente pide más aire: un bloque a un metro tapa medio cuadro. */
const libre = (mira: THREE.Vector3, pos: THREE.Vector3) => {
  const lado = new THREE.Vector3(pos.z - mira.z, 0, mira.x - pos.x).normalize();
  for (let k = 0.18; k <= 1.001; k += 0.04) {
    const q = mira.clone().lerp(pos, k);
    const aire = 0.6 + 1.8 * k * k;
    if (q.y < techo(q.x, q.z) + aire) return false;
    // Lo que queda a los lados de la lente también se ve enorme: un árbol junto a la cámara tapa medio cuadro.
    if (k > 0.55) {
      const ancho = (HORIZONTAL ? 4.2 : 2.6) * (k - 0.55);
      for (const s of [-1, 1]) {
        const p = q.clone().addScaledVector(lado, s * ancho);
        if (q.y < techo(p.x, p.z) + aire * 0.6) return false;
      }
    }
  }
  return true;
};

/** El ángulo de cada toma se elige una vez, libre durante todo su vaivén, para que la cámara no brinque entre cuadros:
 * primero girando alrededor de lo que mira (poco, que los personajes miran a la toma) y, si no basta, subiendo. */
const GIROS = [0, 20, -20, 40, -40, 60, -60];
const AJUSTE = new Map<number, { extra: number; alto: number }>();
const ajuste = (t: Toma, i: number) => {
  let a = AJUSTE.get(i);
  if (a) return a;
  a = { extra: 0, alto: t.todo ? t.alto : 1.25 };
  busca: for (let alto = t.alto; !t.todo && alto <= 1.25; alto += 0.08)
    for (const extra of GIROS)
      if ([0, 1.5, 3, 4.5, 6].every((seg) => libre(t.mira, situar(t, seg, i, extra, alto)))) {
        a = { extra, alto };
        break busca;
      }
  AJUSTE.set(i, a);
  return a;
};

const pose = (t: Toma, f: number, i: number) => {
  const { extra, alto } = ajuste(t, i);
  return { pos: situar(t, (f - t.desde) / PLAN.fps, i, extra, alto), mira: t.mira.clone() };
};

/** La cámara en el cuadro `f`: la toma de ahora y, al cambiar, el viaje desde la anterior (en arco si cambia de lugar). */
export const camaraEn = (f: number) => {
  let i = 0;
  for (let k = 0; k < TOMAS.length; k++) if (TOMAS[k].desde - viaje(k) * 0.8 <= f) i = k;
  const ahora = pose(TOMAS[i], f, i);
  if (i === 0) return ahora;
  const dura = viaje(i);
  const empieza = TOMAS[i].desde - dura * 0.8;
  const t = suave((f - empieza) / dura);
  if (t >= 1) return ahora;
  const antes = pose(TOMAS[i - 1], f, i - 1);
  const pos = antes.pos.clone().lerp(ahora.pos, t);
  const mira = antes.mira.clone().lerp(ahora.mira, t);
  if (TOMAS[i].lugar !== TOMAS[i - 1].lugar) pos.y += Math.sin(Math.PI * t) * Math.min(8, antes.mira.distanceTo(ahora.mira) * 0.25);
  return { pos, mira };
};

/** Cuántos cuadros tarda en llegar a la toma `i`: un vuelo entre lugares, un paso corto dentro del mismo. */
function viaje(i: number) {
  if (i === 0) return 1;
  const mismo = TOMAS[i].lugar === TOMAS[i - 1].lugar;
  const hueco_ = TOMAS[i].desde - TOMAS[i - 1].desde;
  return Math.max(8, Math.min(mismo ? 20 : R.vuelo, Math.round(hueco_ * 0.9)));
}
