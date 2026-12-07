CREATE TABLE favoritas_decoracion (
  miembro TEXT NOT NULL REFERENCES miembros(id) ON DELETE CASCADE,
  articulo TEXT NOT NULL,
  PRIMARY KEY (miembro, articulo)
);
