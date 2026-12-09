"""Lo que comparten los scripts: el Python de La Fábrica y sus procesos, FFmpeg y el espacio de los renders."""

import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")

# El Python de La Fábrica, sus modelos, sus procesos, los turnos, el disco y FFmpeg son los de video-base (`sloth.py`,
# `espacio.py`), que saben dónde deja todo la app en cada computadora. Al final de la ruta: los scripts de esta skill
# ganan a los de igual nombre de la base.
sys.path.append(str(Path(__file__).resolve().parents[2] / "video-base" / "scripts"))
from espacio import (DISCO_MINIMO_GB, TEMP, comprobar_disco, enlazar_modulos as _enlazar_modulos,  # noqa: E402,F401
                     limpiar_temporales)
from sloth import (BANDERAS, MODELOS, PROCESOS, ffmpeg, ffmpeg_h264, proceso, python_sloth, sloth,  # noqa: E402,F401
                   turno, turno_gpu, turno_youtube, wav16k)


def turno_render():
    """
    Un render a la vez en la máquina. Dos a la vez se reparten el procesador y la tarjeta y tardan más que uno tras
    otro: el 19 de octubre, dos episodios renderizando juntos tardaron 20 min en lo que uno solo hace en 12.
    """
    return turno("render", "Esperando turno: otro episodio está renderizando.")


PLANTILLA = Path(__file__).resolve().parent.parent / "plantilla"


def marca(raiz: Path) -> dict:
    """
    La marca del noticiero (ver «La marca» en el SKILL): la de la carpeta de trabajo, que es la que el usuario cambia; si
    no hay, la que el episodio copió al crearse; si tampoco, la de la plantilla. Si el episodio nació con `--marca`, su
    copia lo dice en `marca` y manda `marcas/<marca>.json` de la carpeta de trabajo.
    """
    copia = raiz / "src" / "marca.json"
    elegida = json.loads(copia.read_text(encoding="utf8")).get("marca") if copia.exists() else None
    propia = raiz.parent / "marcas" / f"{elegida}.json" if elegida else raiz.parent / "marca.json"
    for f in (propia, copia, PLANTILLA / "src" / "marca.json"):
        if f.exists():
            return json.loads(f.read_text(encoding="utf8"))
    return {}


MODULOS = Path(os.environ.get("LOCALAPPDATA") or Path.home() / ".cache") / "video-el-diff" / "modulos"


def enlazar_modulos(raiz: Path) -> None:
    """Enlaza `node_modules` a `%LOCALAPPDATA%/video-el-diff/modulos/<huella>` usando `espacio.py` de video-base."""
    huella = hashlib.sha1((PLANTILLA / "package-lock.json").read_bytes()).hexdigest()[:10]
    vecinos = [*MODULOS.glob("*/node_modules"), *Path.cwd().glob("*/node_modules"), *Path.cwd().parent.glob("*/node_modules")]
    _enlazar_modulos(raiz, "video-el-diff", PLANTILLA, vecinos, casa=MODULOS / huella)


def sonoridad(archivo: Path) -> dict:
    """
    Sonoridad integrada (`lufs`) y pico real (`pico`, dBTP) con `ebur128`, la medida de las plataformas y la de
    `sonoridad` en ffmpeg.mjs de video-base. Mide lo mismo que `loudnorm` en una vigésima parte del tiempo: 1 s contra
    23 en los 6 min de un episodio (loudnorm sube todo a 192 kHz).
    """
    # -vn: sin él, FFmpeg también decodifica el video (un segundo de cada pasada, para nada).
    r = subprocess.run(["ffmpeg", "-nostdin", "-hide_banner", "-nostats", "-i", str(archivo), "-vn", "-af", "ebur128=peak=true",
                        "-f", "null", "-"], capture_output=True, text=True, encoding="utf8", errors="replace")
    resumen = r.stderr[r.stderr.rfind("Summary:"):]
    i = re.search(r"I:\s+(-?[\d.]+|-inf) LUFS", resumen)
    tp = re.search(r"Peak:\s+(-?[\d.]+|-inf) dBFS", resumen)
    if r.returncode or not i or not tp:
        raise SystemExit(f"FFmpeg no pudo medir la sonoridad de {archivo}:\n{r.stderr[-2000:]}")
    return {"lufs": float(i[1]), "pico": float(tp[1])}  # float("-inf") vale: es el silencio


LUFS = -14
TOPE = -1.5  # dBTP, medido en el archivo final (ya en AAC)


def masterizar(audio: Path, salida: Path, retraso: int = 0) -> dict:
    """
    Deja el audio de `audio` a -14 LUFS con el pico real por debajo de -1.5 dBTP, medidos en el AAC 256k que escribe en
    `salida` (.m4a). `retraso`: muestras de silencio delante (la portada, que es el primer cuadro). Devuelve
    `{"lufs", "pico"}` medidos en el AAC.

    La mezcla trae picos de sobra (la voz a -19.4 LUFS llega con -3 dBTP): subirla 5 dB sin más los pasaba de 0. Por eso
    un limitador a 192 kHz (ve los picos entre muestras) recorta los picos con margen, y la ganancia, una sola para todo
    el audio (lineal), se ajusta hasta que lo limitado da -14. El AAC sube el pico unas décimas: si se pasa del tope, se
    baja el limitador y se codifica otra vez. Antes medía con loudnorm y codificaba el AAC en cada vuelta: en des-to, 6
    minutos; así, uno, casi todo el AAC (el codificador rápido de FFmpeg tarda 7 s, pero mete más ruido en los agudos).
    Se escribe a un temporal y se renombra al final: uno cortado no queda como bueno.
    """
    ganancia = LUFS - sonoridad(audio)["lufs"]
    limite = TOPE - 1.0
    limitado = salida.with_name(salida.stem + ".limitado.wav")
    temporal = salida.with_name(salida.stem + ".parcial" + salida.suffix)
    try:
        for _ in range(3):
            for _ in range(4):
                ffmpeg("-i", str(audio), "-vn", "-af", f"volume={ganancia:.2f}dB,aresample=192000,alimiter=limit="
                       f"{10 ** (limite / 20):.4f}:attack=1:release=60:level=false,aresample=48000", "-c:a", "pcm_f32le",
                       str(limitado))
                falta = LUFS - sonoridad(limitado)["lufs"]
                if abs(falta) <= 0.1:
                    break
                ganancia += falta  # el limitador se come algo de volumen: se sube lo que falte
            ffmpeg("-i", str(limitado), "-af", f"adelay=delays={retraso}S:all=1" if retraso else "anull", "-c:a", "aac",
                   "-b:a", "256k", str(temporal))
            hecho = sonoridad(temporal)
            if hecho["pico"] <= TOPE:
                break
            limite -= hecho["pico"] - TOPE + 0.1
    finally:
        limitado.unlink(missing_ok=True)
    reemplazar(temporal, salida)
    return hecho


def reemplazar(temporal: Path, destino: Path) -> None:
    """Pone `temporal` en lugar de `destino`. Si La Fábrica lo tiene abierto (lo sirve al panel), Windows no deja reemplazarlo,
    pero sí apartarlo y borrarlo después."""
    try:
        os.replace(temporal, destino)
    except PermissionError:
        viejo = destino.with_name(destino.name + ".viejo")
        viejo.unlink(missing_ok=True)
        os.replace(destino, viejo)
        os.replace(temporal, destino)
        try:
            viejo.unlink()
        except OSError:
            pass
