"""
El material generado de un video de Motion Graphics: las imágenes y los clips que piden sus planos `imagen` y `clip`.
Corre de fondo mientras `hacer.py` hace la música y la portada, y una sola vez por pedido.

    python -B -X utf8 material.py <raíz> [--con <chatgpt|modelo de Flow>] [--clips "<modelo de Flow|Meta Muse>"]
                                  [--resolucion 720p] [--tope 10]

Lee `revision/plan.json` y deja en `material/`:

- `<id>.jpg` por cada plano `imagen` (Flow `generar_imagen`, que no gasta créditos, o ChatGPT con Codex).
- `<id>.mp4` por cada plano `clip` (Flow `generar_video`, o Meta Muse con `--clips "Meta Muse"`), y sus cuadros ya sacados en `<id>/f0000.jpg…`, que es lo
  que dibuja el director: un cuadro por el que pide el video, sin que nadie tenga que buscar dentro del MP4.
- `estado.json`: cómo va cada pedido y lo que gastó, que es lo que lee `hacer.py` al esperarlo.

Los planos que nombran `personajes` (video-base/PERSONAJES.md) salen con los mismos: antes del primer pedido se hace
la hoja de cada uno en `personajes/` (una vez, y otra solo si cambia su descripción), cada imagen lleva sus hojas en
`referencias`, y cada clip parte de un cuadro armado con ellas (`<id>.cuadro.jpg`, gratis) en vez de solo texto.

El `<id>` es la huella de lo que se pidió (tipo, modelo, formato y texto): **si el archivo ya está, no se vuelve a
pedir**. Cambiar una palabra del `pide` es otro pedido; volver a correr el mismo video no gasta nada. Flow además
descarta por su cuenta los pedidos repetidos, así que un reintento tampoco paga dos veces.

Lo que no sale, no rompe el video: el plano se queda con su campo de color y su texto, y `hacer.py` lo dice.
"""
import hashlib
import json
import os
import subprocess
import sys
import time
from pathlib import Path

SKILL = Path(__file__).resolve().parents[1]
SKILLS = Path(os.environ["SLOTH_SKILLS"]) if os.environ.get("SLOTH_SKILLS") else SKILL.parent
BASE = SKILLS / "video-base" / "scripts"
sys.path.insert(0, str(BASE))
import personajes  # noqa: E402  (las hojas del elenco y lo que se pega a cada escena con personajes)
import portada_ia  # noqa: E402  (pedir, con_chatgpt, con_flow y Falla: el mismo camino que la portada)
from momentos import guardar, opcion  # noqa: E402

# Lo que no escribe el agente: cómo se ve todo lo generado de este estilo. Va pegado a cada pedido.
ESTILO = ("Shot for a motion graphics piece: one clear subject, centred, simple strong lighting, plain uncluttered "
          "background, high contrast, no text, no logos, no watermarks, no user interface, no borders, no split frames.")
ESTILO_CLIP = ESTILO + " One continuous shot, no cuts, slow steady camera move, the subject stays in frame throughout."
TOPE = 10 * 60
# La opción del menú «Clips» que no es de Flow (`CLIPS_META` en shared/flow.ts): el clip lo hace Meta Muse.
META = "Meta Muse"
# Las hojas y los primeros cuadros con personajes, si el mensaje no trajo la línea «Imágenes:»: Flow, que no gasta.
IMAGEN_FLOW = "Nano Banana 2.1"


def huella(*partes: str) -> str:
    return hashlib.sha1("\n".join(partes).encode()).hexdigest()[:12]


def con_personajes(con: str) -> str:
    """Con qué se hacen las hojas y los primeros cuadros con personajes: lo de «Imágenes:», o Flow si no vino."""
    return con or IMAGEN_FLOW


def pedidos_de(plan: dict, con: str, clips: str, resolucion: str, raiz: Path | None = None) -> list[dict]:
    """
    Un pedido por plano con material, con su id ya calculado: lo usan `material.py` y la cuenta de `--revisa`.

    El id es la huella de lo que se pide, y en un clip con `sigue` **entra también su primer cuadro**: si cambia el
    plano anterior, el clip ya no es el mismo y hay que volver a pedirlo. Lo mismo las hojas de sus `personajes`: si
    cambia uno, sus planos se piden otra vez. Sin `raiz` (la cuenta de `--revisa`, cuando la semilla aún no está
    dibujada) el id no se usa para nada más que contar.
    """
    formato = "16:9" if plan["ancho"] > plan["alto"] else "9:16"
    elenco = raiz / "personajes" if raiz else None
    lista = []
    for i, e in enumerate(plan["escenas"]):
        quienes = e.get("personajes") or []
        refs = personajes.referencias(elenco, quienes) if elenco and quienes else []
        hojas = "".join(hashlib.sha1(r.read_bytes()).hexdigest()[:12] for r in refs)
        if e["plano"] == "imagen" and e.get("pide"):
            prompt = " ".join(x for x in (f"{e['pide'].strip().rstrip('.')}. {ESTILO}",
                                          personajes.pie(elenco, quienes) if refs else "") if x)
            lista.append({"n": i, "tipo": "imagen", "prompt": prompt, "formato": formato,
                          "modelo": "" if con == portada_ia.CHATGPT else con, "referencias": refs,
                          "id": huella("imagen", con, formato, prompt, hojas)})
        elif e["plano"] == "clip" and e.get("pide"):
            sigue = bool(e.get("sigue"))
            prompt = " ".join(x for x in (f"{e['pide'].strip().rstrip('.')}. {ESTILO_CLIP}",
                                          personajes.pie(elenco, quienes, primer_cuadro=True) if refs else "") if x)
            semilla = ""
            if raiz and sigue and e.get("semilla") and (raiz / e["semilla"]).is_file():
                semilla = hashlib.sha1((raiz / e["semilla"]).read_bytes()).hexdigest()[:12]
            pedido = {"n": i, "tipo": "video", "prompt": prompt, "formato": formato, "modelo": clips,
                      "resolucion": resolucion, "sigue": sigue,
                      "id": huella("video", clips, resolucion, formato, prompt, semilla, hojas)}
            if refs and not sigue:
                # Lo fiable para que salgan iguales: el clip parte de un cuadro armado con sus hojas (PERSONAJES.md).
                # El que sigue al anterior ya parte de su último cuadro, que los trae.
                cuadro = " ".join((f"The first frame of this shot: {e['pide'].strip().rstrip('.')}. {ESTILO}",
                                   personajes.pie(elenco, quienes)))
                pedido["cuadro"] = {"prompt": cuadro, "referencias": refs, "con": con_personajes(con)}
            lista.append(pedido)
    return lista


def flow_video(p: dict, salida: Path, primer_cuadro: Path | None, tope: int) -> str:
    estado = portada_ia.pedir("/api/flow")
    if not estado.get("cuentas"):
        raise portada_ia.Falla("no hay cuenta de Google en Flow (Opciones → Google Flow)")
    if primer_cuadro and not estado.get("derechos"):
        raise portada_ia.Falla("Flow pide confirmar los derechos de las imágenes (Opciones → Google Flow)")
    cuerpo = {"tipo": "video", "modelo": p["modelo"], "formato": p["formato"], "prompt": p["prompt"],
              "salida": str(salida), "tope": tope}
    if p.get("resolucion"):
        cuerpo["resolucion"] = p["resolucion"]
    if primer_cuadro:
        cuerpo["primerCuadro"] = str(primer_cuadro)
    t = portada_ia.pedir("/api/flow/generar", cuerpo)
    hasta = time.time() + TOPE
    while t.get("estado") in ("en-fila", "generando") and time.time() < hasta:
        t = portada_ia.pedir(f"/api/flow/trabajos/{t['id']}?esperar=45", espera=60)
    if t.get("estado") == "error":
        raise portada_ia.Falla(f"Flow: {t.get('error')}")
    if t.get("estado") != "lista" or not salida.exists():
        raise portada_ia.Falla("Flow no lo terminó a tiempo")
    quedan = f", quedan {t['quedan']}" if t.get("quedan") is not None else ""
    return f"Flow ({t.get('modelo', p['modelo'])}): {t.get('creditos', 0)} créditos{quedan}"


def meta_video(p: dict, salida: Path, primer_cuadro: Path | None) -> str:
    """El clip con Meta Muse (`--clips "Meta Muse"`): 10 s, del uso de la semana de las cuentas de Meta, sin tope."""
    if not portada_ia.pedir("/api/meta").get("cuentas"):
        raise portada_ia.Falla("no hay cuenta de Meta (Opciones → Meta Muse)")
    cuerpo = {"tipo": "video", "formato": p["formato"], "prompt": p["prompt"], "salida": str(salida)}
    if primer_cuadro:
        cuerpo["primerCuadro"] = str(primer_cuadro)
    t = portada_ia.pedir("/api/meta/generar", cuerpo)
    hasta = time.time() + TOPE
    while t.get("estado") in ("en-fila", "generando") and time.time() < hasta:
        t = portada_ia.pedir(f"/api/meta/trabajos/{t['id']}?esperar=45", espera=60)
    if t.get("estado") == "error":
        raise portada_ia.Falla(f"Meta Muse: {t.get('error')}")
    if t.get("estado") != "lista" or not salida.exists():
        raise portada_ia.Falla("Meta Muse no lo terminó a tiempo")
    gasto = f"{t['gasto']:g} % de la semana" if t.get("gasto") is not None else "del uso de la semana"
    return f"Meta Muse: {gasto}"


def imagen_con(con: str, prompt: str, refs: list[Path], formato: str, salida: Path, carpeta: Path,
               gasto: bool = False):
    """
    Una imagen con ChatGPT o con un modelo de Flow, y sus `refs` (las hojas de los personajes). Deja `salida` y
    devuelve su ruta, o lo que gastó con `gasto`.
    """
    horizontal = formato == "16:9"
    if con == portada_ia.CHATGPT:
        hecho, dicho = portada_ia.con_chatgpt(prompt, refs, horizontal, carpeta)
        if salida.suffix.lower() == hecho.suffix.lower():
            hecho.replace(salida)
        else:
            portada_ia.ffmpeg("-i", str(hecho), "-frames:v", "1", "-q:v", "2", str(salida))
    else:
        crudo = salida.with_name(salida.stem + ".crudo.jpg")
        dicho = portada_ia.con_flow(con, prompt, refs, horizontal, crudo)
        crudo.replace(salida)
    return dicho if gasto else salida


def sacar_cuadros(video: Path, carpeta: Path, ancho: int, alto: int, fps: int, dura: float,
                  cuadrado: bool = False, repetir: bool = False) -> int:
    """
    Los cuadros del clip, ya recortados al cuadro del video: el director dibuja imágenes, no busca dentro de un MP4
    (seguir un video cuadro a cuadro en Chrome no da siempre el mismo resultado).
    """
    carpeta.mkdir(parents=True, exist_ok=True)
    for viejo in carpeta.glob("f*.jpg"):
        viejo.unlink()
    if cuadrado:
        lado = min(ancho, alto)
        escala = f"scale={lado}:{lado}:force_original_aspect_ratio=decrease,pad={lado}:{lado}:-1:-1:color=black"
    else:
        escala = f"scale={ancho}:{alto}:force_original_aspect_ratio=increase,crop={ancho}:{alto}"
    bucle = ["-stream_loop", "-1"] if repetir else []
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", *bucle, "-i", str(video), "-t", f"{dura:.3f}",
                    "-vf", f"fps={fps},{escala}", "-q:v", "4", str(carpeta / "f%04d.jpg")], check=True)
    return len(list(carpeta.glob("f*.jpg")))


def main() -> None:
    args = sys.argv[1:]
    con = opcion(args, "--con") or ""
    clips = opcion(args, "--clips") or "Veo 3.1 - Lite"
    resolucion = opcion(args, "--resolucion") or ""
    tope = int(opcion(args, "--tope") or 20)
    if not args:
        sys.exit(__doc__)
    raiz = Path(args[0]).resolve()
    plan = json.loads((raiz / "revision" / "plan.json").read_text(encoding="utf-8"))
    carpeta = raiz / "material"
    carpeta.mkdir(exist_ok=True)
    estado = {"hecho": False, "piezas": {}}

    def apuntar():
        guardar(carpeta / "estado.json", estado)

    # Las hojas de los personajes van antes que todo: cada pedido que los nombra las lleva de referencia.
    nombrados = [c for e in plan["escenas"] if e["plano"] in ("imagen", "clip") for c in e.get("personajes") or []]
    if nombrados:
        print("· hojas de los personajes…", flush=True)
        estado["personajes"] = personajes.hacer_hojas(raiz / "personajes", con_personajes(con),
                                                      decir=lambda x: print(x, flush=True))
        apuntar()

    for p in pedidos_de(plan, con, clips, resolucion, raiz):
        escena = plan["escenas"][p["n"]]
        salida = carpeta / (p["id"] + (".mp4" if p["tipo"] == "video" else ".jpg"))
        pieza = {"plano": escena["plano"], "archivo": str(salida.relative_to(raiz)).replace("\\", "/")}
        if salida.exists():
            pieza |= {"estado": "lista", "gasto": "ya estaba, no se volvió a pedir"}
        elif not con and p["tipo"] == "imagen":
            pieza |= {"estado": "fallo", "por": "el mensaje no trae la línea «Imágenes:»: nadie con quien generarla"}
        else:
            print(f"· {p['tipo']} del plano {p['n'] + 1}…", flush=True)
            desde = time.time()
            try:
                if p["tipo"] == "video":
                    primero = raiz / escena["semilla"] if p.get("sigue") and escena.get("semilla") else None
                    if p.get("cuadro"):
                        primero = carpeta / (p["id"] + ".cuadro.jpg")
                        if not primero.exists():
                            primero = imagen_con(p["cuadro"]["con"], p["cuadro"]["prompt"], p["cuadro"]["referencias"],
                                                 p["formato"], primero, carpeta)
                    hecho = meta_video(p, salida, primero) if clips == META else flow_video(p, salida, primero, tope)
                    pieza |= {"estado": "lista", "gasto": hecho}
                else:
                    gasto = imagen_con(con, p["prompt"], p.get("referencias") or [], p["formato"], salida, carpeta, True)
                    pieza |= {"estado": "lista", "gasto": gasto}
                pieza["segundos"] = round(time.time() - desde)
            except Exception as err:  # lo que falle se queda sin material, pero el video sale igual
                pieza |= {"estado": "fallo", "por": str(err)}
        if pieza["estado"] == "lista" and p["tipo"] == "video":
            pieza["cuadros"] = str((carpeta / p["id"]).relative_to(raiz)).replace("\\", "/")
            pieza["n"] = sacar_cuadros(salida, carpeta / p["id"], plan["ancho"], plan["alto"], plan["fps"], escena["dura"])
        estado["piezas"][str(p["n"])] = pieza
        apuntar()
    estado["hecho"] = True
    apuntar()


if __name__ == "__main__":
    main()
