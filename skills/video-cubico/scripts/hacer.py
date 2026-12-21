"""
Un video Cúbico entero en un comando, de fondo: de guion.md y momentos.json (lo único que escribe el agente) a
out/<carpeta>.mp4 con su portada y su hoja de cuadros. Sigue el motor común (video-base/MOTOR.md).

    python -B -X utf8 <skill>/scripts/hacer.py --revisa                      solo revisa momentos.json (un segundo)
    python -B -X utf8 <skill>/scripts/hacer.py --studio <Voz>                la voz de AI Studio (la línea `Voz:`)
    python -B -X utf8 <skill>/scripts/hacer.py --audio <archivo>             la que grabó el usuario (m4a, mp3, un video…)
    python -B -X utf8 <skill>/scripts/hacer.py                               otra vez, con la voz que ya hay
    --dura           cuánto dura el guion leído (unas 2,8 palabras por segundo), antes de pedir la voz
    --imagenes <con> la portada con IA: `chatgpt` o el modelo de Flow de la línea `Imágenes:` (se recuerda en el proyecto)

Desde la raíz del proyecto (la carpeta de `Carpeta:`). En orden, y para en el primer ✗ diciendo qué arreglar:
1. Comprueba momentos.json contra guion.md (cada palabra, lugar, personaje, acción, obra y modelo) antes de pagar la voz.
2. Arma el proyecto la primera vez (la plantilla de Remotion y el node_modules que comparte con el explicativo) y trae
   los modelos de la biblioteca que pide (`modelos.py usar`).
3. La voz (solo si el guion cambió) y sus palabras con su segundo (el transcriptor de Sloth).
4. Ancla cada momento a la palabra que dijo la voz y escribe src/datos/plan.json, lo que dibuja la plantilla.
5. Pone los sonidos del estilo (sintetizados aquí: bloques, puf, pasos, vuelos) bajo la voz y masteriza (−14 LUFS).
6. Renderiza (render.cjs de video-base, con la tarjeta de video), lo comprueba, deja revision/hoja.png y pone la portada:
   la de IA si el usuario eligió con qué en «Imágenes»; si no, o si falla, un cuadro del video con su título.
"""

import difflib
import hashlib
import json
import math
import os
import random
import re
import shutil
import struct
import subprocess
import sys
import time
import wave
from pathlib import Path

SKILL = Path(__file__).resolve().parent.parent
SKILLS = Path(os.environ["SLOTH_SKILLS"]) if os.environ.get("SLOTH_SKILLS") else SKILL.parent
BASE = SKILLS / "video-base" / "scripts"
sys.path.insert(0, str(BASE))
from momentos import Reloj, anclar, con_imagenes, esperar_portada, guardar, hoja, leer, normal, opcion, palabras_de, parar, pedir_portada  # noqa: E402

RAIZ = Path.cwd()
PLANTILLA = SKILL / "plantilla"
# El package.json, su lock y la configuración son los del explicativo: los dos estilos comparten un solo node_modules.
EXPLICATIVO = SKILLS / "video-explicativo" / "plantilla"
BIBLIOTECA = SKILLS / "modelos-3d"
FPS = 30
POR_SEGUNDO = 2.8
# Cuántos cuadros dura cada cosa: los mismos para la imagen (plan.json → la plantilla) y para los sonidos.
RITMO = {"construye": 36, "camina": 45, "aparece": 11, "vuelo": 30, "accion": 54}

LUGARES = {"pueblo": "pueblo", "aldea": "pueblo", "lago": "lago", "playa": "playa", "monte": "monte", "montana": "monte",
           "bosque": "bosque", "campo": "campo", "granja": "campo", "todo": "todo"}
HACE = {"camina": "entra caminando desde un lado", "saluda": "agita el brazo", "salta": "salta en su sitio",
        "senala": "señala al frente", "celebra": "brinca con los brazos arriba", "piensa": "se rasca la cabeza",
        "habla": "mueve la cabeza y los brazos al hablar"}
OBRAS = {"casa": "una casa de tablas con techo a dos aguas", "torre": "una torre de piedra con almenas",
         "muro": "un muro de piedra", "puente": "un puente de tablas en arco", "fogata": "una fogata con su fuego",
         "huerto": "surcos de tierra con brotes", "arbol": "un árbol de bloques"}
HUECOS = {"personaje": 3, "modelo": 3, "obra": 2}

PALETAS = {
    "pradera": {"cielo": "#8fd0f5", "bruma": "#cfe9f7", "pasto": "#6cc04a", "tierra": "#9a6b45", "piedra": "#8e939c",
                "arena": "#ead79a", "nieve": "#f4f7fb", "agua": "#3f9fe0", "madera": "#8a5a34", "hojas": "#3f9a3a",
                "tablas": "#c48a52", "teja": "#c8553d", "acento": "#ffd23f", "texto": "#ffffff"},
    "atardecer": {"cielo": "#f6a96b", "bruma": "#f9d3a8", "pasto": "#8fb04a", "tierra": "#8a5a3e", "piedra": "#9a8c8c",
                  "arena": "#f0c98a", "nieve": "#fde9da", "agua": "#5a8fc8", "madera": "#7a4a2e", "hojas": "#5c8a36",
                  "tablas": "#c9875a", "teja": "#a8443a", "acento": "#ffe66b", "texto": "#ffffff"},
    "otono": {"cielo": "#a9cbe0", "bruma": "#e3dccb", "pasto": "#b59a3e", "tierra": "#7c5236", "piedra": "#8b8580",
              "arena": "#dcc28e", "nieve": "#f2efe8", "agua": "#4a86b0", "madera": "#6b4228", "hojas": "#d0662e",
              "tablas": "#b47a48", "teja": "#7d3b2f", "acento": "#ff9f1c", "texto": "#ffffff"},
    "invierno": {"cielo": "#b9d7ee", "bruma": "#e8f1f8", "pasto": "#e9f0f6", "tierra": "#8a7a6e", "piedra": "#8d97a3",
                 "arena": "#d9d2c2", "nieve": "#ffffff", "agua": "#5c9bd1", "madera": "#6e4a33", "hojas": "#2f6b52",
                 "tablas": "#a8784e", "teja": "#3f5f8a", "acento": "#ff5a5f", "texto": "#ffffff"},
    "noche": {"cielo": "#1e2a52", "bruma": "#2c3a66", "pasto": "#3f7a4a", "tierra": "#5e4535", "piedra": "#5d6273",
              "arena": "#a8977a", "nieve": "#cfd8e8", "agua": "#284f8f", "madera": "#5a3c28", "hojas": "#2c5e3c",
              "tablas": "#8a6440", "teja": "#7a3448", "acento": "#ffd166", "texto": "#ffffff"},
}
COLORES_PERSONAJE = [("#f2c29b", "#e8553e", "#3b2416", "#3a4a7a"), ("#c98a5e", "#3d7be0", "#1c1c1c", "#4a3a2a"),
                     ("#e9b48a", "#3fae6a", "#c8742c", "#2e3a4e"), ("#8d5a3c", "#9b5de5", "#20140e", "#3c3c46")]
HEX = re.compile(r"#[0-9a-fA-F]{6}")


def texto_del_guion(hace_falta: bool = True) -> str:
    archivo = RAIZ / "guion.md"
    if not archivo.exists():
        if hace_falta:
            sys.exit(f"✗ Falta guion.md en {RAIZ}.")
        return ""
    lineas = [l for l in archivo.read_text(encoding="utf-8").splitlines() if l.strip()]
    return " ".join(l for l in lineas if not l.startswith("#"))


def titulo(m: dict) -> str:
    if (m.get("titulo") or "").strip():
        return m["titulo"].strip()
    if (RAIZ / "guion.md").exists():
        for l in (RAIZ / "guion.md").read_text(encoding="utf-8").splitlines():
            if l.startswith("# "):
                return l[2:].strip()
    return RAIZ.name


def lugar_de(n) -> str | None:
    return LUGARES.get(normal(str(n or "")))


def modelo_de(mo: dict) -> tuple[str | None, dict]:
    """El id del modelo de un momento y sus props: `"modelo": "cofre"` o `{"id": "cofre", "props": {…}}`."""
    m = mo.get("modelo")
    if isinstance(m, dict):
        return (str(m.get("id") or "") or None), dict(m.get("props") or {})
    return (str(m) if m else None), {}


def ficha_de(id_: str) -> dict | None:
    for carpeta in (BIBLIOTECA / "modelos", BIBLIOTECA / "plantilla"):
        f = carpeta / id_ / "modelo.json"
        if f.exists():
            return json.loads(f.read_text(encoding="utf-8"))
    return None


_comunidad: set[str] | None = None


def en_la_comunidad(id_: str) -> bool:
    """Los de la comunidad no están en la carpeta: `modelos.py lista` los pide a Sloth."""
    global _comunidad
    if _comunidad is None:
        r = subprocess.run([sys.executable, "-B", "-X", "utf8", str(BIBLIOTECA / "scripts" / "modelos.py"), "lista"],
                           capture_output=True, text=True, encoding="utf-8")
        _comunidad = {l.split(" ", 1)[0] for l in r.stdout.splitlines() if l.strip()}
    return id_ in _comunidad


def paleta(m: dict) -> dict:
    p = m.get("paleta")
    base = dict(PALETAS["pradera"])
    if isinstance(p, str):
        base = dict(PALETAS.get(normal(p), base))
    elif isinstance(p, dict):
        base = dict(PALETAS.get(normal(str(p.get("base", ""))), base))
        base.update({k: v for k, v in p.items() if k in base})
    return base


def personajes(m: dict) -> list[dict]:
    lista = []
    for i, p in enumerate(m.get("personajes") or []):
        piel, ropa, pelo, pantalon = COLORES_PERSONAJE[i % len(COLORES_PERSONAJE)]
        lista.append({"id": str(p.get("id")), "nombre": p.get("nombre") or p.get("id"), "piel": p.get("piel") or piel,
                      "ropa": p.get("ropa") or ropa, "pelo": p.get("pelo") or pelo, "pantalon": p.get("pantalon") or pantalon})
    return lista


def comprobar(m: dict, dichas: list[str], donde: str) -> tuple[list[int], list[str]]:
    """Todo lo que falla de una vez: cada ✗ suelto le cuesta al agente una vuelta."""
    errores = []
    if m.get("formato", "vertical") not in ("vertical", "horizontal"):
        errores.append("`formato` es «vertical» o «horizontal» (la línea `Formato:` del mensaje)")
    p = m.get("paleta")
    if isinstance(p, str) and normal(p) not in PALETAS:
        errores.append(f"no hay paleta «{p}»: son {', '.join(PALETAS)} (o un objeto con los colores que cambian)")
    elif isinstance(p, dict):
        for k, v in p.items():
            if k == "base":
                if normal(str(v)) not in PALETAS:
                    errores.append(f"paleta: no hay base «{v}»; son {', '.join(PALETAS)}")
            elif k not in PALETAS["pradera"]:
                errores.append(f"paleta: «{k}» no es un color del mundo; son {', '.join(PALETAS['pradera'])}")
            elif not HEX.fullmatch(str(v)):
                errores.append(f"paleta: «{k}» va como #rrggbb")
    ids = set()
    for i, pj in enumerate(m.get("personajes") or []):
        pid = str(pj.get("id") or "")
        if not re.fullmatch(r"[a-z0-9-]+", pid):
            errores.append(f"personaje {i + 1}: su `id` va en minúsculas y sin espacios («lu», «don-beto»)")
        ids.add(pid)
        for k in ("piel", "ropa", "pelo", "pantalon"):
            if pj.get(k) and not HEX.fullmatch(str(pj[k])):
                errores.append(f"personaje «{pid}»: `{k}` va como #rrggbb")
    if len(ids) > 4:
        errores.append("cuatro personajes como mucho: más no caben en un lugar ni se distinguen")
    ms = m.get("momentos")
    if not isinstance(ms, list) or not ms:
        return [], errores + ["no hay `momentos`"]
    indices, malos = anclar(ms, dichas, donde)
    errores += malos
    if indices and indices[0] > 2:
        errores.append(f"momento 1 («{ms[0].get('palabra')}»): el primer momento es el primer cuadro, así que su palabra va "
                       "en las tres primeras del guion")
    en, ocupado, donde_esta = None, {}, {}
    for k, mo in enumerate(ms):
        que = f"momento {k + 1} («{mo.get('palabra', '')}»)"
        if mo.get("en") is not None:
            en = lugar_de(mo["en"])
            if not en:
                errores.append(f"{que}: no hay lugar «{mo['en']}»; son {', '.join(sorted(set(LUGARES.values())))}")
        elif k == 0:
            errores.append(f"{que}: el primer momento dice `en` (el lugar del mundo donde pasa)")
        if en == "todo" and any(mo.get(c) for c in ("quien", "construye", "modelo")):
            errores.append(f"{que}: en «todo» la cámara ve el mundo entero desde lejos: lo que entra va en un lugar")
        if mo.get("camara") not in (None, "cerca", "lejos"):
            errores.append(f"{que}: `camara` es «cerca» o «lejos» (sin ella, el encuadre lo pone el director)")
        quien = mo.get("quien")
        if quien is not None:
            if str(quien) not in ids:
                errores.append(f"{que}: no hay personaje «{quien}» en `personajes`" + (f" (son {', '.join(sorted(ids))})" if ids else ""))
            elif en and en != "todo" and donde_esta.get(quien) != en:
                donde_esta[quien] = en
                ocupado[(en, "personaje")] = ocupado.get((en, "personaje"), 0) + 1
        hace = mo.get("hace")
        if hace is not None:
            if normal(str(hace)) not in HACE:
                errores.append(f"{que}: no hay acción «{hace}»; son {', '.join(HACE)}")
            elif quien is None:
                errores.append(f"{que}: `hace` es de un personaje: dile quién con `quien`")
        o = mo.get("construye")
        if o is not None:
            if normal(str(o)) not in OBRAS:
                errores.append(f"{que}: no hay obra «{o}»; son {', '.join(OBRAS)}")
            ocupado[(en, "obra")] = ocupado.get((en, "obra"), 0) + 1
        id_, props = modelo_de(mo)
        if mo.get("modelo") is not None:
            if not id_ or not re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", id_):
                errores.append(f"{que}: `modelo` es el id de un modelo de la biblioteca («caja-fuerte»)")
            elif not ficha_de(id_) and not (RAIZ / "src" / "modelos" / f"{id_}.tsx").exists() and not en_la_comunidad(id_):
                errores.append(f"{que}: el modelo «{id_}» no está en la biblioteca: búscalo con `modelos.py buscar` o hazlo "
                               "en src/modelos/{id}.tsx y guárdalo (SKILL.md, «Los modelos»)".replace("{id}", id_))
            ocupado[(en, "modelo")] = ocupado.get((en, "modelo"), 0) + 1
            a = mo.get("anima")
            if a is not None:
                f = ficha_de(id_) or {}
                hay = [re.sub(r"^anima «(.+)»$", r"\1", h) for h in f.get("hace", []) if str(h).startswith("anima «")]
                if str(a) not in hay:
                    errores.append(f"{que}: «{id_}» no trae la animación «{a}»" + (f"; trae {', '.join(hay)}" if hay else ": no trae animaciones"))
            alto = mo.get("alto")
            if alto is not None and (not isinstance(alto, (int, float)) or not 0.3 <= alto <= 6):
                errores.append(f"{que}: `alto` son los bloques que mide el modelo, de 0.3 a 6")
        elif mo.get("anima") is not None or mo.get("alto") is not None:
            errores.append(f"{que}: `anima` y `alto` son de un `modelo`")
        t = mo.get("texto")
        if t is not None and (len(str(t).split()) > 4 or len(str(t)) > 24):
            errores.append(f"{que}: el letrero «{t}» es largo: de una a cuatro palabras y 24 letras como mucho")
    for (lugar, fila), n in ocupado.items():
        if n > HUECOS[fila]:
            nombre = {"personaje": "personajes", "modelo": "modelos", "obra": "obras"}[fila]
            errores.append(f"en «{lugar}» entran {n} {nombre}: {HUECOS[fila]} como mucho; lo que sigue va en otro lugar")
    if lugar_de(ms[-1].get("en")) != "todo":
        errores.append("el último momento va `en: \"todo\"`: la cámara sale a ver el mundo entero con lo que se armó")
    return indices, errores


def mapa(guion: list[str], dichas: list[str]) -> dict[int, int]:
    """De cada palabra del guion a la que dijo la voz en ese sitio: el transcriptor escribe a su modo lo que no conoce."""
    m: dict[int, int] = {}
    for _op, a0, a1, b0, b1 in difflib.SequenceMatcher(None, guion, dichas, autojunk=False).get_opcodes():
        for k in range(a1 - a0):
            m[a0 + k] = b0 + min(k, max(0, b1 - b0 - 1))
    return m


def huella(*partes) -> str:
    h = hashlib.sha1()
    for p in partes:
        h.update(p if isinstance(p, bytes) else str(p).encode("utf-8"))
    return h.hexdigest()[:16]


# ------------------------------------------------------------------------------------------------ el proyecto

def preparar(reloj: Reloj) -> None:
    """La plantilla en el proyecto (se pone al día en cada corrida: lo del video está en src/datos y src/modelos)."""
    nuevo = not (RAIZ / "package.json").exists()
    for f in ("package.json", "package-lock.json", "tsconfig.json", "remotion.config.ts"):
        if not (RAIZ / f).exists():
            shutil.copyfile(EXPLICATIVO / f, RAIZ / f)
    for origen in (PLANTILLA / "src").rglob("*"):
        destino = RAIZ / "src" / origen.relative_to(PLANTILLA / "src")
        if origen.is_dir() or (destino.exists() and origen.parent.name == "datos"):
            continue
        destino.parent.mkdir(parents=True, exist_ok=True)
        if not destino.exists() or destino.read_bytes() != origen.read_bytes():
            shutil.copyfile(origen, destino)
    for origen in (PLANTILLA / "public").rglob("*"):
        destino = RAIZ / "public" / origen.relative_to(PLANTILLA / "public")
        if origen.is_file() and not destino.exists():
            destino.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(origen, destino)
    if nuevo:
        reloj.paso("proyecto nuevo: la plantilla de Remotion")
    from espacio import enlazar_modulos  # noqa: PLC0415

    enlazar_modulos(RAIZ, "video-explicativo", EXPLICATIVO)


def traer_modelos(m: dict, reloj: Reloj) -> list[dict]:
    """`modelos.py usar` con los que pide momentos.json, y src/datos/modelos.ts con cada uno."""
    ids = []
    for mo in m["momentos"]:
        id_, _ = modelo_de(mo)
        if id_ and id_ not in ids:
            ids.append(id_)
    faltan = [i for i in ids if not (RAIZ / "src" / "modelos" / f"{i}.tsx").exists()]
    if faltan:
        reloj.paso(f"modelos de la biblioteca: {', '.join(faltan)}")
        r = subprocess.run([sys.executable, "-B", "-X", "utf8", str(BIBLIOTECA / "scripts" / "modelos.py"), "usar", *faltan],
                           cwd=RAIZ, capture_output=True, text=True, encoding="utf-8")
        if r.returncode:
            sys.exit(f"✗ modelos.py usar: {(r.stderr or r.stdout).strip()[-600:]}")
    lineas, registro = [], []
    for id_ in ids:
        texto = (RAIZ / "src" / "modelos" / f"{id_}.tsx").read_text(encoding="utf-8")
        f = ficha_de(id_) or {}
        exporta = (f.get("exporta") or re.findall(r"^export const (\w+)", texto, re.M) or [None])[0]
        if not exporta or exporta == "Muestra":
            sys.exit(f"✗ src/modelos/{id_}.tsx no exporta su componente")
        alias = "M_" + re.sub(r"\W", "_", id_)
        lineas.append(f'import {{ {exporta} as {alias} }} from "../modelos/{id_}";')
        partes = [f"C: {alias}"]
        if f.get("caja"):
            partes.append(f"caja: {json.dumps(f['caja'][:3])} as [number, number, number]")
        if re.search(r"\balto\?\s*:\s*number", texto):
            partes.append("alto: true")
        if f.get("actua"):
            partes.append(f"actua: {json.dumps(f['actua'])}")
        registro.append(f'  {json.dumps(id_)}: {{ {", ".join(partes)} }},')
    contenido = ("// Lo escribe hacer.py con los modelos de la biblioteca que pide momentos.json (`modelo`), ya copiados a src/modelos con\n"
                 "// `modelos.py usar`. No se edita a mano.\nimport type React from \"react\";\n" + "\n".join(lineas) + "\n\n"
                 "// eslint-disable-next-line @typescript-eslint/no-explicit-any\n"
                 "export const MODELOS: Record<string, { C: React.FC<any>; caja?: [number, number, number]; alto?: boolean; actua?: string }> = {\n"
                 + "\n".join(registro) + "\n};\n")
    destino = RAIZ / "src" / "datos" / "modelos.ts"
    if not destino.exists() or destino.read_text(encoding="utf-8") != contenido:
        destino.write_text(contenido, encoding="utf-8", newline="\n")
    return [{"id": i, "ficha": ficha_de(i)} for i in ids]


def sin_guardar() -> list[str]:
    """Los modelos hechos en este video que no están en la biblioteca: se guardan para el siguiente (modelos-3d)."""
    guardados = {d.name for c in ("modelos", "plantilla") for d in (BIBLIOTECA / c).glob("*") if d.is_dir()}
    return [f"✗ el modelo `{p.stem}` no está en la biblioteca: guárdalo con `modelos.py guardar {p.stem} …` (skill modelos-3d)"
            for p in sorted((RAIZ / "src" / "modelos").glob("*.tsx")) if p.stem not in guardados | {"comun", "formas"}]


# ------------------------------------------------------------------------------------------------ el plan

def hacer_plan(m: dict, palabras: list[dict], indices_guion: list[int], guion_txt: str) -> dict:
    """src/datos/plan.json: los momentos en su cuadro, los subtítulos con la ortografía del guion y la paleta."""
    tokens = guion_txt.split()
    guion_norm = [normal(t) for t in tokens]
    validos = [i for i, w in enumerate(guion_norm) if w]
    dichas = [normal(p["w"]) for p in palabras]
    a_voz = mapa([guion_norm[i] for i in validos], dichas)
    # Los subtítulos: cada palabra del guion (con sus signos) en el segundo en que la dijo la voz.
    subs = []
    for k, i in enumerate(validos):
        j = a_voz.get(k)
        if j is None or j >= len(palabras):
            continue
        subs.append({"w": tokens[i], "s": palabras[j]["s"], "e": palabras[j]["e"]})
    momentos, errores, antes, lugar_antes, seg_lugar = [], [], -1, None, None
    for k, mo in enumerate(m["momentos"]):
        j = a_voz.get(indices_guion[k], 0) if k else 0
        desde = 0 if k == 0 else max(antes + 1, round(palabras[min(j, len(palabras) - 1)]["s"] * FPS))
        antes = desde
        id_, props = modelo_de(mo)
        en = lugar_de(mo.get("en")) or lugar_antes
        if en != lugar_antes and lugar_antes is not None and seg_lugar is not None and (desde - seg_lugar) / FPS < 0.75:
            errores.append(f"momento {k + 1} («{mo.get('palabra')}»): cambia de lugar {((desde - seg_lugar) / FPS):.2f} s después "
                           "del anterior; menos de 0,75 s no deja ver nada: júntalo con otro o cámbialo de palabra")
        if en != lugar_antes:
            seg_lugar = desde
        lugar_antes = en
        f = ficha_de(id_) if id_ else None
        if id_ and mo.get("anima"):
            props = {**props, "accion": mo["anima"], "desde": desde}
        if id_ and f and f.get("actua") and mo.get("anima") and f["actua"] not in props:
            props[f["actua"]] = 0  # con `anima`, empieza en su palabra y no desde el primer cuadro
        momentos.append({k2: v for k2, v in {
            "desde": desde, "en": en, "quien": mo.get("quien"), "hace": normal(str(mo["hace"])) if mo.get("hace") else None,
            "construye": normal(str(mo["construye"])) if mo.get("construye") else None, "modelo": id_, "props": props or None,
            "alto": mo.get("alto"), "texto": mo.get("texto"), "camara": mo.get("camara")}.items() if v is not None})
    parar(errores)
    fin_voz = (palabras[-1]["e"] if palabras else 3) + 0.7
    duracion = max(round(fin_voz * FPS), momentos[-1]["desde"] + round(2.6 * FPS))
    return {
        "formato": m.get("formato", "vertical"), "fps": FPS, "duracion": duracion, "titulo": titulo(m),
        "semilla": int(hashlib.sha1(titulo(m).encode("utf-8")).hexdigest()[:6], 16) % 9973 + 1,
        "paleta": paleta(m), "personajes": personajes(m), "momentos": momentos, "palabras": subs, "ritmo": RITMO,
        "audio": "audio.wav",
    }


# ------------------------------------------------------------------------------------------------ el sonido

SR = 48000


def _env(n: int, ataque: int) -> list[float]:
    return [min(1.0, i / max(1, ataque)) * math.exp(-4.5 * i / n) for i in range(n)]


def _barrido(f0: float, f1: float, dura: float, vol: float, ruido: float = 0.0, semilla: int = 1) -> list[float]:
    n = int(SR * dura)
    rnd = random.Random(semilla)
    fase, out = 0.0, []
    env = _env(n, int(SR * 0.003))
    for i in range(n):
        f = f0 * (f1 / f0) ** (i / n)
        fase += 2 * math.pi * f / SR
        out.append(vol * env[i] * (math.sin(fase) + ruido * (rnd.random() * 2 - 1)))
    return out


def _soplo(dura: float, vol: float, semilla: int = 7) -> list[float]:
    """Un vuelo: ruido que crece y se apaga, cada vez más agudo (un filtro de un polo que se abre)."""
    n = int(SR * dura)
    rnd = random.Random(semilla)
    y, out = 0.0, []
    for i in range(n):
        t = i / n
        a = 0.02 + 0.12 * t
        y += a * ((rnd.random() * 2 - 1) - y)
        out.append(vol * math.sin(math.pi * t) ** 2 * y * 4)
    return out


SONIDOS = {
    "bloque": lambda: _barrido(620, 240, 0.07, 0.42, 0.25, 3),
    "puf": lambda: _barrido(300, 980, 0.13, 0.34, 0.35, 5),
    "golpe": lambda: _barrido(120, 50, 0.2, 0.7, 0.4, 9),
    "paso": lambda: _barrido(180, 90, 0.05, 0.28, 0.9, 11),
    "brinco": lambda: _barrido(190, 560, 0.16, 0.3, 0.05, 13),
    "vuelo": lambda: _soplo(0.75, 0.5),
}


def eventos(plan: dict) -> list[tuple[str, float]]:
    """Cuándo suena cada cosa (segundos), con el mismo ritmo que la imagen."""
    ev: list[tuple[str, float]] = []
    lugar, donde_esta = None, {}
    for mo in plan["momentos"]:
        s = mo["desde"] / FPS
        if mo["en"] != lugar and lugar is not None:
            ev.append(("vuelo", max(0, s - RITMO["vuelo"] * 0.8 / FPS)))
        lugar = mo["en"]
        if mo.get("construye"):
            for k in range(0, RITMO["construye"], 4):
                ev.append(("bloque", s + k / FPS))
        if mo.get("modelo"):
            ev.append(("puf", s))
        q = mo.get("quien")
        if q:
            espera = 0.0
            if donde_esta.get(q) != lugar:
                donde_esta[q] = lugar
                if mo.get("hace") == "camina":
                    for k in range(4, int(RITMO["camina"] * 0.85), 8):
                        ev.append(("paso", s + k / FPS))
                else:
                    ev.append(("golpe", s + 10 / FPS))
                    espera = 16 / FPS  # la acción empieza al caer
            if mo.get("hace") in ("salta", "celebra"):
                for k in range(int(RITMO["accion"] / FPS * 2.2)):
                    ev.append(("brinco", s + espera + k / 2.2))
    return sorted(ev, key=lambda e: e[1])


def sonido(plan: dict, reloj: Reloj) -> None:
    """La voz con los sonidos del estilo debajo, masterizada: public/audio.wav (solo si cambió algo)."""
    voz = RAIZ / "fuentes" / "voz" / "original.wav"
    salida = RAIZ / "public" / "audio.wav"
    ev = eventos(plan)
    clave = huella(voz.read_bytes(), json.dumps(ev), plan["duracion"])
    marca = RAIZ / "fuentes" / "audio.json"
    if salida.exists() and marca.exists() and json.loads(marca.read_text(encoding="utf-8")).get("clave") == clave:
        reloj.paso("sonido: el de antes")
        return
    reloj.paso(f"sonido: {len(ev)} efectos bajo la voz…")
    n = int(SR * plan["duracion"] / FPS) + SR
    pista = [0.0] * n
    hechos = {k: f() for k, f in SONIDOS.items()}
    for nombre, s in ev:
        i0 = int(s * SR)
        for i, v in enumerate(hechos[nombre]):
            if 0 <= i0 + i < n:
                pista[i0 + i] += v
    efectos = RAIZ / "fuentes" / "efectos.wav"
    efectos.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(efectos), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(b"".join(struct.pack("<h", max(-32767, min(32767, int(v * 32767)))) for v in pista))
    crudo = RAIZ / "fuentes" / "mezcla.wav"
    dura = plan["duracion"] / FPS
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(voz), "-i", str(efectos), "-filter_complex",
                    f"[1:a]volume=0.32,aformat=channel_layouts=stereo[e];[0:a]apad[v];[v][e]amix=inputs=2:duration=longest:normalize=0,atrim=0:{dura:.3f}[a]",
                    "-map", "[a]", "-ar", "48000", str(crudo)], check=True)
    salida.parent.mkdir(parents=True, exist_ok=True)
    r = subprocess.run(["node", str(BASE / "masterizar.mjs"), str(crudo), str(salida)], capture_output=True, text=True, encoding="utf-8")
    if r.returncode:
        sys.exit(f"✗ masterizar.mjs: {(r.stderr or r.stdout).strip()[-500:]}")
    guardar(marca, {"clave": clave})


# ------------------------------------------------------------------------------------------------ la portada

def pedir_la_portada(m: dict, con: str, guion_txt: str) -> subprocess.Popen | None:
    p = paleta(m)
    estilo = ("Style: the same look as the video, an original voxel world made of chunky cubes with big crisp pixel textures "
              "(each block with a one-pixel bevel and a few speckles), small blocky islands with a village of plank houses, "
              f"a lake, block trees and a stepped mountain, under a {p['cielo']} sky, warm sun and soft shadows. Characters are "
              "original chibi cube people with a huge cube head and a tiny body, faces of a few pixels. Nothing from any existing "
              "video game: no logos, no known characters or block textures. Title font: a heavy black sans-serif, "
              f"white with a stepped dark block extrusion, the highlighted word in {p['acento']}.")
    abre = re.split(r"(?<=[.!?])\s", guion_txt.strip())[0][:200]
    que = (f"The video ({titulo(m)}) tells this story in that blocky world." + (f" It opens with: \"{abre}\"." if abre else "")
           + " Main subject: the chibi cube characters and what gets built, big and cheerful.")
    return pedir_portada(RAIZ, con, titulo(m), estilo, que, horizontal=m.get("formato", "vertical") != "vertical")


def portada(m: dict, video: Path, proceso, inicio: float, plan: dict, reloj: Reloj) -> Path:
    horizontal = plan["formato"] == "horizontal"
    reloj.paso("portada…")
    hecha = esperar_portada(RAIZ, proceso, inicio, "la del cuadro del video con su título")
    destino = RAIZ / "portada.png"
    if hecha:
        tam = "1280:720" if horizontal else "1080:1920"
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(hecha), "-vf",
                        f"scale={tam}:force_original_aspect_ratio=increase,crop={tam}", str(destino)], check=True)
    else:
        # El fondo: un cuadro sin subtítulos ni letreros, cuando ya se armó la primera obra (o llegó lo primero), con la
        # cámara quieta. Se dibuja aparte (un solo cuadro, `limpio`), a out/_portada.mp4, que la etapa «Video» no cuenta.
        obras = [mo["desde"] + RITMO["construye"] + 14 for mo in plan["momentos"] if mo.get("construye")]
        cosas = [mo["desde"] + 40 for mo in plan["momentos"] if mo.get("modelo") or mo.get("quien")]
        cuadro = min((obras or cosas or [round(plan["duracion"] * 0.4)])[0], plan["duracion"] - 1)
        fondo = RAIZ / "out" / "_portada.mp4"
        r = subprocess.run(["node", str(BASE / "render.cjs"), str(fondo), "--id=Cubico", f"--frames={cuadro}-{cuadro}", "--muted",
                            '--props={"limpio":true}'], cwd=RAIZ, capture_output=True, text=True, encoding="utf-8")
        if r.returncode:
            sys.exit(f"✗ el fondo de la portada: {(r.stderr or r.stdout).strip()[-500:]}")
        r = subprocess.run(["node", str(BASE / "portada_sin_ia.mjs"), str(fondo), str(destino), "--titulo", titulo(m), "--t",
                            "0", "--fuente", str(RAIZ / "public" / "letra" / "Inter-900.woff2"), "--color",
                            plan["paleta"]["acento"], *(["--horizontal"] if horizontal else [])], capture_output=True, text=True, encoding="utf-8")
        if r.returncode:
            sys.exit(f"✗ portada_sin_ia.mjs: {(r.stderr or r.stdout).strip()[-500:]}")
    if not horizontal:
        r = subprocess.run(["node", str(BASE / "portada.mjs"), str(video), str(destino)], capture_output=True, text=True, encoding="utf-8")
        if r.returncode:
            sys.exit(f"✗ portada.mjs: {(r.stderr or r.stdout).strip()[-500:]}")
    return destino


# ------------------------------------------------------------------------------------------------ todo

def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    args = sys.argv[1:]
    pedido_imagenes = opcion(args, "--imagenes")
    m = leer(RAIZ)
    guion_txt = texto_del_guion()
    if "--dura" in args:
        n = len(palabras_de(guion_txt))
        print(f"{n} palabras: unos {n / POR_SEGUNDO:.0f} s de voz.")
        return
    indices, errores = comprobar(m, palabras_de(guion_txt), "el guion")
    parar(errores)
    if "--revisa" in args:
        print(f"✓ momentos.json: {len(m['momentos'])} momentos, todo se dice en el guion.")
        return
    inicio = time.time()
    reloj = Reloj(RAIZ)
    reloj.paso("empiezo")
    con = con_imagenes(RAIZ, pedido_imagenes)
    proceso = pedir_la_portada(m, con, guion_txt) if con else None
    preparar(reloj)
    traer_modelos(m, reloj)
    from voz import conseguir, palabras as palabras_de_la_voz  # noqa: PLC0415

    conseguir(RAIZ, args, guion_txt, reloj)
    palabras = palabras_de_la_voz(RAIZ, reloj)
    plan = hacer_plan(m, palabras, indices, guion_txt)
    guardar(RAIZ / "src" / "datos" / "plan.json", plan)
    sonido(plan, reloj)
    if faltan := sin_guardar():
        print("Sin guardar (guárdalo mientras renderiza):\n  " + "\n  ".join(faltan), flush=True)
    video = RAIZ / "out" / f"{RAIZ.name}.mp4"
    clave = huella(json.dumps(plan, sort_keys=True), (RAIZ / "public" / "audio.wav").read_bytes(),
                   *[p.read_bytes() for p in sorted((RAIZ / "src").rglob("*")) if p.is_file()])
    marca = RAIZ / "out" / "render.json"
    if video.exists() and marca.exists() and json.loads(marca.read_text(encoding="utf-8")).get("clave") == clave:
        reloj.paso("render: el de antes (nada cambió)")
    else:
        reloj.paso(f"render de {plan['duracion']} cuadros…")
        video.parent.mkdir(parents=True, exist_ok=True)
        r = subprocess.run(["node", str(BASE / "render.cjs"), str(video), "--id=Cubico", "--3d", "--crf=14", "--x264-preset=veryfast",
                            "--pixel-format=yuv420p", "--color-space=bt709"], cwd=RAIZ)
        if r.returncode:
            sys.exit("✗ el render falló: mira el error de arriba.")
        guardar(marca, {"clave": clave})
    tam = "1920x1080" if plan["formato"] == "horizontal" else "1080x1920"
    reloj.paso("compruebo…")
    r = subprocess.run(["node", str(BASE / "comprobar.mjs"), str(video), "--tamano", tam, "--fps", str(FPS)],
                       capture_output=True, text=True, encoding="utf-8")
    print(r.stdout[-1200:], flush=True)
    if r.returncode or "✘" in r.stdout:
        sys.exit("✗ comprobar.mjs encontró problemas: arréglalos antes de entregar.")
    hoja(video, RAIZ / "revision" / "hoja.png")
    p = portada(m, video, proceso, inicio, plan, reloj)
    reloj.listo(video, [RAIZ / "revision" / "hoja.png", p])


if __name__ == "__main__":
    main()
