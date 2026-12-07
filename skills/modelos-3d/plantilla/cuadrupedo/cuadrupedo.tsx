// Cuadrúpedo: un animal de cuatro patas de piel continua, el ejemplo de cómo se hace un modelo orgánico con ./formas.
// Mide 1,95 m del hocico a la punta de la cola y 1,05 m de alto, parado en el piso (y = 0), centrado en el origen y con
// la cara hacia +z. Con `respira` mayor que 0 respira, mece la cabeza y mueve la cola todo el video (1, a ritmo normal).
// Cómo está hecho, para copiarlo: una piel por grupo que se mueve (cuerpo, cabeza y cuello, cola, cada pata). Las que
// salen del tronco lo reciben en `sobre`: nacen de su piel con el redondeo de la unión y sin costura. Lo fino y en punta
// (las garras) va con `tubo`. El color y el relieve salen del punto en el mundo, no de cada pieza, y por eso no cambian de
// una piel a la otra: todas llevan el mismo `relieve`, que con otro en una de ellas la unión se nota.
import React from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import * as THREE from "three";
import { envolver, escamas, mezcla, piel, pintar, relieve, ruido, tubo, type P3, type Parte } from "./formas";

/** Donde gira el cuello y la cola: dentro del tronco. */
const NUCA: P3 = [0, 0.66, 0.36];
const RABO: P3 = [0, 0.62, -0.42];

// El tronco: pecho, panza y cadera, y los bultos del hombro y del muslo, de donde salen las patas. Cada parte dice su
// `suave`, porque las demás pieles lo reciben en `sobre` y tiene que fundirse igual que aquí.
const TRONCO: Parte[] = [
  { c: [0, 0.6, 0.2], r: [0.19, 0.21, 0.27], suave: 0.1 },
  { c: [0, 0.575, -0.04], r: [0.185, 0.2, 0.3], suave: 0.1 },
  { c: [0, 0.6, -0.28], r: [0.18, 0.2, 0.24], suave: 0.1 },
  { c: [0.14, 0.55, 0.25], r: [0.1, 0.15, 0.13], suave: 0.1 },
  { c: [-0.14, 0.55, 0.25], r: [0.1, 0.15, 0.13], suave: 0.1 },
  { c: [0.14, 0.54, -0.29], r: [0.11, 0.17, 0.16], suave: 0.1 },
  { c: [-0.14, 0.54, -0.29], r: [0.11, 0.17, 0.16], suave: 0.1 },
];

const cabeza = (): Parte[] => [
  // El cuello, que se afina hacia la cabeza.
  { a: [0, 0.68, 0.38], b: [0, 0.9, 0.6], r: 0.13, r2: 0.095, suave: 0.12 },
  // El cráneo, el hocico y la mandíbula, que se funde poco para que quede la línea de la boca.
  { c: [0, 0.955, 0.675], r: [0.105, 0.098, 0.13], suave: 0.05 },
  { a: [0, 0.95, 0.74], b: [0, 0.915, 0.895], r: 0.078, r2: 0.056, suave: 0.05 },
  { a: [0, 0.882, 0.67], b: [0, 0.862, 0.865], r: 0.056, r2: 0.038, suave: 0.012 },
  // Las cejas, que le dan mirada.
  { c: [0.06, 1.012, 0.725], r: [0.034, 0.024, 0.05], suave: 0.03 },
  { c: [-0.06, 1.012, 0.725], r: [0.034, 0.024, 0.05], suave: 0.03 },
];

// La cola: una sola parte con `curva`, que pasa suave por estos puntos con el radio de cada uno, hasta la punta. Una fila
// de cápsulas sale con anillos, porque la unión suave engorda cada junta. Así va también un cuello largo.
const COLA: [P3, number][] = [
  [[0, 0.63, -0.4], 0.125],
  [[0, 0.55, -0.58], 0.097],
  [[0, 0.48, -0.72], 0.072],
  [[0, 0.44, -0.83], 0.048],
  [[0, 0.43, -0.92], 0.03],
  [[0, 0.445, -0.975], 0.018],
];
const cola = (): Parte[] => [{ curva: COLA.map(([p]) => p), r: COLA.map(([, r]) => r), suave: 0.12 }];

/** Una pata de delante: brazo, codo hacia atrás, antebrazo y mano. `s`: 1 la de +x, -1 la otra. */
const mano = (s: number): Parte[] => [
  { a: [0.165 * s, 0.5, 0.27], b: [0.18 * s, 0.31, 0.2], r: 0.085, r2: 0.06, suave: 0.06 },
  { a: [0.18 * s, 0.31, 0.2], b: [0.178 * s, 0.09, 0.25], r: 0.058, r2: 0.043, suave: 0.03 },
  { c: [0.178 * s, 0.043, 0.285], r: [0.058, 0.04, 0.075], suave: 0.04 },
];

/** Una pata de atrás: muslo, rodilla hacia delante, corvejón hacia atrás y pie. */
const pie = (s: number): Parte[] => [
  { a: [0.165 * s, 0.5, -0.29], b: [0.18 * s, 0.31, -0.2], r: 0.092, r2: 0.066, suave: 0.06 },
  { a: [0.18 * s, 0.31, -0.2], b: [0.18 * s, 0.16, -0.33], r: 0.064, r2: 0.046, suave: 0.03 },
  { a: [0.18 * s, 0.16, -0.33], b: [0.18 * s, 0.06, -0.3], r: 0.046, r2: 0.042, suave: 0.02 },
  { c: [0.18 * s, 0.043, -0.26], r: [0.06, 0.04, 0.082], suave: 0.04 },
];

/** Tres garras delante de un pie: tubos que acaban en punta. */
const garras = (x: number, z: number) =>
  [-1, 0, 1].map((d) =>
    tubo(
      [
        [x + d * 0.034, 0.04, z - 0.01],
        [x + d * 0.04, 0.035, z + 0.03],
        [x + d * 0.043, 0.008, z + 0.055],
      ],
      [0.017, 0.013, 0],
      { lados: 8, tramos: 6 },
    ),
  );

const PATAS: { nombre: string; partes: Parte[]; eje: P3; garras: [number, number] }[] = [
  { nombre: "pata-delantera-derecha", partes: mano(1), eje: [0.15, 0.52, 0.25], garras: [0.178, 0.335] },
  { nombre: "pata-delantera-izquierda", partes: mano(-1), eje: [-0.15, 0.52, 0.25], garras: [-0.178, 0.335] },
  { nombre: "pata-trasera-derecha", partes: pie(1), eje: [0.15, 0.52, -0.29], garras: [0.18, -0.2] },
  { nombre: "pata-trasera-izquierda", partes: pie(-1), eje: [-0.15, 0.52, -0.29], garras: [-0.18, -0.2] },
];

/** Un grupo que gira sobre `eje` con su geometría escrita en metros del modelo, no del grupo. */
const Gira: React.FC<{ nombre: string; eje: P3; giro?: P3; children: React.ReactNode }> = ({ nombre, eje, giro = [0, 0, 0], children }) => (
  <group name={nombre} position={eje} rotation={giro}>
    <group position={[-eje[0], -eje[1], -eje[2]]}>{children}</group>
  </group>
);

export const Cuadrupedo: React.FC<{
  /** El color del lomo y el del vientre: la piel va de uno a otro. */
  lomo?: string;
  vientre?: string;
  /** El de las bandas que cruzan el lomo. */
  manchas?: string;
  /** Mayor que 0, respira y se mueve solo todo el video; el número es el ritmo (1, normal). */
  respira?: number;
  pos?: [number, number, number];
}> = ({ lomo = "#4a5a3a", vientre = "#d9c9a3", manchas = "#2e3a27", respira = 0, pos = [0, 0, 0] }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const geos = React.useMemo(() => {
    // La misma piel para todas: arrugas, color del lomo al vientre con bandas, y uv para las escamas.
    const oscuro = new THREE.Color(manchas);
    const vestir = (g: THREE.BufferGeometry) => {
      relieve(g, { fuerza: 0.004, escala: 11 });
      pintar(g, (p, n) => {
        // Claro lo que mira al piso por el medio (panza, garganta, bajo la cola) y un poco las patas hacia abajo; oscuro
        // lo demás, con bandas que cruzan el lomo.
        const medio = Math.min(1, Math.max(0, (0.17 - Math.abs(p.x)) / 0.07));
        const arriba = 1 - medio * (1 - Math.min(1, Math.max(0, (n.y + 0.8 + 0.12 * ruido(p, 6)) / 0.4)));
        const abajo = 0.45 * (1 - Math.min(1, Math.max(0, p.y / 0.4)));
        const banda = Math.min(1, Math.max(0, (ruido([p.x * 0.4, p.y * 0.8, p.z * 1.4], 8, 3) - 0.08) / 0.2));
        return mezcla(vientre, lomo, arriba - abajo).lerp(oscuro, 0.7 * banda * Math.min(1, Math.max(0, (n.y + 0.1) / 0.5)));
      });
      return envolver(g, 3);
    };
    return {
      cuerpo: vestir(piel(TRONCO, { resolucion: 56 })),
      cabeza: vestir(piel(cabeza(), { resolucion: 48, suave: 0.07, sobre: TRONCO })),
      cola: vestir(piel(cola(), { resolucion: 56, suave: 0.07, sobre: TRONCO })),
      patas: PATAS.map((p) => ({ piel: vestir(piel(p.partes, { resolucion: 40, suave: 0.05, sobre: TRONCO })), garras: garras(...p.garras) })),
    };
  }, [lomo, vientre, manchas]);
  const bulto = React.useMemo(() => escamas({ celdas: 20 }), []);

  // Respira cada 3 segundos: el tronco se hincha, la cabeza sube un poco y la cola se mece más despacio.
  const t = respira > 0 ? (frame / fps) * respira : 0;
  const aire = respira > 0 ? Math.sin((t / 3) * Math.PI * 2) : 0;
  const mece = respira > 0 ? Math.sin((t / 4.5) * Math.PI * 2) : 0;

  const mat = <meshStandardMaterial vertexColors color="#ffffff" roughness={0.82} bumpMap={bulto} bumpScale={1.2} />;
  const ojo = (x: number) => (
    <mesh name={x > 0 ? "ojo-derecho" : "ojo-izquierdo"} position={[x, 0.975, 0.755]}>
      <sphereGeometry args={[0.026, 20, 14]} />
      <meshPhysicalMaterial color="#14110d" roughness={0.12} clearcoat={1} />
    </mesh>
  );
  return (
    <group position={pos}>
      <group name="tronco" scale={[1 + 0.008 * aire, 1 + 0.005 * aire, 1]}>
        <mesh name="cuerpo" geometry={geos.cuerpo} castShadow>
          {mat}
        </mesh>
      </group>
      <Gira nombre="cabeza-y-cuello" eje={NUCA} giro={[-0.02 * aire, 0.03 * mece, 0]}>
        <mesh name="cabeza" geometry={geos.cabeza} castShadow>
          {mat}
        </mesh>
        {ojo(0.076)}
        {ojo(-0.076)}
      </Gira>
      {/* Giros chicos: una piel con `sobre` aguanta mientras su unión no se mueva más de 1 cm; con más, asoma su borde. */}
      <Gira nombre="cola-entera" eje={RABO} giro={[0.02 * aire, 0.08 * mece, 0]}>
        <mesh name="cola" geometry={geos.cola} castShadow>
          {mat}
        </mesh>
      </Gira>
      {PATAS.map((p, i) => (
        <Gira key={p.nombre} nombre={p.nombre} eje={p.eje}>
          <mesh name={p.nombre.replace("pata", "piel")} geometry={geos.patas[i].piel} castShadow>
            {mat}
          </mesh>
          {geos.patas[i].garras.map((g, j) => (
            <mesh key={j} name={`${p.nombre.replace("pata", "garra")}-${j + 1}`} geometry={g} castShadow>
              <meshStandardMaterial color="#2a2620" roughness={0.45} />
            </mesh>
          ))}
        </Gira>
      ))}
    </group>
  );
};

export const Muestra: React.FC = () => <Cuadrupedo respira={1} />;
