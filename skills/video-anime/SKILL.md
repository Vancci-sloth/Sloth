---
name: video-anime
description: Hace un video Anime, vertical (TikTok, Reels, Shorts) u horizontal (YouTube). Es una historia corta contada como un episodio de anime 2D original (línea limpia, cel shading, ojos grandes, fondos pintados) con los mismos personajes en todas las escenas, generados en Google Flow o con ChatGPT, una voz que la narra (de AI Studio o la del usuario), subtítulos, cámara, líneas de acción y, si se piden, clips animados. Úsala cuando pidan un video de anime, una historia o un cuento en anime, un episodio, otra parte de una que ya se hizo o convertir a alguien en personaje de anime.
---

# Anime

Escribes **dos archivos** y corres **un comando**: `guion.md` (lo que dice la voz) y `momentos.json` (quién sale, dónde y
qué pasa en cada palabra), y `scripts/hacer.py` hace lo demás: genera las hojas de los personajes, los fondos y un
cuadro por momento, pide la voz, dibuja cada cuadro con su cámara y sus efectos, pone los subtítulos y la portada. El
director (`kit/anime.js`) decide la cámara, los efectos «de dos en dos», los cortes y la letra. **No escribas código ni
abras el kit**: lo que el video necesita se dice en `momentos.json`. Si algo no cabe ahí, falta en el director: díselo al
usuario.

`<skill>` es esta carpeta y `<base>` es `video-base`, junto a ella. Lee su [`LEEME.md`](../video-base/LEEME.md) (los errores
ya vistos) y su [`FLOW.md`](../video-base/FLOW.md) (lo que gastan Flow y Meta Muse y qué hacer si fallan). Los scripts van
con el `python` del sistema y desde la carpeta del video.

## El estilo (no se negocia)

- **Anime 2D de verdad.** Línea limpia y segura, cel shading de una sombra dura y un brillo, ojos grandes con su brillo,
  proporciones de anime y fondos pintados a mano con profundidad. Lo pega `material.py` a cada pedido: no lo escribas tú.
- **Original.** Ningún personaje, nombre, estudio, autor ni serie que exista, ni «al estilo de» nadie. `hacer.py
  --revisa` frena los nombres conocidos, pero la regla es tuya: si el usuario pide uno, dile que el estilo hace los suyos
  y propón uno parecido en el tema, no en la cara.
- **Los mismos personajes en todas las escenas.** Cada uno nace con su hoja (de cuerpo entero, de frente, sobre gris), y
  cada cuadro se genera con las hojas de quienes salen y el fondo de su lugar de referencias. Por eso «es» describe lo
  que no cambia (pelo, ojos, ropa de siempre, una marca suya) y el «pide» de cada momento lo nombra.
- **Se entiende desde el segundo 1.** La primera frase ya es el conflicto, con el protagonista haciendo algo; nada de
  «había una vez». Cada momento enseña justo lo que dice la voz, y el final se tuerce o deja la pregunta.
- **Animación limitada, como el anime de tele.** Cada momento es un cuadro pintado que la cámara recorre (acercarse,
  recorrer el lugar, subir), con efectos dibujados a 12 por segundo; los momentos clave pueden ir animados con un clip.

## Formato

Sloth manda `Formato: vertical` o `Formato: horizontal` y va en `momentos.json` como `"formato"` (sin él, vertical).

- **`Formato: vertical`** (1080×1920): los cuadros y los fondos se generan en 9:16, con las caras y la acción en la banda
  del centro; los subtítulos van a 2/3 de la altura, dentro de lo que la red no tapa. La portada es su primer cuadro.
- **`Formato: horizontal`** (1920×1080, para YouTube): todo se genera en 16:9, con encuadres de cine (los personajes a
  los tercios, el lugar a lo ancho) y los subtítulos abajo. La portada es la miniatura de 1280×720, que no entra en el video.

Si piden el otro formato, es otro video: los cuadros se vuelven a generar en el suyo (las hojas de los personajes sirven).

## El guion

- **Una historia, no un resumen**: de 30 a 75 s, unas 2,6 palabras por segundo (`--revisa` lo estima). Drama escolar,
  fantasía, acción, romance, misterio, comedia, la vida diaria o lo sobrenatural: lo que pida el usuario, con un giro propio.
- Narrada en tercera persona o por el protagonista, en frases cortas y del día a día. Lo que sienten se ve en el cuadro.
- `guion.md`: `# Título de dos a cinco palabras` (va en la portada) y el texto en párrafos. Las indicaciones para la voz
  (`<short pause>`, `[whispers]`) se pueden poner: no salen en los subtítulos.
- Si es otra parte de una que ya se hizo, lee su `guion.md` y su `momentos.json` y sigue desde su final.

## momentos.json

```json
{
  "formato": "vertical",
  "final": "Continuará…",
  "personajes": [
    { "nombre": "Nao", "es": "a 16-year-old girl, short messy black hair with one teal streak, big amber eyes, oversized yellow raincoat over a navy school uniform, red sneakers, a small bandage on her left cheek" },
    { "nombre": "Ren", "es": "a tall 17-year-old boy, silver hair tied in a low ponytail, grey eyes, black hoodie with a white crescent on the chest, headphones around his neck" }
  ],
  "lugares": [
    { "nombre": "andén", "es": "an empty rural train platform at dusk, wooden bench, a glowing vending machine, power lines against a purple and orange sky" }
  ],
  "momentos": [
    { "palabra": "Nao perdió", "en": "andén", "salen": ["Nao"], "plano": "general", "pide": "Nao runs along the platform as the last train leaves, reaching out", "efecto": "lineas" },
    { "palabra": "Entonces", "salen": ["Nao", "Ren"], "plano": "medio", "pide": "Ren sits on the bench behind Nao, holding her lost phone, smiling" },
    { "palabra": "lo conocía", "salen": ["Nao"], "plano": "cerca", "pide": "Nao turns around, shocked, eyes wide, rain starting", "efecto": "impacto", "anima": true }
  ]
}
```

- **`personajes`** (de 1 a 4): `nombre` (como lo dice el guion) y `es`, **en inglés**: edad, pelo, ojos, ropa de siempre y
  una marca suya. `ref` (opcional): una imagen de la carpeta del video para hacerlo a partir de ella (la foto del
  usuario o de su perro, que el estilo redibuja en anime).
- **`lugares`** (de 1 a 8): `nombre` y `es`, en inglés, el sitio vacío: se pinta sin nadie y es la referencia de cada cuadro.
- **`momentos`** (de 3 a 30), uno por cuadro, en el orden en que se dicen:
  - **`palabra`**: de una a tres palabras de `guion.md`, seguidas y tal cual (`vez: 2` si se repiten). El cuadro entra
    cuando la voz la dice. La del primero es la primera del guion. Cada uno dura de 0,7 a 7 s (8 si va animado): si
    dura más, pártelo con otra palabra.
  - **`pide`**: en inglés, una escena, con los nombres de quienes salen y qué hacen o sienten. No escribas cómo se ve (línea,
    colores, «no text»): eso lo pone el estilo.
  - `en`: el lugar (sin él, el del momento anterior; el primero lo lleva). `salen`: de 0 a 3 nombres de `personajes`.
  - `plano`: `general` (el lugar, los personajes chicos), `medio` (de la cintura arriba; el de serie), `cerca` (la cara,
    la emoción) o `detalle` (los ojos, las manos, un objeto). Alterna: dos seguidos iguales se sienten quietos.
  - `camara` (casi nunca hace falta: el director la elige por el plano): `quieta`, `acerca`, `aleja`, `izquierda`,
    `derecha`, `sube`, `baja` o `temblor`.
  - `efecto`: `lineas` (líneas de acción: el susto, la carrera, la revelación), `impacto` (destello, golpe y temblor),
    `brillo` (destellos: la ilusión, el amor), `lluvia`, `petalos` o `nieve`. En pocos momentos, donde pesan.
  - `corte`: `corte` (seco, el de serie), `blanco` (destello: un recuerdo, un salto) o `negro` (sale del negro: pasa el tiempo).
  - `anima: true`: ese momento va en clip (abajo). De 2 a 4 por video, los de más acción.
- `final` (opcional): la tarjeta del cierre sobre el último cuadro congelado, como «Continuará…» (24 letras).
- `subtitulos: false` si el usuario no los quiere. `titulo`, si la portada no lleva el `# Título` del guion.

## Lo que gasta

- **Las imágenes** (hojas, fondos y cuadros) las hace Flow con el modelo de la línea `Imágenes:` (sin ella, Nano Banana
  2.1), **sin créditos**; con `Imágenes: con ChatGPT…`, ChatGPT, una de la cuota de su plan cada una.
- **Los clips** solo van en los momentos con `"anima": true` y con la línea `Clips:`: los hace Flow (de 8 a 24 créditos
  cada uno según el modelo) o Meta Muse (del uso de la semana de sus cuentas). Sin la línea, o si el usuario no quiere
  gastar, ninguno lleva `anima` y el video sale igual, con cámara.
- `hacer.py --revisa` dice **antes de gastar** qué va a pedir y cuánto cuesta: díselo al usuario. Lo que ya se generó no
  se pide otra vez: cambiar el `pide` de un momento rehace solo su cuadro.

## La voz

La línea `Voz:` dice si la generas tú en AI Studio o la manda el usuario ([VOZ.md](../video-base/VOZ.md)). Con AI Studio,
`hacer.py --studio <Voz>` la pide y la espera (no la pidas también con `generar_voz`). Sin `Voz:`, o si la manda él, dale
el guion para que lo grabe y, con su audio, `hacer.py --audio <archivo>`. Para un narrador de anime: una voz joven y
expresiva, que actúe la emoción. La voz se guarda: corregir un momento no la paga otra vez; cambiar el guion, sí.
Con la línea `Música: de fondo`, súmale `--musica` (o `--pista <archivo>` con la del usuario).

## Los pasos

Si el mensaje trae `Imagen adjunta:`, es la referencia del usuario y manda sobre lo guardado (regla de
`video-base/LEEME.md`, «Lo que adjunta el usuario»): ábrela con Read. Si es un personaje que quiere tal cual, cópiala a
`personajes/<nombre>.jpg` (una imagen sin su `.json` es del usuario y no se vuelve a generar); si es una foto para
redibujar en anime, cópiala a la carpeta y ponla en su `ref`; si es un lugar, a `lugares/<lugar>.jpg`.

1. **Historia.** Cuéntala en tres frases: el conflicto del primer segundo, el giro y el final. Listo cuando el conflicto
   está en la primera frase y nada se parece a un anime que exista.
2. **Guion.** Escribe `guion.md` en la carpeta de la línea `Carpeta:` del mensaje (sin ella, `anime-<tema>`). Listo
   cuando lo leíste como alguien que no sabe nada y se entiende a la primera.
3. **Momentos.** Escribe `momentos.json` y corre `python -B -X utf8 <skill>/scripts/hacer.py --revisa` (un segundo, sin
   fondo) hasta que diga ✓: dice todo lo que falla de una vez y lo que va a gastar. Listo con ✓ y el gasto dicho al usuario.
4. **El video.** Corre `python -B -X utf8 <skill>/scripts/hacer.py --studio <Voz>` (o `--audio <archivo>`) **en segundo
   plano** con lo del mensaje: `--imagenes chatgpt` o `--imagenes "<modelo>"` (línea `Imágenes:`), `--clips "<modelo>"
   --resolucion <r> --tope <n>` (línea `Clips:`) y `--musica`. Termina tu mensaje: te avisa al acabar. Un video de 45 s
   con 14 momentos tarda de 8 a 12 minutos, casi todo esperando las imágenes. Si dice ✗, arregla lo que dice y vuelve a
   correrlo: la voz y las imágenes que ya salieron no se repiten. Listo con `✓ listo`.
5. **Mirar.** Mira `revision/hoja.png` y `portada.png`. Que cada personaje se vea igual en todos los cuadros (cara, pelo,
   ropa), que ningún cuadro traiga letras y que cada uno enseñe lo que dice la voz. Si uno salió mal, cambia su `pide`
   diciendo qué corregir (o la `es` del personaje, si la hoja salió mal) y corre el paso 4 otra vez: solo se rehace
   eso. Para mirar sin render, `hacer.py --fotos` deja un cuadro por momento en `revision/fotos/`. Listo cuando los
   personajes son los mismos de principio a fin.
6. **Entregar.** La ruta de `out/<carpeta>.mp4`, cuánto dura, lo que gastó (imágenes, clips y con qué cuentas) y que el
   audio no lo oíste: lo comprobaste transcrito y medido.

## La portada

La hace `hacer.py`: con IA (el mismo Flow o ChatGPT de las imágenes), con el cuadro del primer primer plano (`cerca`) y la
hoja del protagonista de referencias, así que sale el mismo personaje en el mismo dibujo, con el título del guion enorme.
Si no sale, pone la suya: ese cuadro con el título en blanco, contorno oscuro y sombra rosa. En vertical va de primer
cuadro del video (`portada.mjs`); en horizontal es la miniatura de YouTube y no entra en el video
([PORTADA.md](../video-base/PORTADA.md)).

[`ejemplo/`](ejemplo/) trae un guion y sus momentos escritos así.
