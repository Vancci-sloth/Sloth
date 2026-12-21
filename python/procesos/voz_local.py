"""La voz clonada en tu computadora, con Chatterbox multilingüe de Resemble AI (MIT), para `server/voz/local.ts`.

Corre con el Python de la voz local (`%APPDATA%/sloth/piezas/voz-local/python`), que no es el de Sloth: Chatterbox pide
otro transformers. Los modelos van en `HF_HOME` (lo pone el servidor, dentro de esa misma carpeta), así quitarlo borra
todo. Tres órdenes:

  bajar       baja lo que falte del modelo (~3,2 GB) y dice «Bajando <archivo>» por cada uno.
  comprobar   carga lo justo para saber que está entero, sin red; imprime el dispositivo.
  servir      carga el modelo una vez y genera lo que le piden por la entrada, un pedido JSON por renglón:
              {"id", "trozos": [...], "referencia": "<wav>", "salida": "<wav>", "idioma": "es"}

Lo que lee el servidor va en renglones que empiezan con `@@sloth ` (las bibliotecas también escriben en la salida):
`{"listo": true, "dispositivo": "cuda"}` al cargar, `{"id", "avance", "de"}` por trozo y `{"id", "ok": true,
"segundos"}` o `{"id", "error"}` al acabar. El WAV sale de 24 kHz, mono y 16 bits, con 0,3 s de respiro entre trozos,
como juntan los trozos Fish Audio y ElevenLabs. Chatterbox le deja una marca de agua inaudible (Perth) a lo que genera.
"""

import json
import os
import sys
import wave

ARCHIVOS = ["ve.pt", "t3_mtl23ls_v2.safetensors", "s3gen.pt", "grapheme_mtl_merged_expanded_v1.json", "conds.pt", "Cangjie5_TC.json"]
REPO = "ResembleAI/chatterbox"
RESPIRO = 0.3


def decir(**datos):
    print("@@sloth " + json.dumps(datos, ensure_ascii=False), flush=True)


def dispositivo():
    import torch

    if os.environ.get("SLOTH_VOZ_CPU"):
        return "cpu"
    if torch.cuda.is_available():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def bajar():
    from huggingface_hub import hf_hub_download, try_to_load_from_cache

    for f in ARCHIVOS:
        if not isinstance(try_to_load_from_cache(REPO, f), str):
            print(f"Bajando {f}", flush=True)
        hf_hub_download(REPO, f)


def carpeta():
    from huggingface_hub import snapshot_download

    return snapshot_download(REPO, allow_patterns=ARCHIVOS, local_files_only=True)


def comprobar():
    import chatterbox.mtl_tts  # noqa: F401  Que importe: con las versiones bien puestas
    import perth

    # Sin pkg_resources, perth deja su marca de agua en None y Chatterbox no carga al generar.
    if perth.PerthImplicitWatermarker is None:
        raise SystemExit("Falta la marca de agua de Chatterbox (perth): reinstala")

    ruta = carpeta()
    faltan = [f for f in ARCHIVOS if not os.path.exists(os.path.join(ruta, f))]
    if faltan:
        raise SystemExit(f"Faltan {', '.join(faltan)}")
    decir(listo=True, dispositivo=dispositivo())


def escribir_wav(ruta, muestras, frecuencia):
    import numpy as np

    pcm = (np.clip(muestras, -1, 1) * 32767).astype("<i2")
    os.makedirs(os.path.dirname(ruta) or ".", exist_ok=True)
    temporal = ruta + ".parcial"
    with wave.open(temporal, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(frecuencia)
        w.writeframes(pcm.tobytes())
    os.replace(temporal, ruta)
    return len(pcm) / frecuencia


def servir():
    import numpy as np
    import torch
    from chatterbox.mtl_tts import ChatterboxMultilingualTTS

    disp = dispositivo()
    try:
        modelo = ChatterboxMultilingualTTS.from_local(carpeta(), disp)
    except Exception:
        # La GPU de Apple aún falla con alguna operación: en el procesador sale, más lento.
        if disp != "mps":
            raise
        disp = "cpu"
        modelo = ChatterboxMultilingualTTS.from_local(carpeta(), disp)
    decir(listo=True, dispositivo=disp)
    referencia = None
    for renglon in sys.stdin:
        if not renglon.strip():
            continue
        pedido = json.loads(renglon)
        id_ = pedido.get("id")
        try:
            if pedido["referencia"] != referencia:
                modelo.prepare_conditionals(pedido["referencia"])
                referencia = pedido["referencia"]
            partes = []
            silencio = np.zeros(int(RESPIRO * modelo.sr), dtype=np.float32)
            for i, trozo in enumerate(pedido["trozos"]):
                wav = modelo.generate(trozo, language_id=pedido.get("idioma", "es"))
                if partes:
                    partes.append(silencio)
                partes.append(wav.squeeze(0).numpy().astype(np.float32))
                decir(id=id_, avance=i + 1, de=len(pedido["trozos"]))
            segundos = escribir_wav(pedido["salida"], np.concatenate(partes), modelo.sr)
            decir(id=id_, ok=True, segundos=round(segundos, 2))
        except Exception as e:  # El pedido falla; el modelo sigue cargado para el siguiente
            referencia = None
            if disp == "cuda":
                torch.cuda.empty_cache()
            decir(id=id_, error=f"{type(e).__name__}: {e}"[:500])


if __name__ == "__main__":
    orden = sys.argv[1] if len(sys.argv) > 1 else ""
    {"bajar": bajar, "comprobar": comprobar, "servir": servir}.get(orden, lambda: sys.exit(f"Orden desconocida: {orden}"))()
