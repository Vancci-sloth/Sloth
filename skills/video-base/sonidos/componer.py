"""
Compone los efectos de sonido comunes de video-base y los deja junto a este archivo (`<nombre>.ogg`). Ya van hechos en
el repo: solo se corre para cambiar uno, y con la misma semilla sale igual.

    python -B -X utf8 componer.py [nombre ...]

- `revelacion`: el golpe dramático del secreto dicho («tan, tan, taaan»): dos golpes cortos de orquesta y uno largo,
  disonante, con redoble y cuerdas que tiemblan. 3,8 s; el golpe largo cae a los 0,64 s.
- `suspenso`: el acorde que corta a la cara de sorpresa: un golpe seco de cuerdas en un acorde disminuido, con timbal,
  que se queda temblando y se apaga. 2,6 s.

Son nuestros (CC0, ver LICENCIAS.md). Necesita numpy y FFmpeg.
"""

import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI.parent / "scripts"))
import numpy as np  # noqa: E402
from sintesis import SR, cuerdas, metales, nota, platillo, poner, redoble, reverb, semilla, timbal, vacia, guardar  # noqa: E402


def golpe_orquesta(pista, inicio: float, notas: list[int], dur: float, gan: float = 1.0) -> None:
    """Metales y cuerdas a la vez en `notas` (MIDI), con timbal en la más grave. Corto (`dur` < 0,5) es seco: cae
    enseguida, para que cada golpe se oiga suelto."""
    seco = np.exp(-np.arange(int(dur * SR)) / SR / 0.07) if dur < 0.5 else 1
    for i, m in enumerate(notas):
        poner(pista, metales(nota(m), dur, 1.0) * seco, inicio, 0.30 * gan, pan=(i - len(notas) / 2) * 0.15)
        poner(pista, cuerdas(nota(m + 12), dur, ataque=0.01) * seco, inicio, 0.18 * gan, pan=-(i - len(notas) / 2) * 0.2)
    golpe = timbal(nota(notas[0]), 2.2)
    if dur < 0.5:
        golpe = golpe[: int(0.3 * SR)] * np.exp(-np.arange(int(0.3 * SR)) / SR / 0.06)
    poner(pista, golpe, inicio, 1.1 * gan)


def revelacion():
    semilla(31)
    pista = vacia(3.8)
    # Tan, tan: dos golpes secos en Re, en octavas, tan fuertes como el tercero.
    for t in (0.0, 0.32):
        golpe_orquesta(pista, t, [38, 50, 57, 62], 0.3, 1.4)
    # Taaan: Re menor con la novena bemol arriba, más grave y largo, con cuerdas que tiemblan y un platillo.
    golpe_orquesta(pista, 0.64, [26, 38, 45, 50, 53], 1.9)
    for i, m in enumerate((62, 65, 69, 75)):
        poner(pista, cuerdas(nota(m), 2.6, tremolo=13, ataque=0.03), 0.64, 0.08, pan=(i - 1.5) * 0.4)
    poner(pista, redoble(nota(26), 1.4, crece=False), 0.9, 0.4)
    poner(pista, platillo(2.6), 0.64, 0.35)
    return reverb(pista, 2.4, 0.18)


def suspenso():
    semilla(47)
    pista = vacia(2.6)
    # Si disminuido con séptima, cerrado, en las cuerdas: el golpe y el trémolo que se apaga.
    for i, m in enumerate((47, 50, 53, 56, 59, 62, 65, 68)):
        c = cuerdas(nota(m), 2.4, tremolo=14 + i * 0.3, ataque=0.01)
        c *= np.exp(-np.arange(len(c)) / SR / 0.9) * 0.7 + 0.3
        poner(pista, c, 0.0, 0.16, pan=(i - 3.5) * 0.2)
    poner(pista, metales(nota(35), 0.5, 1.0), 0.0, 0.35)
    poner(pista, timbal(nota(35), 2.2), 0.0, 0.9)
    poner(pista, platillo(1.4), 0.0, 0.18)
    return reverb(pista, 2.0, 0.3)


SONIDOS = {"revelacion": revelacion, "suspenso": suspenso}

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    for nombre in sys.argv[1:] or SONIDOS:
        if nombre not in SONIDOS:
            sys.exit(f"No conozco «{nombre}»: {', '.join(SONIDOS)}.")
        guardar(SONIDOS[nombre](), AQUI / f"{nombre}.ogg")
        print(f"listo: {AQUI / f'{nombre}.ogg'}")
