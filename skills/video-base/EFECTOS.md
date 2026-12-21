# Efectos de sonido: la línea `Efectos:`

Los golpes, acordes y cortinillas que un estilo pone bajo las voces en los momentos de su guion. Son nuestros: se
componen aquí con instrumentos sintetizados (`scripts/sintesis.py`), sin muestras de nadie, y se guardan hechos en
`sonidos/` (los comunes) o en los `sonidos/` de cada estilo (los suyos). Hacer un video no los compone: solo los mezcla
con FFmpeg (`scripts/efectos.py`).

## La línea

El usuario los elige en el compositor, en las cards con `"efectos": true` (`lineaEfectos` de Sloth):

- Sin la línea: **normales**, como los marca el estilo.
- `Efectos: bajos`: 6 dB menos cada uno.
- `Efectos: apagados`: el video sale como sin efectos, igual que antes de tenerlos.

## La mezcla

`efectos.py <voz> <marcas.json> <salida.wav> [--nivel normales|bajos]`, o `mezclar()` desde Python. Cada marca dice qué
sonido, en qué segundo y cuántos LU bajo la voz queda cuando nadie habla. Cuando hablan, el compresor lo aparta unos
8 dB más, con la voz de llave (la misma receta que `musica.py`). La salida va sin masterizar: el estilo la pasa por
`masterizar.mjs` (−14 LUFS, −1 dBTP) y así el volumen final de las redes no cambia. Con efectos, masteriza a
`--pico -1.5` y codifica el AAC a 320k: a 192k, una orquesta subió el true peak 3 dB al comprimir.

Medido en una frutinovela de prueba: un golpe donde nadie habla, a −3 LU, suena casi tan fuerte como la voz, y
cuando ella entra baja de 10 a 20 dB. Lo que va debajo de lo que se dice (cortinilla, suspenso), de −6 a −9 LU.

## Los sonidos

| Sonido | Dónde | Qué es |
|---|---|---|
| `revelacion` | `sonidos/` | El golpe del secreto: «tan, tan, taaan», 3,8 s; el largo cae a los 0,64 s |
| `suspenso` | `sonidos/` | El acorde disminuido que corta a una cara de sorpresa, 2,6 s |
| `cortinilla`, `cierre` | `frutinovela/sonidos/` | El paso entre escenas y el tema del «continuará», de telenovela |

Cómo se compone cada uno, en el `componer.py` de su carpeta; su licencia, en su `LICENCIAS.md`. Para otro sonido,
compónlo con `sintesis.py` en el `componer.py` de donde vaya, guárdalo hecho (`.ogg`) y anota su renglón aquí y en su
`LICENCIAS.md`. Nada sacado de programas, discos ni bibliotecas que no dejen vender.
