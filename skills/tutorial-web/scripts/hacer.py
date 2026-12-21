"""
Un tutorial de una página web entero en un comando, de fondo: de guion.md y momentos.json (lo único que escribe el
agente) a out/<carpeta>.mp4 con su portada y su hoja de cuadros. Sigue el motor común (video-base/MOTOR.md).

    python -B -X utf8 <skill>/scripts/hacer.py --mirar [N]                   la página (tras el paso N): qué se puede tocar
    python -B -X utf8 <skill>/scripts/hacer.py --revisa                      solo revisa momentos.json (un segundo)
    python -B -X utf8 <skill>/scripts/hacer.py --studio <Voz>                la voz de AI Studio (la línea `Voz:`)
    python -B -X utf8 <skill>/scripts/hacer.py --audio <archivo>             la que grabó el usuario (m4a, mp3, un video…)
    python -B -X utf8 <skill>/scripts/hacer.py                               otra vez, con la voz y las capturas que ya hay
    --recapturar     vuelve a abrir la página aunque los pasos no cambiaron (la página cambió)
    --imagenes <con> la portada con IA: `chatgpt` o el modelo de Flow de la línea `Imágenes:` (se recuerda en el proyecto)

Sin voz (`"voz": false` en momentos.json): cada paso dura lo que tarda en verse, más su `pausa` (1,6 s si no dice).

Desde la raíz del proyecto. En orden, y para en el primer ✗ diciendo qué arreglar:
1. Comprueba momentos.json contra guion.md (cada palabra, cada acción, que no escriba datos de nadie) antes de nada.
2. Abre la página en un Chrome limpio, sin las cuentas del usuario, y hace cada paso (captura.mjs): una imagen antes y
   después de cada uno, con la caja de lo que se toca. Solo si los pasos cambiaron.
3. La voz (solo si el guion cambió) y sus palabras con su segundo (el transcriptor de Sloth).
4. Ancla cada paso a la palabra que dijo la voz y escribe revision/plan.json: lo que dibuja el director (kit/tutorial.js).
5. Dibuja cada cuadro en Chrome (render.mjs); si el plan y el kit no cambiaron, no lo dibuja otra vez.
6. Pone los clics y el teclear bajo la voz, masteriza (−14 LUFS), pone la portada, lo comprueba y deja revision/hoja.png.
"""

import difflib
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

SKILL = Path(__file__).resolve().parent.parent
BASE = (Path(os.environ["SLOTH_SKILLS"]) if os.environ.get("SLOTH_SKILLS") else SKILL.parent) / "video-base" / "scripts"
sys.path.insert(0, str(BASE))
from momentos import Reloj, anclar, con_imagenes, esperar_portada, guardar, hoja, leer, normal, opcion, palabras_de, parar, pedir_portada  # noqa: E402

RAIZ = Path.cwd()
VOZ = RAIZ / "fuentes" / "voz"
POR_SEGUNDO = 2.8
ACCIONES = {
    "abrir": "abre la página (el primer paso; después, otra dirección con `url`)",
    "clic": "da clic en lo que dice `en`",
    "escribir": "escribe `texto` en el campo de `en`",
    "bajar": "baja la página (`cuanto`, de 0,2 a 2 pantallas; o hasta lo de `en`)",
    "mirar": "señala lo de `en` sin tocarlo",
}
MARCAS = ("recuadro", "subrayado", "nada")
ROTULO = 42
# Correos de ejemplo: los dominios reservados para eso (RFC 2606) y los que se leen como ejemplo en español.
CORREO_EJEMPLO = re.compile(r"@(ejemplo|example|correo-ejemplo)\.(com|org|net|mx|es)$", re.I)


def texto_del_guion(hace_falta: bool = True) -> str:
    """Lo que se dice: guion.md sin el título."""
    archivo = RAIZ / "guion.md"
    if not archivo.exists():
        if not hace_falta:
            return ""
        sys.exit(f"✗ Falta guion.md en {RAIZ}.")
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


def dato_de_alguien(texto: str) -> str | None:
    """Por qué `texto` parece un dato real de una persona (un correo, un teléfono, una tarjeta), o None si es de ejemplo."""
    for correo in re.findall(r"\S+@\S+", texto):
        if not CORREO_EJEMPLO.search(correo):
            return f"el correo «{correo}» no es de ejemplo: usa uno @ejemplo.com"
    cifras = re.sub(r"\D", "", texto)
    if len(cifras) >= 7:
        de_ejemplo = (len(set(cifras)) == 1 or cifras in "01234567890123456789" or cifras in "98765432109876543210"
                      or re.fullmatch(r"(55|0)0+\d{0,4}", cifras) or "0000" in cifras)
        if not de_ejemplo:
            return f"«{texto}» lleva un número largo (teléfono, tarjeta, cuenta): usa uno de ejemplo, como 55 0000 0000"
    return None


def emoji(s: str) -> bool:
    return any(0x1F000 <= ord(c) <= 0x1FFFF or 0x2600 <= ord(c) <= 0x27BF or ord(c) == 0xFE0F for c in s)


def vista_de(m: dict) -> str:
    return m.get("vista") or ("celular" if m.get("formato", "vertical") == "vertical" else "computadora")


def comprobar(m: dict, dichas: list[str]) -> tuple[list[int], list[str]]:
    """Todo lo que falla de una vez: cada ✗ suelto le cuesta al agente una vuelta."""
    errores = []
    formato = m.get("formato", "vertical")
    if formato not in ("vertical", "horizontal"):
        errores.append("`formato` es «vertical» o «horizontal» (la línea `Formato:` del mensaje)")
    if vista_de(m) not in ("celular", "computadora"):
        errores.append("`vista` es «celular» o «computadora»")
    elif formato == "horizontal" and vista_de(m) == "celular":
        errores.append("en horizontal la página se ve como en la computadora: quita `vista: \"celular\"`")
    if not re.match(r"^https?://\S+\.\S+", str(m.get("url", ""))):
        errores.append("`url`: la dirección de la página, con https:// (la que dio el usuario)")
    if m.get("color") is not None and not re.fullmatch(r"#[0-9a-fA-F]{6}", str(m["color"])):
        errores.append("`color` (el del recuadro y el subrayado) va como #e8a33d")
    for k, p in enumerate(m.get("preparar") or []):
        if p.get("accion", "clic") != "clic" or not (p.get("en") or p.get("css")):
            errores.append(f"preparar {k + 1}: solo clics, con su `en` (cerrar el aviso de cookies, elegir el idioma)")
    ms = m.get("momentos")
    if not isinstance(ms, list) or not ms:
        return [], errores + ["no hay `momentos`"]
    sin_voz = m.get("voz") is False
    if sin_voz:
        indices = list(range(len(ms)))
    else:
        indices, malos = anclar(ms, dichas, "el guion")
        errores += malos
        if indices and indices[0] > 2:
            errores.append(f"momento 1 («{ms[0].get('palabra')}»): el primer paso es el primer cuadro, así que su palabra "
                           "va al principio del guion, en sus tres primeras palabras")
    if ms[0].get("accion") != "abrir":
        errores.append("momento 1: el primer paso es `\"accion\": \"abrir\"` (la página de `url`)")
    rotulos = 0
    for k, mo in enumerate(ms):
        que = f"momento {k + 1}" + (f" («{mo.get('palabra')}»)" if mo.get("palabra") else "")
        accion = mo.get("accion")
        if accion not in ACCIONES:
            errores.append(f"{que}: `accion` es una de: " + "; ".join(f"{a} ({d})" for a, d in ACCIONES.items()))
            continue
        if accion in ("clic", "escribir", "mirar") and not (mo.get("en") or mo.get("css")):
            errores.append(f"{que}: «{accion}» dice en qué: `en` (el texto que se ve, como sale en --mirar) o `css`")
        if accion == "abrir" and k > 0 and not re.match(r"^https?://", str(mo.get("url", ""))):
            errores.append(f"{que}: un «abrir» después del primero lleva su `url`")
        if accion == "escribir":
            texto = mo.get("texto")
            if not isinstance(texto, str) or not texto.strip():
                errores.append(f"{que}: «escribir» lleva su `texto` (datos de ejemplo, nunca los de nadie)")
            elif len(texto) > 60:
                errores.append(f"{que}: el `texto` es largo ({len(texto)} letras): 60 como mucho, que se vea entero")
            elif por := dato_de_alguien(texto):
                errores.append(f"{que}: {por}")
        if accion == "bajar" and mo.get("cuanto") is not None and not (isinstance(mo["cuanto"], (int, float)) and 0.2 <= mo["cuanto"] <= 2):
            errores.append(f"{que}: `cuanto` es cuántas pantallas baja, de 0.2 a 2")
        if mo.get("marca") is not None and mo["marca"] not in MARCAS:
            errores.append(f"{que}: `marca` es «recuadro», «subrayado» o «nada»")
        if mo.get("zoom") not in (None, True, False):
            errores.append(f"{que}: `zoom` es true o false (false: no se acerca)")
        if sin_voz and mo.get("pausa") is not None and not (isinstance(mo["pausa"], (int, float)) and 0 <= mo["pausa"] <= 10):
            errores.append(f"{que}: `pausa` son los segundos que se queda tras el paso, de 0 a 10")
        r = mo.get("rotulo")
        if r is not None:
            rotulos += 1
            if len(str(r)) > ROTULO:
                errores.append(f"{que}: el rótulo «{r}» es largo ({len(str(r))} letras): {ROTULO} como mucho, se lee de un vistazo")
            if emoji(str(r)):
                errores.append(f"{que}: el rótulo lleva un emoji: solo texto")
    if not rotulos:
        errores.append("ningún `rotulo`: cada paso que importa lleva el suyo (es lo que se lee sin sonido)")
    return indices, errores


def huella(*partes) -> str:
    h = hashlib.sha1()
    for p in partes:
        h.update(p if isinstance(p, bytes) else str(p).encode("utf-8"))
    return h.hexdigest()[:16]


def capturar(m: dict, reloj: Reloj, forzar: bool) -> dict:
    """capturas/pasos.json, solo si cambió algo que se hace en la página (no la voz, los rótulos ni las marcas)."""
    pasos_de_pagina = [{k: v for k, v in mo.items() if k in ("accion", "en", "css", "cual", "texto", "enter", "cuanto", "url")} for mo in m["momentos"]]
    clave = huella(json.dumps([m.get("url"), m.get("formato", "vertical"), vista_de(m), m.get("preparar"), pasos_de_pagina], sort_keys=True),
                   (SKILL / "scripts" / "captura.mjs").read_bytes(), (SKILL / "kit" / "medidas.json").read_bytes())
    archivo = RAIZ / "capturas" / "pasos.json"
    if not forzar and archivo.exists():
        hechos = json.loads(archivo.read_text(encoding="utf-8"))
        if hechos.get("clave") == clave and all((RAIZ / "capturas" / p["despues"]).exists() for p in hechos["pasos"]):
            reloj.paso("capturas: las de antes (los pasos no cambiaron; --recapturar las vuelve a sacar)")
            return hechos
    reloj.paso(f"abro {m['url']} y hago los {len(m['momentos'])} pasos…")
    r = subprocess.run(["node", str(SKILL / "scripts" / "captura.mjs"), ".", "--clave", clave], cwd=RAIZ, capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    for l in r.stdout.splitlines():
        if l.startswith(("⚠", "·")):
            print("  " + l, flush=True)
    if r.returncode:
        sys.exit((r.stderr or r.stdout).strip()[-3000:] or "✗ captura: falló sin decir por qué")
    return json.loads(archivo.read_text(encoding="utf-8"))


def mapa(guion: list[str], dichas: list[str]) -> dict[int, int]:
    """De cada palabra del guion a la que dijo la voz en ese sitio: el transcriptor escribe a su modo lo que no conoce."""
    m: dict[int, int] = {}
    for _, a0, a1, b0, b1 in difflib.SequenceMatcher(None, guion, dichas, autojunk=False).get_opcodes():
        for k in range(a1 - a0):
            m[a0 + k] = b0 + min(k, max(0, b1 - b0 - 1))
    return m


def coreografia(p: dict, t: float, alto: int) -> dict:
    """Los segundos de un paso desde que empieza en `t`: cuándo baja la página, llega la cámara, se da el clic y acaba."""
    d = p.get("desplazo") or 0
    ds = 0 if not d else min(0.9, max(0.4, 0.35 + abs(d) / alto * 0.5))
    o = {"t": round(t, 3), "ds": round(ds, 3)}
    if p["accion"] == "abrir" or (p["accion"] == "bajar" and not p.get("caja")):
        o["listo"] = t + max(0.6, ds + 0.2)
        return {k: round(v, 3) for k, v in o.items()}
    o["mov"] = t + ds
    o["llega"] = o["mov"] + 0.6
    if p["accion"] in ("mirar", "bajar"):
        o["listo"] = o["llega"] + 0.3
    else:
        o["clic"] = o["llega"] + 0.15
        # `cambio`: cuando se ve lo de después (tras el clic, o al acabar de escribir).
        o["cambio"] = o["clic"] + 0.12
        if p["accion"] == "escribir":
            n = len(p.get("escribiendo") or [])
            o["teclas"] = [o["clic"] + 0.2 + 0.12 * k for k in range(n + 1)]
            o["cambio"] = o["teclas"][-1]
        o["listo"] = o["cambio"] + (0.3 if p.get("navego") else 0.1)
    return {k: ([round(x, 3) for x in v] if isinstance(v, list) else round(v, 3)) for k, v in o.items()}


def plan(m: dict, capt: dict, ps: list[dict], guion: list[str], indices: list[int]) -> tuple[dict, list[str]]:
    """revision/plan.json: cada paso en el segundo en que la voz dice su palabra (sin voz, uno tras otro)."""
    sin_voz = m.get("voz") is False
    a_voz = mapa(guion, [normal(p["w"]) for p in ps])
    alto = capt["imagen"]["h"]
    pasos, errores, url = [], [], ""
    t = 0.0
    for k, (mo, i, c) in enumerate(zip(m["momentos"], indices, capt["pasos"])):
        if not sin_voz:
            t = 0.0 if k == 0 else ps[a_voz.get(i, i)]["s"]
        if pasos and t < pasos[-1]["listo"] + 0.15:
            falta = pasos[-1]["listo"] + 0.15 - t
            if not sin_voz and falta > 0.45:
                errores.append(f"momento {k + 1} («{mo.get('palabra')}») empieza {falta:.1f} s antes de que acabe el paso {k}: deja más "
                               "voz entre los dos (ancla este más adelante o di algo más en el anterior)")
            t += falta
        o = coreografia(c, t, alto)
        ruta = lambda n: f"capturas/{n}"  # noqa: E731
        paso = {**o, "n": k + 1, "accion": c["accion"], "antes": ruta(c["antes"]), "despues": ruta(c["despues"]), "caja": c.get("caja"),
                "desplazo": c.get("desplazo") or 0, "navego": bool(c.get("navego")), "url": c.get("url") or url,
                "url_antes": url if c["accion"] != "abrir" else c.get("url"), "marca": mo.get("marca") or "recuadro"}
        if "teclas" in paso:
            # Lo escrito a medias, trozo a trozo; el último trozo es la captura de después.
            paso["escribiendo"] = [{"t": tt, "img": ruta(n)} for tt, n in zip(paso.pop("teclas")[:-1], c.get("escribiendo") or [])]
        for clave in ("rotulo", "zoom"):
            if mo.get(clave) is not None:
                paso[clave] = mo[clave]
        if c.get("sinEnviar"):
            paso["sin_enviar"] = True
        url = paso["url"]
        pasos.append(paso)
        if sin_voz:
            t = paso["listo"] + float(mo.get("pausa", 1.6))
    fin = pasos[-1]["listo"] + 1.2
    duracion = round(max(fin, (ps[-1]["e"] + 1.0) if ps else 0), 2)
    M = json.loads((SKILL / "kit" / "medidas.json").read_text(encoding="utf-8"))[capt["formato"]]
    return {"formato": capt["formato"], "ancho": M["ancho"], "alto": M["alto"], "duracion": duracion, "imagen": capt["imagen"],
            "color": m.get("color"), "titulo": titulo(m), "pasos": pasos}, errores


def sonido(p: dict, salida: Path) -> None:
    """Los clics y el teclear de los pasos, en su segundo, sintetizados (sin archivos de fuera), a 48 kHz."""
    clic = "0.55*sin(2*PI*2300*t)*exp(-t*260)+0.35*sin(2*PI*900*t)*exp(-t*120)"
    tecla = "0.22*sin(2*PI*3400*t)*exp(-t*420)+0.15*sin(2*PI*1400*t)*exp(-t*300)"
    golpes = []
    for x in p["pasos"]:
        if x.get("clic") is not None:
            golpes.append((x["clic"], clic))
        for e in x.get("escribiendo") or []:
            golpes.append((e["t"] - 0.06, tecla))
            golpes.append((e["t"] - 0.02, tecla))
    entradas, filtros = [], []
    for k, (t, expr) in enumerate(golpes):
        entradas += ["-f", "lavfi", "-t", "0.08", "-i", f"aevalsrc={expr}:s=48000"]
        filtros.append(f"[{k}:a]adelay={int(max(0, t) * 1000)}:all=1[g{k}]")
    dura = f"{p['duracion']:.3f}"
    if not golpes:
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "lavfi", "-t", dura, "-i", "anullsrc=r=48000:cl=stereo", str(salida)], check=True)
        return
    mezcla = "".join(f"[g{k}]" for k in range(len(golpes))) + f"amix=inputs={len(golpes)}:normalize=0,apad,atrim=0:{dura}[s]"
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", *entradas, "-filter_complex", ";".join(filtros) + ";" + mezcla,
                    "-map", "[s]", "-ac", "2", "-ar", "48000", "-c:a", "pcm_s24le", str(salida)], check=True)


def pedir_la_portada(m: dict, con: str, capt: dict | None) -> subprocess.Popen | None:
    """La portada con IA, de fondo (`pedir_portada` de la base), con la primera captura de la página de referencia."""
    estilo = ("Style: a clean screen tutorial. The website from the attached screenshot shown big inside a dark rounded browser "
              "window (#171512) on a near-black background (#0f0e0c), one big white mouse-pointer arrow with a dark outline and "
              "an amber (#e8a33d) rounded box around the button that matters. Title font: a heavy geometric sans-serif (like Inter "
              "Black), cream (#ede6d6). No circles, no emojis.")
    que = (f"The video teaches step by step how to use the website {m.get('url')} ({titulo(m)}). Main subject: that website's page, "
           "recognizable, with the pointer about to click the key button.")
    refs = [RAIZ / "capturas" / capt["pasos"][0]["antes"]] if capt else []
    return pedir_portada(RAIZ, con, titulo(m), estilo, que, refs, horizontal=m.get("formato", "vertical") != "vertical")


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    args = sys.argv[1:]
    m = leer(RAIZ)
    if "--mirar" in args:
        i = args.index("--mirar")
        hasta = args[i + 1] if i + 1 < len(args) and args[i + 1].isdigit() else "0"
        if not re.match(r"^https?://", str(m.get("url", ""))):
            sys.exit("✗ momentos.json: pon primero la `url` de la página (y `formato`)")
        m.setdefault("momentos", [{"accion": "abrir"}])
        r = subprocess.run(["node", str(SKILL / "scripts" / "captura.mjs"), ".", "--mirar", "--hasta", hasta], cwd=RAIZ)
        sys.exit(r.returncode)
    con = con_imagenes(RAIZ, opcion(args, "--imagenes"))
    sin_voz = m.get("voz") is False
    guion_txt = texto_del_guion(not sin_voz)
    guion = palabras_de(guion_txt)
    indices, errores = comprobar(m, guion)
    parar(errores)
    if "--revisa" in args:
        acciones = " → ".join(mo["accion"] for mo in m["momentos"])
        dura = "sin voz" if sin_voz else f"~{len(guion) / POR_SEGUNDO:.0f} s de voz"
        print(f"✓ momentos.json bien: {len(m['momentos'])} pasos ({acciones}); {dura}.")
        return

    reloj = Reloj(RAIZ)
    capt = capturar(m, reloj, "--recapturar" in args)
    con_ia = pedir_la_portada(m, con, capt)
    ps = []
    if not sin_voz:
        from voz import conseguir, palabras  # el transcriptor de Sloth: solo hace falta con voz
        conseguir(RAIZ, args, guion_txt, reloj)
        ps = palabras(RAIZ, reloj)
        reloj.paso(f"voz: {len(ps)} palabras, {ps[-1]['e']:.1f} s")
    p, errores = plan(m, capt, ps, guion, indices)
    parar(errores, "los tiempos de la voz")
    guardar(RAIZ / "revision" / "plan.json", p)

    kit = SKILL / "kit"
    clave = huella(json.dumps(p, sort_keys=True), *[(kit / n).read_bytes() for n in ("tutorial.js", "pagina.html", "medidas.json")])
    imagen, hecho = RAIZ / "revision" / "_imagen.mp4", RAIZ / "revision" / "_imagen.json"
    previo = json.loads(hecho.read_text(encoding="utf-8")) if hecho.exists() else {}
    if previo.get("clave") == clave and imagen.exists():
        reloj.paso("render: el de antes (ni el plan ni el kit cambiaron)")
    else:
        reloj.paso(f"render de {p['duracion']:.1f} s ({round(p['duracion'] * 30)} cuadros)…")
        r = subprocess.run(["node", str(SKILL / "scripts" / "render.mjs"), ".", "--plan", "revision/plan.json", "--salida", "revision/_imagen.mp4"],
                           cwd=RAIZ, capture_output=True, text=True, encoding="utf-8", errors="replace")
        if r.returncode:
            sys.exit("✗ render:\n" + (r.stdout + r.stderr)[-2500:])
        guardar(hecho, {"clave": clave})

    reloj.paso("clics, mezcla y master…")
    efectos, cruda, mezcla = RAIZ / "revision" / "_efectos.wav", RAIZ / "revision" / "_mezcla-cruda.wav", RAIZ / "revision" / "_mezcla.wav"
    sonido(p, efectos)
    if sin_voz:
        shutil.copy(efectos, cruda)
    else:
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(VOZ / "original.wav"), "-i", str(efectos), "-filter_complex",
                        "[0:a]aresample=48000,loudnorm=I=-16:TP=-2:LRA=11[v];[1:a]aresample=48000,volume=0.5[e];"
                        "[v][e]amix=inputs=2:duration=longest:normalize=0,apad[m]", "-map", "[m]", "-t", f"{p['duracion']:.3f}",
                        "-ac", "2", "-ar", "48000", "-c:a", "pcm_s24le", str(cruda)], check=True)
    # Sin voz solo suenan los clics: a −14 LUFS serían golpes; van a −24, debajo de lo que pone cada quien de música.
    lufs = "-24" if sin_voz else "-14"
    r = subprocess.run(["node", str(BASE / "masterizar.mjs"), str(cruda), str(mezcla), "--lufs", lufs], capture_output=True, text=True,
                       encoding="utf-8", errors="replace")
    if r.returncode:
        sys.exit("✗ master:\n" + (r.stdout + r.stderr)[-1500:])
    salida = RAIZ / "out" / f"{RAIZ.name}.mp4"
    salida.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(imagen), "-i", str(mezcla), "-map", "0:v", "-map", "1:a", "-c:v", "copy",
                    "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", f"{p['duracion']:.3f}", "-movflags", "+faststart", str(salida)], check=True)

    reloj.paso("portada…")
    portada = RAIZ / "portada.png"
    vertical = p["alto"] > p["ancho"]
    # De fondo, el primer paso ya acercado a lo que se toca.
    con_caja = [x for x in p["pasos"] if x.get("caja")]
    fondo = min(p["duracion"] - 0.3, (con_caja[0]["llega"] + 0.4) if con_caja else p["duracion"] / 2)
    if hecha := esperar_portada(RAIZ, con_ia, reloj.inicio, "un cuadro del video con su título"):
        shutil.copy(hecha, portada)
    else:
        subprocess.run(["node", str(BASE / "portada_sin_ia.mjs"), str(salida), str(portada), "--titulo", titulo(m), "--t", f"{fondo:.2f}",
                        "--fuente", str(kit / "letra" / "Inter-900.woff2"), "--color", "#ede6d6", *([] if vertical else ["--horizontal"])],
                       check=True, capture_output=True)
    if vertical:
        subprocess.run(["node", str(BASE / "portada.mjs"), str(salida), str(portada)], check=True, capture_output=True)

    reloj.paso("comprobación…")
    r = subprocess.run(["node", str(BASE / "comprobar.mjs"), str(salida), "--fps", "30", "--tamano", f"{p['ancho']}x{p['alto']}",
                        "--lufs", lufs], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        sys.exit("✗ comprobar.mjs:\n" + (r.stdout + r.stderr)[-2000:])
    reloj.listo(salida, [hoja(salida, RAIZ / "revision" / "hoja.png", columnas=6 if vertical else 4), portada])


main()
