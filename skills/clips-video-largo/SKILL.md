---
name: clips-video-largo
description: Saca los mejores momentos de un video largo o de un stream (un archivo o un enlace de YouTube) como clips verticales 9:16 para TikTok, Reels y Shorts, cada uno centrado en quien habla, con subtítulos palabra por palabra, su portada y su título sugerido. Úsala cuando pidan clips, shorts o recortes de un video largo, de un podcast, una entrevista, una clase o un stream.
---

# Clips de un video largo

Del video largo salen varios clips cortos que se entienden solos. Tú solo eliges los momentos: lo demás (bajar,
transcribir, cortar, encuadrar, subtitular, masterizar, comprobar y la portada) lo hacen dos scripts.

`<skill>` es esta carpeta y `<base>`, `video-base`, a su lado. Los scripts van con `python -I -B -X utf8` (el del
sistema, con OpenCV, que Sloth instala con la card) y se corren en la carpeta del proyecto: la de la línea
`Carpeta: <nombre>` del mensaje, con ese nombre exacto (sin ella, `clips-<tema>`).

## Lo que pide el usuario

- **El video.** Un enlace (YouTube, X, Instagram; lo baja yt-dlp de Sloth) o la ruta de un archivo que adjuntó. Sin
  ninguno, pídelo y termina el turno.
- **Cuántos clips y de qué largo.** Lo que diga el mensaje («4 clips de 30 a 45 s»). Si no lo dice: 5 clips de 30 a
  60 s. Si el video da para menos clips buenos de los que pidió, haz los que sí se sostienen y di por qué.

## Formato

- `Formato: vertical` (o sin la línea): clips 1080×1920. Si hay una cara en la mitad del clip, el recorte 9:16 la
  sigue: se queda quieto y salta cuando quien habla se mueve o cambia el plano, como un corte de cámara. Si no hay cara
  (una pantalla, un juego, una diapositiva), el cuadro entero va al centro sobre él mismo agrandado y borroso, y los
  subtítulos debajo. Los subtítulos, a dos tercios de alto, fuera de lo que tapan el texto y los botones de TikTok.
- `Formato: horizontal`: clips 1920×1080 para YouTube o X, con `--horizontal`: el cuadro entero, sin recorte (si el
  original no es 16:9, sobre su fondo borroso), y los subtítulos en el tercio de abajo, del mismo tamaño en píxeles que
  en vertical. No se hacen verticales recortados después.

## Pasos

1. **El video y lo que dice.** `python -I -B -X utf8 <skill>/scripts/nuevo.py <enlace o archivo>`, **en segundo
   plano** (`run_in_background`) si dura más de 10 minutos: transcribir una hora tarda varios minutos según el equipo,
   y el script dice cuánto falta. Transcribe una sola vez, palabra por palabra: de ahí salen las frases para elegir y los
   subtítulos de todos los clips. Si el video no es en español (lo dice su título o el usuario), añade `--idioma otro`:
   sin eso lo transcribe como español. Deja `fuentes/video/` con el video y `transcripcion.txt` (una frase por línea,
   con su `[m:ss.s]`). Si avisa que el video quedó en 360p, haz lo que dice antes del paso 3: con 360p los clips se
   ven mal. Listo cuando dice `✓` con la duración y el idioma.
2. **Elegir los momentos.** Lee `transcripcion.txt` entero, una vez, y escribe `momentos.json` (su forma, en la
   cabecera de `<skill>/scripts/clips.py`). Cada clip:
   - **Se entiende solo**, sin haber visto el resto: no empieza con «y entonces», «como decía» ni con un «él» sin
     nombre; si hace falta un dato de antes, empieza un poco antes.
   - **Engancha en los primeros 3 segundos**: abre con la frase más fuerte del tramo (una cifra, una confesión, una
     pregunta, una opinión que choca), no con el saludo ni el contexto.
   - **Cierra en una idea completa**: el remate, la respuesta o la conclusión, no a media frase.
   - No se pisan entre ellos y cubren temas distintos.
   - `titulo`: el título sugerido para publicarlo, de 4 a 10 palabras, que diga la promesa sin mentir. `portada`: de 2
     a 5 palabras, las que van enormes en la portada. `razon`: por qué engancha, en una línea (lo que se oye en los
     primeros 3 segundos). `encuadre`: `auto` casi siempre.
   - `largo`: de cuántos a cuántos segundos, lo que pidió el usuario.
   Luego `python -I -B -X utf8 <skill>/scripts/clips.py --revisa`: dice todos los ✗ juntos (un clip que dura de más,
   dos que se pisan). Listo cuando no dice ninguno.
3. **Los clips.** `python -I -B -X utf8 <skill>/scripts/clips.py` (con `--horizontal` si llegó `Formato: horizontal`),
   en segundo plano si son más de 3 clips (cada uno tarda de 20 a 40 s). Por cada clip ajusta el inicio y el fin al
   borde de su frase (nunca a media palabra), lo corta, lo encuadra, le graba los subtítulos con la palabra que se dice
   en ámbar, masteriza el sonido a −14 LUFS, lo comprueba con `comprobar.mjs` y le pone su portada. Si un paso falla, se
   detiene y dice cuál. Listo cuando termina con `✓ listo`.
4. **Mirarlos.** Abre cada hoja de `revision/` (una por clip, con las zonas que tapa TikTok). Que la cara esté dentro
   del cuadro y no cortada, y que los subtítulos se lean. Si un encuadre falla (siguió a quien no hablaba, cortó a dos
   personas), cambia el `encuadre` de ese clip en `momentos.json`: un número de 0 a 1 (dónde va el centro: 0,3 a la
   izquierda) o `completo`, y rehaz solo ese con `--solo <n>`. Abre también una portada de `portada/` en chico.
   Listo cuando todas las hojas se ven bien.
5. **Entregar.** Di cuántos clips salieron y pega la lista de `clips.md` (título, minuto del original y por qué
   engancha). Lo que no pudiste comprobar, dilo: el audio no se oye, se mide; y si el video no era en español, que los
   subtítulos van por frase y no exactos a cada palabra.

## La portada

Cada clip lleva la suya, en `portada/<clip>.png`: un cuadro del propio clip, sin subtítulos y con la cara a la vista,
con las palabras de `portada` enormes encima (`portada_sin_ia.mjs` de video-base). En vertical va de primer fotograma
del clip (`portada.mjs`); en horizontal es la miniatura de YouTube (1280×720) y no entra en el clip. Este estilo no
genera imágenes con IA: la portada de un clip es la persona real del video, y así no gasta nada.

## Reglas

- Los clips son de quien hizo el video largo. Si no es del usuario, dile una vez que publicarlos necesita su permiso;
  no lo decidas tú.
- No inventes lo que no se dice: el título y la portada salen de lo que se oye en el clip.
- Si el usuario pide otro clip o cambiar uno, cambia `momentos.json` y corre `clips.py --solo <n>`; los demás no se
  rehacen. Un clip que quitas de `momentos.json` se borra de `out/` al volver a correrlo.
