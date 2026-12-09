# Modelos 3D de la comunidad, en la memoria

Fecha: 2026-11-28

## Contexto

Cada quien llena su biblioteca de modelos 3D (`skills/modelos-3d`) con sus videos, y no hay cómo usar los de otros. Se
pidió compartirlos como los estilos de la comunidad (ADR 0017), y que quien deja de apoyar ya no los tenga. Un estilo
tiene que estar en el disco mientras se usa (sus scripts lo leen) y se borra al acabarse el apoyo (ADR 0030); un modelo
puede ir más lejos: lo que necesita un agente se lo da La Fábrica, así que su código no tiene por qué tocar el disco.

## Decisión

- **Se comparte desde «Modelos 3D»**, con «Compartir» en la ficha de uno tuyo: un `.sloth-modelo` (el mismo formato de
  paquete que un estilo) con el modelo y los de tu biblioteca que usa, sin los de la plantilla ni de qué video salió. Va
  a la sección Modelos 3D de la comunidad con su ficha (que se ve sin bajar el paquete), su foto y su vuelta.
- **Nada sale sin el creador**: espera `aprobada = 0`, como un estilo, y él lo aprueba a mano en su publicación (no hay
  revisión automática). El paquete solo trae modelos: imports de la biblioteca, archivos de texturas, geometría, letras y
  sonido, y nada que pida a la red o lea lo guardado en el navegador, que ningún modelo de la biblioteca usa. Se mira al
  compartir y al instalar.
- **El código de lo instalado vive en la memoria de La Fábrica**, nunca en el disco. Al disco va solo la lista de qué se
  instaló, con lo público de cada uno (su ficha, su foto y su vuelta, que ve cualquiera en la comunidad). Cuando deja de
  apoyar, se borra de la memoria y el cobro ya no le da su paquete (402). Al volver a apoyar, regresa solo. Se instalan
  uno a uno o todos de una vez.
- **Gastar poco del cobro.** La Fábrica está en el plan gratis de Workers: 100.000 peticiones al día para todo (el 16 de
  noviembre ya se acabó el tope de D1), y cada petición hace a lo más 50 subpeticiones. Bajar cada modelo al abrir La Fábrica
  podía acabarse el tope solo. Por eso instalar y abrir La Fábrica no bajan nada (la biblioteca y `buscar` salen de lo
  público); los paquetes se bajan la primera vez que un agente usa uno, de 40 en 40 por petición; y la sección se arma
  una vez cada 10 minutos para todos (`guardado`) y la app la recuerda otros 10. En pantalla salen de 24 en 24, porque
  cada foto es una petición.
- **Los agentes los piden a La Fábrica** (`SLOTH_URL`): `modelos.py buscar`, `lista` y `usar` los encuentran como a los tuyos.
  `usar` deja su copia en el proyecto del video, que la necesita para renderizar. `guardar` no mete en tu biblioteca uno
  de la comunidad, y no tienen editor.

## Consecuencias

- Los videos y los proyectos hechos con un modelo de la comunidad siguen funcionando sin apoyo: su copia en el proyecto
  se queda. Lo que se pierde es el modelo en la biblioteca: no se ve, no se busca y el agente no lo vuelve a traer.
- No es un candado contra quien se empeñe (puede copiar el de un proyecto, o lo que pasa por la memoria): es que La Fábrica no
  se lo guarde ni se lo siga dando.
- Una sesión que no usa modelos de la comunidad no le pide nada al cobro; una que los usa, una petición por cada 40. El
  primer `usar` de la sesión tarda lo que tarda bajarlos (cientos de KB).
- Si su autor manda otra versión, la comunidad sigue viendo la de antes hasta que se apruebe, y quien lo instaló recibe
  la nueva la siguiente vez que su agente lo usa.
- Cómo va todo esto (lo usado frente a los topes, lo que cuesta y qué ocupa R2) se ve en Administrador → Nube.
- Los modelos no cuentan para el fondo de la comunidad (ADR 0019): eso es de los estilos.

## Cambio del 2026-12-03: el modelo de verdad en vez de su vuelta, y fuera de «Todo»

- **Se ve el modelo, no un video.** Al compartir, el visor de la biblioteca de su autor lo exporta quieto en el cuadro de
  su foto como `.glb` (`?exportar=1` de `visor.tsx`, `web/src/exportarGlb.ts`), que sube con la publicación y se gira en
  ella (`VisorGlb.tsx`) y en la ficha de quien lo instaló. Con él ya no sube la vuelta en video; sin él (sin visor, o si no
  salió) sí, como antes. Lo que glTF no guarda (un brillo hecho con shader) no va.
- **El `.glb` lo ve cualquiera, como la foto**: es la forma del modelo, no lo que lo hace útil en un video (sus acciones,
  su código), que sigue siendo de quien apoya. Son datos, no código: el visor de la app no carga nada que pida de fuera.
  Pesa hasta 25 MB (una ciudad entera, unos 18). Se sube y se guarda comprimido con gzip, y se sirve con su
  `content-encoding`, que el navegador deshace solo: la ciudad baja en 1,5 MB. El cobro rechaza uno sin comprimir.
- **«Compartir todos»** comparte de una vez los tuyos que aún no están. Para que una biblioteca entera no tape lo demás,
  los modelos 3D ya no salen en «Todo» de la comunidad: se ven en su sección (lo que falta contestar sí sale en «Todo»).
