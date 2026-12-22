-- Dos consultas que recorrían filas de más (D1 cobra por fila leída).
-- Las claves pagadas que aún no salen por correo: el cron las busca cada 10 minutos (`reenviarClaves`) y recorría todas
-- las licencias, cuando casi nunca hay ninguna.
CREATE INDEX licencias_clave_sin_enviar ON licencias (autorizada) WHERE clave_enviada IS NULL AND plan != 'cuenta';
-- Los avisos de alguien, del más nuevo al más viejo: `avisos_para` lleva `leido` en medio y no sirve para la fecha.
CREATE INDEX avisos_para_creado ON avisos (para, creado);
