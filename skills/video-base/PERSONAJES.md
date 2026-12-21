# Los mismos personajes en todas las escenas

Cuando un personaje (una persona, una mascota, una fruta con cara, un muñeco) sale en más de una imagen o clip
generados, cada pedido suelto lo inventa otra vez: otra cara, otra ropa, otro cuerpo, y el video se cae. Todo estilo lo
evita igual, como lo hizo primero la frutinovela: **una hoja por personaje, hecha una vez, que va de referencia en cada
escena donde sale**. Las herramientas de Flow, lo que gastan y qué hacer si fallan están en [FLOW.md](FLOW.md).

## El elenco

Vive en una carpeta `personajes/`: la del video, o una compartida si se reusa (los capítulos de una serie, la mascota
del canal; la frutinovela usa la de la carpeta donde arranca). Lleva `elenco.json` y una hoja por personaje,
`<id>.jpg`. El formato está en la cabecera de [`scripts/personajes.py`](scripts/personajes.py):

```json
{"estilo": "3D animated character, Pixar style",
 "personajes": [{"id": "lola", "nombre": "Lola",
                 "como": "a strawberry with a human body, big green eyes, freckles, wearing a red dress and white sneakers",
                 "voz": "mujer joven, aguda, de la CDMX"}]}
```

- `como`, en inglés: rasgos, ropa, colores y proporciones. Es lo que se pega en cada escena: que alcance para
  reconocerlo sin la imagen.
- `foto`: la imagen que manda el usuario (`Imagen adjunta:`, regla de [LEEME.md](LEEME.md)); la hoja sale de ella.
- `hoja`: una ya hecha, de otro video del mismo elenco; se usa tal cual. Antes de inventar a alguien, mira si ya está.

## La hoja

Un solo personaje, de cuerpo entero, de frente, de pie, con su ropa, sobre un fondo liso claro y sin texto. Varias
vistas en una imagen no: el modelo repite las viñetas en la escena.

    python -B -X utf8 <base>/scripts/personajes.py hojas <elenco> --con "<lo de la línea Imágenes:>" [--estilo "…"]

La hace con Flow (o ChatGPT) solo si no está o si cambió su `como`, su `foto` o el `estilo`; las imágenes de Flow no
gastan créditos. Es lo mismo que `generar_imagen` con el prompt `HOJA` del script, en `9:16` y con la `foto` en
`referencias`, si prefieres pedirla tú. **Míralas** juntas (`node <base>/scripts/hoja.mjs <elenco>
revision/personajes.png`): si una no se parece a su `como`, corrige el `como` y vuelve a correrlo. Una hoja mala se
copia en todas las escenas.

## Cada escena

- **Imagen** (un cuadro, una ilustración): `referencias` con las hojas de quienes salen, y el lugar si lo hay: cuatro
  como mucho. Al final del prompt, el `pie` de esos personajes (`personajes.py pie <elenco> <id>…` lo escribe y dice
  las rutas): quién es cada referencia, con su `como`, y que salgan iguales. El modelo no sabe quién es «Lola»:
  nómbralos por cómo se ven y dónde está cada uno.
- **Clip**: lo fiable es **partir de un cuadro**: arma la imagen de la escena como arriba (gratis) y anímala con
  `primerCuadro`. El prompt del clip vuelve a decir quién es quién y que no cambien (`pie` con `primer_cuadro`). Sin
  cuadro, `referencias` con las hojas (Veo, 3; Omni 1.2 Flash, 10; Google Vids, 3, que en el prompt son «Imagen 1»…);
  Meta Muse solo parte de `primerCuadro`.
- **El clip que sigue al anterior** parte de su último cuadro: los personajes ya vienen en él.
- **La portada** lleva las hojas del protagonista (o cuadros del video) en `--ref` de `portada_ia.py`.
- **Antes de gastar**, mira todos los cuadros en una hoja de contacto: si alguien cambió de cara o de ropa, o salió con
  texto, pide ese cuadro otra vez con el intento fallido en `referencias` y solo esa corrección. No gasta. Un clip mal,
  repítelo una vez con el prompt corregido; repetir gasta otra vez.
- **Lo que dicen**: con la `voz` del elenco en el prompt de cada clip, cada personaje suena igual en todos.

## En un estilo con `hacer.py`

El agente escribe `personajes/elenco.json` en la carpeta del video y cada plano generado nombra a quienes salen
(`"personajes": ["lola"]`). El script del estilo usa `personajes.py` como librería: `revisar` en `--revisa` (antes de
gastar), `hacer_hojas` antes del primer pedido, `referencias` y `pie` en cada uno, y la huella de las hojas en el id de
cada pedido, para que cambiar un personaje vuelva a pedir sus escenas. Así lo hace `motion-graphics`
(`scripts/material.py`).
