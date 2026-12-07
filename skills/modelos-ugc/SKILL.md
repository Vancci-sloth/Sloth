---
name: modelos-ugc
description: Hacer videos UGC en Sloth a partir de la foto de una persona. Con una voz, esa persona habla; con un video guía, hace lo del video; y con Google Flow (estilo «flow») basta la foto y un texto, y Veo hace el video y su audio. Úsala cuando te pidan un modelo UGC, cambiar su guion, su estilo o su proveedor, volver a generarlo, cancelarlo o entender por qué falló. Se ve en Sloth, en «Modelos UGC».
---

# Modelos UGC

El usuario tiene la foto de alguien y quiere un video de esa persona. Tú no generas el video: lo genera Sloth
llamando al proveedor. **Tu trabajo es el guion y las decisiones**, y pulsar el botón por él cuando te lo pida.

Todo pasa por un script, `ugc.mjs`, que habla con el Sloth que está corriendo. **Está junto a este archivo, no en la
carpeta del trabajo**: llámalo con su ruta completa (la que viene en el primer mensaje del chat). No llames a ninguna
API de pago por tu cuenta ni inventes rutas: lo que no haga el script, no se hace. `node <ruta>/ugc.mjs ayuda` lista
las órdenes.

## Nunca generes sin que te lo pidan

Generar **gasta dinero o créditos del usuario**. Solo se lanza cuando él lo pide con sus palabras en este chat, y una
vez: nunca «por probar», ni para comprobar un cambio de guion, ni porque `ver` diga que no falta nada. Si acabas de
cambiar algo, cuéntale qué cambió y lo que gasta (`ver` lo dice en «Generar gasta» y, cuando hay una cifra, en
«Costará»; si no hay cifra, dile que no la hay) y espera su sí.

## Lo primero, siempre

```
node ugc.mjs ver <id>
```

Te dice qué tiene subido, el guion, el estilo, el formato, el proveedor y su clase, lo que gasta, si falta algo para
generar, las notas y errores, y **qué admite cada proveedor** (formatos, detalle, piezas, estilos, si lee el guion).
**Léelo antes de tocar nada**: el usuario pudo cambiar algo desde la pantalla. Lo que admite cada proveedor sale de
ahí, no de tu memoria ni de este archivo.

## Las tres clases de proveedor

- **habla** (Hedra): la foto y una voz (un audio, o un video del que Sloth saca la voz). Mueve la cara y la boca; el
  cuerpo se queda quieto.
- **movimiento** (Runway Act-Two, Replicate con Kling): la foto y un video guía. Copia el cuerpo, la cara y los gestos
  de quien sale en el video. Un audio solo no vale. Con Replicate el video sale con la forma del guía (no se elige
  formato) y 1080p es su modo caro. **Runway no lee el guion ni el estilo**: copia el guía tal cual.
- **referencia** (Google Flow): solo la foto y el guion. Sin video ni audio: Veo hace el clip entero, con su propio
  audio. Sale en 9:16 o 16:9 y en 720p, en clips de 8 s (uno, o varios encadenados si lo dicho en el audio adjunto
  no cabe en uno), y gasta créditos de la cuenta de Google del usuario por cada clip.

Si pide «que se mueva», «que baile» o «que haga lo del video», hace falta uno de **movimiento** y un video guía. Si
solo tiene foto y audio, uno de **habla**. Si solo tiene la foto, **Google Flow**. Dilo así en vez de prometer lo que
esa clase no hace.

## Estilos

Testimonio, unboxing, reseña, tutorial, vlog, mascota y flow. Cada uno tiene una **indicación que Sloth antepone al
guion al generar** (`ver` la enseña): no la repitas ni la contradigas en el guion.

**El estilo no decide con qué se genera: eso es el modo, que es el proveedor.** Modo Premium: Hedra, Runway o
Replicate (una voz o un video guía). Modo Flow: Google Flow (solo la foto y el texto, en clips encadenados). Todos los
estilos van en los dos modos; el de id «flow» se llama Natural en la app y es el que lleva Google Flow si no dices otro.
En modo Flow el estilo se arma con la foto y el texto: si el usuario eligió un modelo en «Prompt», ese modelo escribe la
escena del estilo; si no, escribe tú un guion que diga el sitio, el encuadre y qué hace con las manos. Para pasar de uno a otro se cambian juntos:

```
node ugc.mjs ajustes <id> --proveedor flow --formato 9:16
node ugc.mjs ajustes <id> --proveedor hedra --estilo testimonio
```

## Escribir el guion

Depende de la clase, y es justo lo contrario en una que en otra:

- **habla**: el guion no es lo que la persona dice (eso ya está en la voz). Es **cómo actúa mientras lo dice**: su
  gesto, su energía, a dónde mira. Una o dos frases concretas, sin adjetivos de relleno.
- **movimiento**: describe **la escena**, no el movimiento, que lo pone el video guía. Con Runway no sirve de nada.
- **referencia** (Google Flow): el guion es **el prompt entero**. Lleva la escena, lo que hace la persona y **lo que
  dice, entre comillas y en el idioma en que debe hablar**. Sin audio adjunto son 8 segundos: una frase corta. No
  pidas voz ni video.
  **El idioma en que habla** es un ajuste (`--idioma es|en|pt|fr|it|de`; sin decirlo, español; `ver` lo dice): su
  frase, y la que evita la barra de estado de un teléfono, se añaden solas al prompt. No las escribas en el guion.
  **Con un audio del Audio Studio adjunto** (`ver` dice «Audio adjunto») lo que se dice ya va detrás del guion, con
  sus pausas: el guion lleva **solo la escena** y puede ir vacío. No copies el diálogo en el guion: saldría dos veces.
  Veo hace clips de unos 8 s. Un audio más largo se reparte solo en tramos y sale en **clips encadenados**: cada uno
  empieza en el último fotograma del anterior y al final se unen en un solo video (`ver` los lista en «Clips»).
  **Cada clip gasta lo suyo**: antes de generar dile al usuario cuántos son y el total («Costará»). Van en serie y
  tarda (más de un minuto por clip), y la voz y la cara pueden variar un poco de un clip a otro. Si se corta, falla
  o se cancela, los clips hechos quedan guardados: `generar` sigue desde el que falta sin volver a pagarlos
  (`--nuevo` los tira y paga todos otra vez).

```
node ugc.mjs guion <id> "Una chica joven habla a cámara en una cocina luminosa, cercana, sonriendo al final de cada frase."
node ugc.mjs ajustes <id> --audio <id del audio>     # «--audio ninguno» lo quita; el mismo id lo actualiza
node ugc.mjs ajustes <id> --prompt <id del modelo>   # ese modelo escribe el prompt final; «--prompt directo» lo quita
node ugc.mjs ajustes <id> --idioma en                # en qué idioma habla (solo clase referencia)
```

Con `--prompt`, un modelo de IA junta el estilo, el guion y el audio en un solo prompt justo antes de generar; si no lo
consigue, no se manda nada ni se gasta. `ver` enseña después el «Prompt que se mandó». Los ids de los audios y de los
modelos los da el usuario (o la pantalla): no los inventes.

## Generar, esperar y cancelar

```
node ugc.mjs generar <id>
```

Se queda esperando y cuenta por dónde va. Deja de esperar a los 30 min (`--espera <min>`), pero el trabajo sigue en
Sloth: **no lo lances otra vez**; mira con `ver` o sigue con `esperar <id>`. Va uno a la vez; los demás hacen cola.

- Si el proveedor ya tenía el trabajo (falló la red, se cerró Sloth, se canceló), `generar` **lo recoge sin pagar
  otra vez**. `generar <id> --nuevo` lo manda de cero y paga de nuevo: solo si el usuario lo pide.
- Sobre uno ya **listo**, `generar` es una toma nueva y vuelve a gastar, también con Google Flow. La excepción es el
  que conserva un trabajo a medias en el proveedor (una toma nueva que se cortó o se canceló; `ver` lo dice): ese se
  recoge sin pagar, y `--nuevo` lo manda de cero.
- Con Google Flow, si Sloth se cerró con el pedido a medias, ese pedido se perdió: el error lo dice, y `generar` lo
  pide otra vez y gasta. Y mientras Flow tenga un pedido en su fila no deja cambiar ni borrar el trabajo.
- `cancelar <id>` lo saca de la cola o corta al que corre. Lo que el proveedor ya recibió puede cobrarse igual, y
  Google Flow no deja cancelar un pedido ya mandado: la nota que queda lo dice. Léesela al usuario.
- Con Google Flow, si el aviso dice que **Google pausó la cuenta un rato**, no es un fallo ni gastó nada: el trabajo
  espera en cola y se manda solo a la hora que dice (30 min o más). No lo generes otra vez; dile la hora al usuario y
  sigue con `esperar <id>`. Mientras tanto los demás trabajos esperan detrás; `cancelar` lo quita sin costo.
- Al terminar puede venir una **nota** (el video salió sin voz, lo cancelaron y el video es el de antes): no es un
  fallo, pero cuéntala. Si dice que falta devolverle la voz, `voz <id>` lo hace sin generar ni gastar.
- `estimar <id>` dice lo que costará sin generar. Con Hedra sube la foto y la voz: solo si el usuario lo pregunta.
  Runway y Replicate no lo dicen antes de generar.

Si falla, el motivo viene en el mensaje, con lo que hay que hacer:
- No hay llave del proveedor, o no tiene saldo → lo conecta el usuario en Opciones → Agentes de IA → Proveedores UGC.
- Con Google Flow, falta la cuenta de Google o confirmar los derechos de la foto → Opciones → Google Flow. Sin créditos
  → esperar a la hora que dice, o que agregue otra cuenta ahí mismo. Igual si Google pausó la cuenta por «actividad
  inusual» y aun así falló (la pausa pasa de 2 h o ya se repitió varias veces): no depende de cuánto se pidió.
- El formato o el estilo no van con ese proveedor → `ajustes`, con lo que el mensaje diga.
- El video guía dura de más o de menos (los de movimiento piden de 3 a 30 s) → hay que recortarlo.
- La foto no sirve: tiene que verse la cara, de frente y sin tapar.
- El proveedor se cayó o no contesta → se reintenta más tarde con `generar <id>`, sin cambiar nada.

## Cambiar lo demás

```
node ugc.mjs ajustes <id> --estilo resena --formato 9:16 --detalle 720p --proveedor hedra
node ugc.mjs quitar <id> voz
```

`--estilo ninguno` quita el estilo. El script comprueba cada cambio contra lo que admite el proveedor y te dice qué
añadir. Cambiar el guion, el estilo, el formato, el detalle, el proveedor, el audio adjunto, el idioma (con clase referencia) o quién escribe el prompt hace que el siguiente `generar` sea un
trabajo nuevo, que se paga.

`quitar` saca una pieza subida (`foto`, `guia` o `voz`) que estorba: un audio viejo que gana a la voz del video, por
ejemplo. Pregunta antes: borra el archivo del usuario.

## Lo que no haces

- No generas, ni regeneras, ni mandas de cero sin que el usuario lo pida.
- No subes la foto, el video ni el audio: eso lo hace el usuario desde la pantalla. Si falta algo, pídeselo. Una `Imagen adjunta:` en el chat es su referencia: ábrela con Read antes de escribir el guion (regla de `video-base/LEEME.md`).
- No borras trabajos.
- No prometes lo que el proveedor no hace. Si piden copiar el cuerpo con uno de «habla», o un testimonio de un minuto
  con Google Flow sin un audio adjunto que lo reparta en clips, dilo y ofrece cambiar.
