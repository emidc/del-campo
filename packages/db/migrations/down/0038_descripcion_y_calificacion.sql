-- Reversa de 0038. Borra las descripciones, calificaciones y actividades.
revoke update (description, rating, activity) on party from broker_app;
alter table party drop column description, drop column rating, drop column activity;
