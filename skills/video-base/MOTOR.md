# El motor: un video desde `momentos.json`

Los estilos que lo siguen (el explicativo, el documental, El Diff, Low-Poly y Motion Graphics) se hacen igual: el agente escribe **qué se ve en cada
palabra** y un comando hace todo lo demás de fondo. Así un video tarda minutos y no se programa: el del explicativo
pasó de 16 min y $2,70 a 3,7 min y $0,49 (`docs/plan-videos-rapidos.md`). Un estilo nuevo, o uno que se rehace, nace con
este contrato; lo que cambia de un estilo a otro es su director y su material, no cómo se pide.

## El contrato

1. **El agente solo escribe `momentos.json`**, en la raíz del proyecto, y el texto del que sale: `guion.md` si la voz
   se va a generar (el explicativo) o nada si ya está dicha (el documental parte de la grabación). Nunca código de la
   plantilla: lo que el video necesite y no quepa en `momentos.json` falta en el director, y se dice.
2. **Cada momento se ancla a lo dicho** con `palabra` (de una a tres palabras seguidas, tal como se dicen) y `vez` si se
   repite (sin ella, la primera vez después del momento anterior), en el orden en que se dicen. Lo demás del momento
   (qué se ve y cómo) es de cada estilo.
3. **`<skill>/scripts/hacer.py --revisa`** lo comprueba en un segundo, sin fondo, y dice **todo lo que falla de una
   vez**: cada ✗ suelto le cuesta al agente una vuelta. Lo que un script puede comprobar no se deja como regla en el
   SKILL.md.
4. **`<skill>/scripts/hacer.py`**, de fondo, hace el resto (material, voz, edición, render, medida, portada). Dice sus
   pasos con su segundo (`[  12 s] render…`), para en el primer ✗ diciendo qué arreglar, no repite lo que ya está hecho
   (la voz del mismo guion, el material ya bajado) y termina en **`✓ listo: <mp4>`** con lo que hay que mirar.
   **La portada la genera con IA** si el mensaje trae la línea `Imágenes:`, que le llega con `--imagenes chatgpt` o
   `--imagenes "<modelo de Flow>"`: la pide de fondo al empezar y la espera al final (`con_imagenes`, `pedir_portada` y
   `esperar_portada` de `momentos.py`; [PORTADA.md](PORTADA.md)). Sin la línea, o si falla, pone la de respaldo del
   estilo y dice por qué. El agente no la hace a mano.
5. **Deja `revision/hoja.png`** (el video de un vistazo, lo único que el agente mira) y **`revision/tiempos.json`** (los
   segundos de máquina de cada paso).
6. **Un director determinista** pone lo que no se decide en cada video (cámara, cortes, encuadre, sonidos, subtítulos):
   lo mismo de entrada da el mismo video. Por eso se puede volver a dibujar un video ya hecho con el director cambiado
   y compararlo con el de antes.

## Lo común: `scripts/momentos.py`

`normal`, `palabras_de` y `busca` (comparar palabras sin acentos ni signos), `anclar` (cada momento en su palabra, con
sus errores), `leer`, `parar` (todos los ✗ juntos), `guardar`, `Reloj` (los pasos, `✓ listo` y `tiempos.json`), y lo
que mira quien cambia un director: `hoja`, `tiras` (dos cuadros por segundo: con uno cada 1,5 s no se ve el
movimiento) y `pares` (el antes y el después lado a lado).

## Material de stock: `scripts/stock.py`

Un momento puede pedir una foto o un clip real de **Pexels o Pixabay** en vez de generarlo con IA o buscarlo a mano:
`"stock": "tráiler de café en la calle"`, y separado por comas lo que haga falta (`foto` o `clip`, `vertical` u
`horizontal`, `pexels` o `pixabay`), o un objeto `{"buscar", "tipo", "orientacion", "fuente"}`. Sirve para lugares,
objetos y gente real, y no gasta créditos. El `hacer.py` lo resuelve con `stock.para_momento(raiz, pedido, segundos,
ancho, alto)`: busca en español, baja una vez por id a la caché de todos los videos, recorta el clip al largo del momento
y al tamaño del video (o deja la foto tal cual) y lo apunta en `CREDITOS.md` y `creditos-stock.json` de la carpeta del
video, con el autor y la licencia, y la línea para la descripción. La misma frase da lo mismo en cada corrida; otra
frase no repite lo que el video ya usa. Cumple los límites de las dos APIs (Pexels, 200 búsquedas por hora; Pixabay,
100 por minuto, contadas entre todos los videos) y guarda cada búsqueda un día, como pide Pixabay.

Las llaves son gratis y van en Opciones → Voz e imágenes → Fotos y videos de stock (`PEXELS_API_KEY`,
`PIXABAY_API_KEY`). **Sin llave, el estilo sigue como siempre**: `para_momento` da None, el motor lo dice una vez y el
momento usa lo demás que pida (su respaldo). `stock.py estado` dice si hay llave; `stock.py buscar "<texto>"` enseña lo
que hay sin bajar nada. Lo usan el documental (`stock` es lo que se ve y `ve`, el respaldo; o una cosa de `material`
con `stock`, que acepta `look` y `foco`) y el explicativo (la foto de la tarjeta `imagen`). Un estilo nuevo que lo
quiera llama a `para_momento` donde trae su material y valida con `stock.errores_del_pedido` en su `--revisa`.

## Lo de cada estilo

| | Explicativo | Documental | El Diff | Low-Poly | Motion Graphics |
|---|---|---|---|---|---|
| De qué parte | un tema: escribe `guion.md` | tu grabación: `nuevo.py` la transcribe | un tema o un video: escribe `guion.md` y los datos con su cita | un proceso que pasa en un lugar: escribe `guion.md` | una marca y un mensaje: no hay guion, el montaje es `momentos.json` |
| Qué pone un momento | `cosa` 3D, `tarjeta`, `pose`, `camara` | `ve` (material real), `forma`, `entra`, `grande` | `fuente` y `cita`, `clip`, `meme`, `diagrama`, `titular`; encima, `rotulo`, `logo`, `sello`, `ovalo` | `en` (un lugar del mapa), `bandera`, `entra` (cosas facetadas) | `plano` (de nueve) y sus textos; `compases`, lo que dura |
| De dónde sale lo que se ve | la biblioteca de modelos 3D y fotos (también de stock) | internet: `buscar.py` y las URL, que baja `material.py`, y el stock | la página de cada cita (`capturar.mjs`), logos, memes y recortes, que baja `hacer.py` | nada de fuera: el mundo y sus cosas se arman en código | nada de fuera: tipografía, figuras y tramas dibujadas en canvas |
| Su director | `plantilla/src/director` (React) | `components/director.py` (los dispositivos medidos) | `scripts/director.py`, que escribe `guion.json` para la plantilla | `kit/low-poly.js` (three.js con su kit de render por acumulación), desde `revision/plan.json` | `kit/motion.js` (canvas 2D sobre una rejilla de compases), desde `revision/plan.json` |
