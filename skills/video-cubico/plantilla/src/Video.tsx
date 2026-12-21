// El video: el mundo de bloques, la voz con sus sonidos y encima los subtítulos (de tres en tres palabras, la que suena
// en el color de acento) y los letreros de `texto`. Las letras son gruesas y con un relieve de bloque (sombras en
// escalón), sin redondeos ni cápsulas.
import React, { useEffect, useState } from "react";
import { AbsoluteFill, Audio, continueRender, delayRender, staticFile, useCurrentFrame } from "remotion";
import { Mundo } from "./mundo/Mundo";
import { ALTO, FPS, HORIZONTAL, PAL, PLAN, mezcla, type Palabra } from "./plan";

const LETRA = "Cubico";

const useLetra = () => {
  const [espera] = useState(() => delayRender("la letra"));
  useEffect(() => {
    const f = new FontFace(LETRA, `url(${staticFile("letra/Inter-900.woff2")}) format("woff2")`, { weight: "900" });
    f.load()
      .then((l) => document.fonts.add(l))
      .catch(() => undefined)
      .finally(() => continueRender(espera));
  }, [espera]);
};

/** El relieve de bloque: la misma letra corrida hacia abajo y a la derecha, en escalones de un color oscuro. */
const relieve = (px: number) => {
  const oscuro = mezcla(PAL.texto === "#ffffff" ? "#1a1420" : PAL.texto, "#000000", 0.35);
  return Array.from({ length: px }, (_, i) => `${i + 1}px ${i + 1}px 0 ${oscuro}`).join(", ");
};

type Frase = { palabras: Palabra[]; desde: number; hasta: number };

const frases = (ps: Palabra[]): Frase[] => {
  const l: Frase[] = [];
  let actual: Palabra[] = [];
  ps.forEach((p, i) => {
    actual.push(p);
    const sigue = ps[i + 1];
    const corta = !sigue || actual.length >= 3 || /[.,;:!?…]$/.test(p.w) || sigue.s - p.e > 0.35;
    if (corta) {
      l.push({ palabras: actual, desde: actual[0].s - 0.05, hasta: sigue ? sigue.s - 0.05 : p.e + 0.5 });
      actual = [];
    }
  });
  return l;
};

const FRASES = frases(PLAN.palabras);

const Subtitulos: React.FC = () => {
  const f = useCurrentFrame();
  const t = f / FPS;
  const fr = FRASES.find((x) => t >= x.desde && t < x.hasta);
  if (!fr) return null;
  const entra = Math.min(1, Math.floor((t - fr.desde) * FPS) / 3);
  const tam = HORIZONTAL ? 74 : 88;
  return (
    <div
      style={{
        position: "absolute",
        left: HORIZONTAL ? 160 : 90,
        right: HORIZONTAL ? 160 : 90,
        top: HORIZONTAL ? 820 : 1120,
        display: "flex",
        flexWrap: "wrap",
        justifyContent: "center",
        gap: "0 22px",
        transform: `scale(${0.9 + 0.1 * entra})`,
        fontFamily: LETRA,
        fontWeight: 900,
        fontSize: tam,
        lineHeight: 1.12,
        textAlign: "center",
        letterSpacing: "-0.01em",
      }}
    >
      {fr.palabras.map((p, i) => {
        const suena = t >= p.s - 0.03 && t <= Math.max(p.e, p.s + 0.12);
        return (
          <span key={i} style={{ color: suena ? PAL.acento : PAL.texto, textShadow: relieve(7), WebkitTextStroke: `3px ${mezcla("#000000", PAL.cielo, 0.15)}`, paintOrder: "stroke fill" }}>
            {p.w}
          </span>
        );
      })}
    </div>
  );
};

/** Los letreros de `texto`: grandes y arriba, unos dos segundos, con su relieve. */
const Letreros: React.FC = () => {
  const f = useCurrentFrame();
  const m = [...PLAN.momentos].reverse().find((x) => x.texto && f >= x.desde && f < x.desde + FPS * 2.2);
  if (!m) return null;
  const k = f - m.desde;
  const escala = k < 2 ? 0.6 : k < 4 ? 1.08 : 1;
  const sale = f > m.desde + FPS * 2.2 - 4 ? 0 : 1;
  return (
    <div
      style={{
        position: "absolute",
        left: 60,
        right: 60,
        top: HORIZONTAL ? 110 : 330,
        textAlign: "center",
        fontFamily: LETRA,
        fontWeight: 900,
        fontSize: HORIZONTAL ? 120 : 132,
        lineHeight: 1.02,
        color: PAL.acento,
        textShadow: relieve(12),
        WebkitTextStroke: `4px ${mezcla("#000000", PAL.cielo, 0.1)}`,
        paintOrder: "stroke fill",
        transform: `scale(${escala})`,
        opacity: sale,
        textTransform: "uppercase",
      }}
    >
      {m.texto}
    </div>
  );
};

/** `limpio`: sin subtítulos ni letreros (el fondo de la portada de respaldo). */
export const Video: React.FC<{ limpio?: boolean }> = ({ limpio = false }) => {
  useLetra();
  return (
    <AbsoluteFill style={{ backgroundColor: PAL.cielo, height: ALTO }}>
      <Mundo />
      {limpio ? null : <Subtitulos />}
      {limpio ? null : <Letreros />}
      {PLAN.audio ? <Audio src={staticFile(PLAN.audio)} /> : null}
    </AbsoluteFill>
  );
};
