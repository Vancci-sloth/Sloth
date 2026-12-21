// Un personaje cúbico del estilo: cabezón (la cabeza es casi la mitad de su alto, 1,45 bloques), cuerpo corto, brazos
// y piernas chicos, la cara pintada en 8 × 8 píxeles con ojos de dos píxeles, chapas y una boca que se abre al hablar.
// Sus colores son los del plan. Camina, cae del cielo, saluda, salta, señala, celebra y piensa; todo sale del cuadro.
import React, { useMemo } from "react";
import { useCurrentFrame } from "remotion";
import * as THREE from "three";
import { PLAN, mezcla, type PersonajeDatos } from "../plan";
import { HABLA, TRAMOS, type Tramo } from "./escena";
import { pixeles } from "./texturas";

const R = PLAN.ritmo;
const FPS = PLAN.fps;

type Caras = { frente: THREE.Texture[]; lado: THREE.Texture; atras: THREE.Texture; arriba: THREE.Texture; abajo: THREE.Texture };

const cara = (d: PersonajeDatos, boca: "cerrada" | "abierta", parpado: boolean) =>
  pixeles(8, 8, (x, y) => {
    if (y === 0 || (y === 1 && (x < 2 || x > 5 || x === 3))) return d.pelo;
    if (y === 1) return mezcla(d.pelo, d.piel, 0.35);
    if (parpado && y === 4 && (x === 2 || x === 5)) return mezcla(d.piel, "#000000", 0.45);
    if (!parpado && (y === 3 || y === 4) && (x === 2 || x === 5)) return y === 3 ? "#1d1a24" : "#2c2838";
    if (y === 5 && (x === 1 || x === 6)) return mezcla(d.piel, "#ff6f7d", 0.45);
    if (boca === "cerrada" && y === 6 && (x === 3 || x === 4)) return mezcla(d.piel, "#5a2a2a", 0.7);
    if (boca === "abierta" && y === 6 && x >= 3 && x <= 4) return "#5a2230";
    if (boca === "abierta" && y === 7 && x >= 3 && x <= 4) return "#d9555f";
    return d.piel;
  });

const caras = (d: PersonajeDatos): Caras => ({
  frente: [cara(d, "cerrada", false), cara(d, "abierta", false), cara(d, "cerrada", true)],
  lado: pixeles(8, 8, (x, y) => (y < 3 || (y < 5 && x > 4) ? d.pelo : d.piel)),
  atras: pixeles(8, 8, (_x, y) => (y < 6 ? d.pelo : mezcla(d.pelo, d.piel, 0.5))),
  arriba: pixeles(8, 8, (x, y) => ((x + y) % 5 === 0 ? mezcla(d.pelo, "#ffffff", 0.12) : d.pelo)),
  abajo: pixeles(8, 8, () => d.piel),
});

const ropa = (d: PersonajeDatos) =>
  pixeles(8, 8, (x, y) => {
    if (y === 0 && x > 1 && x < 6) return mezcla(d.ropa, "#ffffff", 0.35);
    if (y === 6) return mezcla(d.pantalon, "#000000", 0.25);
    if (y === 7) return d.pantalon;
    if (x === 0 || x === 7) return mezcla(d.ropa, "#000000", 0.18);
    return d.ropa;
  });

const brazo = (d: PersonajeDatos) => pixeles(4, 8, (_x, y) => (y >= 6 ? d.piel : y === 5 ? mezcla(d.ropa, "#000000", 0.2) : d.ropa));
const pierna = (d: PersonajeDatos) => pixeles(4, 8, (_x, y) => (y >= 6 ? mezcla(d.pantalon, "#000000", 0.45) : d.pantalon));

const mats = (t: THREE.Texture) => new THREE.MeshLambertMaterial({ map: t });

/** La pose en un cuadro: dónde está, hacia dónde mira y cuánto gira cada parte (radianes). */
const poseEn = (lista: Tramo[], f: number) => {
  let i = -1;
  for (let k = 0; k < lista.length; k++) if (lista[k].desde <= f) i = k;
  if (i < 0) return null;
  const t = lista[i];
  // Cómo llegó a donde está: el último tramo antes de este que no fue quedarse.
  let j = i;
  while (j > 0 && lista[j].llega === "queda") j--;
  const llegada = lista[j];
  const desde = llegada.desde;
  const s = (f - desde) / FPS;
  const p = new THREE.Vector3(...t.p);
  let giro = t.giro;
  let piernas = 0;
  let brazos = [0, 0];
  let brazosZ = [0, 0];
  let cabeza = [0, 0];
  let salto = 0;
  let aplasta = 1;
  // Respira: medio centímetro arriba y abajo, a pasos (steps), sin gastar en lo que no se ve.
  const respira = Math.sin((Math.floor(f / 3) * 3 * 2 * Math.PI) / (FPS * 2.4)) * 0.012;
  if (llegada.llega === "camina" && f < desde + R.camina && llegada.de) {
    const k = (f - desde) / R.camina;
    const e = k < 0.85 ? k / 0.85 : 1;
    p.lerpVectors(new THREE.Vector3(...llegada.de), new THREE.Vector3(...llegada.p), e);
    const fase = (f - desde) * 0.42;
    piernas = Math.sin(fase) * 0.7 * (k < 0.85 ? 1 : 0);
    brazos = [-piernas * 0.8, piernas * 0.8];
    salto = Math.abs(Math.sin(fase)) * 0.06 * (k < 0.85 ? 1 : 0);
    if (k < 0.85) giro = t.giro + Math.PI / 2; // de perfil mientras camina hacia su sitio
    else giro = t.giro + (Math.PI / 2) * (1 - (k - 0.85) / 0.15);
  } else if (llegada.llega === "cae" && f < desde + 16 && llegada.de) {
    const k = Math.min(1, (f - desde) / 10);
    p.y = llegada.de[1] + (llegada.p[1] - llegada.de[1]) * k * k;
    brazosZ = [-1.2, 1.2];
    if (f >= desde + 10) {
      const r = (f - desde - 10) / 6;
      aplasta = 1 - Math.sin(Math.PI * r) * 0.22;
      brazosZ = [-1.2 * (1 - r), 1.2 * (1 - r)];
    }
  }
  // La acción del momento (la de `hace`), después de llegar.
  const accion = t.hace && t.hace !== "camina" ? t.hace : undefined;
  const inicioAccion = t.llega === "queda" ? t.desde : t.desde + (t.llega === "cae" ? 16 : 0);
  const a = (f - inicioAccion) / FPS;
  if (accion && f >= inicioAccion && f < inicioAccion + R.accion) {
    const w = Math.sin(Math.min(1, (f - inicioAccion) / 6) * (Math.PI / 2)) * Math.sin(Math.min(1, (inicioAccion + R.accion - f) / 6) * (Math.PI / 2));
    if (accion === "saluda") {
      brazosZ = [brazosZ[0], 2.6 * w];
      brazos = [0, Math.sin(a * 16) * 0.35 * w];
      cabeza = [0, 0.15 * w];
    } else if (accion === "salta" || accion === "celebra") {
      const ciclo = (a * 2.2) % 1;
      salto = Math.sin(Math.PI * ciclo) * (accion === "salta" ? 0.75 : 0.5) * w;
      aplasta = ciclo < 0.08 || ciclo > 0.92 ? 0.88 : 1;
      if (accion === "celebra") brazosZ = [-2.7 * w, 2.7 * w];
    } else if (accion === "senala") {
      brazos = [0, 1.5 * w];
      cabeza = [0, -0.25 * w];
    } else if (accion === "piensa") {
      brazos = [0, 2.4 * w];
      brazosZ = [0, 0.35 * w];
      cabeza = [0.15 * w, 0.2 * w];
    } else if (accion === "habla") {
      cabeza = [Math.sin(a * 5) * 0.06 * w, Math.sin(a * 3) * 0.1 * w];
      brazos = [Math.sin(a * 4) * 0.25 * w, -Math.sin(a * 4) * 0.25 * w];
    }
  }
  p.y += salto + respira;
  return { p, giro, piernas, brazos, brazosZ, cabeza, aplasta, s };
};

/** Si mueve la boca en este cuadro: es el último que habló y suena una palabra (abre y cierra cada 4 cuadros). */
const bocaAbierta = (id: string, f: number) => {
  let quien = "";
  for (const h of HABLA) if (h.desde <= f) quien = h.quien;
  if (quien !== id) return false;
  const t = f / FPS;
  const suena = PLAN.palabras.some((w) => t >= w.s && t <= w.e);
  return suena && Math.floor(f / 4) % 2 === 0;
};

export const Personaje: React.FC<{ datos: PersonajeDatos }> = ({ datos }) => {
  const f = useCurrentFrame();
  const m = useMemo(() => {
    const c = caras(datos);
    const cabeza = [mats(c.lado), mats(c.lado), mats(c.arriba), mats(c.abajo), mats(c.frente[0]), mats(c.atras)];
    const r = mats(ropa(datos));
    const b = mats(brazo(datos));
    const p = mats(pierna(datos));
    return { c, cabeza, r, b, p };
  }, [datos]);
  const pose = poseEn(TRAMOS[datos.id] ?? [], f);
  if (!pose) return null;
  const parpado = (Math.floor(f / 3) + datos.id.length * 17) % 52 === 0;
  (m.cabeza[4] as THREE.MeshLambertMaterial).map = m.c.frente[parpado ? 2 : bocaAbierta(datos.id, f) ? 1 : 0];
  return (
    <group position={pose.p} rotation={[0, pose.giro, 0]} scale={[1, pose.aplasta, 1]}>
      {/* Piernas, colgadas de la cadera. */}
      {[-1, 1].map((l, i) => (
        <group key={l} position={[l * 0.13, 0.32, 0]} rotation={[i ? -pose.piernas : pose.piernas, 0, 0]}>
          <mesh position={[0, -0.16, 0]} material={m.p} castShadow>
            <boxGeometry args={[0.2, 0.32, 0.22]} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 0.53, 0]} material={m.r} castShadow>
        <boxGeometry args={[0.52, 0.42, 0.32]} />
      </mesh>
      {/* Brazos, colgados del hombro: el derecho (+x) es el que saluda y señala. */}
      {[-1, 1].map((l, i) => (
        <group key={l} position={[l * 0.34, 0.72, 0]} rotation={[-pose.brazos[i], 0, pose.brazosZ[i]]}>
          <mesh position={[0, -0.19, 0]} material={m.b} castShadow>
            <boxGeometry args={[0.16, 0.4, 0.18]} />
          </mesh>
        </group>
      ))}
      <group position={[0, 0.76, 0]} rotation={[pose.cabeza[0], pose.cabeza[1], 0]}>
        <mesh position={[0, 0.34, 0]} material={m.cabeza} castShadow>
          <boxGeometry args={[0.68, 0.68, 0.68]} />
        </mesh>
      </group>
    </group>
  );
};

export const Personajes: React.FC = () => (
  <>
    {PLAN.personajes.map((d) => (
      <Personaje key={d.id} datos={d} />
    ))}
  </>
);
