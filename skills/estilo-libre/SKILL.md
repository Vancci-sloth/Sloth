---
name: estilo-libre
description: Hace un video, vertical (TikTok, Reels, Shorts) u horizontal (YouTube), que mezcla escenas de varios estilos de Sloth ya hechos, por ejemplo el mundo de papel de Low-Poly con los titulares de Motion Graphics, con una sola voz, una sola música, la portada y transiciones entre una escena y otra. El usuario cuenta qué video quiere y elige los estilos de cada parte, o deja que tú los elijas. Úsala cuando pidan mezclar estilos, un video con partes de distintos estilos, el estilo libre, o meter una escena de un estilo dentro de otro.
---

# Estilo libre

Escribes dos archivos y corres un comando: `guion.md` (lo que dice la voz) y `momentos.json` (qué se ve en cada
palabra y **de qué estilo es cada escena**). Cada escena la dibuja su estilo con su propio código; `scripts/hacer.py`
corta la voz, las junta con sus transiciones, pone una sola música y la portada. **No escribas código ni abras los
kits**: lo que no cabe en `momentos.json` falta en el estilo de esa escena, y se le dice al usuario.

`<skill>` es esta carpeta. Los scripts van con el `python` del sistema y desde la carpeta del video.

## Qué se puede mezclar

`python -B -X utf8 <skill>/scripts/hacer.py --estilos` dice los estilos que se pueden mezclar ahora, para qué sirve
cada uno y qué lleva su momento. Hoy son **Low-Poly** (un proceso que pasa en un lugar, en un mundo de papel) y
**Motion Graphics** (titulares, cifras, listas, la marca). Un estilo entra en la mezcla cuando trae su `tramo.json` y
su `hacer.py` entiende `--tramo` (video-base/MOTOR.md, «Un tramo de una mezcla»); los demás todavía no, y
`hacer.py` lo dice si se los pones. Si el usuario pide uno que aún no se mezcla (la frutinovela, el explicativo),
díselo en una línea y propón lo más cercano que sí se puede.

**Si el usuario no elige**, elige tú por lo que cuenta cada parte: lo que pasa en un lugar o paso a paso, Low-Poly;
una idea, un dato, una frase que tiene que leerse, Motion Graphics. Abrir y cerrar con letras y contar el proceso en
el mundo de papel suele leerse bien. Díselo en una línea antes de seguir.

## Formato

Sloth manda `Formato: vertical` o `Formato: horizontal` y va en `momentos.json` como `"formato"` (sin él, vertical).
Todas las escenas van en ese formato: cada estilo compone el suyo como en su card (1080×1920 o 1920×1080). En
vertical la portada es el primer cuadro del video; con `Formato: horizontal` es la miniatura de YouTube de 1280×720,
que no entra en el video. Si piden el otro formato, es otro video.

## El guion

- **Una sola voz para todo el video**: un guion seguido, no uno por escena. Cada escena es la parte del guion que va
  de su primera palabra a la primera de la siguiente.
- Cada escena dura lo que su voz: más de un segundo y medio (`hacer.py` lo exige). De dos a ocho escenas.
- Frases cortas, una idea por frase, palabras de todos los días; las cifras en letra. Cada dato es verdadero.
- Unas 2,8 palabras por segundo. `guion.md`: `# Título de dos a cinco palabras` (va en la portada) y el texto.

## La voz

La línea `Voz:` del mensaje dice si la generas tú en AI Studio o la manda el usuario ([VOZ.md](../video-base/VOZ.md)).
Con AI Studio, `hacer.py --studio <Voz>` la pide y la espera (no la pidas también con `generar_voz`). Sin `Voz:`, dale
el guion al usuario para que lo grabe y, con su audio, `hacer.py --audio <archivo>`. Se guarda: corregir una escena
no la paga otra vez; cambiar el guion, sí.

## momentos.json

Los momentos de todo el video, en orden, cada uno anclado a su `palabra` (de una a tres palabras del guion, tal cual;
`vez` si se repite). **`estilo`** en un momento empieza una escena de ese estilo, y los que siguen sin `estilo` son de
la misma. Lo demás de cada momento es **lo que pide su estilo**, como en su SKILL.md: lee la sección «momentos.json»
de cada estilo que uses antes de escribir sus momentos. Su `hacer.py` lo revisa igual que en su card, salvo lo que solo
tiene sentido para un video entero (Low-Poly no pide banderas ni cerrar en «todo»; Motion Graphics acepta de 1 a 16
planos y no pide «cierre»).

```json
{
  "formato": "vertical",
  "estilos": { "motion": { "paleta": "coral", "marca": "Sloth", "sello": "Ciencia en un minuto" } },
  "momentos": [
    { "estilo": "motion", "palabra": "El agua", "plano": "titular", "texto": "El agua no se acaba" },
    { "palabra": "Solo viaja", "plano": "titular", "texto": "Solo viaja", "pie": "y nunca para" },
    { "estilo": "low-poly", "palabra": "El sol", "en": "mar", "bandera": "Evaporación", "entra": ["vapor"] },
    { "palabra": "se junta", "en": "cielo", "bandera": "Condensación", "entra": ["nube"] },
    { "palabra": "al mar", "en": "todo", "entra": ["anillo"] },
    { "estilo": "motion", "palabra": "Cada gota", "transicion": "blanco", "plano": "cifra", "texto": "Miles", "pie": "de viajes por gota" },
    { "palabra": "vuelve a empezar", "plano": "cierre", "pie": "el ciclo del agua" }
  ]
}
```

- **`estilo`**: la carpeta del estilo (`video-low-poly`), su nombre (`Low-Poly`) o su apodo (`low-poly`, `motion`). El
  primer momento lo lleva siempre.
- **`estilos`**: lo de todo el video para un estilo (la `paleta`, la `marca` y el `sello` de Motion Graphics; sin
  `marca`, va el título). No lleva `formato` ni `voz`: los pone la mezcla.
- **`transicion`** (opcional, en el primer momento de una escena): cómo entra. `fundido`, `barrido`, `blanco`, `negro`
  o `corte`. Sin ella, la de su estilo: Low-Poly entra fundiéndose y Motion Graphics con un barrido. En un momento
  sin `estilo`, empieza otra escena del mismo estilo.
- Las piezas a la medida de Low-Poly van en `piezas/` de la carpeta del video, como en su card; la mezcla se las pasa.
- `"musica": false` quita la música (sin eso, va una, sintetizada al ritmo de Motion Graphics, o la `--pista` del usuario).

## Los pasos

Si el mensaje trae `Imagen adjunta:`, es la referencia del usuario y manda sobre lo guardado: ábrela con Read antes de
escribir (regla de `video-base/LEEME.md`, «Lo que adjunta el usuario»).

1. Elige los estilos de cada parte (arriba) y escribe `guion.md`. Listo cuando lo leíste como alguien que no sabe nada
   del tema y se entiende a la primera.
2. Lee la sección «momentos.json» de la skill de cada estilo que vas a usar y escribe `momentos.json`. Listo cuando
   cada escena enseña lo que dice su parte del guion.
3. Corre `python -B -X utf8 <skill>/scripts/hacer.py --revisa` (unos segundos, sin fondo) hasta que diga ✓: dice todo
   lo que falla en todas las escenas de una vez, lo que choca (el formato, los cuadros por segundo) y **cuánto va a
   gastar** cada escena y cuánto tardará. Si algo gasta créditos (un plano `imagen` o `clip` de Motion Graphics),
   díselo al usuario con la cifra antes de seguir. Listo con ✓.
4. Corre `python -B -X utf8 <skill>/scripts/hacer.py --studio <Voz>` (o `--audio <archivo>`, o nada si la voz ya está)
   **en segundo plano** y termina tu mensaje: te avisa al acabar. Súmale lo del mensaje: `--imagenes chatgpt` o
   `--imagenes "<modelo>"` (línea `Imágenes:`: la portada con IA), `--clips "<modelo>"` (línea `Clips:`), `--pista
   <archivo>` (su música). Un video de 20 s tarda de uno a tres minutos: cada escena se dibuja con su estilo, una tras
   otra, y la que no cambió no se dibuja otra vez. Si dice ✗, arregla lo que dice y vuelve a correrlo.
5. Mira `revision/hoja.png` (un cuadro por segundo) y `portada.png`: que cada escena enseñe lo suyo y que los textos
   se lean. Cada escena tiene su carpeta en `escenas/`, con su propia `revision/`. Otro render solo si algo de verdad
   no se ve, todo en una vuelta.
6. Entrega la ruta de `out/<carpeta>.mp4`, cuánto dura, qué estilo va en cada parte, y que el audio no lo oíste. Los
   subtítulos los pone Sloth en la Entrega, sobre el video ya junto: salen iguales en todas las escenas.

El proyecto va en la carpeta de la línea `Carpeta: <nombre>` del mensaje, con ese nombre exacto (sin ella,
`libre-<tema>`).
