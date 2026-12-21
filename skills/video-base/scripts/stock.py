"""
Fotos y clips de stock gratis de Pexels y Pixabay, con la llave gratis de cada quien (Opciones → Voz e imágenes → Fotos y
videos de stock): para lugares, objetos y gente real sin gastar créditos de IA. Busca por texto (en español), por
orientación y por duración mínima, baja lo elegido una sola vez (caché por id, compartida por todos los videos) y apunta
en la carpeta del video quién lo hizo, de dónde salió y su licencia (`creditos-stock.json` y `CREDITOS.md`, con la línea
lista para la descripción).

    python -B -X utf8 stock.py estado
    python -B -X utf8 stock.py buscar "<texto>" [--clip|--foto] [--vertical|--horizontal] [--dura 4] [--fuente pexels|pixabay] [--n 8]
    python -B -X utf8 stock.py bajar "<texto>" <carpeta del video> [--clip|--foto] [--vertical|--horizontal] [--dura 4] [--fuente …]

`bajar` deja el archivo en `<carpeta>/stock/` y lo apunta en sus créditos; con la misma frase en el mismo video vuelve a
dar lo mismo sin preguntar a nadie. Sale con 0 y la ruta, o con 1 y el motivo en una línea (sin llave, sin resultados,
el límite de pedidos).

En un `hacer.py` (MOTOR.md, «Material de stock»): un momento pide `"stock": "tráiler de café en la calle, vertical"` y
`para_momento` lo baja, lo recorta al largo del momento y al tamaño del video y da su ruta y su crédito. El pedido es el
texto y, separado por comas, lo que se quiera de: `foto` o `clip`, `vertical` u `horizontal`, `pexels` o `pixabay`;
o un objeto `{"buscar", "tipo", "orientacion", "fuente"}`. Sin llave, `para_momento` da None y lo dice una vez: el estilo
sigue con lo suyo.

Lo que piden las dos APIs, y se cumple aquí:
  - Límite de pedidos: Pexels, 200 por hora; Pixabay, 100 por minuto. Se cuentan entre todos los procesos
    (`limites.json` de la caché) y, si se pasa, se espera hasta un minuto o se dice cuándo volver.
  - Pixabay pide guardar cada búsqueda 24 horas y no enlazar sus archivos: las búsquedas se guardan un día (las de
    Pexels también, para gastar menos) y todo se baja al disco.
  - Atribución: el autor y el enlace a su página en Pexels o Pixabay van a los créditos del video, para la descripción.
Las llaves no se imprimen nunca: la de Pixabay viaja en la URL y por eso ningún error la repite.

Solo la biblioteca estándar y FFmpeg: corre con el `python` del sistema y con el de Sloth.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

# Las variables del usuario donde Sloth guarda las claves (server/opciones.ts), las mismas en los tres sistemas.
VARIABLES = {"pexels": "PEXELS_API_KEY", "pixabay": "PIXABAY_API_KEY"}
NOMBRES = {"pexels": "Pexels", "pixabay": "Pixabay"}
DONDE = "Opciones → Voz e imágenes → Fotos y videos de stock"
LICENCIAS = {
    "pexels": ("Licencia de Pexels", "https://www.pexels.com/license/"),
    "pixabay": ("Licencia de contenido de Pixabay", "https://pixabay.com/service/license-summary/"),
}
# Cuántas búsquedas deja cada una en su ventana de segundos (sus límites gratis).
LIMITES = {"pexels": (200, 3600), "pixabay": (100, 60)}
# Lo más que se espera un turno antes de decir que se volvió al límite.
ESPERA_MAXIMA = 60
UN_DIA = 24 * 3600
AGENTE = {"User-Agent": "Sloth/2.0 (https://sloth.vancci.org; videos)"}
VIDEO = (".mp4", ".webm", ".mov")


class Falla(Exception):
    """Lo que no salió, en una línea para quien lo lee."""


# ------------------------------------------------------------------ claves y carpetas
def _de_sloth(nombre: str) -> str:
    """La variable que guardó Sloth, para un script corrido fuera de Sloth (en Sloth ya viene en el entorno)."""
    if sys.platform == "win32":
        try:
            r = subprocess.run(["reg", "query", r"HKCU\Environment", "/v", nombre], capture_output=True, text=True,
                               encoding="utf-8", errors="replace", timeout=5)
            m = re.search(r"REG_\w+\s+(.+)$", r.stdout, re.M)
            return m.group(1).strip() if m else ""
        except (OSError, subprocess.SubprocessError):
            return ""
    appdata = os.environ.get("APPDATA") or str(Path.home() / ("Library/Application Support" if sys.platform == "darwin" else ".config"))
    try:
        return str(json.loads((Path(appdata) / "sloth" / "variables.json").read_text(encoding="utf-8")).get(nombre) or "")
    except (OSError, ValueError):
        return ""


_claves: dict[str, str] = {}


def clave(fuente: str) -> str:
    """La clave de `fuente`: la del entorno si viene (aunque sea vacía: así se apaga en una prueba) o la de Sloth."""
    if fuente not in _claves:
        nombre = VARIABLES[fuente]
        _claves[fuente] = (os.environ[nombre] if nombre in os.environ else _de_sloth(nombre)).strip()
    return _claves[fuente]


def fuentes(pedida: str | None = None) -> list[str]:
    """Las fuentes con clave, Pexels primero (más clips verticales); con `pedida`, solo esa si tiene."""
    return [f for f in (([pedida] if pedida else []) or list(VARIABLES)) if clave(f)]


_avisado = False


def avisar_sin_clave(decir=None) -> None:
    """Una sola vez por proceso: sin llave, los momentos con `stock` siguen con lo que el estilo ya hacía."""
    global _avisado
    if not _avisado:
        _avisado = True
        (decir or (lambda t: print("  " + t, flush=True)))(
            f"sin llave de Pexels ni de Pixabay: lo que pide `stock` sigue con lo de siempre del estilo (la llave gratis va en {DONDE})")


def cache() -> Path:
    """La caché de todos los videos: Windows, %LOCALAPPDATA%; Mac, ~/Library/Caches; Linux, ~/.cache. `SLOTH_STOCK_CACHE` la cambia."""
    if os.environ.get("SLOTH_STOCK_CACHE"):
        return Path(os.environ["SLOTH_STOCK_CACHE"])
    if sys.platform == "win32" and os.environ.get("LOCALAPPDATA"):
        return Path(os.environ["LOCALAPPDATA"]) / "sloth-stock"
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Caches" / "sloth-stock"
    return Path(os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache") / "sloth-stock"


def _guardar(archivo: Path, datos) -> None:
    """Un JSON entero o nada: temporal y reemplazo."""
    archivo.parent.mkdir(parents=True, exist_ok=True)
    tmp = archivo.with_name(f"{archivo.name}.{os.getpid()}.{threading.get_ident()}.tmp")
    tmp.write_text(json.dumps(datos, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    os.replace(tmp, archivo)


def _leer(archivo: Path, defecto):
    try:
        return json.loads(archivo.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return defecto


# ------------------------------------------------------------------ el límite de pedidos
_hilos = threading.Lock()


class _Cerrojo:
    """Un cerrojo entre procesos (un archivo que se crea o no): los videos de un lote buscan a la vez."""

    def __init__(self, archivo: Path):
        self.archivo = archivo

    def __enter__(self):
        self.archivo.parent.mkdir(parents=True, exist_ok=True)
        hasta = time.time() + 15
        while True:
            try:
                os.close(os.open(self.archivo, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
                return self
            except FileExistsError:
                try:
                    # El de un proceso que murió con él tomado.
                    if time.time() - self.archivo.stat().st_mtime > 15:
                        self.archivo.unlink(missing_ok=True)
                        continue
                except OSError:
                    pass
                if time.time() > hasta:
                    return self
                time.sleep(0.05)

    def __exit__(self, *_):
        self.archivo.unlink(missing_ok=True)


def turno(fuente: str, ahora=time.time, dormir=time.sleep) -> None:
    """Espera su turno para una búsqueda en `fuente`, o dice cuándo volver si falta más de un minuto."""
    cuantos, ventana = LIMITES[fuente]
    archivo = cache() / "limites.json"
    while True:
        with _hilos, _Cerrojo(cache() / "limites.lock"):
            todo = _leer(archivo, {})
            f = todo.get(fuente) or {}
            t = ahora()
            pedidos = [p for p in f.get("pedidos", []) if t - p < ventana]
            espera = max(0.0, float(f.get("hasta", 0)) - t)
            if len(pedidos) >= cuantos:
                espera = max(espera, pedidos[0] + ventana - t)
            if espera <= 0:
                pedidos.append(t)
                todo[fuente] = {"pedidos": pedidos, **({"hasta": f["hasta"]} if f.get("hasta", 0) > t else {})}
                _guardar(archivo, todo)
                return
        if espera > ESPERA_MAXIMA:
            raise Falla(f"llegaste al límite de búsquedas de {NOMBRES[fuente]} ({cuantos} cada "
                        f"{'hora' if ventana >= 3600 else 'minuto'}): vuelve en {max(1, round(espera / 60))} min")
        dormir(espera + 0.05)


def _bloquear(fuente: str, segundos: float) -> None:
    """La API dijo que ya no quedan pedidos (429 o `remaining` en 0): nadie le pregunta hasta que se reinicie."""
    with _hilos, _Cerrojo(cache() / "limites.lock"):
        archivo = cache() / "limites.json"
        todo = _leer(archivo, {})
        todo.setdefault(fuente, {})["hasta"] = time.time() + max(1.0, segundos)
        _guardar(archivo, todo)


# ------------------------------------------------------------------ las búsquedas
def _base(fuente: str) -> str:
    """Las direcciones de las APIs; las pruebas ponen las suyas (`SLOTH_STOCK_PEXELS`, `SLOTH_STOCK_PIXABAY`)."""
    if fuente == "pexels":
        return os.environ.get("SLOTH_STOCK_PEXELS", "https://api.pexels.com").rstrip("/")
    return os.environ.get("SLOTH_STOCK_PIXABAY", "https://pixabay.com/api").rstrip("/")


def _pedir_api(fuente: str, ruta: str, params: dict) -> dict:
    """Una búsqueda, o la guardada si no tiene un día. Sin la clave en ningún mensaje."""
    llave = clave(fuente)
    huella = hashlib.sha1(json.dumps([fuente, ruta, params], sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:20]
    guardada = cache() / "busquedas" / f"{huella}.json"
    g = _leer(guardada, None)
    if g and time.time() - g.get("t", 0) < UN_DIA:
        return g["datos"]
    turno(fuente)
    q = dict(params)
    cabeceras = dict(AGENTE)
    if fuente == "pexels":
        cabeceras["Authorization"] = llave
    else:
        q["key"] = llave
    url = f"{_base(fuente)}{ruta}?{urllib.parse.urlencode(q)}"
    nombre = NOMBRES[fuente]
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=cabeceras), timeout=30) as r:
            datos = json.loads(r.read() or b"{}")
            restan = r.headers.get("X-Ratelimit-Remaining") or r.headers.get("X-RateLimit-Remaining")
            reinicio = r.headers.get("X-Ratelimit-Reset") or r.headers.get("X-RateLimit-Reset")
    except urllib.error.HTTPError as e:
        texto = (e.read() or b"")[:300].decode("utf-8", "replace")
        if e.code == 429:
            _bloquear(fuente, 60 if fuente == "pixabay" else 600)
            raise Falla(f"{nombre} dice que llegaste a su límite de búsquedas: vuelve a intentarlo en un rato") from None
        if e.code in (401, 403) or "key" in texto.lower():
            raise Falla(f"{nombre} no aceptó tu llave: revísala en {DONDE}") from None
        raise Falla(f"{nombre} respondió {e.code}") from None
    except (urllib.error.URLError, TimeoutError, ConnectionError, ValueError):
        raise Falla(f"no contesta {nombre} (¿hay internet?)") from None
    if restan is not None and restan.strip() == "0" and reinicio:
        try:
            r = float(reinicio)
            # Pexels da el segundo Unix del reinicio; Pixabay, los segundos que faltan.
            _bloquear(fuente, r - time.time() if r > 1e9 else r)
        except ValueError:
            pass
    _guardar(guardada, {"t": time.time(), "datos": datos})
    return datos


def _orientacion(ancho: int, alto: int) -> str:
    return "vertical" if alto > ancho * 1.05 else "horizontal" if ancho > alto * 1.05 else "cuadrada"


def _de_pexels(datos: dict, tipo: str) -> list[dict]:
    lic, lic_url = LICENCIAS["pexels"]
    sale = []
    if tipo == "foto":
        for p in datos.get("photos") or []:
            w, h = int(p.get("width") or 0), int(p.get("height") or 0)
            original = (p.get("src") or {}).get("original")
            if not original:
                continue
            # El lado largo a 2400 px: alcanza para 1080×1920 sin bajar el original de 6000.
            url = f"{original}?auto=compress&cs=tinysrgb&{'h' if h > w else 'w'}=2400"
            sale.append({"id": f"pexels:foto:{p['id']}", "fuente": "pexels", "tipo": "foto", "ancho": w, "alto": h,
                         "url": url, "ext": ".jpg", "autor": p.get("photographer") or "", "autor_url": p.get("photographer_url") or "",
                         "pagina": p.get("url") or "", "descripcion": p.get("alt") or "", "licencia": lic, "licencia_url": lic_url})
        return sale
    for v in datos.get("videos") or []:
        archivos = [f for f in v.get("video_files") or [] if (f.get("file_type") or "").endswith("mp4") and f.get("link") and f.get("width")]
        if not archivos:
            continue
        sale.append({"id": f"pexels:clip:{v['id']}", "fuente": "pexels", "tipo": "clip", "ancho": int(v.get("width") or 0),
                     "alto": int(v.get("height") or 0), "duracion": float(v.get("duration") or 0),
                     "archivos": [{"url": f["link"], "ancho": int(f["width"]), "alto": int(f.get("height") or 0)} for f in archivos],
                     "ext": ".mp4", "autor": (v.get("user") or {}).get("name") or "", "autor_url": (v.get("user") or {}).get("url") or "",
                     "pagina": v.get("url") or "", "descripcion": "", "licencia": lic, "licencia_url": lic_url})
    return sale


def _de_pixabay(datos: dict, tipo: str) -> list[dict]:
    lic, lic_url = LICENCIAS["pixabay"]
    sale = []
    for h in datos.get("hits") or []:
        autor = h.get("user") or ""
        comun = {"fuente": "pixabay", "tipo": tipo, "autor": autor, "pagina": h.get("pageURL") or "",
                 "autor_url": f"https://pixabay.com/users/{autor}-{h.get('user_id')}/" if autor and h.get("user_id") else "",
                 "descripcion": h.get("tags") or "", "licencia": lic, "licencia_url": lic_url}
        if tipo == "foto":
            url = h.get("largeImageURL") or h.get("webformatURL")
            if url:
                sale.append({**comun, "id": f"pixabay:foto:{h['id']}", "ancho": int(h.get("imageWidth") or 0),
                             "alto": int(h.get("imageHeight") or 0), "url": url, "ext": ".jpg"})
            continue
        archivos = [{"url": f["url"], "ancho": int(f.get("width") or 0), "alto": int(f.get("height") or 0)}
                    for f in (h.get("videos") or {}).values() if isinstance(f, dict) and f.get("url") and f.get("width")]
        if archivos:
            grande = max(archivos, key=lambda f: f["ancho"] * f["alto"])
            sale.append({**comun, "id": f"pixabay:clip:{h['id']}", "ancho": grande["ancho"], "alto": grande["alto"],
                         "duracion": float(h.get("duration") or 0), "archivos": archivos, "ext": ".mp4"})
    return sale


def buscar(texto: str, tipo: str = "clip", orientacion: str | None = None, dura: float = 0, fuente: str | None = None,
           n: int = 10) -> list[dict]:
    """
    Lo que hay de `texto` (en español), ya filtrado: de la orientación pedida (`vertical`, `horizontal` o None para
    cualquiera) y, en clips, de `dura` segundos o más. Primero lo de Pexels y luego lo de Pixabay. Sin llave, Falla.
    """
    texto = " ".join(texto.split())[:100]
    if not texto:
        raise Falla("falta qué buscar")
    if tipo not in ("foto", "clip"):
        raise Falla("el tipo es `foto` o `clip`")
    con = fuentes(fuente)
    if not con:
        raise Falla(f"sin llave de {NOMBRES.get(fuente or '', 'Pexels ni de Pixabay')}: ponla gratis en {DONDE}")
    todos, fallas = [], []
    for f in con:
        try:
            if f == "pexels":
                params = {"query": texto, "per_page": 30, "locale": "es-ES"}
                if orientacion:
                    params["orientation"] = "portrait" if orientacion == "vertical" else "landscape"
                todos += _de_pexels(_pedir_api(f, "/v1/search" if tipo == "foto" else "/videos/search", params), tipo)
            else:
                params = {"q": texto, "lang": "es", "safesearch": "true", "per_page": 30}
                if tipo == "foto":
                    params["image_type"] = "photo"
                    if orientacion:
                        params["orientation"] = orientacion
                else:
                    params["video_type"] = "film"
                todos += _de_pixabay(_pedir_api(f, "/" if tipo == "foto" else "/videos/", params), tipo)
        except Falla as e:
            fallas.append(str(e))
    sale = [c for c in todos if (not orientacion or _orientacion(c["ancho"], c["alto"]) == orientacion)
            and (tipo == "foto" or c.get("duracion", 0) >= dura)]
    if not sale and fallas and len(fallas) == len(con):
        raise Falla("; ".join(fallas))
    return sale[:n]


# ------------------------------------------------------------------ bajar, una sola vez
def _archivo_de(c: dict, lado: int) -> str:
    """De un clip, el archivo más chico cuyo lado corto llegue a `lado` (o el más grande si ninguno llega)."""
    if c["tipo"] == "foto":
        return c["url"]
    archivos = sorted(c["archivos"], key=lambda f: f["ancho"] * f["alto"])
    return next((f["url"] for f in archivos if min(f["ancho"], f["alto"]) >= lado), archivos[-1]["url"])


def _nombre(id_: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", id_.lower()).strip("-")


def bajar(c: dict, lado: int = 1080) -> Path:
    """El archivo de `c` en la caché, bajado solo la primera vez (por su id). Junto, su ficha con el crédito."""
    carpeta = cache() / "archivos"
    destino = carpeta / f"{_nombre(c['id'])}{c['ext']}"
    ficha = destino.with_suffix(".json")
    if destino.is_file() and destino.stat().st_size > 0:
        if not ficha.exists():
            _guardar(ficha, {k: v for k, v in c.items() if k != "archivos"})
        return destino
    carpeta.mkdir(parents=True, exist_ok=True)
    tmp = destino.with_name(f"{destino.name}.{os.getpid()}.{threading.get_ident()}.parte")
    try:
        with urllib.request.urlopen(urllib.request.Request(_archivo_de(c, lado), headers=AGENTE), timeout=120) as r, open(tmp, "wb") as f:
            shutil.copyfileobj(r, f, 1 << 20)
        vacio = tmp.stat().st_size == 0
        if not vacio:
            os.replace(tmp, destino)
    except (urllib.error.URLError, TimeoutError, ConnectionError, OSError):
        tmp.unlink(missing_ok=True)
        raise Falla(f"no se pudo bajar {c['id']} de {NOMBRES[c['fuente']]}") from None
    if vacio:
        tmp.unlink(missing_ok=True)
        raise Falla(f"{NOMBRES[c['fuente']]} dio un archivo vacío ({c['id']})")
    _guardar(ficha, {k: v for k, v in c.items() if k != "archivos"})
    return destino


# ------------------------------------------------------------------ el pedido de un momento
PALABRAS = {"vertical": ("orientacion", "vertical"), "horizontal": ("orientacion", "horizontal"),
            "foto": ("tipo", "foto"), "imagen": ("tipo", "foto"), "clip": ("tipo", "clip"), "video": ("tipo", "clip"),
            "pexels": ("fuente", "pexels"), "pixabay": ("fuente", "pixabay")}


def entender(pedido, tipo: str = "clip", orientacion: str | None = None) -> dict:
    """
    `"tráiler de café en la calle, vertical"` o `{"buscar": …, "tipo", "orientacion", "fuente"}` → lo que se busca. Lo
    que no diga, de `tipo` y `orientacion` (lo del estilo y el formato del video).
    """
    if isinstance(pedido, dict):
        texto = str(pedido.get("buscar") or pedido.get("texto") or "")
        sale = {"texto": texto, "tipo": pedido.get("tipo") or tipo, "orientacion": pedido.get("orientacion") or orientacion,
                "fuente": pedido.get("fuente")}
    else:
        sale = {"texto": "", "tipo": tipo, "orientacion": orientacion, "fuente": None}
        resto = []
        for parte in str(pedido).split(","):
            palabra = parte.strip().lower()
            if palabra in PALABRAS:
                k, v = PALABRAS[palabra]
                sale[k] = v
            elif parte.strip():
                resto.append(parte.strip())
        sale["texto"] = ", ".join(resto)
    sale["texto"] = " ".join(sale["texto"].split())
    return sale


def errores_del_pedido(pedido) -> list[str]:
    """Lo que se puede decir de un `stock` sin preguntar a nadie (para el `--revisa`)."""
    if not isinstance(pedido, (str, dict)):
        return ["`stock` es un texto («tráiler de café en la calle, vertical») o un objeto con `buscar`"]
    p = entender(pedido)
    errores = []
    if not p["texto"]:
        errores.append("`stock` no dice qué buscar")
    if p["tipo"] not in ("foto", "clip"):
        errores.append("el `tipo` de `stock` es foto o clip")
    if p["orientacion"] not in (None, "vertical", "horizontal"):
        errores.append("la `orientacion` de `stock` es vertical u horizontal")
    if p["fuente"] not in (None, "pexels", "pixabay"):
        errores.append("la `fuente` de `stock` es pexels o pixabay")
    return errores


_creditos = threading.Lock()


def _anotar(raiz: Path, pedido: str, texto: str, c: dict, archivo: Path) -> None:
    """El crédito, en `creditos-stock.json` y `CREDITOS.md` de la carpeta del video: quién, de dónde y con qué licencia."""
    with _creditos:
        lista = _leer(raiz / "creditos-stock.json", [])
        lista = [x for x in lista if x.get("pedido") != pedido]
        lista.append({"pedido": pedido, "busca": texto, "id": c["id"], "fuente": NOMBRES[c["fuente"]], "tipo": c["tipo"], "autor": c.get("autor", ""),
                      "autor_url": c.get("autor_url", ""), "pagina": c.get("pagina", ""), "licencia": c.get("licencia", ""),
                      "licencia_url": c.get("licencia_url", ""), "archivo": archivo.name})
        _guardar(raiz / "creditos-stock.json", lista)
        por_fuente: dict[str, list[str]] = {}
        for x in lista:
            if x["autor"] and x["autor"] not in por_fuente.setdefault(x["fuente"], []):
                por_fuente[x["fuente"]].append(x["autor"])
        linea = "; ".join(f"{', '.join(a) or 'varios'} en {f}" for f, a in por_fuente.items())
        md = ["# Créditos del material de stock", "",
              "Fotos y videos de [Pexels](https://www.pexels.com) y [Pixabay](https://pixabay.com). Sus licencias dejan usarlos "
              "gratis, también en videos con publicidad; piden nombrar a quien los hizo cuando se pueda. Para la descripción:", "",
              f"> Fotos y videos: {linea}.", "",
              "| Qué | Tipo | Autor | Dónde | Licencia |", "|---|---|---|---|---|"]
        for x in lista:
            autor = f"[{x['autor']}]({x['autor_url']})" if x["autor_url"] else x["autor"]
            md.append(f"| {x.get('busca') or x['pedido']} | {x['tipo']} | {autor} | [{x['fuente']}]({x['pagina']}) | [{x['licencia']}]({x['licencia_url']}) |")
        (raiz / "CREDITOS.md").write_text("\n".join(md) + "\n", encoding="utf-8", newline="\n")


def traer(raiz: Path, pedido, tipo: str = "clip", orientacion: str | None = None, dura: float = 0, lado: int = 1080) -> dict:
    """
    Lo que pide `pedido` para el video de `raiz`, ya en la caché: `{"archivo": Path, "tipo", "credito": {…}}`. Con la
    misma frase da lo mismo que la vez anterior (sin buscar); otra frase no repite lo que el video ya usa. Si no hay
    clip que alcance, da una foto. Sin llave, Falla.
    """
    p = entender(pedido, tipo, orientacion)
    if errores := errores_del_pedido(pedido):
        raise Falla("; ".join(errores))
    llave = json.dumps([p["texto"], p["tipo"], p["orientacion"], p["fuente"]], ensure_ascii=False)
    creditos = _leer(raiz / "creditos-stock.json", [])
    antes = next((x for x in creditos if x.get("pedido") == llave), None)
    if antes:
        ficha = _leer(cache() / "archivos" / f"{_nombre(antes['id'])}.json", None)
        archivo = cache() / "archivos" / f"{_nombre(antes['id'])}{(ficha or {}).get('ext', '')}"
        if ficha and archivo.is_file():
            return {"archivo": archivo, "tipo": ficha["tipo"], "credito": ficha}
    usados = {x.get("id") for x in creditos if x.get("pedido") != llave}
    candidatos = buscar(p["texto"], p["tipo"], p["orientacion"], dura, p["fuente"], 30)
    # Sin clip de esa orientación, uno de la otra (se recorta al cuadro, como todo clip); sin clip, una foto.
    if not candidatos and p["tipo"] == "clip" and p["orientacion"]:
        candidatos = buscar(p["texto"], "clip", None, dura, p["fuente"], 30)
    if not candidatos and p["tipo"] == "clip":
        candidatos = buscar(p["texto"], "foto", p["orientacion"], 0, p["fuente"], 30)
    if not candidatos:
        raise Falla(f"no hay {'clips' if p['tipo'] == 'clip' else 'fotos'} de «{p['texto']}»"
                    + (f" {p['orientacion']}es" if p["orientacion"] else "") + " en "
                    + " ni en ".join(NOMBRES[f] for f in fuentes(p["fuente"])) + ": dilo con otras palabras (en inglés suele haber más)")
    c = next((x for x in candidatos if x["id"] not in usados), candidatos[0])
    archivo = bajar(c, lado)
    _anotar(raiz, llave, p["texto"], c, archivo)
    return {"archivo": archivo, "tipo": c["tipo"], "credito": {k: v for k, v in c.items() if k != "archivos"}}


def _duracion(archivo: Path) -> float:
    try:
        r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(archivo)],
                           capture_output=True, text=True, timeout=30)
        return float(r.stdout.strip() or 0)
    except (OSError, ValueError, subprocess.SubprocessError):
        return 0.0


def recortar(origen: Path, salida: Path, segundos: float, ancho: int, alto: int) -> Path:
    """Un clip al largo del momento y al tamaño del video (lo llena y recorta lo que sobra), sin audio, a 30 cuadros."""
    if salida.is_file() and salida.stat().st_size > 0:
        return salida
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from sloth import ffmpeg_h264
    total = _duracion(origen)
    # Nunca su primer cuadro (los de banco abren con un fundido): un quinto adentro, sin pasarse de lo que dura.
    desde = 0.0 if not total else max(0.0, min(total * 0.2, total - segundos - 0.1))
    vuelta = ["-stream_loop", "-1"] if total and total < segundos else []
    filtro = f"scale={ancho}:{alto}:force_original_aspect_ratio=increase,crop={ancho}:{alto},fps=30,setsar=1,format=yuv420p"
    salida.parent.mkdir(parents=True, exist_ok=True)
    tmp = salida.with_name(salida.stem + ".parte.mp4")
    ffmpeg_h264(lambda h264: [*vuelta, "-ss", f"{desde:.2f}", "-i", str(origen), "-t", f"{segundos:.2f}", "-an", "-vf", filtro,
                              *h264, "-movflags", "+faststart", str(tmp)], crf=18)
    os.replace(tmp, salida)
    return salida


def para_momento(raiz: Path, pedido, segundos: float, ancho: int, alto: int, carpeta: Path | None = None,
                 tipo: str = "clip", decir=None) -> dict | None:
    """
    Lo que un momento pide en `stock`, listo para meterlo como cualquier otro material: el clip recortado a `segundos` y
    a `ancho`×`alto`, o la foto tal cual (cada estilo la encuadra), en `carpeta` (por omisión `<raiz>/stock`).
    Devuelve `{"archivo": Path, "tipo", "credito"}`, o None sin llave (y lo dice una vez). Lo demás que falle, Falla.
    """
    if not fuentes():
        avisar_sin_clave(decir)
        return None
    vertical = alto > ancho
    p = entender(pedido, tipo, "vertical" if vertical else "horizontal")
    t = traer(raiz, pedido, p["tipo"], p["orientacion"], segundos, lado=min(ancho, alto))
    carpeta = carpeta or raiz / "stock"
    carpeta.mkdir(parents=True, exist_ok=True)
    base = _nombre(t["credito"]["id"])
    if t["tipo"] == "clip":
        salida = carpeta / f"{base}-{ancho}x{alto}-{round(segundos * 10)}.mp4"
        recortar(t["archivo"], salida, segundos, ancho, alto)
    else:
        salida = carpeta / f"{base}{t['archivo'].suffix}"
        if not salida.exists():
            shutil.copyfile(t["archivo"], salida)
    return {**t, "archivo": salida}


# ------------------------------------------------------------------ desde la terminal
def _opcion(args: list[str], nombre: str) -> str | None:
    if nombre not in args:
        return None
    i = args.index(nombre)
    if i + 1 >= len(args):
        sys.exit(__doc__)
    valor = args[i + 1]
    del args[i:i + 2]
    return valor


def main(args: list[str]) -> None:
    if not args:
        sys.exit(__doc__)
    accion = args.pop(0)
    if accion == "estado":
        con = fuentes()
        print(f"Con llave: {', '.join(NOMBRES[f] for f in con)}" if con else f"Sin llave de Pexels ni de Pixabay: la llave gratis va en {DONDE}")
        return
    tipo = "foto" if "--foto" in args else "clip"
    orientacion = "vertical" if "--vertical" in args else "horizontal" if "--horizontal" in args else None
    args = [a for a in args if a not in ("--foto", "--clip", "--vertical", "--horizontal")]
    dura = float(_opcion(args, "--dura") or 0)
    fuente = _opcion(args, "--fuente")
    n = int(_opcion(args, "--n") or 8)
    if fuente not in (None, "pexels", "pixabay"):
        sys.exit(__doc__)
    if accion == "buscar" and len(args) == 1:
        for c in buscar(args[0], tipo, orientacion, dura, fuente, n):
            extra = f" {c['duracion']:.0f} s" if c["tipo"] == "clip" else ""
            print(f"{c['id']}  {c['ancho']}x{c['alto']}{extra}  {c['autor']}  {c['pagina']}")
        return
    if accion == "bajar" and len(args) == 2:
        raiz = Path(args[1]).resolve()
        pedido = {"buscar": args[0], "tipo": tipo, "orientacion": orientacion, "fuente": fuente}
        t = traer(raiz, pedido, tipo, orientacion, dura)
        destino = raiz / "stock" / t["archivo"].name
        destino.parent.mkdir(parents=True, exist_ok=True)
        if not destino.exists():
            shutil.copyfile(t["archivo"], destino)
        print(destino)
        return
    sys.exit(__doc__)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    try:
        main(sys.argv[1:])
    except Falla as e:
        print(f"stock: {e}", file=sys.stderr)
        sys.exit(1)
