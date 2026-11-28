-- Reversa de 0038. Borra las descripciones y calificaciones.
revoke update (description, rating) on party from broker_app;
alter table party drop column description, drop column rating;
