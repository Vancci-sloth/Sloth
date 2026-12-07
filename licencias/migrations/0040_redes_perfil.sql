-- El perfil de cada miembro, además de su nombre y su foto: sus redes (YouTube, TikTok, Instagram, X) en un JSON con la
-- URL de cada una, ya normalizada (`shared/redes-perfil.ts`; sin ninguna, NULL), la llave de la imagen de su banner, lo
-- que cuenta de sí, las llaves de su foto y su banner con movimiento (un GIF; `foto` y `banner` son su primer cuadro) y
-- su tema: los dos colores de su tarjeta y el estilo de su nombre, en JSON.
ALTER TABLE miembros ADD COLUMN redes TEXT;
ALTER TABLE miembros ADD COLUMN banner TEXT;
ALTER TABLE miembros ADD COLUMN bio TEXT NOT NULL DEFAULT '';
ALTER TABLE miembros ADD COLUMN foto_animada TEXT;
ALTER TABLE miembros ADD COLUMN banner_animado TEXT;
ALTER TABLE miembros ADD COLUMN tema TEXT;
-- El estado que eligió en la comunidad: 'ausente', 'no-molestar' o 'invisible'. Sin elegir (en línea), NULL.
ALTER TABLE miembros ADD COLUMN estado TEXT;
