# Mapa de Sloth

Cada módulo explica lo suyo en su comentario de cabecera, y los campos de una card están en `Card`
(`shared/tipos/sesiones.ts`; `shared/types.ts` reexporta todo `shared/tipos/`, por dominio). Este es el mapa:

- `server/index.ts`: un solo servidor Node (en `$PORT`; 4848 en la app instalada) con la API en `/api/*`, el WebSocket en `/ws` y Vite como
  middleware para la interfaz. Las rutas van por dominio: `rutas-sesiones.ts` (hilos, lotes, adjuntos), `rutas-cards.ts`
  (series, marcas, afinar, cambios, borrar), `rutas-agentes.ts` (cuentas, llaves, límites, requisitos) y el `index.ts`
  de cada carpeta (`redes/`, `flow/`, `voz/`…).
- `server/claude.ts`: Claude con `@anthropic-ai/claude-agent-sdk`, en streaming; la sesión sigue viva entre turnos y
  carga las skills y el CLAUDE.md del usuario. Lo traduce todo a `AgentEvent`, lo único que conoce la interfaz; otro
  proveedor sería otro adaptador que cumpla `AgentRun` (`server/agent.ts`).
- `server/codex.ts`: adaptador de Codex; usa `server/codex-rpc.ts` y traduce sus mensajes al mismo `AgentEvent`. Su
  costo es a precio de la API, con la tabla que `server/precios.ts` baja de LiteLLM con cada versión de Codex. La imagen
  que ChatGPT dibuja en un chat se copia a `imagenes-chatgpt/` de la carpeta del hilo y sale en el chat (`traerImagen`).
- `server/opencode.ts`: adaptador de OpenCode 2, la versión gratis (con la cuenta de OpenCode de cada quien, que se crea
  gratis y se conecta en `server/cuenta-opencode.ts`; primero sus modelos gratis de Zen y luego los de pago), hecho
  como el de T3 Code: un solo `opencode serve` para todos los hilos, con sus datos en `data/opencode`; cada hilo es una
  sesión en su carpeta, con las instrucciones de Sloth y su navegador (un MCP que solo él puede usar). Se prueba con un
  turno grabado (`opencode.grabacion.json`). Cada `conexion` se devuelve con `soltarConexion`: un minuto sin hilos ni
  consultas cierra el servidor, y un inicio de sesión lo conserva hasta autorizarse, cancelarse o vencer. ADR 0009 y 0010.
- `server/agentes.ts`: el programa de cada agente no viene en el instalador: se baja al elegirlo (bienvenida, Opciones o
  el primer mensaje de un hilo suyo, `conAgente`) a `%APPDATA%\sloth\piezas\agentes`. En el repo, Claude Code, Codex y
  OpenCode ya están en node_modules. Un proveedor nuevo es una entrada más en `AGENTES` y en `PROVEEDORES`
  (`shared/providers.ts`). «Actualizar los agentes», arriba a la derecha del hilo nuevo (`AvisoAgentes`), baja la versión
  más nueva de npm de Claude Code, Codex y OpenCode a `<agente>/versiones/<versión>` (`AL_DIA`); se usa siempre la más
  nueva, la de la app o la bajada.
- Los demás agentes, como en T3 Code (ADR 0012), cada uno con su cuenta y su catálogo en `server/proveedores.ts` y su fila
  en Opciones (`CuentaAgente`): DeepSeek es Claude Code con la API de DeepSeek (`server/deepseek.ts`), y lo mismo
  OpenRouter (`openrouter.ts`, su catálogo filtrado y con buscador), FreeLLMAPI (`freellmapi.ts`, el programa gratis que
  cada quien instala; Sloth lo busca en esta computadora) y Ollama (`ollama.ts`, los modelos que cada quien corre en su
  computadora o en la nube de Ollama; sin llave, y antes de cada mensaje comprueba que el modelo se cargó con contexto
  para un hilo, ADR 0029): los cuatro, en `server/otra-api.ts` (ADR 0021); Grok,
  Antigravity, Gemini CLI y omp hablan ACP (`server/acp.ts`, `grok.ts`, `antigravity.ts`, `gemini.ts`, `omp.ts`; Antigravity, con las cuentas de Google que conectes y un proceso por cuenta para todos sus hilos: al acabarse la cuota de una, el hilo sigue con la siguiente; la cuota es la del plan de Google de cada cuenta, gratis o Google AI Pro/Ultra, que Antigravity dice al iniciar sesión y sale en Opciones; Gemini, con llave de API, ADR 0013; omp, con lo que se conecte en su `~/.omp`, y si ya hay un omp instalado se usa ese, sin bajar el de GitHub); Cursor corre su SDK en un puente aparte
  (`cursor.ts`, `cursor-puente.mjs`); Muse Code, su MSP (`muse.ts`); Pi, su RPC con una extensión que le pasa los MCP de
  Sloth (`pi.ts`). Lo que comparten (las instrucciones, la skill por su ruta, los MCP del hilo) está en
  `server/instrucciones.ts`; el JSON-RPC por líneas, en `server/rpc-lineas.ts`.
- Lo privado (`privado/`, fuera de este repo: lo tienen los socios, su `LEEME.md`): el plan de pago del proveedor
  `sloth` (modelos `sloth:<marca>/<modelo>`, modo «Premium»). Aquí solo están los ganchos, que lo cargan si la carpeta
  está: `server/extras.ts`, `web/src/extras.ts` (`EXTRAS`) y `licencias/src/extras.ts`. Sin ella todo va igual, sin ese
  plan; con ella entra en las pruebas, la compilación y el Worker. El cobro se despliega desde una copia que la tenga.
- «Sobre ti» (`server/sobre-ti.ts`, `web/src/SobreTi.tsx`): lo que cada quien cuenta de sí en la bienvenida o en
  Opciones, en `data/sobre-ti.json`. Va con las instrucciones de Sloth a todos los agentes (`conSobreTi`: el `append`
  de Claude, las `developerInstructions` de Codex e `instrucciones()` de los demás), leído al empezar cada hilo.
- Sloth en la web (`server/web.ts`, `web/src/web.ts`, `web/src/SlothWeb.tsx`, ADR 0025): la misma interfaz desde el
  navegador de otro dispositivo, por un túnel rápido de Cloudflare (cloudflared se baja al encenderla). El cobro
  (`licencias/src/web.ts`) solo dice dónde está el túnel de cada computadora; la entrada es `web.sloth.vancci.org`, que
  crea en cada navegador una llave que no se puede sacar y firma un reto del túnel. Entra solo un dispositivo conectado
  desde Opciones; `confianza` decide qué se atiende por el túnel. Lo que en la web no
  aplica (abrir en el Explorador, `127.0.0.1`) usa `abrirRuta` y `enLaWeb`; lo grande sube por trozos (`subir`). El
  navegador del hilo se ve en capturas y se usa a distancia (`server/navegador-remoto.ts`, `web/src/NavegadorWeb.tsx`,
  `remoto` en `electron/navegador.ts`). Las cuentas se conectan desde la web con `server/ventanas-remotas.ts`
  (terminales sin ventana, los Edge de Google a distancia, la vuelta a `localhost`) y `web/src/VentanasRemotas.tsx`. Para
  probarla con el cobro local: `SLOTH_COBRO_WEB`.
- Sloth en la nube (`.devcontainer/`, `server/nube.ts`, ADR 0026): sin computadora, la Sloth de Linux corre en un
  Codespace de GitHub de cada quien, con su ventana en una pantalla virtual. `sloth-nube.sh` la baja, guarda lo tuyo en
  `/workspaces/.sloth-nube` y la vigila; se entra por la dirección privada del puerto 4848 (`SLOTH_NUBE`), que el
  servidor atiende como a su ventana. La interfaz va como desde la web (`enLaNube`): todo se baja al dispositivo y
  «Actualizar» va por `/api/ventana/…`. La entrada (`licencias/src/web.ts`) ofrece «Abrir Sloth en la nube».
- `server/sessions.ts`: cada hilo es `data/sessions/<id>.json` (qué es) y `<id>.jsonl` (lo que pasó). «Eliminar» quita
  solo el chat o, con «Eliminar también», sus imágenes y las carpetas de video que Sloth le creó (`carpetasGeneradas`,
  `server/borrar-hilo.ts`): lo que comparte con otro hilo se queda, y un video en la cola de Redes o YouTube no se borra;
  lo que estaba en uso se anota en `data/por-borrar.json` y se borra al arrancar o en el siguiente borrado. Retoma la sesión
  del proveedor tras reiniciar, reparte los lotes según la máquina y cierra el proceso de un video del lote al acabar.
  Si para por el límite del plan de Claude o ChatGPT y vuelve en menos de seis horas, sigue sola a esa hora (`sigueA`,
  `esperarLimite`), con el aviso y «No seguir» en el hilo.
  Un chat de Claude, DeepSeek, Codex u OpenCode con su sesión guardada suelta el proceso a la media hora; los demás
  agentes lo conservan hasta comprobar que retoman. `npm run hilo -- <id>` (`scripts/hilo.mjs`) resume un hilo desde esos archivos.
  Una sesión de Antigravity que se desborda o se calla no se recupera, ni retomándola: el turno acaba con `relevo` y el hilo
  sigue en otra, con el resumen que Sloth saca de su historial (`relevar`, `server/relevo.ts`). `/compact` hace lo mismo.
  También releva la sesión de Claude o el hilo de Codex que ya no existe al retomarlo. Claude y Codex cortan solos una
  petición sin respuesta o un reintento del que no vuelven, y su «Detener» tiene tope (`server/silencio.ts`, que no
  cuenta el rato con la computadora suspendida).
  Elegir un modelo de otro agente en un hilo (`setModel`) lo pasa a ese agente con el mismo resumen, la skill y la ruta
  del historial, como el traspaso de T3 Code (`vieneDe`); el aviso de un límite de uso lo ofrece con «Seguir con…»; el de Claude dice además cuánto queda y deja entrar con otra cuenta (`LimiteClaude.tsx`).
- Lo que aguanta la máquina (ADR 0032): el aviso antes de pasar de dos videos a la vez (`shared/limites.ts`,
  `web/src/AvisoVideos.tsx`), el tope de subagentes de Claude (`server/tope-agentes.ts`), el de navegadores (`turnoNavegador` en `video-base/scripts/chrome.mjs`),
  Whisper cargado mientras trabaja un video o se usa el Audio Studio (`server/voz-viva.ts`) y la fila de la GPU, con la voz primero (`sloth.py`).
  El aviso de sobrecarga (`server/carga.ts`, `avisoDeCarga` en `shared/limites.ts`) suma lo que trabaja en todas las
  secciones (hilos de video, de modelos 3D y chats, imágenes del estudio, modelos UGC, audios transcribiéndose,
  importaciones 3D, subtítulos, Ideas) y mira la memoria libre y el procesador. Avisa, no frena: antes de lanzar algo
  desde la interfaz (`pideConfirmar` y `LANZAN` en `index.ts`; la interfaz manda `x-sloth-avisa` y, al aceptar,
  `x-sloth-seguir`; los scripts y MCP no, y nunca se frenan) y, si ya se pasó, con el aviso de abajo a la derecha
  (`AvisoVideos.tsx`, por el push `carga`). Una sección nueva que cargue la máquina es una fila más en `vigiaDeCarga`
  y, si se lanza desde la interfaz, su ruta en `LANZAN`. `GET /api/carga` dice cómo va.
- `cards.json`: las cards. `skill` es la carpeta en `SKILLS` (`server/skills.ts`): en la app que se vende,
  `~/.claude/skills`, enlazada también en `~/.codex/skills` y `~/.agents/skills` (`enlazarSkillsCodex`), para que Claude y
  Codex lean los mismos archivos; en el repo, `skills/` (su Claude usa su propia configuración, `data/claude`, y no toca la
  de la Sloth instalada). Los scripts de las skills la reciben en `SLOTH_SKILLS`. `cwd`, donde trabaja (`{app}` es la
  carpeta de Sloth; sin él, `<trabajo>/<id>`, de `carpetaTrabajo` en `server/trabajo.ts`: fuera del repo en desarrollo). `etapas` es el avance, leído de los archivos del hilo (`server/etapas.ts`) con los
  globs `listo`. Los videos terminados son los de la etapa «Video» (los `_*` son a medias); `server/reglas-repo.test.ts`
  comprueba que ningún glob cuente un borrador. Los estilos que cada quien hace con la card «Nuevo estilo» (skill
  `crear-estilo`) van en `data/tus-cards.json` y `skills/<id>`, que ninguna actualización toca. Si su card se pierde
  (un agente la puso en `cards.json`, que cada versión reemplaza, o no llegó a escribirla), la venta la devuelve al
  arrancar y al acabar cada turno de «Nuevo estilo», desde su hilo o rehecha con su SKILL.md
  (`server/estilos-perdidos.ts`). Son las únicas que la
  venta deja borrar (`tuya`); la skill sale a `data/skills-tuyas` (`guardarSkillTuya`), menos la de uno de la tienda, que
  se borra (`borrarSkill`). «Compartir» (en su card, junto a
  su nombre o en Comunidad → Estilos) abre `CompartirEstilo` (`web/src/Estilos.tsx`): una pantalla ya llena que lo
  empaqueta en un `.sloth-estilo` (`server/estilos.ts`, ADR 0017) y lo publica en Estilos, donde sale al aprobarse, o lo
  guarda como archivo; «Importar» o «Instalar» lo pone entre los tuyos, con su `origen`. Todo estilo de la comunidad
  lleva lo mismo (`shared/guia.ts`): su guía (con qué de Sloth lo hace y con qué agentes funciona, de listas fijas), un
  video entero y su prueba (agente, costo y tiempo, sacados del hilo donde se hizo: `server/prueba-estilo.ts`); sin eso
  el cobro no lo publica, y al que ya estaba su autor lo ve en rojo, con lo que le falta (`incompleto`,
  `marcarIncompletos`), hasta completarlo. La vara de todo estilo es
  `skills/video-base/ESTILO.md`, 30 requisitos; los que Sloth comprueba solo están en `server/estilos-requisitos.ts`
  (un test los empareja y pasa por ella los estilos de Sloth). Antes de mandarlo le dice a su autor los que no cumple, y
  el que ya compartió pone al día su misma publicación (`data/estilos-compartidos.json`). En la computadora del creador,
  su Claude lee cada estilo que llega, sin instalarlo y sin poder más que leer (`soloLeer`), y la revisión se cierra
  sola (`server/estilos-revision.ts`, ADR 0022): se aprueba el que no falla en lo que frena (ADR 0023: lo demás son
  sugerencias, y los acentos rotos y lo que su prueba demuestra los arregla Sloth, `shared/acentos.ts`) y no añade nada
  de riesgo, a su autor se le contesta en su publicación lo que le falta, y el hilo queda como «Aprobado», «Le falta», «Decide tú» (añade algo
  que tiene que ver una persona) o «No lo aprobaría»; «Revisar», en la publicación, abre ese hilo. La app de su autor lee
  esa respuesta (`faltaDeRespuesta` en `shared/revision.ts`, `GET /api/comunidad/estilo/revisados`) y se lo dice donde lo
  ve (`web/src/EstiloRevisado.tsx`): un aviso a media pantalla, una fila en el menú y en la campana de arriba y, en la
  ficha de su estilo, la lista de lo que le falta, hasta que lo vuelve a compartir o se aprueba. El creador también lo
  pre-aprueba (ADR 0024): «Pre-aprobar» lo instala como card suya con un borrador para su agente (la prueba y los
  arreglos), y su «Compartir» lo sube a la publicación del autor como «Pre-aprobado por Sloth» (`aprobada = 2`), que ya
  ve toda la comunidad; su autor lo deja así o manda otro. Mientras se revisa el paquete nuevo de uno que ya estaba a la
  vista, la comunidad sigue viendo el de antes (`publica`, `aLaVista`). Todo estilo
  compartido lleva su guía de uso, una plantilla igual para todos (`shared/guia.ts`, `web/src/Guia.tsx`): qué le das, qué
  te entrega, un ejemplo y qué necesita. El Worker no lo publica sin ella y queda en la card de quien lo instala (`guia`).
- Tu Sloth en otra computadora (`server/respaldo.ts`, `web/src/Respaldo.tsx`, ADR 0020): con su clave, cada Sloth guarda
  sola en el cobro (`licencias/src/respaldo.ts`, R2 y D1) una copia de sus estilos enteros, sus chats, «Sobre ti» y sus
  marcas; los videos y las cuentas conectadas no. Al escribir esa clave en otra computadora, o al abrir una que ya la
  tenía y a la que le faltan estilos, `TraerSloth` ofrece traerla, sin pisar lo que ya hay; un chat traído sigue con un
  resumen (`Sessions.traer`). En Opciones se apaga la copia y se trae la de las otras. Los topes que la mantienen gratis
  están en la cabecera del módulo del cobro.
- Lo que el estudio ve en vivo: `server/claude.ts` saca los borradores de lo que escribe el agente (Write y los heredocs
  de Bash), el WebSocket los lleva a `web/src/App.tsx` y `Etapas.tsx` los dibuja.
- El estudio de video (`web/src/Estudio.tsx`): toda card cuyas etapas tengan `fase` se ve igual, con las cinco fases
  arriba, la elegida al centro, la línea de tiempo abajo y el chat a la derecha. En la fase Video (`Editor.tsx`), el motor
  en vivo (`server/motor.ts`, ADR 0005) reproduce sin renderizar cualquier proyecto de Remotion y se rehace solo con cada
  cambio; un clic en el cuadro, una escena o un tramo va al chat como referencia (`Referencia.tsx`). Cada fase y el
  formato al crear un video llevan su ayuda con un ejemplo (`AyudaVideo.tsx`).
  Los motores y los vigilantes de carpetas se liberan tras cinco minutos sin uso; los hilos a la vista conservan ambos, y
  los que trabajan, sus vigilantes. Las ondas de audio se calculan de una en una y se guardan en bytes, 32 archivos como máximo.
- El motor de los estilos (`skills/video-base/MOTOR.md`): el agente escribe `momentos.json` (qué se ve en cada
  palabra) y el `hacer.py` del estilo hace lo demás; lo que comparten está en `video-base/scripts/momentos.py` y
  `render.cjs`. Un momento con `stock` trae una foto o un clip de Pexels o Pixabay (`video-base/scripts/stock.py`, con
  las llaves gratis de Opciones → Voz e imágenes → Fotos y videos de stock, `guardarPexels` y `guardarPixabay` en
  `server/opciones.ts`); sin llave, el estilo sigue igual. El Documental (`skills/video-documental`) lo sigue desde la 2.0: `components/director.py` arma la edición
  con los dispositivos medidos, `scripts/material.py` baja y trata lo que pide cada momento y `buscar.py` lo busca. Low-Poly
  (`skills/video-low-poly`) también: su director (`kit/low-poly.js`) arma un mundo de three.js desde `revision/plan.json`
  con los kits de render y de sonido de su referencia (`kit/stage.js`, `kit/sound.js`, sin tocar), y `scripts/render.mjs` lo
  dibuja cuadro por cuadro en Chrome con la tarjeta. Anime (`skills/video-anime`) también: `scripts/material.py` genera en
  Flow (o con ChatGPT) la hoja de cada personaje, los fondos y un cuadro por momento con ellos de referencia, y su
  director (`kit/anime.js`, canvas 2D) les pone cámara, efectos y subtítulos. El tutorial de una página web
  (`skills/tutorial-web`) también: `scripts/captura.mjs` abre la dirección en un Chrome limpio (`chrome.mjs`, sin las
  cuentas del usuario), hace cada paso (clic, escribir con datos de ejemplo, bajar, señalar) y guarda las capturas con la
  caja de lo que se toca; no manda un formulario con datos de cuenta ni escribe en uno de pago. Su director
  (`kit/tutorial.js`, canvas 2D) dibuja la ventana, la cámara que se acerca, el cursor, el recuadro o el subrayado y los
  rótulos. El estilo libre (`skills/estilo-libre`) mezcla escenas de varios estilos en un video: cada momento dice su
  `estilo`, y cada estilo con `tramo.json` dibuja la suya con su `hacer.py --tramo` (MOTOR.md, «Un tramo de una
  mezcla»); la mezcla pone una voz, una música, las transiciones y la portada. Cúbico (`skills/video-cubico`) también:
  un mundo de bloques en three.js dentro de Remotion (`plantilla/src/mundo`), con los `node_modules` del explicativo, y
  trae de la biblioteca los modelos que pide cada momento, también los de Blockbench con sus animaciones.
- Clips de un video largo (`skills/clips-video-largo`): sin Remotion. `nuevo.py` baja o toma el video y lo transcribe
  palabra por palabra una sola vez; el agente elige los momentos en `momentos.json`, y `clips.py` corta cada uno con
  FFmpeg, encuadra el vertical en la cara más grande (OpenCV), graba los subtítulos (`.ass`, como los de la Entrega) y
  pone la portada.
- La carpeta del video: un hilo de video nace con su carpeta nombrada por Sloth, y el mensaje lleva la línea
  `Carpeta: <nombre>`, que leen las skills. Con `lote`, varios enlaces pueden ser un video cada uno
  (`lote-MMDD-HHMM-NN`, ver `skills/video-base/LOTE.md`). Cambiar la carpeta desde el estudio usa una que ya existe.
  Todo estilo de video hace vertical y horizontal: el compositor manda la línea `Formato:` (`skills/video-base/FORMATO.md`).
  La marca del canal (tono, nicho, cierre) vive en la carpeta de trabajo de la card: `marca.json`, la de siempre, y una
  más por canal en `marcas/<nombre>.json`, con el mismo formato. Con dos o más, el compositor deja elegir en «Marca»
  (`marcasDe` en `server/skills.ts`) y manda la línea `Marca: <nombre>`; la leen `marca.py` del explicativo y `nuevo.py`
  de El Diff. Nada recuerda la última: sin elegir, va la de siempre.
- El Diff (`skills/video-el-diff`) se hace con el motor común (`skills/video-base/MOTOR.md`): el agente escribe
  `momentos.json` y `scripts/hacer.py` hace lo demás; `scripts/director.py` arma las escenas (`guion.json`) para su
  plantilla. Su vara son diez Code Report (`REFERENCIAS.md`).
- `modelos` (`web/src/Modelos.tsx`): en «Optimizado», el modelo y el esfuerzo medidos para el hilo. Una card sin medir
  usa lo último que eligió el usuario a mano. En «Avanzado» se eligen; junto a cada modelo medido sale lo que cuesta y
  tarda un minuto de video (`porMinuto` de la card: al medir otro modelo, se añade ahí). Los subagentes van siempre en el modelo y el
  esfuerzo del hilo: en Claude, Sloth los manda en la línea `Subagentes: todos = <alias> <esfuerzo>.` (las `tareas`
  medidas de la card ya no se usan). La excepción es el `guionista` del explicativo (`server/claude.ts`), que va en Opus.
- La galería: al elegir un estilo, sus videos terminados ocupan el sitio de las cards (`videosApi` en `etapas.ts`);
  «Mis videos» (`MisVideos.tsx`) los junta todos, con buscador, filtros, teclado y acciones con varios. Cada card enseña de
  fondo el más nuevo (`server/previas.ts`).
- `server/redes/` y `web/src/Redes.tsx`: los verticales terminados se programan al ritmo que eliges en «Mis videos» (`web/src/Ritmos.tsx`, las cuentas en `shared/ritmo.ts`; YouTube lleva el suyo).
  TikTok va por su página (ADR 0002), en la página `redes` del navegador integrado, con su propio perfil (sin la ventana
  de Sloth, en un Edge con `data/redes/perfil`);
  Instagram, por la nube (`nube/`, un Worker de Cloudflare con R2 y un cron, ADR 0003), que publica con la computadora
  apagada. TikTok e Instagram dejan varias cuentas, cada una con su sesión y su calendario (`server/redes/cuentas.ts`). La nube se despliega con `npm run nube -- deploy`, no con «Reiniciar backend». Cuando todo un video quedó
  programado, se borra lo regenerable de su carpeta (`out/partes`, `_bundle_rev`). Para mirar o mover la cola:
  `docs/agents/redes.md`.
- YouTube, los largos (`server/youtube.ts`, `web/src/Youtube*.tsx`, ADR 0033): aparte de los verticales, con su ritmo
  y su calendario. El canal se conecta con la app de Google de Sloth (quien apoya; el cobro canjea el permiso,
  `licencias/src/youtube.ts`) o con la propia; la subida es reanudable (`youtube-subida.ts`) y la miniatura y la fecha
  van después (`youtube-publicacion.ts`). «Recomendar título» y «Recomendar miniatura» proponen con un agente el título,
  la descripción con capítulos y la miniatura (`youtube-recomendar.ts`, con Ideas y referencias). La verificación de Google: `docs/agents/verificacion-youtube.md`.
- El piloto (`server/piloto.ts`, `shared/piloto.ts`, `web/src/Piloto.tsx`, Redes → Piloto; idea de tazkore, #36): videos
  verticales de una marca con su brief (`data/piloto/piloto.json`), un hilo por video (`crearLote`). Dos modos aparte:
  el manual los hace al pulsar y quedan por revisar (se programan en Publicaciones, como cualquiera); el automático,
  apagado por defecto y encendido solo tras aceptar que gasta y publica solo (`acepto`), pide cada 10 minutos los del
  día, hasta su tope y en las horas que quedan del ritmo de redes, y al terminar los mete a la cola
  (`programarVideo`, el siguiente hueco). Encendido, la barra lateral lo dice (`AvisoPiloto`).
- [Medios en cualquier hilo](../automatizacion-google.md) (`web/src/Medios.tsx`, `server/medios.ts`): escenas por texto,
  diálogos, presupuesto y recuperación. `server/herramientas-hilo.ts` registra las herramientas por agente y
  `server/actividad-medios.ts` entrega al usuario el control limitado de la página activa de Flow, AI Studio, Vids o Meta.
- `server/voz/` y `web/src/Voz.tsx`: la voz de los videos con Google AI Studio (Gemini 3.8 Flash TTS), en la cuenta de
  Google de cada quien (Opciones → Voz). La genera el servidor en la página `voz` del navegador integrado, con su propio
  perfil; los agentes la piden con el MCP `voz` (`mcp.mjs`), y el menú «Voz» del compositor manda la línea `Voz:` que
  siguen las skills (`skills/video-base/VOZ.md`). ADR 0011. Fish Audio y ElevenLabs van por su API con la llave de cada
  quien (`server/voz/apis.ts`, voces `fish:<id>` y `elevenlabs:<id>`), también clonando la voz del usuario. Voices
  Cloning, el proveedor de Sloth (voces `vc:<id>`, `server/voz/voices-cloning.ts`, ADR 0018), va por el cobro
  (`licencias/src/voz.ts`), que guarda la llave del socio y los créditos de cada quien; su catálogo sale en el menú «Voz» con el pase del cobro. El menú
  «Voz» es `web/src/ElegirVoz.tsx`: buscar en español, oír la muestra (`server/voz/muestras.ts` la guarda) o tu frase
  (`/api/voz/probar`) y clonar grabando ahí. En los estilos con `musica` en su card (el explicativo), su pie enciende la
  música de fondo: la línea `Música: de fondo` (`lineaMusica`), que pone `skills/video-base/scripts/musica.py`.
  Tu voz clonada gratis en tu computadora (`server/voz/local.ts`, voces `local:<id>`, ADR 0038): Chatterbox, opcional,
  se baja en Opciones → Voz e imágenes → Clonar tu voz gratis (en la fila de `requisitos.ts`, a `%APPDATA%\sloth\piezas\voz-local`)
  y genera con `python/procesos/voz_local.py`; sin instalar o si falla, sale con su `respaldo` y el trabajo lo avisa.
- Administrador (`web/src/Admin.tsx`, `/api/admin*`): solo en la computadora del creador, la que tiene su `admin.txt` (o `publicar.txt`).
  Saldo, usuarios, consumo y registro de Voices Cloning; dar, quitar y suspender, con deshacer. Se arma oculto con lo
  último leído (`data/voz/admin.json`, `/api/admin/voz/guardado`) y lee lo nuevo al entrar; la ficha de cada quien,
  de `admin-fichas.json`; solo se deshace lo cambiado aquí (`admin-cambios.json`). «Dictado» (`DictadoAdmin.tsx`) dice
  cuánto se usa Deepgram (`docs/DEEPGRAM-SERVICIO.md`). Pestañas en
  `#/admin/<pestaña>`, buscador con «/» y la ficha de cada quien con el teclado. Sus textos: `web/src/admin-formato.ts`.
  Nube (`server/nube-costos.ts`, `web/src/NubeAdmin.tsx`): lo usado de Cloudflare frente a sus topes, lo que cuesta el
  mes y al cierre, y qué ocupa R2 por tipo (`/comunidad/almacen`, `licencias/src/almacen.ts`). Lee la analítica de
  Cloudflare con un token de solo lectura que se pega ahí y se guarda en `%APPDATA%\sloth\licencias\cloudflare.json`.
- `server/flow/` y `web/src/Flow.tsx`: imágenes (Nano Banana) y videos (Veo) de Google Flow, con la cuenta de la voz (en
  su Edge y su turno, `voz().google`) y las que se agregan en Opciones (`cuentas.ts`, cada una en su Edge), hasta dos a la
  vez y con ritmo. El estudio de Imágenes atiende en dos carriles (`procesarCarril`): lo de Flow, y ChatGPT y quitar
  fondo, que no esperan a Flow. `elegirCuenta`, el ritmo y los descansos están en `shared/flow.ts`. `pagina.ts` maneja la página, por sus iconos: texto,
  referencias («Ingredientes») o fotogramas. Los agentes piden con el MCP `flow` (`mcp.mjs`, `skills/video-base/FLOW.md`); los
  mismos personajes en todas las escenas, con sus hojas de referencia (`skills/video-base/PERSONAJES.md`, `personajes.py`).
  Lee el costo antes de generar y no pasa del tope. «Ayudar a mejorar Flow» se apaga para todos y se cambia en Opciones →
  Google Flow. El menú «Imágenes» del compositor manda la línea `Imágenes:` (ChatGPT o un modelo de Flow). ADR 0014, 0015 y 0016.
  Google Vids es un modelo más de video (`vids.ts`, «Google Vids · Omni»): misma fila y cuentas, su propio cupo y descanso
  (`descansosVids`). ADR 0027. Cada pedido queda con su fase y su cargo en `data/flow/trabajos.json` (`registro.ts`): lo
  que pudo cobrarse sin MP4 (`incierto`) requiere autorización en Medios si viene de un hilo. `/api/flow/diagnostico` revisa las cuentas
  sin generar. ADR 0035. Si ninguna cuenta puede porque Google las pausó («actividad inusual», motivo `frenada`), el
  error lleva la hora en `TrabajoFlow.vuelve`: Modelos UGC la espera y lo manda solo (ADR 0036). Los clips se bajan en
  720p o en 1080p (Opciones → Google Flow, `CALIDADES_CLIP`): `bajarClip` elige la calidad en el menú de descarga y, si
  la cuenta no la tiene, baja la de 720p y lo dice en `TrabajoFlow.nota`; `ladoCortoDeMp4` mide la que bajó.
- La vigía de Google (`server/vigia.ts`, `shared/vigia.ts`, ADR 0037): lo que falla en Flow o AI Studio porque Google
  cambió su página, el canario de cada 3 h, las Sloth de los clientes (`licencias/src/vigia.ts`), la comunidad y los
  grupos de WhatsApp (`server/vigia-whatsapp.ts`) abren en la computadora del creador un hilo de T3 Code que lo arregla
  (`t3 thread start`). La auto-curación (`server/curar.ts`, `hallar`) busca de otra forma lo que ya no está y, en lo que
  no gasta, le pregunta a Haiku. Se ve en Opciones → Voz e imágenes → Vigía de Google. Los hilos de arreglo leen
  `docs/agents/vigia.md`. Los grupos de WhatsApp, además, quedan guardados en `data/whatsapp/mensajes/` para los hilos
  (`/api/vigia/whatsapp/mensajes`, `docs/agents/whatsapp.md`).
- `server/meta/` y `web/src/Meta.tsx`: imágenes y videos de 10 s de Meta Muse (muse.ai), con las cuentas de Meta que se
  agregan en Opciones → Meta Muse, cada una en su Edge (`edgeDe` de `flow/cuentas.ts`). El reparto (a la de menos uso de
  la semana) está en `shared/meta.ts`. `pagina.ts` le pide en un chat nuevo y saca el archivo de la página; lee el uso
  de la semana antes y después. Los agentes piden con el MCP `meta`
  (`mcp.mjs`, `skills/video-base/FLOW.md`). Con alguna cuenta de Meta, el menú «Clips» ofrece Meta Muse (`CLIPS_META`
  en `shared/flow.ts`). ADR 0028.
- Imágenes (`web/src/EstudioImagenes.tsx`, `EditorImagen.tsx`, `/api/flow/estudio` en `server/flow/index.ts`): pedir una
  imagen sin chat, con un estilo (`shared/estilos-imagen.ts`), un modelo de Flow (la misma fila y cuentas), ChatGPT
  (`server/imagen-codex.ts`) o «Quitar fondo» en tu computadora (`server/flow/recorte.ts`, `video-base/scripts/recorte.py`).
  El editor marca zonas a mano alzada (cambiar, quitar, conservar; `LienzoZonas.tsx`) y trae ajustes de un clic
  (`AJUSTES_EDICION_IMAGEN`, cada uno con su ejemplo en `EjemploEdicionImagen.tsx`); «Subir imagen» mete una tuya a la
  galería para editarla (`/api/flow/estudio/subir`). Con «Prompt» y un modelo, `redactar` escribe el pedido
  y queda un chat de solo lectura de la imagen (`server/flow/hilo-imagen.ts`, `SessionMeta.imagenEstudio`). En `data/imagenes`.
  Cada edición parte de la versión anterior y el modelo redibuja toda la imagen, así que el fondo se iba gastando: toda
  edición lleva `REGLAS_EDICION_IMAGEN` (no tocar color, nitidez ni encuadre de lo demás) y, con zonas marcadas,
  `planDeFusion` (`shared/estilos-imagen.ts`) decide qué se toma de la editada; `server/flow/fundir.ts` la funde sobre
  el original con `video-base/scripts/fundir.py` (Pillow). Si no puede (sin Python, otra proporción), queda la editada.
- Magnific (`server/magnific.ts`, `shared/magnific.ts`, `web/src/Magnific.tsx`): su API con la llave de cada quien
  (Opciones → Voz e imágenes → Magnific, en `MAGNIFIC_API_KEY`). Una sola fila (`data/magnific/trabajos.json`) para
  subir la resolución de una imagen (Precision V2: el editor de Imágenes, `MODELO_MEJORA`, junto a «Quitar fondo»),
  crear con Mystic (`IMAGEN_MYSTIC`, en el menú del estudio; no edita) y mejorar el video terminado desde la Entrega
  (a `magnific/` de su carpeta). Tras un cierre, lo que ya tenía número en Magnific (`tarea`) solo se consulta. El
  video, Magnific solo lo baja de una dirección pública: Sloth lo sirve un rato con un túnel rápido de Cloudflare
  (`tunelDeCloudflare` de `web.ts`) hacia un servidor de un solo archivo. Los agentes, con
  `video-base/scripts/magnific.py`, solo si el usuario lo pide (`FLOW.md`); Mystic no va en la línea `Imágenes:`
  porque no toma referencias de personaje. Por ahora solo en la copia de desarrollo: con `VENTA` no contesta ninguna
  ruta ni sale en la interfaz; sacarlo a la venta es quitar esos `VENTA`.
- El navegador de cada hilo (`electron/navegador.ts`, el globo de `web/src/Navegador.tsx`): el Playwright MCP del agente
  (`server/navegador-agente.ts`, lanzado a demanda por `server/navegador-mcp.mjs`) entra en él por CDP. Sin ventana, un Chrome con `data/navegador`; en lotes, uno limpio.
  Sus capturas y los logs de consola quedan en `data/navegador-capturas/`. Copia lo mejor del de T3 Code (`C:\dev\t3code`):
  pestañas (el agente solo usa la primera), tamaños fijos (`navegador-medidas.ts`) y bordes que se arrastran. T3 usa
  `<webview>` y Sloth una vista nativa: el tamaño fijo es `enableDeviceEmulation`, y por eso el relevo reescala los clics.
  Se presenta a los sitios como Chrome (`electron/identidad-navegador.ts`); con el foco en la página, Ctrl+L y Ctrl+F son del panel.
  Google no deja iniciar sesión dentro de la app: ese paso se da en Edge (Chrome en Mac; en Windows sin Edge, tu predeterminado si es Chrome, Brave o Vivaldi, o el que haya; o el que elijas en Opciones → Navegador, también Opera: `server/chromium.ts`) y la sesión pasa a sus páginas (`electron/google.ts`).
- `server/ideas/` y `web/src/Ideas.tsx`: Ideas, qué video hacer: largo en YouTube o vertical en TikTok e Instagram
  (`formato: 'vertical'`), en `trabajo/ideas/<id>/`. Investigar mide cada video contra su canal (outlier: 3× o más),
  transcribe lo dicho (`transcribir.ts`) y agrupa temas con vectores locales (`vectores.ts`); en vertical busca con
  cuentas desechables (`data/investigacion/perfil`, nunca las que publican) y mide Instagram con la API de Meta.
  «Proponer» abre `ideas-youtube` o `ideas-vertical` (con
  `mcp.ts`); «Hacer con…», un borrador de un estilo con la línea `Idea: <canal>/<idea>`. «Tus videos» mide los largos
  del canal conectado (`rendimiento.ts`, YouTube Analytics).
- `server/radar/`: buscador propio de noticias tech, cada 5 minutos en su propio proceso (`rastrear.ts`), con las
  fuentes de Opciones → Radar (`fuentes.ts`, `web/src/RadarOpciones.tsx`); `POST /api/radar/buscar`.
- Guardar y ver perfiles, la tienda de decoraciones y sus permisos: `docs/agents/perfil-api.md`.
- La comunidad (`web/src/Comunidad.tsx`, con `ComunidadAbierta.tsx`, `ComunidadPaneles.tsx`, `ComunidadInstalar.tsx` y
  `ComunidadBase.tsx`; `server/comunidad.ts`): un feed como el de Skool que vive en el Worker del cobro
  (`licencias/src/comunidad.ts`); cada quien entra con su cuenta gratis (o la clave de su apoyo) y tú, como creador, con la llave de `admin.txt`.
  El feed se ordena por actividad, por lo más reciente o, solo el creador, por «Sin contestar» (`consultaFeed`). Lo ya
  pedido y lo que se adelanta (secciones, comentarios, la página siguiente) vive en `web/src/comunidadDatos.ts`; el
  buscador, en `/comunidad/buscar` (`consultaBuscar`). Una tarjeta del feed se abre al pulsarla donde sea (`alPulsar` en
  `Tarjeta`). El perfil de cada quien es una sola tarjeta (`TarjetaPerfil` en `web/src/Perfil.tsx`): banner, cara,
  nombre, insignias, lo que cuenta de sí, desde cuándo está y sus conexiones. Sale al pulsar la cara o el nombre de
  alguien (`Persona` en `ComunidadBase.tsx` → `VistaPerfil`, montada en `App.tsx`), en su página
  `#/comunidad/miembro/<id>` (`PerfilDe`; el Worker la da en `/comunidad/miembro/<id>`, `consultaPerfil`) y, en vivo,
  junto al editor de «Mi perfil» (`MiPerfil.tsx`, `#/comunidad/perfil`; la foto se encuadra en `RecortarFoto.tsx` y el
  banner en `RecortarBanner.tsx`). Las conexiones (YouTube, TikTok, Instagram, X) las valida `shared/redes-perfil.ts`, y
  ahí está también el tema (`TemaPerfil`): los dos colores del degradado de la tarjeta (si la dejan clara, el texto va
  oscuro: `textoSobre`), el marco de la foto y el estilo del nombre (`EstiloNombre`: fuente, efecto y colores, de listas
  cerradas). El nombre con su estilo lo dibuja `web/src/estiloNombre.ts` (CSS en `EstiloNombre.css`, fuentes del
  sistema) en la tarjeta, el feed y los comentarios, y se elige en «Estilo del nombre» (`EditorNombre.tsx`). «Mi perfil»
  va por secciones: cuáles a la izquierda, la tarjeta en medio y el editor de la abierta a la derecha. «Avatar y
  decoración» abre la colección y la tienda con un probador; los adornos de `AdornoAvatar.tsx` se ven también en la
  tarjeta pública. El Worker calcula el saldo con las 100 fichas iniciales y las compras de la cuenta
  (`compras_decoracion`, migración 0041); comprar añade el conjunto a la colección y equiparlo se guarda con el tema.
  El banner es siempre una imagen subida a la comunidad (R2), nunca una dirección de fuera. Un GIF de foto o de banner
  se sube con su primer cuadro quieto, que es lo que sale en el feed; el movimiento solo se ve en la tarjeta. Cada quien
  elige su estado (`MenuEstado`: en línea, ausente, no molestar, invisible; `POST /comunidad/estado`), y cómo lo ven los
  demás (`presencia` en cada `Autor`, el punto `PuntoPresencia`) lo calcula `presenciaDe` con eso y `miembros.visto`.
  «No molestar» calla `avisarAnuncio` (`web/src/avisos.ts`). La página de un miembro enseña sus estilos de la tienda
  (`GET /comunidad/estilos?autor=`). Las insignias las decide solo el Worker (`insigniasDe` en
  `licencias/src/comunidad.ts`): las reglas nuevas van ahí, y la app las dibuja (`Insignias`, color por `data-color`).
  Publicar una mejora (la ven todos): `POST /api/mejoras {texto}`. Un anuncio a nombre del creador, en su tono:
  `docs/agents/anuncios.md`. La rifa (`licencias/src/rifa.ts`): arriba de la comunidad «Participa en la rifa» (`Rifa.tsx`,
  solo quien usa Sloth gratis), en Administrador se arma y se sortea con la ruleta (`RifaAdmin.tsx`); el ganador recibe
  sus créditos de voz, un correo y el aviso a pantalla completa (`GanasteRifa.tsx`). Debajo, el fondo de la comunidad
  (`licencias/src/fondo.ts`, `Fondo.tsx`, ADR 0019): la mitad de los apoyos que cobra Stripe en el mes, sin IVA, en vivo (casi siempre un
  renglón con la raya del reparto; en grande solo cuando trae noticia, `web/src/fondoNoticia.ts`), y el
  paso a paso para llevarse una parte con un estilo compartido. La sección Estilos es la tienda (`licencias/src/tienda.ts`,
  `Tienda.tsx`): llega entera y se filtra en la app, al instante (`web/src/tiendaFiltros.ts`: buscador, temas que salen
  del título y el texto de cada estilo, su forma, los nuevos para ti y el orden), un muro de portadas con la forma de cada video y, a la derecha (en el
  sitio de la tarjeta de la comunidad), un visor fijo con el video entero del estilo elegido, Instalar y sus números
  públicos con sus puntos del mes, que mide la app (`server/estilos-usos.ts`). El video de un estilo sube entero
  (`calidadEntero` en `server/comunidad.ts`); los demás de la comunidad, sus primeros 5 segundos. La tienda la ve cualquiera; instalar es de quien apoya: a los demás,
  «Instalar» les abre la invitación a apoyar (`ApoyarParaInstalar`) y el cobro no les entrega el paquete. Los ya instalados se cierran al acabarse el apoyo: la licencia firmada
  dice si su correo apoya hoy (`apoyaHoy`), `server/licencia.ts` lo mira (`sinApoyo`) y el servidor marca esas cards
  (`Card.bloqueada`: candado, sin videos nuevos, `SinApoyo.tsx`) hasta que vuelve a apoyar. Su skill solo está en el disco
  mientras apoya (`server/estilos-apoyo.ts`, ADR 0030): sin apoyo se borra sin copia y vuelve sola de la tienda; no sale como
  archivo ni en el respaldo, y no se enlaza en `~/.claude/skills` ni en Codex: el agente la recibe por su ruta. El reparto (`licencias/src/reparto.ts`): participa quien pone su
  Binance ID (en el recuadro del fondo), el primero es el 1 de enero de 2027 y el creador cierra cada periodo y marca
  lo pagado en Administrador → Fondo (`FondoAdmin.tsx`); el envío es a mano, desde Binance.
- `server/modelos3d.ts` y `web/src/Modelos3D.tsx`: «Modelos 3D» enseña la biblioteca `skills/modelos-3d` que usan los
  agentes (la de `SKILLS`), que llenan los videos. Empieza vacía; la moneda de la plantilla
  va en `modelos-3d/plantilla`, sin enseñarse. Sus botones (`server/modelos3d-acciones.ts`, `web/src/Modelos3DAcciones.tsx`):
  «Importar modelo» corre `modelos.py importar` sin agente, en una carpeta temporal que se borra (Draco y Meshopt se
  abren; el decodificador de Draco va con el modelo; lo de Blockbench, `.bbmodel` o `.gltf`, lo pasa a `.glb`
  `scripts/blockbench.py`, con texturas y animaciones, y lo que deja fuera vuelve en `avisos`); «Nuevo modelo» abre un hilo de `MODELO3D_CARD` (`shared/modelos3d.ts`,
  no sale en el inicio) en su propia carpeta, `<trabajo>/modelos-3d/<nombre>` (skill `modelos-3d`, §6; el nombre sale de `baseDe`, sin las
  palabras de pedir). Con imagen el agente sigue `IMAGEN.md` de la skill: lo orgánico se hace con `formas.ts` (piel
  continua; ejemplo en `plantilla/cuadrupedo`) y `modelos.py revisar --referencia` mide el parecido con la foto
  (`scripts/comparar.py`). De dónde salió, en `docs/agents/modelos-3d-referencias.md`. Cada modelo tiene
  su editor (`#/modelos-3d/editar/<id>`): el visor con su chat (el de sus variantes, junto), las operaciones para pedirle al
  agente (`OPERACIONES_3D`, con su ayuda), el formulario de `BorradorModelo3D.tsx` y mover, girar o escalar sus piezas a
  mano, que se guarda aparte (`server/modelos3d-ediciones.ts`, `data/modelos3d-ediciones/<id>.json`) y solo lo aplica el
  visor: los videos usan el modelo como está en la skill. Los de la comunidad (`server/modelos3d-comunidad.ts`,
  `web/src/Modelos3DComunidad.tsx`, ADR 0031): «Compartir» en la ficha de uno tuyo (o «Compartir todos») lo publica en la
  sección Modelos 3D, que no sale en «Todo» (paquete `.sloth-modelo` con los que usa, su foto y el `.glb` que exporta su
  visor para girarlo, `exportarGlb.ts` y `VisorGlb.tsx`, que lo aplana con `aplanarGlb.ts`), donde espera a que el creador lo apruebe a mano; quien
  apoya los instala uno a uno o todos, en «De la comunidad», bajo su biblioteca. Su código vive en la memoria de Sloth,
  nunca en el disco (al disco va solo la lista con lo público, `data/modelos3d-comunidad.json`): al acabarse el apoyo sale
  de ella y el cobro ya no da su paquete. Para no gastar el tope del plan gratis, instalar y abrir Sloth no bajan nada:
  los paquetes se bajan la primera vez que un agente usa uno, de 40 en 40 por petición (`/comunidad/modelos/paquetes`,
  `shared/paquetes.ts`), y la sección se arma una vez para todos cada 10 minutos (`guardado`). `modelos.py` los pide por
  `SLOTH_URL`; la copia que `usar` deja en un proyecto se queda, y `guardar` no lo mete a la biblioteca. Sin editor; su
  código no puede usar red ni lo guardado del navegador (`RIESGO`).
- Modelos UGC (`server/ugc-estudio.ts`, `server/ugc-adaptadores.ts`, `shared/ugc-estudio.ts`, `web/src/ModelosUgc.tsx`),
  en `#/modelos-ugc` y en la barra, aparte de Modelos 3D y sin compartir nada con él (sus rutas, en
  `server/rutas-ugc.ts`; sus proveedores, en Opciones). Desde la 0.5.12 también en la app que se vende. Con ella la
  foto de una persona se vuelve
  un video suyo. Cada trabajo es una carpeta en `data/modelos-ugc/<id>` con su ficha (`trabajo.json`), lo que subiste y
  `resultado.mp4`. Quién genera está solo en `ugc-adaptadores.ts`, y el estudio no sabe de ninguna marca. Son tres
  clases (`ClaseUgc`): `habla` (Hedra: foto y voz; la voz se saca del video con FFmpeg aquí), `movimiento` (Runway
  Act-Two y Replicate con `kwaivgi/kling-v3-motion-control`: foto y video guía, que sí se sube; suelen devolverlo mudo
  y `devolverVoz` le pega el audio del guía) y `referencia` (Google Flow: solo foto y texto, por el servidor local de
  Flow, con tu cuenta de Google y los derechos confirmados en Opciones → Google Flow; clips de Veo de 8 s en 720p).
  Lo que va a Veo pasa por `promptFlow`: quita el formato escrito («9:16» lo dibuja como la hora de un móvil) y pide
  imagen sin texto. La voz de un modelo se sube o se graba en la página (`GrabarVoz.tsx`, sin Deepgram; su
  `useGrabadora` lo usa también la grabadora en vivo del Audio Studio).
  Audio Studio (`shared/ugc-audio.ts`, `server/ugc-audios.ts`, `web/src/AudioStudio.tsx`) es la otra vista de la
  página: un audio subido o grabado se transcribe con el transcriptor local (`video-base/scripts/subtitulos.py --sin-colas`, que recorta a cada palabra el silencio que el alineador le pega), se ve
  sonar en su onda con las pausas marcadas, y se corrige como texto con cada pausa entre corchetes («[0,8 s]»), su paso
  y su tono. Lo que tarda no es transcribir (3–8 s con Whisper cargado) sino cargarlo (de 1 a 3 min, más con la memoria
  llena): por eso al ir a subir o grabar, y al entrar si sobran 3 GB de memoria, la página pide
  `/api/ugc/audios/calentar` (`mantenerVoz`). Lo que `sloth.py` va diciendo llega a la fila como `aviso` y `avance`
  (`avisoDeTranscripcion`), que viven en memoria y no se guardan. Borrar uno que se transcribe lo corta.
  Se guarda con nombre en `data/modelos-ugc-audios/<id>` (`audio.json` y `voz.*`). El audio no va a ningún
  proveedor: «Usar en un modelo» (o la píldora «Audio Studio» del compositor, solo con clase `referencia`) lo
  **adjunta**: `TrabajoUgc.audio` guarda una copia de `promptAudioUgc` (lo dicho tramo a tramo con sus pausas), que no
  cambia si el audio se corrige después (adjuntar el mismo id la actualiza). El guion no se toca: `guionEnteroUgc` une
  estilo, guion y audio al generar. «Prompt: Directo | modelo» es el orquestador (`TrabajoUgc.orquestador`): ese modelo
  escribe el prompt antes de mandar nada (`preparadorUgc`, con `redactar`, como en Imágenes) y queda en
  `promptPreparado`; esta pantalla ya no usa `AfinarPrompt`. La entonación no se mide: la escribe el usuario.
  «Idioma: Español» (`TrabajoUgc.idioma`, `IDIOMAS_UGC`; sin él, español) es del pedido solo con clase `referencia`:
  `fijasUgc` pone en cada prompt y cada clip, siempre desde el código, en qué idioma habla y que no salga la interfaz de un teléfono.
  El pedido de un clip guarda en `enviado` el texto exacto que mandó: lo ya mandado se repide con ese (la huella de Flow lo
  recoge sin gastar aunque cambien las frases fijas). `idiomaVideo` es el idioma con que salió el video que hay, no el ajuste.
  Clips encadenados: Flow solo hace clips de 8 s, así que lo dicho en un audio largo se reparte al adjuntarlo
  (`tramosAudioUgc`, en `audio.tramos`) y, con más de un tramo y clase `referencia` (`clipsUgc`), `hacer` desvía a
  `hacerEncadenado`: un clip por tramo, en serie, cada uno con su prompt (`guionClipUgc`) en `clip-N.mp4`; del segundo
  en adelante recibe la foto original como primera referencia y `cuadro-N.png`, el fotograma de salida tras recortar la espera,
  como guía de postura. Los pedidos antiguos conservan su modo de fotograma al reintentarse. El montaje recorta
  silencios de entrada, salida y unión dejando margen para la voz y las pausas del guion. El prompt incluye el tiempo
  de habla de cada tramo y el montaje usa la duración del audio adjunto como objetivo. Si aún sobra tiempo, ajusta
  juntos imagen y voz, hasta 1,35× para conservar la dicción. Si la siguiente toma empieza con silencio, compara
  cinco cuadros alrededor del corte y ajusta la entrada hasta dos cuadros para acercar el encuadre, moviendo también el audio.
  Cada clip hecho se apunta en `TrabajoUgc.clips` (reintentar sigue desde el que falta
  sin pagar los hechos) y al final se unen en `resultado.mp4`. El montaje a 24 fps guarda los inicios en
  `cortesVideo`. Debajo del resultado, `MontajeUgc` usa el mismo reproductor para ver u oír las uniones;
  en resultados antiguos sin marcas, reparte la duración entre los clips conocidos y señala la aproximación.
  En el mismo visor se prueban los fundidos de entrada y salida y se elige una portada de la foto, un fotograma o
  una imagen del PC. «Exportar copia MP4» aplica esos ajustes con FFmpeg local. La portada ocupa el primer cuadro
  y la descarga se sirve desde una carpeta temporal independiente del resultado.
  El fotograma y la unión son FFmpeg detrás de
  `herramientasVideoUgc`, que las pruebas cambian por las suyas. Mientras genera, el detalle es `.ugc-espera`: la foto
  borrosa con el avance (`avanceUgc`, que cuenta clips hechos) y, encadenado, la pista `PistaClips` (`.ugc-pista`):
  un bloque por clip, de ancho según sus segundos, con regla de tiempo, desplazamiento de lado y un solo detalle abajo.
  Los estilos (`ESTILOS_UGC`) anteponen su `indicacion` al guion; el estilo no dice con qué se genera: eso es el modo (`MODOS_UGC`, `modoUgc`: Premium son los de pago, Flow es Google Flow), que sale del proveedor y se elige en las tarjetas de arriba y en la píldora «Modo»; todos los estilos van en los dos, el de id «flow» se llama Natural, y `enFlow` de cada estilo le dice al modelo que escribe el prompt (`encargoPrompt`) cómo armarlo con la foto. Los
  demás son el UGC de siempre. Cada adaptador declara lo que admite (`CapacidadesUgc`: formatos, detalle, piezas,
  estilos, si lee el guion; Runway no lo lee), llega en `GET /api/ugc/estudio`, y `combinacionUgc`/`impideUgc` lo
  comprueban igual en la página y en el servidor; `ugc.mjs` lo repite con lo que sirve esa ruta, y decide el servidor. Uno a la vez (`cola`), cancelable (`pararUgc`); qué
  corre lo dice la cola, no el estado de la ficha. Lo pagado no se pierde: el número del trabajo en el proveedor queda
  en la ficha (`remoto`) y reintentar pregunta por él sin mandarlo otra vez (`nuevo: true` lo manda de cero); el video
  se baja a un archivo aparte, y lo que falle después deja una `nota`, no un error. Al arrancar, `recuperarUgc` retoma
  las fichas que quedaron a medias con `remoto` y marca las demás. Flow no deja cancelar y deja su `flow.mp4` con
  `.huella` para no repetir lo hecho; sus pedidos viven en memoria, así que tras un cierre solo se recoge lo que ya
  está en la carpeta (lo demás queda en error: pedirlo otra vez gasta), y mientras tenga uno en su fila el trabajo no
  se edita ni se borra (`sigueEnFila`). Si Google pausó la cuenta (`AvanceUgc.vuelveA`), no falla: `esperarPausa` lo
  deja en `cola` con la hora y lo manda solo al acabar, hasta `PAUSAS` veces y `PAUSA_MAXIMA` cada una (ADR 0036).
  «Revisar cuenta» abre Google Flow en Opciones y «Volver al video» regresa a `#/modelos-ugc/<id>`. «Continuar»
  comprueba si hay una cuenta disponible y retoma el primer clip pendiente. Una sesión caducada se puede comprobar
  tras entrar de nuevo. La pausa por actividad inusual conserva su hora. La pantalla: una portada de tres tarjetas con video (testimonio grande, mascota
  y flow), una barra de cristal negro con el texto, los botones de subir que admite el proveedor, el dictado
  (`Dictado.tsx`) y las píldoras, y el detalle de
  cada trabajo. Cada uno puede abrir su hilo (con el agente elegido) con la card `MODELOUGC_CARD` y la skill
  `modelos-ugc`: trabaja en la carpeta del trabajo, y su script `skills/modelos-ugc/ugc.mjs` (ver, guion, ajustes,
  estimar, generar, esperar, cancelar, quitar, voz) habla con la API local; su ruta va en el primer mensaje.
  El `Timeline` solo recibe los eventos del hilo abierto, así que la página le dice a `App` cuál mirar (`onHilo`), como
  hace Modelos 3D con `grupo3D`. Para probar sin red ni gasto: `SLOTH_UGC_CASA`, `SLOTH_UGC_LATIDO`, `SLOTH_UGC_LLAVE` y
  `registrarAdaptadorUgc`. fal.ai se quedó fuera: no publica forma de subir un archivo por HTTP (solo sus SDK) y retira
  su Wan Animate el 4-ene-2027. La llave sale de `credencialUgc`, así que vale igual tu sesión que tu llave.
- Los proveedores UGC (`shared/ugc.ts`, `server/ugc.ts`, `web/src/OpcionesUgc.tsx`): las APIs de video de pago de los
  modelos UGC (copiar el movimiento de un video guía sobre una foto, sincronía labial, avatares que hablan); Google Flow
  no está aquí, va con su cuenta en Opciones → Google Flow. Salen en
  Opciones → Agentes de IA, en su propia tarjeta debajo de Proveedores; no son agentes: no tienen hilos ni actividad.
  Solo entran los que se conectan pegando una llave, sin contrato: lo que pide una cuenta de empresa (Synthesia), aprobación
  (Kling directo) o credenciales de nube (Veo, Seedance) se queda fuera, y Veo ya va por Google Flow. Cada llave se prueba
  contra la API del proveedor antes de guardarse (`PRUEBAS` en `server/ugc.ts`: a qué URL, con qué cabecera y qué se saca
  de la respuesta) y, donde el proveedor lo publica, se enseña su saldo. La llave va a las variables del usuario con
  `escribir` de `opciones.ts`, como las de YouTube, para que los scripts de las skills la lean. Se pueden tener varias
  por proveedor (hasta `LLAVES_UGC`), como las cuentas de Antigravity: cada una en su propia variable, numeradas, y la
  primera sin número para no romper lo que ya la lee. En disco (`data/ugc-llaves.json`) solo van los huecos ocupados y
  cuál está en uso; ninguna llave sale de las variables. Añadir uno es una entrada
  en `PROVEEDORES_UGC` y su `probar()`; `ugc.test.ts` no deja que se separen. Los logos: los de `ICONOS` en `Logos.tsx`
  son imagen en `web/public`, los demás un trazo, y cada uno tiene su `--acento-` y su `.logo-`, que la prueba exige.
  Lo que la prueba saca va en números (`DatosUgc`), no en una frase, porque el panel lo dibuja: «Tu cuenta» enseña hasta
  tres cifras y, cuando el proveedor dice también de cuánto era, la barra de lo gastado. Lo que un proveedor no publica
  no se rellena: se dice que no lo publica (Hailuo, Sync y Captions no dan ninguna cifra). No se guarda historial: cada
  vista es lo que su API conteste en ese momento, con la hora de cuándo se preguntó.
- Entrar con la cuenta de un proveedor UGC (`server/ugc-oauth.ts`), en vez de pegar su llave. Se revisaron los 17 el
  26-nov-2026 y solo Hedra sirve: los que tienen OAuth (Akool, Creatify, HeyGen, Runway, Replicate) protegen con él su
  servidor MCP, no la API con que se genera, así que su token no valdría. Por eso `descubrir` no se fía del campo
  `oauth` de la lista: lee el `/.well-known/oauth-protected-resource` del proveedor (RFC 9728) y exige que el `resource`
  sea esa misma API; si no, se niega. El resto es estándar y sin nada a medida: extremos por RFC 8414, `client_id` por
  registro dinámico (RFC 7591) la primera vez, PKCE S256, cliente público, vuelta a `/api/ugc/oauth` (que `origen.ts`
  deja pasar como navegación, igual que la de YouTube). Ninguno documenta este flujo para terceros: sale de los
  metadatos que publican, y puede dejar de funcionar sin aviso, así que la llave sigue siendo el camino principal.
- Los subtítulos (`server/subtitulos.ts`, `web/src/Subtitulos.tsx`): en la Entrega de un hilo (`Final.tsx`), gratis y sin
  agente. `video-base/scripts/subtitulos.py` transcribe el video terminado con el transcriptor local; el servidor arma los
  renglones, el .srt y un .ass, y FFmpeg graba una copia en `<carpeta del video>/subtitulos/<video>/`, fuera de `out/`
  para que no cuente como otro video. Corregir el texto o cambiar el estilo solo vuelve a grabar.
- `server/originales.ts` y `web/src/TusCambios.tsx`: en la app que se vende, «Con tus cambios (N)» bajo la card dice qué
  archivos de su skill (y de video-base) ya no son como los trae la versión, y vuelve a la original, entera o uno a uno.
  Lo que se pisa, también al actualizar (`prepararSkills`), se copia antes a `data/skills-tuyas`.
- `server/anteriores.ts` y `web/src/EstiloCambio.tsx`: cuando una versión cambia a fondo un estilo de Sloth, su card en
  `cards.json` lleva `cambio` (la fecha, qué cambió para quien hace videos, el enlace a los dos lado a lado y lo de la
  card de antes que ya no es igual). Al actualizar se guarda el de antes. Al abrir Sloth, todos ven un aviso a pantalla
  completa hasta pulsar «Leí toda la especificación»; quien tenía el de antes elige luego «Guardar también el de antes»,
  que lo pone entre sus estilos como `<skill>-<fecha>`, o «Usar solo el nuevo». El de Sloth se actualiza siempre.
  Cada estilo lleva su `version`, a la vista en su card: el segundo número sube con un cambio que se nota, el primero
  con uno a fondo (el del `cambio`, que dice en `antes.version` la de antes; lo comprueba `reglas-repo.test.ts`).
  El aviso enseña el mismo video con los dos (`cambio.comparacion`), con los archivos en `web/public/cambios/<card>/`. Al rehacer un estilo, pon el
  `cambio` y deja la comparación lista antes de publicar.
- `server/requisitos.ts`: lo que las skills necesitan fuera de Sloth. Cada card pide solo los paquetes de su skill
  (`PAQUETES` dice cuáles), siempre ya compilados; si tu Python de Windows no los tiene (uno recién salido), baja el suyo. Instala automáticamente el Python de Sloth en `%APPDATA%\youtube\piezas\python`,
  sus paquetes y los modelos; elige CUDA y Whisper si hay una NVIDIA que lo aguante (`aguantaCuda`) y, si no, CPU y
  Parakeet (`MotorVoz`, ADR 0007). Una instalación interrumpida se puede reanudar. Si hay varios, Sloth y `sloth.py`
  usan el mismo (`elegirPython`).
- `server/equipo.ts` y `web/src/Equipo.tsx`: Opciones → Tu equipo. Qué eligió Sloth para esta computadora y cuánto
  tarda aquí la voz y el render, de lo que midió (`equipo.json`, junto a los modelos). Si puede ir más rápido (Parakeet
  sin NVIDIA), el hilo nuevo lo ofrece arriba.
- `server/actividad-agentes.ts` y `web/src/ActividadAgente.tsx`: Opciones → Actividad de los agentes. Turnos y tokens de
  cada agente y modelo por día, de los últimos 91 días, leídos de los cierres de turno de cada hilo (`turn_end.model`).
- `server/espacio.ts` y `web/src/Espacio.tsx`: Opciones → Espacio en disco. Lo que dejan los videos y no hace falta
  (temporales de Remotion, pedazos de render, `node_modules` repetidos, cachés viejas); lo seguro lo borra solo cada
  6 horas si nada trabaja. Las skills evitan dejarlo con `espacio.py` y `remotion.cjs` de video-base. «Cambiar de disco…»
  (`electron/mudanza.ts`) lleva los videos, la IA local, los agentes y `sloth-modulos` a otra carpeta y deja enlaces en
  su sitio, con las mismas rutas; el instalador de Windows deja elegir la carpeta (`scripts/instalador.nsh`). Debajo, los
  hilos de video que más ocupan (`pesoDeHilos`, `/api/espacio/hilos`): pesa las carpetas que `carpetasDelHilo` borraría
  con cada uno, hasta 12 s por consulta y una vez cada diez minutos, y elimina con el diálogo de siempre (`BorrarChats`).
- `electron/despierta.ts`: mientras algo trabaja (`/api/ocupado`, lo mismo que no deja reiniciar el servidor), la ventana
  no deja que la computadora se suspenda (`powerSaveBlocker`); cerrar la tapa sigue suspendiendo. `electron/arrastre.ts`
  y `web/src/arrastre.ts`: el video terminado («Descargar» en la fase Entrega) y las fichas de «Mis videos» se arrastran
  fuera de Sloth, al Explorador, al Finder o a otra app (`window.sloth.arrastrar`); solo en la ventana, no en la web.
- `python/procesos/`: lo que las skills corren con el Python de Sloth (transcribir la voz o un video ajeno), lanzado por
  `proceso()` de `sloth.py` o `comun.py`. Con NVIDIA transcribe Whisper, ya cargado en `video-base/scripts/voz_viva.py`
  (ADR 0008); sin ella, Parakeet y `alineador.py` (`parakeet.py` dice cuál y por qué).
- `server/cuenta.ts`, `server/version.ts` y `server/opciones.ts`: la cuenta de Claude (la de ChatGPT, en
  `server/cuenta-codex.ts`, con sus límites de `limites-codex.ts`; cada ventana lleva lo que dura, y con eso
  `shared/ritmo-limite.ts` dice si a ese paso alcanza; los de Muse son su último aviso, `limitesMuse`), la versión de Claude y de Codex
  (la que trae Sloth: se ponen al día al subirlas en package.json y publicar) y las credenciales de YouTube e Instagram (en las variables de entorno del usuario).
  `server/acceso.ts`: si Claude y Codex pagan con la suscripción o con una llave de API (Opciones → Agentes), guardada en
  `data/agentes.json`. En Linux le quita al servidor el entorno del AppImage (`sinAppImage`), que los agentes heredarían.
  Varias cuentas de Claude y de ChatGPT (`server/perfiles-agentes.ts`): la original sigue donde estaba y las agregadas viven en
  `data/cuentas-<agente>/<id>`; la activa es la de los hilos nuevos y cada hilo se queda con la suya (`perfilClaude`,
  `perfilCodex`). Al llegar al límite, el hilo sigue con otra con el resumen (`cambiarCuentaClaude`, `LimiteClaude.tsx`).
- Sloth en el celular (`movil/`, ADR 0034): una app de Expo para iOS y Android con dos modos (`modo.ts`). «En este
  celular» corre el agente en el teléfono (`src/local/`: Claude por la API con la llave de quien la usa, los estilos con
  su skill en `estilos.json`, hilos y archivos en el teléfono, y «Seguir en la computadora» para el video final).
  «Con mi computadora» le pide el trabajo a ella: entra por la puerta de `server/celular.ts` (el puerto de Sloth más uno, en la red y con la llave del QR de Opciones →
  Tu celular, `web/src/Celular.tsx`), que reenvía `/api` y `/ws`. Usa los tipos de `shared/`, `buildTimeline` de
  `web/src/items.ts`, la elección de modelo de `shared/modelos.ts` y los trazos de `web/src/trazos.ts`: nada de eso
  puede importar paquetes. Pestañas: Inicio (estilos y hilo nuevo con las líneas del compositor), Hilos (el chat en vivo
  y «Cómo va el video»), Mis videos (ver, guardar en la galería, compartir), Comunidad y Más. Compilar: `publicacion.md`.
- Los temas (`web/src/temas.ts`, Opciones → Apariencia): «Sloth», el de siempre, «Claro», de día, y «Cristal», grises y
  cristal. Cada uno es `data-tema` en la raíz y, salvo el de siempre, su archivo `web/src/temas/<id>.css`, que cambia variables y estilos solo
  bajo su atributo; los colores de los demás .css van en variables. Un tema puede encender los fondos de signos
  (`CampoAscii.tsx`) y el movimiento (`Movimiento.tsx`), quietos con «reducir movimiento». Se guarda en el navegador, y
  la ventana de Electron pinta su barra de título con el fondo del tema (`pintar`, `electron/main.ts`).
- Los destinos de la barra lateral (`web/src/barra-destinos.ts`): cada quien elige en Opciones → Barra lateral
  (`OpcionesBarra`) cuáles salen sueltos, cuáles van en un grupo que se abre (`.barra-grupo`) y cuáles se ocultan (se
  abren desde ahí). Vive en localStorage (`barraDestinos`). Un destino nuevo es una entrada en `TODOS`. Al plegar o
  desplegar, `App` pone `data-boom` y cada opción entra con rebote (`barra-boom` en `Barra.css`).
- Pegar una imagen copiada (Ctrl+V) en Modelos UGC, Modelos 3D e Imágenes: `usePegarImagenes` (`pegar.ts`), que
  escucha en todo el documento y cede ante quien ya atendió el pegado o ante el texto en una caja.
- Los proyectos de la barra lateral (`web/src/Proyectos.tsx`): carpetas que se arman a mano con `proyecto` de cada hilo
  (`POST /api/sessions/<id>/proyecto`). Van arriba de las fechas; lo de dentro se agrupa igual (los lotes juntos).
- `web/src`: React. `api.ts` habla con el servidor; `eventos.ts` guarda los eventos fuera de `App`, `items.ts` los junta
  en bloques y `Timeline.tsx` los dibuja; `Composer.tsx` es el campo de texto. `App.tsx` lleva la vista, la lista y el
  WebSocket; el hilo abierto es `VistaHilo.tsx`, cada fila de la barra lateral `MenuHilo.tsx` (su avance, `Barra.tsx` con
  `server/avances.ts`). Opciones se reparte en `Opciones.tsx`, `OpcionesCuentas.tsx`, `OpcionesOtrosAgentes.tsx`,
  `OpcionesRequisitos.tsx` y `OpcionesBase.tsx`. Un desplegable es siempre `Desplegable`
  (`Desplegable.tsx`, sobre el `Picker` del compositor), nunca un `<select>`: un test lo para.
- «Nuevo chat» (`NewSession` en `HiloNuevo.tsx`): los carteles de los estilos caben enteros en cualquier ventana
  (`encajar.ts`), `/` en el campo cambia de estilo (`menu-estilos.ts`), Alt+N (Cmd+N en Mac) o Ctrl+Mayús+O abren uno
  desde cualquier parte, y lo que llega del servidor arranca con lo último sabido (`recordado.ts`) para que nada salte.
  «Afinar», junto a enviar (`server/afinar.ts`, `POST /api/afinar`): el agente elegido reescribe el pedido con la card, su
  SKILL.md, la marca y «Sobre ti»; lo que solo decide el usuario queda como hueco en el campo (`huecoChip` en
  `Composer.tsx`), con sus opciones. Un hueco sin llenar le llega al agente como «Decídelo tú».
  Se puede mandar con adjuntos aún subiendo (el mensaje sale al acabar; `compositor.ts`), ↑ con el campo vacío trae lo
  ya enviado en ese hilo, y el lápiz de una miniatura deja marcar la imagen antes de mandarla (`Anotar.tsx`, sobre
  `LienzoZonas.tsx`).
  Sobre la card, «Tu primer video» (`web/src/PrimerVideo.tsx`) lleva a quien empieza por cuatro pasos que se marcan
  solos (agente, Google si la card hace clips, pedirlo con un ejemplo, verlo trabajar) y se va con el primer video.
- El dictado (`web/src/Dictado.tsx`, `server/dictado.ts`, `server/dictado-vivo.ts`): el micrófono del compositor manda tu
  voz a Deepgram y lo dicho entra al campo sin mandarse. Solo para quien apoya: va por el cobro
  (`licencias/src/dictado.ts`), que tiene las llaves de Sloth y salta a la siguiente cuando una se acaba, con tope al
  día. Sin apoyo no sale. `docs/DEEPGRAM-SERVICIO.md`.
