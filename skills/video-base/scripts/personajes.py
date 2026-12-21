"""
Los mismos personajes en todas las escenas ([PERSONAJES.md](../PERSONAJES.md)): el elenco de un video, la hoja de cada
personaje (su imagen de referencia, hecha una vez) y lo que se pega a cada pedido de imagen o clip para que salgan
iguales. Lo usan los `hacer.py` y `material.py` de los estilos, y el agente desde la línea de comandos.

    python -B -X utf8 personajes.py hojas <elenco> --con <chatgpt|modelo de Flow> [--estilo "…"]
    python -B -X utf8 personajes.py revisa <elenco> [<id>…]
    python -B -X utf8 personajes.py pie <elenco> <id>… [--clip]

`<elenco>` es una carpeta `personajes/` (la del video, o una compartida entre videos: los capítulos de una serie, la
mascota del canal) con su `elenco.json`:

    {"estilo": "3D animated character, Pixar style",
     "personajes": [{"id": "lola", "nombre": "Lola", "como": "a strawberry with a human body, big green eyes, …,
                     wearing a red dress and white sneakers", "voz": "mujer joven, aguda, de la CDMX"}]}

- `id`: minúsculas, números y guiones; es el nombre de su hoja (`<id>.jpg`) y como lo nombran los planos.
- `como` (obligatorio, en inglés): rasgos, ropa, colores y proporciones: lo que lo hace reconocible.
- `estilo` (opcional, del elenco entero, en inglés): cómo se ve todo, si el estilo no lo pone (`--estilo`).
- `foto` (opcional): una imagen que manda, como la adjunta del usuario: la hoja se hace desde ella.
- `hoja` (opcional): una hoja ya hecha (la del capítulo anterior): se usa tal cual y no se genera.
- `voz` (opcional): cómo habla, para los clips con diálogo.

`hojas` deja `<elenco>/<id>.jpg` de cada personaje que no la tenga o cuya descripción cambió (la firma de cada una va en
`hojas.json`), y sale con 1 si alguna no salió, diciendo por qué. Las imágenes no gastan créditos de Flow; con ChatGPT,
una imagen de la cuota del plan por hoja. `revisa` dice todos los ✗ del elenco de una vez (y si existe cada `<id>`
pedido), sin generar nada. `pie` escribe lo que va al final del prompt de una escena con esos personajes y las rutas de
sus hojas, para pasarlas en `referencias`; con `--clip`, el de un clip que parte de un primer cuadro (sin referencias).
"""
import hashlib
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import portada_ia  # noqa: E402  (con_flow, con_chatgpt, ffmpeg y Falla: el mismo camino que la portada)
from momentos import guardar  # noqa: E402

ELENCO = "elenco.json"
FIRMAS = "hojas.json"
# Lo que toma una imagen de referencia (las hojas de quienes salen, y el lugar si lo hay): con más, Flow las mezcla.
TOPE_IMAGEN = 4
# Las de un clip sin primer cuadro: Veo toma 3 y Omni 1.2 Flash 10 (`referenciasDeVideo` en shared/flow.ts); Google
# Vids, 3. Lo fiable sigue siendo el primer cuadro armado con las hojas (PERSONAJES.md).
TOPE_VIDEO = 3

# La hoja: un solo personaje, entero, de frente y sobre un fondo liso. Así lo copia mejor cada escena (lo probó la
# frutinovela). Varias vistas en una imagen no: el modelo repite las viñetas en la escena.
HOJA = ("Character reference sheet of one single character: {como}. {estilo}Full body from head to feet, front view, "
        "standing straight, arms relaxed at the sides, neutral expression, centered, plain light grey background, soft "
        "even light, nothing else in the frame, no text, no logos, no watermark.")
# Lo que se pega a cada escena con personajes, después de nombrar cada referencia.
IGUALES = ("Keep every character exactly as in its reference image: the same face, hair, skin, clothes, colors and body "
           "proportions; do not add, remove or change any detail of them.")
ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,39}$")


def cargar(elenco: Path) -> dict:
    """El `elenco.json` de la carpeta, o un elenco vacío si no hay."""
    archivo = Path(elenco) / ELENCO
    if not archivo.is_file():
        return {"personajes": []}
    try:
        datos = json.loads(archivo.read_text(encoding="utf-8"))
    except ValueError as e:
        raise portada_ia.Falla(f"{archivo}: no es un JSON válido ({e})")
    if isinstance(datos, list):  # también vale la lista sola
        datos = {"personajes": datos}
    return datos if isinstance(datos, dict) else {"personajes": []}


def ruta(elenco: Path, valor: str) -> Path:
    """Una ruta del elenco: absoluta, o relativa a su carpeta."""
    p = Path(valor)
    return p if p.is_absolute() else (Path(elenco) / p).resolve()


def hoja_de(elenco: Path, p: dict) -> Path:
    return ruta(elenco, p["hoja"]) if p.get("hoja") else Path(elenco) / f"{p['id']}.jpg"


def por_id(elenco: Path) -> dict[str, dict]:
    return {p["id"]: p for p in cargar(elenco).get("personajes", []) if isinstance(p, dict) and p.get("id")}


def revisar(elenco: Path, pedidos=()) -> list[str]:
    """Todos los ✗ del elenco de una vez, y los de cada id pedido que no esté. Sin generar nada."""
    e = []
    try:
        datos = cargar(elenco)
    except portada_ia.Falla as f:
        return [str(f)]
    lista = datos.get("personajes")
    if not isinstance(lista, list):
        return [f"{ELENCO}: «personajes» es una lista"]
    vistos = set()
    for i, p in enumerate(lista):
        donde = f"{ELENCO}, personaje {i + 1}"
        if not isinstance(p, dict):
            e.append(f"{donde}: debe ser un objeto")
            continue
        cual = str(p.get("id") or "")
        if not ID.match(cual):
            e.append(f"{donde}: «id» en minúsculas, números y guiones (es el nombre de su hoja)")
        elif cual in vistos:
            e.append(f"{donde}: el id «{cual}» se repite")
        vistos.add(cual)
        if p.get("hoja"):
            if not ruta(elenco, p["hoja"]).is_file():
                e.append(f"{donde}: no está su «hoja» ({p['hoja']})")
        elif len(" ".join(str(p.get("como") or "").split())) < 20:
            e.append(f"{donde}: «como», en inglés, con sus rasgos, su ropa y sus colores (lo que lo hace reconocible)")
        if p.get("foto") and not ruta(elenco, p["foto"]).is_file():
            e.append(f"{donde}: no está su «foto» ({p['foto']})")
    for cual in pedidos:
        if cual not in vistos:
            hay = ", ".join(sorted(vistos)) or f"ninguno: escribe {Path(elenco).name}/{ELENCO}"
            e.append(f"el personaje «{cual}» no está en el elenco. Hay: {hay}")
    return e


def firma(datos: dict, p: dict, estilo: str, elenco: Path) -> str:
    """Lo que hace la hoja: si cambia la descripción, el estilo o la foto, se hace otra; si no, se queda la que hay."""
    foto = ruta(elenco, p["foto"]) if p.get("foto") else None
    partes = [" ".join(str(p.get("como") or "").split()), datos.get("estilo") or estilo,
              hashlib.sha1(foto.read_bytes()).hexdigest() if foto and foto.is_file() else ""]
    return hashlib.sha1("\n".join(partes).encode()).hexdigest()[:16]


def hacer_hojas(elenco: Path, con: str, estilo: str = "", decir=print) -> dict[str, str]:
    """
    La hoja de cada personaje que no la tenga o cuya descripción cambió, de una en una (las imágenes no gastan, pero
    Flow va con calma). Devuelve `{id: "lista" | "ya estaba" | <por qué no salió>}`. `con`: `chatgpt` o un modelo de
    imagen de Flow, el de la línea `Imágenes:`.
    """
    elenco = Path(elenco).resolve()
    datos = cargar(elenco)
    try:
        firmas = json.loads((elenco / FIRMAS).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        firmas = {}
    estilo_de = (datos.get("estilo") or estilo).strip()
    hechas = {}
    for p in datos.get("personajes", []):
        if not isinstance(p, dict) or not ID.match(str(p.get("id") or "")):
            continue
        cual, destino = p["id"], hoja_de(elenco, p)
        if p.get("hoja"):
            hechas[cual] = "ya estaba" if destino.is_file() else f"no está su hoja ({p['hoja']})"
            continue
        sello = firma(datos, p, estilo, elenco)
        if destino.is_file() and (firmas.get(cual) or {}).get("firma") == sello:
            hechas[cual] = "ya estaba"
            continue
        if not con:
            hechas[cual] = "sin con qué generarla: falta la línea «Imágenes:» (chatgpt o un modelo de Flow)"
            continue
        decir(f"· hoja de {p.get('nombre') or cual}…")
        trabajo = elenco / ".hojas"
        trabajo.mkdir(parents=True, exist_ok=True)
        refs = []
        if p.get("foto"):
            # En PNG de 1024 px como mucho: Flow y Codex lo leen seguro (una foto del celular puede ser HEIC o enorme).
            refs.append(trabajo / f"{cual}-foto.png")
            portada_ia.ffmpeg("-i", str(ruta(elenco, p["foto"])), "-frames:v", "1", "-vf", "scale='min(1024,iw)':-2", str(refs[0]))
        prompt = HOJA.format(como=" ".join(str(p["como"]).split()).rstrip("."), estilo=f"{estilo_de.rstrip('.')}. " if estilo_de else "")
        if refs:
            prompt = "The same character as in the reference image, redrawn as a clean reference sheet. " + prompt
        try:
            if con == portada_ia.CHATGPT:
                png, gasto = portada_ia.con_chatgpt(prompt, refs, False, trabajo)
                portada_ia.ffmpeg("-i", str(png), "-frames:v", "1", "-q:v", "2", str(destino))
            else:
                crudo = trabajo / f"{cual}.jpg"
                gasto = portada_ia.con_flow(con, prompt, refs, False, crudo)
                crudo.replace(destino)
        except portada_ia.Falla as f:
            hechas[cual] = str(f)
            continue
        firmas[cual] = {"firma": sello, "con": con, "gasto": gasto}
        guardar(elenco / FIRMAS, firmas)
        hechas[cual] = "lista"
    return hechas


def referencias(elenco: Path, ids, tope: int = TOPE_IMAGEN) -> list[Path]:
    """Las hojas que existen de esos personajes, en ese orden y sin pasar del tope: lo que va en `referencias`."""
    todos = por_id(elenco)
    hojas = []
    for cual in dict.fromkeys(ids):
        if cual in todos and hoja_de(elenco, todos[cual]).is_file():
            hojas.append(hoja_de(elenco, todos[cual]))
    return hojas[:tope]


def pie(elenco: Path, ids, tope: int = TOPE_IMAGEN, primer_cuadro: bool = False) -> str:
    """
    Lo que va al final del prompt de una escena con esos personajes: quién es cada referencia (con su descripción, que
    el modelo no sabe quién es «Lola») y que salgan iguales. Con `primer_cuadro` el clip parte de una imagen, que no
    lleva referencias: se describe a cada uno y se pide que no cambie en todo el clip.
    """
    todos = por_id(elenco)
    quienes = [todos[c] for c in dict.fromkeys(ids) if c in todos and hoja_de(elenco, todos[c]).is_file()][:tope]
    if not quienes:
        return ""
    if primer_cuadro:
        nombres = "; ".join(f"{p.get('nombre') or p['id']}" + (f", {' '.join(str(p['como']).split()).rstrip('.')}" if p.get("como") else "")
                            for p in quienes)
        return (f"Characters: {nombres}. Each one keeps exactly the same face, hair, clothes, colors and body proportions "
                "for the whole shot, as in the first frame.")
    nombrados = " ".join(f"Reference image {i + 1} is {p.get('nombre') or p['id']}"
                         + (f": {' '.join(str(p['como']).split()).rstrip('.')}." if p.get("como") else ".")
                         for i, p in enumerate(quienes))
    return f"{nombrados} {IGUALES}"


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    args = sys.argv[1:]
    con = portada_ia.opcion(args, "--con")
    estilo = portada_ia.opcion(args, "--estilo")
    clip = "--clip" in args
    if clip:
        args.remove("--clip")
    if len(args) < 2 or args[0] not in ("hojas", "revisa", "pie"):
        sys.exit(__doc__)
    orden, elenco, ids = args[0], Path(args[1]).resolve(), args[2:]
    errores = revisar(elenco, ids)
    if errores:
        print("\n".join(f"✗ {x}" for x in errores))
        sys.exit(1)
    if orden == "revisa":
        print(f"✓ elenco: {len(por_id(elenco))} personaje(s)")
    elif orden == "pie":
        print(pie(elenco, ids, primer_cuadro=clip))
        for r in ([] if clip else referencias(elenco, ids)):
            print(f"referencia: {r}")
        faltan = [c for c in ids if not referencias(elenco, [c])]
        if faltan:
            print(f"✗ sin hoja todavía: {', '.join(faltan)} (personajes.py hojas)")
            sys.exit(1)
    else:
        malas = 0
        for cual, como_fue in hacer_hojas(elenco, "chatgpt" if con.lower() in ("chatgpt", "codex") else con, estilo).items():
            ok = como_fue in ("lista", "ya estaba")
            malas += not ok
            print(f"{'✓' if ok else '✗'} {cual}: {como_fue}" + (f" → {hoja_de(elenco, por_id(elenco)[cual])}" if ok else ""))
        if malas:
            sys.exit(1)
        print(f"Míralas juntas: node <base>/scripts/hoja.mjs {elenco} revision/personajes.png")


if __name__ == "__main__":
    main()
