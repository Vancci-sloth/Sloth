# Perfil: rutas y permisos

Todo lo del perfil vive en el Worker de la comunidad (`licencias/src/comunidad.ts`, base D1 y archivos en R2). La app
habla con su servidor local (`/api/comunidad/*`), que reenvía al Worker (`/comunidad/*`) con tu credencial. En la
interfaz, lo que guarda pasa por `web/src/apiPerfil.ts`.

Qué falta para administrar la tienda desde el servidor (banner, tema, decoraciones con archivo):
[`../tienda-perfil-servidor.md`](../tienda-perfil-servidor.md).

## Rutas

| Ruta del Worker | Qué hace | Tope al día |
| --- | --- | --- |
| `POST /comunidad/perfil` | Nombre, foto, banner, bio, redes (solo @usuario), tema, marco, animación de avatar, efecto y créditos | 100 |
| `PUT /comunidad/archivo` | Sube una imagen (10 MB), con su dueño anotado | 60 |
| `GET /comunidad/archivo/<llave>` | Sirve una imagen (libre, nombre que no se adivina) | |
| `GET /comunidad/miembro/<id>` | El perfil público de cualquiera, sin clave ni correo | |
| `GET /comunidad/decoraciones` | Tu saldo, lo tuyo y tus favoritas | |
| `POST /comunidad/decoraciones` `{articulo}` | Compra con fichas; el precio sale del catálogo | 100 |
| `POST /comunidad/decoraciones/favorita` `{articulo, favorita}` | Pone o quita una favorita | 300 |
| `POST /comunidad/estado` | En línea, ausente, no molestar o invisible | |

## Reglas contra el abuso

- Quién eres sale de `quien()`: la clave y la computadora de tu cuenta (o la llave del creador). Ninguna ruta lee de la
  petición un id de miembro para escribir.
- Solo se guardan los campos de una lista, validados; el SQL va siempre con parámetros.
- Una imagen solo se pone en tu perfil si la subiste tú (`soloSuyos`).
- Ponerse una animación o un efecto exige tenerlo; un marco de apoyo, apoyar.
- Las redes se guardan como la URL que arma `shared/redes-perfil.ts` a partir del @usuario.
- Pruebas: `licencias/src/seguridad.test.ts`.

## Para publicarlo

Con acceso a la cuenta de Cloudflare y en este orden (ver `publicacion.md`): aplicar las migraciones pendientes
(`npm run licencias -- d1 migrations apply sloth-licencias --remote`; incluye `0040`, `0041` y `0042` si faltan) y
después desplegar el Worker. Desplegar sin la `0042` rompe la tienda de decoraciones.
