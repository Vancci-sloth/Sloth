"""
El material de un video Anime: la hoja de cada personaje, el fondo pintado de cada lugar, el cuadro de cada momento y,
si se pidieron, los clips. Lo lanza `hacer.py` de fondo al empezar, mientras se hace la voz, y una sola vez por pedido.

    python -B -X utf8 material.py <raíz> --con <chatgpt|modelo de Flow> [--clips "<modelo de Flow|Meta Muse>"]
                                  [--resolucion 720p] [--tope 10]

Lee `momentos.json` y deja, en tres tandas (cada una necesita la anterior):

1. `personajes/<nombre>.jpg` (su hoja: de cuerpo entero, de frente, sobre gris liso) y `lugares/<lugar>.jpg` (el fondo
   pintado, sin nadie). Junto a cada una, un `.json` con la huella de lo que se pidió. **Una imagen sin su `.json` es del
   usuario** (la copió el agente de una `Imagen adjunta:`): manda y no se vuelve a pedir.
2. `cuadros/<id>.jpg`: el cuadro de cada momento, con las hojas de quienes salen y el fondo de su lugar de referencias.
   Así los personajes salen iguales en todas las escenas.
3. `clips/<id>.mp4`: los momentos con `"anima": true`, animados desde su cuadro (gastan créditos de Flow).

Las imágenes no gastan créditos (Flow) o gastan una de la cuota del plan (ChatGPT). El `<id>` es la huella de lo que
se pidió y de sus referencias: **si el archivo ya está, no se pide otra vez**. Cambiar el `pide` de un momento rehace solo
su cuadro; cambiar la descripción de un personaje rehace su hoja y los cuadros donde sale.

`material/estado.json` dice cómo va cada pieza y lo que gastó: es lo que lee `hacer.py` al esperarlo.
"""
import hashlib
import json
import os
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

SKILL = Path(__file__).resolve().parents[1]
SKILLS = Path(os.environ["SLOTH_SKILLS"]) if os.environ.get("SLOTH_SKILLS") else SKILL.parent
BASE = SKILLS / "video-base" / "scripts"
sys.path.insert(0, str(BASE))
import portada_ia  # noqa: E402  (pedir, con_chatgpt, con_flow y Falla: el mismo camino que la portada)
from momentos import guardar, normal, opcion  # noqa: E402

# ── El look, que no escribe el agente: va pegado a cada pedido ──────────────────────────────────────────────────────
ESTILO = ("Original 2D anime art, hand-drawn cel animation look: clean confident line art with thin dark outlines, "
          "flat cel shading with one hard-edged shadow tone and a soft highlight, large expressive eyes with glossy "
          "highlights, natural anime proportions, hand-painted background with soft gouache texture and atmospheric "
          "depth, cinematic lighting, rich harmonious colors. Original character designs, not based on any existing "
          "anime. Not 3D, not photorealistic, not chibi, not a manga page. No text, no letters, no logos, no "
          "watermarks, no speech bubbles, no borders, no split panels.")
PLANOS = {
    "general": "Wide shot: the characters small and complete inside the place, lots of environment",
    "medio": "Medium shot: the characters from the waist up",
    "cerca": "Close-up on the face, strong emotion, eyes and expression in sharp focus",
    "detalle": "Extreme close-up on one detail (the eyes, the hands or an object), shallow depth of field",
}
CAMARA_CLIP = {
    "quieta": "static camera", "acerca": "slow push-in", "aleja": "slow pull-out", "izquierda": "slow pan to the left",
    "derecha": "slow pan to the right", "sube": "slow tilt up", "baja": "slow tilt down", "temblor": "static camera",
}
TOPE = 10 * 60
# La opción del menú «Clips» que no es de Flow (`CLIPS_META` en shared/flow.ts): el clip lo hace Meta Muse.
META = "Meta Muse"


def huella(*partes) -> str:
    h = hashlib.sha1()
    for p in partes:
        h.update(p if isinstance(p, bytes) else str(p).encode("utf-8"))
        h.update(b"\n")
    return h.hexdigest()[:12]


def slug(nombre: str) -> str:
    return normal(nombre) or "x"


def formato_de(datos: dict) -> str:
    return "16:9" if datos.get("formato") == "horizontal" else "9:16"


def suelta(raiz: Path, carpeta: str, nombre: str, pedido_id: str) -> tuple[Path, str]:
    """
    La imagen de un personaje o un lugar y su id. Si está sin su `.json`, es del usuario: su id sale de sus bytes y no
    se pide. Si no, el id es el del pedido.
    """
    img = raiz / carpeta / f"{slug(nombre)}.jpg"
    if img.is_file() and not img.with_suffix(".json").is_file():
        return img, "usuario-" + huella(img.read_bytes())
    return img, pedido_id


def pedidos_de(datos: dict, con: str, clips: str = "", resolucion: str = "", raiz: Path | None = None) -> dict:
    """
    Todo lo que pide este video, en sus tres tandas y con su id ya calculado (sin generar nada): lo usan `material.py`
    y la cuenta de `hacer.py --revisa`. `raiz` sirve para reconocer las imágenes que puso el usuario.
    """
    raiz = raiz or Path.cwd()
    formato = formato_de(datos)
    modelo = "" if con == portada_ia.CHATGPT else con
    hojas, lugares, cuadros, videos = [], [], [], []
    por_nombre, por_lugar = {}, {}
    for p in datos.get("personajes") or []:
        ref = raiz / p["ref"] if p.get("ref") else None
        prompt = (f"Character model sheet of one original anime character: {p['es'].strip().rstrip('.')}. "
                  + ("Redraw the character of the reference image as this anime character, keeping what makes it "
                     "recognisable. " if ref else "")
                  + "Full body, front view, standing straight, relaxed arms, calm neutral expression, centered, the "
                  "whole body visible from head to feet, plain flat light grey background, nothing else in the frame. "
                  + ESTILO)
        pid = huella("hoja", con, prompt, ref.read_bytes() if ref and ref.is_file() else "")
        img, pid = suelta(raiz, "personajes", p["nombre"], pid)
        h = {"clave": f"hoja:{slug(p['nombre'])}", "nombre": p["nombre"], "tipo": "imagen", "formato": "9:16", "modelo": modelo,
             "prompt": prompt, "refs": [ref] if ref else [], "salida": img, "id": pid, "suya": pid.startswith("usuario-")}
        hojas.append(h)
        por_nombre[normal(p["nombre"])] = h
    for lu in datos.get("lugares") or []:
        prompt = (f"Background art of an original anime, an empty place with no people and no characters: "
                  f"{lu['es'].strip().rstrip('.')}. Painted like a key background of a TV anime, with depth. " + ESTILO)
        img, pid = suelta(raiz, "lugares", lu["nombre"], huella("lugar", con, formato, prompt))
        h = {"clave": f"lugar:{slug(lu['nombre'])}", "tipo": "imagen", "formato": formato, "modelo": modelo,
             "prompt": prompt, "refs": [], "salida": img, "id": pid, "suya": pid.startswith("usuario-")}
        lugares.append(h)
        por_lugar[normal(lu["nombre"])] = h

    vertical = formato == "9:16"
    encuadre = ("Vertical 9:16 composition: faces and the action in the middle band of the frame, away from the top and "
                "bottom edges." if vertical else "Horizontal 16:9 widescreen composition, cinematic framing.")
    lugar = None
    for n, m in enumerate(datos.get("momentos") or []):
        if m.get("en"):
            lugar = por_lugar.get(normal(m["en"]))
        salen = [por_nombre[normal(s)] for s in m.get("salen") or [] if normal(s) in por_nombre]
        refs, quien = [], []
        for k, h in enumerate(salen, 1):
            refs.append(h)
            quien.append(f"{h['nombre']} is the character of reference image {k}: the same face, hair, eye color, outfit "
                         "and colors, exactly on model.")
        if lugar:
            refs.append(lugar)
            quien.append(f"The place is the one of reference image {len(refs)}: the same layout, colors and light.")
        prompt = (f"One frame of an original 2D anime. {encuadre} {PLANOS[m.get('plano') or 'medio']}. "
                  f"{m['pide'].strip().rstrip('.')}. " + " ".join(quien) + " " + ESTILO)
        cid = huella("cuadro", con, formato, prompt, *[r["id"] for r in refs])
        c = {"clave": f"cuadro:{n}", "n": n, "tipo": "imagen", "formato": formato, "modelo": modelo, "prompt": prompt,
             "refs": refs, "salida": raiz / "cuadros" / f"{cid}.jpg", "id": cid}
        cuadros.append(c)
        if m.get("anima") and clips:
            cam = CAMARA_CLIP.get(m.get("camara") or "quieta", "static camera")
            vprompt = (f"2D hand-drawn anime animation of this exact frame: {m['pide'].strip().rstrip('.')}. Limited "
                       "anime motion: the characters blink, breathe and move a little, hair and clothes sway, "
                       f"{cam}. Keep the same art style, line art, colors and character designs as the first frame for "
                       "the whole shot. One continuous shot, no cuts. No speech, no dialogue, no music, no text, no "
                       "subtitles.")
            vid = huella("clip", clips, resolucion, formato, vprompt, cid)
            videos.append({"clave": f"clip:{n}", "n": n, "tipo": "video", "formato": formato, "modelo": clips,
                           "resolucion": resolucion, "prompt": vprompt, "cuadro": c,
                           "salida": raiz / "clips" / f"{vid}.mp4", "id": vid})
    return {"hojas": hojas, "lugares": lugares, "cuadros": cuadros, "clips": videos}


def imagen(p: dict, con: str, carpeta: Path) -> str:
    """Una imagen con Flow o con ChatGPT, con sus referencias (las salidas de otros pedidos ya hechos)."""
    refs = [r["salida"] if isinstance(r, dict) else r for r in p["refs"]]
    faltan = [str(r) for r in refs if not Path(r).is_file()]
    if faltan:
        raise portada_ia.Falla("falta su referencia: " + ", ".join(Path(f).name for f in faltan))
    salida: Path = p["salida"]
    salida.parent.mkdir(parents=True, exist_ok=True)
    if con == portada_ia.CHATGPT:
        hecha, gasto = portada_ia.con_chatgpt(p["prompt"], refs, p["formato"] == "16:9", carpeta)
        portada_ia.ffmpeg("-i", str(hecha), "-q:v", "2", str(salida))
        return gasto
    crudo = salida.with_name(salida.stem + ".crudo.jpg")
    gasto = portada_ia.con_flow(p["modelo"], p["prompt"], refs, p["formato"] == "16:9", crudo)
    os.replace(crudo, salida)
    return gasto


def video(p: dict, tope: int) -> str:
    """El clip desde el cuadro de su momento: Flow (créditos) o Meta Muse (uso de la semana)."""
    primero = p["cuadro"]["salida"]
    if not primero.is_file():
        raise portada_ia.Falla("falta su cuadro")
    p["salida"].parent.mkdir(parents=True, exist_ok=True)
    meta = p["modelo"] == META
    ruta = "/api/meta" if meta else "/api/flow"
    estado = portada_ia.pedir(ruta)
    if not estado.get("cuentas"):
        raise portada_ia.Falla("no hay cuenta de Meta (Opciones → Meta Muse)" if meta else
                               "no hay cuenta de Google en Flow (Opciones → Google Flow)")
    if not meta and not estado.get("derechos"):
        raise portada_ia.Falla("Flow pide confirmar los derechos de las imágenes (Opciones → Google Flow)")
    cuerpo = {"tipo": "video", "formato": p["formato"], "prompt": p["prompt"], "salida": str(p["salida"]),
              "primerCuadro": str(primero)}
    if not meta:
        cuerpo |= {"modelo": p["modelo"], "tope": tope}
        if p.get("resolucion"):
            cuerpo["resolucion"] = p["resolucion"]
    t = portada_ia.pedir(f"{ruta}/generar", cuerpo)
    hasta = time.time() + TOPE
    while t.get("estado") in ("en-fila", "generando") and time.time() < hasta:
        t = portada_ia.pedir(f"{ruta}/trabajos/{t['id']}?esperar=45", espera=60)
    if t.get("estado") == "error":
        raise portada_ia.Falla(f"{'Meta Muse' if meta else 'Flow'}: {t.get('error')}")
    if t.get("estado") != "lista" or not p["salida"].exists():
        raise portada_ia.Falla("no lo terminó a tiempo")
    if meta:
        return f"Meta Muse: {t['gasto']:g} % de la semana" if t.get("gasto") is not None else "Meta Muse"
    quedan = f", quedan {t['quedan']}" if t.get("quedan") is not None else ""
    return f"Flow ({t.get('modelo', p['modelo'])}): {t.get('creditos', 0)} créditos{quedan}"


def main() -> None:
    args = sys.argv[1:]
    con = opcion(args, "--con") or "Nano Banana 2.1"
    clips = opcion(args, "--clips") or ""
    resolucion = opcion(args, "--resolucion") or ""
    tope = int(opcion(args, "--tope") or 24)
    if not args:
        sys.exit(__doc__)
    raiz = Path(args[0]).resolve()
    datos = json.loads((raiz / "momentos.json").read_text(encoding="utf-8"))
    tandas = pedidos_de(datos, con, clips, resolucion, raiz)
    carpeta = raiz / "material"
    carpeta.mkdir(exist_ok=True)
    estado = {"hecho": False, "con": con, "piezas": {}}
    candado = threading.Lock()  # las piezas acaban a la vez, y el estado se escribe de una en una

    def apuntar(clave: str = "", pieza: dict | None = None):
        with candado:
            if clave:
                estado["piezas"][clave] = pieza
            guardar(carpeta / "estado.json", estado)

    def hacer(p: dict) -> None:
        pieza = {"archivo": str(p["salida"].relative_to(raiz)).replace("\\", "/")}
        marca = p["salida"].with_suffix(".json")
        hecha = p["salida"].is_file() and (p.get("suya") or p["clave"].startswith(("cuadro:", "clip:"))
                                           or (marca.is_file() and json.loads(marca.read_text(encoding="utf-8")).get("id") == p["id"]))
        if hecha:
            pieza |= {"estado": "lista", "gasto": "del usuario" if p.get("suya") else "ya estaba, no se volvió a pedir"}
        else:
            print(f"· {p['clave']}…", flush=True)
            desde = time.time()
            try:
                gasto = video(p, tope) if p["tipo"] == "video" else imagen(p, con, carpeta)
                if p["clave"].startswith(("hoja:", "lugar:")):
                    guardar(marca, {"id": p["id"], "prompt": p["prompt"]})
                pieza |= {"estado": "lista", "gasto": gasto, "segundos": round(time.time() - desde)}
            except Exception as err:  # lo que falla se dice; hacer.py decide si el video sale igual
                pieza |= {"estado": "fallo", "por": str(err)}
        apuntar(p["clave"], pieza)

    # Hasta cuatro a la vez: Sloth los pone en fila y los reparte entre las cuentas con calma.
    with ThreadPoolExecutor(4) as pool:
        for tanda in (tandas["hojas"] + tandas["lugares"], tandas["cuadros"], tandas["clips"]):
            list(pool.map(hacer, tanda))
    estado["hecho"] = True
    apuntar()


if __name__ == "__main__":
    main()
