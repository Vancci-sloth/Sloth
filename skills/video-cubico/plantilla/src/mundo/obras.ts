// Lo que se construye bloque a bloque (`construye` de momentos.json): cada obra es una lista de bloques alrededor de
// su pie (x y z centrados, y = 0 en el piso), con su frente hacia +z. hacer.py valida los nombres con esta lista
// (OBRAS en hacer.py): una obra nueva va en los dos sitios.
import { arbol, type Bloque, type Tipo } from "./terreno";

const b = (x: number, y: number, z: number, tipo: Tipo): Bloque => ({ x, y, z, tipo });

const casa = (): Bloque[] => {
  const l: Bloque[] = [];
  for (let y = 0; y < 3; y++)
    for (let x = -2; x <= 2; x++)
      for (let z = -2; z <= 1; z++) {
        const borde = x === -2 || x === 2 || z === -2 || z === 1;
        if (!borde) continue;
        const puerta = z === 1 && x === 0 && y < 2;
        if (puerta) continue;
        const esquina = (x === -2 || x === 2) && (z === -2 || z === 1);
        const ventana = y === 1 && !esquina && ((z === 1 && Math.abs(x) === 1) || ((x === -2 || x === 2) && z === -1));
        l.push(b(x, y, z, esquina ? "madera" : ventana ? "ventana" : "tablas"));
      }
  // El techo a dos aguas, en escalones.
  for (let paso = 0; paso < 3; paso++)
    for (let z = -3; z <= 2; z++) {
      for (const x of paso === 2 ? [0] : [-3 + paso, 3 - paso]) l.push(b(x, 3 + paso, z, "teja"));
      if (paso < 2) for (let x = -2 + paso; x <= 2 - paso; x++) if (z === -2 || z === 1) l.push(b(x, 3 + paso, z, "tablas"));
    }
  return l;
};

const torre = (): Bloque[] => {
  const l: Bloque[] = [];
  for (let y = 0; y < 6; y++)
    for (let x = -1; x <= 1; x++)
      for (let z = -1; z <= 1; z++) {
        if (x === 0 && z === 0) continue;
        l.push(b(x, y, z, y === 3 && x === 0 && z === 1 ? "ventana" : "piedra"));
      }
  for (let x = -2; x <= 2; x++)
    for (let z = -2; z <= 2; z++) {
      const borde = Math.abs(x) === 2 || Math.abs(z) === 2;
      if (!borde) l.push(b(x, 6, z, "piedra"));
      else {
        l.push(b(x, 6, z, "piedra"));
        if ((x + z) % 2 === 0) l.push(b(x, 7, z, "piedra"));
      }
    }
  l.push(b(0, 8, 0, "teja"));
  return l;
};

const muro = (): Bloque[] => {
  const l: Bloque[] = [];
  for (let x = -3; x <= 3; x++) {
    l.push(b(x, 0, 0, "piedra"), b(x, 1, 0, "piedra"));
    if (x % 2 === 0) l.push(b(x, 2, 0, "piedra"));
  }
  return l;
};

const puente = (): Bloque[] => {
  const l: Bloque[] = [];
  for (let x = -3; x <= 3; x++) {
    const y = Math.abs(x) === 3 ? 0 : Math.abs(x) === 2 ? 1 : 2;
    for (let z = -1; z <= 1; z++) l.push(b(x, y, z, "tablas"));
    if (Math.abs(x) <= 2) for (const z of [-1, 1]) l.push(b(x, y + 1, z, x % 2 === 0 ? "madera" : "tablas"));
    for (let yy = 0; yy < y; yy++) if (Math.abs(x) === 2) for (const z of [-1, 1]) l.push(b(x, yy, z, "madera"));
  }
  return l;
};

const fogata = (): Bloque[] => {
  const l: Bloque[] = [];
  for (let x = -1; x <= 1; x++) for (let z = -1; z <= 1; z++) if (x || z) l.push(b(x, 0, z, "piedra"));
  l.push(b(0, 0, 0, "madera"));
  return l;
};

const huerto = (): Bloque[] => {
  const l: Bloque[] = [];
  for (let x = -2; x <= 2; x++)
    for (let z = -2; z <= 2; z++) {
      if (z % 2 === 0) l.push(b(x, 0, z, "tierra"));
      if (z % 2 === 0 && (x + z) % 2 === 0) l.push(b(x, 1, z, "hojas"));
    }
  return l;
};

export const OBRAS_LISTA: Record<string, () => Bloque[]> = { casa, torre, muro, puente, fogata, huerto, arbol: () => arbol(4) };

/** La obra girada en cuartos de vuelta para que su frente mire a la cámara del lugar, y puesta en su pie. */
export const obraEn = (tipo: string, pie: [number, number, number], giro: number): Bloque[] => {
  const k = ((Math.round(giro / (Math.PI / 2)) % 4) + 4) % 4;
  const gira = (x: number, z: number): [number, number] => (k === 0 ? [x, z] : k === 1 ? [z, -x] : k === 2 ? [-x, -z] : [-z, x]);
  return (OBRAS_LISTA[tipo] ?? casa)().map((o) => {
    const [x, z] = gira(o.x, o.z);
    return { x: pie[0] + x, y: pie[1] + o.y, z: pie[2] + z, tipo: o.tipo };
  });
};
