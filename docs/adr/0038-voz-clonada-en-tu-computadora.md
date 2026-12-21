# Clonar tu voz gratis en tu computadora, con Chatterbox

Fecha: 2026-12-21

## Contexto

La comunidad pidió poder clonar su voz sin pagar. Hasta ahora clonarla costaba: en Fish Audio o ElevenLabs con su
saldo o su plan, o en Voices Cloning con los créditos de Sloth (ADR 0018). Para hacerlo en la computadora de cada quien
hace falta un modelo abierto que haga tres cosas: hablar bien español, clonar una voz con unos segundos de grabación y
tener una licencia que deje vender Sloth.

| Modelo | Licencia del modelo | Español y clonación |
| --- | --- | --- |
| Chatterbox multilingüe (Resemble AI) | MIT, código y pesos | 23 idiomas con español; clona con unos 10 s |
| F5-TTS | Código MIT, pesos CC-BY-NC | Clona bien, pero los pesos no dejan uso comercial |
| XTTS v2 (Coqui) | Coqui Public Model License, no comercial | Clona en español; Coqui cerró y su licencia no deja vender |
| OpenVoice v2 | MIT | Copia el timbre sobre otra voz base (MeloTTS): en español suena menos a la persona |

## Decisión

- **Chatterbox multilingüe**, `chatterbox-tts` 0.1.7 con su modelo `t3_mtl23ls_v2` (`ResembleAI/chatterbox` en
  Hugging Face). Es el único de los cuatro que habla bien español, clona sin entrenar y deja vender. Le pone a lo que
  genera una marca de agua que no se oye (Perth): se dice en Opciones y se deja así.
- **Opcional.** No viene con Sloth. Opciones → Voz e imágenes → «Clonar tu voz gratis» explica cuánto baja y qué pide,
  y lo baja en la misma fila que los requisitos (`encolar`, `server/requisitos.ts`), con su avance. Se quita con un
  clic y libera todo, menos las voces de cada quien.
- **Un entorno aparte.** Chatterbox pide transformers 5 y el Python de Sloth lleva el 4 por WhisperX. Si el Python de
  Sloth ya tiene torch, el entorno lo reusa (`venv --system-site-packages`) y no lo baja otra vez. Si no, baja su
  propio Python y su torch: con CUDA si hay una NVIDIA que aguante (`aguantaCuda`), y si no, el de CPU. Se instala
  `chatterbox-tts` sin sus dependencias y luego se instalan las suyas sin gradio. Gradio solo sirve para su demo y pesa
  cientos de MB.
- **Entra por donde se elige la voz.** Las voces son `local:<id>`. Salen en el menú «Voz», en la línea `Voz:` y en el
  MCP como cualquier otra. Ningún estilo se toca uno por uno.
- **Nunca deja sin voz.** Cada voz local guarda de respaldo la que estaba elegida antes. Si Chatterbox no está
  instalado o falla, la voz sale con esa. El trabajo lleva el `aviso` y el agente se lo dice al usuario. Sin respaldo,
  el agente le pide la voz, como con cualquier motor sin conectar.
- **Tu voz es tuya.** La grabación se guarda en `data/voz/locales/` y no sale de la computadora. `data/` no entra al repo.

## Medido (21-dic-2026, Windows 11, Intel Core 5 210H, RTX 3050 de 6 GB, 16 GB de RAM)

- Descarga: el modelo pesa 3,2 GB y los paquetes unos 0,4 GB. Reusando el torch del Python de Sloth, eso es todo.
  Si no hay torch, se suman unos 3,4 GB con NVIDIA o unos 0,3 GB sin ella.
- Con la NVIDIA: cargar el modelo tarda unos 35 s la primera vez y usa 3,7 GB de su memoria. Luego 21,9 s de voz
  salen en 24,5 s, más o menos lo que dura.
- Sin GPU: usa 5,2 GB de RAM y 20,9 s de voz salen en 132 s, unas 6 veces lo que dura. Un minuto de voz tarda unos 6 o
  7 minutos.
- Una voz sintética de Windows (Helena) sirvió de referencia. Whisper transcribió lo generado palabra por palabra igual
  al texto.

## Consecuencias

- Windows x64, Mac con Apple Silicon (su GPU, `mps`, con el procesador de respaldo) y Linux x64 o ARM. En Mac con Intel
  no hay torch nuevo, y en Windows con ARM torch no se ha probado: ahí la interfaz dice que no se puede y no ofrece
  bajarlo (`noSePuede`). Mac y Linux no se probaron en una máquina real.
- Si se reinstala el Python de Sloth y desaparece el que el entorno reusaba, la voz local deja de contar como
  instalada y Opciones ofrece bajarla otra vez.
- Si cambia `chatterbox-tts` o sus versiones, hay que probarlo de nuevo. Un aviso de este cambio: desde setuptools 81,
  la marca de agua necesita `setuptools<81` para cargar.
