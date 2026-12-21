"""
Lo que no se puede mirar en una hoja de cuadros: que el plan salga bien. Sin voz de verdad y sin render.

    python -B -X utf8 <skill>/scripts/test_plan.py
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from hacer import plan_de  # noqa: E402

fallos = []


def igual(que, a, b):
    if a != b:
        fallos.append(f"{que}: {a!r} ≠ {b!r}")


def sin_errores(que, errores):
    if errores:
        fallos.append(f"{que}: {errores}")


BASE = {"formato": "vertical", "marca": "Sloth",
        "momentos": [{"plano": "destello"}, {"plano": "titular", "texto": "Hola"},
                     {"plano": "formas", "figuras": ["circulo", "play"]}, {"plano": "cierre"}]}

# ── Sin voz: cada plano dura sus compases y el video es la suma.
plan, errores = plan_de(BASE)
sin_errores("sin voz", errores)
igual("duración", plan["duracion"], 7.5)
igual("inicios", [e["desde"] for e in plan["escenas"]], [0.0, 1.875, 3.75, 5.625])
igual("compás", round(plan["compas"], 4), 1.875)

# ── Dos planos seguidos nunca llevan el mismo fondo.
fondos = [e["base"] for e in plan["escenas"]]
if any(a == b for a, b in zip(fondos, fondos[1:])):
    fallos.append(f"fondos repetidos: {fondos}")

# ── Con voz: cada plano entra en su palabra, pegado a la corchea (0,234 s a 128 BPM).
GUION = "# T\n\nUno dos tres cuatro cinco seis siete ocho nueve diez."
con_voz = {**BASE, "voz": True, "momentos": [
    {"plano": "destello", "palabra": "Uno"},
    {"plano": "titular", "texto": "Hola", "palabra": "tres"},
    {"plano": "formas", "figuras": ["circulo", "play"], "palabra": "seis"},
    {"plano": "cierre", "palabra": "nueve"}]}
# Palabras dichas en segundos cualesquiera: el plan las pega a la corchea más cercana.
tiempos = [0.0, 1.30, 3.10, 5.02]
plan2, errores2 = plan_de(con_voz, GUION, (tiempos, 6.4))
sin_errores("con voz", errores2)
corchea = plan2["pulso"] / 2
for e in plan2["escenas"]:
    if abs(e["desde"] - round(e["desde"] / corchea) * corchea) > 1e-3:
        fallos.append(f"el plano en {e['desde']} no cae en la corchea")
igual("inicios con voz", [e["desde"] for e in plan2["escenas"]], [0.0, 1.4062, 3.0469, 4.9219])
# El video termina en un compás entero después de la última palabra.
igual("duración con voz", plan2["duracion"], 7.5)

# ── Con voz, «compases» no manda: lo dice en vez de usarlo.
_, errores3 = plan_de({**con_voz, "momentos": [{**con_voz["momentos"][0], "compases": 2}, *con_voz["momentos"][1:]]},
                      GUION, (tiempos, 6.4))
if not any("compases" in x for x in errores3):
    fallos.append("con voz, «compases» debería avisar")

# ── Una palabra que no está en el guion se dice, no se traga.
_, errores4 = plan_de({**con_voz, "momentos": [{**con_voz["momentos"][0], "palabra": "zanahoria"}, *con_voz["momentos"][1:]]}, GUION)
if not errores4:
    fallos.append("una palabra fuera del guion debería fallar")

# ── El clip que sigue del plano anterior conserva su «sigue» en el plan y llega así al pedido.
#    (Se llamaba «desde» y el plan lo pisaba con el segundo de inicio: el clip nunca recibía su primer cuadro.)
import material  # noqa: E402

CON_CLIP = {**BASE, "momentos": [BASE["momentos"][0],
                                 {"plano": "clip", "pide": "a cat", "sigue": True, "compases": 2},
                                 BASE["momentos"][1], BASE["momentos"][-1]]}
plan3, errores6 = plan_de(CON_CLIP)
sin_errores("con clip", errores6)
igual("el plan conserva «sigue»", plan3["escenas"][1].get("sigue"), True)
igual("y «desde» sigue siendo el segundo", plan3["escenas"][1]["desde"], 1.875)
pedidos = material.pedidos_de(plan3, "Nano Banana 2.1", "Veo 3.1 - Lite", "")
igual("el pedido lo lleva", [p["sigue"] for p in pedidos if p["tipo"] == "video"], [True])

# ── El nombre viejo se dice, no se traga en silencio.
_, errores7 = plan_de({**CON_CLIP, "momentos": [CON_CLIP["momentos"][0],
                                                {"plano": "clip", "pide": "a cat", "desde": "plano", "compases": 2},
                                                *CON_CLIP["momentos"][2:]]})
if not any("sigue" in x for x in errores7):
    fallos.append("un «desde» viejo debería avisar que ahora es «sigue»")

# ── Un modelo 3D que ya no está en la biblioteca: falla en un proyecto nuevo, pero no en uno que ya sacó sus cuadros
#    (la app borra un modelo de verdad, sin papelera, y un video terminado no se puede romper por eso).
import tempfile  # noqa: E402

CON_MODELO = {**BASE, "momentos": [BASE["momentos"][0], {"plano": "modelo", "modelo3d": "no-existe-ninguno"},
                                   BASE["momentos"][1], BASE["momentos"][-1]]}
_, errores8 = plan_de(CON_MODELO)
if not any("biblioteca 3D" in x for x in errores8):
    fallos.append("un modelo que no está debería fallar")
with tempfile.TemporaryDirectory() as tmp:
    cuadros = Path(tmp) / "material" / "mod-no-existe-ninguno"
    cuadros.mkdir(parents=True)
    (cuadros / "f0001.jpg").write_bytes(b"x")
    _, errores9 = plan_de(CON_MODELO, raiz=Path(tmp))
    if any("biblioteca 3D" in x for x in errores9):
        fallos.append("con sus cuadros ya sacados debería seguir valiendo")

# ── Los personajes: el plano los nombra, el elenco los tiene, y cada pedido lleva sus hojas (video-base/PERSONAJES.md).
import json  # noqa: E402

CON_PERSONAJES = {**BASE, "momentos": [BASE["momentos"][0],
                                       {"plano": "imagen", "pide": "Lola waves at the camera", "personajes": ["lola"]},
                                       {"plano": "clip", "pide": "Lola dances", "personajes": ["lola"], "compases": 2},
                                       BASE["momentos"][-1]]}
with tempfile.TemporaryDirectory() as tmp:
    raiz = Path(tmp)
    _, errores10 = plan_de(CON_PERSONAJES, raiz=raiz)
    if not any("lola" in x and "elenco" in x for x in errores10):
        fallos.append("un personaje que no está en el elenco debería fallar antes de gastar")
    (raiz / "personajes").mkdir()
    (raiz / "personajes" / "elenco.json").write_text(json.dumps({"personajes": [
        {"id": "lola", "nombre": "Lola", "como": "a strawberry with a human body, wearing a red dress"}]}), encoding="utf-8")
    plan4, errores11 = plan_de(CON_PERSONAJES, raiz=raiz)
    sin_errores("con elenco", errores11)
    sin_hoja = material.pedidos_de(plan4, "Nano Banana 2.1", "Veo 3.1 - Lite", "", raiz)
    (raiz / "personajes" / "lola.jpg").write_bytes(b"hoja")
    con_hoja = material.pedidos_de(plan4, "Nano Banana 2.1", "Veo 3.1 - Lite", "", raiz)
    imagen, clip = con_hoja
    igual("la imagen lleva la hoja", [r.name for r in imagen["referencias"]], ["lola.jpg"])
    if "Reference image 1 is Lola" not in imagen["prompt"]:
        fallos.append(f"el prompt de la imagen debería nombrar su referencia: {imagen['prompt']}")
    igual("el clip parte de un cuadro con la hoja", [r.name for r in clip["cuadro"]["referencias"]], ["lola.jpg"])
    if "Lola" not in clip["prompt"]:
        fallos.append("el prompt del clip debería describir a sus personajes")
    if sin_hoja[0]["id"] == imagen["id"] or sin_hoja[1]["id"] == clip["id"]:
        fallos.append("con la hoja hecha, el pedido es otro (la huella de la hoja entra en el id)")
    (raiz / "personajes" / "lola.jpg").write_bytes(b"otra hoja")
    if material.pedidos_de(plan4, "Nano Banana 2.1", "Veo 3.1 - Lite", "", raiz)[0]["id"] == imagen["id"]:
        fallos.append("si cambia la hoja, sus planos se piden otra vez")
_, errores12 = plan_de({**BASE, "momentos": [BASE["momentos"][0], {"plano": "titular", "texto": "Hola", "personajes": ["lola"]},
                                             *BASE["momentos"][2:]]})
if not any("imagen y clip" in x for x in errores12):
    fallos.append("«personajes» en un plano sin material debería avisar")

# ── El último plano es el cierre.
_, errores5 = plan_de({**BASE, "momentos": BASE["momentos"][:-1] + [{"plano": "titular", "texto": "Fin"}]})
if not any("cierre" in x for x in errores5):
    fallos.append("el último plano debería tener que ser «cierre»")

if fallos:
    sys.exit("✗ " + "\n✗ ".join(fallos))
print("✓ el plan: rejilla, fondos alternados, voz pegada a la corchea, personajes y los avisos")
