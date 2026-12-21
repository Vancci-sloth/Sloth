"""
Un video de Estilo libre entero en un comando, de fondo: de guion.md y momentos.json (lo único que escribe el agente)
a out/<carpeta>.mp4, con escenas de varios estilos ya hechos, una sola voz, una sola música, la portada y la hoja de
cuadros. Sigue el motor común (video-base/MOTOR.md, «Un tramo de una mezcla»).

    python -B -X utf8 <skill>/scripts/hacer.py --estilos                   qué estilos se pueden mezclar y qué pone cada uno
    python -B -X utf8 <skill>/scripts/hacer.py --revisa                    revisa la mezcla antes de gastar (unos segundos)
    python -B -X utf8 <skill>/scripts/hacer.py --studio <Voz>              la voz de AI Studio (la línea `Voz:`)
    python -B -X utf8 <skill>/scripts/hacer.py --audio <archivo>           la que grabó el usuario
    python -B -X utf8 <skill>/scripts/hacer.py                             otra vez, con la voz que ya hay
    --imagenes <con>  la portada con IA (y las imágenes de las escenas que las pidan): `chatgpt` o el modelo de Flow
    --pista <audio>   la música del usuario en vez de la sintetizada
    --muestras <n>, --clips <modelo>, --resolucion <r>, --tope <n>: van tal cual a los estilos que los entienden

Desde la raíz del proyecto. En orden, y para en el primer ✗ diciendo qué arreglar:
1. Parte momentos.json en escenas (un momento con otro `estilo` empieza una) y le pasa a cada estilo su parte, con
   su `--revisa --tramo`: dice de una vez todo lo que falla en todas, lo que choca (formato, cuadros por segundo) y
   cuánto va a gastar, antes de pedir la voz.
2. La voz, una para todo el video, y sus palabras con su segundo (video-base/scripts/voz.py).
3. Corta la voz donde empieza cada escena (en la corchea, para que los cortes de Motion Graphics sigan en el ritmo) y
   le da a cada estilo su trozo; cada uno dibuja su escena con su propio código (`hacer.py --tramo`) en escenas/.
4. Junta las escenas con su transición, la voz encima de los efectos de cada estilo, masteriza, pone la portada (la
   de IA si se eligió en «Imágenes»; si no, un cuadro del video con el título), una sola música debajo y deja
   revision/hoja.png. Los subtítulos los hace Sloth en la Entrega, del video ya junto: salen parejos.
"""
import json
import math
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

SKILL = Path(__file__).resolve().parents[1]
SKILLS = Path(os.environ["SLOTH_SKILLS"]) if os.environ.get("SLOTH_SKILLS") else SKILL.parent
BASE = SKILLS / "video-base" / "scripts"
sys.path.insert(0, str(BASE))
from momentos import (Reloj, a_la_voz, anclar, con_imagenes, esperar_portada, guardar, hoja, leer, normal, opcion,  # noqa: E402
                      palabras_de, parar, pedir_portada)
from voz import conseguir as conseguir_voz, palabras as palabras_de_la_voz, recortar  # noqa: E402

RAIZ = Path.cwd()
FPS = 30
POR_SEGUNDO = 2.8          # palabras por segundo de una voz natural en español
MINIMO = 1.5               # una escena más corta no se alcanza a ver
MAXIMO = 8                 # escenas por video
COLA = 1.6                 # lo que se queda quieto tras la última palabra
# La transición con que entra una escena: (la de xfade de FFmpeg, cuadros que dura). Sin `transicion`, la que diga el
# tramo.json del estilo que entra (`entra`).
TRANSICIONES = {"fundido": ("fade", 15), "barrido": ("smoothleft", 12), "blanco": ("fadewhite", 15),
                "negro": ("fadeblack", 18), "corte": ("fade", 1)}
PROPIAS = {"estilo", "transicion"}  # lo del momento que es de la mezcla, no del estilo


def mezclables() -> dict[str, dict]:
    """Los estilos que pueden ser escena: los que traen `tramo.json` y un `scripts/hacer.py` que entiende `--tramo`."""
    estilos = {}
    for t in sorted(SKILLS.glob("*/tramo.json")):
        if t.parent.name == SKILL.name or not (t.parent / "scripts" / "hacer.py").is_file():
            continue
        try:
            d = json.loads(t.read_text(encoding="utf-8"))
        except ValueError:
            continue
        estilos[t.parent.name] = {**d, "skill": t.parent.name}
    return estilos


def cual(nombre, estilos: dict[str, dict]) -> str | None:
    """El estilo de un momento, por su carpeta (`video-low-poly`), su nombre (`Low-Poly`) o un alias (`motion`)."""
    n = normal(str(nombre or ""))
    for skill, d in estilos.items():
        if n in {normal(skill), normal(d.get("nombre", "")), *(normal(a) for a in d.get("alias", []))}:
            return skill
    return None


def fichas(texto: str) -> list[tuple[str, str]]:
    """Cada palabra del guion tal cual y como se compara (las mismas, en el mismo orden, que `palabras_de`)."""
    return [(t, n) for t, n in ((t, normal(t)) for t in texto.split()) if n]


def texto_del_guion() -> str:
    archivo = RAIZ / "guion.md"
    if not archivo.exists():
        sys.exit(f"✗ Falta guion.md en {RAIZ}.")
    lineas = [l for l in archivo.read_text(encoding="utf-8").splitlines() if l.strip()]
    return " ".join(l for l in lineas if not l.startswith("#"))


def titulo_de(m: dict) -> str:
    if str(m.get("titulo") or "").strip():
        return str(m["titulo"]).strip()
    for l in (RAIZ / "guion.md").read_text(encoding="utf-8").splitlines() if (RAIZ / "guion.md").exists() else []:
        if l.startswith("# "):
            return l[2:].strip()
    return RAIZ.name


def escenas_de(m: dict, estilos: dict[str, dict], guion: list[str]) -> tuple[list[dict], list[int], list[str]]:
    """Parte los momentos en escenas: empieza una cada vez que cambia el `estilo` (o un momento trae `transicion`)."""
    errores: list[str] = []
    formato = m.get("formato", "vertical")
    if formato not in ("vertical", "horizontal"):
        errores.append("`formato` es «vertical» o «horizontal» (la línea `Formato:` del mensaje)")
    ms = m.get("momentos")
    if not isinstance(ms, list) or not ms:
        return [], [], errores + ["no hay `momentos`"]
    if m.get("voz") is False:
        errores.append("la mezcla lleva una sola voz para todo el video: quita `\"voz\": false`")
    indices, malos = anclar(ms, guion, "el guion")
    errores += malos
    if indices and indices[0] > 2:
        errores.append(f"momento 1 («{ms[0].get('palabra')}»): la primera escena empieza en el primer cuadro, así que su "
                       "palabra va en las tres primeras del guion")
    escenas: list[dict] = []
    for k, mo in enumerate(ms):
        if not isinstance(mo, dict):
            errores.append(f"momento {k + 1}: debe ser un objeto")
            continue
        nombre = mo.get("estilo")
        skill = cual(nombre, estilos) if nombre is not None else None
        if nombre is not None and not skill:
            existe = any(normal(str(nombre)) in normal(d.name) for d in SKILLS.iterdir() if (d / "SKILL.md").is_file())
            errores.append(f"momento {k + 1}: «{nombre}» " + ("aún no se puede mezclar (le falta su tramo.json y el modo "
                           "--tramo de su hacer.py; video-base/MOTOR.md)" if existe else "no es un estilo")
                           + f"; se pueden mezclar: {', '.join(d['nombre'] for d in estilos.values())}")
            continue
        if k == 0 and not skill:
            errores.append("momento 1: dice su `estilo` (el de la primera escena)")
            continue
        t = mo.get("transicion")
        if t is not None and t not in TRANSICIONES:
            errores.append(f"momento {k + 1}: no hay transición «{t}»; son {', '.join(TRANSICIONES)}")
            t = None
        if not escenas or (skill and skill != escenas[-1]["skill"]) or (t is not None and k > 0):
            if k == 0 and t is not None:
                errores.append("momento 1: la primera escena no entra con transición; quita su `transicion`")
            skill = skill or escenas[-1]["skill"]
            escenas.append({"skill": skill, "desde_momento": k, "momentos": [],
                            "transicion": t or estilos[skill].get("entra", "fundido")})
        escenas[-1]["momentos"].append({c: v for c, v in mo.items() if c not in PROPIAS})
    if len(escenas) > MAXIMO:
        errores.append(f"hay {len(escenas)} escenas: {MAXIMO} como mucho (cada cambio de estilo es una)")
    if len(escenas) == 1:
        errores.append(f"todo es «{estilos[escenas[0]['skill']]['nombre']}»: para un solo estilo, usa su card; aquí "
                       "se mezclan dos o más")
    # Lo que choca: el formato y los cuadros por segundo de cada estilo, y lo que el usuario fijó para cada uno.
    for skill in dict.fromkeys(e["skill"] for e in escenas):
        d = estilos[skill]
        if formato not in d.get("formatos", ["vertical", "horizontal"]):
            errores.append(f"«{d['nombre']}» no hace {formato}: hace {', '.join(d.get('formatos', []))}")
        if d.get("fps", FPS) != FPS:
            errores.append(f"«{d['nombre']}» dibuja a {d['fps']} cuadros por segundo y la mezcla va a {FPS}: no se pueden juntar")
        ajustes = ajustes_de(m, skill, estilos)
        if ajustes.get("formato", formato) != formato:
            errores.append(f"`estilos` de «{d['nombre']}» dice formato «{ajustes['formato']}» y el video es {formato}: todo va en uno")
        if ajustes.get("voz") is False:
            errores.append(f"`estilos` de «{d['nombre']}» dice `voz: false`: la mezcla lleva una sola voz para todo el video")
    return escenas, indices, errores


def ajustes_de(m: dict, skill: str, estilos: dict[str, dict]) -> dict:
    """Lo de todo el video para un estilo (su paleta, su marca…): `estilos` de momentos.json, por carpeta, nombre o alias."""
    for clave, valor in (m.get("estilos") or {}).items():
        if cual(clave, estilos) == skill and isinstance(valor, dict):
            return valor
    return {}


def carpeta_de(n: int, escena: dict) -> Path:
    return RAIZ / "escenas" / f"{n + 1:02d}-{escena['skill']}"


def escribir_si_cambia(archivo: Path, texto: str) -> None:
    archivo.parent.mkdir(parents=True, exist_ok=True)
    if not archivo.exists() or archivo.read_text(encoding="utf-8") != texto:
        archivo.write_text(texto, encoding="utf-8", newline="\n")


def preparar(m: dict, escenas: list[dict], indices: list[int], guion_txt: str, estilos: dict[str, dict]) -> None:
    """La carpeta de cada escena: su momentos.json (en el formato de su estilo), su guion.md y lo que comparte."""
    titulo = titulo_de(m)
    fs = fichas(guion_txt)
    for n, e in enumerate(escenas):
        d = estilos[e["skill"]]
        carpeta = carpeta_de(n, e)
        desde = indices[e["desde_momento"]]
        hasta = indices[escenas[n + 1]["desde_momento"]] if n + 1 < len(escenas) else len(fs)
        e["palabras"] = hasta - desde
        e["texto"] = " ".join(t for t, _ in fs[desde:hasta])
        escribir_si_cambia(carpeta / "guion.md", f"# {titulo}\n\n{e['texto']}\n")
        propio = {c: (v.replace("{titulo}", titulo)[:18] if isinstance(v, str) else v) for c, v in d.get("por_defecto", {}).items()}
        datos = {**propio, **ajustes_de(m, e["skill"], estilos), "formato": m.get("formato", "vertical"), "voz": True,
                 "momentos": e["momentos"]}
        escribir_si_cambia(carpeta / "momentos.json", json.dumps(datos, ensure_ascii=False, indent=1) + "\n")
        # Lo que el estilo lee del proyecto y el agente escribe una vez para todo el video (las piezas de Low-Poly).
        for sub in d.get("comparte", []):
            origen, destino = RAIZ / sub, carpeta / sub
            if origen.is_dir():
                shutil.copytree(origen, destino, dirs_exist_ok=True)


def opciones_para(d: dict, pasa: dict[str, str]) -> list[str]:
    return [x for clave in d.get("pasa", []) if clave in pasa for x in (clave, pasa[clave])]


def correr_estilo(carpeta: Path, skill: str, extra: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run([sys.executable, "-B", "-X", "utf8", str(SKILLS / skill / "scripts" / "hacer.py"), *extra],
                          cwd=carpeta, capture_output=True, text=True, encoding="utf-8", errors="replace",
                          stdin=subprocess.DEVNULL)


def renumerar(texto: str, desde: int) -> str:
    """Los «momento N» de un estilo cuentan desde su escena: aquí, desde el principio de momentos.json."""
    return re.sub(r"momento (\d+)", lambda x: f"momento {int(x.group(1)) + desde}", texto)


def revisar(m: dict, escenas: list[dict], estilos: dict[str, dict], pasa: dict[str, str]) -> tuple[list[str], list[str]]:
    """Cada estilo revisa su escena con su `--revisa --tramo`: lo que va a gastar cada una y lo que falla."""
    errores, gastos = [], []
    for n, e in enumerate(escenas):
        d = estilos[e["skill"]]
        dura = max(MINIMO, e["palabras"] / POR_SEGUNDO)
        if e["palabras"] / POR_SEGUNDO < MINIMO:
            errores.append(f"escena {n + 1} ({d['nombre']}) dice {e['palabras']} palabra(s), ~{e['palabras'] / POR_SEGUNDO:.1f} s: "
                           f"menos de {MINIMO:g} s no se alcanza a ver; júntala con la de al lado o alarga lo que se dice")
        r = correr_estilo(carpeta_de(n, e), e["skill"], ["--revisa", "--tramo", f"{dura:.2f}", *opciones_para(d, pasa)])
        salida = (r.stdout + r.stderr).strip()
        if r.returncode:
            lineas = [l.strip() for l in salida.splitlines() if l.strip() and not l.startswith("✗ momentos.json")]
            errores.append(f"escena {n + 1} ({d['nombre']}, desde el momento {e['desde_momento'] + 1}):\n    "
                           + "\n    ".join(renumerar(l.lstrip("✗ "), e["desde_momento"]) for l in lineas[-12:]))
            continue
        aparte = [l.strip() for l in salida.splitlines()[1:] if l.strip()]
        e["dura_estimada"] = dura
        gastos.append(f"{n + 1}. {d['nombre']}, ~{dura:.0f} s: " + ("; ".join(aparte) if aparte else d.get("gasta", "")))
    return gastos, errores


def cortes(escenas: list[dict], indices: list[int], guion: list[str], ps: list[dict], bpm: float) -> list[float]:
    """
    El segundo en que empieza cada escena (y el final): justo antes de que la voz diga su primera palabra, en la
    corchea de la música y en un cuadro entero, para que los cortes de Motion Graphics sigan cayendo en el ritmo.
    """
    a_voz = a_la_voz(guion, [normal(p["w"]) for p in ps])
    corchea = 60 / bpm / 2
    ts = [0.0]
    for e in escenas[1:]:
        j = a_voz.get(indices[e["desde_momento"]], 0)
        palabra = ps[min(j, len(ps) - 1)]["s"]
        antes = ps[j - 1]["e"] if j > 0 else 0.0
        t = max(antes, palabra - 0.12)
        t = math.floor(t / corchea) * corchea
        ts.append(round(t * FPS) / FPS)
    ts.append(round((ps[-1]["e"] + COLA) * FPS) / FPS)
    return ts


def juntar(escenas: list[dict], estilos: dict[str, dict], ts: list[float], imagen: Path, efectos: Path) -> int:
    """Las escenas una tras otra con su transición (xfade), y los efectos de cada estilo en su sitio. Devuelve los cuadros."""
    from sloth import ffmpeg_h264
    entradas, filtros, sonidos = [], [], []
    for n, e in enumerate(escenas):
        entradas += ["-i", str(carpeta_de(n, e) / "revision" / "_imagen.mp4")]
        filtros.append(f"[{n}:v]fps={FPS},settb=AVTB,setsar=1,format=yuv420p[e{n}]")
    previo = "e0"
    for n in range(1, len(escenas)):
        nombre, cuadros = TRANSICIONES[escenas[n]["transicion"]]
        sale = "v" if n == len(escenas) - 1 else f"x{n}"
        filtros.append(f"[{previo}][e{n}]xfade=transition={nombre}:duration={cuadros / FPS:.4f}:offset={ts[n]:.4f}[{sale}]")
        previo = sale
    total = round(ts[-1] * FPS)
    ffmpeg_h264(lambda aj: [*entradas, "-filter_complex", ";".join(filtros), "-map", f"[{previo}]", "-frames:v", str(total),
                            *aj, "-pix_fmt", "yuv420p", "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709",
                            "-color_trc", "bt709", "-an", str(imagen)], crf=14)
    # Los efectos de cada estilo (los de Low-Poly, ya hechos para ir bajo una voz) en el segundo de su escena, y un
    # soplo suave en cada transición que no es un corte: el cambio de mundo se oye, no solo se ve.
    entradas, filtros = [], []
    for n, e in enumerate(escenas):
        wav = carpeta_de(n, e) / str(estilos[e["skill"]].get("efectos", "-"))
        if estilos[e["skill"]].get("efectos") and wav.is_file():
            entradas += ["-i", str(wav)]
            k = len(sonidos)
            filtros.append(f"[{k}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={round(ts[n] * 1000)}:all=1[s{k}]")
            sonidos.append(f"[s{k}]")
    for n in range(1, len(escenas)):
        if escenas[n]["transicion"] == "corte":
            continue
        k = len(sonidos)
        entradas += ["-f", "lavfi", "-i", "anoisesrc=d=0.7:c=pink:a=0.6:r=48000"]
        filtros.append(f"[{k}:a]bandpass=f=1400:width_type=o:w=1.6,afade=t=in:d=0.3,afade=t=out:st=0.3:d=0.4,volume=0.35,"
                       f"aformat=channel_layouts=stereo,adelay={max(0, round((ts[n] - 0.3) * 1000))}:all=1[s{k}]")
        sonidos.append(f"[s{k}]")
    if sonidos:
        filtros.append(f"{''.join(sonidos)}amix=inputs={len(sonidos)}:normalize=0:duration=longest,apad,atrim=0:{ts[-1]:.4f}[a]")
        orden = [*entradas, "-filter_complex", ";".join(filtros), "-map", "[a]"]
    else:
        orden = ["-f", "lavfi", "-i", f"anullsrc=r=48000:cl=stereo", "-t", f"{ts[-1]:.4f}"]
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", *orden, "-ar", "48000", "-ac", "2", "-c:a", "pcm_s24le", str(efectos)],
                   check=True)
    return total


def mas_nitido(video: Path, desde: float, hasta: float, n: int = 8) -> float:
    """El segundo más nítido entre `desde` y `hasta` (de su segunda mitad, ya armada): el que tiene más bordes."""
    mejor, nitidez = hasta - 0.5, -1.0
    for k in range(n):
        t = desde + (hasta - desde) * (0.45 + 0.5 * k / max(1, n - 1))
        r = subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-ss", f"{t:.3f}", "-i", str(video), "-frames:v", "1", "-vf",
                            "scale=360:-2,edgedetect=low=0.08:high=0.25,signalstats,metadata=print:key=lavfi.signalstats.YAVG",
                            "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
        valor = re.search(r"YAVG=([\d.]+)", r.stdout + r.stderr)
        if valor and float(valor.group(1)) > nitidez:
            mejor, nitidez = t, float(valor.group(1))
    return mejor


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    args = sys.argv[1:]
    estilos = mezclables()
    if "--estilos" in args:
        print("Los estilos que se pueden mezclar (cada momento dice el suyo en `estilo`):")
        for skill, d in estilos.items():
            print(f"- {d['nombre']} (`{skill}`; también {', '.join(d.get('alias', []))}): {d['sirve']}.\n"
                  f"  Su momento pone {d['momento']}. Entra con «{d.get('entra', 'fundido')}». Gasta: {d.get('gasta', '?')}.")
        return
    imagenes = opcion(args, "--imagenes")
    pista = opcion(args, "--pista")
    pasa = {c: v for c in ("--muestras", "--clips", "--resolucion", "--tope") if (v := opcion(args, c)) is not None}
    m = leer(RAIZ)
    con = con_imagenes(RAIZ, imagenes)
    if con:
        pasa["--imagenes"] = con
    guion_txt = texto_del_guion()
    guion = palabras_de(guion_txt)
    escenas, indices, errores = escenas_de(m, estilos, guion)
    gastos = []
    if escenas and all(i >= 0 for i in indices) and len(indices) == len(m["momentos"]):
        # Lo de cada estilo también, en la misma vuelta: todo lo que falla de una vez.
        preparar(m, escenas, indices, guion_txt, estilos)
        gastos, de_estilos = revisar(m, escenas, estilos, pasa)
        errores += de_estilos
    parar(errores)
    bpm = next((estilos[e["skill"]]["bpm"] for e in escenas if estilos[e["skill"]].get("bpm")), 128)
    render = sum(e["dura_estimada"] * estilos[e["skill"]].get("render", 3) for e in escenas)
    if "--revisa" in args:
        print(f"✓ momentos.json bien: {len(escenas)} escenas, ~{len(guion) / POR_SEGUNDO:.0f} s de voz, {m.get('formato', 'vertical')}.")
        print("  " + "\n  ".join(gastos))
        print("  La voz: una sola para todo el video (la línea `Voz:`: AI Studio con tu cuenta de Google, o tu grabación). "
              f"La música: una, a {bpm:g} BPM" + (" (tu pista)" if pista else ", sintetizada") + ", sin costo.")
        print(f"  Render: ~{max(1, round(render / 60))} min en este equipo, escena por escena.")
        return

    reloj = Reloj(RAIZ)
    titulo = titulo_de(m)
    vertical = m.get("formato", "vertical") == "vertical"
    nombres = list(dict.fromkeys(estilos[e["skill"]]["nombre"] for e in escenas))
    con_ia = pedir_portada(RAIZ, con, titulo,
                           "Style: one video that mixes " + " and ".join(estilos[s].get("portada", s) for s in dict.fromkeys(e["skill"] for e in escenas))
                           + ". The cover blends them into one image.",
                           f"The video ({titulo}) tells: \"{guion_txt[:220]}\". Main subject: what the video is about, big.",
                           horizontal=not vertical)
    reloj.paso(f"{len(escenas)} escenas: " + " → ".join(estilos[e["skill"]]["nombre"] for e in escenas))
    conseguir_voz(RAIZ, args, guion_txt, reloj)
    ps = palabras_de_la_voz(RAIZ, reloj)
    reloj.paso(f"voz: {len(ps)} palabras, {ps[-1]['e']:.1f} s")
    ts = cortes(escenas, indices, guion, ps, bpm)
    errores = [f"escena {n + 1} ({estilos[e['skill']]['nombre']}) dura {ts[n + 1] - ts[n]:.1f} s con la voz: menos de "
               f"{MINIMO:g} s no se alcanza a ver; júntala con la de al lado" for n, e in enumerate(escenas) if ts[n + 1] - ts[n] < MINIMO]
    parar(errores, "los tiempos de la voz")

    # Cada escena, con el código de su estilo: su trozo de voz, y lo que dura más lo que se encima con la que sigue.
    for n, e in enumerate(escenas):
        d = estilos[e["skill"]]
        encima = TRANSICIONES[escenas[n + 1]["transicion"]][1] if n + 1 < len(escenas) else 0
        dura = round((ts[n + 1] - ts[n]) * FPS + encima) / FPS
        carpeta = carpeta_de(n, e)
        recortar(RAIZ, carpeta, ts[n], ts[n] + dura, ps)
        reloj.paso(f"escena {n + 1} de {len(escenas)}: {d['nombre']}, {ts[n]:.1f}–{ts[n + 1]:.1f} s…")
        reloj_hud = ["--reloj", f"{ts[n]:.4f}:{ts[-1]:.4f}:{e['desde_momento']}"] if d.get("reloj") else []
        r = correr_estilo(carpeta, e["skill"], ["--tramo", f"{dura:.4f}", *reloj_hud, *opciones_para(d, pasa)])
        for l in r.stdout.splitlines():
            if l.lstrip().startswith(("⚠", "✗")) or "plano" in l:
                print("  " + l.strip(), flush=True)
        if r.returncode or not (carpeta / "revision" / "_imagen.mp4").is_file():
            sys.exit(f"✗ escena {n + 1} ({d['nombre']}), en {carpeta}:\n" + renumerar((r.stdout + r.stderr)[-2500:], e["desde_momento"]))

    reloj.paso("juntar las escenas con sus transiciones…")
    revision = RAIZ / "revision"
    revision.mkdir(exist_ok=True)
    imagen, efectos = revision / "_imagen.mp4", revision / "_efectos.wav"
    cuadros = juntar(escenas, estilos, ts, imagen, efectos)
    reloj.paso("voz, efectos y master…")
    cruda, mezcla = revision / "_mezcla-cruda.wav", revision / "_mezcla.wav"
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(RAIZ / "fuentes" / "voz" / "original.wav"), "-i", str(efectos),
                    "-filter_complex", "[0:a]aresample=48000,loudnorm=I=-16:TP=-2:LRA=11[v];[1:a]aresample=48000,volume=0.9[e];"
                    "[v][e]amix=inputs=2:duration=longest:normalize=0[m]", "-map", "[m]", "-ac", "2", "-ar", "48000",
                    "-c:a", "pcm_s24le", str(cruda)], check=True)
    subprocess.run(["node", str(BASE / "masterizar.mjs"), str(cruda), str(mezcla)], check=True, capture_output=True)
    salida = RAIZ / "out" / f"{RAIZ.name}.mp4"
    salida.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(imagen), "-i", str(mezcla), "-map", "0:v", "-map", "1:a",
                    "-c:v", "copy", "-af", "apad", "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", f"{cuadros / FPS:.4f}",
                    "-movflags", "+faststart", str(salida)], check=True)

    reloj.paso("portada…")
    portada = RAIZ / "portada.png"
    # De respaldo, el cuadro más nítido de la escena más larga (no uno con la cámara de paso), con la letra de su estilo.
    larga = max(range(len(escenas)), key=lambda n: ts[n + 1] - ts[n])
    d = estilos[escenas[larga]["skill"]]
    cuadro = mas_nitido(imagen, ts[larga], ts[larga + 1])
    if hecha := esperar_portada(RAIZ, con_ia, reloj.inicio, "un cuadro del video con su título"):
        shutil.copy(hecha, portada)
    else:
        letra = SKILLS / escenas[larga]["skill"] / d.get("letra", "")
        subprocess.run(["node", str(BASE / "portada_sin_ia.mjs"), str(salida), str(portada), "--titulo", titulo, "--t", f"{cuadro:.2f}",
                        *(["--fuente", str(letra)] if d.get("letra") and letra.is_file() else []),
                        *(["--color", d["color"]] if d.get("color") else []), *([] if vertical else ["--horizontal"])],
                       check=True, capture_output=True)
    if vertical:
        subprocess.run(["node", str(BASE / "portada.mjs"), str(salida), str(portada)], check=True, capture_output=True)
    if m.get("musica", True) is not False:
        reloj.paso(f"una música a {bpm:g} BPM bajo la voz…")
        import musica
        musica.poner(salida, Path(pista).resolve() if pista else None, 10, bpm)

    reloj.paso("comprobar y hoja")
    esperados = cuadros + (1 if vertical else 0)
    r = subprocess.run(["node", str(BASE / "comprobar.mjs"), str(salida), "--duracion", f"{esperados / FPS:.6f}", "--fps", str(FPS),
                        "--tamano", "1080x1920" if vertical else "1920x1080"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        sys.exit("✗ comprobar.mjs:\n" + r.stdout + r.stderr)
    guardar(revision / "escenas.json", {"escenas": [{"estilo": e["skill"], "desde": ts[n], "hasta": ts[n + 1], "transicion": e["transicion"]}
                                                    for n, e in enumerate(escenas)], "estilos": nombres})
    reloj.listo(salida, [hoja(salida, revision / "hoja.png", cada=1.0), portada])


if __name__ == "__main__":
    main()
