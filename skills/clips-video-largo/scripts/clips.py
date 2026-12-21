"""
Los clips, de `momentos.json` al MP4 terminado: corta cada momento del video largo, lo encuadra (vertical: centrado en
la cara más grande, que suele ser quien habla), le graba los subtítulos palabra por palabra, masteriza el sonido, lo
comprueba, le pone su portada y escribe `clips.md` con el título sugerido de cada uno.

    python -I -B -X utf8 <skill>/scripts/clips.py [--horizontal] [--solo 2] [--revisa]

Se corre en la carpeta del proyecto, después de `nuevo.py`. `--horizontal` hace los clips 16:9 (la línea
`Formato: horizontal`); sin ella, 9:16. `--solo 2` rehace solo el clip 2. `--revisa` solo comprueba `momentos.json` y
dice todos los ✗ de una vez, sin cortar nada.

`momentos.json`:

    {
      "largo": [30, 60],
      "clips": [
        {"inicio": "12:03.5", "fin": "12:48", "titulo": "El error que casi lo quiebra",
         "portada": "CASI LO QUIEBRA", "razon": "Abre con «perdí todo en un día»: engancha sin contexto.",
         "encuadre": "auto"}
      ]
    }

`inicio` y `fin` en segundos o como los da transcripcion.txt (m:ss.s o h:mm:ss); se ajustan al inicio y al final de la
frase más cercana (hasta 2 s) para no cortar una palabra. `largo`, de cuántos a cuántos segundos dura cada clip.
`encuadre`: `auto` (cara si la hay en la mitad del clip; si no, completo), `cara`, `completo` (el cuadro entero sobre
su propio fondo borroso, para pantallas y juegos) o un número de 0 a 1 (dónde va el centro, de izquierda a derecha).

Deja `out/NN-<título>.mp4`, `portada/NN-<título>.png`, `revision/NN-<título>.png` (la hoja para mirar el encuadre) y
`clips.md`. Lo de en medio va en `piezas/`.
"""

import json
import os
import re
import shutil
import subprocess
import sys
import unicodedata
from pathlib import Path

BASE = Path(__file__).resolve().parents[2] / "video-base" / "scripts"
sys.path.insert(0, str(BASE))

from sloth import MODELOS, ffmpeg, ffmpeg_h264, proceso  # noqa: E402

FUENTE = Path("fuentes") / "video"
FPS = 30
# Hasta dónde se mueve un borde para caer en el principio o el final de una frase.
AJUSTE = 2.0
# Lo que se tolera fuera de `largo` (la frase que se alarga un poco).
HOLGURA = 3.0
# El ámbar de Sloth (`--amber`) y el blanco, como los escribe ASS (&HBBGGRR), igual que los subtítulos de la Entrega.
AMBAR, BLANCO = "&H3DA3E8&", "&HFFFFFF&"


# ——— momentos.json ———

def segundos(v) -> float:
    if isinstance(v, (int, float)):
        return float(v)
    partes = [float(p) for p in str(v).strip().split(":")]
    s = 0.0
    for p in partes:
        s = s * 60 + p
    return s


def slug(texto: str) -> str:
    t = unicodedata.normalize("NFD", texto)
    t = "".join(c for c in t if unicodedata.category(c) != "Mn").lower()
    return re.sub(r"[^a-z0-9]+", "-", t).strip("-")[:40] or "clip"


def reloj(s: float) -> str:
    h, m = int(s // 3600), int(s % 3600 // 60)
    return f"{h}:{m:02d}:{s % 60:04.1f}" if h else f"{m}:{s % 60:04.1f}"


def ajustar(t: float, bordes: list[float]) -> float:
    cerca = min(bordes, key=lambda b: abs(b - t), default=t)
    return cerca if abs(cerca - t) <= AJUSTE else t


def leer_momentos(segmentos: list[dict], duracion: float) -> tuple[list[dict], list[str]]:
    """Los clips de momentos.json, ya ajustados a las frases, y todos los ✗ juntos."""
    try:
        m = json.loads(Path("momentos.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        sys.exit("✗ Falta momentos.json (ver la cabecera de este script).")
    except ValueError as e:
        sys.exit(f"✗ momentos.json no es JSON válido: {e}")
    largo = m.get("largo") or [20, 60]
    minimo, maximo = float(largo[0]), float(largo[1])
    inicios = [s["start"] for s in segmentos]
    finales = [s["end"] for s in segmentos]
    clips, errores = [], []
    for i, c in enumerate(m.get("clips") or [], 1):
        falta = [k for k in ("inicio", "fin", "titulo", "portada", "razon") if not str(c.get(k, "")).strip()]
        if falta:
            errores.append(f"✗ clip {i}: le falta {', '.join(falta)}.")
            continue
        try:
            a, b = ajustar(segundos(c["inicio"]), inicios), ajustar(segundos(c["fin"]), finales)
        except ValueError:
            errores.append(f"✗ clip {i}: no entiendo su inicio o su fin ({c['inicio']} – {c['fin']}).")
            continue
        b = min(b, duracion)
        # Un número exacto de fotogramas: así comprobar.mjs los cuenta justos.
        dur = round((b - a) * FPS) / FPS
        if a < 0 or a >= duracion:
            errores.append(f"✗ clip {i}: empieza en {reloj(a)}, fuera del video (dura {reloj(duracion)}).")
        elif not minimo - HOLGURA <= dur <= maximo + HOLGURA:
            errores.append(f"✗ clip {i}: dura {dur:.1f} s y van de {minimo:g} a {maximo:g} s.")
        enc = c.get("encuadre", "auto")
        if not (enc in ("auto", "cara", "completo") or (isinstance(enc, (int, float)) and 0 <= enc <= 1)):
            errores.append(f"✗ clip {i}: encuadre «{enc}»: va auto, cara, completo o un número de 0 a 1.")
        portada = str(c["portada"]).split()
        if not 2 <= len(portada) <= 5:
            errores.append(f"✗ clip {i}: la portada lleva de 2 a 5 palabras (lleva {len(portada)}).")
        clips.append({**c, "n": i, "a": a, "dur": dur, "encuadre": enc, "nombre": f"{i:02d}-{slug(c['titulo'])}"})
    if not clips and not errores:
        errores.append("✗ momentos.json no trae clips.")
    orden = sorted(clips, key=lambda c: c["a"])
    for x, y in zip(orden, orden[1:]):
        if y["a"] < x["a"] + x["dur"] - 0.5:
            errores.append(f"✗ los clips {x['n']} y {y['n']} se pisan ({reloj(y['a'])} empieza antes de que acabe el {x['n']}).")
    return clips, errores


# ——— Las palabras ———

def palabras_de_frases(segmentos: list[dict], a: float, dur: float) -> list[dict]:
    """Sin alineador (un video que no es en español): cada frase reparte su tiempo entre sus palabras, según su largo."""
    salida = []
    for s in segmentos:
        if s["end"] <= a or s["start"] >= a + dur:
            continue
        ws = s["text"].split()
        total = sum(len(w) + 1 for w in ws) or 1
        t = s["start"]
        for w in ws:
            paso = (s["end"] - s["start"]) * (len(w) + 1) / total
            if a <= t < a + dur:
                salida.append({"text": w, "start": round(t - a, 3), "end": round(min(t + paso, a + dur) - a, 3)})
            t += paso
    return salida


def palabras(clips: list[dict], video: Path, segmentos: list[dict], idioma: str) -> None:
    """`piezas/<clip>/palabras.json` de cada clip que no la tenga ya, del mismo tramo. En español, con el transcriptor y
    el alineador de Sloth (las de todos los clips de una vez: los modelos cargan una sola vez)."""
    faltan = []
    for c in clips:
        d = Path("piezas") / c["nombre"]
        hecho = d / "palabras.json"
        clave = {"a": c["a"], "dur": c["dur"]}
        if hecho.exists() and json.loads(hecho.read_text(encoding="utf-8")).get("tramo") == clave:
            continue
        if idioma != "es":
            hecho.write_text(json.dumps({"tramo": clave, "palabras": palabras_de_frases(segmentos, c["a"], c["dur"])},
                                        ensure_ascii=False), encoding="utf-8")
            continue
        voz = d / "voz.16k.wav"
        ffmpeg("-ss", f"{c['a']:.3f}", "-t", f"{c['dur']:.3f}", "-i", str(video), "-vn", "-ac", "1", "-ar", "16000",
               "-c:a", "pcm_s16le", str(voz))
        faltan.append((c, voz, clave, hecho))
    if not faltan:
        return
    print(f"Las palabras de {len(faltan)} clip(s), con su tiempo…", flush=True)
    r = proceso("transcribir.py", [str(v) for _, v, _, _ in faltan], {"modelos": str(MODELOS), "alineador": "xlsr-53-es"})
    trozos = r.get("trozos") or [r["words"]]
    for (c, voz, clave, hecho), ws in zip(faltan, trozos):
        hecho.write_text(json.dumps({"tramo": clave, "palabras": ws}, ensure_ascii=False), encoding="utf-8")
        voz.unlink(missing_ok=True)


# ——— Los subtítulos: palabra resaltada, como los de la Entrega de Sloth ———

def renglones(ws: list[dict]) -> list[list[dict]]:
    """De a tres palabras como mucho (18 letras), cortando en cada pausa de más de 0,4 s y al acabar una frase."""
    salida, actual = [], []
    largo = lambda: sum(len(p["text"]) + 1 for p in actual) - 1  # noqa: E731
    for p in ws:
        texto = p["text"].strip()
        if not texto:
            continue
        if actual and (p["start"] - actual[-1]["end"] > 0.4 or len(actual) >= 3 or largo() + 1 + len(texto) > 18):
            salida.append(actual)
            actual = []
        actual.append({"text": texto, "start": p["start"], "end": max(p["start"], p["end"])})
        if re.search(r"[.!?…]$", texto):
            salida.append(actual)
            actual = []
    if actual:
        salida.append(actual)
    return salida


def tiempo_ass(s: float) -> str:
    s = max(0.0, round(s, 2))
    return f"{int(s // 3600)}:{int(s % 3600 // 60):02d}:{int(s % 60):02d}.{round(s % 1 * 100) % 100:02d}"


def ass(ws: list[dict], ancho: int, alto: int, dur: float) -> str:
    vertical = alto > ancho
    tamano = round(min(ancho, alto) * 0.085)
    borde = max(2, round(tamano * 0.1))
    # Vertical: por encima de lo que tapan el texto y los botones de TikTok y Reels (abajo y a la derecha).
    margen_v = round(alto * (0.30 if vertical else 0.08))
    izq, der = (90, 170) if vertical else (round(ancho * 0.08),) * 2
    lineas = [
        "[Script Info]", "ScriptType: v4.00+", f"PlayResX: {ancho}", f"PlayResY: {alto}", "WrapStyle: 0",
        "ScaledBorderAndShadow: yes", "",
        "[V4+ Styles]",
        "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, "
        "Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, "
        "MarginR, MarginV, Encoding",
        f"Style: Sloth,Arial Black,{tamano},&H00FFFFFF,&H00FFFFFF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,{borde},0,"
        f"2,{izq},{der},{margen_v},1", "",
        "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ]
    rs = renglones(ws)
    for i, r in enumerate(rs):
        siguiente = rs[i + 1][0]["start"] if i + 1 < len(rs) else dur
        ultima = r[-1]["end"]
        fin = siguiente if siguiente - ultima < 0.5 else min(siguiente, ultima + 0.3)
        textos = [re.sub(r"[{}\\]", "", p["text"]).upper() for p in r]
        for k, p in enumerate(r):
            ini = r[0]["start"] if k == 0 else p["start"]
            hasta = r[k + 1]["start"] if k + 1 < len(r) else fin
            if hasta <= ini:
                continue
            texto = " ".join(f"{{\\c{AMBAR}}}{w}{{\\c{BLANCO}}}" if j == k else w for j, w in enumerate(textos))
            lineas.append(f"Dialogue: 0,{tiempo_ass(ini)},{tiempo_ass(hasta)},Sloth,,0,0,0,,{texto}")
    return "\n".join(lineas) + "\n"


def letras(destino: Path) -> None:
    """Arial Black junto al .ass (`fontsdir`), donde la tiene cada sistema; en Linux la busca fontconfig."""
    destino.mkdir(exist_ok=True)
    if sys.platform == "win32":
        dirs, nombres = [Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"], ["ariblk.ttf", "arialbd.ttf"]
    elif sys.platform == "darwin":
        dirs, nombres = [Path("/System/Library/Fonts/Supplemental"), Path("/Library/Fonts")], ["Arial Black.ttf", "Arial Bold.ttf"]
    else:
        return
    for d in dirs:
        for n in nombres:
            if (d / n).exists() and not (destino / n).exists():
                shutil.copy2(d / n, destino / n)


# ——— El encuadre ———

def medidas(video: Path) -> tuple[int, int]:
    """Ancho y alto como se ven (el giro de un celular cambia uno por otro)."""
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                        "stream=width,height:stream_side_data=rotation", "-of", "json", str(video)],
                       capture_output=True, text=True, encoding="utf-8", check=True)
    s = json.loads(r.stdout)["streams"][0]
    giro = next((abs(int(float(d["rotation"]))) for d in s.get("side_data_list", []) if "rotation" in d), 0) % 180 == 90
    return (s["height"], s["width"]) if giro else (s["width"], s["height"])


def caras(video: Path, a: float, dur: float, ancho: int, alto: int) -> list[tuple[float, float | None]]:
    """Dos veces por segundo, dónde está (de 0 a 1, de izquierda a derecha) el centro de la cara más grande, o None."""
    import cv2
    import numpy as np

    w = 320
    h = max(2, round(alto * w / ancho / 2) * 2)
    crudo = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-ss", f"{a:.3f}", "-t", f"{dur:.3f}", "-i", str(video),
                            "-vf", f"fps=2,scale={w}:{h}", "-f", "rawvideo", "-pix_fmt", "gray", "-"],
                           capture_output=True, check=True).stdout
    detector = cv2.CascadeClassifier(str(Path(cv2.data.haarcascades) / "haarcascade_frontalface_default.xml"))
    salida = []
    for i in range(len(crudo) // (w * h)):
        cuadro = np.frombuffer(crudo, np.uint8, w * h, i * w * h).reshape(h, w)
        vistas = detector.detectMultiScale(cuadro, scaleFactor=1.1, minNeighbors=5, minSize=(w // 16, w // 16))
        if len(vistas):
            x, _, cw, _ = max(vistas, key=lambda f: f[2] * f[3])
            salida.append((i / 2, (x + cw / 2) / w))
        else:
            salida.append((i / 2, None))
    return salida


def mediana(xs: list[float]) -> float:
    return sorted(xs)[len(xs) // 2]


def tramos(muestras: list[tuple[float, float | None]], dur: float) -> list[tuple[float, float]]:
    """
    Dónde va el centro del encuadre en cada tramo: `[(desde, centro)]`. Se queda quieto mientras la cara no se aleja más
    de un décimo del ancho durante un segundo (un encuadre que tiembla marea); entonces salta, como un corte de cámara.
    Un tramo de menos de 1,5 s (una cara que se vio mal un momento) no cuenta: sigue el de antes.
    """
    vistos = [c for _, c in muestras if c is not None]
    if not vistos:
        return [(0.0, 0.5)]
    rellenos, ultimo = [], vistos[0]
    for t, c in muestras:
        ultimo = c if c is not None else ultimo
        rellenos.append((t, ultimo))
    grupos: list[list] = []
    lejos: list[tuple[float, float]] = []
    for t, c in rellenos:
        if grupos and abs(c - mediana(grupos[-1][1])) > 0.1:
            lejos.append((t, c))
            if len(lejos) >= 2:
                grupos.append([lejos[0][0], [x for _, x in lejos]])
                lejos = []
            continue
        lejos = []
        if grupos:
            grupos[-1][1].append(c)
        else:
            grupos.append([0.0, [c]])
    largos: list[list] = []
    for i, (desde, cs) in enumerate(grupos):
        hasta = grupos[i + 1][0] if i + 1 < len(grupos) else dur
        if hasta - desde >= 1.5 or not largos:
            largos.append([desde, mediana(cs)])
    juntos: list[list] = []
    for desde, c in largos:
        if not juntos or abs(c - juntos[-1][1]) > 0.1:
            juntos.append([desde, c])
    juntos[0][0] = 0.0
    return [(round(d, 2), round(c, 3)) for d, c in juntos]


def filtro(clip: dict, ancho: int, alto: int, vertical: bool, muestras) -> tuple[str, str, float]:
    """El filtro de FFmpeg que compone el clip (sin subtítulos), el encuadre que quedó y el segundo de su mejor cuadro."""
    salida = "1080:1920" if vertical else "1920:1080"
    sw, sh = (1080, 1920) if vertical else (1920, 1080)
    enc = clip["encuadre"]
    con_cara = [c for _, c in muestras if c is not None]
    mejor = clip["dur"] * 0.4
    if con_cara:
        caras_t = [t for t, c in muestras if c is not None]
        mejor = caras_t[len(caras_t) // 2]
    if enc == "auto":
        enc = "cara" if muestras and len(con_cara) >= len(muestras) / 2 else "completo"
    ancho_recorte = round(alto * 9 / 16 / 2) * 2
    if not vertical or ancho_recorte >= ancho:
        enc = "completo"
    if enc == "completo":
        # El cuadro entero, sobre él mismo agrandado y borroso: nada se pierde (una pantalla, un juego, dos personas).
        y = "(H-h)/2" if not vertical else "(H-h)*0.36"
        return (f"split[a][b];[a]scale={salida}:force_original_aspect_ratio=increase,crop={salida},boxblur=40:2,"
                f"eq=brightness=-0.18[fondo];[b]scale={sw}:{sh}:force_original_aspect_ratio=decrease,setsar=1[frente];"
                f"[fondo][frente]overlay=(W-w)/2:{y},setsar=1", "completo", mejor)
    lista = [(0.0, float(enc))] if isinstance(enc, (int, float)) else tramos(muestras, clip["dur"])
    xs = [(d, max(0, min(ancho - ancho_recorte, round(c * ancho - ancho_recorte / 2)))) for d, c in lista]
    # Un salto en cada tramo: `if(lt(t,3.5),120,if(lt(t,9),640,300))`.
    x = str(xs[-1][1])
    for i in range(len(xs) - 2, -1, -1):
        x = f"if(lt(t,{xs[i + 1][0]}),{xs[i][1]},{x})"
    x = f"'{x}'"
    nombre = "cara" if enc == "cara" else f"fijo en {enc}"
    if len(xs) > 1:
        nombre += f", {len(xs)} tramos"
    return f"crop={ancho_recorte}:{alto}:{x}:0,scale={salida}:flags=lanczos,setsar=1", nombre, mejor


# ——— Un clip ———

def correr_node(*args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["node", *args], capture_output=True, text=True, encoding="utf-8", errors="replace")


def hacer(clip: dict, video: Path, ancho: int, alto: int, vertical: bool) -> dict:
    d = Path("piezas") / clip["nombre"]
    out = Path("out") / f"{clip['nombre']}.mp4"
    portada = Path("portada") / f"{clip['nombre']}.png"
    a, dur = clip["a"], clip["dur"]
    print(f"\n— Clip {clip['n']}: «{clip['titulo']}» ({reloj(a)}, {dur:.1f} s)", flush=True)

    muestras = caras(video, a, dur, ancho, alto) if vertical else []
    comp, encuadre, mejor = filtro(clip, ancho, alto, vertical, muestras)
    sw, sh = (1080, 1920) if vertical else (1920, 1080)

    ws = json.loads((d / "palabras.json").read_text(encoding="utf-8"))["palabras"]
    (d / "subtitulos.ass").write_text(ass(ws, sw, sh, dur), encoding="utf-8", newline="\n")
    letras(d / "fuentes")

    ffmpeg("-ss", f"{a:.3f}", "-t", f"{dur:.3f}", "-i", str(video.resolve()), "-vn", "-ac", "2", "-ar", "48000",
           str(d / "crudo.wav"))
    m = correr_node(str(BASE / "masterizar.mjs"), str(d / "crudo.wav"), str(d / "audio.wav"))
    if m.returncode != 0:
        sys.exit(f"✗ masterizar.mjs no pudo con el sonido del clip {clip['n']}:\n{m.stdout[-800:]}{m.stderr[-800:]}")

    cuadros = round(dur * FPS)
    temporal = Path("out") / f"_{clip['nombre']}.mp4"
    # Rutas relativas a la carpeta del clip: el filtro `ass` no se lleva bien con «C:\» ni con espacios.
    cod = ffmpeg_h264(lambda aj: [
        "-ss", f"{a:.3f}", "-t", f"{dur:.3f}", "-i", str(video.resolve()), "-i", "audio.wav",
        "-filter_complex", f"[0:v]{comp},fps={FPS},ass=subtitulos.ass:fontsdir=fuentes[v]",
        "-map", "[v]", "-map", "1:a", *aj, "-pix_fmt", "yuv420p", "-frames:v", str(cuadros),
        "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", "-shortest", "-movflags", "+faststart",
        str(temporal.resolve()),
    ], crf=18, cwd=d)
    temporal.replace(out)

    c = correr_node(str(BASE / "comprobar.mjs"), str(out), "--duracion", f"{cuadros / FPS:.4f}", "--fps", str(FPS),
                    "--tamano", f"{sw}x{sh}")
    if c.returncode != 0:
        sys.exit(f"✗ comprobar.mjs no pasa el clip {clip['n']}:\n{c.stdout[-1500:]}{c.stderr[-500:]}")

    # La portada: un cuadro del clip sin subtítulos (el de la cara a la vista) y su título encima.
    cuadro = d / "cuadro.png"
    # El salto se busca en la salida: el encuadre cambia con el segundo del clip (`t`), que así empieza en 0.
    ffmpeg("-ss", f"{a:.3f}", "-i", str(video.resolve()), "-filter_complex", f"[0:v]{comp}", "-ss", f"{mejor:.3f}",
           "-frames:v", "1", str(cuadro))
    portada.parent.mkdir(exist_ok=True)
    extra = [] if vertical else ["--horizontal"]
    p = correr_node(str(BASE / "portada_sin_ia.mjs"), str(cuadro), str(portada), "--titulo", clip["portada"], *extra)
    if p.returncode != 0:
        sys.exit(f"✗ portada_sin_ia.mjs no hizo la portada del clip {clip['n']}:\n{p.stdout[-800:]}{p.stderr[-800:]}")
    if vertical:
        p = correr_node(str(BASE / "portada.mjs"), str(out), str(portada))
        if p.returncode != 0:
            sys.exit(f"✗ portada.mjs no puso la portada del clip {clip['n']}:\n{p.stdout[-800:]}{p.stderr[-800:]}")

    hoja = Path("revision") / f"{clip['nombre']}.png"
    hoja.parent.mkdir(exist_ok=True)
    correr_node(str(BASE / "hoja.mjs"), str(out), str(hoja), "--n", "12" if vertical else "8", "--zonas")
    for f in ("crudo.wav", "audio.wav"):
        (d / f).unlink(missing_ok=True)
    print(f"✓ {out} ({encuadre}, {cod}); portada {portada}; hoja {hoja}", flush=True)
    return {**clip, "archivo": out.as_posix(), "portada_png": portada.as_posix(), "encuadre_hecho": encuadre}


def escribir_md(clips: list[dict], titulo_video: str) -> None:
    lineas = [f"# Clips de «{titulo_video}»", ""]
    for c in clips:
        lineas += [
            f"## {c['n']}. {c['titulo']}", "",
            f"- **Archivo:** `{c['archivo']}` · portada `{c['portada_png']}`",
            f"- **Del video:** {reloj(c['a'])} a {reloj(c['a'] + c['dur'])} ({c['dur']:.0f} s), encuadre {c['encuadre_hecho']}",
            f"- **Por qué engancha:** {c['razon']}", "",
        ]
    Path("clips.md").write_text("\n".join(lineas), encoding="utf-8", newline="\n")


def main() -> None:
    args = sys.argv[1:]
    if "-h" in args or "--help" in args:
        sys.exit(__doc__)
    vertical = "--horizontal" not in args
    solo = int(args[args.index("--solo") + 1]) if "--solo" in args else None
    video = FUENTE / "video.mp4"
    if not video.exists():
        sys.exit("✗ Falta el video largo: corre antes nuevo.py.")
    t = json.loads((FUENTE / "transcripcion.json").read_text(encoding="utf-8"))
    info = json.loads((FUENTE / "video.info.json").read_text(encoding="utf-8"))
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(video)],
                       capture_output=True, text=True, check=True)
    duracion = float(r.stdout.strip())
    clips, errores = leer_momentos(t["segmentos"], duracion)
    if errores:
        sys.exit("\n".join(errores) + "\n\nArregla momentos.json y vuelve a correrlo.")
    if "--revisa" in args:
        for c in clips:
            print(f"✓ {c['n']}. {reloj(c['a'])} – {reloj(c['a'] + c['dur'])} ({c['dur']:.1f} s) «{c['titulo']}»")
        return
    hacer_ya = [c for c in clips if solo is None or c["n"] == solo]
    if not hacer_ya:
        sys.exit(f"✗ No hay clip {solo} en momentos.json.")
    for c in hacer_ya:
        (Path("piezas") / c["nombre"]).mkdir(parents=True, exist_ok=True)
    Path("out").mkdir(exist_ok=True)
    palabras(hacer_ya, video, t["segmentos"], t.get("idioma") or "es")
    ancho, alto = medidas(video)
    hechos = {c["n"]: hacer(c, video, ancho, alto, vertical) for c in hacer_ya}
    # clips.md, con todos los que ya existen (los de antes, si solo se rehízo uno).
    todos = []
    for c in clips:
        if c["n"] in hechos:
            todos.append(hechos[c["n"]])
        elif (Path("out") / f"{c['nombre']}.mp4").exists():
            todos.append({**c, "archivo": f"out/{c['nombre']}.mp4", "portada_png": f"portada/{c['nombre']}.png",
                          "encuadre_hecho": c["encuadre"]})
    escribir_md(todos, info.get("title") or "el video")
    # Lo que ya no está en momentos.json (un clip quitado o con otro título) no se queda como si fuera de ahora.
    nombres = {c["nombre"] for c in clips}
    for carpeta, ext in (("out", "mp4"), ("portada", "png"), ("revision", "png")):
        for f in Path(carpeta).glob(f"[0-9][0-9]-*.{ext}"):
            if f.stem not in nombres:
                f.unlink()
    print(f"\n✓ listo: {len(todos)} clip(s) en out/, sus portadas en portada/ y sus títulos en clips.md. "
          "Mira cada hoja de revision/ (el encuadre y los subtítulos).")


if __name__ == "__main__":
    main()
