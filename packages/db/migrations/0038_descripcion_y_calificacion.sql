-- Descripción (hasta 150 caracteres) y calificación (A, AA o AAA) de un cliente, persona o
-- empresa. Se editan desde la ficha; las dos pueden quedar vacías.

alter table party
  add column description text check (char_length(description) <= 150),
  add column rating text check (rating in ('A', 'AA', 'AAA'));

grant update (description, rating) on party to broker_app;
