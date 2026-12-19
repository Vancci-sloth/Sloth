-- La vigía (src/vigia.ts, ADR 0037): cada vez que Google Flow o AI Studio le falla a la Sloth de un cliente porque la
-- página cambió, en qué paso, qué no encontró (`etiqueta`), la primera línea del error, la versión y el sistema. Sin
-- clave, correo ni rutas: `equipo` es un resumen de su computadora, solo para contar en cuántas pasó y para su tope del
-- día. `cuando`, en ms. El cron de cada mañana borra lo de más de 14 días.
CREATE TABLE vigia_senales (
  id INTEGER PRIMARY KEY,
  servicio TEXT NOT NULL,
  paso TEXT NOT NULL,
  etiqueta TEXT,
  mensaje TEXT NOT NULL,
  version TEXT NOT NULL,
  so TEXT NOT NULL,
  equipo TEXT NOT NULL,
  cuando INTEGER NOT NULL
);
CREATE INDEX vigia_senales_cuando ON vigia_senales (cuando);
CREATE INDEX vigia_senales_equipo ON vigia_senales (equipo, cuando);
