-- Reversa de 0066. Se pierden las marcas de juicio con su estudio, expediente y próxima fecha.
alter table claim
  drop constraint claim_juicio_completo,
  drop column litigation_next_date,
  drop column litigation_file_number,
  drop column litigation_lawyer,
  drop column litigation_since;
