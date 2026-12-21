"""
El video largo de donde salen los clips, y lo que dice: lo baja (un enlace de YouTube u otra red) o toma el archivo que
dio el usuario, y lo transcribe con el transcriptor de Sloth. Todo con `fuente.py` de video-base.

    python -I -B -X utf8 <skill>/scripts/nuevo.py <enlace o archivo>

Se corre en la carpeta del proyecto (la de `Carpeta:`). Deja en `fuentes/video/`: video.mp4, video.info.json,
transcripcion.json y transcripcion.txt (una frase por línea, con su [m:ss.s]), que es lo que se lee para elegir los
momentos. Otra vez no baja ni transcribe nada que ya esté.
"""

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

BASE = Path(__file__).resolve().parents[2] / "video-base" / "scripts"
CARPETA = Path("fuentes") / "video"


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
        print(f"Copiando {origen.name}…")
        shutil.copy2(origen, video)
    info = {"title": origen.stem, "width": m["width"], "height": m["height"], "duration": round(m["duration"], 3)}
    (CARPETA / "video.info.json").write_text(json.dumps(info, ensure_ascii=False), encoding="utf-8")


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    fuente = sys.argv[1]
    CARPETA.mkdir(parents=True, exist_ok=True)
    local = Path(fuente).expanduser()
    if local.is_file():
        traer_archivo(local.resolve())
    elif not fuente.startswith(("http://", "https://")):
        sys.exit(f"No encontré el archivo {fuente}, y no es un enlace.")
    m = medir(CARPETA / "video.mp4") if (CARPETA / "video.mp4").exists() else None
    if m and not m["audio"]:
        sys.exit("El video no tiene sonido: sin voz no hay qué transcribir ni de dónde elegir los momentos.")
    # fuente.py: con el video ya en la carpeta no baja nada y solo transcribe; con un enlace, baja y transcribe.
    # Lo que va diciendo (la descarga, cuánto falta de la transcripción) sale tal cual; la transcripción entera que
    # imprime al final no: está en transcripcion.txt y se lee de ahí una sola vez.
    p = subprocess.Popen([sys.executable, "-B", "-X", "utf8", str(BASE / "fuente.py"), fuente, str(CARPETA)],
                         stdout=subprocess.PIPE, text=True, encoding="utf-8", errors="replace")
    callar = False
    for linea in p.stdout:
        callar = callar or linea.startswith("idioma:")
        if not callar:
            print(linea, end="", flush=True)
    if p.wait() != 0:
        sys.exit("No salió el video o su transcripción (arriba dice por qué).")
    m = medir(CARPETA / "video.mp4")
    if not m["audio"]:
        sys.exit("El video no tiene sonido: sin voz no hay qué transcribir ni de dónde elegir los momentos.")
    t = json.loads((CARPETA / "transcripcion.json").read_text(encoding="utf-8"))
    minutos = m["duration"] / 60
    print(f"✓ {CARPETA / 'video.mp4'}: {m['width']}×{m['height']}, {minutos:.1f} min, idioma {t.get('idioma')}, "
          f"{len(t['segmentos'])} frases.")
    print(f"Lo que dice, con su minuto: {CARPETA / 'transcripcion.txt'} (léelo entero para elegir los momentos).")


if __name__ == "__main__":
    main()
