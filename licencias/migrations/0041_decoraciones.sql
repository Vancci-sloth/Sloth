CREATE TABLE compras_decoracion (
  miembro TEXT NOT NULL REFERENCES miembros(id) ON DELETE CASCADE,
  articulo TEXT NOT NULL,
  precio INTEGER NOT NULL CHECK (precio >= 0),
  PRIMARY KEY (miembro, articulo)
);
