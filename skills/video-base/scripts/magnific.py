"""
Magnific con la llave del usuario (Opciones → Voz e imágenes → Magnific), por la API de Sloth (`SLOTH_URL`): subir la
resolución de una imagen o de un video, o crear una imagen con Mystic. Gasta créditos de su cuenta de Magnific: úsalo
solo cuando el usuario lo pida (FLOW.md, «Magnific»).

    python -B -X utf8 magnific.py estado
    python -B -X utf8 magnific.py imagen <entrada.png|jpg> <salida> [--escala 2|4]
    python -B -X utf8 magnific.py mystic "<prompt en inglés>" <salida> [--formato 1:1|9:16|16:9|4:3|3:4]
    python -B -X utf8 magnific.py video <entrada.mp4> <salida.mp4> [--resolucion 1k|2k|4k]

La imagen sale tal cual la da Magnific (PNG o JPG, sea cual sea la extensión de `<salida>`): si tu paso pide PNG, pásala
por FFmpeg. El video lo sirve Sloth un rato por un enlace temporal para que Magnific lo baje, y tarda minutos. Si
`<salida>` ya existe, no lo pide otra vez. Sale con 0 y la ruta si lo dejó, y con 1 y el motivo en una línea si no
(sin llave, sin créditos, Sloth cerrado).
"""

import json
import os
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

URL = os.environ.get("SLOTH_URL", "http://127.0.0.1:4848").rstrip("/")
# Lo más que se espera: una imagen tarda segundos; un video, minutos.
TOPES = {"imagen": 20 * 60, "mystic": 20 * 60, "video": 4 * 60 * 60}


class Falla(Exception):
    pass


def opcion(args: list[str], nombre: str, defecto: str = "") -> str:
    valor = defecto
    while nombre in args:
        i = args.index(nombre)
        if i + 1 >= len(args):
            sys.exit(__doc__)
        valor = args[i + 1]
        del args[i:i + 2]
    return valor


def pedir(ruta: str, datos: dict | None = None, espera: float = 15) -> dict:
    req = urllib.request.Request(URL + ruta, data=json.dumps(datos).encode() if datos is not None else None,
                                 headers={"content-type": "application/json"}, method="POST" if datos is not None else "GET")
    try:
        with urllib.request.urlopen(req, timeout=espera) as r:
            return json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        if e.code == 404 and ruta in ("/api/magnific", "/api/magnific/trabajos"):
            raise Falla("esta Sloth aún no trae Magnific")
        try:
            raise Falla(json.loads(e.read()).get("error") or f"Sloth respondió {e.code}")
        except ValueError:
            raise Falla(f"Sloth respondió {e.code}")
    except (urllib.error.URLError, TimeoutError, ConnectionError):
        raise Falla(f"no contesta Sloth en {URL}")


def hacer(tipo: str, datos: dict) -> dict:
    t = pedir("/api/magnific/trabajos", {"tipo": tipo, **datos})
    hasta = time.time() + TOPES[tipo]
    avisado = ""
    while t.get("estado") not in ("lista", "error") and time.time() < hasta:
        if t.get("estado") != avisado:
            avisado = t.get("estado", "")
            print(f"Magnific: {avisado}…", flush=True)
        t = pedir(f"/api/magnific/trabajos/{t['id']}?esperar=45", espera=60)
    if t.get("estado") == "error":
        raise Falla(t.get("error") or "Magnific no lo terminó")
    if t.get("estado") != "lista":
        raise Falla("Magnific no lo terminó a tiempo; sigue en Sloth, vuelve a lanzarlo luego con la misma salida")
    return t


def main(args: list[str]) -> None:
    if not args:
        sys.exit(__doc__)
    accion = args.pop(0)
    if accion == "estado":
        e = pedir("/api/magnific")
        print(f"Magnific conectado (llave …{e.get('final')})" if e.get("conectada") else "Magnific sin conectar: la llave va en Opciones → Voz e imágenes → Magnific")
        return
    escala = opcion(args, "--escala", "2")
    formato = opcion(args, "--formato", "1:1")
    resolucion = opcion(args, "--resolucion", "2k")
    if accion not in ("imagen", "mystic", "video") or len(args) != 2 or escala not in ("2", "4"):
        sys.exit(__doc__)
    primero, salida = args[0], Path(args[1]).resolve()
    if salida.exists() and salida.stat().st_size > 0:
        print(f"Ya estaba: {salida}")
        return
    if accion == "mystic":
        datos = {"prompt": primero, "formato": formato, "salida": str(salida)}
    else:
        entrada = Path(primero).resolve()
        if not entrada.exists():
            raise Falla(f"no encuentro {entrada}")
        datos = {"entrada": str(entrada), "salida": str(salida)}
        if accion == "imagen":
            datos["escala"] = int(escala)
        else:
            datos["resolucion"] = resolucion
    hacer(accion, datos)
    print(salida)


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except Falla as e:
        print(f"magnific: {e}", file=sys.stderr)
        sys.exit(1)
