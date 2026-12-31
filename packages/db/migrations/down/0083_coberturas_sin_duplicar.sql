-- Reversa de 0083. Se pierden el ítem, la repetición y la corrida de cada cobertura; las filas quedan.
drop trigger policy_coverage_ubicacion_del_titular on policy_coverage;
drop function policy_coverage_ubicacion_del_titular();
drop index policy_coverage_sin_repetir;
drop function cobertura_comparable(text);
alter table policy_coverage
  drop column item_number,
  drop column occurrence,
  drop column execution_id;
