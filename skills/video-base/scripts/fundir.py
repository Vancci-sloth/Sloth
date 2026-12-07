"""
Funde una imagen editada por IA sobre su original: solo lo de dentro de las zonas marcadas viene de la editada, y lo
demás queda con los píxeles del original. Así editar varias veces no va gastando el fondo (cada edición redibuja la
imagen entera, y la siguiente parte de esa).

    python -B fundir.py <original> <editada> <salida> --plan='{"modo":"zonas","zonas":[[[x,y],...]],"conservar":[...]}'

Los puntos van en % desde la esquina de arriba a la izquierda. `modo: "zonas"` toma de la editada solo esas zonas;
`modo: "resto"` toma todo menos lo de `conservar`. Sale con código 3, sin escribir nada, si las dos imágenes no tienen
la misma proporción (la IA reencuadró: fundirlas las descuadraría). Solo usa Pillow.
"""

import json
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps, ImageStat

NO_ENCAJA = 3


def mascara(tamano, zonas) -> Image.Image:
    m = Image.new("L", tamano, 0)
    dibujo = ImageDraw.Draw(m)
    ancho, alto = tamano
    for zona in zonas:
        puntos = [(x * ancho / 100, y * alto / 100) for x, y in zona]
        if len(puntos) >= 3:
            dibujo.polygon(puntos, fill=255)
    return m


def igualar(editada: Image.Image, original: Image.Image, fuera: Image.Image) -> Image.Image:
    """Lleva el color de la editada al del original, medido donde no se pidió ningún cambio: sin esto la unión se nota."""
    if fuera.getextrema()[1] == 0:
        return editada
    de, a = ImageStat.Stat(editada, fuera), ImageStat.Stat(original, fuera)
    canales = []
    for canal, media_de, desv_de, media_a, desv_a in zip(editada.split(), de.mean, de.stddev, a.mean, a.stddev):
        ganancia = min(1.25, max(0.8, desv_a / desv_de)) if desv_de > 1 else 1
        canales.append(canal.point([max(0, min(255, round((v - media_de) * ganancia + media_a))) for v in range(256)]))
    return Image.merge("RGB", canales)


def fundir(original: Path, editada: Path, salida: Path, plan: dict) -> int:
    with Image.open(original) as archivo:
        base = ImageOps.exif_transpose(archivo).convert("RGB")
    with Image.open(editada) as archivo:
        nueva = ImageOps.exif_transpose(archivo).convert("RGB")
    if abs(base.width / base.height - nueva.width / nueva.height) > 0.02:
        return NO_ENCAJA
    # Se trabaja al tamaño del original: lo de fuera no se reescala nunca.
    if nueva.size != base.size:
        nueva = nueva.resize(base.size, Image.LANCZOS)
    lado = min(base.size)
    borde = max(4, round(lado * 0.012))
    conservar = mascara(base.size, plan.get("conservar") or [])
    if plan.get("modo") == "resto":
        toma = ImageChops.invert(conservar.filter(ImageFilter.GaussianBlur(max(1, borde / 3))))
    else:
        zonas = mascara(base.size, plan.get("zonas") or [])
        # Un poco más allá del trazo y con el borde difuminado: el cambio entra sin costura.
        zonas = zonas.filter(ImageFilter.MaxFilter(borde * 2 + 1)).filter(ImageFilter.GaussianBlur(borde * 0.75))
        toma = ImageChops.multiply(zonas, ImageChops.invert(conservar.filter(ImageFilter.GaussianBlur(max(1, borde / 3)))))
    if toma.getextrema()[1] == 0:
        return NO_ENCAJA
    fuera = toma.point(lambda v: 255 if v < 8 else 0)
    nueva = igualar(nueva, base, fuera)
    resultado = Image.composite(nueva, base, toma)
    if salida.suffix.lower() == ".png":
        resultado.save(salida, "PNG")
    else:
        resultado.save(salida, "JPEG", quality=95, subsampling=0)
    return 0


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    plan = next((json.loads(a.split("=", 1)[1]) for a in sys.argv[1:] if a.startswith("--plan=")), None)
    if len(args) != 3 or not isinstance(plan, dict):
        sys.exit(__doc__)
    sys.exit(fundir(Path(args[0]), Path(args[1]), Path(args[2]), plan))
