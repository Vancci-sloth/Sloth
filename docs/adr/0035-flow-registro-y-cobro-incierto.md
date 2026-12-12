# Google Flow: los pedidos quedan en disco y un cobro incierto no se repite solo

Fecha: 2026-12-09

Amplía el [ADR 0014](0014-flow-por-su-pagina.md). Viene del issue #33: clips sin MP4 que el ejecutor contó como
cobrados, sin poder demostrar si lo eran, y pedidos que se perdían al reiniciar.

## Contexto

La fila de Flow vivía solo en memoria. Si Sloth se apagaba con un video ya pedido, el agente recibía «No conozco ese
pedido: vuelve a pedirlo», y pedirlo otra vez lo podía pagar dos veces. Lo mismo tras un error después de pulsar la
flecha de Flow: el texto decía «no lo pidas otra vez», pero nada lo impedía. Y al fallar un clic solo quedaba
`data/flow/error.png`, la última, sin saber de qué pedido ni en qué paso.

## Decisión

- Cada pedido lleva su **fase**: `turno`, `configurar`, `enviado` (tras pulsar la flecha) y `descargar` (la tarjeta
  acabó). Se apunta en `data/flow/trabajos.json` (`server/flow/registro.ts`, con `guardar()`) en cada cambio, con su
  cuenta, su cobro y su fallo. Guarda 300 pedidos de 30 días.
- Si un video falla, su **cobro** (`cargo`) sale de la fase (`cargoDeFallo` en `shared/flow.ts`): antes de `enviado`,
  nada; en `descargar`, `cobrado`; en `enviado`, lo que diga el saldo si se leyó, y si no, `incierto`. Las imágenes no
  gastan. El estado sigue siendo `error`: el cobro va aparte, para que todo lo que espera un pedido (el estudio, el MCP)
  siga igual.
- Un pedido igual (misma salida y huella) a uno `cobrado` o `incierto` sin archivo **no se manda a Flow**: falla
  diciendo cuál fue y que se pida con `repetir: true` solo si el usuario lo aprueba.
- Al arrancar, lo que iba en camino se cierra (`alReiniciar`): si su archivo ya está con su huella, lista; si no se
  había pedido, falla sin gastar; si ya se había pedido, `incierto`. `/api/flow/trabajos/<id>` lo lee del registro.
- Al fallar, el pedido guarda `fallo`: fase, mensaje, lo que no se pudo pulsar (`etiquetaDeFallo`, del error de
  Playwright), la URL y una captura en `data/flow/fallos/<id>.png` (las 20 últimas), con el botón de la cuenta tapado.
- `cuenta` en `/api/flow/generar` fija la cuenta: el pedido no rota a otra.
- `POST /api/flow/diagnostico` revisa cada cuenta libre sin pulsar Generar: sesión y saldo, proyecto y editor, avisos
  encima, modo, modelo, proporción, costo y que esté el botón de generar.

## Consecuencias

- No se recupera solo el MP4 de un pedido `incierto` o `cobrado`: queda en el proyecto de Flow de Sloth y el usuario lo
  baja a mano. Reconocer su tarjeta tras un reinicio pide verificarlo en el Flow de verdad.
- Desde el 11 de diciembre de 2026, antes de darlo por `cobrado` sin MP4, la descarga de un video se sigue intentando 12
  minutos, con un minuto entre intentos (`bajarLoHecho`): Google limita por conexión el servicio que da los enlaces y un
  video ya hecho puede tardar en tener el suyo (lo documentó useapi.net). «Actividad inusual» ya no queda `incierto`:
  es la comprobación que Google no aceptó antes de generar y no cobra, así que el pedido pasa a otra cuenta salvo que
  el saldo leído haya bajado. Un video rechazado sin cobrar se pide una vez más.
- El diagnóstico abre el proyecto y cambia el modo y el modelo del compositor (como cualquier pedido), sin generar. Sus
  selectores se probaron solo con páginas de mentira.
