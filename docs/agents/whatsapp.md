# Leer los grupos de WhatsApp de Sloth

Lee esto si te piden algo de lo que se escribe en los grupos de WhatsApp de la gente de Sloth: un sorteo entre quienes
respondieron, de qué se quejaron esta semana, qué piden. La Sloth del creador lo guarda sola (`server/vigia-whatsapp.ts`,
ADR 0037). Usa WhatsApp Web en su propio Edge, vinculado una vez con el QR, abre cada grupo elegido cada 30 minutos y
guarda cada mensaje con texto, también los del creador. De cada grupo guardó el historial que el celular le pasó al
vincularse (unos meses); lo anterior no está.

## Pedirlos

A la Sloth instalada, en `http://localhost:4848`. Si está cerrada, lee los archivos (abajo).

```bash
curl -s http://localhost:4848/api/vigia/whatsapp                   # qué grupos lee y cuánto lleva de cada uno
curl -s -X POST http://localhost:4848/api/vigia/whatsapp/leer      # guarda ya lo último; un grupo nuevo, minutos
curl -s "http://localhost:4848/api/vigia/whatsapp/mensajes?desde=2026-12-01&buscar=sorteo"
curl -s "http://localhost:4848/api/vigia/whatsapp/mensajes?grupo=mejoras&limite=100"
```

`mensajes` acepta:

- `grupo`: solo los grupos cuyo nombre lo lleve, sin importar acentos ni mayúsculas. Sin él, todos juntos.
- `desde` y `hasta`: `2026-12-01` (el día entero, en la hora de esta computadora) o milisegundos.
- `buscar` en el texto y `autor`, sin importar acentos ni mayúsculas.
- `limite`: 500 de entrada, hasta 5000.

De lo que coincide da los más nuevos, el más viejo primero, y `total` (cuántos coinciden). Si `total` pasa de `limite`,
pide lo anterior con `hasta`. Trae también `grupos`: de cada uno, `guardados`, `primero` y `ultimo`. Cada mensaje lleva
`fecha` («2026-12-17 10:32», la hora de esta computadora), `cuando` (milisegundos), `grupo`, `autor` (el nombre o el
teléfono, como lo enseña WhatsApp), `texto` y `tuyo: true` si es del creador.

Con Sloth cerrada, cada grupo está en `%LOCALAPPDATA%\Programs\sloth\app\data\whatsapp\mensajes\<grupo>.json`, un mensaje
por renglón y con `cuando` en milisegundos. Solo léelos: los escribe Sloth.

## Lo que no hay

- Fotos, audios, stickers, encuestas y reacciones: solo el texto (de una foto, su pie).
- Lo que llega con la computadora apagada se guarda en la siguiente lectura.
- Un `409` o un `error` en la respuesta dice que WhatsApp se desvinculó o no hay grupos. El creador lo arregla en
  Opciones → Voz e imágenes → Vigía de Google, escaneando el código. No lo vincules tú, ni elijas ni quites grupos.

## Sacar a alguien (solo si el creador lo pide)

Se hace en WhatsApp Web con el perfil de la vigía (`data\whatsapp\perfil`), sin que la vigía esté leyendo: un proceso a la vez.

- De un grupo: info del grupo → «Administrar todos» → lupa «Buscar miembros» → su casilla → «Quitar a 1 del grupo» →
  «Quitar». La primera casilla de la lista marca a todos: comprueba que el pie diga «1 seleccionado».
- De la comunidad y todos sus grupos (Avisos incluido): Comunidades → Sloth → Información → «Ver todos» → buscar → clic
  en su fila → «Quitar de la comunidad».
- Sus mensajes solo se borran para todos los primeros días; después WhatsApp ofrece nada más «Eliminar para mí».

Lo de los grupos es de la gente: úsalo para lo que te pidieron, y no lo copies al repo ni a otro lado.
