# Tienda de perfil: administrar banner, tema y decoraciones desde el servidor

Documento de traspaso. Describe qué hace hoy el código y qué falta construir en el Worker (`licencias/`) para cambiar la
tienda **sin publicar la app**. Las rutas actuales del perfil están en [`agents/perfil-api.md`](agents/perfil-api.md).

Nada de lo marcado como **propuesta** está implementado. Las medidas y los topes propuestos no están medidos.

## Antes de empezar

1. **Las dos copias del servidor ya están unidas** (6-dic-2026) en el `licencias/` de este repo: el de producción, con
   las decoraciones y la tienda de perfil (migraciones `0040`–`0044`).
2. **No está comprobado que producción tenga la tienda.** Para publicarla: migraciones pendientes (`0040`–`0044`) y
   después el despliegue (`agents/publicacion.md`).
3. `licencias/wrangler.jsonc` apunta a la cuenta de Cloudflare y al dominio de producción: hace falta acceso a esa cuenta.
4. El repo está pensado como público (`.gitignore`): ninguna llave en archivos versionados. En local van en
   `licencias/.dev.vars`, ya ignorado.

## 1. Qué se puede cambiar hoy desde el servidor

| Qué | ¿Desde el servidor? | Dónde está |
| --- | --- | --- |
| Imagen del banner (avatar) | **La app ya la lee; el Worker no la manda.** | `ColeccionPerfil.portada` → `PortadaTienda.tsx` |
| Imagen del banner (efectos) | Igual | `ColeccionPerfil.portadaEfectos` |
| Imagen por defecto | No | `web/public/estudio-castillo.webp` y `estudio-modelos-3d.webp` |
| Etiqueta, título, texto, botón | No | fijos en `web/src/TiendaPerfil.tsx` y `PortadaTienda.tsx` |
| Artículos destacados del banner | No | `PORTADA`, `PORTADA_EFECTOS` en `TiendaPerfil.tsx` |
| Colores, velo, botones, brillos | No | `web/src/TiendaPerfil.css` |
| Categorías (Cielo, Animales…) | No | `TEMAS` en `TiendaPerfil.tsx` |
| Catálogo, nombres y precios | No (lista compartida: pide desplegar el Worker **y** publicar la app) | `DECORACIONES`, `EFECTOS_PERFIL` en `shared/redes-perfil.ts` |
| Dibujo y movimiento | No | `AdornoAvatar.tsx` + `TiendaPerfil.css`; `EfectoPerfil.tsx` + `EfectoPerfil.css` |
| Saldo, compras, favoritas | Sí (se guardan en D1) | `coleccion()` en `licencias/src/comunidad.ts` |

En resumen: **hoy no se puede poner un tema de Navidad desde el servidor.** Solo está preparado el hueco de las dos
imágenes: `coleccion()` devuelve `saldo`, `propias` y `favoritas`, y no hay tabla, ruta ni pantalla para el banner.

Para que la imagen funcione basta con que `GET /comunidad/decoraciones` incluya `portada` y `portadaEfectos` (URL
`https` o `data:image/…;base64,…`). La app no la valida: la pone en un `<img>`; si falla la carga, vuelve a la de casa.
Admite PNG, JPG, WebP y GIF (también animados). **No admite video.** La validación tiene que hacerla el Worker.

## 2. Decoraciones con SVG, imagen o video

### Qué admite el código hoy

- **Decoración de avatar y efecto de perfil:** solo SVG escrito en React dentro de la app. El tema del perfil guarda un
  `id`, y `temaValido()` descarta cualquier `id` que no esté en las listas de `shared/redes-perfil.ts`. No hay forma de
  cargar un archivo.
- **Foto y banner de cada usuario** (otra cosa, ya funciona): PNG, JPG, WebP o GIF, 10 MB. El GIF se guarda con un
  cuadro quieto aparte. Sin SVG ni video.
- **Subida a la comunidad** (`PUT /comunidad/archivo`): PNG, JPG, WebP, GIF (10 MB), MP4, WebM, MOV (50 MB) y estilos.
  **SVG no** (responde 415). Un APNG entra como `image/png`.

### Añadir un dibujo SVG hoy, sin servidor (pide publicar la app)

1. `shared/redes-perfil.ts`: `{ id, nombre, precio }` en `DECORACIONES` (o `ef-…` en `EFECTOS_PERFIL`).
2. `web/src/AdornoAvatar.tsx` (o `EfectoPerfil.tsx`): un bloque `{id === 'navidad' && <>…</>}`. Lienzo `0 0 100 100`
   (efectos: `0 0 100 150`).
3. Colores en `TiendaPerfil.css` (`.adorno-avatar[data-arte='navidad']`) o `EfectoPerfil.css`. Movimiento con las
   clases que ya hay (`gira`, `contra`, `late`, `flota`, `aleteo`; en efectos `efe-*`), siempre con `steps()`.
4. Categoría en `TEMAS`.
5. Desplegar el Worker (valida y cobra con esa misma lista) y publicar la app.

### Formatos recomendados (propuesta)

| Formato | Transparencia | Cuándo | Contra |
| --- | --- | --- | --- |
| SVG animado | Sí | Formas planas, aros, partículas | Seguridad; filtros y muchos nodos gastan CPU |
| WebP animado | Sí | **La opción por defecto** para arte dibujado o renderizado | Pesa más en animaciones largas |
| APNG | Sí | Si el diseñador solo exporta eso | Pesa mucho |
| GIF | Solo 1 bit | Evitar: bordes dentados sobre fondos oscuros | 256 colores |
| WebM VP9 con alfa | Sí | Animaciones ricas o largas | Gasta más CPU; necesita `<video>` y código propio |
| MP4 (H.264) / MOV | **No** (en la práctica, dentro de la app) | Solo el banner, sin transparencia | Taparía la foto |

Medidas y peso propuestos (el Worker debe rechazar lo que pase):

| Pieza | Lienzo | Zona libre | Imagen | SVG | Video (3–4 s, 24 fps, sin audio) |
| --- | --- | --- | --- | --- | --- |
| Adorno de avatar | 480×480 | círculo central transparente de 80 % del ancho (384 px) | 500 KB | 100 KB | 1 MB |
| Efecto de perfil | 600×900 (2:3) | centro legible, poca opacidad | 1,5 MB | 150 KB | 2 MB |
| Banner de tienda | 1920×720 | tema al centro-derecha; la izquierda lleva texto y velo oscuro | 600 KB (quieto), 3 MB (animado) | — | 4 MB |
| Cuadro quieto (`poster`) | igual que su pieza | — | 150 KB, obligatorio en todo lo animado | | |

- El adorno se dibuja al 127 % de la caja de la foto: en el probador la foto ocupa ~79 % del lienzo y en la tarjeta
  ~71 %. Prueba ambos. El SVG de código se sale del lienzo (`overflow: visible`); un archivo no puede: deja el margen dentro.
- El efecto cubre la tarjeta entera, cuyo alto varía: se recorta (`object-fit: cover`), anclado arriba, o abajo si es
  como las llamas (campo `ancla`).
- El banner se recorta (`cover`, `object-position: 70% 50%`), entra con zoom y se mueve con el cursor: nada importante
  en los bordes.

Exportar desde cuadros PNG con transparencia (FFmpeg):

```bash
ffmpeg -framerate 24 -i cuadro_%04d.png -c:v libwebp_anim -loop 0 -quality 80 adorno.webp
ffmpeg -framerate 24 -i cuadro_%04d.png -c:v libvpx-vp9 -pix_fmt yuva420p -auto-alt-ref 0 -b:v 0 -crf 32 -an adorno.webm
```

### Consumo de CPU

- Todo lo que se anima sin fin gasta siempre. El SVG propio va a `steps()` y se pausa en reposo y fuera de la vista
  (`fichasVivas.ts`, `animation-play-state`).
- **Esa pausa no sirve para un `<img>`** (SVG, WebP, APNG, GIF) ni para un `<video>`. En el catálogo, en reposo y fuera
  de la vista hay que mostrar el `poster` y cambiar al animado solo al pasar el cursor.
- Video: `<video muted loop playsInline preload="none" poster>`, `pause()` fuera de la vista (`IntersectionObserver`) o
  con la ventana oculta. Con «reducir movimiento», solo el `poster`.
- Mide antes de aceptar un formato (`agents/rendimiento.md`): una tarjeta con adorno y efecto, y la tienda llena.

### Riesgos de un SVG subido

- Un SVG puede llevar `<script>`, `onload=`, `<foreignObject>`, enlaces externos o entidades XML.
- **Nunca** insertarlo en la página (`dangerouslySetInnerHTML`, `innerHTML`, `<object>`, `<iframe>`): ejecutaría código
  dentro de Sloth, que habla con un servidor local capaz de lanzar agentes y tocar archivos. Solo con `<img>`, que no
  ejecuta scripts ni carga nada externo.
- Abierto directamente por su URL sí ejecuta scripts en el dominio del Worker. Servirlo con
  `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox` y
  `X-Content-Type-Options: nosniff`.
- Al subir: solo el creador; rechazar `<script`, atributos `on*`, `<foreignObject`, `<!DOCTYPE`, `<!ENTITY`,
  `javascript:` y cualquier `href`/`url()` que no sea `#ancla` o `data:image/`.
- Dentro de `<img>` no llegan las variables CSS de la app ni sus fuentes: colores y animación van dentro del archivo.

## 3. Qué construir (propuesta)

### Base de datos: `licencias/migrations/0044_tienda_temas.sql`

Ya está en el repo; lo de abajo es lo que crea.

```sql
CREATE TABLE tienda_temas (
  id TEXT PRIMARY KEY,            -- 'navidad-2026'
  nombre TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 0,
  desde TEXT,                     -- ISO; NULL = sin límite
  hasta TEXT,
  datos TEXT NOT NULL             -- JSON TemaTienda, ya validado
);
CREATE TABLE tienda_articulos (
  id TEXT PRIMARY KEY,            -- 'gorro-navidad'; los efectos, 'ef-…'
  tipo TEXT NOT NULL CHECK (tipo IN ('avatar', 'efecto')),
  nombre TEXT NOT NULL,
  precio INTEGER NOT NULL CHECK (precio >= 0),
  formato TEXT NOT NULL CHECK (formato IN ('svg', 'imagen', 'video')),
  llave TEXT NOT NULL,            -- archivo en R2, bajo tienda/
  poster TEXT NOT NULL,
  ancla TEXT NOT NULL DEFAULT 'arriba',
  categorias TEXT NOT NULL DEFAULT '[]',
  en_venta INTEGER NOT NULL DEFAULT 1,
  orden INTEGER NOT NULL DEFAULT 0
);
```

Se elige el tema activo cuya fecha incluya hoy; sin ninguno, la app usa lo de siempre. Un artículo **no se borra**:
`en_venta = 0` lo saca de la tienda y quien lo compró lo conserva.

### Forma de los datos (en `shared/redes-perfil.ts`)

```ts
interface Arte { formato: 'svg' | 'imagen' | 'video'; url: string; poster: string; ancla?: 'arriba' | 'abajo' }
interface ArticuloTienda { id: string; tipo: 'avatar' | 'efecto'; nombre: string; precio: number; arte: Arte; categorias: string[]; enVenta: boolean }
interface BannerTienda { imagen: string; etiqueta: string; titulo: string[]; texto: string; boton?: string; destacados: string[] }
interface TemaTienda {
  id: string
  avatar?: BannerTienda
  efectos?: BannerTienda
  colores?: { acento: string; boton: string; brillo: string; velo: string } // solo '#rrggbb'
}
// ColeccionPerfil gana: tema?: TemaTienda, articulos?: ArticuloTienda[]
// (portada y portadaEfectos ya existen: llenarlos también, para las apps de antes)
// Autor gana: decoracionArte?: Arte, efectoArte?: Arte  (para ver el de otra persona)
```

Textos con tope (etiqueta 30, cada palabra del título 14 y hasta 4, texto 160). Colores solo `#rrggbb`: nunca CSS libre.
La regla de `AGENTS.md` es usar la paleta de Sloth; los colores por tema serían una excepción explícita.

### Rutas del Worker

| Ruta | Quién | Qué hace |
| --- | --- | --- |
| `GET /comunidad/decoraciones` (ampliar) | miembro | añade `tema`, `articulos`, `portada`, `portadaEfectos` |
| `GET /comunidad/tienda/archivo/<llave>` | libre | sirve con `servir()`, caché inmutable y las cabeceras de arriba |
| `PUT /comunidad/tienda/archivo` | creador | sube a R2 bajo `tienda/`; tipos y topes de la tabla |
| `GET /comunidad/tienda` | creador | todos los temas y artículos |
| `POST /comunidad/tienda/tema` | creador | crea o cambia un tema; `activo`, `desde`, `hasta` |
| `POST /comunidad/tienda/articulo` | creador | crea o cambia un artículo; `enVenta` |

«Creador» es `esCreador(yo)` (`delCreador`: secreto `ADMIN` o `PUBLICAR`).

**Usa el prefijo `tienda/` en R2, no `comunidad/`.** `olvidarSueltos` borra a los dos días todo archivo de `comunidad/`
con dueño que no aparezca en sus consultas: un banner subido por `PUT /comunidad/archivo` desaparecería.

### Cambios en el Worker (`licencias/src/comunidad.ts`)

- `coleccion()`: añadir tema y artículos; incluir en `propias` los gratis del servidor.
- `deLaTienda()`: buscar también en `tienda_articulos` (pasa a ser asíncrona); no vender lo que está fuera de venta.
- `favorita()` y `perfil()`: aceptar esos `id`.
- `enPerfil()`: resolver `decoracionArte` y `efectoArte` del tema guardado.
- La compra ya es segura contra gastar de más: conservar ese `INSERT … SELECT`.

### Cambios en la app (hacen falta una vez, y publicar una versión)

| Archivo | Cambio |
| --- | --- |
| `shared/redes-perfil.ts` | tipos nuevos; `temaValido()` debe aceptar `id` del servidor (`^[a-z0-9-]{1,40}$`) y dejar la comprobación de existencia al Worker |
| `web/src/AdornoAvatar.tsx`, `EfectoPerfil.tsx` | si llega `Arte`, dibujar `<img>` o `<video>`; si no, el SVG de siempre |
| `web/src/Perfil.tsx` | pasar `decoracionArte` y `efectoArte` |
| `web/src/TiendaPerfil.tsx`, `TiendaEfectos.tsx`, `SeccionEfectos.tsx`, `MiPerfil.tsx` | unir catálogo de casa y del servidor (precios, nombres, categorías, probador) |
| `web/src/PortadaTienda.tsx`, `TiendaPerfil.css` | textos y destacados del tema; colores como variables CSS con el actual de respaldo; video en el banner si se quiere |
| `web/src/EfectoEn3D.tsx` | comprobar que se ve bien con imagen o video |
| `web/src/apiPerfil.ts` | actualizar el inventario de muestra |

Las apps anteriores no verán los artículos nuevos, y si alguien guarda su tema desde una de ellas perderá el que llevaba
puesto del servidor (su `temaValido()` no lo conoce). La compra se conserva.

### Cómo administrarlo

Primera entrega: las rutas del creador y un script (o `curl`) que hable **directo con el Worker**. El reenvío local
(`server/comunidad.ts`) solo sube imágenes a `comunidad/` y pasa el resto como texto: no sirve para estos archivos.
Después, si hace falta, una pestaña en Administrador (`web/src/Admin.tsx`) con su ruta de subida en el servidor local.

## 4. Probarlo

En local, sin tocar producción (PowerShell, desde la raíz):

1. `licencias/.dev.vars` con `ADMIN=<una llave de prueba>` y `ORIGEN=http://localhost:8787` (de ahí salen las URL de
   los archivos).
2. `npm run licencias -- d1 migrations apply sloth-licencias --local`
3. `npm run licencias -- dev` (queda en `http://localhost:8787`).
4. En otra terminal, la app contra ese Worker y en un puerto libre (el 4848 es el de la instalada):
   `$env:SLOTH_COBRO='http://localhost:8787'; $env:SLOTH_ADMIN='<la misma llave>'; $env:PORT='4850'; npm start`

Comprobar:

- [ ] Sin tema activo, la tienda se ve como hoy.
- [ ] Con el tema de Navidad activo: banner, textos, colores y destacados cambian sin recompilar; fuera de fechas, vuelven.
- [ ] Una imagen rota deja la de casa.
- [ ] Un artículo de cada formato: se prueba, se compra (descuenta fichas), se equipa y **otra cuenta lo ve** en la tarjeta.
- [ ] Fuera de venta: desaparece de la tienda y su dueño lo conserva.
- [ ] Quien no es creador recibe 403 en las rutas de administración.
- [ ] Un SVG con `<script>` u `onload` se rechaza; abrir la URL de uno válido no ejecuta nada.
- [ ] Un archivo de la tienda sigue ahí después de correr la limpieza diaria.
- [ ] En reposo y con «reducir movimiento» no se mueve nada; CPU medida con la tienda abierta.
- [ ] `npm run typecheck` y `npm test` (añadir casos a `licencias/src/seguridad.test.ts`).

Publicar (solo con permiso): migración remota, después `npm run licencias -- deploy`, después la versión de la app
(`agents/publicacion.md`).

## Archivos implicados

- Datos: `shared/redes-perfil.ts`, `shared/types.ts` (`Autor`).
- Worker: `licencias/src/comunidad.ts`, `licencias/src/index.ts` (`servir`, `delCreador`), `licencias/migrations/`,
  `licencias/wrangler.jsonc`, `licencias/src/seguridad.test.ts`.
- Servidor local: `server/comunidad.ts`.
- Interfaz: `web/src/` → `TiendaPerfil.tsx`/`.css`, `PortadaTienda.tsx`, `TiendaEfectos.tsx`, `SeccionEfectos.tsx`,
  `AdornoAvatar.tsx`, `EfectoPerfil.tsx`/`.css`, `EfectoEn3D.tsx`, `fichasVivas.ts`, `Perfil.tsx`/`.css`, `MiPerfil.tsx`,
  `apiPerfil.ts`.
