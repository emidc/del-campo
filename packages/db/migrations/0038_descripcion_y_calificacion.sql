-- Descripción (hasta 150 caracteres) y calificación (A, AA o AAA) de un cliente, persona o
-- empresa, y actividad (hasta 500 caracteres), que la ficha sólo muestra en empresas. Se
-- editan desde la ficha; las tres pueden quedar vacías.

alter table party
  add column description text check (char_length(description) <= 150),
  add column rating text check (rating in ('A', 'AA', 'AAA')),
  add column activity text check (char_length(activity) <= 500);

grant update (description, rating, activity) on party to broker_app;
