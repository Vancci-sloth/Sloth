"""
Instrumentos sintetizados para componer efectos de sonido propios, sin muestras de nadie: senos, ruido y filtros. Lo que
sale de aquí es nuestro y se puede vender (CC0). Solo necesita numpy; los filtros y la reverberación van por FFT.

    import sys; sys.path.insert(0, "<base>/scripts")
    from sintesis import *
    pista = vacia(3.0)
    poner(pista, timbal(nota(38), 2.0), 0.0)
    guardar(reverb(pista), Path("golpe.ogg"))

Lo usan `sonidos/hacer.py` de video-base (los efectos comunes) y los de cada estilo (los de la frutinovela). Los efectos
ya compuestos se guardan hechos en el repo: hacer un video no corre esto, solo `efectos.py` (FFmpeg).
"""

import subprocess
import tempfile
import wave
from pathlib import Path

import numpy as np

SR = 48000
_rng = np.random.default_rng(7)


def semilla(n: int) -> None:
    """Con la misma semilla, el mismo sonido."""
    global _rng
    _rng = np.random.default_rng(n)


def nota(midi: float) -> float:
    return 440.0 * 2 ** ((midi - 69) / 12)


def t_(dur: float) -> np.ndarray:
    return np.arange(int(dur * SR)) / SR


def vacia(dur: float) -> np.ndarray:
    """Una pista estéreo en silencio, (n, 2)."""
    return np.zeros((int(dur * SR), 2))


def filtrar(x: np.ndarray, bajo: float = 0, alto: float = 0) -> np.ndarray:
    """Pasa banda suave por FFT: corta debajo de `bajo` y encima de `alto` Hz (0: sin ese corte)."""
    f = np.fft.rfftfreq(len(x), 1 / SR)
    m = np.ones_like(f)
    if bajo:
        m *= 1 / (1 + (bajo / np.maximum(f, 1e-3)) ** 4)
    if alto:
        m *= 1 / (1 + (f / alto) ** 4)
    return np.fft.irfft(np.fft.rfft(x, axis=0) * (m[:, None] if x.ndim == 2 else m), n=len(x), axis=0)


def envolvente(dur: float, ataque: float = 0.01, caida: float = 0.0, suelta: float = 0.05) -> np.ndarray:
    """Sube en `ataque`, cae con constante `caida` (0: se sostiene) y se suelta en `suelta` al final."""
    t = t_(dur)
    e = np.minimum(1, t / max(ataque, 1e-4))
    if caida:
        e *= np.exp(-t / caida)
    return e * np.minimum(1, np.maximum(0, (dur - t) / max(suelta, 1e-4)))


def sierra(f: float, dur: float, armonicos: int = 18, brillo: float = 1.0, vibrato: float = 0.0) -> np.ndarray:
    """Diente de sierra aditivo (sin alias), con `brillo` < 1 apagando los agudos y un vibrato suave en Hz."""
    t = t_(dur)
    fase = 2 * np.pi * f * t
    if vibrato:
        fase += 0.004 * f / vibrato * np.sin(2 * np.pi * vibrato * t) * np.minimum(1, t / 0.4)
    x = np.zeros_like(t)
    for k in range(1, armonicos + 1):
        if f * k > SR / 2.2:
            break
        x += np.sin(k * fase) / k * brillo ** (k - 1)
    return x


def timbal(f: float, dur: float = 2.0) -> np.ndarray:
    """Un golpe de timbal: parciales inarmónicos que bajan un poco de tono y caen, con el parche del mazo."""
    t = t_(dur)
    cae = 1 - 0.03 * (1 - np.exp(-t * 12))
    x = sum(a * np.sin(2 * np.pi * f * r * np.cumsum(cae) / SR) * np.exp(-t * d)
            for r, a, d in ((1, 1.0, 1.6), (1.5, 0.5, 2.4), (1.98, 0.3, 3.5), (2.44, 0.15, 5)))
    mazo = filtrar(_rng.standard_normal(len(t)), 80, 1200) * np.exp(-t * 40) * 0.6
    return np.tanh(1.3 * (x + mazo)) * np.minimum(1, t * 2000)


def redoble(f: float, dur: float, crece: bool = True) -> np.ndarray:
    """Redoble de timbal que crece (o se apaga): golpes muy seguidos con algo de azar."""
    pista = np.zeros(int(dur * SR) + SR)
    t, i = 0.0, 0
    while t < dur:
        g = (t / dur if crece else 1 - t / dur) * 0.7 + 0.15
        golpe = timbal(f, 0.5) * g * _rng.uniform(0.8, 1.0)
        a = int(t * SR)
        pista[a:a + len(golpe)] += golpe[: len(pista) - a]
        t += 0.055 + _rng.uniform(-0.008, 0.008)
        i += 1
    return pista[: int(dur * SR)] * 0.5


def metales(f: float, dur: float, fuerza: float = 1.0) -> np.ndarray:
    """Metales (trompas y trombones): se abren al atacar, con vibrato que llega tarde."""
    t = t_(dur)
    x = sierra(f, dur, 14, 0.75 + 0.15 * fuerza, vibrato=5.2)
    abre = np.minimum(1, t / 0.08)
    x = filtrar(x, 60, 900 + 2600 * fuerza) * (0.6 + 0.4 * abre)
    return np.tanh(1.2 * x) * envolvente(dur, 0.035, 0, 0.12)


def cuerdas(f: float, dur: float, tremolo: float = 0.0, ataque: float = 0.25) -> np.ndarray:
    """Una sección de cuerdas: tres sierras desafinadas apenas; con `tremolo` (Hz), el arco que tiembla."""
    t = t_(dur)
    x = sum(sierra(f * d, dur, 20, 0.85, vibrato=5.5 + 0.4 * i) for i, d in enumerate((0.998, 1.0, 1.0025))) / 3
    if tremolo:
        x *= 0.65 + 0.35 * np.sin(2 * np.pi * tremolo * t + _rng.uniform(0, 6.28))
    return filtrar(x, 90, 4200) * envolvente(dur, ataque, 0, 0.3)


def arpa(f: float, dur: float = 1.6) -> np.ndarray:
    """Una cuerda de arpa: pulsada, brillante al principio y redonda al final."""
    t = t_(dur)
    x = sum(np.sin(2 * np.pi * f * k * t) * np.exp(-t * (2.2 + 2.5 * k)) / k for k in range(1, 7))
    return x * np.minimum(1, t * 3000)


def platillo(dur: float, al_reves: bool = False) -> np.ndarray:
    """Un platillo: ruido agudo que cae; `al_reves` lo hace crecer hasta el final (la subida antes del golpe)."""
    t = t_(dur)
    x = filtrar(_rng.standard_normal(len(t)), 3500, 14000)
    e = np.exp(-t / (dur * 0.35))
    return x * (e[::-1] if al_reves else e * np.minimum(1, t * 800)) * 0.5


def poner(pista: np.ndarray, x: np.ndarray, inicio: float, gan: float = 1.0, pan: float = 0.0) -> None:
    """Suma `x` (mono o estéreo) en `pista` desde `inicio` s; `pan` de -1 (izquierda) a 1 (derecha)."""
    i = int(inicio * SR)
    if i >= len(pista):
        return
    m = min(len(x), len(pista) - i)
    if x.ndim == 1:
        izq, der = np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)
        x = np.stack([x * izq, x * der], axis=1) * np.sqrt(2)
    pista[i:i + m] += x[:m] * gan


def reverb(x: np.ndarray, segundos: float = 2.2, mezcla: float = 0.28, oscura: float = 5000) -> np.ndarray:
    """Una sala: la respuesta es ruido que se apaga en `segundos` (distinto en cada canal, para que abra)."""
    n = int(segundos * SR)
    t = np.arange(n) / SR
    ir = np.stack([filtrar(_rng.standard_normal(n), 200, oscura) for _ in range(2)], axis=1) * np.exp(-t * 6.9 / segundos)[:, None]
    ir[: int(0.012 * SR)] = 0
    ir /= np.sqrt((ir ** 2).sum(axis=0))
    largo = len(x) + n
    tam = 1 << (largo - 1).bit_length()
    humedo = np.fft.irfft(np.fft.rfft(x, tam, axis=0) * np.fft.rfft(ir, tam, axis=0), tam, axis=0)[: len(x)]
    return x * (1 - mezcla) + humedo * mezcla * 3


def guardar(x: np.ndarray, salida: Path, pico: float = 0.89) -> None:
    """Normaliza a `pico`, suaviza los últimos 30 ms y guarda: `.wav` tal cual, otra extensión con FFmpeg (`.ogg`: Opus)."""
    x = x / (np.max(np.abs(x)) + 1e-9) * pico
    cola = min(len(x), int(0.03 * SR))
    x[-cola:] *= np.linspace(1, 0, cola)[:, None]
    salida.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="sloth-sintesis-") as d:
        wav = salida if salida.suffix == ".wav" else Path(d) / "x.wav"
        with wave.open(str(wav), "wb") as w:
            w.setnchannels(2)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes((x * 32767).astype("<i2").tobytes())
        if wav != salida:
            codec = ["-c:a", "libopus", "-b:a", "160k"] if salida.suffix == ".ogg" else []
            subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-v", "error", "-y", "-i", str(wav), *codec, str(salida)], check=True)
