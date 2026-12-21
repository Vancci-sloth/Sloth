# Flow y AI Studio en Sloth con cualquier agente

El panel **Medios** usa el navegador de la computadora que ejecuta Sloth. Genera con las páginas de Flow y AI Studio y la sesión que conectaste en Opciones. El agente elegido conserva su propia forma de acceso. Para trabajar solo con el navegador puedes escribir tú las escenas.

## Cómo usarlo

1. Conecta la cuenta en **Opciones → Voz** o **Google Flow**. En **Medios → Actividad**, comprueba cada editor sin crear contenido. Una bienvenida, una verificación o un inicio de sesión requieren la ventana de la cuenta.
2. En un hilo, abre **Medios → Preparar escenas**. Elige voz, imagen o video. Separa hasta 24 escenas con una línea vacía o pide al agente que redacte el borrador. Revisa los textos, la voz de cada personaje o el modelo y el formato. La redacción nunca envía el lote a Google.
3. Para video en Flow, indica el tope acumulado del hilo en créditos. Puedes guardarlo también antes de pedir clips en el chat. El presupuesto de un modelo UGC corresponde a ese trabajo. Las reservas cuentan hasta que se aclare el cobro. Vids utiliza su propio cupo.
4. Genera una escena o el lote. Los resultados del panel quedan en `medios-sloth/<id del hilo>` dentro de la carpeta de trabajo. Puedes reproducir una toma, revisar su transcripción local, rehacer solo esa voz y unir las tomas compatibles en un WAV. El borrador queda en ese navegador hasta que lo limpies.
5. En **Actividad**, cancela un pedido en fila o abre **Ver navegador**. **Tomar control** espera al próximo paso seguro. Los contornos marcan los controles de exploración disponibles. **Continuar** devuelve el control y **Detener espera** deja de esperar en Sloth. Lo que Google ya recibió puede seguir y consumir créditos. Una pausa manual vence a los diez minutos.

## Acceso de los agentes

Los [15 proveedores](../shared/providers.ts) ya tienen rutas para recibir las herramientas locales de Sloth en un hilo normal. MCP es la forma que usa Sloth para darles esas herramientas. El código de registro no demuestra que todos los modelos sepan invocarlas.

| Agentes | Dónde reciben las herramientas |
| --- | --- |
| Claude, DeepSeek, OpenRouter, FreeLLMAPI, Ollama y Sloth Agents cuando está instalado | [Claude Code](../server/claude.ts) y [proveedores que lo usan](../server/otra-api.ts) |
| Codex y OpenCode | [Configuración de Codex](../server/codex.ts) y [registro por hilo de OpenCode](../server/opencode.ts) |
| Grok, Antigravity, Gemini y omp | [Sesión ACP](../server/acp.ts) con [las herramientas comunes](../server/instrucciones.ts) |
| Cursor, Muse Code y Pi | [Cursor](../server/cursor.ts), [Muse](../server/muse.ts) y [extensión de Pi](../server/pi.ts) con la misma lista común |

[El registro común](../server/herramientas-hilo.ts) entrega las herramientas locales con el identificador del hilo. [Medios](../server/medios.ts) también admite agentes que solo escriben texto. El servidor valida las escenas y el usuario elige cuándo generarlas. Al cambiar de agente, [el resumen](../server/sessions.ts) incluye los pedidos recientes y los archivos del hilo. El [chat UGC](../server/rutas-ugc.ts) permite escoger entre los agentes conectados.

En escritorio, web y celular conectado a la computadora, el navegador permanece en el equipo que ejecuta Sloth. El [modo local del teléfono](../movil/src/local/puro.ts) hoy prepara archivos. Para generar se conserva [Seguir en la computadora](../movil/src/local/seguir.ts). El modo local sin computadora necesitaría otro trabajo aparte.

## Qué controla Sloth

[La vista de la página](../server/actividad-medios.ts) muestra capturas bajo demanda del editor en uso. Señala botones por sus atributos visibles y vuelve a comprobarlos al pulsar. Los agentes no necesitan visión ni control del escritorio. Las capturas de seguimiento se procesan localmente. El panel no permite enviar pedidos desde la captura ni aceptar verificaciones.

Mantener el inicio de sesión en un navegador normal bajo control humano. [Google puede bloquear el acceso en navegadores integrados o automatizados](https://support.google.com/accounts/answer/7675428?hl=es-419). Evitar duplicar perfiles y abrir la misma cuenta desde dos procesos. No entregar al chat cookies, puertos de control, pantallas de acceso ni el contenido de otras pestañas. Capturar solo al abrir «Ver» o cuando cambie un paso con error. En Electron, mantener el [aislamiento del contenido remoto](https://www.electronjs.org/docs/latest/tutorial/security).

## Google Flow en la web

Revisión de la [web de Flow](https://flow.google.com/) y su ayuda pública el 19 de diciembre de 2026, sin iniciar sesión ni generar contenido.

**Antes de repetir un pedido, busca el resultado en el proyecto original.** [Actualiza Flow si falta la creación](https://support.google.com/flow/answer/16353333?hl=es-419). Si la tarjeta sigue pendiente o marca error, revisa las notificaciones de arriba a la derecha.

1. Elige **Imágenes** o **Videos** a la izquierda. La [búsqueda superior y los filtros](https://support.google.com/flow/answer/16935308?hl=es-419) encuentran coincidencias por contenido visual e instrucción, incluso dentro de colecciones. Activa **Configuración → Mostrar detalles del mosaico** para cotejar la instrucción y la miniatura. Si hay varias coincidencias, conviene pedir al usuario que elija.
2. Para [descargar un video](https://support.google.com/flow/answer/16935308?hl=es-419), pasa el cursor sobre la tarjeta y elige **Más → Descargar** y el tipo de archivo. La opción de 270p da un GIF. Para [descargar una imagen](https://support.google.com/flow/answer/16729550?hl=es-419), usa el mismo menú en la galería o el historial y elige la resolución. También puedes [descargar una colección o el proyecto completo](https://support.google.com/flow/answer/16935308?hl=es-419).

**Créditos.** Consulta el [costo vigente en Configuración del cuadro de instrucción y el saldo en el perfil](https://support.google.com/flow/answer/16526234?hl=es-419). Por ejemplo, un video de 8 s con Veo 3.1 Lite a 720p en prioridad normal cuesta 5 créditos con Ultra y 10 en los demás planes. [Generar y ampliar imágenes cuesta 0 créditos](https://support.google.com/flow/answer/16729550?hl=es-419), con cuotas diarias por modelo y plan. [Flow descuenta al iniciar y devuelve los créditos en un plazo de una hora si la generación falla o se activa un filtro de seguridad](https://support.google.com/flow/answer/16353333?hl=es-419).

**Automatización.** [Flow ajusta los límites de frecuencia y recomienda esperar unos minutos ante «Actividad inusual»](https://support.google.com/flow/answer/16353333?hl=es-419). Las [condiciones de Google](https://policies.google.com/terms?hl=es-419) prohíben eludir protecciones y acceder automáticamente a contenido en contra de instrucciones legibles por máquinas. Para Sloth, se recomienda pausar los envíos ante el aviso y evitar reintentos automáticos si el cargo sigue sin aclararse.

## Cómo se recupera un pedido

- [Flow](../server/flow/pagina.ts) comprueba el precio antes y después de adjuntar las referencias. Busca las que ya existen por una huella del archivo y del proyecto. [El presupuesto](../server/flow/presupuesto.ts) se reserva antes de pulsar Generar. Si la cuenta está en pausa, espera según el plazo de Google.
- [El registro local](../server/flow/registro.ts) conserva los datos de envío solo mientras un pedido del hilo siga en fila. Al reiniciar, Sloth comprueba los adjuntos y las cuentas antes de retomar la fila reciente. El estudio de Imágenes y UGC tienen sus propios recorridos.
- [Recuperar archivo](../server/flow/recuperar.ts) abre el proyecto original. Una descarga interrumpida en las últimas 24 horas con tarjeta identificada puede retomarse sola. Con varias candidatas, elige la miniatura correcta en Medios. Si falta una identificación fiable, revisa el proyecto en la ventana de Flow. El agente puede solicitar la recuperación con `estado_flow` y `recuperar: true`.
- Si un video pudo cobrarse, se bloquea otro envío idéntico en el hilo aunque cambie la ruta. **Autorizar otro envío** permite volver a pedirlo una vez durante cinco minutos. No envía el pedido por sí solo ni libera la reserva anterior. FFmpeg y FFprobe comprueban el video local cuando están disponibles.
- Vids reintenta descargar el archivo del reproductor mientras la pestaña sigue abierta. Cerrar la pestaña puede descartar una creación sin insertar. Meta comparte la vista y la pausa durante la ejecución. Su historial de pedidos permanece en memoria.

## Google AI Studio y la voz

Google describe un [editor de audio con dos hablantes, diseño de voz y dirección por línea](https://blog.google/innovation-and-ai/models-and-research/gemini-models/gemini-3-8-text-to-speech/). En Sloth, [abrirDialogo y ponerVoz](../server/voz/index.ts#L247) usan el primer bloque y el primer hablante. Se verifica el nombre, se rellena el texto, se pulsa Run y [se espera el final del audio](../server/voz/index.ts#L404). La [descarga](../server/voz/index.ts#L729) ya contempla tanto Electron como el navegador del sistema y comprueba que el WAV esté entero.

[La cola de voz](../server/voz/registro.ts) conserva los pedidos de AI Studio en disco y valida el WAV antes de reutilizarlo. Las voces ya enviadas que se interrumpen sin dejar un archivo se marcan para revisión. En el editor, Sloth espera a que termine la generación y puede reconocer un reproductor nuevo con el audio completo si cambia la página. El diálogo del panel usa una toma por intervención y conserva las pistas separadas. La transcripción puede equivocarse con nombres, cifras o entonación. Escucha las tomas antes de exportarlas.

**Privacidad y disponibilidad.** Las [condiciones de AI Studio](https://aistudio.google.com/docs/terms) especifican uso profesional o empresarial para desarrolladores, restricciones de edad y región y tratamientos de datos distintos según cuenta y servicio. En el régimen gratuito Google advierte que no se envíen datos personales, sensibles o confidenciales. Revisar la aplicabilidad antes de distribuir la función a consumidores. Ni la interfaz visible ni Computer Use garantizan autorización para automatizarla o disponibilidad continua.

## Verificación

[Pruebas del servidor](../server/medios.test.ts), [reinicios y cobros](../server/flow-registro.test.ts) y [panel en Chromium](../web/src/medios.test.ts). Se recorre el catálogo de proveedores con servicios simulados. Las pruebas automáticas no usan cuentas ni gastan créditos.

En Windows se comprobó con cuentas reales la generación de voz, imágenes y un clip de ocho segundos de Veo 3.1 Lite. Se recuperaron dos imágenes eligiendo sus miniaturas. La ventana instalada de Sloth 0.5.13 cargó el panel nuevo en modo de prueba aislado y leyó el WAV, el JPEG y el MP4. La versión distribuida sigue sin incluir el panel. Queda por probar con cada agente en vivo y en Mac y Linux.

En la galería de Flow, una vista previa borrosa puede tener dimensiones válidas antes de que exista la imagen final. Además, durante la generación pueden aparecer tarjetas antiguas más abajo. Espera la miniatura definitiva y compara el inicio de la lista con lo que había antes del envío. Al reabrir el proyecto, la posición por sí sola nunca identifica el resultado.
