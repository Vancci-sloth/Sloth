# Referencias para el editor 3D

Este documento resume ideas revisadas para ampliar el editor de `Modelos 3D`. Son referencias de diseño y de flujo, no
dependencias copiadas en Sloth.

## Qué aprovechamos

- **AssetFurnace / image-to-3dlab** propone un flujo por pasos para crear, limpiar, hacer rig, animar y terminar un
  modelo. También separa arreglos locales, texturas, LOD y comparación de resultados.
- **img2threejs** usa una reconstrucción por etapas con inventario de detalles, materiales por región, jerarquía de
  pivotes y revisiones visuales con controles de calidad. La idea útil para Sloth es que cada operación sea concreta y
  que el agente revise el resultado antes de cerrar.
- **prompt2rig** separa una previsualización rápida de una pasada de mayor calidad y convierte una indicación de movimiento
  en animación retargeteada. Sus restricciones de licencia para GVHMR, SMPL-X, WiLoR y MANO impiden incorporarlas sin una
  revisión comercial específica.
- **RGB MoCap** organiza la revisión alrededor del visor, la línea de tiempo, correcciones de contactos, retargeting y
  exportación. La selección de persona y los ajustes aplicados antes de exportar son patrones útiles para futuras fases.

## Decisiones para Sloth

El editor agrupa las operaciones en selección y marcado, geometría, materiales y movimiento, y optimización (crear va en la biblioteca).
La selección visual se comunica al agente como una zona marcada sobre el visor, junto con el pedido escrito. Así se puede
pedir «corrige esta cara» sin prometer todavía una edición geométrica local dentro del iframe del visor.

La próxima ampliación natural es añadir una línea de tiempo para poses y contactos, una revisión antes/después por región y
un registro de decisiones del agente. Las operaciones pesadas siguen siendo tareas de la skill `modelos-3d` para mantener
la app ligera.

## Imagen → modelo (noviembre de 2026)

Un saurópodo pedido desde una foto salió como un muñeco de primitivas con las uniones marcadas: el agente solo tenía
esferas y tubos, y comparaba tres renders a ojo. Se estudiaron dos proyectos y de cada uno se tomaron ideas, escritas de
nuevo para este repo (no hay código ni texto suyo):

- **img2threejs** (Apache-2.0), que también modela con código de three.js: observar la imagen por capas antes de
  escribir; un plan de piezas validado (`modelos.py plan`); lo orgánico como un campo de distancia con unión suave y no
  como primitivas apiladas (`piel` de `formas.ts`), y lo que acaba en punta como un barrido que se afina (`tubo`);
  pasadas en orden con revisión entre ellas; avisos de geometría sin IA (mallas sin nombre, piezas sueltas, losas
  planas); el render en arcilla para separar forma de color; el tope de 3 correcciones por pasada y 6 en total, y decir
  al entregar lo que quedó flojo. También su aviso: el parecido de silueta no ve el interior, y por eso nunca aprueba solo.
- **image-to-sculpt** (MIT), que esculpe una malla con modelos de pago en fal.ai: de él solo el método. La hoja lado a
  lado de referencia, modelo y diferencia; probar cada toma y su espejo para saber desde dónde se parece más (así se
  nota un modelo construido de lado); el criterio fijado antes de empezar; la tabla de síntoma, causa y arreglo; pedir
  vistas nuevas describiendo una órbita de la cámara, cribarlas y no fiarse del ángulo pedido; y decir lo inventado.

Dónde quedó: `skills/modelos-3d/IMAGEN.md` (el método), `formas.ts` y `plantilla/cuadrupedo` (las formas y su ejemplo),
`scripts/comparar.py` y `modelos.py revisar | medir | plan` (la revisión medida), `vitrina.tsx` (cámara exacta, arcilla
e informe de piezas). Todo corre en la máquina, sin llaves ni servicios de pago. Propio de este repo es `sobre` de
`piel`: la piel de un grupo que se mueve nace de la de su padre, y así un modelo articulado no enseña las uniones.

La prueba con la foto del saurópodo (queda en `data/estudio-3d/prueba/`, fuera del repo) no cumplió el criterio dentro
del tope: 0,839 a las seis rondas, y ronda el 0,85 solo fuera de él (0,849 en la novena), con la máscara aproximada.
Es una figura bien proporcionada de piel continua, no un modelo realista. Cambió cuatro cosas, que son las que más
pesan: la parte `curva` de `piel` (un cuello o una cola de una pieza: la fila de cápsulas salía con anillos); que la
comparación ponga el modelo sobre la foto donde más coinciden y no caja contra
caja (un extremo de más descolocaba todo y las correcciones iban al revés); `calco.png`, la foto con el contorno del
modelo encima, que es donde de verdad se lee qué corregir; y `revisar --tanteo`, para buscar el ángulo de la cámara sin
gastar rondas. Sin rembg, la silueta de una foto de fondo gris con sombra sale ahora de la viveza del color.

Límites: sigue siendo modelado por código desde una foto, no un escaneo; el lado oculto se supone; la piel no se dobla
por cuadro (se anima por grupos con pivote, con giros chicos: el faldón de una piel con `sobre` aguanta mientras la unión
no se mueva más de 1 cm), y el modelo calcula sus pieles al montarse (el cuadrúpedo, medio segundo la primera vez; la
rejilla de una piel tiene tope de un millón de celdas). La revisión solo mira el cuadro 0: lo que se mueve se comprueba
renderizando otro cuadro. El hilo de Modelo 3D no pide rembg por su cuenta (su card no tiene etapas y la campana lo
enseña con lo de todas las skills): sin él, la máscara de la foto es la aproximada.

**La tanda siguiente, si se quiere: malla generada con IA de pago** (TRELLIS en Replicate u otro), con el saldo del
usuario. Reglas ya decididas: botón aparte y apagado por defecto, un clic es un intento con el costo a la vista, el
agente nunca gasta por su cuenta, el id del pedido se guarda antes de esperar y el `.glb` entra por
`modelos.py importar`. Antes de programarla hay que comprobar sin gastar, con la llave del usuario, el esquema real del
modelo (`GET https://api.replicate.com/v1/models/<dueño>/<modelo>`, que no cobra: los estudios dieron dos nombres de
entrada distintos y ninguno hizo una llamada), leer su licencia y saber si el usuario tiene llave. Una malla así sale de
una pieza, sin piezas con nombre ni animación.

## Editor profesional (fases)

Referencias de editores en el navegador, para la fase 2 (edición manual): el editor de three.js
(`threejs-editor` en npm, MIT, extraído de three.js), Mixeur (Vue + three.js, estilo Blender, MIT), el editor de
Threepipe y Tinypoly. De ellos se toman los patrones: barra de herramientas agrupada con iconos, malla y cuadrícula
como modos de vista, cifras del modelo a la vista y deshacer por operación. Los nombres de cada repo sin comprobar en
su código fuente; revisar licencia antes de copiar nada.

- Fase 1 (hecha): la barra de herramientas muestra iconos cuando es angosta, y el visor tiene una barra propia
  (Encuadrar, Malla, Cuadrícula) con triángulos y piezas del modelo que se ve (`visor.tsx` mensajes `vista`,
  `encuadrar` y `estadisticas`; `Modelos3D.tsx`, `Escena` con `herramientas`).
- Fase 2 (hecha, por piezas): en el visor, «Ver / Mover / Girar / Escalar» con el gizmo de three.js sobre una pieza
  (clic para elegirla), deshacer, rehacer y restablecer (Ctrl+Z, Ctrl+Mayús+Z). Cada cambio se guarda como diferencia
  respecto a la original, por ruta de la pieza (`0/2`), en `data/modelos3d-ediciones/<id>.json` (`server/modelos3d-ediciones.ts`,
  `web/src/modelos3d-ediciones.ts`); el visor lo aplica al abrir el modelo. No edita vértices ni caras: mueve piezas
  enteras. Si el agente regenera el código del modelo, las rutas pueden cambiar; por eso la edición vive aparte y se
  puede restablecer.

## Fuentes

- https://github.com/Bingeljell/image-to-3dlab
- https://github.com/blendi-remade/prompt2rig
- https://github.com/img2threejs/img2threejs
- https://github.com/gokayfem/image-to-sculpt
- https://github.com/toyxyz/toyxyz_RGBMocap
- https://github.com/mrdoob/three.js (editor; paquete npm `threejs-editor`)
- Mixeur, Threepipe editor y Tinypoly, buscados en el foro de three.js (discourse.threejs.org)
