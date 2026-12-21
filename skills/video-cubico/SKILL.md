---
name: video-cubico
description: Hace un video Cúbico, vertical (TikTok, Reels, Shorts) u horizontal (YouTube), que cuenta una historia o explica algo en un mundo hecho de bloques con píxeles grandes (un islote con pueblo, lago, playa, monte, bosque y campo) y personajes cúbicos cabezones, con la paleta de cada video. Lo que se nombra se construye bloque a bloque o entra de la biblioteca de modelos 3D (también los importados de Blockbench), la cámara recorre el mundo y al final lo ve entero. Lo cuenta la voz del usuario o una de AI Studio. Úsala cuando pidan el estilo Cúbico, un video de bloques, voxel o de píxeles, o una historia con personajes cúbicos.
---

# Cúbico

Escribes dos archivos y corres un comando: `guion.md` (lo que dice la voz) y `momentos.json` (qué pasa en cada palabra
y dónde). La plantilla (`plantilla/`, Remotion y three.js) arma el mundo, los personajes, la cámara, los subtítulos y
los sonidos, y `scripts/hacer.py` hace la voz, dibuja, mezcla y pone la portada. **No escribas código de la
plantilla**: lo que el video necesita se dice en `momentos.json`. Si algo no cabe ahí, falta en la plantilla: díselo al
usuario. Lo único que se programa es un modelo que no esté en la biblioteca («Los modelos», abajo).

`<skill>` es esta carpeta. Los scripts van con el `python` del sistema y desde la carpeta del video.

## El estilo (no se negocia)

Un mundo **propio** de bloques de un metro: cada bloque con su textura de 12 × 12 píxeles grandes y nítidos (sin
suavizar), con un bisel de un píxel (claro arriba a la izquierda, oscuro abajo a la derecha) y unas pocas motas; árboles
de copa escalonada, agua que brilla a pasos, nubes planas de bloques y un sol cálido con sombras suaves. Los personajes
son cabezones: la cabeza es casi la mitad de su alto, la cara pintada en 8 × 8 píxeles (ojos de dos píxeles, chapas y una
boca que se abre al hablar). Lo que llega hace un «puf» de cubitos; lo que se construye cae bloque a bloque con un
rebote. Las letras, gruesas y con relieve de bloque en escalones.

**Original, siempre.** Nada de Minecraft ni de otro juego: ni su nombre en el guion, la portada o los letreros, ni sus
personajes (nada de mineros de cuerpo largo, criaturas verdes que explotan ni cosas parecidas), ni sus bloques o
texturas reconocibles (el bloque de pasto con su franja de tierra, el de TNT, el cofre…), ni su logo ni su letra
pixelada. Si el usuario pide eso, dile en una línea que el estilo es un mundo de bloques propio y haz el suyo.

## Formato

Sloth manda `Formato: vertical` o `Formato: horizontal` y va en `momentos.json` como `"formato"` (sin él, vertical).
En **vertical** (1080×1920) la cámara se aleja un tercio más para que quepa lo de cada lugar, los subtítulos van a la
altura del pecho de la imagen (dentro de lo que no tapan los botones) y la portada es su primer cuadro. Con
**`Formato: horizontal`** (1920×1080, para YouTube) la lente es más larga, el lugar se ve a lo ancho con su entorno, los
subtítulos van abajo y la portada es la miniatura de 1280×720, que no entra en el video. Si piden el otro formato, es
otro video.

## El guion

- Una historia o una explicación con **de tres a seis pasos** que pasan en lugares del mundo (abajo), cada uno con algo
  que se ve: alguien que llega, algo que se construye, algo que aparece.
- **Termina en el resultado** («el pueblo ya tiene vida»), que es cuando la cámara sale a ver el mundo entero.
- Frases cortas, palabras de todos los días; las cifras en letra. Cada dato, verdadero y de su fuente.
- Dura lo que pide: unas 2,8 palabras por segundo (`hacer.py --dura` lo cuenta antes de pedir la voz).
- `guion.md`: `# Título de dos a cinco palabras` (va en la portada) y el texto en párrafos.

## La voz

La línea `Voz:` del mensaje dice si la generas tú en AI Studio o la manda el usuario ([VOZ.md](../video-base/VOZ.md)).
Con AI Studio, `hacer.py --studio <Voz>` la pide y la espera (no la pidas también con `generar_voz`). Sin `Voz:`, dale
el guion al usuario para que lo grabe y, con su audio, `hacer.py --audio <archivo>`. La voz se guarda: corregir un
momento no la paga otra vez; cambiar el guion, sí. Los sonidos del estilo (bloques, puf, pasos, brincos, vuelos) se
sintetizan y van debajo de la voz.

## momentos.json

```json
{
  "formato": "vertical",
  "paleta": "pradera",
  "personajes": [{ "id": "lu", "nombre": "Lu", "ropa": "#e8553e" }, { "id": "beto" }],
  "momentos": [
    { "palabra": "Lu llega", "en": "pueblo", "quien": "lu", "hace": "camina" },
    { "palabra": "levanta", "construye": "casa", "texto": "Una casa" },
    { "palabra": "sube", "en": "monte", "quien": "lu", "hace": "salta" },
    { "palabra": "el robot", "modelo": "robot-cubico", "anima": "saludar" },
    { "palabra": "Al final", "en": "todo" }
  ]
}
```

- **`palabra`** (y `vez` si se repite): de una a tres palabras de `guion.md`, seguidas y tal cual. El primer momento es
  el primer cuadro: su palabra va entre las tres primeras del guion.
- **`paleta`**: los colores de este video. Una de `pradera`, `atardecer`, `otono`, `invierno`, `noche`, o un objeto con
  `base` (una de esas) y los colores que cambian (`cielo`, `bruma`, `pasto`, `tierra`, `piedra`, `arena`, `nieve`,
  `agua`, `madera`, `hojas`, `tablas`, `teja`, `acento`, `texto`), cada uno `#rrggbb`. Elígela por el tema: que dos
  videos seguidos no se vean iguales.
- **`personajes`**: de uno a cuatro, cada uno con su `id` (minúsculas) y, si quieres, `piel`, `ropa`, `pelo`, `pantalon`.
- **`en`**: el lugar donde pasa (sin él, el del momento anterior). La cámara vuela de uno a otro en arco y se queda
  meciéndose en lo que acaba de entrar. Menos de 0,75 s entre dos lugares no deja ver nada (`hacer.py` lo exige).
  `pueblo` (al centro, llano) · `lago` (al oeste, agua) · `playa` (junto al lago) · `monte` (un rellano en la montaña
  nevada) · `bosque` (al noreste) · `campo` (al sureste, llano) · `todo`: el mundo entero. **El último momento va en
  `todo`**.
- **`quien`** y **`hace`**: el personaje que sale y lo que hace. Si no estaba en ese lugar, llega: cae del cielo con un
  rebote o, con `hace: "camina"`, entra caminando de lado. Ahí se queda. Acciones: `camina`, `saluda`, `salta`,
  `senala`, `celebra`, `piensa`, `habla`. Al último `quien` se le mueve la boca mientras suena la voz.
- **`construye`**: algo que se arma bloque a bloque en ese lugar: `casa`, `torre`, `muro`, `puente`, `fogata`,
  `huerto`, `arbol`. Dos como mucho por lugar.
- **`modelo`**: un modelo 3D de la biblioteca (su id, o `{ "id": "…", "props": { … } }`) que entra con un puf; `alto`
  son los bloques que mide (1,5 sin él); `anima`, una de sus animaciones (las de un modelo de Blockbench, que su ficha
  lista en «hace» como `anima «…»`), que empieza en esa palabra. Tres como mucho por lugar.
- **`texto`**: un letrero grande arriba, de una a cuatro palabras, unos dos segundos. Úsalo poco: en lo que importa.
- **`camara`**: `cerca` o `lejos` para ese momento; sin ella, el encuadre lo pone el director.

## Los modelos

Lo que el guion nombra y no es una obra de la tabla (un cofre, una carreta, un dragón, la mascota del canal) es un
modelo de la biblioteca: la skill `modelos-3d`, junto a esta. Por cada uno:

1. `python -B -X utf8 <skills>/modelos-3d/scripts/modelos.py buscar <palabras>` y mira su vista. Si sirve, va en
   `modelo` y `hacer.py` lo trae solo (`usar`). Los importados de Blockbench salen ahí (etiqueta `blockbench`) y son los
   que mejor quedan en este mundo.
2. Si no hay, hazlo como manda `modelos-3d` (su §4) en `src/modelos/<id>.tsx` del proyecto, **con el look de este
   estilo**: de cajas (`boxGeometry`), sin biseles ni esferas, cada cara con una textura de pocos píxeles pintada en un
   lienzo con `magFilter = NearestFilter`, y de uno a dos metros. Corre `modelos.py revisar <id>` y míralo; luego
   `modelos.py guardar <id> …` con su ficha, con `blockbench`, `cubico` y `voxel` en sus etiquetas, para que el
   siguiente video lo encuentre. `hacer.py` avisa de todo modelo del proyecto que no esté guardado.

Si el usuario trae su modelo de Blockbench, que lo importe en Sloth, en «Modelos 3D» → «Importar modelo» (o arrastrando
el `.bbmodel`): queda en la biblioteca con sus texturas y animaciones, y se usa por su id.

## Los pasos

Si el mensaje trae `Imagen adjunta:`, es la referencia del usuario y manda sobre lo guardado: ábrela con Read antes de
escribir el guion y haz los personajes y modelos para parecerse a ella (regla de `video-base/LEEME.md`, «Lo que adjunta
el usuario»).

1. Escribe `guion.md` (arriba). Listo cuando lo leíste como alguien que no sabe nada del tema y se entiende a la primera.
2. Haz la lista de lo que se tiene que ver en cada paso y, al lado, cómo sale: un personaje que hace algo, una obra de
   la tabla o un modelo (busca en la biblioteca; si no está, hazlo y guárdalo, «Los modelos»). Listo cuando cada paso
   enseña lo suyo.
3. Escribe `momentos.json` y corre `python -B -X utf8 <skill>/scripts/hacer.py --revisa` (un segundo, sin fondo) hasta
   que diga ✓: dice todo lo que falla de una vez. Listo con ✓.
4. Corre `python -B -X utf8 <skill>/scripts/hacer.py --studio <Voz>` (o `--audio <archivo>`, o nada si la voz ya está)
   **en segundo plano** y termina tu mensaje: te avisa al acabar. La primera vez arma el proyecto (la plantilla y el
   `node_modules` que comparte con el explicativo). Si dice ✗, arregla lo que dice y vuelve a correrlo: la voz y el
   render que no cambiaron no se repiten. Si el mensaje trae `Imágenes: con ChatGPT…` o `Imágenes: genéralas en Google
   Flow con <modelo>…`, súmale `--imagenes chatgpt` o `--imagenes "<modelo>"`: genera la portada con eso, de fondo; no
   la hagas tú. Listo con `✓ listo`.
5. Mira `revision/hoja.png` (un cuadro cada 1,5 s) y `portada.png`: que cada lugar enseñe lo que se dice, que los
   subtítulos se lean y que nada recuerde a otro juego. Otro render solo si algo de verdad no se ve, todo en una vuelta.
6. Entrega la ruta de `out/<carpeta>.mp4`, cuánto dura, la historia en una línea, los modelos que sumaste a la
   biblioteca y que el audio no lo oíste.

## La portada

En vertical va de primer cuadro; en horizontal es la miniatura de YouTube, aparte ([PORTADA.md](../video-base/PORTADA.md)).
`hacer.py` la pone sola: con IA si el mensaje trae `Imágenes:` (el mundo de bloques, los personajes cabezones y el título
con relieve de bloque, sin nada de otro juego), y si no, o si falla, un cuadro del video del primer lugar ya armado con
el título encima en la letra del estilo y su color de acento.

El proyecto va en la carpeta de la línea `Carpeta: <nombre>` del mensaje, con ese nombre exacto (sin ella,
`cubico-<tema>`).
