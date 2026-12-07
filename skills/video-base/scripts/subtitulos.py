"""
Las palabras de un video, cada una con su tiempo, para sus subtítulos en la Entrega (`server/subtitulos.ts`): sin
agente ni IA de pago, con el transcriptor local de Sloth (Whisper con NVIDIA, Parakeet sin ella) y el mismo alineador
que las voces de los videos. Lo demás (los renglones, el .srt y grabarlos en el video) lo hace el servidor.

    python subtitulos.py <video> <palabras.json> [--sin-colas]

Escribe `[{"text", "start", "end"}, ...]`, en segundos. Lo que va diciendo («Transcribiendo: 40 % (faltan 12 s).») sale
por la salida, y el servidor lo enseña tal cual. Con `--sin-colas` (el Audio Studio), cada palabra se recorta a lo que
de verdad suena: el alineador a veces la estira sobre el silencio que la sigue, y ese silencio es una pausa.
"""

import array
import json
import sys
import wave
from pathlib import Path

from sloth import MODELOS, proceso, wav16k

# Trozos de 20 ms; lo que suena 18 dB por debajo de lo más fuerte de la palabra ya no es ella (es aire o ruido), y un
# cuarto de segundo así ya es silencio: lo que venga detrás (una respiración, un golpe) tampoco es la palabra.
TROZO = 0.02
CALLADO = 0.125
SILENCIO = 0.25
MARGEN = 0.04


def recortar_colas(palabras: list[dict], voz: Path) -> list[dict]:
    """
    Quita a cada palabra el silencio de sus bordes, medido en el WAV de 16 kHz en el que se transcribió: desde lo más
    fuerte de la palabra hacia cada lado, hasta el primer silencio que dure `SILENCIO`.
    """
    with wave.open(str(voz), "rb") as w:
        muestras = array.array("h", w.readframes(w.getnframes()))
        tasa = w.getframerate()
    paso = int(tasa * TROZO)
    energia = [
        (sum(m * m for m in muestras[i : i + paso]) / paso) ** 0.5 for i in range(0, len(muestras) - paso + 1, paso)
    ]
    for p in palabras:
        a = max(0, int(p["start"] / TROZO))
        b = min(len(energia), int(p["end"] / TROZO) + 1)
        if b - a < 3:
            continue
        pico = max(range(a, b), key=lambda i: energia[i])
        tope = energia[pico] * CALLADO
        largo = round(SILENCIO / TROZO)

        def borde(paso_: int, hasta: int) -> int:
            """El último trozo que suena antes del primer silencio largo, yendo del pico hacia `hasta`."""
            ultimo, callados, i = pico, 0, pico
            while i != hasta:
                if energia[i] >= tope:
                    ultimo, callados = i, 0
                else:
                    callados += 1
                    if callados >= largo:
                        break
                i += paso_
            return ultimo

        a, b = borde(-1, a - 1), borde(1, b) + 1
        # Nunca la alarga: solo le quita lo callado de los bordes, con un margen para no comerse la última sílaba.
        p["start"] = round(max(p["start"], a * TROZO - MARGEN), 3)
        p["end"] = round(min(p["end"], b * TROZO + MARGEN), 3)
    return palabras


def main(video: Path, salida: Path, sin_colas: bool = False) -> None:
    # Junto a la salida y no en %TEMP%: en la carpeta de los subtítulos del video.
    voz = salida.with_name("voz.16k.wav")
    try:
        try:
            wav16k(video, voz)
        except Exception:
            raise SystemExit("No pude sacar el sonido del video: ¿tiene audio?")
        palabras = proceso("transcribir.py", [str(voz)], {"modelos": str(MODELOS), "alineador": "xlsr-53-es"})["words"]
        if sin_colas:
            palabras = recortar_colas(palabras, voz)
    finally:
        voz.unlink(missing_ok=True)
    salida.write_text(json.dumps(palabras, ensure_ascii=False), encoding="utf-8")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]), "--sin-colas" in sys.argv[3:])
