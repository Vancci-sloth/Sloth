"""
Un video Anime entero en un comando, de fondo: de guion.md y momentos.json (lo único que escribe el agente) a
out/<carpeta>.mp4 con su portada y su hoja de cuadros. Sigue el motor común (video-base/MOTOR.md).

    python -B -X utf8 <skill>/scripts/hacer.py --revisa             solo revisa (un segundo) y dice lo que va a pedir
    python -B -X utf8 <skill>/scripts/hacer.py --studio <Voz>       el video, con la voz de AI Studio
    python -B -X utf8 <skill>/scripts/hacer.py --audio <archivo>    el video, con la voz que mandó el usuario
    python -B -X utf8 <skill>/scripts/hacer.py --fotos              un cuadro por momento, sin render: para mirar
    --imagenes <con>    `chatgpt` o el modelo de Flow de la línea `Imágenes:` (sin ella, Flow con Nano Banana 2.1)
    --clips <modelo>    lo de la línea `Clips:` (y --resolucion, --tope): anima los momentos con "anima": true
    --musica            la línea `Música: de fondo`; --pista <audio> para la del usuario

Desde la raíz del proyecto. En orden, y para en el primer ✗ diciendo qué arreglar:
1. Comprueba momentos.json contra guion.md y lanza de fondo el material (material.py): las hojas de los personajes,
   los fondos, un cuadro por momento con sus referencias y los clips pedidos.
2. La voz (voz.py de video-base) y en qué segundo dice cada palabra: cada momento entra en la suya.
3. Escribe revision/plan.json (escenas, cámara, efectos y subtítulos) y lo dibuja el director (kit/anime.js).
4. Junta imagen y voz, pone la portada y la música si se pidió, comprueba y deja revision/hoja.png.
"""
import hashlib
import json
import math
import os
import re
import subprocess
import sys
import time
from difflib import SequenceMatcher
from pathlib import Path

SKILL = Path(__file__).resolve().parents[1]
SKILLS = Path(os.environ["SLOTH_SKILLS"]) if os.environ.get("SLOTH_SKILLS") else SKILL.parent
BASE = SKILLS / "video-base" / "scripts"
sys.path.insert(0, str(BASE))
sys.path.insert(0, str(SKILL / "scripts"))
from momentos import Reloj, anclar, con_imagenes, esperar_portada, guardar, hoja, normal, opcion, palabras_de, parar, pedir_portada  # noqa: E402
import material as mat  # noqa: E402

FPS = 30
TAMANO = {"vertical": (1080, 1920), "horizontal": (1920, 1080)}
IMAGENES = "Nano Banana 2.1"  # sin la línea `Imágenes:`: las imágenes de Flow no gastan créditos
RITMO = 2.6  # palabras por segundo de una voz narrada: para estimar antes de tener la voz
PLANOS = list(mat.PLANOS)
CAMARAS = list(mat.CAMARA_CLIP)
EFECTOS = ["lineas", "impacto", "brillo", "lluvia", "petalos", "nieve"]
CORTES = ["corte", "blanco", "negro"]
# Lo que cuesta un clip de 8 s, de OPCIONES_CLIPS en shared/flow.ts (si cambia allá, cambia aquí).
CREDITOS = {"Veo 3.1 - Lite": 10, "Omni 1.2 Flash": 24}
MIN_MOMENTO = 0.7   # menos no deja ver el cuadro
MAX_QUIETO = 7.0    # una imagen quieta más tiempo aburre aunque la cámara se mueva
MAX_CLIP = 8.0      # lo que dura un clip de Flow
MAX_CLIPS = 4
FINAL = 1.8         # lo que dura la tarjeta de «Continuará»
# Nada de copiar: ni estudios, ni autores, ni series, ni sus personajes (se comprueba en todo lo que va a la IA).
VEDADOS = re.compile(
    r"\b(ghibli|miyazaki|shinkai|kyoto animation|kyoani|ufotable|mappa|toei|studio trigger|toriyama|naruto|"
    r"one piece|dragon ball|goku|demon slayer|kimetsu|jujutsu|attack on titan|shingeki|sailor moon|evangelion|"
    r"pok[eé]mon|pikachu|totoro|spirited away|your name|chainsaw man|spy x family|bleach|death note|"
    r"my hero academia|boku no hero|hunter x hunter|jojo|sword art online|gundam|doraemon|frieren|haikyu+|"
    r"one punch|tokyo ghoul|fullmetal|cowboy bebop|digimon|yu-?gi-?oh|inuyasha|ranma|slam dunk|blue lock|"
    r"solo leveling|in the style of)\b", re.I)


def texto_de(valor) -> str:
    return " ".join(str(valor or "").split())


def leer_guion(md: str) -> tuple[str, str]:
    """El título (`# …`) y lo que se narra, sin encabezados ni indicaciones para la voz (<short pause>, [laughs])."""
    titulo, lineas = "", []
    for l in md.splitlines():
        if l.lstrip().startswith("#"):
            titulo = titulo or l.lstrip("# ").strip()
            continue
        lineas.append(l)
    texto = re.sub(r"<[^>]{1,30}>|\[[^\]]{1,30}\]", " ", "\n".join(lineas))
    return titulo, texto.strip()


def plan_de(datos: dict, guion_md: str, voz_en: tuple[list[float], float] | None = None,
            raiz: Path | None = None) -> tuple[dict, list[str]]:
    """
    Comprueba momentos.json contra el guion y, si está bien, devuelve el plan que dibuja el director. Dice todos los ✗
    de una vez. Sin `voz_en` (en `--revisa`), las duraciones se estiman a 2,6 palabras por segundo; con ella (el segundo
    en que la voz dice la palabra de cada momento y el final de la voz), son las de verdad.
    """
    e = []
    formato = datos.get("formato", "vertical")
    if formato not in TAMANO:
        e.append("formato debe ser vertical u horizontal")
        formato = "vertical"
    titulo_md, texto = leer_guion(guion_md)
    dichas = palabras_de(texto)
    if not dichas:
        e.append("guion.md: escribe lo que dice la voz (y arriba `# El título`)")

    # Personajes y lugares: lo que se genera una vez y se reusa en todas las escenas.
    nombres, lugares = {}, {}
    personajes = datos.get("personajes")
    if not isinstance(personajes, list) or not 1 <= len(personajes) <= 4:
        e.append("personajes: de 1 a 4, cada uno con «nombre» y «es» (cómo se ve, en inglés)")
        personajes = []
    for i, p in enumerate(personajes):
        if not isinstance(p, dict) or not texto_de(p.get("nombre")) or not texto_de(p.get("es")):
            e.append(f"personaje {i + 1}: lleva «nombre» y «es» (en inglés: edad, pelo, ojos, ropa de siempre)")
            continue
        if len(texto_de(p["nombre"])) > 20:
            e.append(f"personaje {i + 1}: «nombre» de 20 letras como mucho")
        if not 40 <= len(texto_de(p["es"])) <= 320:
            e.append(f"personaje «{p['nombre']}»: «es» de 40 a 320 letras: lo que lo hace reconocible en cada escena")
        if normal(p["nombre"]) in nombres:
            e.append(f"personaje «{p['nombre']}» repetido")
        if p.get("ref") and raiz and not (raiz / p["ref"]).is_file():
            e.append(f"personaje «{p['nombre']}»: «ref» ({p['ref']}) no está en la carpeta del video")
        nombres[normal(p["nombre"])] = p["nombre"]
    lista_lugares = datos.get("lugares")
    if not isinstance(lista_lugares, list) or not 1 <= len(lista_lugares) <= 8:
        e.append("lugares: de 1 a 8, cada uno con «nombre» y «es» (el sitio vacío, en inglés)")
        lista_lugares = []
    for i, lu in enumerate(lista_lugares):
        if not isinstance(lu, dict) or not texto_de(lu.get("nombre")) or not texto_de(lu.get("es")):
            e.append(f"lugar {i + 1}: lleva «nombre» y «es» (en inglés, sin personas)")
            continue
        if len(texto_de(lu["es"])) > 320:
            e.append(f"lugar «{lu['nombre']}»: «es» de 320 letras como mucho")
        lugares[normal(lu["nombre"])] = lu["nombre"]

    momentos = datos.get("momentos")
    if not isinstance(momentos, list) or not 3 <= len(momentos) <= 30:
        return {}, e + ["momentos: de 3 a 30, en el orden en que la voz los dice"]
    if not all(isinstance(m, dict) for m in momentos):
        return {}, e + ["cada momento es un objeto"]

    # Nada de otros: ni estudios, ni series, ni sus personajes.
    for donde, valor in ([("título", datos.get("titulo") or titulo_md)]
                         + [(f"personaje «{p.get('nombre')}»", f"{p.get('nombre')} {p.get('es')}") for p in personajes if isinstance(p, dict)]
                         + [(f"lugar «{lu.get('nombre')}»", lu.get("es")) for lu in lista_lugares if isinstance(lu, dict)]
                         + [(f"momento {i + 1}", m.get("pide")) for i, m in enumerate(momentos)]):
        hallado = VEDADOS.search(str(valor or ""))
        if hallado:
            e.append(f"{donde}: «{hallado.group(0)}» es de un anime que existe o pide copiar un estilo; todo va original")

    indices = []
    if dichas:
        indices, fallos = anclar(momentos, dichas, "el guion")
        e.extend(fallos)
        if indices and indices[0] not in (0, -1):
            e.append("momento 1: su «palabra» es la primera del guion (el video arranca en su cuadro, sin presentación)")

    # Los segundos: los de la voz, o estimados.
    if voz_en:
        inicios, fin = list(voz_en[0]), voz_en[1]
        estimado = ""
    else:
        inicios = [max(0, i) / RITMO for i in indices] if indices and -1 not in indices else []
        fin = len(dichas) / RITMO + 0.4
        estimado = " (estimado a 2,6 palabras por segundo)"
    if inicios:
        inicios = [round(round(t * FPS) / FPS, 4) for t in inicios]
        inicios[0] = 0.0
    final = texto_de(datos.get("final"))
    if len(final) > 24:
        e.append("final: la tarjeta del cierre («Continuará…»), 24 letras como mucho")

    escenas, lugar, animados, usados_p, usados_l = [], None, 0, set(), set()
    for i, m in enumerate(momentos):
        donde = f"momento {i + 1}"
        pide = texto_de(m.get("pide"))
        if not pide:
            e.append(f"{donde}: falta «pide» (en inglés, qué pasa en el cuadro, con los nombres de quienes salen)")
        elif len(pide) > 260:
            e.append(f"{donde}: «pide» de 260 letras como mucho (una escena, no tres)")
        if m.get("en"):
            if normal(m["en"]) not in lugares:
                e.append(f"{donde}: «en» ({m['en']}) no está en «lugares»")
            else:
                lugar = normal(m["en"])
        elif i == 0:
            e.append(f"{donde}: dile «en» qué lugar empieza")
        if lugar:
            usados_l.add(lugar)
        salen = m.get("salen", [])
        if not isinstance(salen, list) or len(salen) > 3:
            e.append(f"{donde}: «salen», de 0 a 3 nombres de «personajes» (más no salen iguales)")
            salen = []
        for s in salen:
            if normal(s) not in nombres:
                e.append(f"{donde}: «{s}» no está en «personajes»")
            else:
                usados_p.add(normal(s))
                if normal(s) not in normal(pide) and nombres[normal(s)].lower() not in pide.lower():
                    e.append(f"{donde}: «pide» no nombra a {s}: di qué hace (así sabe la IA cuál es cuál)")
        plano = m.get("plano", "medio")
        if plano not in PLANOS:
            e.append(f"{donde}: plano debe ser uno de {', '.join(PLANOS)}")
            plano = "medio"
        camara = m.get("camara")
        if camara is not None and camara not in CAMARAS:
            e.append(f"{donde}: camara debe ser una de {', '.join(CAMARAS)}")
            camara = None
        efecto = m.get("efecto")
        if efecto is not None and efecto not in EFECTOS:
            e.append(f"{donde}: efecto debe ser uno de {', '.join(EFECTOS)}")
            efecto = None
        corte = m.get("corte", "corte")
        if corte not in CORTES:
            e.append(f"{donde}: corte debe ser uno de {', '.join(CORTES)}")
            corte = "corte"
        anima = m.get("anima", False)
        if anima not in (True, False):
            e.append(f"{donde}: «anima» es true o false")
            anima = False
        animados += bool(anima)

        dura = 0.0
        if inicios:
            desde = inicios[i]
            hasta = inicios[i + 1] if i + 1 < len(inicios) else max(fin, desde + MIN_MOMENTO)
            dura = round(hasta - desde, 4)
            if dura < MIN_MOMENTO:
                e.append(f"{donde}: dura {dura:.1f} s{estimado}; junta este momento con el anterior")
            tope = MAX_CLIP if anima else MAX_QUIETO
            if dura > tope:
                e.append(f"{donde}: dura {dura:.1f} s{estimado}, más de {tope:g} s en un solo cuadro: pártelo en dos "
                         "momentos (otra «palabra» más adelante)" + ("" if anima else " o anímalo"))
        else:
            desde = 0.0
        # La cámara la pone el director si el momento no la pide: un plano general recorre el lugar, uno medio se
        # acerca despacio y uno cerca casi no se mueve; un clip ya trae su movimiento.
        if not camara:
            camara = ("quieta" if anima else
                      ["izquierda", "derecha", "sube"][i % 3] if plano == "general" else
                      "quieta" if plano == "cerca" and i % 2 else "acerca")
        escenas.append({"n": i, "desde": round(desde, 4), "dura": dura, "plano": plano, "camara": camara,
                        "efecto": efecto, "corte": "corte" if i == 0 else corte, "anima": bool(anima),
                        "semilla": int(hashlib.sha1(pide.encode()).hexdigest()[:6], 16)})

    if animados > MAX_CLIPS:
        e.append(f"«anima» en {animados} momentos: {MAX_CLIPS} como mucho (cada clip gasta créditos); deja los de más acción")
    for clave, nombre in nombres.items():
        if clave not in usados_p:
            e.append(f"personaje «{nombre}» no sale en ningún momento: quítalo o ponlo en «salen»")
    for clave, nombre in lugares.items():
        if clave not in usados_l:
            e.append(f"lugar «{nombre}» no sale en ningún momento: quítalo")

    titulo = texto_de(datos.get("titulo")) or titulo_md
    if not titulo:
        e.append("falta el título: `# Título` arriba de guion.md (va en la portada)")
    elif len(titulo) > 34 or len(titulo.split()) > 6:
        e.append("título: de 2 a 5 palabras, 34 letras como mucho (va enorme en la portada)")
    total = (fin + (FINAL if final else 0)) if inicios else 0
    if inicios and not 10 <= total <= 150:
        e.append(f"el video dura {total:.1f} s{estimado}: entre 10 y 150 s")

    ancho, alto = TAMANO[formato]
    # La portada: el primer primer plano (la cara del conflicto), o el primer momento.
    portada = next((s["n"] for s in escenas if s["plano"] == "cerca"), 0)
    plan = {"ancho": ancho, "alto": alto, "fps": FPS, "formato": formato, "duracion": round(total, 4),
            "titulo": titulo, "final": {"texto": final, "desde": round(fin, 4)} if final else None,
            "portada": portada, "escenas": escenas, "subtitulos": []}
    return plan, e


def subtitulos(texto: str, dichos: list[dict], hasta: float, mostrar: bool = True) -> list[dict]:
    """
    Los subtítulos, con las palabras del guion (bien escritas, con sus acentos) en los segundos en que la voz las dice:
    se emparejan con la transcripción y las que no casan (una cifra, un nombre raro) toman el tiempo de sus vecinas.
    En trozos de hasta seis palabras, cortados en la puntuación.
    """
    if not mostrar:
        return []
    fichas = [t for t in texto.split() if normal(t)]
    propias = [normal(t) for t in fichas]
    oidas = [normal(d["w"]) for d in dichos]
    tiempos: list[tuple[float, float] | None] = [None] * len(fichas)
    for a, b, n in SequenceMatcher(None, propias, oidas, autojunk=False).get_matching_blocks():
        for k in range(n):
            tiempos[a + k] = (dichos[b + k]["s"], dichos[b + k]["e"])
    conocidos = [k for k, t in enumerate(tiempos) if t]
    if not conocidos:
        return []
    for k in range(len(fichas)):
        if tiempos[k]:
            continue
        antes = max((c for c in conocidos if c < k), default=None)
        despues = min((c for c in conocidos if c > k), default=None)
        s = tiempos[antes][1] if antes is not None else 0.0
        f = tiempos[despues][0] if despues is not None else hasta
        pasos = (despues if despues is not None else len(fichas)) - (antes if antes is not None else -1)
        lugar = k - (antes if antes is not None else -1)
        a = s + (f - s) * (lugar - 1) / pasos
        tiempos[k] = (round(a, 3), round(s + (f - s) * lugar / pasos, 3))
    trozos, actual = [], []
    for k, ficha in enumerate(fichas):
        actual.append({"w": ficha, "s": tiempos[k][0], "e": tiempos[k][1]})
        largo = sum(len(x["w"]) + 1 for x in actual)
        if re.search(r"[.,;:!?…][»”\"')\]]*$", ficha) or len(actual) >= 6 or largo >= 30:
            trozos.append(actual)
            actual = []
    if actual:
        trozos.append(actual)
    salida = []
    for i, t in enumerate(trozos):
        desde = t[0]["s"]
        fin = t[-1]["e"]
        siguiente = trozos[i + 1][0]["s"] if i + 1 < len(trozos) else hasta
        if siguiente - fin < 0.5:
            fin = siguiente
        salida.append({"desde": round(desde, 3), "hasta": round(min(fin, hasta), 3),
                       "palabras": [{"w": x["w"], "s": round(x["s"], 3)} for x in t]})
    return salida


def cuenta(datos: dict, con: str, clips: str, resolucion: str, raiz: Path) -> str:
    """Lo que este video va a pedir y lo que cuesta, para decirlo antes de gastarlo."""
    t = mat.pedidos_de(datos, con, clips, resolucion, raiz)
    nuevas = [p for p in t["hojas"] + t["lugares"] + t["cuadros"]
              if not p.get("suya") and not (p["salida"].is_file() and (p["clave"].startswith("cuadro:") or (
                  p["salida"].with_suffix(".json").is_file()
                  and json.loads(p["salida"].with_suffix(".json").read_text(encoding="utf-8")).get("id") == p["id"])))]
    quien = "ChatGPT, una de la cuota de su plan cada una" if con == "chatgpt" else f"Flow, {con}, sin créditos"
    partes = [f"{len(nuevas)} imagen(es) nuevas de {len(t['hojas']) + len(t['lugares']) + len(t['cuadros'])} "
              f"({len(t['hojas'])} hojas, {len(t['lugares'])} fondos, {len(t['cuadros'])} cuadros) con {quien}"]
    clips_nuevos = [p for p in t["clips"] if not p["salida"].is_file()]
    if clips_nuevos and clips == mat.META:
        partes.append(f"{len(clips_nuevos)} clip(s) con Meta Muse: del uso de la semana de sus cuentas, cerca del 9 % cada uno")
    elif clips_nuevos:
        cada = CREDITOS.get(clips, 0 if "Vids" in clips else 20)
        partes.append(f"{len(clips_nuevos)} clip(s) con {clips}: {cada} créditos cada uno, {cada * len(clips_nuevos)} en total")
    if any(m.get("anima") for m in datos.get("momentos", [])) and not clips:
        partes.append("ningún clip: «anima» sin la línea «Clips:» se queda en imagen con su cámara")
    return "va a pedir " + "; ".join(partes)


def correr(*comando, **kw):
    r = subprocess.run([str(c) for c in comando], **kw)
    if r.returncode:
        sys.exit(f"✗ falló: {' '.join(str(c) for c in comando[:3])}…")
    return r


def sacar_cuadros(video: Path, carpeta: Path, ancho: int, alto: int, dura: float) -> int:
    """
    Los cuadros de un clip, ya al tamaño del video, en `<carpeta>/f0001.jpg…`: el director dibuja imágenes, no busca
    dentro de un MP4. Si el clip es más corto que su momento, el director se queda en el último.
    """
    marca = carpeta / "hecho.json"
    sena = {"video": video.name, "dura": dura, "tam": [ancho, alto]}
    if marca.is_file() and json.loads(marca.read_text(encoding="utf-8")) == sena:
        return len(list(carpeta.glob("f*.jpg")))
    carpeta.mkdir(parents=True, exist_ok=True)
    for viejo in carpeta.glob("f*.jpg"):
        viejo.unlink()
    correr("ffmpeg", "-nostdin", "-v", "error", "-y", "-i", video, "-t", f"{dura:.3f}", "-an", "-vf",
           f"fps={FPS},scale={ancho}:{alto}:force_original_aspect_ratio=increase,crop={ancho}:{alto}",
           "-q:v", "3", carpeta / "f%04d.jpg")
    guardar(marca, sena)
    return len(list(carpeta.glob("f*.jpg")))


def huella(plan: dict, raiz: Path) -> str:
    """Lo que cambia el dibujo: el plan, el kit y las imágenes. Si no cambió, el render de antes sirve."""
    h = hashlib.sha256(json.dumps(plan, sort_keys=True, ensure_ascii=False).encode())
    for archivo in sorted((SKILL / "kit").rglob("*")):
        if archivo.is_file():
            h.update(archivo.name.encode())
            h.update(archivo.read_bytes())
    return h.hexdigest()


def main() -> None:
    args = sys.argv[1:]
    imagenes = opcion(args, "--imagenes")
    clips = opcion(args, "--clips") or ""
    resolucion = opcion(args, "--resolucion") or ""
    tope = opcion(args, "--tope") or ""
    pista = opcion(args, "--pista")
    musica = "--musica" in args or bool(pista)
    revisa = "--revisa" in args
    fotos = "--fotos" in args
    raiz = Path.cwd().resolve()

    archivo = raiz / "momentos.json"
    if not archivo.is_file():
        sys.exit("✗ falta momentos.json en la carpeta del video")
    try:
        datos = json.loads(archivo.read_text(encoding="utf-8"))
    except ValueError as err:
        sys.exit(f"✗ momentos.json no es JSON válido: {err}")
    guion_md = (raiz / "guion.md").read_text(encoding="utf-8") if (raiz / "guion.md").is_file() else ""
    plan, errores = plan_de(datos, guion_md, raiz=raiz)
    parar(errores)
    con = con_imagenes(raiz, imagenes) or IMAGENES
    if revisa:
        print(f"✓ {len(plan['escenas'])} momentos, unos {plan['duracion']:.0f} s (estimado), "
              f"{plan['ancho']}×{plan['alto']}, «{plan['titulo']}»")
        print("  " + cuenta(datos, con, clips, resolucion, raiz))
        return

    reloj = Reloj(raiz)
    desde = time.time()
    vertical = plan["alto"] > plan["ancho"]

    # ── 1. El material, de fondo desde ya: mientras llega se hace la voz ───────────────────────────────────────────
    reloj.paso("material: " + cuenta(datos, con, clips, resolucion, raiz))
    (raiz / "material").mkdir(exist_ok=True)
    orden = [sys.executable, "-B", "-X", "utf8", str(SKILL / "scripts" / "material.py"), str(raiz), "--con", con]
    if clips:
        orden += ["--clips", clips]
    if resolucion:
        orden += ["--resolucion", resolucion]
    if tope:
        orden += ["--tope", tope]
    registro = open(raiz / "material" / "material.log", "w", encoding="utf-8")
    hilo = subprocess.Popen(orden, cwd=raiz, stdin=subprocess.DEVNULL, stdout=registro, stderr=subprocess.STDOUT)

    # ── 2. La voz y sus palabras ──────────────────────────────────────────────────────────────────────────────────
    from voz import conseguir as conseguir_voz, palabras as palabras_de_la_voz
    conseguir_voz(raiz, args, guion_md, reloj)
    dichos = palabras_de_la_voz(raiz, reloj)
    indices, fallos = anclar(datos["momentos"], [normal(p["w"]) for p in dichos], "la voz")
    parar(fallos)
    plan, errores = plan_de(datos, guion_md, ([dichos[k]["s"] for k in indices], dichos[-1]["e"] + 0.5), raiz)
    parar(errores)
    _, texto = leer_guion(guion_md)
    plan["subtitulos"] = subtitulos(texto, dichos, plan["final"]["desde"] if plan["final"] else plan["duracion"],
                                    datos.get("subtitulos", True) is not False)

    # ── 3. Esperar el material y engancharlo al plan ──────────────────────────────────────────────────────────────
    reloj.paso("esperando el material (las imágenes salen de dos en dos)")
    hilo.wait()
    registro.close()
    try:
        piezas = json.loads((raiz / "material" / "estado.json").read_text(encoding="utf-8")).get("piezas", {})
    except (OSError, ValueError):
        piezas = {}
    tandas = mat.pedidos_de(datos, con, clips, resolucion, raiz)
    malas = [f"{p['clave']}: {piezas.get(p['clave'], {}).get('por', 'no salió (mira material/material.log)')}"
             for p in tandas["hojas"] + tandas["lugares"] + tandas["cuadros"]
             if piezas.get(p["clave"], {}).get("estado") != "lista" or not p["salida"].is_file()]
    if malas:
        parar(malas + ["(las imágenes no gastan créditos: arregla lo que dice y corre hacer.py otra vez; lo que ya "
                       "salió no se vuelve a pedir)"], "el material")
    gastos = [f"{k}: {v.get('gasto')}" for k, v in piezas.items() if v.get("gasto") and "ya estaba" not in v["gasto"]]
    if gastos:
        print("  " + "\n  ".join(gastos), flush=True)
    for c in tandas["cuadros"]:
        plan["escenas"][c["n"]]["imagen"] = str(c["salida"].relative_to(raiz)).replace("\\", "/")
    for v in tandas["clips"]:
        escena = plan["escenas"][v["n"]]
        if piezas.get(v["clave"], {}).get("estado") == "lista" and v["salida"].is_file():
            carpeta = raiz / "material" / f"clip-{v['n'] + 1:02d}"
            escena["cuadros"] = str(carpeta.relative_to(raiz)).replace("\\", "/")
            escena["n_cuadros"] = sacar_cuadros(v["salida"], carpeta, plan["ancho"], plan["alto"], min(escena["dura"], MAX_CLIP))
        else:
            escena["anima"] = False
            escena["camara"] = "acerca"
            print(f"  ✗ clip del momento {v['n'] + 1}: {piezas.get(v['clave'], {}).get('por', 'no salió')}; va su "
                  "cuadro con su cámara", flush=True)
    guardar(raiz / "revision" / "plan.json", plan)

    if fotos:
        tiempos = ",".join(f"{s['desde'] + s['dura'] * 0.85:.2f}" for s in plan["escenas"])
        correr("node", SKILL / "scripts" / "render.mjs", raiz, "--fotos", tiempos)
        print("Mira revision/fotos/: un cuadro por momento.")
        return

    # La portada con IA, de fondo mientras se dibuja: con el cuadro de su momento y la hoja de quien sale.
    escena_portada = plan["escenas"][plan["portada"]]
    refs = [raiz / escena_portada["imagen"]] + [h["salida"] for h in tandas["hojas"][:1]]
    proceso = pedir_portada(
        raiz, con, plan["titulo"],
        "original 2D anime key visual, clean line art, cel shading, big expressive eyes, hand-painted background, "
        "the same characters and art style as the reference images",
        texto_de(datos["momentos"][plan["portada"]].get("pide")), refs, horizontal=not vertical)

    # ── 4. Los cuadros ────────────────────────────────────────────────────────────────────────────────────────────
    imagen = raiz / "revision" / "_imagen.mp4"
    marca_render = raiz / "revision" / "huella.json"
    actual = huella(plan, raiz)
    hecho = json.loads(marca_render.read_text(encoding="utf-8")).get("huella") if marca_render.is_file() else None
    if not imagen.is_file() or hecho != actual:
        reloj.paso(f"render de {plan['duracion']:.1f} s a {plan['fps']} fps")
        correr("node", SKILL / "scripts" / "render.mjs", raiz, "--salida", "revision/_imagen.mp4")
        guardar(marca_render, {"huella": actual})
    else:
        reloj.paso("los cuadros de antes sirven: ni el plan ni el kit cambiaron")

    # ── 5. La voz masterizada, imagen y sonido ────────────────────────────────────────────────────────────────────
    voz_wav = raiz / "fuentes" / "voz" / "original.wav"
    mezcla = raiz / "fuentes" / "audio" / "mezcla.wav"
    sena = {"dur": plan["duracion"], "voz": hashlib.sha1(voz_wav.read_bytes()).hexdigest()[:16]}
    apunte = raiz / "fuentes" / "audio" / "mezcla.json"
    if not mezcla.is_file() or not apunte.is_file() or json.loads(apunte.read_text(encoding="utf-8")) != sena:
        reloj.paso("voz masterizada")
        crudo = raiz / "fuentes" / "audio" / "crudo.wav"
        crudo.parent.mkdir(parents=True, exist_ok=True)
        correr("ffmpeg", "-nostdin", "-v", "error", "-y", "-i", voz_wav, "-af",
               f"apad,atrim=0:{plan['duracion']:.3f}", "-ar", "48000", "-ac", "2", crudo)
        correr("node", BASE / "masterizar.mjs", crudo, mezcla)
        guardar(apunte, sena)
    reloj.paso("imagen y sonido")
    salida = raiz / "out" / f"{raiz.name}.mp4"
    salida.parent.mkdir(parents=True, exist_ok=True)
    correr("ffmpeg", "-nostdin", "-v", "error", "-y", "-i", imagen, "-i", mezcla, "-map", "0:v:0", "-map", "1:a:0",
           "-c:v", "copy", "-af", "apad", "-c:a", "aac", "-b:a", "192k", "-t", f"{plan['duracion']:.4f}",
           "-movflags", "+faststart", salida)

    # ── 6. La portada y la música ─────────────────────────────────────────────────────────────────────────────────
    reloj.paso("portada")
    portada = raiz / "portada.png"
    ia = esperar_portada(raiz, proceso, desde, "la del propio video (su primer plano y el título)")
    if ia:
        portada.write_bytes(ia.read_bytes())
    else:
        correr("node", SKILL / "scripts" / "render.mjs", raiz, "--portada", "revision/portada-estilo.png")
        tam = "1080:1920" if vertical else "1280:720"
        correr("ffmpeg", "-nostdin", "-v", "error", "-y", "-i", raiz / "revision" / "portada-estilo.png",
               "-vf", f"scale={tam}", portada)
    if vertical:
        correr("node", BASE / "portada.mjs", salida, portada)
    if musica:
        reloj.paso("música de fondo bajo la voz")
        import musica as m
        m.poner(salida, Path(pista).resolve() if pista else None, 10)

    reloj.paso("comprobar y hoja")
    cuadros = math.floor(plan["duracion"] * plan["fps"] + 0.5) + (1 if vertical else 0)
    correr("node", BASE / "comprobar.mjs", salida, "--duracion", f"{cuadros / plan['fps']:.6f}",
           "--fps", str(plan["fps"]), "--tamano", f"{plan['ancho']}x{plan['alto']}")
    hoja(salida, raiz / "revision" / "hoja.png", cada=max(1.5, plan["duracion"] / 36))
    reloj.listo(salida, [raiz / "revision" / "hoja.png", portada])


if __name__ == "__main__":
    main()
