-- Reversa de 0051: el equipo deja de poder editar CUIT/CUIL y fecha de nacimiento.
revoke update (cuil, birth_date) on person_profile from broker_app;
