"""
Las hojas del elenco sin Flow de verdad: que se hagan una vez, que se rehagan solo si cambia el personaje, y lo que va
a cada escena (PERSONAJES.md).

    python -B -X utf8 <base>/scripts/test_personajes.py
"""
import json
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import personajes  # noqa: E402
import portada_ia  # noqa: E402

fallos = []
pedidos = []


def falso_flow(modelo, prompt, refs, horizontal, crudo):
    """Flow de mentira: apunta el pedido y deja un archivo."""
    pedidos.append({"modelo": modelo, "prompt": prompt, "refs": list(refs), "horizontal": horizontal})
    Path(crudo).write_bytes(prompt.encode())
    return "Flow (prueba): 0 créditos"


portada_ia.con_flow = falso_flow

with tempfile.TemporaryDirectory() as tmp:
    elenco = Path(tmp) / "personajes"
    elenco.mkdir()

    # ── Un elenco mal escrito dice todos sus ✗ de una vez.
    (elenco / "elenco.json").write_text(json.dumps({"personajes": [
        {"id": "Lola", "como": "a strawberry"}, {"id": "beto", "como": "corto"}, {"id": "beto", "como": "x" * 30}]}),
        encoding="utf-8")
    errores = personajes.revisar(elenco, ["nadie"])
    for se_espera in ("minúsculas", "«como»", "se repite", "«nadie» no está"):
        if not any(se_espera in x for x in errores):
            fallos.append(f"revisar debería decir «{se_espera}»: {errores}")

    # ── Bien escrito: la hoja de cada uno, de frente y en 9:16, con su descripción y el estilo del elenco.
    datos = {"estilo": "3D animated, Pixar style", "personajes": [
        {"id": "lola", "nombre": "Lola", "como": "a strawberry with a human body, wearing a red dress"},
        {"id": "beto", "nombre": "Beto", "como": "a banana with a human body, wearing a blue suit"}]}
    (elenco / "elenco.json").write_text(json.dumps(datos), encoding="utf-8")
    if personajes.revisar(elenco, ["lola", "beto"]):
        fallos.append(f"un elenco bien escrito no debería fallar: {personajes.revisar(elenco)}")
    hechas = personajes.hacer_hojas(elenco, "Nano Banana 2.1", decir=lambda _: None)
    if hechas != {"lola": "lista", "beto": "lista"}:
        fallos.append(f"debería hacer las dos hojas: {hechas}")
    if not (elenco / "lola.jpg").is_file() or len(pedidos) != 2:
        fallos.append("las hojas deberían quedar en <elenco>/<id>.jpg, un pedido cada una")
    elif not ("red dress" in pedidos[0]["prompt"] and "Pixar" in pedidos[0]["prompt"] and "front view" in pedidos[0]["prompt"]
              and not pedidos[0]["horizontal"]):
        fallos.append(f"la hoja debería pedir al personaje entero, de frente, con el estilo: {pedidos[0]}")

    # ── Otra vez lo mismo: no pide nada.
    personajes.hacer_hojas(elenco, "Nano Banana 2.1", decir=lambda _: None)
    if len(pedidos) != 2:
        fallos.append("sin cambios no debería volver a pedir las hojas")

    # ── Cambia la ropa de uno: solo se rehace la suya.
    datos["personajes"][1]["como"] = "a banana with a human body, wearing a yellow raincoat"
    (elenco / "elenco.json").write_text(json.dumps(datos), encoding="utf-8")
    hechas = personajes.hacer_hojas(elenco, "Nano Banana 2.1", decir=lambda _: None)
    if hechas != {"lola": "ya estaba", "beto": "lista"} or len(pedidos) != 3:
        fallos.append(f"solo debería rehacer la de beto: {hechas}")

    # ── Lo que va a cada escena: sus hojas, sin pasar del tope, y quién es cada una.
    refs = personajes.referencias(elenco, ["beto", "lola", "beto"])
    if [r.name for r in refs] != ["beto.jpg", "lola.jpg"]:
        fallos.append(f"referencias, en orden y sin repetir: {refs}")
    pie = personajes.pie(elenco, ["beto", "lola"])
    if not pie.startswith("Reference image 1 is Beto") or "Reference image 2 is Lola" not in pie:
        fallos.append(f"el pie debería nombrar cada referencia: {pie}")
    if "Lola" not in personajes.pie(elenco, ["lola"], primer_cuadro=True):
        fallos.append("el pie de un clip con primer cuadro debería describir al personaje")

    # ── Sin «Imágenes:», no inventa con qué: lo dice.
    (elenco / "lola.jpg").unlink()
    if "Imágenes" not in personajes.hacer_hojas(elenco, "", decir=lambda _: None)["lola"]:
        fallos.append("sin con qué generar debería decirlo")

    # ── Una hoja ya hecha (de otro capítulo) se usa tal cual.
    otra = Path(tmp) / "capitulo-1.jpg"
    otra.write_bytes(b"hoja vieja")
    datos["personajes"][0]["hoja"] = str(otra)
    (elenco / "elenco.json").write_text(json.dumps(datos), encoding="utf-8")
    if personajes.hacer_hojas(elenco, "Nano Banana 2.1", decir=lambda _: None)["lola"] != "ya estaba" or len(pedidos) != 3:
        fallos.append("una «hoja» ya hecha no debería pedirse")
    if personajes.referencias(elenco, ["lola"]) != [otra]:
        fallos.append("la referencia de una «hoja» ya hecha es ella misma")

if fallos:
    sys.exit("✗ " + "\n✗ ".join(fallos))
print("✓ el elenco: hojas una vez, rehechas solo al cambiar, y lo que va a cada escena")
