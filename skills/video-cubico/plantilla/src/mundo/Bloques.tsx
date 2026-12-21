// Muchos bloques de una vez: uno instanciado por tipo, con sus tres caras (lado, arriba, abajo). Si se le pasa `desde`,
// los bloques llegan uno por uno, de abajo arriba, cayendo medio bloque con un rebote: así se construye algo.
import React, { useLayoutEffect, useMemo, useRef } from "react";
import { useCurrentFrame } from "remotion";
import * as THREE from "three";
import type { Bloque, Tipo } from "./terreno";
import { texturas } from "./texturas";

const caja = new THREE.BoxGeometry(1, 1, 1);
const materiales: Partial<Record<Tipo, THREE.Material[]>> = {};
const materialDe = (tipo: Tipo) => {
  if (!materiales[tipo]) {
    const c = texturas()[tipo];
    const m = (t: THREE.Texture) => new THREE.MeshLambertMaterial({ map: t, alphaTest: tipo === "hojas" ? 0 : 0 });
    // El orden de las caras de BoxGeometry: +x, −x, +y, −y, +z, −z.
    materiales[tipo] = [m(c.lado), m(c.lado), m(c.arriba), m(c.abajo), m(c.lado), m(c.lado)];
  }
  return materiales[tipo]!;
};

const rebote = (t: number) => {
  if (t >= 1) return 1;
  const c = 1.70158 * 1.3;
  const u = t - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
};

const Tanda: React.FC<{ tipo: Tipo; lista: Bloque[]; orden: number[]; desde?: number; paso: number; sombra: boolean }> = ({ tipo, lista, orden, desde, paso, sombra }) => {
  const ref = useRef<THREE.InstancedMesh>(null);
  const f = useCurrentFrame();
  const m = useMemo(() => new THREE.Matrix4(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  useLayoutEffect(() => {
    const im = ref.current;
    if (!im) return;
    lista.forEach((b, i) => {
      let y = b.y + 0.5;
      let s = 1;
      if (desde !== undefined) {
        const t = (f - desde - orden[i] * paso) / 7;
        if (t <= 0) s = 0;
        else {
          const k = rebote(Math.min(1, t));
          y += (1 - Math.min(1, t)) * 1.2;
          s = Math.max(0, Math.min(1.08, k));
        }
      }
      m.compose(new THREE.Vector3(b.x + 0.5, y, b.z + 0.5), q, new THREE.Vector3(s, s, s));
      im.setMatrixAt(i, m);
    });
    if (!im.instanceColor) {
      const c = new THREE.Color();
      lista.forEach((b, i) => {
        const h = Math.sin(b.x * 12.9898 + b.y * 4.1414 + b.z * 78.233) * 43758.5453;
        const v = 0.93 + 0.12 * (h - Math.floor(h));
        im.setColorAt(i, c.setRGB(v, v, v * 0.99));
      });
      // setColorAt la crea, pero TypeScript la sigue viendo vacía.
      const color = im.instanceColor as THREE.InstancedBufferAttribute | null;
      if (color) color.needsUpdate = true;
    }
    im.instanceMatrix.needsUpdate = true;
    im.computeBoundingSphere();
  });
  return <instancedMesh ref={ref} args={[caja, materialDe(tipo), lista.length]} castShadow={sombra} receiveShadow frustumCulled={false} />;
};

/** `orden`: el turno de cada bloque al construirse (sin él, de abajo arriba). `paso`: cuadros entre un bloque y el siguiente. */
export const Bloques: React.FC<{ lista: Bloque[]; desde?: number; paso?: number; sombra?: boolean }> = ({ lista, desde, paso = 1, sombra = true }) => {
  const tandas = useMemo(() => {
    const turno = new Map<Bloque, number>();
    [...lista].sort((a, b) => a.y - b.y || a.x - b.x || a.z - b.z).forEach((b, i) => turno.set(b, i));
    const por: Partial<Record<Tipo, { lista: Bloque[]; orden: number[] }>> = {};
    for (const b of lista) {
      const t = (por[b.tipo] ??= { lista: [], orden: [] });
      t.lista.push(b);
      t.orden.push(turno.get(b)!);
    }
    return Object.entries(por) as [Tipo, { lista: Bloque[]; orden: number[] }][];
  }, [lista]);
  return (
    <>
      {tandas.map(([tipo, t]) => (
        <Tanda key={tipo} tipo={tipo} lista={t.lista} orden={t.orden} desde={desde} paso={paso} sombra={sombra} />
      ))}
    </>
  );
};
