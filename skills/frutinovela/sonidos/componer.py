"""
Compone los sonidos de telenovela de la frutinovela y los deja junto a este archivo (`<nombre>.ogg`). Ya van hechos en
el repo: solo se corre para cambiar uno, y con la misma semilla sale igual. Los instrumentos son los de
`video-base/scripts/sintesis.py`; los golpes comunes (`revelacion`, `suspenso`) están en `video-base/sonidos/`.

    python -B -X utf8 componer.py [nombre ...]

- `cortinilla`: el paso de una escena a otra: un glisando de arpa que sube y abre en un acorde de cuerdas cálido
  (Fa con séptima mayor), con un platillo suave que crece hacia él. 2,2 s; el acorde llega a los 0,6 s.
- `cierre`: el tema del «continuará»: redoble de timbal que crece, y en el segundo 1 los metales dicen mi-fa-mi sobre
  La menor, con golpe de platillo y el acorde final que se queda. 4,8 s.

Son nuestros (CC0, ver LICENCIAS.md). Necesita numpy y FFmpeg.
"""

import sys
from pathlib import Path

AQUI = Path(__file__).resolve().parent
sys.path.insert(0, str(AQUI.parent.parent / "video-base" / "scripts"))
from sintesis import arpa, cuerdas, guardar, metales, nota, platillo, poner, redoble, reverb, semilla, timbal, vacia  # noqa: E402


def cortinilla():
    semilla(53)
    pista = vacia(2.2)
    # Glisando de arpa en Do mayor con novena, de Do3 a Mi6, en 0,6 s.
    escala = [m for o in (48, 60, 72) for m in (o, o + 2, o + 4, o + 7, o + 9)] + [84, 86, 88]
    for i, m in enumerate(escala):
        poner(pista, arpa(nota(m), 1.6), i * 0.6 / len(escala), 0.22, pan=-0.6 + 1.2 * i / len(escala))
    # Llega a Fa con séptima mayor en las cuerdas, que se abre y se apaga.
    for i, m in enumerate((41, 53, 57, 60, 64, 69, 72)):
        poner(pista, cuerdas(nota(m), 1.6, ataque=0.12), 0.55, 0.12, pan=(i - 3) * 0.25)
    poner(pista, arpa(nota(77), 1.6), 0.6, 0.3, pan=0.4)
    poner(pista, platillo(0.6, al_reves=True), 0.0, 0.12)
    return reverb(pista, 2.4, 0.35)


def cierre():
    semilla(61)
    pista = vacia(4.8)
    # Redoble en La grave, que crece hasta el golpe, con el platillo al revés.
    poner(pista, redoble(nota(33), 1.0), 0.0, 0.7)
    poner(pista, platillo(1.0, al_reves=True), 0.0, 0.25)
    # Los metales: mi-fa-mi (el último largo), sobre La menor en cuerdas graves.
    for t, m, d in ((1.0, 76, 0.32), (1.34, 77, 0.32), (1.68, 76, 2.4)):
        poner(pista, metales(nota(m), d, 1.0), t, 0.32, pan=-0.1)
        poner(pista, metales(nota(m - 12), d, 0.8), t, 0.22, pan=0.1)
    for i, m in enumerate((45, 52, 57, 60, 64)):
        poner(pista, cuerdas(nota(m), 3.6, tremolo=0 if i < 2 else 11, ataque=0.05), 1.0, 0.12, pan=(i - 2) * 0.3)
    # El golpe final: timbal, platillo y el acorde de La menor con novena que se queda.
    poner(pista, timbal(nota(33), 2.6), 1.68, 1.0)
    poner(pista, platillo(3.0), 1.68, 0.4)
    for i, m in enumerate((57, 64, 69, 71, 72)):
        poner(pista, cuerdas(nota(m + 12), 3.0, tremolo=12, ataque=0.03), 1.68, 0.07, pan=(i - 2) * 0.35)
    return reverb(pista, 2.8, 0.32)


SONIDOS = {"cortinilla": cortinilla, "cierre": cierre}

if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    for nombre in sys.argv[1:] or SONIDOS:
        if nombre not in SONIDOS:
            sys.exit(f"No conozco «{nombre}»: {', '.join(SONIDOS)}.")
        guardar(SONIDOS[nombre](), AQUI / f"{nombre}.ogg")
        print(f"listo: {AQUI / f'{nombre}.ogg'}")
