-- La ficha de una persona muestra y edita su fecha de nacimiento y su CUIT o CUIL. Las
-- columnas existen desde 0001 (`person_profile.cuil`, `birth_date`); acá el equipo las
-- puede editar desde la app, con la misma política de RLS que el DNI (0023).

grant update (cuil, birth_date) on person_profile to broker_app;
