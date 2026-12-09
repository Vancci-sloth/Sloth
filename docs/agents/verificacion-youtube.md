# Verificación de Google de la app de YouTube de La Fábrica

El proyecto de Google Cloud `sloth-515321` (número 918300411652) pide `youtube.force-ssl`, un permiso sensible: necesita
la verificación de Google, pero no la auditoría de seguridad de pago (CASA), que es solo para permisos restringidos.
Cómo se configura está en [publicacion.md](publicacion.md), «YouTube con la app de La Fábrica». Las respuestas a Google van
por correo, contestando el último que mandó `api-oauth-dev-verification-reply@google.com` a la cuenta del proyecto.

## Lo que pidió la revisión (27-nov-2026) y cómo quedó

1. **Los permisos no coincidían.** Google vio en el código `youtube.upload`, `youtube.readonly` y `youtube.force-ssl`,
   y en la consola solo `youtube.force-ssl`. Desde la 0.5.2 la venta pide solo `youtube.force-ssl`, y desde el 30-nov la
   app de La Fábrica tampoco pide otro desde el repo (`permisosDe` en `server/youtube.ts`). `youtube.readonly` solo se pide con
   tu propia app en la copia de desarrollo, para YouTube Analytics en Ideas.
2. **El aviso de privacidad decía 30 días.** Las políticas piden borrar en 7 días naturales lo de YouTube al desconectar
   o cuando alguien lo pide (III.D.2.3 y III.E.4.g). La Fábrica ahora lo borra al momento (`olvidarCanal`): el canal y el
   registro de lo subido, en `data/youtube.json` y en los Shorts (`data/redes/youtube.json`). El aviso
   (`lafabrica.invalid/privacidad#youtube`, con su resumen en inglés en `#google-en`) dice eso y el plazo de 7 días.
3. **Un video nuevo** que enseñe todo lo que hace `youtube.force-ssl`, con cada cambio visto en YouTube Studio.

## Guion del video

Se graba con La Fábrica que se vende, con la clave de prueba, sin cortes, en 1080p: la primera versión después de la
0.5.2, que es la que borra lo de YouTube al desconectar (lo que dicen el aviso y la respuesta). Se sube a YouTube
como **No listado**. Google lee inglés: pon un texto corto en inglés en pantalla en cada escena (abajo, entre comillas).
Prepara antes un video largo horizontal ya terminado en La Fábrica, con su miniatura, y un vertical en la cola de redes.

1. **La app y el aviso.** La Fábrica abierta, y `lafabrica.invalid/privacidad#google-en` en el navegador.
   «La Fábrica, a desktop app. Privacy policy: lafabrica.invalid/privacidad»
2. **Conectar el canal.** Opciones → YouTube → «Conectar canal». En la pantalla de Google, haz zoom a la barra de
   direcciones para que se lea el `client_id` del proyecto `sloth-515321`. Si Google junta los permisos, pulsa en la
   flecha para verlos completos: debe salir uno solo, «Ver, editar y borrar de forma permanente tus videos…». Acepta.
   «OAuth consent screen: one scope, youtube.force-ssl»
3. **Subir y programar un video largo.** Mis videos → «Revisar YouTube» → «Revisar y programar YouTube»: título,
   miniatura, «Fecha y audiencia» con una fecha futura, «Título y miniatura revisados», «Programar 1 video». Espera a que
   termine la barra. «videos.insert + thumbnails.set: upload as private, scheduled»
4. **Verlo en YouTube Studio.** Contenido: el video privado, con la fecha programada y la miniatura que pusiste.
   «Result in YouTube Studio»
5. **Mover la fecha.** En La Fábrica cambia el ritmo de publicación y pulsa «Pasar al ritmo nuevo». Recarga YouTube Studio:
   la fecha cambió. «videos.update: reschedule the publish date (needs force-ssl)»
6. **Ver el estado.** En La Fábrica, el video sale «Programado» (lo lee de YouTube). «videos.list: read upload status»
7. **Un Short y quitarlo.** Activa YouTube Shorts en Redes → Cuentas y deja que suba el vertical de la cola. En YouTube
   Studio → Shorts, sale privado y programado. En la cola de La Fábrica pulsa «Quitar»: recarga Studio y ya no está.
   «videos.delete: removing a not-yet-published Short from La Fábrica's queue deletes it from YouTube»
8. **Sugerencias (opcional).** En la revisión, «Sugerencias IA»: La Fábrica busca videos públicos del tema.
   «search.list: public videos for title suggestions»
9. **Desconectar.** Opciones → YouTube → «Conexión y ayuda» → «Desconectar canal». Abre
   `myaccount.google.com/permissions`: La Fábrica ya no aparece. «Disconnect: token revoked and YouTube data deleted at once»

La Fábrica no usa calificaciones, comentarios ni subtítulos: el video no los enseña, y la respuesta lo dice.

## Respuesta a Google

Contesta en el mismo hilo (no en uno nuevo) con el enlace del video, el aviso y la clave de prueba, que está en el correo
«Tu clave de La Fábrica» que recibió `soporte@lafabrica.invalid` (no la pongas en el repo, que es público). Texto base, en inglés:

> Hello Third-Party Data Safety Team,
>
> Thank you for the review of project sloth-515321 (918300411652). We have addressed the three points:
>
> 1. Scope discrepancy: the app now requests exactly one scope, https://www.googleapis.com/auth/youtube.force-ssl,
>    which is the only scope configured in Data Access. La Fábrica 0.5.2 (released November 26) and later no longer request
>    youtube.upload or youtube.readonly; the code is public at
>    https://github.com/kaffa19cod/Sloth/blob/main/server/youtube.ts (permisosDe).
> 2. Why youtube.force-ssl and not a narrower scope: La Fábrica uploads videos with their thumbnail (videos.insert,
>    thumbnails.set), schedules and later changes their publish date (videos.update), reads their upload status
>    (videos.list) and deletes a not-yet-published Short when the user removes it from La Fábrica's queue (videos.delete).
>    videos.update and videos.delete do not accept youtube.upload or youtube.readonly, so force-ssl is the narrowest
>    scope that covers these features. La Fábrica never reads or modifies ratings, comments or captions.
> 3. Account deletion and data retention: La Fábrica stores YouTube data only on the user's computer. When the user clicks
>    "Desconectar canal", it revokes the token and immediately deletes all YouTube data (always within 7 calendar days).
>    Deletion requests to soporte@lafabrica.invalid are handled within 7 calendar days. Updated privacy policy:
>    https://lafabrica.invalid/privacidad#youtube (English summary: https://lafabrica.invalid/privacidad#google-en).
>
> New demo video (unlisted): VIDEO_LINK
>
> Test access: download La Fábrica from https://api.lafabrica.invalid/descargar (macOS: add ?so=mac), open it and paste the
> test key TEST_KEY in Options (Opciones), "Tu clave" (no payment or phone verification needed). Then: Options
> (Opciones) → YouTube → "Conectar canal".
> Long videos: My videos (Mis videos) → "Revisar YouTube" → "Revisar y programar YouTube". Shorts: Social (Redes) →
> Accounts (Cuentas) → YouTube Shorts. Disconnect: Options → YouTube → "Conexión y ayuda" → "Desconectar canal".
>
> Best regards,
> Vancci (La Fábrica)
