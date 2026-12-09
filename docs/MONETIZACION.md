# Gratis hoy, extras de pago mañana

La Fábrica parte de Sloth (MIT, de Vancci). Sloth era gratis pero cerraba varias cosas para quien no pagaba su «apoyo».
En La Fábrica **todo está abierto**. Este documento dice dónde estaba cada cobro, cómo quedó apagado y cómo usar esa
misma maquinaria para cobrar extras nuevos más adelante.

## Los dos interruptores

Todo lo cerrado se decidía en dos sitios, y cada uno tiene ahora su interruptor:

| Dónde | Interruptor | Hoy | Qué hace |
| --- | --- | --- | --- |
| La app (`shared/cobro.ts`) | `COBRAR` | `false` | Esconde el recordatorio de apoyar, los botones de pago de Opciones (la sección pasa a llamarse «Cuenta»), el fondo y la rifa de la comunidad, y nunca cierra lo instalado de la comunidad por falta de apoyo. |
| El servidor (`licencias/wrangler.jsonc`) | `TODO_GRATIS` | `"1"` | `gratis()` en `licencias/src/base.ts`: `apoya()`, `apoyaHoy()` y `apoya()` de la comunidad dicen que sí a todos. Lo prueba `licencias/src/gratis.test.ts`. |

Con los dos así no hay nada de pago. Para volver al modelo de Sloth tal cual: `COBRAR = true`, `TODO_GRATIS: "0"`, y
poner los secretos de pago (abajo).

## Lo que estaba cerrado y cómo quedó

| Qué | Dónde se cerraba | Ahora |
| --- | --- | --- |
| Recordatorio de «Apoyar» cada tantos inicios | `web/src/main.tsx` → `Recordatorio` (`web/src/Licencia.tsx`) | No sale (`COBRAR`). |
| Opciones → Apoyo: apoyar, renovar, cancelar | `SuscripcionOpciones` (`web/src/Licencia.tsx`), `web/src/Opciones.tsx` | Se llama «Cuenta» y solo muestra tu clave de la comunidad (`COBRAR`). |
| Instalar estilos de la comunidad (tienda) | `licencias/src/comunidad.ts` (402 `SOLO_APOYO`), `licencias/src/tienda.ts` (`sinApoyo`), invitación en `web/src/Tienda.tsx` (`ApoyarParaInstalar`) | Todos instalan (`TODO_GRATIS`). |
| Estilos instalados que se cierran y borran al dejar de apoyar | `server/index.ts` (`sinApoyo`), `server/estilos-apoyo.ts`, `web/src/SinApoyo.tsx`, `Card.bloqueada` | Nunca se cierran (`COBRAR`). |
| Modelos 3D de la comunidad | `licencias/src/comunidad.ts` (`SOLO_APOYO_MODELO`), `server/modelos3d-comunidad.ts` | Todos los usan (`TODO_GRATIS`). |
| Dictado (Deepgram) | `licencias/src/dictado.ts` (`SOLO_APOYO`), `web/src/Dictado.tsx` | Abierto (`TODO_GRATIS`). Cuesta: lo pagan tus llaves `DEEPGRAM_API_KEY*`, con el tope por día que ya trae. |
| Subir a YouTube con la app de Google de la marca | `licencias/src/youtube.ts` (`puede`), `server/youtube.ts` | Abierto (`TODO_GRATIS`) si pones `YOUTUBE_CLIENT_ID` y `YOUTUBE_CLIENT_SECRET`; sin ellos cada quien usa su propia app de Google. |
| App del celular solo para quien apoya | `licencias/src/celular.ts` (`CELULAR_SOLO_APOYO`), `movil/src/candado.ts` | Abierta (`TODO_GRATIS` gana a `CELULAR_SOLO_APOYO`). |
| Versiones nuevas 7 días antes para quien apoya | `licencias/src/descargas.ts` (`ANTICIPO`) | Todos las reciben el mismo día (`apoya()` dice que sí). |
| Fondo de la comunidad (reparto de lo cobrado a quien crea estilos) y rifa | `web/src/Fondo.tsx`, `web/src/Rifa*.tsx`, `licencias/src/fondo.ts`, `licencias/src/rifa.ts` | Escondidos (`COBRAR`): salen de lo que pagan quienes apoyan. |
| Voces de Voices Cloning | `licencias/src/voz.ts`, `VOZ_SOLO_CREADOR` | Sin cambio: no es un candado sino créditos de un socio que se pagan. Con `VOZ_SOLO_CREADOR: "1"` solo las usa el creador; para abrirlas, tu llave de socio `VOICES_PK_LIVE` y `VOZ_CREDITOS` por persona. |

Los cobros siguen en el código, dormidos: Stripe (`licencias/src/stripe.ts`), Mercado Pago y NOWPayments
(`licencias/src/index.ts`), los planes (`licencias/src/planes.ts`), la escalera de precios (`escalera.ts`) y la licencia
firmada (`server/licencia.ts`). Sin sus secretos no se ofrece ninguno.

## Poner tu servidor

La app habla con un Worker de Cloudflare (`licencias/`) para la comunidad, las cuentas, el dictado y las descargas.
Mientras no lo despliegues, esas partes no responden; lo demás (hilos, agentes, videos) funciona igual.

1. Compra o elige tu dominio y cambia `lafabrica.invalid` por él en todo el repo (por ejemplo, `api.tudominio.com`).
   La dirección principal está en `shared/cobro.ts` (`COBRO`).
2. En `licencias/wrangler.jsonc`, crea tu base D1 y tu bucket R2 y pon sus nombres e ids (los de ahora son de la
   cuenta de Sloth). Aplica las migraciones: `npm run licencias -- d1 migrations apply <tu-base> --remote`.
3. Crea una llave Ed25519 nueva: la privada va al secreto `FIRMA` y la pública reemplaza a `PUBLICA` en
   `server/licencia.ts` (con la de Sloth, tu servidor no podría firmar licencias que la app acepte).
4. Pon el secreto `ADMIN` (tu llave de creador; en tu computadora, en `%APPDATA%\lafabrica\licencias\admin.txt`), y
   los opcionales: `DEEPGRAM_API_KEY`, `YOUTUBE_CLIENT_ID`/`YOUTUBE_CLIENT_SECRET`, `VOICES_PK_LIVE`, y `RESEND_API_KEY`
   con `CORREO_DE`/`CORREO_RESPUESTA` de tu dominio para los correos.
5. Para la app del celular (`.github/workflows/celular.yml`), tus propias llaves en los secretos de GitHub: un par para
   firmar las actualizaciones (la privada en `SLOTH_CELULAR_ACTUALIZACIONES`, el certificado en
   `movil/certificados/certificate.pem`) y un keystore de Android (`SLOTH_ANDROID_KEYSTORE` en base64 y
   `SLOTH_ANDROID_CLAVE`, alias `sloth`). Sin ellos, el job `apk` de cada PR que toca `movil/` o `shared/` falla.
6. Despliega: `npm run licencias -- deploy`. La lista completa de secretos está en la cabecera de
   `licencias/wrangler.jsonc`, y los pasos de publicación en `docs/agents/publicacion.md`.

## Cobrar un extra nuevo

La forma más corta reusa lo que ya hay: quien paga tiene una licencia con `plan` de apoyo, y `apoya()` lo sabe.

1. **Decide qué es de pago** y ciérralo en el servidor, nunca solo en la app: en su ruta del Worker, responde
   `402` si `!(await apoya(req, env))` (como `licencias/src/dictado.ts` o `licencias/src/youtube.ts`). Para lo de la
   comunidad, `apoya(yo, env)`.
2. **Deja abierto lo de hoy.** `gratis()` abre todo. Para cobrar solo lo nuevo, no apagues `TODO_GRATIS`: añade al
   Env una variable para tu extra (por ejemplo `EXTRA_X_DE_PAGO: "1"`) y en su ruta pregunta por el pago real sin pasar
   por `gratis()`. Lo de siempre sigue gratis.
3. **En la app**, pon `COBRAR = true` para que vuelvan «Apoyo», el botón de pagar y la invitación
   (`ApoyarParaInstalar` en `web/src/Tienda.tsx` es un buen modelo de «esto es de pago: apoya y sigue»). Si solo quieres
   enseñar el extra, usa la respuesta `402` de tu ruta para abrir esa invitación en su sitio, sin tocar `COBRAR`.
4. **Activa un medio de pago**: `npm run stripe` (tarjeta), o los secretos de Mercado Pago o NOWPayments. Los precios
   viven en `PRECIO_MENSUAL` y compañía de `licencias/wrangler.jsonc`, y los nombres de cada cobro en
   `NOMBRE_DE_PAGO` (`licencias/src/index.ts`, sin acentos: Mercado Pago los rechaza).
5. **Pruébalo** con `npm test`: `licencias/src/gratis.test.ts` comprueba los dos modos; añade el de tu extra.

## Lo que aún dice Sloth por dentro

Lo visible ya dice La Fábrica. Por dentro quedan nombres que nadie ve y que cambiar rompería cosas sin ganar nada:
variables de entorno (`SLOTH_SKILLS`, `SLOTH_URL`…), las cabeceras `x-sloth-clave`/`x-sloth-equipo`, el formato de la
clave (`SLOTH-XXXX-…`), `window.sloth`, el nombre del Worker y su base (`sloth-licencias`), archivos como
`skills/video-base/scripts/sloth.py` y nombres en el código (`deSloth`, `SlothWeb`). La carpeta de datos, el instalador
y el id de la app sí cambiaron (`lafabrica`, `LaFabrica-Setup`, `LaFabrica.App`), para no chocar con una Sloth instalada
en la misma computadora. El logo (`web/public/icon.svg`, `assets/`, `movil/assets/`) es provisional.
