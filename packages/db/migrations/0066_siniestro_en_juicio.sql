-- Siniestros en juicio o mediación (pedido de Manuel y Emiliano, 24/12/2026). No es una etapa:
-- un juicio puede empezar en cualquier momento, también después del cierre. Es una marca del
-- siniestro con el estudio que lo lleva, el expediente y la próxima fecha. Mientras está, el
-- tablero lo muestra en su propia columna y no corre el plazo de la compañía.

alter table claim
  -- Desde cuándo está en juicio; sin fecha, no lo está.
  add column litigation_since date,
  add column litigation_lawyer text check (btrim(litigation_lawyer) <> '' and length(litigation_lawyer) <= 200),
  add column litigation_file_number text check (btrim(litigation_file_number) <> '' and length(litigation_file_number) <= 100),
  add column litigation_next_date date,
  add constraint claim_juicio_completo check (
    litigation_since is not null
    or (litigation_lawyer is null and litigation_file_number is null and litigation_next_date is null)
  );

grant update (litigation_since, litigation_lawyer, litigation_file_number, litigation_next_date) on claim to broker_app;
