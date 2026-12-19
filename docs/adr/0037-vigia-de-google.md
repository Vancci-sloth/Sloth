# La vigía de Google: lo que Google cambia en Flow y AI Studio se detecta y abre solo su hilo de arreglo

Fecha: 2026-12-17

## Contexto

Sloth maneja las páginas de Google Flow y Google AI Studio como lo haría una persona (ADR 0011, 0014). Google las cambia
sin avisar. Entre el 15 de octubre y el 17 de diciembre de 2026 hubo unos 30 arreglos por eso, casi todos del mismo
tipo: un icono que cambió (`play_arrow` por `play_circle`), un nombre traducido («Download» a «Descargar»), un menú que
sustituyó a unos botones, o una descarga que ahora llega como `blob:`. Cada vez se supo porque alguien se quejó en la
comunidad o en el grupo de WhatsApp, o porque al creador le falló un video. Después había que abrir un hilo a mano y
reproducirlo.

Sloth ya guardaba dónde fallaba cada pedido de Flow (fase, selector, URL y captura, ADR 0035) y tenía un diagnóstico de
Flow que no gasta. Nadie lo miraba solo.

## Decisión

- **Señales.** Cuentan:
  - lo que falla en esta computadora porque la página cambió;
  - lo que la auto-curación salvó;
  - un canario;
  - las Sloth de los clientes;
  - lo que dice la gente en la comunidad y en el grupo de WhatsApp.

  La cuota, un 403, la sesión, la red, «actividad inusual» y lo que pidió el usuario no cuentan (`esDeLaPagina`, en
  `shared/vigia.ts`): eso no se arregla cambiando Sloth.
- **Un hilo en T3 Code, solo en la computadora del creador.** `server/vigia.ts` corre `t3 thread start` en el repo, en
  un worktree nuevo desde `main`. El encargo pide reproducirlo de verdad, arreglarlo, comprobarlo contra Google con el
  código nuevo y dejar el commit con la novedad express. No publica: eso lo decide el creador. El hilo recibe un
  expediente en `trabajo/vigia/<rama>/` con la captura, los elementos de la página y su árbol accesible, y el error
  entero. Hay un solo hilo por servicio: lo que llega mientras trabaja se le manda juntado cada 20 minutos. Cuando el
  hilo se cierra en T3, la siguiente señal abre otro.
- **El canario.** Cada 3 horas corre el diagnóstico de Flow (video, fotogramas e imagen) y el de AI Studio
  (`/api/voz/diagnostico`). Ninguno pulsa generar. Una vez al día va de punta a punta: una imagen de Nano Banana, que
  cuesta 0 créditos, y una frase de voz, que usa 1 de unos 10 pedidos diarios. Un video de Veo no entra porque cuesta
  créditos. «Revisar ahora» lo corre a mano en Opciones → Voz e imágenes → Vigía de Google, y el hilo de arreglo lo usa
  para reproducir (`POST /api/vigia/canario`).
- **Lo que dice la gente no abre un hilo solo.** Una queja hace correr el canario enseguida. Se abre el hilo si el
  canario falla o si se quejan dos personas distintas en 6 horas. Con los clientes es igual: si dos computadoras tienen el
  mismo fallo, corre el canario; si son tres, se abre el hilo aunque el canario pase.
- **Los clientes no mandan nada suyo.** Su Sloth manda al cobro (`POST /vigia/senal`, `licencias/src/vigia.ts`)
  el servicio, el paso, el selector, el mensaje sin correos ni rutas (`limpiarParaCobro`), la versión y el sistema. No
  manda capturas ni el texto de la página. El cobro guarda la computadora solo como huella, y el creador lee el
  resumen cada 15 minutos.
- **Auto-curación, como Stagehand de Browserbase** (`server/curar.ts`). Lo frágil se busca con `hallar`, que tiene
  varias formas: la de hoy y otras de respaldo (clase, rol, icono, nombre en español o inglés). Si la de hoy ya no
  está y otra sí, el pedido sigue y la vigía se entera. En los pasos que no gastan (bajar lo generado; nunca generar) y
  cuando no queda ninguna forma, Haiku lee la lista de lo que se puede pulsar y dice cuál es. Lo elegido se aprende en
  `data/curar.json` por 21 días. Para entonces el hilo ya lo arregló en el código.
- **WhatsApp por su página.** No hay API oficial para leer un grupo propio, y las no oficiales guardan la sesión
  fuera. Sloth abre WhatsApp Web en un perfil de Edge solo para esto, enlazado una vez con el QR. Solo lee: nunca
  escribe ni manda nada (`server/vigia-whatsapp.ts`). El MCP oficial de Meta (WhatsApp Business Tools, en prueba desde
  el 15 de septiembre de 2026) tampoco sirve: configura números de empresa, plantillas y webhooks, y no lee mensajes ni
  grupos (revisado el 19 de diciembre de 2026).
- **Los grupos quedan guardados para los hilos** (19 de diciembre de 2026). El creador elige varios grupos (la gente
  de Sloth está repartida en los de su comunidad), de sus chats o de los archivados, con su foto. Cada mensaje con
  texto, también los del creador, va a `data/whatsapp/mensajes/<grupo>.json`, y un hilo lo pide con
  `/api/vigia/whatsapp/mensajes` para un sorteo o para ver qué pide la gente (`docs/agents/whatsapp.md`). Cada grupo
  nuevo se sube hasta el principio de lo que WhatsApp Web tenga, de pantalla en pantalla, y se vuelve a subir mientras
  el celular siga pasando el historial. La vigía toma lo nuevo de ahí. Si WhatsApp se desvincula, la app del creador
  avisa con una notificación, porque sin eso los grupos dejan de guardarse sin que nadie lo note.
- **Cada chat se busca por su título.** Los grupos de una comunidad llevan el nombre de la comunidad en otra etiqueta
  de su fila: buscar «Sloth» en toda la fila abría «Sloth General». La lista de chats y `abrirChat` leen el título
  (`cell-frame-title`).

## Consecuencias

- Un cambio de Google se nota en horas, no cuando alguien se queja, y casi siempre llega con su captura y su árbol.
- El canario gasta un pedido de voz al día, y un rato de Edge cada 3 horas.
- La auto-curación con Haiku usa la cuenta de Claude de cada quien. Sin Claude, solo quedan las formas fijas.
- Un hilo puede abrirse por algo que no es de la página. El encargo pide decirlo y no cambiar nada.
- Lo que el canario no cubre (bajar un video de Veo, los fotogramas generados) se sigue sabiendo por los pedidos
  reales y por los clientes.
- Leer WhatsApp Web también depende de una página que puede cambiar. Si falla, la vigía sigue con las demás señales.
