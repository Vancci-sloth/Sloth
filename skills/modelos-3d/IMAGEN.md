# De una imagen a un modelo

Lo que se hace cuando el pedido trae una foto o un dibujo. El orden es fijo: **observar → medir y plan → volumen en
arcilla → forma → color y relieve → entregar**, y cada pasada se cierra con `revisar` contra la foto. El dinosaurio que
salió como un muñeco de bolas se hizo saltando de la imagen al código.

**Regla 0: la imagen es el pedido.** El modelo sale de esta imagen, siempre nuevo (`nuevo <id> --organico`). No uses `buscar`,
`usar` ni la biblioteca, no compares con modelos guardados ni con sus fichas, y no cambies de sujeto por lo que haya ahí: solo
reutilizas uno si el usuario lo nombra y lo pide.

`<m>` es `python -B -X utf8 <esta skill>/scripts/modelos.py`, en la carpeta del proyecto, que ya existe: es el paso 2
de SKILL.md §6, `<m> nuevo <id> --organico` si es un animal, un personaje o una planta. La imagen llega en tu mensaje
como «Imagen adjunta: <ruta>»: esa ruta es la que se pasa a las órdenes.

Con varias imágenes, elige una principal, la más de perfil y más limpia: con ella van `medir`, el plan, su `camara` y
las rondas. Las demás se miran para lo que la principal no enseña y, si acaso, se comparan con
`--azimut N --elevacion M --tanteo`, que no cuenta.

## 0. El criterio, antes de empezar

Se acepta cuando se cumplen las dos cosas, y no se rebaja después de fallar:

- **Parecido de 0,85 o más** en la toma `desde-referencia` (la que `revisar` saca desde la cámara de la foto), con
  máscara `alfa` o `rembg`. `revisar` lo dice en su línea «Criterio de 0.85…», con el número sin redondear: 0,849 no
  cumple. Con máscara `aproximada` (falta rembg, que el usuario instala desde la campana de Notificaciones de Sloth)
  vale solo si la primera columna de la hoja recorta bien al sujeto, sin fondo ni sombra y con todas sus patas; si no,
  dilo y no des el número por bueno.
- **Cada rasgo del plan se reconoce** en `hoja-referencia.png`. Un rasgo mal bloquea aunque el número sea alto: el
  número solo mira el contorno, no ve una cara borrada ni una pieza plana.

## 1. Observar, sin escribir código

Abre la imagen con Read, en la ruta de «Imagen adjunta», y escribe en el chat, en este orden. Si el Read no te enseña la
imagen (modelo sin visión, error), dilo **una sola vez**, en una línea («no puedo ver la imagen: trabajo con `medir` y tu texto»),
no lo repitas y sigue: `medir` (el paso 2) da silueta, proporciones y colores, y el qué-es sale del texto del pedido y de la
clasificación de la referencia. Marca como supuesto todo lo que no mediste.

1. Qué es, en una frase que no sirva para otra cosa («saurópodo adulto de cuello largo, gris verdoso, de perfil»).
2. La silueta entera y si es simétrico.
3. Sus piezas: las grandes (tronco, cuello, cola, patas), las medias (cabeza, muslos, pies) y las chicas (ojos, garras).
4. Cómo sale cada pieza de su padre: fundida (cuello y tronco), encajada (cuerno), apoyada (ojo).
5. De qué es cada una: piel mate, cuerno liso, ojo brillante.
6. Los colores, de `medir` y no a ojo, y por dónde cambian (lomo y vientre, manchas, bandas).
7. De 3 a 5 rasgos que lo hacen ser ese y no otro, que se puedan comprobar («el cuello mide lo que el tronco»).
8. Lo que la foto no enseña: el otro lado, la espalda, la planta de los pies.

Lo observado se separa de lo supuesto, y se habla en el espacio del modelo (delante es +z), no en izquierda y derecha
de la foto.

## 2. Medir y plan

```
<m> medir <imagen>
```

Da ancho/alto de la silueta, su perfil en 12 bandas de izquierda a derecha (borde de arriba y de abajo de cada una, de
0 a 1) y los colores de una rejilla de 3×3. De ahí salen las medidas: fija el largo total (entre 1 y 2 m), el alto es
largo ÷ (ancho/alto), y cada banda dice a qué altura va el lomo y la panza en ese tramo.

Las bandas no ven los huecos (lo que queda bajo un cuello arqueado o entre las patas). Para lo largo que se dobla
(cuello, cola, cada pata) apunta sobre la foto, en píxeles, de 5 a 10 puntos de su línea del medio y el grosor en cada
uno, y pásalos a metros con una sola escala (largo total ÷ ancho de la silueta en píxeles): z crece hacia la cabeza, y
sale de la distancia al piso, y el radio es medio grosor. Esos puntos son la `curva` de esa parte. **Mide una vez y
bien: lo medido así acierta más que lo retocado a ojo después.** Los colores de `medir` salen más claros en el modelo,
porque la luz del estudio aclara: oscurécelos un 15 %.

Luego escribe `plan-<id>.json` en la raíz del proyecto y valídalo con `<m> plan <id>`:

```json
{
  "sujeto": "saurópodo adulto de cuello largo, gris verdoso",
  "organico": true,
  "camara": { "azimut": 90, "elevacion": 5 },
  "piezas": [
    { "nombre": "cuerpo", "forma": "piel", "padre": null },
    { "nombre": "cuello-y-cabeza", "forma": "piel", "padre": "cuerpo" },
    { "nombre": "cola", "forma": "piel", "padre": "cuerpo" },
    { "nombre": "garras", "forma": "tubo", "padre": "cuerpo", "solape": 0.02 }
  ],
  "rasgos": ["el cuello mide lo que el tronco", "la cola acaba en punta y no toca el piso", "patas como columnas con rodilla"],
  "inventado": ["el lado derecho, reflejado del izquierdo", "el color del lomo visto desde arriba"]
}
```

`camara` es desde dónde se tomó la foto: azimut 0 de frente, 90 de perfil con la cabeza a la izquierda de la foto, 270
con la cabeza a la derecha, 45 de tres cuartos; elevación 0 a la altura del sujeto y positiva desde arriba. `revisar` la
toma de aquí. Casi ninguna foto es un perfil exacto: si las patas del lado lejano asoman junto a las cercanas, o va a
media zancada o la cámara está girada unos grados. Con las pieles ya puestas, prueba dos o tres ángulos con
`<m> revisar <id> --referencia <imagen> --azimut N --elevacion M --tanteo` (no cuenta como ronda) y escribe en el plan
el que más parecido dé.

Las formas son `piel`, `tubo`, `torno`, `extrusion`, `caja` y `esfera` (un ojo); un cuerpo orgánico nunca es `caja` ni
`esfera`. Una piel nace de la de su padre (`sobre`) y va sin `solape`; lo demás dice cuántos metros entra en él.

## 3. Vistas extra (opcional)

Si tienes `mcp__flow__generar_imagen`, pide el lado que falta con la foto en `referencias`, formato 1:1 y la salida en
`referencias/` del proyecto. El prompt, en inglés, describe una órbita y no un nombre de vista: la cámara giró N grados
alrededor del sujeto hacia la derecha, mismo sujeto exacto, misma pose, distancia y lente, sujeto entero, fondo gris
liso, sin sombra en el piso. Mira cada una antes de usarla y **descarta** la que cambie la pose, sume o quite un
miembro, corte al sujeto o salga en espejo. El ángulo pedido no es el que sale: anota el que de verdad ves. Son una guía
para lo que la foto no enseña, no una medida: `revisar --referencia` se hace siempre con la foto del usuario.

Si Flow no está, falla o pide confirmar los derechos de las imágenes, sigue sin ellas y dilo: esa confirmación es del
usuario (Opciones → Google Flow).

## 4. Las pasadas

Se parte del andamio de `--organico`; si lo que tienes en `src/modelos/<id>.tsx` es el cubo, sin tocar, vuelve a correr
`<m> nuevo <id> --organico` y lo cambia. Las herramientas están en la cabecera de `src/modelos/formas.ts` y el ejemplo
entero en `<m> usar cuadrupedo` (`src/modelos/cuadrupedo.tsx`): cópiale la manera. Después de cada pasada:

```
<m> revisar <id> --referencia <imagen> --arcilla
```

Abre `out/revision-3d/<id>/hoja-referencia.png` (foto | modelo | diferencia: verde coincide, miel falta en el modelo,
rojo sobra), `calco.png` (la foto en grande con el contorno del modelo en blanco: ahí se ve qué pata es de quién y
cuánto se sale cada pieza) y `hoja.png` (las seis tomas y la arcilla). Lee también lo que imprime: los avisos de
piezas, la toma que más se parece y las bandas que se desvían («banda 3: por arriba llega un 18 % más bajo»).

Corrige lo que el calco enseña, pieza por pieza y con su medida (20 píxeles del calco son unos 4 cm en un modelo de
2 m), no por tanteo: si una ronda empeora, ese cambio iba al revés y se deshace. El modelo y la foto se ponen uno
sobre otro donde más coinciden, así que lo que se sale es de verdad de esa pieza.

1. **Volumen.** Solo las pieles, sin relieve ni color, con las medidas del paso 2. Se mira en `arcilla.png` y en la
   diferencia: largo, alto, dónde va cada masa, la postura. Si `revisar` dice que el modelo está girado o que otra toma
   se parece más, está construido de lado: la cara mira a +z.
2. **Uniones.** Una piel por grupo que se mueve; la del hijo recibe las partes del padre en `sobre` y nace de su piel.
   En la arcilla no debe verse dónde acaba una y empieza otra.
3. **Forma.** Codos, rodillas, hocico, cejas, vientre: lo que da el perfil de cada pieza. Lo largo que se dobla es
   una parte con `curva` (sus puntos y su radio en cada uno). Lo que mide menos de dos celdas de grosor (una celda es
   el lado más largo de esa piel ÷ su resolución: 4 cm en un tronco de 1 m a 48) y lo que acaba en punta va con `tubo`.
4. **Color y relieve.** `relieve`, `pintar` con los colores de `medir` y `escamas`, calculados con el punto en el
   mundo para que no cambien de una piel a otra: el mismo `relieve` (fuerza, escala y semilla) en todas las pieles
   unidas con `sobre`. No se llega aquí con la silueta mal.
5. **Detalle.** Ojos, garras, manchas: los rasgos del plan que falten.

## 5. Cuando se ve mal

| Se ve | Suele ser | Arreglo |
| --- | --- | --- |
| Uniones marcadas, muñeco de piezas | primitivas sueltas o pieles sin `sobre` | una `piel` por grupo, la del hijo con `sobre` |
| Anillos en una cola o un cuello | una fila de cápsulas (la unión suave engorda cada junta) | una sola parte con `curva` |
| Una bola donde la pata sale del tronco | la pata empieza fuera de la piel del padre | empezar su curva 10 cm dentro del tronco |
| Todo desplazado en la diferencia | un extremo de más (cola larga, cabeza baja) | arreglar ese extremo antes que lo demás |
| Más claro que la foto, lomo quemado | la luz del estudio | colores un 15 % más oscuros que los de `medir` |
| Cuello o cola a ras de suelo | puntos puestos a ojo | alturas de las bandas de `medir` |
| Patas como palos | una sola cápsula recta | una `curva` con muslo, rodilla y caña, y un pie |
| Plastilina | un color plano y liso | `pintar` lomo y vientre, `relieve`, `escamas` |
| Escalones o trozos sueltos en lo fino | menos de dos celdas de grosor | `tubo`, o una piel aparte para esa pieza |
| La unión se nota solo en una pieza con arrugas | su `relieve` no es el del padre | el mismo `relieve` en las pieles unidas con `sobre` |
| Un labio en la base de la cola o del cuello al moverse | el grupo gira demasiado | giros chicos: la unión no se mueve más de 1 cm |
| «frente» enseña el perfil | hecho a lo largo de x | girar las partes: delante es +z |
| Aviso «planas como una losa» o «flotan» | extrusión sin grosor, pieza suelta | darle volumen; meterla 2 a 5 cm en su padre |

Si no sabes qué pieza falla, mira `arcilla.png` (lo que se ve ahí es forma, no color) y mueve el número sospechoso al
revés: si el defecto no cambia, la causa es otra.

## 6. Cuándo parar

- Tres correcciones por pasada y seis rondas de `revisar --referencia` en total (`revisar` las cuenta y lo dice). Solo
  cuenta la comparación desde la cámara de la foto: sin `camara` en el plan, o con `--tanteo`, no es una ronda.
- Si el mismo defecto sobrevive a dos arreglos, el fallo está en el plan: rehaz esa pieza, no la retoques más. Rehacer
  el plan y validarlo (`<m> plan <id>`) pone las rondas a cero; también es lo primero en un pedido nuevo sobre un modelo
  que ya gastó las suyas.
- Si dos rondas seguidas mejoran menos de 0,02, o se acaban las seis sin cumplir el criterio, para y pide otra foto
  (otro ángulo, fondo liso) diciendo qué quedó flojo. No digas que quedó bien si solo mejoró.

## 7. Lo que la foto no enseña

El otro lado es el reflejo del que se ve (`simetrica`, o las mismas partes con x cambiada de signo). La espalda y lo
de abajo siguen la forma y el color del lado visto. Va todo en `inventado` del plan y se revisa en las tomas
`espalda`, `otro-perfil` y `arriba`: que no haya huecos, piezas planas ni un color que se corta.

## 8. Entregar

`guardar` (SKILL.md, 5) y, en el chat: el parecido final y con qué máscara, qué rasgos quedaron bien y cuál flojo, y
qué se inventó. No llames a ningún servicio de pago por tu cuenta: gastar es siempre una decisión del usuario.
