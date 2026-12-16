-- Reversa de 0055: el equipo deja de poder elegir el mail y el teléfono principal.
revoke update (is_primary) on contact_point from broker_app;
