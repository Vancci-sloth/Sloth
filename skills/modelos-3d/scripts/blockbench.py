"""
Blockbench a glTF, sin dependencias: lo que «Importar» de Modelos 3D usa para meter un modelo de Blockbench en la
biblioteca. Lee un .bbmodel (el JSON con que Blockbench guarda un proyecto) o un .gltf (lo que exporta, con todo dentro)
y deja un .glb que three abre: los cubos y las mallas, con sus texturas en píxeles nítidos (sin suavizar), sus grupos
con su pivote y sus animaciones (las de hueso; cada una muestreada a 30 cuadros por segundo).

    from blockbench import a_glb, que_es, NoSeLee
    glb, avisos, animaciones = a_glb(Path("modelo.bbmodel"))

`que_es(bytes)` dice si un archivo es un glb, un bbmodel o un gltf (por su contenido, no por su extensión). `a_glb`
levanta `NoSeLee` con la explicación para el usuario cuando algo no se puede leer (una textura que no viene dentro, un
archivo que no es de Blockbench), y devuelve en `avisos` lo que se dejó fuera sin romper el modelo (localizadores,
fórmulas de Molang en una animación). `animaciones` es {nombre: {"dura": s, "bucle": bool}}.

Las medidas: un bloque de Blockbench (16 píxeles) es un metro. El componente que la biblioteca escribe para el modelo
lo vuelve a escalar a la altura que pida el video.
"""

from __future__ import annotations

import base64
import json
import math
import re
import struct
from pathlib import Path


class NoSeLee(Exception):
    """Algo del archivo que no se puede leer; el mensaje es para el usuario."""


CUADROS = 30  # muestras por segundo de las animaciones (glTF las guarda ya interpoladas, en lineal)


def que_es(datos: bytes) -> str:
    if datos[:4] == b"glTF":
        return "glb"
    try:
        j = json.loads(datos.decode("utf-8-sig"))
    except (UnicodeDecodeError, ValueError):
        raise NoSeLee("El archivo no es un .glb, ni un .gltf, ni un .bbmodel de Blockbench: no se puede leer.") from None
    if isinstance(j, dict) and ("elements" in j or "outliner" in j) and isinstance(j.get("meta"), dict):
        return "bbmodel"
    if isinstance(j, dict) and isinstance(j.get("asset"), dict):
        return "gltf"
    raise NoSeLee("El archivo es un JSON, pero no es un .bbmodel de Blockbench ni un .gltf.")


# ---------------------------------------------------------------------------------------------- cuentas pequeñas

def _qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by,
            aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw,
            aw * bw - ax * bx - ay * by - az * bz)


def _quat(rx: float, ry: float, rz: float):
    """Grados de Blockbench a cuaternión: su orden de giro es el de three 'ZYX' (primero x, luego y, luego z)."""
    def eje(i, grados):
        h = math.radians(grados) / 2
        v = [0.0, 0.0, 0.0, math.cos(h)]
        v[i] = math.sin(h)
        return tuple(v)
    return _qmul(_qmul(eje(2, rz), eje(1, ry)), eje(0, rx))


def _num(v, defecto: float = 0.0) -> float | None:
    """Un número de Blockbench (a veces viene como texto). None si es una fórmula que no se puede leer."""
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return float(v)
    if isinstance(v, str):
        s = v.strip()
        if not s:
            return defecto
        try:
            return float(s)
        except ValueError:
            return None
    return defecto


def _trio(v, defecto=(0.0, 0.0, 0.0)):
    if not isinstance(v, (list, tuple)) or len(v) < 3:
        return list(defecto)
    return [(_num(x) if _num(x) is not None else d) for x, d in zip(v[:3], defecto)]


def _sub(a, b):
    return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]


def _cruz(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def _unit(v):
    n = math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2) or 1.0
    return [v[0] / n, v[1] / n, v[2] / n]


# ---------------------------------------------------------------------------------------------- el .glb

class _Glb:
    """Junta el JSON y el binario de un glTF y lo empaca en un .glb."""

    def __init__(self):
        self.bin = bytearray()
        self.g: dict = {"asset": {"version": "2.0", "generator": "Sloth (desde Blockbench)"}, "scene": 0,
                        "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "accessors": [], "bufferViews": [],
                        "materials": [], "textures": [], "images": [], "samplers": [], "animations": []}

    def vista(self, datos: bytes, objetivo: int | None = None) -> int:
        while len(self.bin) % 4:
            self.bin.append(0)
        v = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": len(datos)}
        if objetivo:
            v["target"] = objetivo
        self.bin += datos
        self.g["bufferViews"].append(v)
        return len(self.g["bufferViews"]) - 1

    def accesor(self, valores: list, tipo: str, objetivo: int | None = None, limites: bool = False) -> int:
        ancho = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[tipo]
        if tipo == "SCALAR" and objetivo == 34963:
            datos, comp = struct.pack(f"<{len(valores)}I", *valores), 5125
            n = len(valores)
        else:
            plano = [x for v in valores for x in (v if ancho > 1 else [v])]
            datos, comp = struct.pack(f"<{len(plano)}f", *plano), 5126
            n = len(valores)
        a = {"bufferView": self.vista(datos, objetivo), "componentType": comp, "count": n, "type": tipo}
        if limites:
            filas = [v if ancho > 1 else [v] for v in valores]
            a["min"] = [min(f[i] for f in filas) for i in range(ancho)]
            a["max"] = [max(f[i] for f in filas) for i in range(ancho)]
        self.g["accessors"].append(a)
        return len(self.g["accessors"]) - 1

    def empacar(self) -> bytes:
        g = {k: v for k, v in self.g.items() if v != []}
        while len(self.bin) % 4:
            self.bin.append(0)
        if self.bin:
            g["buffers"] = [{"byteLength": len(self.bin)}]
        js = json.dumps(g, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        js += b" " * (-len(js) % 4)
        partes = [struct.pack("<I4s", len(js), b"JSON"), js]
        if self.bin:
            partes += [struct.pack("<I4s", len(self.bin), b"BIN\x00"), bytes(self.bin)]
        cuerpo = b"".join(partes)
        return struct.pack("<4sII", b"glTF", 2, 12 + len(cuerpo)) + cuerpo


def _datos_url(url: str) -> tuple[bytes, str]:
    m = re.match(r"data:([^;,]+)?(;base64)?,(.*)$", url, re.S)
    if not m:
        raise ValueError("no es data:")
    crudo = base64.b64decode(m.group(3)) if m.group(2) else m.group(3).encode("utf-8")
    return crudo, m.group(1) or "application/octet-stream"


def _con_alfa(png: bytes) -> bool:
    """Si un PNG puede traer partes transparentes (RGBA, gris con alfa o un tRNS): entonces el material recorta."""
    if png[:8] != b"\x89PNG\r\n\x1a\n" or len(png) < 26:
        return False
    if png[25] in (4, 6):
        return True
    return b"tRNS" in png[:4096]


# ---------------------------------------------------------------------------------------------- .gltf a .glb

def gltf_a_glb(ruta: Path) -> bytes:
    """Un .gltf (JSON con sus búferes y texturas en data: o junto al archivo) a un solo .glb."""
    g = json.loads(ruta.read_text("utf-8-sig"))

    def leer(uri: str) -> bytes:
        if uri.startswith("data:"):
            return _datos_url(uri)[0]
        f = (ruta.parent / uri).resolve()
        if not f.is_file():
            raise NoSeLee(f"El .gltf busca «{uri}», que no viene dentro: en Blockbench, expórtalo con «Incrustar texturas» "
                          "o como .glb, que lo lleva todo.")
        return f.read_bytes()

    bufs = g.get("buffers", [])
    crudos = [leer(b["uri"]) if b.get("uri") else b"" for b in bufs]
    # Un solo búfer: cada uno va detrás del anterior, y sus vistas se corren lo mismo.
    junto, inicio = bytearray(), []
    for c in crudos:
        while len(junto) % 4:
            junto.append(0)
        inicio.append(len(junto))
        junto += c
    for v in g.get("bufferViews", []):
        v["byteOffset"] = v.get("byteOffset", 0) + inicio[v.get("buffer", 0)]
        v["buffer"] = 0
    for im in g.get("images", []):
        if im.get("uri"):
            datos = leer(im["uri"])
            tipo = _datos_url(im["uri"])[1] if im["uri"].startswith("data:") else ("image/jpeg" if im["uri"].lower().endswith((".jpg", ".jpeg")) else "image/png")
            while len(junto) % 4:
                junto.append(0)
            g.setdefault("bufferViews", []).append({"buffer": 0, "byteOffset": len(junto), "byteLength": len(datos)})
            junto += datos
            im.pop("uri")
            im["bufferView"] = len(g["bufferViews"]) - 1
            im["mimeType"] = tipo
    while len(junto) % 4:
        junto.append(0)
    if junto:
        g["buffers"] = [{"byteLength": len(junto)}]
    else:
        g.pop("buffers", None)
    js = json.dumps(g, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    js += b" " * (-len(js) % 4)
    cuerpo = struct.pack("<I4s", len(js), b"JSON") + js
    if junto:
        cuerpo += struct.pack("<I4s", len(junto), b"BIN\x00") + bytes(junto)
    return struct.pack("<4sII", b"glTF", 2, 12 + len(cuerpo)) + cuerpo


# ---------------------------------------------------------------------------------------------- .bbmodel a .glb

# Las caras de un cubo: sus esquinas vistas desde fuera (arriba-izquierda, arriba-derecha, abajo-derecha, abajo-izquierda),
# como índices de (x, y, z) entre «desde» (0) y «hasta» (1). Norte es −z, como en Blockbench.
CARAS = {
    "north": ([(1, 1, 0), (0, 1, 0), (0, 0, 0), (1, 0, 0)], (0, 0, -1)),
    "south": ([(0, 1, 1), (1, 1, 1), (1, 0, 1), (0, 0, 1)], (0, 0, 1)),
    "east": ([(1, 1, 1), (1, 1, 0), (1, 0, 0), (1, 0, 1)], (1, 0, 0)),
    "west": ([(0, 1, 0), (0, 1, 1), (0, 0, 1), (0, 0, 0)], (-1, 0, 0)),
    "up": ([(0, 1, 0), (1, 1, 0), (1, 1, 1), (0, 1, 1)], (0, 1, 0)),
    "down": ([(0, 0, 1), (1, 0, 1), (1, 0, 0), (0, 0, 0)], (0, -1, 0)),
}

# Colores de los cubos sin textura: los marcadores de Blockbench (su campo `color`, del 0 al 7), en tonos propios.
MARCAS = [(0.47, 0.71, 0.93), (0.93, 0.78, 0.33), (0.89, 0.42, 0.33), (0.52, 0.80, 0.45),
          (0.71, 0.52, 0.86), (0.93, 0.58, 0.31), (0.93, 0.49, 0.68), (0.62, 0.65, 0.70)]


def _uv_caja(el: dict, cara: str) -> list[float] | None:
    """El UV de una cara en modo «Box UV», si el archivo no lo trae escrito (los de antes): sale de `uv_offset`."""
    off = el.get("uv_offset")
    if not isinstance(off, list) or len(off) < 2:
        return None
    a, b = _trio(el.get("from")), _trio(el.get("to"))
    w, h, d = (abs(b[i] - a[i]) for i in range(3))
    tabla = {"east": (0, d, d, h), "west": (d + w, d, d, h), "north": (d, d, w, h), "south": (2 * d + w, d, w, h),
             "up": (d + w, d, -w, -d), "down": (d + 2 * w, 0, -w, d)}
    fx, fy, sx, sy = tabla[cara]
    u, v = off[0] + fx, off[1] + fy
    uv = [u, v, u + sx, v + sy]
    if el.get("mirror_uv") and cara in ("east", "west", "north", "south", "up", "down"):
        uv[0], uv[2] = uv[2], uv[0]
    return uv


def a_glb(ruta: Path) -> tuple[bytes, list[str], dict]:
    datos = ruta.read_bytes()
    tipo = que_es(datos)
    if tipo == "glb":
        return datos, [], {}
    if tipo == "gltf":
        return gltf_a_glb(ruta), [], _animaciones_gltf(json.loads(datos.decode("utf-8-sig")))
    return _bbmodel(json.loads(datos.decode("utf-8-sig")), ruta.parent)


def _animaciones_gltf(g: dict) -> dict:
    return {a.get("name") or f"animacion-{i + 1}": {"dura": 0, "bucle": True} for i, a in enumerate(g.get("animations", []))}


def _bbmodel(bb: dict, carpeta: Path) -> tuple[bytes, list[str], dict]:
    avisos: list[str] = []
    out = _Glb()
    res = bb.get("resolution") or {}
    ancho_uv, alto_uv = float(res.get("width") or 16), float(res.get("height") or 16)
    caja_uv = bool((bb.get("meta") or {}).get("box_uv"))

    # Las texturas: dentro del archivo (data:) o junto a él. Una que una cara usa y no se puede leer, para todo.
    texturas: list[dict | None] = []
    for i, t in enumerate(bb.get("textures") or []):
        nombre = t.get("name") or f"textura {i + 1}"
        crudo, mime = None, "image/png"
        if isinstance(t.get("source"), str) and t["source"].startswith("data:"):
            try:
                crudo, mime = _datos_url(t["source"])
            except (ValueError, base64.binascii.Error):
                crudo = None
        if crudo is None:
            for p in (t.get("path"), t.get("relative_path")):
                if isinstance(p, str) and p:
                    f = Path(p) if Path(p).is_absolute() else carpeta / p
                    if f.is_file():
                        crudo = f.read_bytes()
                        mime = "image/jpeg" if f.suffix.lower() in (".jpg", ".jpeg") else "image/png"
                        break
        texturas.append({"nombre": nombre, "crudo": crudo, "mime": mime, "id": t.get("id"), "uuid": t.get("uuid"),
                         "ancho": float(t.get("uv_width") or ancho_uv), "alto": float(t.get("uv_height") or alto_uv),
                         "material": None})

    def textura_de(ref) -> int | None:
        if ref is None or ref is False:
            return None
        if isinstance(ref, (int, float)) and not isinstance(ref, bool):
            return int(ref) if 0 <= int(ref) < len(texturas) else None
        for k, t in enumerate(texturas):
            if ref in (t["uuid"], t["id"], t["nombre"]):
                return k
        return None

    sampler = None

    def material(k: int | None, color: int) -> int:
        nonlocal sampler
        if k is None:
            clave = ("color", color % len(MARCAS))
            for i, m in enumerate(out.g["materials"]):
                if m.get("extras", {}).get("clave") == list(clave):
                    return i
            r, g, b = MARCAS[clave[1]]
            out.g["materials"].append({"name": f"color {clave[1]}", "extras": {"clave": list(clave)}, "doubleSided": True,
                                       "pbrMetallicRoughness": {"baseColorFactor": [r, g, b, 1], "metallicFactor": 0, "roughnessFactor": 1}})
            return len(out.g["materials"]) - 1
        t = texturas[k]
        if t["material"] is not None:
            return t["material"]
        if t["crudo"] is None:
            raise NoSeLee(f"La textura «{t['nombre']}» no viene dentro del archivo ni junto a él: en Blockbench, "
                          "guarda el proyecto con las texturas dentro (Archivo → Guardar modelo) o expórtalo como .glb.")
        if sampler is None:
            # Píxeles nítidos: sin suavizar al acercarse ni al alejarse (sin mipmaps).
            out.g["samplers"].append({"magFilter": 9728, "minFilter": 9728, "wrapS": 33071, "wrapT": 33071})
            sampler = 0
        out.g["images"].append({"name": t["nombre"], "bufferView": out.vista(t["crudo"]), "mimeType": t["mime"]})
        out.g["textures"].append({"source": len(out.g["images"]) - 1, "sampler": sampler})
        m = {"name": t["nombre"], "doubleSided": True,
             "pbrMetallicRoughness": {"baseColorTexture": {"index": len(out.g["textures"]) - 1}, "metallicFactor": 0, "roughnessFactor": 1}}
        if t["mime"] == "image/png" and _con_alfa(t["crudo"]):
            m["alphaMode"], m["alphaCutoff"] = "MASK", 0.5
        out.g["materials"].append(m)
        t["material"] = len(out.g["materials"]) - 1
        return t["material"]

    def malla(nombre: str, tris: dict[int, list]) -> int | None:
        """tris: {material: [(pos, normal, uv) * 3, …]} → una malla con una primitiva por material."""
        prims = []
        for mat, vs in tris.items():
            if not vs:
                continue
            pos = [v[0] for v in vs]
            prims.append({"attributes": {"POSITION": out.accesor(pos, "VEC3", 34962, limites=True),
                                         "NORMAL": out.accesor([v[1] for v in vs], "VEC3", 34962),
                                         "TEXCOORD_0": out.accesor([v[2] for v in vs], "VEC2", 34962)},
                          "indices": out.accesor(list(range(len(vs))), "SCALAR", 34963), "material": mat})
        if not prims:
            return None
        out.g["meshes"].append({"name": nombre, "primitives": prims})
        return len(out.g["meshes"]) - 1

    def uv_norm(k: int | None, u: float, v: float) -> list[float]:
        if k is None:
            return [0.0, 0.0]
        return [u / texturas[k]["ancho"], v / texturas[k]["alto"]]

    def cubo(el: dict, origen: list[float]) -> dict[int, list]:
        a, b = _trio(el.get("from")), _trio(el.get("to"))
        inf = _num(el.get("inflate"), 0.0) or 0.0
        lo = [min(a[i], b[i]) - inf - origen[i] for i in range(3)]
        hi = [max(a[i], b[i]) + inf - origen[i] for i in range(3)]
        tris: dict[int, list] = {}
        caras = el.get("faces") or {}
        con_texturas = bool(texturas)
        for cara, (esquinas, normal) in CARAS.items():
            f = caras.get(cara)
            if f is None and caras:
                continue
            f = f or {}
            k = textura_de(f.get("texture"))
            if con_texturas and k is None:
                continue  # en Blockbench, una cara sin textura no se ve
            uv = f.get("uv") if isinstance(f.get("uv"), list) and len(f.get("uv")) >= 4 else None
            if uv is None and (caja_uv or el.get("box_uv")):
                uv = _uv_caja(el, cara)
            uv = [float(_num(x) or 0) for x in (uv or [0, 0, 0, 0])]
            esq_uv = [(uv[0], uv[1]), (uv[2], uv[1]), (uv[2], uv[3]), (uv[0], uv[3])]
            giro = int(round((_num(f.get("rotation"), 0) or 0) / 90)) % 4
            esq_uv = [esq_uv[(i - giro) % 4] for i in range(4)]
            p = [[(hi if s else lo)[j] / 16 for j, s in enumerate(e)] for e in esquinas]
            mat = material(k, int(_num(el.get("color"), 0) or 0))
            vs = [(p[i], list(normal), uv_norm(k, *esq_uv[i])) for i in range(4)]
            tris.setdefault(mat, []).extend([vs[0], vs[3], vs[2], vs[0], vs[2], vs[1]])
        return tris

    def malla_libre(el: dict, origen_el: list[float]) -> dict[int, list]:
        """Un elemento «mesh» de Blockbench: sus vértices ya van respecto a su origen."""
        vert = {k: _trio(v) for k, v in (el.get("vertices") or {}).items()}
        tris: dict[int, list] = {}
        for f in (el.get("faces") or {}).values():
            ks = [k for k in f.get("vertices") or [] if k in vert]
            if len(ks) < 3:
                continue
            k_tex = textura_de(f.get("texture"))
            if texturas and k_tex is None:
                continue
            uvs = f.get("uv") or {}
            pts = [vert[k] for k in ks]
            normal = _unit(_cruz(_sub(pts[1], pts[0]), _sub(pts[2], pts[0])))
            if len(ks) == 4:
                # Cuatro vértices en el orden que sea: se ordenan por su ángulo alrededor del centro, en el plano de la cara.
                c = [sum(p[i] for p in pts) / 4 for i in range(3)]
                eje_u = _unit(_sub(pts[0], c))
                eje_v = _cruz(normal, eje_u)
                ang = lambda p: math.atan2(sum(x * y for x, y in zip(_sub(p, c), eje_v)), sum(x * y for x, y in zip(_sub(p, c), eje_u)))  # noqa: E731
                orden = sorted(range(4), key=lambda i: ang(pts[i]))
                ks, pts = [ks[i] for i in orden], [pts[i] for i in orden]
                normal = _unit(_cruz(_sub(pts[1], pts[0]), _sub(pts[2], pts[0])))
            mat = material(k_tex, int(_num(el.get("color"), 0) or 0))
            vs = [([x / 16 for x in p], normal, uv_norm(k_tex, *[float(_num(x) or 0) for x in (uvs.get(k) or [0, 0])[:2]])) for k, p in zip(ks, pts)]
            for i in range(1, len(vs) - 1):
                tris.setdefault(mat, []).extend([vs[0], vs[i], vs[i + 1]])
        return tris

    elementos = {e.get("uuid"): e for e in bb.get("elements") or [] if isinstance(e, dict)}
    grupos_aparte = {g.get("uuid"): g for g in bb.get("groups") or [] if isinstance(g, dict)}
    usados: set = set()
    huesos: dict[str, dict] = {}  # uuid del grupo → su nodo, su reposo y su nombre, para las animaciones
    saltados: dict[str, int] = {}

    def nodo_elemento(el: dict, origen_padre: list[float]) -> int | None:
        tipo = el.get("type", "cube")
        if el.get("visibility") is False or el.get("export") is False:
            return None
        if tipo not in ("cube", "mesh"):
            saltados[tipo] = saltados.get(tipo, 0) + 1
            return None
        origen = _trio(el.get("origin"))
        tris = cubo(el, origen) if tipo == "cube" else malla_libre(el, origen)
        m = malla(el.get("name") or tipo, tris)
        if m is None:
            return None
        n = {"name": el.get("name") or tipo, "mesh": m, "translation": [x / 16 for x in _sub(origen, origen_padre)]}
        rot = _trio(el.get("rotation"))
        if any(rot):
            n["rotation"] = list(_quat(*rot))
        out.g["nodes"].append(n)
        return len(out.g["nodes"]) - 1

    def nodo(item, origen_padre: list[float]) -> int | None:
        if isinstance(item, str):
            el = elementos.get(item)
            if el is None:
                return None
            usados.add(item)
            return nodo_elemento(el, origen_padre)
        if not isinstance(item, dict):
            return None
        g = {**grupos_aparte.get(item.get("uuid"), {}), **{k: v for k, v in item.items() if k != "children"}}
        if g.get("visibility") is False or g.get("export") is False:
            return None
        origen = _trio(g.get("origin"))
        rot = _trio(g.get("rotation"))
        n = {"name": g.get("name") or "grupo", "translation": [x / 16 for x in _sub(origen, origen_padre)]}
        if any(rot):
            n["rotation"] = list(_quat(*rot))
        out.g["nodes"].append(n)
        i = len(out.g["nodes"]) - 1
        hijos = [h for h in (nodo(c, origen) for c in item.get("children") or []) if h is not None]
        if hijos:
            out.g["nodes"][i]["children"] = hijos
        huesos[g.get("uuid") or f"g{i}"] = {"nodo": i, "rot": rot, "pos": [x / 16 for x in _sub(origen, origen_padre)], "nombre": n["name"]}
        return i

    raiz = []
    outliner = bb.get("outliner")
    if isinstance(outliner, list) and outliner:
        raiz = [h for h in (nodo(c, [0, 0, 0]) for c in outliner) if h is not None]
    # Lo que no está en el árbol (archivos de formato libre sin outliner) va suelto en la raíz.
    for u, el in elementos.items():
        if u not in usados:
            h = nodo_elemento(el, [0, 0, 0])
            if h is not None:
                raiz.append(h)
    if not any("mesh" in n for n in out.g["nodes"]):
        raise NoSeLee("El modelo de Blockbench no trae ningún cubo ni malla que se vea: no hay nada que importar.")
    out.g["scenes"][0]["nodes"] = raiz
    for tipo, n in saltados.items():
        cosa = {"locator": "localizador", "null_object": "objeto nulo", "texture_mesh": "malla de textura",
                "camera": "cámara", "billboard": "cartel"}.get(tipo, tipo)
        avisos.append(f"se dejó fuera {n} {cosa}{'es' if n > 1 and cosa[-1] in 'rl' else 's' if n > 1 else ''} de Blockbench (no se ve en el video)")

    animaciones = _animaciones(bb, out, huesos, avisos)
    return out.empacar(), avisos, animaciones


def _animaciones(bb: dict, out: _Glb, huesos: dict, avisos: list[str]) -> dict:
    hechas: dict = {}
    for a in bb.get("animations") or []:
        nombre = str(a.get("name") or f"animacion-{len(hechas) + 1}")
        canales, muestras = [], []
        dura = _num(a.get("length"), 0.0) or 0.0
        formulas = set()
        pistas = []
        for uuid, an in (a.get("animators") or {}).items():
            hueso = huesos.get(uuid)
            if hueso is None:
                continue  # efectos (sonidos, partículas) o un hueso que ya no está
            por_canal: dict[str, list] = {}
            for kf in an.get("keyframes") or []:
                canal = kf.get("channel")
                if canal not in ("rotation", "position", "scale"):
                    continue
                puntos = kf.get("data_points") or [{}]
                defecto = 1.0 if canal == "scale" else 0.0

                def leer(p):
                    vals = []
                    for eje in "xyz":
                        v = _num(p.get(eje, defecto), defecto)
                        if v is None:
                            formulas.add(hueso["nombre"])
                            v = defecto
                        vals.append(v)
                    return vals
                t = _num(kf.get("time"), 0.0) or 0.0
                por_canal.setdefault(canal, []).append((t, leer(puntos[0]), leer(puntos[-1]), kf.get("interpolation") or "linear"))
                dura = max(dura, t)
            if por_canal:
                pistas.append((hueso, por_canal))
        if not pistas:
            continue
        dura = dura or 1.0
        n = max(2, int(round(dura * CUADROS)) + 1)
        tiempos = [min(dura, i / CUADROS) for i in range(n)]
        entrada = out.accesor(tiempos, "SCALAR", limites=True)
        for hueso, por_canal in pistas:
            for canal, kfs in por_canal.items():
                kfs.sort(key=lambda k: k[0])
                vals = [_valor(kfs, t) for t in tiempos]
                if canal == "rotation":
                    # Blockbench gira los huesos con x e y al revés de su vista (como el formato de Bedrock).
                    r0 = hueso["rot"]
                    salida = [list(_quat(r0[0] - v[0], r0[1] - v[1], r0[2] + v[2])) for v in vals]
                    tipo, ruta = "VEC4", "rotation"
                elif canal == "position":
                    p0 = hueso["pos"]
                    salida = [[p0[0] - v[0] / 16, p0[1] + v[1] / 16, p0[2] + v[2] / 16] for v in vals]
                    tipo, ruta = "VEC3", "translation"
                else:
                    salida, tipo, ruta = vals, "VEC3", "scale"
                muestras.append({"input": entrada, "output": out.accesor(salida, tipo), "interpolation": "LINEAR"})
                canales.append({"sampler": len(muestras) - 1, "target": {"node": hueso["nodo"], "path": ruta}})
        bucle = a.get("loop") == "loop"
        out.g["animations"].append({"name": nombre, "channels": canales, "samplers": muestras, "extras": {"bucle": bucle}})
        hechas[nombre] = {"dura": round(dura, 3), "bucle": bucle}
        if formulas:
            avisos.append(f"la animación «{nombre}» usa fórmulas de Molang en {', '.join(sorted(formulas))}: esa parte queda quieta "
                          "(Sloth solo lee números en los cuadros clave)")
    return hechas


def _valor(kfs: list, t: float) -> list[float]:
    """El valor de un canal en `t`: lineal, a saltos (step) o suave (catmullrom), como los interpola Blockbench."""
    if t <= kfs[0][0]:
        return kfs[0][1]
    if t >= kfs[-1][0]:
        return kfs[-1][2]
    i = max(k for k in range(len(kfs)) if kfs[k][0] <= t)
    a, b = kfs[i], kfs[i + 1]
    f = (t - a[0]) / ((b[0] - a[0]) or 1)
    if a[3] == "step":
        return a[2]
    if "catmullrom" in (a[3], b[3]):
        p0 = kfs[i - 1][2] if i > 0 else a[2]
        p3 = kfs[i + 2][1] if i + 2 < len(kfs) else b[1]
        p1, p2 = a[2], b[1]
        return [0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * f + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * f * f
                       + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * f ** 3) for j in range(3)]
    return [a[2][j] + (b[1][j] - a[2][j]) * f for j in range(3)]
