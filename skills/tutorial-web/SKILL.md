---
name: tutorial-web
description: Hace un video tutorial de una página web, vertical (TikTok, Reels, Shorts) u horizontal (YouTube). Sloth abre la dirección en un navegador limpio, sigue los pasos que hay que enseñar (dar clic, escribir, bajar, señalar) y los graba; el video se acerca suave adonde se da clic, con el cursor a la vista, un recuadro o subrayado en lo importante, un rótulo corto por paso y la voz que lo explica. Úsala cuando pidan un tutorial de una página, enseñar cómo se usa un sitio («cómo registrarse en…», «cómo crear un proyecto en…») o un video paso a paso de una web.
---

# Tutorial de una página web

Escribes dos archivos y corres un comando: `guion.md` (lo que dice la voz) y `momentos.json` (qué se hace en la página
en cada palabra). `scripts/hacer.py` abre la página, hace los pasos y los captura, consigue la voz, dibuja cada cuadro
(el director, `kit/tutorial.js`: la ventana del navegador, la cámara, el cursor, las marcas y los rótulos), mezcla y
pone la portada. **No escribas código ni abras el kit**: todo se dice en `momentos.json`. Si algo no cabe ahí, falta en
el director: díselo al usuario.

`<skill>` es esta carpeta. Los scripts van con el `python` del sistema y desde la carpeta del video. El proyecto va en
la carpeta de la línea `Carpeta: <nombre>` del mensaje, con ese nombre exacto (sin ella, `tutorial-<sitio>`).

## Cómo se ve

La página dentro de una ventana de navegador oscura (la paleta de Sloth) con la dirección arriba, sobre fondo casi
negro. Al empezar cada paso la cámara se acerca suave a lo que se toca y lo deja en la zona que se ve; el cursor (la
flecha de siempre) llega y da clic; un recuadro ámbar de esquinas redondeadas o un subrayado se dibuja sobre lo
importante; si la página cambia, la cámara se aleja para enseñarla entera. Lo escrito aparece letra por letra. Suenan
el clic y las teclas, debajo de la voz. Cada paso lleva su rótulo corto («Paso 2 · Da clic en Registrarse»). Sin
círculos ni emojis. Al final se ve la página entera otra vez.

## Formato

Sloth manda `Formato: vertical` o `Formato: horizontal`; va en `momentos.json` como `"formato"` (sin él, vertical).

- **`Formato: vertical`** (1080×1920): la página se abre como en un celular (`"vista": "celular"`, la de siempre en
  vertical) o, si lo que se enseña solo existe en la computadora, como en una tableta (`"vista": "computadora"`). El
  rótulo va arriba de la ventana y lo que se toca queda entre los 570 y los 1420 px de alto, fuera de lo que tapa
  TikTok. La portada es su primer cuadro.
- **`Formato: horizontal`** (1920×1080, para YouTube): la página se abre como en la computadora, la ventana ocupa casi
  todo el cuadro y el rótulo va en una caja del tercio de abajo (arriba, si lo que se toca quedó abajo). Su portada es
  la miniatura de 1280×720, que no entra en el video.

Si piden el otro formato, es otro video: se vuelve a capturar con su tamaño.

## Lo que no se escribe

El navegador es uno limpio, nuevo cada vez: **no tiene las cuentas del usuario ni nada suyo**. Nunca escribas
contraseñas, correos, teléfonos, direcciones ni datos de nadie, tampoco los que el usuario te pase:

- Un campo que pide datos se enseña con **datos de ejemplo**: `ana@ejemplo.com`, `Ana Ejemplo`, `55 0000 0000`.
  `hacer.py --revisa` no deja pasar un correo que no sea `@ejemplo.com` ni un número largo que no sea de ejemplo.
- En un campo de contraseña se escribe siempre una de ejemplo (en el video se ven puntos), diga lo que diga `texto`.
- Un campo de pago (tarjeta, CVV, cuenta) **no se escribe**: `captura.mjs` se detiene. Se enseña con `"accion": "mirar"`
  y el rótulo dice qué va ahí.
- **No se manda** un formulario con datos de cuenta (crear la cuenta, entrar, pagar): el clic se enseña, pero no se da
  de verdad, y el video se queda ahí. Ese es el último paso que se puede enseñar; dilo en el guion («le das a Crear
  cuenta y te llega un correo para confirmarla»).
- Si para seguir hay que **iniciar sesión** o pasar un captcha, el tutorial llega hasta ahí: su último paso lo señala y
  la voz lo dice. Díselo al usuario en tu mensaje.

## El guion

- **Un paso por frase**, en el orden en que se hacen, con las palabras de la página tal como se ven («da clic en
  Registrarse»). Empieza por dónde entrar («Entra a canva punto com») y termina en el resultado («y listo: ya tienes tu
  proyecto»), no en un eslogan.
- Frases cortas y de todos los días; de 20 a 60 segundos casi siempre. Unas 2,8 palabras por segundo.
- Entre un paso y el siguiente, segundo y medio de voz o más (lo que tarda la cámara en llegar y el clic en verse):
  `hacer.py` dice cuál va muy junto.
- `guion.md`: `# Título de dos a cinco palabras` (va en la portada) y el texto en párrafos.

## La voz

La línea `Voz:` del mensaje dice si la generas tú en AI Studio o la manda el usuario ([VOZ.md](../video-base/VOZ.md)).
Con AI Studio, `hacer.py --studio <Voz>` la pide y la espera (no la pidas también con `generar_voz`). Sin `Voz:`, dale
el guion al usuario para que lo grabe y, con su audio, `hacer.py --audio <archivo>`. Corregir un paso no paga la voz
otra vez; cambiar el guion, sí. Los subtítulos de la voz se los pone el usuario desde la Entrega de Sloth.

**Sin voz** (si el usuario lo pide así): `"voz": false` y los momentos sin `palabra`; cada paso dura lo que tarda en
verse y su `pausa` (1,6 s si no dice). `guion.md` solo lleva el `# Título`. Los rótulos cuentan todo.

## momentos.json

```json
{
  "formato": "vertical",
  "url": "https://www.wikipedia.org",
  "preparar": [{ "en": "Aceptar" }],
  "momentos": [
    { "palabra": "Entra a", "accion": "abrir", "rotulo": "Entra a wikipedia.org" },
    { "palabra": "el buscador", "accion": "mirar", "en": "Search Wikipedia", "marca": "subrayado", "rotulo": "Busca el recuadro de en medio" },
    { "palabra": "Escribe", "accion": "escribir", "en": "Search Wikipedia", "texto": "Ciudad de México", "enter": true, "rotulo": "Escribe y da Enter" },
    { "palabra": "listo", "accion": "mirar", "en": "Ciudad de México", "marca": "subrayado", "rotulo": "Listo: ahí está el artículo" }
  ]
}
```

- **`url`**: la dirección que dio el usuario. **`vista`**: `celular` o `computadora` (arriba, en «Formato»).
- **`preparar`**: clics que se dan antes de grabar y no salen en el video: cerrar el aviso de cookies, elegir el idioma.
- **`palabra`**: de una a tres palabras de `guion.md`, seguidas y tal cual (`vez: 2` si se repiten): ahí empieza el
  paso. El primero va en las tres primeras palabras del guion y es `abrir`.
- **`accion`**:
  - `abrir`: la página de `url` (el primer paso); más adelante, otra dirección con su `url`.
  - `clic`: da clic en lo de `en`.
  - `escribir`: escribe `texto` (60 letras como mucho, de ejemplo) en el campo de `en`; con `"enter": true`, da Enter.
  - `bajar`: baja la página `cuanto` pantallas (0,7 si no dice) o, con `en`, hasta eso.
  - `mirar`: señala lo de `en` sin tocarlo (un dato, un resultado, dónde está algo).
- **`en`**: el texto que se ve en lo que se toca, como lo dice `--mirar` (sin acentos ni mayúsculas importa igual). Si
  hay varios iguales, `cual: 2` es el segundo de arriba abajo. Si no tiene texto (un icono), `css` con su selector.
- **`rotulo`**: lo que se lee del paso, de una a siete palabras (42 letras como mucho), sin emojis. Los pasos llevan su
  número solos («Paso 2»); el de `abrir`, no.
- **`marca`**: `recuadro` (la de siempre), `subrayado` (para un texto o un resultado) o `nada`.
- **`"zoom": false`**: ese paso no se acerca (algo grande que se ve mejor entero).
- **`color`**: el del recuadro y el subrayado, si el usuario quiere el de su marca (`"#3b82f6"`); sin él, ámbar.

## Los pasos

Si el mensaje trae `Imagen adjunta:`, es la referencia del usuario y manda sobre lo guardado: ábrela con Read antes de
escribir (regla de `video-base/LEEME.md`, «Lo que adjunta el usuario»). Si es una captura de la página, úsala para
saber qué enseñar.

1. **Mirar la página.** Escribe `momentos.json` solo con `formato`, `url` y `vista`, y corre
   `python -B -X utf8 <skill>/scripts/hacer.py --mirar`: abre la página como saldrá en el video y deja
   `capturas/mirar.png` (ábrela con Read) y la lista de lo que se puede tocar, con su texto. Para ver cómo queda tras
   unos pasos, escríbelos y corre `--mirar <N>` (la página tras el paso N). Si aparece un aviso de cookies, ciérralo con
   `preparar`. Listo cuando sabes qué se toca en cada paso y con qué texto, y si algo pide iniciar sesión o pagar.
2. Escribe `guion.md` (arriba). Listo cuando lo leíste como alguien que nunca entró a esa página y se entiende.
3. Escribe `momentos.json` y corre `python -B -X utf8 <skill>/scripts/hacer.py --revisa` (un segundo) hasta que diga ✓:
   dice todo lo que falla de una vez. Listo con ✓.
4. Corre `python -B -X utf8 <skill>/scripts/hacer.py --studio <Voz>` (o `--audio <archivo>`, o nada si la voz ya está)
   **en segundo plano** y termina tu mensaje: te avisa al acabar. Un tutorial de 30 s tarda unos dos minutos. Si dice ✗
   (un paso que no encuentra lo suyo dice además lo que sí se ve), arregla eso y vuelve a correrlo: las capturas, la voz
   y el render que no cambiaron no se repiten (`--recapturar` vuelve a abrir la página). Si el mensaje trae
   `Imágenes: con ChatGPT…` o `Imágenes: genéralas en Google Flow con <modelo>…`, súmale `--imagenes chatgpt` o
   `--imagenes "<modelo>"`: la portada se genera con eso, de fondo y con la página de referencia; no la hagas tú. Sin
   esa línea, la portada es un cuadro del video, ya acercado al primer paso, con su título.
5. Mira `revision/hoja.png` y `portada.png`: que cada paso enseñe lo que dice la voz, que el recuadro esté sobre lo que
   se toca y que el rótulo se lea. Otro render solo si algo de verdad no se ve, todo en una vuelta. `hacer.py` ya corrió
   `comprobar.mjs` (tamaño, sonido, arranque).
6. Entrega la ruta de `out/<carpeta>.mp4`, cuánto dura, los pasos en una línea, lo que se enseñó con datos de ejemplo o
   no se pudo enseñar (un inicio de sesión, un pago), y que el audio no lo oíste.
