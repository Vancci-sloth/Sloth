-- El tema («cartel») de la tienda de perfil: las dos imágenes del banner. El que esté activo hoy (entre `desde` y `hasta`)
-- lo manda `GET /comunidad/decoraciones` como `portada` y `portadaEfectos`; sin ninguno, la app usa las suyas.
CREATE TABLE tienda_temas (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  activo INTEGER NOT NULL DEFAULT 0,
  desde TEXT,
  hasta TEXT,
  portada TEXT,
  portada_efectos TEXT
);
