// La vitrina de la biblioteca: la miniatura de cada modelo (su `Muestra`, quieta en su `cuadro`) con la luz de estudio
// de los videos, sobre fondo transparente (Sloth le pone detrás su foco) y con su sombra. La cámara, a tres cuartos, se
// mece de un lado a otro en un ciclo que se repite sin salto: el cuadro 0 es la foto (vista.webp) y el ciclo entero, el
// video que se ve al pasar el ratón (vista.webm). Aparte, la vuelta entera (vuelta.webm, la composición `<id>--vuelta`): la
// cámara da toda la vuelta, un cuadro cada 10°, a cuatro alturas seguidas (de frente, 25°, 50° y casi desde arriba), y
// las luces giran con ella, para que ningún lado quede a oscuras; Sloth la recorre al arrastrar sobre la ficha del modelo
// (de lado gira, de arriba abajo cambia de altura). `modelos.py vista` la copia al proyecto como src/modelos/_vitrina_<pid>.tsx,
// con _muestras_<pid>.ts (una composición por modelo), saca las tres y la borra.
// Para `modelos.py revisar` (no cambian las vistas de la biblioteca): `camara` pone la cámara en un ángulo exacto, `limpio`
// quita la sombra (el alfa queda en la pura silueta), `arcilla` pinta todo de gris mate para juzgar solo la forma, e
// `informe` escribe en la consola una línea `REVISION3D` con las mallas del modelo, que `vitrina.mjs` guarda en piezas.json.
import { useThree } from "@react-three/fiber";
import { ThreeCanvas } from "@remotion/three";
import React, { useLayoutEffect, useMemo, useRef } from "react";
import { Composition, Freeze, registerRoot, useCurrentFrame } from "remotion";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { MUESTRAS } from "./_muestras";

export const LADO = 640;
/** Cuadros de un vaivén completo de la cámara. */
export const CICLO = 120;
/** La vuelta entera: un cuadro cada 10° (36 por vuelta) a cada una de las alturas de la cámara, una tras otra. */
export const PASOS = 36;
export const ALTURAS = [0, 25, 50, 75].map((g) => THREE.MathUtils.degToRad(g));
export const VUELTA = PASOS * ALTURAS.length;
const MIEL = "#f5a524";
const AZIMUT = THREE.MathUtils.degToRad(28);
/** Cuánto se mece la cámara a cada lado. */
const VAIVEN = THREE.MathUtils.degToRad(24);
const ELEVACION = THREE.MathUtils.degToRad(18);
/** Cuánto del cuadro ocupa lo más ancho del modelo, en el peor punto del vaivén. */
const OCUPA = 0.9;

/** La cámara exacta de una revisión, en grados: azimut 0 la pone delante (en +z), 90 a su lado +x; la elevación sube. */
export type Camara = { azimut: number; elevacion: number };
type Revision = { camara?: Camara; limpio?: boolean; arcilla?: boolean; informe?: boolean };

/** La ruta de una pieza en el árbol (los índices de sus padres): la misma de las ediciones a mano del visor. */
const rutaDe = (obj: THREE.Object3D, raiz: THREE.Object3D) => {
  const partes: number[] = [];
  for (let o: THREE.Object3D | null = obj; o && o !== raiz && o.parent; o = o.parent) partes.unshift(o.parent.children.indexOf(o));
  return partes.join("/");
};
const mm = (n: number) => Math.round(n * 1000) / 1000;
const lados = (c: THREE.Box3) => [c.min.x, c.min.y, c.min.z, c.max.x, c.max.y, c.max.z].map(mm);

/** Lo que `revisar` mira sin IA: la caja del modelo y, por malla, su nombre, su ruta, sus triángulos, su caja y cuántos
 * valores distintos tiene en cada eje (una losa plana tiene dos o tres en el suyo). */
const informar = (g: THREE.Object3D, caja: THREE.Box3) => {
  const piezas: object[] = [];
  g.traverse((o) => {
    const malla = o as THREE.Mesh;
    const pos = malla.isMesh ? malla.geometry?.getAttribute("position") : null;
    if (!pos) return;
    const distintos = [0, 1, 2].map((eje) => {
      const vistos = new Set<number>();
      for (let i = 0; i < pos.count && vistos.size <= 64; i++) vistos.add(Math.round(pos.getComponent(i, eje) * 1e4));
      return vistos.size;
    });
    piezas.push({
      nombre: malla.name,
      ruta: rutaDe(malla, g),
      triangulos: Math.round((malla.geometry.index ? malla.geometry.index.count : pos.count) / 3),
      caja: lados(new THREE.Box3().setFromObject(malla, true)),
      distintos,
    });
  });
  console.log("REVISION3D " + JSON.stringify({ caja: lados(caja), piezas }));
};

const direccion = (azimut: number, elevacion = ELEVACION) =>
  new THREE.Vector3(Math.sin(azimut) * Math.cos(elevacion), Math.sin(elevacion), Math.cos(azimut) * Math.cos(elevacion));

/** Cuánto se sale del cuadro (1 = justo al borde) lo más ancho de la caja, mirada desde `dir` a distancia `d`. */
const ancho = (cam: THREE.PerspectiveCamera, centro: THREE.Vector3, esquinas: THREE.Vector3[], dir: THREE.Vector3, d: number) => {
  cam.position.copy(centro).addScaledVector(dir, d);
  cam.lookAt(centro);
  cam.updateMatrixWorld();
  let a = 0;
  for (const e of esquinas) {
    const p = e.clone().project(cam);
    a = Math.max(a, Math.abs(p.x), Math.abs(p.y));
  }
  return a;
};

/** La cámara, la luz y la sombra, puestas sobre el modelo: a la distancia en que cabe entero en todo el vaivén. */
const Estudio: React.FC<{ modelo: React.RefObject<THREE.Group | null>; vuelta?: boolean } & Revision> = ({ modelo, vuelta, camara, arcilla, informe }) => {
  const f = useCurrentFrame();
  const { camera, scene, gl } = useThree();
  const entorno = useMemo(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const tex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    return tex;
  }, [gl]);
  const blanco = useMemo(() => new THREE.Object3D(), []);
  const barro = useMemo(() => new THREE.MeshStandardMaterial({ color: "#a3a3a3", roughness: 0.92, metalness: 0 }), []);
  const informado = useRef(false);
  const luz = useRef<THREE.DirectionalLight>(null);
  const contra = useRef<THREE.DirectionalLight>(null);
  const relleno = useRef<THREE.DirectionalLight>(null);
  useLayoutEffect(() => {
    gl.localClippingEnabled = true;
    scene.environment = entorno;
    scene.environmentIntensity = 0.8;
    scene.overrideMaterial = arcilla ? barro : null;
    const g = modelo.current;
    if (!g) return;
    g.updateMatrixWorld(true);
    const caja = new THREE.Box3().setFromObject(g, true);
    if (caja.isEmpty()) return;
    if (informe && !informado.current) {
      informado.current = true;
      informar(g, caja);
    }
    const centro = caja.getCenter(new THREE.Vector3());
    const radio = caja.getSize(new THREE.Vector3()).length() / 2;
    const esquinas = [0, 1, 2, 3, 4, 5, 6, 7].map(
      (i) => new THREE.Vector3(i & 1 ? caja.max.x : caja.min.x, i & 2 ? caja.max.y : caja.min.y, i & 4 ? caja.max.z : caja.min.z),
    );
    const cam = camera as THREE.PerspectiveCamera;
    cam.aspect = 1;
    cam.updateProjectionMatrix();
    // La distancia a la que cabe en el peor punto del vaivén (o de la vuelta): así no se acerca ni se aleja mientras gira.
    let d = radio / Math.sin(THREE.MathUtils.degToRad(cam.fov / 2));
    for (let i = 0; i < 4; i++) {
      let peor = 0;
      if (vuelta) for (const el of ALTURAS) for (let k = 0; k < 24; k++) peor = Math.max(peor, ancho(cam, centro, esquinas, direccion((k / 24) * Math.PI * 2, el), d));
      else for (let k = 0; k <= 8; k++) peor = Math.max(peor, ancho(cam, centro, esquinas, direccion(AZIMUT + VAIVEN * (k / 4 - 1)), d));
      d *= peor / OCUPA;
    }
    // Con `camara` (una revisión) el ángulo es exacto; la distancia sigue siendo la de la vuelta: todas las tomas encuadran igual.
    const azimut = camara
      ? THREE.MathUtils.degToRad(camara.azimut)
      : vuelta
        ? AZIMUT + ((f % PASOS) / PASOS) * Math.PI * 2
        : AZIMUT + VAIVEN * Math.sin((f / CICLO) * Math.PI * 2);
    const elevacion = camara
      ? THREE.MathUtils.degToRad(Math.max(-89, Math.min(89, camara.elevacion)))
      : vuelta
        ? ALTURAS[Math.min(ALTURAS.length - 1, Math.floor(f / PASOS))]
        : ELEVACION;
    // En la vuelta, las luces van con la cámara: giran lo mismo que ella alrededor del modelo.
    const giro = vuelta ? azimut - AZIMUT : 0;
    const alrededor = (x: number, y: number, z: number) =>
      new THREE.Vector3(x - centro.x, y, z - centro.z).applyAxisAngle(new THREE.Vector3(0, 1, 0), giro).add(new THREE.Vector3(centro.x, 0, centro.z));
    cam.position.copy(centro).addScaledVector(direccion(azimut, elevacion), d);
    cam.lookAt(centro);
    cam.updateMatrixWorld();
    // La luz principal casi encima, un poco a la izquierda (su sombra cae al pie, donde se ve), un relleno frío a la
    // izquierda y el contraluz de miel detrás.
    const k = Math.max(1, radio);
    blanco.position.copy(centro);
    blanco.updateMatrixWorld();
    if (luz.current) {
      luz.current.position.copy(alrededor(centro.x - 2.5 * k, centro.y + 10 * k, centro.z + 3 * k));
      const s = luz.current.shadow.camera;
      s.left = s.bottom = -2.5 * k;
      s.right = s.top = 2.5 * k;
      s.far = 30 * k;
      s.updateProjectionMatrix();
    }
    relleno.current?.position.copy(alrededor(centro.x - 7 * k, centro.y + 2 * k, centro.z + 4 * k));
    contra.current?.position.copy(alrededor(centro.x - 4 * k, centro.y + 4 * k, centro.z - 7 * k));
  });
  return (
    <>
      <primitive object={blanco} />
      <directionalLight ref={luz} target={blanco} intensity={2.4} color="#fff4e6" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-radius={8} />
      <directionalLight ref={relleno} target={blanco} intensity={0.6} color="#dfe8ff" />
      <directionalLight ref={contra} target={blanco} intensity={2.6} color={MIEL} />
      <hemisphereLight args={["#ffffff", "#3a3228", 0.35]} />
    </>
  );
};

/** Solo la sombra en el piso: el fondo lo pone Sloth. */
const Sombra: React.FC = () => (
  <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.002, 0]} receiveShadow>
    <planeGeometry args={[200, 200]} />
    <shadowMaterial opacity={0.42} />
  </mesh>
);

const Vitrina: React.FC<{ id: string; cuadro: number; vuelta?: boolean } & Revision> = ({ id, cuadro, vuelta, camara, limpio, arcilla, informe }) => {
  const Muestra = MUESTRAS[id];
  const modelo = useRef<THREE.Group>(null);
  return (
    <ThreeCanvas width={LADO} height={LADO} camera={{ fov: 30, near: 0.05, far: 400 }} gl={{ alpha: true, antialias: true }} shadows="soft">
      {limpio || arcilla ? null : <Sombra />}
      <group ref={modelo}>
        <Freeze frame={cuadro}>
          <Muestra />
        </Freeze>
      </group>
      <Estudio modelo={modelo} vuelta={vuelta} camara={camara} arcilla={arcilla} informe={informe} />
    </ThreeCanvas>
  );
};

const Raiz: React.FC = () => (
  <>
    {Object.keys(MUESTRAS).map((id) => (
      <React.Fragment key={id}>
        <Composition id={id} component={Vitrina} defaultProps={{ id, cuadro: 0 }} width={LADO} height={LADO} fps={30} durationInFrames={CICLO} />
        <Composition id={`${id}--vuelta`} component={Vitrina} defaultProps={{ id, cuadro: 0, vuelta: true }} width={LADO} height={LADO} fps={30} durationInFrames={VUELTA} />
      </React.Fragment>
    ))}
  </>
);

registerRoot(Raiz);
