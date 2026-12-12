# De dónde sale Sloth

Los proyectos de otros en que se apoya Sloth, dónde vive cada uno aquí y hasta dónde se revisó lo nuevo. Al pedir «qué
actualizaciones nos faltan», se recorren **todos**, no solo T3 Code. Lo que se revisa es su código y sus notas de
versión; nada de fuera se ejecuta. Al terminar una ronda, actualiza la última columna.

| Proyecto | Dónde en Sloth | Cómo ver lo nuevo | Revisado hasta |
|---|---|---|---|
| T3 Code (`pingdotgg/t3code`) | Los adaptadores de `server/` (Claude, Codex, OpenCode, ACP, Pi, Cursor, Muse) y el navegador de `electron/` | Su **nightly**, con `git log` y `git show` sobre un clon, sin checkout | `v0.1.16-nightly.20261211.6055` |
| useapi (`useapi/google-flow-api`, `google-vids-api`, `muse-api`) | `server/flow/`, `server/flow/vids.ts`, `server/meta/` | Sus commits y su documentación: dicen qué cambia en las páginas de Google y Meta | 10-dic-2026, 27-nov y 27-nov |
| FreeLLMAPI (`tashfeenahmed/freellmapi`) | `server/freellmapi.ts`, `server/otra-api.ts`, `server/acceso.ts` | Sus commits (rutas, llaves, códigos de error) | 11-dic-2026 (escritorio 0.16.71) |
| Los programas de los agentes | `server/agentes.ts` (Grok, Pi, Gemini CLI, SDK de Cursor, Antigravity, omp) y `package.json` (SDK de Claude, Codex, cliente de OpenCode) | `npm view <paquete>`, sus releases y, sin notas, comparar el paquete | 11-dic-2026 |
| Librerías y programas fijados | `package.json`, `scripts/compilar.mjs` (`ELECTRON_MAC12`), `server/web.ts` (cloudflared y sus huellas), `server/requisitos.ts` (Python, FFmpeg, torch, WhisperX, Parakeet), las `plantilla/package.json` de los estilos (Remotion) y `movil/package.json` (Expo) | Notas de versión, `npm audit` y los avisos de Dependabot del repo | 11-dic-2026 |
| Servicios de fuera | `server/voz/apis.ts` (Fish Audio, ElevenLabs, Groq, Deepgram, AI Studio), `server/redes/` (Graph API, YouTube), `licencias/` (Stripe, Mercado Pago, NOWPayments), `movil/src/local/` (API de Claude) | Sus páginas de modelos, precios y retiros | 11-dic-2026 |
| La comunidad | Forks y PR de `Vancci-sloth/Sloth` | `gh api repos/Vancci-sloth/Sloth/forks` y los PR abiertos: solo arreglos sueltos, no su marca | 11-dic-2026 |
| EDITOR V1 de NextPhase | `skills/video-documental` | Fuente cerrada (Skool): solo si el usuario trae la versión nueva | Sin revisar |
| Caliper y TokenEconomizer | El repo aparte del medidor, no este | Sus commits; Caliper pasó de Python a Rust en su 0.27 | Copia del 3-nov-2026 |

## Lo que se dejó atrás a propósito

- **Antigravity 1.5.x** (la CLI `agy`): otras cuentas, login y cuota. Sloth sigue en `agy-acp-server` 1.4.5.
- **three en la plantilla del explicativo** (`^0.180.0`; la app va en 0.187): de la 181 a la 187 cambia cómo se iluminan
  los materiales, y habría que comparar un render antes y después.
- **Python**: la del 1 de diciembre. Desde la del 8, en Mac y Linux las extensiones van aparte y no se ha probado con torch.
- **FFmpeg de Windows 9.0.2** (la 9.1 cambia el codificador AAC), **koffi 3.3** y **onnx-asr 0.12**: nada que se necesite.
- **ElevenLabs `eleven_v3`** y el modelo por defecto de Codex: hay más nuevos, sin confirmar precio ni disponibilidad.
- **Electron 46** y **React Native 0.89** (SDK 59 de Expo): versiones mayores.
- **`tar`** (aviso alto, solo al compilar): su arreglo pide electron-builder 27.

## De T3 Code, lo que no se trajo

Ya están en Sloth: no dormirse mientras algo trabaja, arrastrar un video fuera, mandar con adjuntos subiendo, ↑ para lo
enviado, marcar una imagen adjunta, las imágenes de ChatGPT en el chat, seguir solo al reiniciarse el límite, el ritmo
de los límites y lo que ocupa cada hilo. Fuera, con su razón:

- **Cola de mensajes con Tab** y **costo en vivo**: el usuario los quitó en octubre de 2026.
- **Dictado local** e **interfaz en varios idiomas**: el dictado es parte del apoyo y la interfaz va en español.
- **Sugerir el siguiente mensaje**: gasta una petición más en cada turno.
- **Chat aparte** (`/side`) y **Antigravity 1.5**: trabajos grandes, cada uno por su cuenta.
- **Agentes nuevos por ACP** (Kiro, Kimi, fx, Copilot, Devin, Droid): no se pueden probar sin una cuenta de cada uno.
- **Avisos de memoria y máquina saturada**, **etiquetas de hilos**, **reportar fallos desde el agente**, **buscar dentro
  de los hilos** y **editar desde un mensaje**: poco valor para quien hace videos, o ya hay algo parecido.
- **Claude en Windows, procesos hijos al cerrar un hilo**: el SDK solo da el pid cambiando cómo arranca cada hilo.
