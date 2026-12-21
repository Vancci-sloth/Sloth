# video-base

Lo que comparten los estilos de vídeo: el lote, los errores ya vistos y los scripts. No es una skill (no tiene
`SKILL.md` ni card): la leen y la usan las skills de cada estilo, que se quedan solo con lo suyo.

- **La usan:** `reel-collage` y `video-explicativo` (sus scripts, `LOTE.md` y este archivo; `video-explicativo`, también
  las huellas), `video-documental` (el motor, `sloth.py`, `chrome.mjs`, el render, masterizar y comprobar), `frutinovela`
  (`FLOW.md`, `PERSONAJES.md` y `personajes.py`, `sloth.py`, la hoja, masterizar, comprobar, la portada y los efectos), los estilos que hace
  cada quien con `crear-estilo` y los procesos de Python de Sloth (`sloth.py`). **`motion-graphics`** usa el motor
  ([`MOTOR.md`](MOTOR.md), `momentos.py`), `chrome.mjs` y `ffmpeg.mjs` para dibujar, `voz.py`, y `musica.py` (con su
  `--bpm`), `masterizar.mjs`, `portada.mjs`, `comprobar.mjs`, la hoja y `personajes.py` (los planos generados con
  personajes); su kit y su director son suyos. **`video-anime`**, lo mismo (sin la música a compás) más `portada_ia.py`
  para generar sus imágenes y clips en Flow o con ChatGPT. **`tutorial-web`**, igual: el motor, `chrome.mjs` (también
  para abrir la página que enseña), `render-kit.mjs`, `voz.py`, `masterizar.mjs`, la portada, `comprobar.mjs` y la hoja.
  **`clips-video-largo`** no renderiza: corta con FFmpeg. Usa `bajar` de `fuente.py`, `sloth.py` (`proceso`,
  `wav16k`, `ffmpeg_h264`), `masterizar.mjs`, `comprobar.mjs`, `portada_sin_ia.mjs`, `portada.mjs` y la hoja.
- **`estilo-libre`** mezcla escenas de los estilos que traen `tramo.json` (hoy Low-Poly y Motion Graphics): usa el
  motor, `voz.py` (con `recortar`, el trozo de voz de cada escena), `musica.py`, `masterizar.mjs`, la portada,
  `comprobar.mjs` y la hoja, y el `hacer.py --tramo` de cada estilo ([MOTOR.md](MOTOR.md), «Un tramo de una mezcla»).
- **`video-el-diff`** se hace con el motor común ([`MOTOR.md`](MOTOR.md), `scripts/momentos.py`), pero su plantilla y
  su director son suyos: el usuario los afina a mano, y desde aquí no se les mueve nada. Además toma prestados
  `chrome.mjs`, `recorte.py`, la portada (`PORTADA.md`, `portada_sin_ia.mjs`) y `sloth.py` (con su `ffmpeg_h264`), así
  que un cambio en ellos también le llega.

| Archivo | Qué es |
|---|---|
| [ESTILO.md](ESTILO.md) | Lo que necesita todo estilo: los 30 requisitos con que se hace, se comparte y se aprueba uno, y cuáles comprueba Sloth solo |
| [MOTOR.md](MOTOR.md) | El motor: un video desde `momentos.json` (qué se ve en cada palabra) y un `hacer.py` que hace lo demás. El contrato que siguen el explicativo, el documental y El Diff, y con el que nace un estilo nuevo |
| [FORMATO.md](FORMATO.md) | Vertical u horizontal: todo estilo hace los dos, y qué cambia de uno a otro (`Formato:` del mensaje) |
| [LOTE.md](LOTE.md) | Lo que cambia cuando el vídeo es uno de un lote; solo se lee si el mensaje trae `Lote:` |
| [PORTADA.md](PORTADA.md) | La portada que todo vídeo vertical lleva de primer fotograma, en el estilo de su vídeo, y la miniatura de YouTube del horizontal |
| [EFECTOS.md](EFECTOS.md) | Los efectos de sonido bajo la voz (línea `Efectos:`): los sonidos comunes de `sonidos/`, cómo se componen y cómo se mezclan con ducking |
| [VOZ.md](VOZ.md) | La voz que el usuario elige al pedir el vídeo (`Voz:` del mensaje): mandarla él o generarla tú en AI Studio con el MCP `voz` |
| [FLOW.md](FLOW.md) | La línea `Imágenes:` (con ChatGPT o con Google Flow), los clips de Flow y Meta Muse, con lo que gastan |
| [PERSONAJES.md](PERSONAJES.md) | Los mismos personajes en todas las escenas generadas: el elenco, la hoja de cada uno (hecha una vez) y cómo va de referencia en cada imagen y clip |
| [SERIES.md](SERIES.md) | Las series (`series/`), formatos fijos del canal para todo estilo: Sloth las ofrece al crear un vídeo; solo se lee si el mensaje trae `Serie:` |
| `scripts/` | Las herramientas (abajo) |

`<base>` es esta carpeta, `video-base`, junto a las skills de cada estilo.

## Errores ya vistos

Una regla por línea, con su porqué. Las de un solo estilo van en su skill; las que piden un cambio en un script, mejor
en el script.

### Windows, Python y FFmpeg

- El Python de Sloth se lanza siempre con `-E -s -B -X utf8` (`scripts/sloth.py` ya lo hace). Sin `-B` reescribe sus
  `.pyc`, Sloth cree que el entorno se dañó y vuelve a bajar 4 GB. yt-dlp va como módulo (`-m yt_dlp`): el `.exe` no
  arranca.
- Los parches de varias líneas van en un `.py` o con la herramienta de edición, no en un heredoc de bash. Y al escribir
  un archivo desde Python en Windows, `newline="\n"`: si no, lo pasa a CRLF y el diff sale entero.
- FFmpeg dentro de un ciclo de la shell, con `-nostdin` (se come la entrada del ciclo).
- En `drawtext`, la ruta de la fuente en Windows se escapa: `C\:/Windows/Fonts/arial.ttf`.
- H.264 en `yuv420p` pide ancho y alto pares.
- Para recodificar un vídeo en H.264, `ffmpeg_h264` (`sloth.py`) o `ffmpegH264` (`ffmpeg.mjs`), no `libx264` a mano:
  usan la NVIDIA si de verdad codifica (varias veces más rápido) y vuelven a x264 si no hay o falla. Les das el crf de
  x264. En clips de menos de un segundo no gana: arrancar NVENC cuesta más que lo que ahorra.
- Remotion saca `yuvj420p` (rango completo) aunque se le pida `--pixel-format=yuv420p`; hay reproductores que lo ven
  lavado. Hace falta además `--color-space=bt709`. `comprobar.mjs` lo marca.
- `loudnorm` solo no limita el true peak: un episodio salió a +0,7 dBTP. `masterizar.mjs` limita con sobremuestreo.

### El disco

- Un render deja gigas: un `bundle()` de Remotion copia `public/` entero a %TEMP% y no lo borra. Empaqueta con
  `remotion.cjs` (`empaquetar`), renderiza después de `comprobar_disco` (`espacio.py`) y no metas en `public/` lo que el
  video no usa (la grabación original va en `fuentes/`). Un video nuevo enlaza su `node_modules` (`enlazar_modulos`):
  nunca lo copies de otro, y no corras `npm install` dentro de un video, cambiaría el de todos. Si a un estilo le falta un
  paquete, va en el `package.json` y el `package-lock.json` de su plantilla.

### Lo que adjunta el usuario

- Cada imagen del mensaje trae su ruta en una línea `Imagen adjunta: <ruta>` (en `data\attachments` de Sloth). Si va en
  el video, cópiala a `public/` de la raíz del proyecto (la carpeta con su `package.json`, la de `Carpeta:`) y úsala con
  `staticFile('<nombre>')`: Remotion no sirve una ruta absoluta ni una de fuera de `public/`, y el primer render salía
  sin ella. No la busques por el disco ni la pidas otra vez.
- **Una imagen adjunta es la referencia del usuario y manda sobre lo guardado** (biblioteca de modelos, poses, estilos,
  fichas): ábrela con Read antes de planear, haz el trabajo desde ella y no la sustituyas por algo que ya haya. Lo
  guardado solo se reutiliza si coincide con lo que se ve en la imagen, no con su ficha. Si no puedes verla (un modelo sin
  visión), dilo **una sola vez** en una línea, sigue con lo que sí puedes hacer (medirla, el texto del pedido) y marca como
  supuesto lo que no viste; no cambies de sujeto ni te quedes repitiéndolo. Las skills de video remiten a esta regla.

### Chrome y la captura

- Nunca una ruta fija a Chrome con su versión: se rompe con la siguiente actualización. `chrome.mjs` lo busca solo, y
  `CHROME` lo fuerza.
- Espera a `document.fonts.ready` antes del primer fotograma, o el primero sale con la fuente de reserva.
- El agente de Chrome headless (`HeadlessChrome`) está bloqueado en x.com; Edge headless no baja de ~500 px de ancho.

### El turno

- No cierres el turno con el vídeo a medias. Si una comprobación falla (`medir.py`, `comprobar.mjs`), arregla lo que dice
  y vuelve a renderizar hasta que pase: un vídeo de Codex cerró su turno con un borrador que no pasaba la de movimiento
  y el usuario se quedó esperando. Sloth lee de las etapas de la card lo que falta y te pide que sigas, pero cada vuelta
  cuesta. Cierra solo con el vídeo y la portada hechos, o con una pregunta cuando necesites algo que solo puede darte el
  usuario (su voz, una foto, elegir).

### Revisar

- Hojas de contacto, no cuadros sueltos: un revisor que abrió 90 imágenes sueltas gastó la mitad de su costo en eso.
- Revisa cada momento cuando ya terminó de entrar (al 85–95 % de su tramo), no al 70 %: lo que aún se está dibujando
  parece un error y no lo es.
- El audio no lo oyes. Compruébalo por cifras (`masterizar.mjs`, `comprobar.mjs`) y, si hay voz,
  transcribiéndolo (`sloth.transcribir`). Dile al usuario qué no pudiste comprobar.

## Un estilo nuevo

Cumple [lo que necesita todo estilo](ESTILO.md); lo de abajo es por qué.
Su skill dice lo suyo y usa de aquí lo que ya existe: si te ves copiando un párrafo o un script de otro estilo, va
aquí. Nace con su card en `cards.json` de Sloth, con sus `etapas`, cada una con su `fase` (`idea`, `guion`, `sonido`,
`video` o `entrega`: Idea · Guion · Sonido y voz · Video · Entrega, ver `FASES` en `shared/types.ts` de Sloth). `listo`
es el glob que la da por hecha y, si no dice otra cosa en `muestra`, lo que el panel enseña de ella. El video terminado
es el de la etapa «Video». Hace los dos formatos, vertical y horizontal ([FORMATO.md](FORMATO.md)): su plantilla
compone los dos y su skill dice, en su sección «Formato», cómo se acomoda en cada uno. Lleva su portada
([PORTADA.md](PORTADA.md)): su skill dice cómo se ve la suya, su `final.py` la vuelve a poner si ya existe (solo en
vertical) y su card tiene la etapa «Portada» (fase `entrega`).

## Los scripts

Todos dicen cómo se usan si los corres sin argumentos. Node sin dependencias y FFmpeg en el PATH.

| Script | Qué hace |
|---|---|
| `masterizar.mjs crudo.wav audio.wav` | −14 LUFS y true peak ≤ −1 dBTP, 48 kHz 24 bits; falla si no lo clava. Usa soxr si FFmpeg lo trae, o su remuestreador de serie si no |
| `voz.py` (librería) | La voz de los estilos del motor (Low-Poly, Motion Graphics, Cúbico, el estilo libre): `conseguir` la genera en AI Studio (`--studio`) o toma la grabación (`--audio`), y `palabras` dice en qué segundo va cada palabra (WhisperX). Ninguna de las dos se repite mientras no cambie el guion o la voz. `recortar` deja el trozo de una escena de una mezcla, con sus palabras, en la carpeta de la escena |
| `musica.py --poner video.mp4 [--pista a.mp3]` | La línea `Música: de fondo`: música sintetizada (libre de derechos) o la `--pista` del usuario bajo la voz del video terminado, que baja sola al hablar; masterizada y sin tocar la imagen. Una segunda vez no hace nada |
| `efectos.py voz marcas.json salida.wav [--nivel bajos]` | La línea `Efectos:`: cada efecto en su segundo bajo la voz, que lo aparta al hablar; sin masterizar. Solo FFmpeg ([EFECTOS.md](EFECTOS.md)) |
| `sintesis.py` (librería) | Instrumentos sintetizados (timbal, metales, cuerdas, arpa, platillo, sala) para componer efectos propios, CC0. Necesita numpy; solo al componer, no al hacer un video |
| `comprobar.mjs video.mp4 --duracion 10 --fps 30 --tamano 1080x1920` | Códec, tamaño, fps, fotogramas, audio, sonoridad, pico, faststart, negros, arranque vacío |
| `hoja.mjs video.mp4 hoja.png [--n 16 \| --cada 0.25 \| --t …] [--zonas] [--recomprimir 3M]` | Hoja de contacto con tiempos; zonas seguras; prueba de recompresión |
| `hoja.mjs carpeta hoja.png` | Hoja de una carpeta de imágenes |
| `portada.mjs video.mp4 portada.png` | Pone la portada como primer fotograma, en un segundo y sin recodificar el vídeo (si no puede, recodifica); otra vez, la cambia |
| `portada_ia.py <chatgpt\|modelo de Flow> salida.png --titulo "…" --estilo "…" --que "…" [--ref img]… [--horizontal]` | La portada con IA de fondo, desde el principio y sin cuadros del vídeo, con lo elegido en `Imágenes:`; deja `salida.png.json` con cómo va y lo que gastó, y si no hay cuenta o falla, lo dice para que el estilo use su respaldo |
| `portada_sin_ia.mjs video.mp4 portada.png --titulo "…" [--horizontal]` | La portada sin cuenta de ChatGPT: un cuadro del vídeo y el título encima, en la zona que se ve; con `--horizontal`, la miniatura de YouTube (1280x720) |
| `chrome.mjs` (librería) | Busca Chrome o Edge (o el de `CHROME`) y lo abre sin ventana: `abrirChrome({ ancho, alto })`. En macOS captura sin el modo determinista del headless shell, que allí puede impedir el arranque; Windows y Linux conservan ese modo |
| `sloth.py`, `fuente.py` | El Python de Sloth (el transcriptor, yt-dlp) y bajar y transcribir un vídeo. `proceso()` dice antes cuánto tardará la voz en este equipo y luego cuánto falta, cada 10 %. WhisperX va de uno en uno en toda la máquina (`turno_gpu`) y, con una NVIDIA, ya cargado (`voz_viva.py`, que se va tras 10 min sin uso): 6 min de voz salen en ~40 s en vez de cargar Whisper cada vez (de 36 s a 10 min con la máquina ocupada), y las descargas de YouTube también (`turno_youtube`): los vídeos de un lote esperan ahí su turno. `vectorizar` usa el modelo de vectores ya cargado (`vectores_vivo.py`, que se va tras 10 min sin uso): un texto nuevo tarda menos de un segundo en vez de ~18. Un video de YouTube que otro vídeo ya bajó se enlaza de su carpeta en vez de bajarlo |
| `huellas.py buscar\|revisar\|cerrar <skill>` | Que ningún vídeo de un estilo salga igual a otro ya hecho: la huella de cada uno (lo que cuenta y cómo se ve, y su hoja de ocho cuadros) en `<skill>/huellas/`, comparada contra todas por el script, que solo dice lo que choca. Python del sistema con numpy y Pillow; los textos, con los vectores de Sloth |
| `banco.py ver\|tomar\|guardar <skill> <serie>` | El banco de historias de una serie, en `<skill>/series/banco/`: las candidatas ya leídas y comprobadas que no se usaron ([SERIES.md](SERIES.md)) |
| `espacio.py` (librería) | El disco: `enlazar_modulos` (un solo `node_modules` por plantilla, en %LOCALAPPDATA%/sloth-modulos, enlazado desde cada video: antes cada uno copiaba ~1 GB), `limpiar_temporales` (las `remotion-*` de %TEMP% que dejan los renders cortados) y `comprobar_disco` (para antes de renderizar sin espacio). Sloth hace lo mismo en Opciones → Espacio en disco |
| `equipo.cjs` (librería) | El render según este equipo: `tarjeta3D()` (avisa si Chrome dibuja el 3D por software), `estimado(cuadros)` y `falta(parte, desde)` para decir cuánto tardará, y `anotarRender()` del final, que Sloth enseña en Opciones → Tu equipo |
| `momentos.py` (librería) | Lo común de los `hacer.py` del motor ([MOTOR.md](MOTOR.md)): anclar cada momento a su palabra, decir todos los ✗ de una vez, los pasos con su segundo (`revision/tiempos.json`, `✓ listo`), lo que mira quien juzga (`hoja`, `tiras`, `pares`) y la portada con IA de todo estilo (`con_imagenes`, `pedir_portada`, `esperar_portada`) |
| `render.cjs <salida.mp4> --id=<composición>` | El render de un proyecto de Remotion con un solo Chrome, diciendo cuánto falta, y puesto en su sitio aunque el estudio tenga abierto el de antes. `--antes=<módulo>` prepara algo en el paquete antes de dibujar (el documental saca ahí los cuadros de sus clips: 6 veces más rápido) |
| `remotion.cjs` (librería) | `empaquetar(raiz)`: el `bundle()` de Remotion en una carpeta de %TEMP% que se borra al terminar (la de Remotion se quedaba, con una copia de `public/`). Todo script que empaquete usa este |
| `stock.py estado\|buscar\|bajar …` (y librería) | Fotos y clips de stock gratis de Pexels y Pixabay con la llave del usuario (Opciones → Voz e imágenes → Fotos y videos de stock): busca por texto, orientación y duración mínima, baja una vez por id a una caché de todos los videos, respeta el límite de cada API y apunta autor, fuente y licencia en `CREDITOS.md` del video. En el motor, `"stock"` de un momento ([MOTOR.md](MOTOR.md)); sin llave, el estilo sigue como siempre |
| `recorte.py foto.jpg salida.png [--borde]` | Quita el fondo con rembg (o respeta el alfa que traiga) y corta al contenido; con `--borde`, un borde blanco de tijera. También una carpeta entera |
| `magnific.py imagen\|mystic\|video …` | Magnific con la llave del usuario, por Sloth: sube la resolución de una imagen (`--escala 2\|4`) o de un video (`--resolucion 1k\|2k\|4k`), o crea una imagen con Mystic. Gasta sus créditos: solo si lo pide ([FLOW.md](FLOW.md), «Magnific») |
| `personajes.py hojas\|revisa\|pie <elenco> …` | El elenco de un video ([PERSONAJES.md](PERSONAJES.md)): hace la hoja de cada personaje una sola vez (vuelve a hacerla si cambia su descripción), revisa `elenco.json` y escribe lo que va al final del prompt de cada escena con las hojas que van en `referencias`. También como librería (`hacer_hojas`, `referencias`, `pie`) |
| `fundir.py original editada salida --plan='{…}'` | Funde una imagen editada por IA sobre su original: solo lo de dentro de las zonas del plan viene de la editada, y lo demás son los píxeles del original (iguala antes el color). Lo usa el editor de Imágenes; sale con 3 si cambió la proporción |

## Cambiar la base

Un cambio aquí cambia todos los estilos que la usan. Pruébalo antes en un video de prueba de cada estilo que la usa.
