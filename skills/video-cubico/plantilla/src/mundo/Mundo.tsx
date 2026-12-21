// El mundo de bloques entero: la cámara del director, el sol que la sigue (para que la sombra caiga cerca y nítida),
// el terreno, el agua, las nubes, lo que se construye, los personajes y los modelos de la biblioteca.
import { useThree } from "@react-three/fiber";
import { ThreeCanvas } from "@remotion/three";
import React, { useLayoutEffect, useMemo } from "react";
import { useCurrentFrame } from "remotion";
import * as THREE from "three";
import { MODELOS } from "../datos/modelos";
import { ALTO, ANCHO, PAL, PLAN, mezcla } from "../plan";
import { Bloques } from "./Bloques";
import { MODELOS_EN_ESCENA, OBRAS, TRAMOS, camaraEn } from "./escena";
import { obraEn } from "./obras";
import { Personajes } from "./Personaje";
import { AGUA, BLOQUES, LADO } from "./terreno";
import { pixeles } from "./texturas";

const R = PLAN.ritmo;
const FOV = ANCHO > ALTO ? 34 : 46;

const Rodaje: React.FC = () => {
  const f = useCurrentFrame();
  const { camera, scene } = useThree();
  const niebla = useMemo(() => new THREE.Fog(PAL.bruma, 30, 90), []);
  const fondo = useMemo(() => new THREE.Color(PAL.cielo), []);
  useLayoutEffect(() => {
    const c = camaraEn(f);
    const cam = camera as THREE.PerspectiveCamera;
    cam.position.copy(c.pos);
    cam.lookAt(c.mira);
    cam.fov = FOV;
    cam.aspect = ANCHO / ALTO;
    cam.near = 0.1;
    cam.far = 260;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    // La bruma empieza detrás de lo que se mira y se come lo lejano.
    const d = c.pos.distanceTo(c.mira);
    niebla.near = d * 1.4;
    niebla.far = d * 3.2 + 30;
    scene.fog = niebla;
    scene.background = fondo;
  });
  return null;
};

const Sol: React.FC = () => {
  const f = useCurrentFrame();
  const c = camaraEn(f);
  const blanco = useMemo(() => new THREE.Object3D(), []);
  blanco.position.copy(c.mira);
  blanco.updateMatrixWorld();
  const lado = Math.min(40, 10 + c.pos.distanceTo(c.mira) * 0.7);
  return (
    <>
      <primitive object={blanco} />
      <directionalLight
        position={[c.mira.x + 14, c.mira.y + 22, c.mira.z + 9]}
        target={blanco}
        intensity={2.3}
        color={mezcla("#ffffff", PAL.acento, 0.12)}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-lado}
        shadow-camera-right={lado}
        shadow-camera-top={lado}
        shadow-camera-bottom={-lado}
        shadow-camera-near={1}
        shadow-camera-far={90}
        shadow-bias={-0.0006}
        shadow-normalBias={0.03}
      />
      <hemisphereLight args={[mezcla(PAL.cielo, "#ffffff", 0.4), mezcla(PAL.tierra, "#000000", 0.2), 1.25]} />
    </>
  );
};

/** El agua: una lámina un poco transparente, con un brillo de píxeles que se corre a pasos (cada 6 cuadros). */
const Agua: React.FC = () => {
  const f = useCurrentFrame();
  const tex = useMemo(() => {
    const t = pixeles(16, 16, (x, y) => ((x * 3 + y * 7) % 23 === 0 || (x * 5 + y * 2) % 29 === 0 ? mezcla(PAL.agua, "#ffffff", 0.45) : PAL.agua));
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(LADO + 60, LADO + 60);
    return t;
  }, []);
  tex.offset.set(Math.floor(f / 6) * (1 / 16), Math.floor(f / 6) * (1 / 32));
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, AGUA, 0]} receiveShadow>
      <planeGeometry args={[LADO + 60, LADO + 60]} />
      <meshLambertMaterial map={tex} transparent opacity={0.84} />
    </mesh>
  );
};

/** Nubes planas de bloques que cruzan despacio, muy arriba. */
const Nubes: React.FC = () => {
  const f = useCurrentFrame();
  const nubes = useMemo(
    () => [
      [-30, 17, -22, 7, 4],
      [24, 19, -30, 9, 5],
      [34, 18, 6, 6, 4],
      [-34, 18, 10, 8, 3],
      [8, 19, -36, 5, 3],
    ],
    [],
  );
  return (
    <>
      {nubes.map(([x, y, z, a, p], i) => (
        <mesh key={i} position={[x + Math.floor(f / 4) * 0.05, y, z]}>
          <boxGeometry args={[a, 1, p]} />
          <meshLambertMaterial color="#ffffff" transparent opacity={0.92} />
        </mesh>
      ))}
    </>
  );
};

/** Una nube de cubitos que salta cuando algo llega: el «puf» del estilo. */
const Puf: React.FC<{ desde: number; p: [number, number, number]; color?: string }> = ({ desde, p, color = "#ffffff" }) => {
  const f = useCurrentFrame();
  const t = (f - desde) / 14;
  if (t < 0 || t > 1) return null;
  return (
    <group position={p}>
      {Array.from({ length: 10 }, (_, i) => {
        const a = (i / 10) * Math.PI * 2 + 0.3;
        const r = 0.3 + t * 1.1;
        const s = 0.22 * (1 - t);
        return (
          <mesh key={i} position={[Math.cos(a) * r, 0.2 + Math.sin(Math.PI * t) * 0.5 + (i % 3) * 0.12, Math.sin(a) * r]} scale={[s, s, s]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial color={color} />
          </mesh>
        );
      })}
    </group>
  );
};

/** El fuego de una fogata ya hecha: cubos que suben y titilan a pasos de 3 cuadros. */
const Fuego: React.FC<{ p: [number, number, number]; desde: number }> = ({ p, desde }) => {
  const f = useCurrentFrame();
  if (f < desde) return null;
  const k = Math.floor(f / 3);
  return (
    <group position={[p[0] + 0.5, p[1] + 1, p[2] + 0.5]}>
      {[0, 1, 2, 3].map((i) => {
        const y = (((k + i * 2) % 6) / 6) * 0.9;
        const s = 0.34 * (1 - y / 1.1);
        return (
          <mesh key={i} position={[((i % 2) - 0.5) * 0.18, y, (i > 1 ? 1 : -1) * 0.1]} scale={[s, s, s]}>
            <boxGeometry args={[1, 1, 1]} />
            <meshBasicMaterial color={i % 2 ? "#ffd34d" : "#ff7a2f"} />
          </mesh>
        );
      })}
      <pointLight color="#ffab4d" intensity={4} distance={6} />
    </group>
  );
};

const rebote = (t: number) => {
  if (t >= 1) return 1;
  const c = 2.2;
  const u = t - 1;
  return 1 + (c + 1) * u * u * u + c * u * u;
};

/** Un modelo de la biblioteca en su sitio: entra con un rebote y su puf. Mide `alto` bloques. */
const Modelo: React.FC<{ m: (typeof MODELOS_EN_ESCENA)[number] }> = ({ m }) => {
  const f = useCurrentFrame();
  const info = MODELOS[m.id];
  if (!info || f < m.desde) return null;
  const s = rebote(Math.min(1, (f - m.desde) / 11));
  const props: Record<string, unknown> = { ...m.props };
  if (info.actua && props[info.actua] === undefined) props[info.actua] = 1;
  if (info.alto) props.alto = m.alto;
  const k = info.alto ? 1 : m.alto / (info.caja ? info.caja[1] : 1.5);
  const C = info.C;
  return (
    <group position={m.p} rotation={[0, m.giro, 0]} scale={[s * k, s * k, s * k]}>
      <C {...props} />
    </group>
  );
};

export const Mundo: React.FC = () => {
  const obras = useMemo(() => OBRAS.map((o) => ({ ...o, bloques: obraEn(o.tipo, o.p, o.giro) })), []);
  const pufs = useMemo(() => {
    const l: { desde: number; p: [number, number, number] }[] = [];
    for (const m of MODELOS_EN_ESCENA) l.push({ desde: m.desde, p: m.p });
    for (const tramos of Object.values(TRAMOS)) for (const t of tramos) if (t.llega === "cae") l.push({ desde: t.desde + 10, p: t.p });
    for (const o of obras) l.push({ desde: o.desde + R.construye, p: [o.p[0] + 0.5, o.p[1], o.p[2] + 0.5] });
    return l;
  }, [obras]);
  return (
    <ThreeCanvas
      width={ANCHO}
      height={ALTO}
      style={{ position: "absolute", inset: 0 }}
      camera={{ fov: FOV, near: 0.1, far: 260 }}
      gl={{ antialias: true }}
      shadows="soft"
    >
      <Rodaje />
      <Sol />
      <Bloques lista={BLOQUES} />
      <Agua />
      <Nubes />
      {obras.map((o, i) => (
        <React.Fragment key={i}>
          <Bloques lista={o.bloques} desde={o.desde} paso={R.construye / Math.max(1, o.bloques.length)} />
          {o.tipo === "fogata" ? <Fuego p={o.p} desde={o.desde + R.construye} /> : null}
        </React.Fragment>
      ))}
      <Personajes />
      {MODELOS_EN_ESCENA.map((m, i) => (
        <Modelo key={i} m={m} />
      ))}
      {pufs.map((p, i) => (
        <Puf key={i} desde={p.desde} p={p.p} />
      ))}
    </ThreeCanvas>
  );
};
