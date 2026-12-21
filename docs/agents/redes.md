# Redes: trabajar con la cola de TikTok, Instagram y YouTube Shorts

Cómo funciona está en la cabecera de `server/redes/index.ts` y en los ADR 0002 (TikTok por su página) y 0003 (Instagram
por la nube). YouTube Shorts va por la API con el canal de Opciones → YouTube, y se activa aparte en su fila de Redes
(cabecera de `server/redes/youtube.ts`; sus subidas, por `ref`, en `data/redes/youtube.json`). Esto es lo que un hilo
necesita para mirarla o moverla sin escribir scripts nuevos.

## Varias cuentas por red

TikTok e Instagram dejan varias cuentas (Opciones → Redes → «Agregar otra cuenta»); YouTube Shorts va con el único canal
de Opciones → YouTube. Están en `cuentas` de `data/redes/redes.json` (la principal primero) y `defecto` dice la de por
defecto de cada red. Cada publicación lleva su `cuenta`; sin ella es de la principal, la que ya había antes. La cola, los
huecos del ritmo y el calendario van por cuenta (`server/redes/cuentas.ts`). Al programar, `POST /api/redes/programar`
acepta `cuentas: { tiktok: '<id>' }`; sin eso va a la de por defecto. Cada cuenta de TikTok tiene su perfil: en la app,
la página `redes-<id>` (`persist:redes-<id>`); en Edge, `data/redes/perfiles/<id>` (Edge abre un perfil a la vez). Cada
cuenta de Instagram tiene su token en la nube (`privado/token-<id>.json`, `?cuenta=<id>`).

## Antes de programar

- Se publica lo de **El Diff**. Los de `video-explicativo` llevan el cierre de su propio canal: pregunta antes de
  programar uno en las cuentas del usuario.
- «Súbelos todos» se refiere a los de El Diff. Antes de encolar varios, enseña la lista (estilo y carpeta) y espera el sí.
- El piloto automático (Redes → Piloto, `server/piloto.ts`) programa solo lo que hace, en el siguiente hueco del ritmo,
  con el texto que escribe el agente (`programarVideo`). Lo enciende el usuario; un hilo no lo enciende ni lo usa para
  programar lo de otros.
- «Borrar los que ya subí» se refiere a los archivos del disco (a la Papelera), no a las publicaciones. Si no está claro,
  pregunta en una línea.

## Mirar y mover

`npm run redes` enseña la cola de cada red, de hoy en adelante, y lo que falló, con la `ref` de cada una. Las órdenes
están en la cabecera de `scripts/redes.ts`: `nube` (lo que espera en el Worker de Instagram), `quitar`, `reintentar` y
`deshacer`. Lo que cambia algo va por la API de Sloth, que también lo quita de la red.

- Mover una ya programada es `quitar` y volver a programarla: la API no cambia la hora de una publicación.
- Programar es `POST /api/redes/borradores` (los textos que escribe Claude) y después `POST /api/redes/programar`, con la
  `cardId` y las rutas. Cada una cae en el siguiente hueco libre del ritmo (`ritmo` en `data/redes/redes.json`). El
  texto lo escribe el agente del hilo que hizo el video, el que sea (`server/redactar.ts`), y los `#hashtags` que trae
  el texto pasan a `tags` (`sinTagsEnTexto`): escritos de corrido, TikTok se come letras y el texto no queda.
- El ritmo lo elige el usuario en «Mis videos» → Ritmo de publicación (`/api/redes/ritmo`; el de YouTube,
  `/api/youtube/ritmo`). Cambiarlo no mueve lo ya programado: eso es `POST /api/redes/reacomodar`, que solo se hace si
  el usuario lo pide. Mueve lo de la cola y lo de Instagram (otra vez a la nube con su `ref`, sin subir el video); lo
  que ya está en TikTok se queda a su hora.
- Una hora fuera del ritmo (p. ej. hoy a las 17:00) no tiene API: `quitar` la que aún está en `cola`, parar el servidor,
  poner en `data/redes/redes.json` su `estado: "cola"` y su `cuando`, y arrancarlo otra vez; la sube con esa hora.
- La API está en `http://127.0.0.1:$PORT`. El puerto de la copia en que trabajas está en `$PORT`, y no siempre es 4848.
  La app instalada (la de venta) no trae redes: la cola vive en el Sloth del repo, que se arranca con
  `PORT=4849 node --import tsx server/index.ts` si la instalada ya ocupa el 4848.
- Los finales de El Diff pesan cerca de 1 GB. Varios a Instagram a la vez, o junto con una subida a TikTok, saturan la
  conexión y la nube responde «No llegué a la nube de Sloth: fetch failed»: reintenta de uno en uno (unos 11 minutos
  cada uno; 25 de octubre).

## Dónde mirar cuando algo falla

- `data/redes/redes.json`: cada publicación, con su `estado`, su `error` y su `cuenta`.
- Instagram no acepta más de 2200 caracteres ni más de 30 hashtags: falla al programarlo (`captionInstagram`), no a su
  hora en la nube. En YouTube Shorts, el título se corta a 100 letras y la descripción a 5000 bytes, sin `<` ni `>`.
- `data/redes/fallos/*.png`: la captura de la página de TikTok en el momento del fallo. Cuando TikTok cambia su página,
  se rompen los selectores de `server/redes/tiktok.ts`: empieza por la captura. TikTok alterna dos páginas de fecha y
  hora, y `ponerHora` usa la que le toque: `ponerEnCampos` (`14:30` y `2026-10-30`) o `ponerEnMenus` (`13:00` y
  `23 oct 2026`).
- Con la ventana de Sloth abierta, TikTok va en la página `redes` del navegador integrado, con su perfil
  (`persist:redes`), sin otra ventana: «Conectar» en Opciones → Redes la enseña ahí para iniciar sesión. Sin la ventana,
  va en un Edge con el perfil `data/redes/perfil` y el puerto CDP 9334. Las dos sesiones son aparte: la de una no vale
  en la otra. `POST /api/redes/tiktok/conectar` abre la página de iniciar sesión en el que toque. En la app, Google
  rechaza su inicio de sesión («el navegador no es seguro»): si la página va a `accounts.google.com`, Sloth la devuelve
  al login, abre Edge con ese perfil para ese paso y, al ver la cuenta ahí, pasa las cookies de la red a la app y cierra
  Edge (`conGoogle` y `pasarDeEdge`). TikTok Studio pone «¿Salir del sitio?», que la app no contesta y que cancela
  cada navegación: antes de mover la página va `sinAviso` (la ventana ya lo ignora sola). Su tour de novedades
  (`.react-joyride__overlay`) tapa la página la primera vez en un perfil y con cada novedad: lo cierra `cerrarTour`.
  Lo que sube se ve en Mis videos, a la derecha (`enNavegador`); en Opciones, solo mientras inicias sesión.
- La nube de quien usa la app que se vende está en su cuenta de Cloudflare, y Sloth la monta y la pone al día con su
  token (`server/redes/cloudflare.ts`, cambio del 2026-10-24 en el ADR 0003).
- La nube lee `SLOTH_NUBE` y `SLOTH_NUBE_SECRETO` de las variables del usuario, igual que el servidor
  (`leer()` de `server/opciones.ts`). Se despliega con `npm run nube -- deploy`. Borra de R2 cada video al publicarlo;
  lo que aún espera puede no tener otra copia, así que «limpiar la nube» nunca toca lo pendiente.
