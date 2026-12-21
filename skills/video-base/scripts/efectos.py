"""
Pone efectos de sonido debajo de la voz de un video, cada uno en su segundo, y los aparta cuando hablan (ducking). Solo
FFmpeg: los efectos ya van compuestos (`video-base/sonidos/` y los `sonidos/` de cada estilo, ver EFECTOS.md).

    python -B -X utf8 efectos.py <voz> <marcas.json> <salida.wav> [--nivel normales|bajos]

`<voz>` es cualquier archivo con el audio del video (un WAV, el MKV crudo). `marcas.json` es una lista:
`[{"sonido": "revelacion", "t": 12.4, "nivel": -3}]`. `sonido` es la ruta de un audio o el nombre de uno de
`video-base/sonidos/`; `t`, el segundo del video en que empieza; `nivel`, cuántos LU queda bajo la voz cuando nadie
habla (0: igual de fuerte; −6: la mitad). Cuando hablan, el compresor lo baja unos 8 dB más, con la voz de llave. La
salida es un WAV de 32 bits flotantes del largo de la voz, sin masterizar: el estilo la masteriza después
(`masterizar.mjs`, −14 LUFS y −1 dBTP), y así el volumen final de las redes no cambia con los efectos.

`--nivel` es la línea `Efectos:` del mensaje, que el usuario elige en el compositor (`lineaEfectos` de Sloth):
`normales` como dice cada marca, `bajos` 6 dB menos. `apagados` no llama a esto.
"""

import json
import re
import subprocess
import sys
from pathlib import Path

SR = 48000
SONIDOS = Path(__file__).resolve().parent.parent / "sonidos"
# Lo que baja cada nivel de la línea `Efectos:`; `apagados` no lleva efectos.
NIVELES = {"normales": 0.0, "bajos": -6.0}
# La voz se lleva a este volumen solo para usarla de llave del compresor: así el umbral vale igual con una voz baja.
LLAVE_LUFS = -16.0


def nivel_de(texto: str | None) -> str:
    """`normales`, `bajos` o `apagados`, de la línea `Efectos:` o de `--efectos`. Sin nada, `normales`."""
    t = (texto or "normales").strip().lower()
    for n in ("apagados", "bajos", "normales"):
        if t.startswith(n[:4]):
            return n
    raise SystemExit(f"✗ Efectos: «{texto}» no es normales, bajos ni apagados.")


def ffmpeg(*args: str) -> str:
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostdin", "-y", *args], capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        raise SystemExit(f"✗ FFmpeg falló:\n{r.stderr[-2000:]}")
    return r.stderr


def sonoridad(archivo: Path) -> float:
    """LUFS integrados del primer audio, con `ebur128`. −inf si es silencio."""
    err = ffmpeg("-i", str(archivo), "-map", "0:a:0", "-af", "ebur128", "-f", "null", "-")
    m = re.search(r"I:\s+(-?[\d.]+|-inf) LUFS", err[err.rfind("Summary:"):])
    return float("-inf") if not m or m.group(1) == "-inf" else float(m.group(1))


def duracion(archivo: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=duration:format=duration",
                        "-of", "default=nw=1:nk=1", str(archivo)], capture_output=True, text=True, check=True)
    return max(float(v) for v in r.stdout.split() if re.fullmatch(r"[\d.]+", v))


def sonido(nombre: str | Path) -> Path:
    """La ruta de un efecto: tal cual si existe, o el `<nombre>.ogg` de `video-base/sonidos/`."""
    p = Path(nombre)
    if p.is_file():
        return p
    comun = SONIDOS / f"{nombre}.ogg"
    if comun.is_file():
        return comun
    raise SystemExit(f"✗ No encuentro el efecto «{nombre}» (ni como archivo ni en {SONIDOS}).")


def mezclar(voz: Path, marcas: list[dict], salida: Path, nivel: str = "normales") -> list[str]:
    """Mezcla las `marcas` bajo la voz de `voz` en `salida` (ver el encabezado). Devuelve un renglón por efecto puesto."""
    dur = duracion(voz)
    marcas = [m for m in marcas if 0 <= float(m["t"]) < dur]
    if not marcas or nivel == "apagados":
        ffmpeg("-v", "error", "-i", str(voz), "-map", "0:a:0", "-ar", str(SR), "-ac", "2", "-c:a", "pcm_f32le", str(salida))
        return []
    lufs_voz = sonoridad(voz)
    if lufs_voz == float("-inf"):
        lufs_voz = LLAVE_LUFS
    medidos: dict[Path, float] = {}
    entradas, filtros, renglones = ["-i", str(voz)], [], []
    for i, m in enumerate(marcas):
        ruta = sonido(m["sonido"])
        if ruta not in medidos:
            medidos[ruta] = sonoridad(ruta)
        ganancia = lufs_voz + float(m.get("nivel", -6)) + NIVELES[nivel] - medidos[ruta]
        ms = round(float(m["t"]) * 1000)
        entradas += ["-i", str(ruta)]
        filtros.append(f"[{i + 1}:a]aresample={SR},aformat=sample_fmts=fltp:channel_layouts=stereo,volume={ganancia:.2f}dB,adelay={ms}:all=1[e{i}]")
        renglones.append(f"{float(m['t']):7.2f} s  {m.get('nombre') or ruta.stem}  ({float(m.get('nivel', -6)) + NIVELES[nivel]:+.0f} LU bajo la voz)")
    n = len(marcas)
    filtros.append("".join(f"[e{i}]" for i in range(n)) + f"amix=inputs={n}:duration=longest:normalize=0,apad,atrim=0:{dur:.3f}[ef]")
    filtros.append(f"[0:a]aresample={SR},aformat=sample_fmts=fltp:channel_layouts=stereo,asplit=2[v][k]")
    filtros.append(f"[k]volume={LLAVE_LUFS - lufs_voz:.2f}dB[llave]")
    filtros.append("[ef][llave]sidechaincompress=threshold=0.05:ratio=3:attack=20:release=400:knee=4[efd]")
    filtros.append("[v][efd]amix=inputs=2:duration=first:normalize=0[a]")
    ffmpeg("-v", "error", *entradas, "-filter_complex", ";".join(filtros), "-map", "[a]", "-c:a", "pcm_f32le", str(salida))
    return renglones


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    a = sys.argv[1:]
    nivel = "normales"
    if "--nivel" in a:
        i = a.index("--nivel")
        nivel = nivel_de(a[i + 1] if i + 1 < len(a) else None)
        del a[i:i + 2]
    if len(a) != 3:
        sys.exit(__doc__)
    voz, marcas, salida = Path(a[0]), json.loads(Path(a[1]).read_text(encoding="utf-8")), Path(a[2])
    for r in mezclar(voz, marcas, salida, nivel):
        print(r)
    print(f"listo: {salida}")


if __name__ == "__main__":
    main()
