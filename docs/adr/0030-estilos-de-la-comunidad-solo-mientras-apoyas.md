# Los estilos de la comunidad solo están en tu computadora mientras apoyas

Fecha: 2026-11-28

## Contexto

Instalar un estilo de la tienda ya era de quien apoya: el cobro solo le da el paquete a esa persona. Pero al acabarse el
apoyo, su card se cerraba (`Card.bloqueada`) y su skill se quedaba en el disco: en `<app>/skills`, enlazada en
`~/.claude/skills`, donde la sigue usando Claude Code fuera de La Fábrica. Además, «O guárdalo como archivo» la sacaba a
Descargas como `.sloth-estilo`, que se volvía a importar como un estilo propio, sin candado. También dejaban copias el
respaldo (ADR 0020) y `data/skills-tuyas` al ponerla al día o borrarla.

El creador pidió que vivieran «en la RAM». Eso no se puede: Claude, Codex y los scripts de los estilos (Python,
Remotion) solo trabajan con archivos en el disco. Los estilos oficiales de La Fábrica siguen gratis y en el instalador, y
también los que cada quien hace con «Nuevo estilo».

## Decisión

- **En el disco solo mientras apoyas** (`server/estilos-apoyo.ts`). Cuando el cobro dice que ya no apoya (`sinApoyo`), su
  skill se borra sin copia, con sus enlaces de Claude y Codex y lo que guardaron de ella en `data/skills-tuyas` las
  versiones de antes. Su card se queda con candado, y también los videos hechos con él. Si un hilo suyo está trabajando,
  se espera a que acabe.
- **Vuelve sola:** al apoyar otra vez se baja de su publicación, al saberse que apoya y antes de abrir un hilo con él.
- **Solo La Fábrica lo encuentra:** su skill se queda en `<app>/skills`, sin enlace en `~/.claude/skills` ni en las carpetas
  de Codex (`skillsDeLaTienda` en `server/skills.ts`), y La Fábrica le da su ruta al agente del hilo (`skillRef`, `conSkill`);
  Claude la recibe así en vez de `/<skill>`. A su lado sigue `video-base`, que los estilos buscan en `../video-base`. Así
  el Claude Code de cada quien, fuera de La Fábrica, no la encuentra por su nombre.
- **No sale de aquí:** ni como archivo (`/api/estilos/<card>/archivo` lo rechaza y el botón no sale), ni en el respaldo
  (viaja solo su card), ni como copia al ponerlo al día o borrarlo.
- Esto limita lo que dicen el ADR 0017 (todo estilo tuyo sale como archivo) y el ADR 0020 (el respaldo lleva tus estilos
  enteros) para los estilos instalados de la tienda.

## Consecuencias

- Lo que alguien le cambió a un estilo de la comunidad se pierde al acabarse el apoyo. Al volver le llega el de la tienda.
- Si su autor lo quitó de la tienda, o pide una Fábrica más nueva, no vuelve. Su card dice por qué al abrir un hilo.
- No es un candado completo. Mientras apoya, quien quiera puede copiar la carpeta, o pedirle al agente que la imprima.
  Si deja de apoyar y no vuelve a abrir La Fábrica, su skill sigue en `<app>/skills` hasta que la abra: para usarla fuera
  de La Fábrica tiene que saber dónde está. Una variante
  hecha con «Nuevo estilo» a partir de uno de la comunidad es suya y no se cierra. Un `.sloth-estilo` que ya sacó antes
  de esto se sigue importando.
