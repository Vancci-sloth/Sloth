"""
Mide una foto de referencia y la compara con las tomas de `modelos.py revisar`, por silueta. Va aparte de modelos.py
porque usa Pillow; lo llaman `modelos.py medir` y `modelos.py revisar`, y también se puede correr solo.

    python -B -X utf8 comparar.py medir <imagen>
        proporción de la silueta, su perfil en 12 bandas y los colores de una rejilla de 3×3
    python -B -X utf8 comparar.py comparar <referencia> <carpeta de revisión> [--toma <png>]
        prueba cada toma y su espejo, dice cuál se parece más y deja hoja-referencia.png y calco.png
        (la foto en grande con el contorno del modelo encima)
    python -B -X utf8 comparar.py hoja <carpeta de revisión>
        junta las tomas, rotuladas, en hoja.png

La silueta de la referencia sale de su transparencia; si no trae, de rembg (`recorte.py` de video-base); y si rembg
falta, de un relleno desde las esquinas o, si ese no da una figura creíble, de lo que tiene otra viveza de color que el
borde de la foto; solo aciertan con fondo liso o gris (lo avisa: «máscara aproximada»). La de cada
toma es su alfa. Cada toma y su espejo se prueban encajadas por su caja; la que gana se afina (escala y sitio) hasta
coincidir lo más posible, y ese es el parecido que se da y lo que pinta la hoja. Si hay desde-referencia.png (la cámara que se declaró para la foto), es la que se compara, salvo que
otra toma se parezca bastante más (0,05): entonces gana esa, señal de que el modelo o la cámara están girados. Cada orden
acaba con una línea de JSON. El parecido (IoU) va de 0 a 1 y solo mira el contorno: no ve el interior, el color ni el
grosor. Sirve para saber si una corrección acercó o alejó; no aprueba un modelo él solo.
"""

import argparse
import json
import os
import sys
from pathlib import Path

try:
    from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont, ImageOps
except ImportError:
    print("Falta Pillow para medir y comparar imágenes: python -m pip install pillow", file=sys.stderr)
    sys.exit(3)

sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")

# Las tomas de `revisar` (vitrina.mjs), en el orden de la hoja. La arcilla no se compara: es la misma silueta.
TOMAS = ["frente", "tres-cuartos", "perfil", "espalda", "otro-perfil", "arriba", "desde-referencia"]
BANDAS = 12
LADO = 256  # el lienzo donde se comparan las siluetas
PANEL = 512  # cada cuadro de las hojas
# La paleta de Sloth (web/src/styles.css): fondo, texto, coincide, falta y sobra.
FONDO, GRIS, TEXTO, OK, MIEL, MAL = "#1a1a1a", "#404040", "#e6e6e6", "#8fc177", "#f5a524", "#e06c55"


def corta(v: float) -> str:
    """Un parecido con dos decimales, cortado y no redondeado: 0,849 se leía «0.85», que es el criterio de IMAGEN.md."""
    return f"{int(round(v * 1000)) // 10 / 100:.2f}"


def fuente(cuerpo: int) -> ImageFont.ImageFont:
    for nombre in ("segoeui.ttf", "arial.ttf", "Helvetica.ttc", "DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(nombre, cuerpo)
        except OSError:
            pass
    return ImageFont.load_default(cuerpo)


def esquinas(rgb: Image.Image) -> Image.Image:
    """La máscara de respaldo: todo lo que no se alcanza desde las cuatro esquinas por un color parecido al de cada una."""
    marca = (255, 0, 254)
    # En pequeño: el relleno de Pillow va píxel a píxel y la silueta no necesita más.
    lienzo = rgb.copy()
    lienzo.thumbnail((640, 640), Image.LANCZOS)
    w, h = lienzo.size
    for punto in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)):
        if lienzo.getpixel(punto) != marca:
            ImageDraw.floodfill(lienzo, punto, marca, thresh=36)
    r, g, b = lienzo.split()
    fondo = ImageChops.multiply(ImageChops.multiply(r.point(lambda v: 255 * (v == 255)), g.point(lambda v: 255 * (v == 0))), b.point(lambda v: 255 * (v == 254)))
    return ImageChops.invert(fondo).resize(rgb.size, Image.LANCZOS)


def por_color(rgb: Image.Image) -> Image.Image:
    """
    El segundo respaldo, para un fondo gris con degradado y sombra en el piso (una ilustración de estudio), donde el
    relleno desde las esquinas se queda corto o se cuela: es figura lo que tiene otra viveza de color que el borde de la
    foto. Una sombra es gris como el fondo y queda fuera; un sujeto gris sobre fondo gris no lo separa.
    """
    lienzo = rgb.copy()
    lienzo.thumbnail((640, 640), Image.LANCZOS)
    w, h = lienzo.size
    viveza = lienzo.filter(ImageFilter.GaussianBlur(1.5)).convert("HSV").getchannel("S")
    px = viveza.load()
    borde = sorted([px[x, y] for x in range(w) for y in (0, h - 1)] + [px[x, y] for y in range(h) for x in (0, w - 1)])
    fondo = borde[len(borde) // 2]
    m = viveza.point(lambda v: 255 if abs(v - fondo) > 30 else 0).filter(ImageFilter.MedianFilter(7))
    # Los huecos de dentro (una panza en sombra, casi sin color) se tapan: el fondo es solo lo que se alcanza desde fuera.
    marco = ImageOps.expand(Image.merge("RGB", (m, m, m)), 1, (0, 0, 0))
    ImageDraw.floodfill(marco, (0, 0), (255, 0, 254), thresh=0)
    r, g, _ = marco.split()
    return ImageChops.invert(ImageChops.multiply(r, ImageChops.invert(g))).crop((1, 1, w + 1, h + 1)).resize(rgb.size, Image.LANCZOS)


def creible(mascara: Image.Image) -> bool:
    """Si una máscara de respaldo parece una figura: ni casi nada ni casi todo, y sin tocar tres lados de la foto."""
    m = mascara.point(lambda v: 255 if v > 64 else 0)
    caja = m.getbbox()
    if not caja:
        return False
    w, h = m.size
    toca = (caja[0] <= 1) + (caja[1] <= 1) + (caja[2] >= w - 1) + (caja[3] >= h - 1)
    return 0.02 < cuenta(m) / (w * h) < 0.8 and toca < 3


def recortada(ruta: Path, guarda: Path | None = None) -> tuple[Image.Image, str]:
    """
    La referencia sin fondo (RGBA, cortada a su contenido) y de dónde salió su máscara: «alfa», «rembg» o «aproximada».
    Con `guarda` (una carpeta) el recorte se deja ahí y se reutiliza mientras la foto no cambie: rembg tarda segundos.
    """
    if not ruta.is_file():
        sys.exit(f"No encuentro la imagen {ruta}.")
    previo = guarda / f"recorte-{ruta.stem}.png" if guarda else None
    if previo and previo.exists() and previo.stat().st_mtime >= ruta.stat().st_mtime:
        with Image.open(previo) as im:
            return im.convert("RGBA"), im.info.get("mascara", "rembg")
    with Image.open(ruta) as archivo:
        im = ImageOps.exif_transpose(archivo).convert("RGBA")
    im.thumbnail((1600, 1600), Image.LANCZOS)
    if im.getchannel("A").getextrema()[0] < 10:
        origen = "alfa"
    else:
        try:
            base = Path(os.environ.get("SLOTH_SKILLS") or Path(__file__).resolve().parents[2]) / "video-base" / "scripts"
            sys.path.insert(0, str(base))
            from recorte import alfa  # noqa: PLC0415

            im, origen = alfa(ruta).convert("RGBA"), "rembg"
        except Exception as e:  # noqa: BLE001  rembg sin instalar, sin su modelo o sin red: se sigue con el respaldo
            print(f"aviso: sin rembg ({type(e).__name__}); máscara aproximada, sacada del fondo de la foto. Solo acierta con fondo liso: mira la primera columna de la hoja.", file=sys.stderr)
            rgb = im.convert("RGB")
            mascara = esquinas(rgb)
            if not creible(mascara):
                otra = por_color(rgb)
                mascara = otra if creible(otra) else mascara
            im.putalpha(mascara)
            origen = "aproximada"
            if not creible(mascara):
                print("aviso: la máscara aproximada no separa la figura del fondo (cubre casi toda la foto o casi nada): estas "
                      "medidas y esta comparación NO valen. Hace falta rembg (se instala en Sloth desde la campana de Notificaciones o "
                      "en Opciones → Equipo → Herramientas de video) o una foto con fondo liso o transparente.", file=sys.stderr)
    caja = silueta(im).getbbox()
    if not caja:
        sys.exit(f"No se distingue ninguna figura en {ruta.name}: hace falta una foto con el sujeto separado del fondo.")
    im = im.crop(caja)
    # La aproximada no se guarda: sale rápido, y así el día que esté rembg se usa.
    if previo and origen != "aproximada":
        from PIL.PngImagePlugin import PngInfo  # noqa: PLC0415

        datos = PngInfo()
        datos.add_text("mascara", origen)
        previo.parent.mkdir(parents=True, exist_ok=True)
        im.save(previo, pnginfo=datos)
    return im, origen


def silueta(rgba: Image.Image) -> Image.Image:
    """La máscara en blanco y negro de lo que no es transparente."""
    return rgba.getchannel("A").point(lambda v: 255 if v > 64 else 0)


def encajada(im: Image.Image, lado: int, margen: float = 0.04, modo: str = "L") -> Image.Image:
    """La imagen cortada a su figura, centrada en un cuadrado de `lado` sin deformarla: lo más largo ocupa casi todo."""
    mascara = silueta(im) if im.mode == "RGBA" else im
    caja = mascara.getbbox()
    lienzo = Image.new(modo, (lado, lado), 0)
    if not caja:
        return lienzo
    corte = (im if modo == "RGBA" else mascara).crop(caja)
    k = lado * (1 - 2 * margen) / max(corte.size)
    corte = corte.resize((max(1, round(corte.width * k)), max(1, round(corte.height * k))), Image.LANCZOS)
    donde = ((lado - corte.width) // 2, (lado - corte.height) // 2)
    if modo == "RGBA":
        lienzo.alpha_composite(corte, donde)
    else:
        lienzo.paste(corte.point(lambda v: 255 if v > 127 else 0), donde)
    return lienzo


def cuenta(mascara: Image.Image) -> int:
    return mascara.histogram()[255]


def iou(a: Image.Image, b: Image.Image) -> float:
    """Lo que comparten dos siluetas entre lo que ocupan las dos juntas: 1 si son iguales, 0 si no se tocan."""
    junta = cuenta(ImageChops.lighter(a, b))
    return cuenta(ImageChops.darker(a, b)) / junta if junta else 0.0


def movida(im: Image.Image, escala: float, dx: float, dy: float) -> Image.Image:
    """Un lienzo cuadrado con su figura agrandada `escala` veces desde el centro y corrida (dx, dy) píxeles."""
    lado = im.width
    n = max(1, round(lado * escala))
    lienzo = Image.new(im.mode, (lado, lado), 0)
    lienzo.paste(im.resize((n, n), Image.BILINEAR), (round((lado - n) / 2 + dx), round((lado - n) / 2 + dy)))
    return lienzo.point(lambda v: 255 if v > 127 else 0) if im.mode == "L" else lienzo


def ajuste(a: Image.Image, b: Image.Image) -> tuple[float, float, float, float]:
    """
    Cómo poner la silueta del modelo (b) sobre la de la referencia (a) para que coincidan lo más posible: escala y
    corrimiento, en fracción del lienzo, y el parecido que queda. Encajar las dos por su caja engaña: un solo extremo
    de más (una cola larga, la cabeza baja) descoloca todo lo demás y la diferencia se pinta donde no está.
    """
    def busca(lado: int, escalas: list[float], pasos: list[int], centro: tuple[float, float, float]) -> tuple[float, float, float, float]:
        ra, rb = (m.resize((lado, lado), Image.BILINEAR).point(lambda v: 255 if v > 127 else 0) for m in (a, b))
        mejor = (-1.0, *centro)
        for e in escalas:
            for dx in pasos:
                for dy in pasos:
                    x, y = centro[1] + dx / lado, centro[2] + dy / lado
                    nota = iou(ra, movida(rb, centro[0] * e, x * lado, y * lado))
                    if nota > mejor[0]:
                        mejor = (nota, centro[0] * e, x, y)
        return mejor
    # Primero a lo ancho en pequeño, y luego cada vez más fino alrededor de lo mejor.
    _, e, x, y = busca(96, [1 + 0.03 * i for i in range(-9, 10)], list(range(-14, 15, 2)), (1.0, 0.0, 0.0))
    _, e, x, y = busca(128, [0.98, 0.99, 1.0, 1.01, 1.02], [-2, -1, 0, 1, 2], (e, x, y))
    nota, e, x, y = busca(a.width, [0.995, 1.0, 1.005], [-2, -1, 0, 1, 2], (e, x, y))
    return nota, e, x, y


def bordes(mascara: Image.Image, x0: int, x1: int) -> list[tuple[int, int] | None]:
    """El borde de arriba y el de abajo de la silueta en cada una de las 12 bandas verticales entre x0 y x1."""
    fuera = []
    for i in range(BANDAS):
        a, b = x0 + (x1 - x0) * i // BANDAS, x0 + (x1 - x0) * (i + 1) // BANDAS
        caja = mascara.crop((a, 0, max(b, a + 1), mascara.height)).getbbox()
        fuera.append((caja[1], caja[3]) if caja else None)
    return fuera


def medir(ruta: Path) -> None:
    im, origen = recortada(ruta)
    m = silueta(im)
    w, h = im.size
    perfil = [None if b is None else [round(b[0] / h, 3), round(b[1] / h, 3)] for b in bordes(m, 0, w)]
    # El color mediano de cada celda de una rejilla de 3×3, solo con los píxeles de la figura.
    chica = im.copy()
    chica.thumbnail((180, 180), Image.LANCZOS)
    pixeles, cw, ch = chica.load(), chica.width, chica.height
    colores = []
    for fila in range(3):
        linea = []
        for col in range(3):
            dentro = [pixeles[x, y] for y in range(ch * fila // 3, ch * (fila + 1) // 3) for x in range(cw * col // 3, cw * (col + 1) // 3)]
            dentro = [p for p in dentro if p[3] > 200]
            if len(dentro) < 8:
                linea.append(None)
                continue
            medio = [sorted(p[c] for p in dentro)[len(dentro) // 2] for c in range(3)]
            linea.append("#%02x%02x%02x" % tuple(medio))
        colores.append(linea)
    print(f"{ruta.name}: silueta de {w}×{h} px, ancho/alto {w / h:.2f}, ocupa el {100 * cuenta(m) / (w * h):.0f} % de su caja (máscara: {origen})")
    print("perfil, de izquierda a derecha (0 = arriba, 1 = abajo): " + "  ".join("—" if p is None else f"{p[0]:.2f}–{p[1]:.2f}" for p in perfil))
    print("colores (arriba, medio y abajo; de izquierda a derecha):")
    for linea in colores:
        print("  " + "  ".join(c or "·······" for c in linea))
    print(json.dumps({"ancho_alto": round(w / h, 3), "relleno": round(cuenta(m) / (w * h), 3), "perfil": perfil, "colores": colores, "mascara": origen}, ensure_ascii=False))


def comparar(ruta: Path, carpeta: Path, toma: str | None) -> None:
    ref, origen = recortada(ruta, carpeta)
    tomas = [Path(toma)] if toma else [carpeta / f"{n}.png" for n in TOMAS if (carpeta / f"{n}.png").exists()]
    if not tomas or not all(t.is_file() for t in tomas):
        sys.exit(f"No hay tomas en {carpeta}: corre antes `modelos.py revisar <id>`.")
    a = encajada(ref, LADO)
    notas: dict[str, float] = {}
    mejor: tuple[float, Path, bool] | None = None
    for t in tomas:
        with Image.open(t) as archivo:
            m = encajada(archivo.convert("RGBA"), LADO)
        for espejo in (False, True):
            nota = round(iou(a, ImageOps.mirror(m) if espejo else m), 3)
            notas[t.stem + (" (espejo)" if espejo else "")] = nota
            if mejor is None or nota > mejor[0] + 1e-9:
                mejor = (nota, t, espejo)
    # La toma desde el ángulo declarado de la foto manda mientras no haya otra claramente mejor: es la que hay que corregir.
    propia = carpeta / "desde-referencia.png"
    if not toma and propia in tomas and notas["desde-referencia"] >= mejor[0] - 0.05:
        mejor = (notas["desde-referencia"], propia, False)
    nota, gana, espejo = mejor
    with Image.open(gana) as archivo:
        modelo = archivo.convert("RGBA")
    if espejo:
        modelo = ImageOps.mirror(modelo)
    # Afinada: la escala y el sitio en que el modelo coincide más con la foto, no el de sus cajas.
    nota, escala, corre_x, corre_y = ajuste(a, encajada(modelo, LADO))
    nota = round(nota, 3)
    notas[gana.stem + (" (espejo)" if espejo else "")] = nota
    b = movida(encajada(modelo, LADO), escala, corre_x * LADO, corre_y * LADO)

    # Dónde se separan los contornos, banda por banda, en % del alto de la referencia. Positivo: el modelo llega más arriba.
    junta = ImageChops.lighter(a, b).getbbox()
    alto = a.getbbox()[3] - a.getbbox()[1]
    bandas = []
    for i, (r, m) in enumerate(zip(bordes(a, junta[0], junta[2]), bordes(b, junta[0], junta[2])), 1):
        if r is None and m is None:
            continue
        if r is None or m is None:
            bandas.append({"banda": i, "nota": "sobra en el modelo" if r is None else "falta en el modelo"})
        else:
            bandas.append({"banda": i, "arriba": round(100 * (r[0] - m[0]) / alto), "abajo": round(100 * (r[1] - m[1]) / alto)})

    def frase(d: dict) -> str | None:
        if "nota" in d:
            return f"banda {d['banda']}: {d['nota']}"
        partes = []
        if abs(d["arriba"]) >= 6:
            partes.append(f"por arriba llega un {abs(d['arriba'])} % más {'alto' if d['arriba'] > 0 else 'bajo'}")
        if abs(d["abajo"]) >= 6:
            partes.append(f"por abajo queda un {abs(d['abajo'])} % más {'alto' if d['abajo'] > 0 else 'bajo'}")
        return f"banda {d['banda']}: {' y '.join(partes)}" if partes else None

    desfases = [f for f in map(frase, bandas) if f]

    # La hoja: referencia | modelo | diferencia, con las 12 bandas numeradas en la tercera.
    cabeza, pie = 44, 40
    hoja = Image.new("RGB", (PANEL * 3, cabeza + PANEL + pie), FONDO)
    lapiz = ImageDraw.Draw(hoja)
    puesto = lambda im: movida(im, escala, corre_x * PANEL, corre_y * PANEL)  # noqa: E731
    for i, im in enumerate((encajada(ref, PANEL, modo="RGBA"), puesto(encajada(modelo, PANEL, modo="RGBA")))):
        hoja.paste(im, (PANEL * i, cabeza), im)
    ga, gb = encajada(ref, PANEL), puesto(encajada(modelo, PANEL))
    ambos, solo_ref, solo_modelo = ImageChops.darker(ga, gb), ImageChops.subtract(ga, gb), ImageChops.subtract(gb, ga)
    for mascara, color in ((ambos, OK), (solo_ref, MIEL), (solo_modelo, MAL)):
        hoja.paste(color, (PANEL * 2, cabeza), mascara)
    letra, chica = fuente(22), fuente(15)
    k = PANEL / LADO
    for i in range(BANDAS + 1):
        x = PANEL * 2 + round((junta[0] + (junta[2] - junta[0]) * i / BANDAS) * k)
        lapiz.line((x, cabeza + PANEL - 22, x, cabeza + PANEL - 4), fill=GRIS)
        if i < BANDAS:
            lapiz.text((x + (junta[2] - junta[0]) * k / BANDAS / 2, cabeza + PANEL - 13), str(i + 1), fill=TEXTO, font=chica, anchor="mm")
    nombre = gana.stem + (" en espejo" if espejo else "")
    for i, rotulo in enumerate((f"referencia ({'máscara ' + origen})", f"modelo: {nombre}", f"diferencia · parecido {corta(nota)}".replace(".", ","))):
        lapiz.text((PANEL * i + 14, cabeza / 2), rotulo, fill=TEXTO, font=letra, anchor="lm")
        if i:
            lapiz.line((PANEL * i, 0, PANEL * i, hoja.height), fill=GRIS)
    x = 14
    for color, rotulo in ((OK, "coincide"), (MIEL, "falta en el modelo"), (MAL, "sobra en el modelo")):
        lapiz.rectangle((x, cabeza + PANEL + 12, x + 16, cabeza + PANEL + 28), fill=color)
        lapiz.text((x + 24, cabeza + PANEL + 20), rotulo, fill=TEXTO, font=chica, anchor="lm")
        x += 40 + round(lapiz.textlength(rotulo, font=chica))
    lapiz.text((hoja.width - 14, cabeza + PANEL + 20), "el parecido solo mira el contorno: mira también cada rasgo", fill=TEXTO, font=chica, anchor="rm")
    salida = carpeta / "hoja-referencia.png"
    hoja.save(salida)
    # El calco, en grande: la foto con el contorno del modelo encima (y en rojo lo que el modelo tiene de más). En la hoja,
    # a 512 px, no se distingue qué pata es de quién.
    G = 1024
    calco = Image.new("RGB", (G, G), FONDO)
    foto = encajada(ref, G, modo="RGBA")
    calco.paste(foto, (0, 0), foto)
    suyo = movida(encajada(modelo, G), escala, corre_x * G, corre_y * G)
    calco.paste(MAL, (0, 0), ImageChops.subtract(suyo, encajada(ref, G)).point(lambda v: v // 2))
    calco.paste("#ffffff", (0, 0), ImageChops.subtract(suyo.filter(ImageFilter.MaxFilter(5)), suyo))
    calco.save(carpeta / "calco.png")

    cual = "Desde el ángulo de la foto («desde-referencia»)" if gana == propia else f"La toma que más se parece a {ruta.name} es «{gana.stem}»{' en espejo' if espejo else ''}"
    print(f"{cual}: parecido {corta(nota)} de 1 (máscara de la referencia: {origen}).")
    if not toma:
        print("  todas: " + ", ".join(f"{n} {corta(v)}" for n, v in sorted(notas.items(), key=lambda p: -p[1])[:6]))
    for f in desfases[:6]:
        print("  " + f)
    print(f"hoja: {salida}")
    print(json.dumps({"toma": gana.stem, "espejo": espejo, "iou": round(nota, 3), "mascara": origen, "todas": notas, "bandas": bandas, "hoja": str(salida),
                      "ajuste": {"escala": round(escala, 3), "x": round(corre_x, 3), "y": round(corre_y, 3)}}, ensure_ascii=False))


def hoja(carpeta: Path) -> None:
    tomas = [carpeta / f"{n}.png" for n in [*TOMAS, "arcilla"] if (carpeta / f"{n}.png").exists()]
    if not tomas:
        sys.exit(f"No hay tomas en {carpeta}: corre antes `modelos.py revisar <id>`.")
    columnas = 3 if len(tomas) <= 6 else 4
    filas = -(-len(tomas) // columnas)
    lienzo = Image.new("RGB", (PANEL * columnas, PANEL * filas), FONDO)
    lapiz = ImageDraw.Draw(lienzo)
    letra = fuente(22)
    for i, t in enumerate(tomas):
        x, y = PANEL * (i % columnas), PANEL * (i // columnas)
        with Image.open(t) as archivo:
            im = archivo.convert("RGBA").resize((PANEL, PANEL), Image.LANCZOS)
        lienzo.paste(im, (x, y), im)
        lapiz.rectangle((x, y, x + PANEL - 1, y + PANEL - 1), outline=GRIS)
        lapiz.text((x + 14, y + 22), t.stem.replace("-", " "), fill=TEXTO, font=letra, anchor="lm")
    salida = carpeta / "hoja.png"
    lienzo.save(salida)
    print(f"hoja: {salida}")
    print(json.dumps({"hoja": str(salida), "tomas": [t.stem for t in tomas]}, ensure_ascii=False))


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = p.add_subparsers(dest="orden", required=True)
    sub.add_parser("medir").add_argument("imagen")
    c = sub.add_parser("comparar")
    c.add_argument("referencia")
    c.add_argument("carpeta")
    c.add_argument("--toma", help="compara solo con este PNG (y su espejo), sin probar las demás tomas")
    sub.add_parser("hoja").add_argument("carpeta")
    a = p.parse_args()
    if a.orden == "medir":
        medir(Path(a.imagen))
    elif a.orden == "comparar":
        comparar(Path(a.referencia), Path(a.carpeta), a.toma)
    else:
        hoja(Path(a.carpeta))


if __name__ == "__main__":
    main()
