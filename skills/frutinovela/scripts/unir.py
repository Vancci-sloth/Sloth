"""
Une los clips de una frutinovela en el video final. Se corre desde la raíz del proyecto:

    python <skill>/scripts/unir.py <nombre> [--formato vertical|horizontal] [--efectos normales|bajos|apagados] [--sin-subtitulos] [--sin-recortar] [--hasta NN=s ...]

Toma `clips/esc-*.mp4` en orden y transcribe cada uno con el Whisper de Sloth. Corta el final muerto de cada clip, el
segundo o dos en que nadie habla ni se mueve, a 0,35 s de su última palabra, salvo `--sin-recortar`. `--hasta 03=7.6`
acaba el clip `esc-03` en ese segundo: para lo que pasa tras la última palabra (los golpes en la puerta del cliffhanger). Los lleva al
tamaño del formato (Veo da 720p) a 30 fps, une su audio y lo masteriza (`masterizar.mjs` de video-base, −14 LUFS y
−1 dBTP). Deja lo que dicen en `revision/transcripcion.txt`, para compararlo con el guion, y salvo `--sin-subtitulos`
lo pone encima en bloques de hasta tres palabras, con la más larga en amarillo. Deja `out/frutinovela-<nombre>.mp4`.

Con los efectos (`--efectos`, la línea `Efectos:` del mensaje; sin ella, `normales`) suena a telenovela, en lo que marca
la tabla de `guion.md`: el golpe de la revelación tras la última palabra de la escena cuyo «Momento» dice «revelación»
(que se alarga 1,4 s para que se vea la cara), el acorde de suspenso al empezar la que dice «sorpresa», la cortinilla
donde cambia el «Lugar» y el tema de cierre tras la última palabra del final, con su cara quieta hasta que acaba. Van
debajo de las voces, que los apartan al hablar (`efectos.py` de video-base), y lo que se puso queda en
`revision/efectos.txt`. Con `apagados`, el video sale como sin ellos.
"""

import json
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
SKILL = Path(__file__).resolve().parent.parent
BASE = SKILL.parent / "video-base" / "scripts"
sys.path.insert(0, str(BASE))
from sloth import ffmpeg_h264  # noqa: E402  la NVIDIA si hay, o x264 (video-base)
from efectos import mezclar, nivel_de, sonido  # noqa: E402  los efectos bajo la voz (video-base)

PROYECTO = Path.cwd()
FORMATOS = {"vertical": (1080, 1920), "horizontal": (1920, 1080)}
FPS = 30
PALABRAS = 3
# Lo que queda del clip tras su última palabra, y lo menos que dura un clip cortado.
MARGEN = 0.35
MINIMO = 2.0
# Los sonidos de telenovela: de dónde salen y cuántos LU quedan bajo la voz cuando nadie habla (`efectos.py`). El golpe
# y el cierre suenan casi como la voz porque caen donde nadie habla; la cortinilla y el suspenso, debajo.
SONIDOS = SKILL / "sonidos"
TELENOVELA = {
    "revelacion": (sonido("revelacion"), -3.0),
    "suspenso": (sonido("suspenso"), -6.0),
    "cortinilla": (SONIDOS / "cortinilla.ogg", -9.0),
    "cierre": (SONIDOS / "cierre.ogg", -4.0),
}
# Lo que se deja ver la cara tras el secreto, para el «taaan» (que cae a los 0,64 s del golpe), y lo que dura el cierre.
COLA_REVELACION = 1.4
CIERRE = 4.6
# La cortinilla llega a su acorde a los 0,6 s: empieza ese tanto antes del corte.
ACORDE_CORTINILLA = 0.6
# Lo que tarda en apagarse el golpe de la revelación: antes, otro golpe lo ensucia.
SEPARACION = 3.0


def con_audio(clip: Path) -> bool:
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", str(clip)], capture_output=True, text=True)
    return bool(r.stdout.strip())


def duracion(clip: Path) -> float:
    """La de su imagen: el audio de Flow dura 8,04 s y la imagen 8,0, y cortar en la del archivo adelantaba el audio un
    cuadro por clip (y el video salía con menos fotogramas de los que dice su duración)."""
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration:format=duration", "-of", "default=nw=1:nk=1", str(clip)], capture_output=True, text=True, check=True)
    valores = [float(v) for v in r.stdout.split() if v.replace(".", "", 1).isdigit()]
    return valores[0]


def corte(clip: Path, segmentos: list[dict]) -> float:
    """
    Dónde acaba el clip: poco después de su última palabra. Veo deja de 1 a 2 s al final en que nadie habla ni se mueve,
    y con ruido de fondo, así que el silencio no se puede medir: se corta en lo que oye Whisper. Sin voz, entero. En un
    cuadro exacto, para que los fotogramas cuadren.
    """
    total = duracion(clip)
    if not segmentos:
        return total
    return min(total, round(max(segmentos[-1]["end"] + MARGEN, MINIMO) * FPS) / FPS)


def unir(clips: list[Path], cortes: list[float], ancho: int, alto: int, salida: Path, congelar: float = 0.0) -> None:
    """
    Todos al mismo tamaño, fps y audio, cada uno hasta su corte, y uno tras otro. Un clip sin audio va con silencio.
    `congelar`: segundos que el último cuadro se queda quieto al final, en silencio (para el tema de cierre).
    """
    entradas = [a for c in clips for a in ("-i", str(c))]
    filtros = []
    n = len(clips)
    for i, (c, fin) in enumerate(zip(clips, cortes)):
        quieto = congelar if i == n - 1 and congelar > 0 else 0
        cola_v = f",tpad=stop_mode=clone:stop_duration={quieto:.3f}" if quieto else ""
        cola_a = f",apad=pad_dur={quieto:.3f}" if quieto else ""
        filtros.append(f"[{i}:v]trim=end={fin:.3f},setpts=PTS-STARTPTS,scale={ancho}:{alto}:force_original_aspect_ratio=increase,crop={ancho}:{alto},setsar=1,fps={FPS},format=yuv420p{cola_v}[v{i}]")
        if con_audio(c):
            # Un desvanecido de 60 ms en el corte: sin él, chasquea.
            filtros.append(f"[{i}:a]atrim=end={fin:.3f},asetpts=PTS-STARTPTS,afade=t=out:st={max(fin - 0.06, 0):.3f}:d=0.06,aresample=48000,aformat=channel_layouts=stereo{cola_a}[a{i}]")
        else:
            # El silencio entra después de los clips: es la entrada que sigue.
            filtros.append(f"[{entradas.count('-i')}:a]anull[a{i}]")
            entradas += ["-f", "lavfi", "-t", f"{fin + quieto:.3f}", "-i", "anullsrc=r=48000:cl=stereo"]
    filtros.append("".join(f"[v{i}][a{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=1[v][a]")
    ffmpeg_h264(lambda h264: [*entradas, "-filter_complex", ";".join(filtros), "-map", "[v]", "-map", "[a]", *h264, "-c:a", "pcm_s16le", str(salida)], crf=16)


def normal(texto: str) -> str:
    """Minúsculas, sin acentos, sin negritas ni signos: para leer el guion como venga escrito."""
    t = unicodedata.normalize("NFD", texto.lower())
    return re.sub(r"[^a-z0-9 ]+", " ", "".join(c for c in t if unicodedata.category(c) != "Mn")).strip()


def guion() -> dict[str, dict]:
    """
    El lugar y el momento de cada escena, de la tabla de `guion.md`: `{"esc-03": {"lugar": "sala", "momento":
    "revelacion"}}`. Las columnas se buscan por su nombre («Lugar», «Momento»), estén donde estén; sin guion o sin esas
    columnas, vacío.
    """
    archivo = PROYECTO / "guion.md"
    if not archivo.is_file():
        return {}
    columnas, escenas = None, {}
    for linea in archivo.read_text(encoding="utf-8").splitlines():
        linea = linea.strip()
        if not linea.startswith("|"):
            columnas = None
            continue
        celdas = [c.strip() for c in linea.strip("|").split("|")]
        if all(re.fullmatch(r":?-+:?", c) for c in celdas if c):
            continue
        if columnas is None:
            columnas = [normal(c) for c in celdas]
            continue
        numero = re.match(r"\D*?(\d+)", celdas[0])
        if not numero:
            continue
        fila = dict(zip(columnas, celdas))
        campo = lambda k: normal(next((v for c, v in fila.items() if c.startswith(k)), ""))
        escenas[f"esc-{int(numero.group(1)):02d}"] = {"lugar": campo("lugar"), "momento": campo("momento")}
    return escenas


def tiempo(s: float) -> str:
    cs = round(s * 100)
    return f"{cs // 360000}:{cs // 6000 % 60:02d}:{cs // 100 % 60:02d}.{cs % 100:02d}"


def bloques(segmentos: list[dict]) -> list[tuple[float, float, str]]:
    """Cada segmento, en bloques de hasta PALABRAS palabras; su tiempo se reparte por lo largo de cada bloque."""
    salida = []
    for s in segmentos:
        palabras = s["text"].split()
        if not palabras:
            continue
        grupos = [palabras[i : i + PALABRAS] for i in range(0, len(palabras), PALABRAS)]
        largo = sum(len(" ".join(g)) for g in grupos)
        t = s["start"]
        for g in grupos:
            fin = t + (s["end"] - s["start"]) * len(" ".join(g)) / largo
            salida.append((t, fin, " ".join(g)))
            t = fin
    return salida


def ass(bloques_: list[tuple[float, float, str]], ancho: int, alto: int) -> str:
    """Blanco con contorno negro y la palabra más larga de cada bloque en amarillo. En vertical, encima de la interfaz de TikTok."""
    letra = round(ancho * 0.075) if alto > ancho else round(alto * 0.085)
    margen = round(alto * 0.27) if alto > ancho else round(alto * 0.08)
    cabeza = (
        "[Script Info]\nScriptType: v4.00+\n"
        f"PlayResX: {ancho}\nPlayResY: {alto}\nWrapStyle: 0\n\n"
        "[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\n"
        f"Style: Base,Arial Black,{letra},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,1,0,0,0,100,100,0,0,1,{round(letra * 0.12)},{round(letra * 0.06)},2,60,60,{margen},1\n\n"
        "[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n"
    )
    lineas = []
    for ini, fin, texto in bloques_:
        palabras = re.sub(r"[{}\\]", "", texto).upper().split()
        larga = max(range(len(palabras)), key=lambda i: len(re.sub(r"\W", "", palabras[i])))
        palabras[larga] = "{\\c&H0000FFFF&}" + palabras[larga] + "{\\c&H00FFFFFF&}"
        lineas.append(f"Dialogue: 0,{tiempo(ini)},{tiempo(fin)},Base,,0,0,0,,{' '.join(palabras)}")
    return cabeza + "\n".join(lineas) + "\n"


def marcas_de(clips: list[Path], escenas: dict, inicios: list[float], cortes: list[float], ultimas: list, hasta: dict) -> tuple[list[dict], float]:
    """
    Dónde suena cada efecto de telenovela, en el segundo del video, y cuánto se queda quieto el final para el cierre.
    Una escena con revelación no lleva además cortinilla a la siguiente, ni la lleva la que abre con sorpresa. Si la
    sorpresa llega justo tras una revelación (la cara del que oyó el secreto), el golpe ya es su sonido: dos encimados
    se ensucian, así que el suspenso solo va si el golpe sonó hace más de `SEPARACION` s.
    """
    marcas = []

    def poner(nombre: str, t: float, escena: str) -> None:
        ruta, nivel = TELENOVELA[nombre]
        marcas.append({"sonido": str(ruta), "t": round(max(t, 0), 3), "nivel": nivel, "nombre": f"{nombre} ({escena})"})

    n = len(clips)
    for k, c in enumerate(clips):
        momento = escenas.get(c.stem, {}).get("momento", "")
        ultima = ultimas[k] if ultimas[k] is not None else cortes[k] - COLA_REVELACION
        golpe = next((m["t"] for m in reversed(marcas) if m["nombre"].startswith("revelacion")), None)
        if "sorpres" in momento and (golpe is None or inicios[k] - golpe > SEPARACION):
            poner("suspenso", inicios[k], c.stem)
        if "revelacion" in momento and k < n - 1:
            poner("revelacion", inicios[k] + ultima + 0.08, c.stem)
        if k < n - 1:
            siguiente = escenas.get(clips[k + 1].stem, {})
            lugar, otro = escenas.get(c.stem, {}).get("lugar"), siguiente.get("lugar")
            if lugar and otro and lugar != otro and "revelacion" not in momento and "sorpres" not in siguiente.get("momento", ""):
                poner("cortinilla", max(inicios[k + 1] - ACORDE_CORTINILLA, inicios[k] + ultima), f"{c.stem} a {clips[k + 1].stem}")
    # El cierre, tras la última palabra (o al acabar lo que pasa después, con `--hasta`), y el último cuadro quieto
    # hasta que termina.
    k = n - 1
    empieza = cortes[k] - 0.2 if clips[k].stem in hasta or ultimas[k] is None else ultimas[k] + 0.15
    poner("cierre", inicios[k] + empieza, clips[k].stem)
    congelar = max(0.0, round((empieza + CIERRE - cortes[k]) * FPS) / FPS)
    return marcas, congelar


def main() -> None:
    # `--hasta NN=s`: dónde acaba ese clip, en vez de su corte (lo que suena o pasa tras la última palabra).
    hasta = {}
    for i, a in enumerate(sys.argv):
        if a == "--hasta" and i + 1 < len(sys.argv):
            n, s = sys.argv[i + 1].split("=")
            hasta[f"esc-{int(n):02d}"] = float(s)
    valores = {sys.argv[i + 1] for i, a in enumerate(sys.argv) if a in ("--hasta", "--formato", "--efectos") and i + 1 < len(sys.argv)}
    args = [a for a in sys.argv[1:] if not a.startswith("--") and a not in valores]
    if not args:
        sys.exit(__doc__)
    nombre = args[0]
    formato = sys.argv[sys.argv.index("--formato") + 1] if "--formato" in sys.argv else "vertical"
    if formato not in FORMATOS:
        sys.exit('--formato es "vertical" u "horizontal".')
    ancho, alto = FORMATOS[formato]
    efectos = nivel_de(sys.argv[sys.argv.index("--efectos") + 1] if "--efectos" in sys.argv[:-1] else None)
    clips = sorted((PROYECTO / "clips").glob("esc-*.mp4"))
    if not clips:
        sys.exit("No hay clips en clips/esc-*.mp4.")
    revision = PROYECTO / "revision"
    revision.mkdir(exist_ok=True)
    (PROYECTO / "out").mkdir(exist_ok=True)
    from sloth import transcribir  # el Python de Sloth y Whisper, de video-base

    # Clip por clip: de todo junto, Whisper puede dar un solo segmento largo y los subtítulos caerían donde no se habla.
    # Con lo que oye en cada uno se corta su final muerto (`corte`), salvo `--sin-recortar`.
    # Con los efectos, la escena de la revelación y la última se alargan para que suenen sobre la cara, no sobre otra voz.
    escenas = guion() if efectos != "apagados" else {}
    segmentos, renglones, cortes, inicios, ultimas, inicio = [], [], [], [], [], 0.0
    for k, c in enumerate(clips):
        propios = transcribir(c).get("segmentos", []) if con_audio(c) else []
        fin = duracion(c) if "--sin-recortar" in sys.argv else corte(c, propios)
        ultima = propios[-1]["end"] if propios else None
        if efectos != "apagados" and ultima is not None and "--sin-recortar" not in sys.argv:
            cola = CIERRE if k == len(clips) - 1 else COLA_REVELACION if "revelacion" in escenas.get(c.stem, {}).get("momento", "") else 0
            fin = min(duracion(c), max(fin, round((ultima + cola) * FPS) / FPS))
        if c.stem in hasta:
            fin = min(duracion(c), round(hasta[c.stem] * FPS) / FPS)
        cortes.append(fin)
        inicios.append(inicio)
        ultimas.append(min(ultima, fin) if ultima is not None else None)
        segmentos += [{**s, "start": s["start"] + inicio, "end": min(s["end"], fin) + inicio} for s in propios if s["start"] < fin]
        renglones.append(f"{c.stem} ({inicio:.1f}-{inicio + fin:.1f} s, de {duracion(c):.1f}): {' '.join(s['text'].strip() for s in propios) or '(sin voz)'}")
        inicio += fin
    (revision / "transcripcion.txt").write_text("\n".join(renglones) + "\n", encoding="utf-8", newline="\n")

    marcas, congelar = [], 0.0
    if efectos != "apagados":
        marcas, congelar = marcas_de(clips, escenas, inicios, cortes, ultimas, hasta)

    crudo = revision / "crudo.mkv"
    print(f"Uniendo {len(clips)} clips a {ancho}x{alto}: {inicio + congelar:.1f} s…")
    unir(clips, cortes, ancho, alto, crudo, congelar)

    audio = revision / "audio.wav"
    mezcla = crudo
    # Lo de una vuelta anterior con efectos no se queda: con `apagados` engañaría a quien revisa.
    for viejo in ("efectos.txt", "mezcla.wav"):
        (revision / viejo).unlink(missing_ok=True)
    if marcas:
        mezcla = revision / "mezcla.wav"
        puestos = mezclar(crudo, marcas, mezcla, efectos)
        (revision / "efectos.txt").write_text(f"Efectos {efectos}, en el segundo del video:\n" + "\n".join(puestos) + "\n", encoding="utf-8", newline="\n")
        print(f"Efectos ({efectos}): {len(puestos)}, en {revision / 'efectos.txt'}")
    # Con efectos, −1,5 dBTP antes del AAC, y el AAC a 320k (como `musica.py`): a 192k, la orquesta subía el true peak
    # 3 dB al comprimir (de −1,8 a +1,3 dBTP, medido en la prueba); a 320k queda en −1,7.
    pico = ["--pico", "-1.5"] if marcas else []
    subprocess.run(["node", str(BASE / "masterizar.mjs"), str(mezcla), str(audio), *pico], check=True)
    (revision / "transcripcion.json").write_text(json.dumps(segmentos, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")

    final = PROYECTO / "out" / f"frutinovela-{nombre}.mp4"
    video = ["-vf", "subtitles=subtitulos.ass"] if "--sin-subtitulos" not in sys.argv else []
    if video:
        (revision / "subtitulos.ass").write_text(ass(bloques(segmentos), ancho, alto), encoding="utf-8", newline="\n")
    # Desde revision/: la ruta del filtro `subtitles` en Windows (C:\…) rompe su sintaxis.
    ffmpeg_h264(
        lambda h264: ["-i", crudo.name, "-i", audio.name, "-map", "0:v", "-map", "1:a", *video,
                      *h264, "-pix_fmt", "yuv420p", "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709",
                      "-c:a", "aac", "-b:a", "320k" if marcas else "192k", "-movflags", "+faststart", str(final)],
        crf=18, cwd=revision,
    )
    print(f"Listo: {final}")
    print(f"Transcripción, para compararla con el guion: {revision / 'transcripcion.txt'}")


if __name__ == "__main__":
    main()
