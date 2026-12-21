"""
El video largo de donde salen los clips, y lo que dice palabra por palabra: lo baja (un enlace de YouTube u otra red,
con `bajar` de `fuente.py` de video-base) o toma el archivo que dio el usuario, y lo transcribe una sola vez con el
transcriptor de Sloth.

    python -I -B -X utf8 <skill>/scripts/nuevo.py <enlace o archivo> [--idioma es|otro]

Se corre en la carpeta del proyecto (la de `Carpeta:`). Deja en `fuentes/video/`: video.mp4, video.info.json,
palabras.json (cada palabra con su segundo: de ahí salen los subtítulos de todos los clips), transcripcion.json y
transcripcion.txt (una frase por línea, con su [m:ss.s]), que es lo que se lee para elegir los momentos.

`--idioma`: en español (lo de siempre) cada palabra lleva su tiempo exacto, del alineador. En otro idioma va el
transcriptor que reconoce cualquiera, por frases, y cada palabra reparte el tiempo de su frase (los subtítulos quedan
un poco menos justos). Sin la opción, lo dice el video de YouTube (`language` de yt-dlp) y, si no lo dice, español.
Otra vez no baja ni transcribe nada que ya esté.
"""

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parents[2] / "video-base" / "scripts"
sys.path.insert(0, str(BASE))

from fuente import MINIMO, YOUTUBE, altura, bajar  # noqa: E402
from sloth import MODELOS, proceso, wav16k  # noqa: E402

CARPETA = Path("fuentes") / "video"
# Una frase de transcripcion.txt acaba en su punto, en un silencio de más de 0,7 s o a las 30 palabras.
PAUSA, LARGA = 0.7, 30


def medir(video: Path) -> dict:
    """Ancho, alto, duración y si tiene sonido, con ffprobe."""
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration",
                        "-of", "json", str(video)], capture_output=True, text=True, encoding="utf-8")
    if r.returncode != 0:
        sys.exit(f"No pude leer {video}: ¿es un archivo de video?")
    d = json.loads(r.stdout)
    v = next((s for s in d.get("streams", []) if s.get("codec_type") == "video"), {})
    return {"width": v.get("width"), "height": v.get("height"), "duration": float(d.get("format", {}).get("duration") or 0),
            "audio": any(s.get("codec_type") == "audio" for s in d.get("streams", []))}


def traer_archivo(origen: Path) -> None:
    """El archivo del usuario, enlazado (no vuelve a ocupar los GB) o copiado si está en otra unidad. Se llama
    video.mp4 aunque sea .mov o .mkv: FFmpeg lo reconoce por dentro, no por el nombre."""
    video = CARPETA / "video.mp4"
    if video.exists():
        return
    m = medir(origen)
    try:
        os.link(origen, video)
    except OSError:
        print(f"Copiando {origen.name}…", flush=True)
        shutil.copy2(origen, video)
    info = {"title": origen.stem, "width": m["width"], "height": m["height"], "duration": round(m["duration"], 3)}
    (CARPETA / "video.info.json").write_text(json.dumps(info, ensure_ascii=False), encoding="utf-8")


def frases_de(palabras: list[dict]) -> list[dict]:
    salida, actual = [], []
    for p in palabras:
        if actual and (p["start"] - actual[-1]["end"] > PAUSA or len(actual) >= LARGA):
            salida.append(actual)
            actual = []
        actual.append(p)
        if re.search(r"[.!?…]$", p["text"].strip()):
            salida.append(actual)
            actual = []
    if actual:
        salida.append(actual)
    return [{"start": f[0]["start"], "end": f[-1]["end"], "text": " ".join(p["text"].strip() for p in f)} for f in salida]


def repartir(segmentos: list[dict]) -> list[dict]:
    """Sin alineador: cada frase reparte su tiempo entre sus palabras, según su largo."""
    palabras = []
    for s in segmentos:
        ws = s["text"].split()
        total = sum(len(w) + 1 for w in ws) or 1
        t = s["start"]
        for w in ws:
            paso = (s["end"] - s["start"]) * (len(w) + 1) / total
            palabras.append({"text": w, "start": round(t, 3), "end": round(t + paso, 3)})
            t += paso
    return palabras


def transcribir(video: Path, idioma: str) -> None:
    voz = (CARPETA / "voz.wav").resolve()
    if not voz.exists():
        wav16k(video, voz)
    if idioma == "es":
        palabras = proceso("transcribir.py", [str(voz)], {"modelos": str(MODELOS), "alineador": "xlsr-53-es"})["words"]
    else:
        d = proceso("transcribir-ajeno.py", [str(voz)], {"modelos": str(MODELOS)})
        idioma = d.get("idioma") or "otro"
        palabras = repartir(d["segmentos"])
    palabras = [p for p in palabras if p.get("text", "").strip()]
    (CARPETA / "palabras.json").write_text(json.dumps(palabras, ensure_ascii=False), encoding="utf-8")
    frases = frases_de(palabras)
    (CARPETA / "transcripcion.json").write_text(json.dumps({"idioma": idioma, "segmentos": frases}, ensure_ascii=False,
                                                           indent=1), encoding="utf-8")
    lineas = [f"[{int(f['start'] // 60)}:{f['start'] % 60:04.1f}] {f['text']}" for f in frases]
    (CARPETA / "transcripcion.txt").write_text("\n".join(lineas) + "\n", encoding="utf-8")
    voz.unlink(missing_ok=True)


def main() -> None:
    args = sys.argv[1:]
    idioma = args[args.index("--idioma") + 1] if "--idioma" in args else None
    if idioma:
        i = args.index("--idioma")
        del args[i:i + 2]
    if len(args) != 1:
        sys.exit(__doc__)
    fuente = args[0]
    CARPETA.mkdir(parents=True, exist_ok=True)
    video = CARPETA / "video.mp4"
    local = Path(fuente).expanduser()
    if local.is_file():
        traer_archivo(local.resolve())
    elif not fuente.startswith(("http://", "https://")):
        sys.exit(f"No encontré el archivo {fuente}, y no es un enlace.")
    elif not video.exists():
        bajar(fuente, CARPETA, bool(YOUTUBE.search(fuente)))
    info = json.loads((CARPETA / "video.info.json").read_text(encoding="utf-8"))
    m = medir(video)
    if not m["audio"]:
        sys.exit("El video no tiene sonido: sin voz no hay qué transcribir ni de dónde elegir los momentos.")
    if YOUTUBE.search(fuente) and altura(CARPETA) < MINIMO:
        print(f"AVISO: el video quedó en {altura(CARPETA)}p: YouTube frenó la descarga. Sirve para elegir los momentos, "
              "no para los clips: borra fuentes/video/video.mp4 y vuelve a correr nuevo.py antes de cortarlos.")
    if not idioma:
        idioma = "es" if str(info.get("language") or "es").lower().startswith("es") else "otro"
    if not (CARPETA / "transcripcion.txt").exists():
        transcribir(video, idioma)
    t = json.loads((CARPETA / "transcripcion.json").read_text(encoding="utf-8"))
    print(f"✓ {CARPETA / 'video.mp4'}: «{info.get('title')}», {m['width']}×{m['height']}, {m['duration'] / 60:.1f} min, "
          f"idioma {t.get('idioma')}, {len(t['segmentos'])} frases.")
    print(f"Lo que dice, con su minuto: {CARPETA / 'transcripcion.txt'} (léelo entero para elegir los momentos).")


if __name__ == "__main__":
    main()
