# Leer el grupo de WhatsApp de Sloth

Lee esto si te piden algo de lo que se escribe en el grupo de WhatsApp de la gente de Sloth: un sorteo entre quienes
respondieron, de qué se quejaron esta semana, qué piden. La Sloth del creador lo guarda sola (`server/vigia-whatsapp.ts`,
ADR 0037). Usa WhatsApp Web en su propio Edge, vinculado una vez con el QR, abre el grupo cada 30 minutos y guarda cada
mensaje con texto, también los del creador. Al vincularse guardó el historial que el celular le pasó (unos meses); lo
anterior no está.

## Pedirlos

A la Sloth instalada, en `http://localhost:4848`. Si está cerrada, lee el archivo (abajo).

```bash
curl -s -X POST http://localhost:4848/api/vigia/whatsapp/leer      # guarda ya lo último; la primera vez, minutos
curl -s "http://localhost:4848/api/vigia/whatsapp/mensajes?desde=2026-12-01&buscar=sorteo"
```

`mensajes` acepta:

- `desde` y `hasta`: `2026-12-01` (el día entero, en la hora de esta computadora) o milisegundos.
- `buscar` en el texto y `autor`, sin importar acentos ni mayúsculas.
- `limite`: 500 de entrada, hasta 5000.

De lo que coincide da los más nuevos, el más viejo primero, y `total` (cuántos coinciden). Si `total` pasa de `limite`,
pide lo anterior con `hasta`. Trae también `guardados`, `primero` y `ultimo`, de todo lo guardado. Cada mensaje lleva
`fecha` («2026-12-17 10:32», la hora de esta computadora), `cuando` (milisegundos), `autor` (el nombre o el teléfono,
como lo enseña WhatsApp), `texto` y `tuyo: true` si es del creador.

Con Sloth cerrada, todo está en `%LOCALAPPDATA%\Programs\sloth\app\data\whatsapp\mensajes\<grupo>.json`, un mensaje por
renglón y con `cuando` en milisegundos. Solo léelo: lo escribe Sloth.

## Lo que no hay

- Fotos, audios, stickers, encuestas y reacciones: solo el texto (de una foto, su pie).
- Lo que llega con la computadora apagada se guarda en la siguiente lectura.
- Un `409` o un `error` en la respuesta dice que WhatsApp se desvinculó o no hay grupo. El creador lo arregla en
  Opciones → Voz e imágenes → Vigía de Google, escaneando el código. No lo vincules tú.

Lo del grupo es de la gente: úsalo para lo que te pidieron, y no lo copies al repo ni a otro lado.
