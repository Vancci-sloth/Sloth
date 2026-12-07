// Saca la vista de cada modelo con un solo empaquetado y con la tarjeta de video (ANGLE): la foto (vista.webp) y el
// vaivén de la cámara (vista.webm, que Sloth reproduce al pasar el ratón) y la vuelta entera (vuelta.webm, que se recorre
// arrastrando sobre la ficha), las tres con fondo transparente. Lo copia al
// proyecto y lo corre `modelos.py vista`, desde la carpeta del proyecto, para usar su node_modules:
//
//   node out/_vitrina.mjs <carpeta de modelos de la biblioteca> <id>:<cuadro> [<id>:<cuadro>…]
//
// Con --revision (`modelos.py revisar`) no toca la biblioteca: deja en <carpeta>/<id>/ seis tomas de 1024 px con la cámara
// en su ángulo exacto y sin sombra (el alfa es la silueta), y piezas.json con las mallas del modelo. Con --camara <az>,<el>
// suma desde-referencia.png (el ángulo de la foto) y con --arcilla, arcilla.png (todo gris mate, para juzgar la forma):
//
//   node out/_vitrina.mjs <carpeta> --revision [--camara <azimut>,<elevación>] [--arcilla] <id>:<cuadro>
import { openBrowser, renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

// Empaqueta en una carpeta de %TEMP% que se borra al terminar (video-base): la de `bundle()` se quedaba con una copia de public/.
const { empaquetar } = createRequire(import.meta.url)(join(process.env.SLOTH_SKILLS || join(homedir(), ".claude", "skills"), "video-base", "scripts", "remotion.cjs"));

const [destino, ...resto] = process.argv.slice(2);
const pares = [];
let revision = false;
let arcilla = false;
let camara = null;
for (let i = 0; i < resto.length; i++) {
  if (resto[i] === "--revision") revision = true;
  else if (resto[i] === "--arcilla") arcilla = true;
  else if (resto[i] === "--camara") {
    const [azimut, elevacion] = resto[++i].split(",").map(Number);
    camara = { azimut: azimut || 0, elevacion: elevacion || 0 };
  } else pares.push(resto[i]);
}
/** Las tomas de una revisión: [nombre, azimut, elevación] en grados. El frente es la cara que mira a +z. */
const TOMAS = [["frente", 0, 0], ["tres-cuartos", 45, 0], ["perfil", 90, 0], ["espalda", 180, 0], ["otro-perfil", 270, 0], ["arriba", 45, 75]];
// Un error del modelo (una prop que no existe, una parte mal escrita) sale en pocas líneas: Node lo imprimía con los
// cientos de pasos de React por dentro, y eso es lo que lee el agente.
let limpiar = () => {};
process.on("uncaughtException", (e) => {
  const pasos = String(e?.stack ?? "").split("\n").filter((l) => /^\s+at /.test(l)).slice(0, 6);
  console.error(`El modelo falló al dibujarse: ${e?.message ?? e}`);
  if (pasos.length) console.error(pasos.join("\n"));
  limpiar();
  process.exit(1);
});
const { serveUrl, soltar } = await empaquetar(process.cwd(), { entryPoint: resolve("src/modelos/_vitrina.tsx") });
limpiar = soltar;
const chromiumOptions = { gl: "angle" };
for (const par of pares) {
  const [id, cuadro] = par.split(":");
  const inputProps = { id, cuadro: Number(cuadro) };
  const carpeta = join(destino, id);
  if (revision) {
    mkdirSync(carpeta, { recursive: true });
    // Lo de una revisión anterior con otras opciones no se queda: una arcilla vieja se leería como la de ahora.
    for (const viejo of ["desde-referencia.png", "arcilla.png", "piezas.json"]) rmSync(join(carpeta, viejo), { force: true });
    const base = { ...inputProps, vuelta: true, limpio: true };
    // Un solo Chrome para todas las tomas: abrir uno por imagen era lo que más tardaba.
    const puppeteerInstance = await openBrowser("chrome", { chromiumOptions });
    try {
      const composition = await selectComposition({ serveUrl, id: `${id}--vuelta`, inputProps: base, chromiumOptions, puppeteerInstance });
      const tomas = TOMAS.map(([nombre, azimut, elevacion]) => [nombre, { ...base, camara: { azimut, elevacion } }]);
      if (camara) tomas.push(["desde-referencia", { ...base, camara }]);
      // La arcilla, desde el ángulo de la foto si se dio; si no, a tres cuartos y un poco desde arriba.
      if (arcilla) tomas.push(["arcilla", { ...base, arcilla: true, camara: camara ?? { azimut: 45, elevacion: 20 } }]);
      let informe = null;
      for (const [nombre, deToma] of tomas) {
        const output = join(carpeta, nombre + ".png");
        const primera = nombre === tomas[0][0];
        const props = primera ? { ...deToma, informe: true } : deToma;
        await renderStill({
          serveUrl,
          // El componente recibe las props de la composición ya resuelta, no `inputProps`: van en las dos.
          composition: { ...composition, props: { ...composition.props, ...props } },
          inputProps: props,
          frame: 0,
          scale: 1.6,
          output,
          imageFormat: "png",
          overwrite: true,
          chromiumOptions,
          puppeteerInstance,
          // Las mallas del modelo llegan por la consola de la página (vitrina.tsx, `informar`).
          onBrowserLog: (log) => {
            if (primera && log.text.startsWith("REVISION3D ")) informe = log.text.slice(11);
          },
        });
        console.log(output);
      }
      // Sin informe se sigue: las imágenes salen igual y `revisar` solo se queda sin los avisos de geometría.
      if (informe) writeFileSync(join(carpeta, "piezas.json"), informe + "\n");
    } finally {
      await puppeteerInstance.close({ silent: true });
    }
    continue;
  }
  const composition = await selectComposition({ serveUrl, id, inputProps, chromiumOptions });
  rmSync(join(carpeta, "vista.jpg"), { force: true }); // la de antes, con fondo
  await renderStill({ serveUrl, composition, inputProps, frame: 0, output: join(carpeta, "vista.webp"), imageFormat: "webp", overwrite: true, chromiumOptions });
  await renderMedia({
    serveUrl,
    composition,
    inputProps,
    codec: "vp9",
    imageFormat: "png",
    pixelFormat: "yuva420p",
    crf: 34,
    scale: 0.75,
    outputLocation: join(carpeta, "vista.webm"),
    overwrite: true,
    chromiumOptions,
  });
  // La vuelta, a tamaño entero (en la ficha se puede acercar) y con un cuadro clave cada 6: saltar a un ángulo cualquiera
  // decodifica 5 cuadros como mucho, no los 144 (36 por vuelta, a cuatro alturas).
  const vuelta = await selectComposition({ serveUrl, id: `${id}--vuelta`, inputProps, chromiumOptions });
  await renderMedia({
    serveUrl,
    composition: vuelta,
    inputProps: { ...inputProps, vuelta: true },
    codec: "vp9",
    imageFormat: "png",
    pixelFormat: "yuva420p",
    crf: 44,
    outputLocation: join(carpeta, "vuelta.webm"),
    overwrite: true,
    chromiumOptions,
    ffmpegOverride: ({ args }) => [...args.slice(0, -1), "-g", "6", args[args.length - 1]],
  });
  console.log(carpeta);
}
soltar();
