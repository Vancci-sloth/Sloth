# Flow espera la pausa de Google: el video se manda solo cuando acaba

Fecha: 2026-11-29

## Contexto

Con el ADR 0016, una cuenta a la que Flow le dice «Detectamos actividad inusual» descansa (30 min, el doble si se
repite, hasta 8 h). Con una sola cuenta no había a quién pasarle el pedido: fallaba con «Ninguna cuenta de Google puede
generarlo ahora: <correo> (Flow la frenó por pedir mucho). Vuelven a probar desde las 12:38 p.m.», y el trabajo de
Modelos UGC quedaba en error. El usuario tenía que acordarse, volver más tarde y pulsar Reintentar. Le pasaba seguido.

Lo medido el 29 de noviembre de 2026: el aviso llegó en el **primer pedido del día**, con cero videos antes y una sola
cuenta. Entonces:

- No es por volumen. «Por pedir mucho» era falso, y Sloth no puede evitar el aviso pidiendo menos ni más despacio.
- Google no dice la causa, ni en la página ni en su foro (ADR 0016). No se sabe qué lo dispara.
- No gastó créditos: Flow rechazó antes de empezar.

## Decisión

- **No se añade nada para ocultar la automatización ni para esquivar la pausa.** Si Google pausa una cuenta, Sloth
  respeta esa pausa completa. No se prueba antes, ni se cambia de cuenta para saltársela.
- **El trabajo espera y se manda solo.** Cuando ninguna cuenta puede y todas las que lo impiden descansan por
  `frenada`, el pedido de Flow falla como antes, pero lleva la hora en que acaba la primera pausa (`TrabajoFlow.vuelve`,
  `repartir()` en `server/flow/index.ts`). El adaptador de Flow la pasa a Modelos UGC (`AvanceUgc.vuelveA`), y los dos
  bucles de espera de `server/ugc-estudio.ts` (un clip y clips encadenados) ya no lanzan el error: llaman a
  `esperarPausa`, que deja el trabajo en `cola` con el aviso «Google Flow pausó la cuenta un rato: el video se manda
  solo a las HH:MM. No se gastó nada», duerme hasta esa hora más 20 s y vuelve a mandar el pedido (uno nuevo; el
  anterior no llegó a empezar). Cancelar despierta la espera.
- **Con tope.** Se espera hasta `PAUSAS` (3) veces seguidas, y solo si falta menos de `PAUSA_MAXIMA` (2 h). Si no, es el
  fallo de siempre, con su hora.
- **El texto dice lo que se sabe.** `POR_QUE.frenada` ya no dice «Flow la frenó por pedir mucho», sino «Google la pausó
  un rato por «actividad inusual»». Igual el rótulo corto de la página.
- Solo espera Modelos UGC. Lo que un agente pide por el MCP `flow` sigue recibiendo el error con la hora, y decide él
  con el usuario (`skills/video-base/FLOW.md`).

## Consecuencias

- El aviso de Google va a seguir saliendo: esto no lo evita, solo quita la molestia de volver y reintentar.
- Un video puede tardar la pausa entera (30 min o más) sin que el usuario haga nada. La ficha lo dice con la hora.
- Modelos UGC va de uno en uno: mientras ese espera, los demás esperan detrás. Y «Reiniciar backend» avisa de que hay
  uno en marcha. Se puede cancelar sin perder nada: no gastó.
- Si la pausa pasa de 2 h o se repite más de 3 veces seguidas (la cuarta ya sería de 4 h), falla como antes.
- Si Sloth vuelve a abrir antes del reintento, recupera su hora y los clips hechos. Si la hora ya pasó con
  Sloth cerrado, el usuario puede revisar la cuenta y pulsar «Continuar» desde el mismo video.

## Queda por decidir (es del dueño)

- **Generar en una ventana normal del navegador**, a la vista o minimizada, en vez de sin ventana. Es el paso que el
  ADR 0016 dejó apuntado por si volvía el aviso, y volvió. No se sabe si lo quita.
- **Agregar otra cuenta de Google** en Opciones → Google Flow: con dos, el pedido pasa a la otra mientras una descansa.
