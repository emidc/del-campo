-- Reversa de 0053. Borra los datos de siniestro (incluidos los importados de Zoho), el
-- «No aplica» de los requisitos y vuelve a los requisitos de fábrica de 0015.
revoke update (not_applicable) on service_case_requirement from broker_app;
alter table service_case_requirement
  drop constraint service_case_requirement_no_aplica_cumplido,
  drop column not_applicable;

drop trigger siniestro_claim_inicial on service_case;
drop function siniestro_claim_inicial();
drop table claim;
drop function siniestro_claim_de_siniestro();

create or replace function siniestro_requisitos_de_fabrica() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.kind = 'SINIESTRO' then
    insert into service_case_requirement (service_case_id, stage, name, position)
    values
      (new.id, 'DENUNCIA', 'Denuncia presentada a la compañía', 1),
      (new.id, 'DOCUMENTACION', 'Fotos o constancias del daño', 1),
      (new.id, 'DOCUMENTACION', 'Presupuesto o detalle de daños', 2),
      (new.id, 'INSPECCION', 'Inspección o peritaje realizado', 1),
      (new.id, 'LIQUIDACION', 'Propuesta de liquidación aceptada', 1),
      (new.id, 'PAGO', 'Pago o rechazo registrado', 1);
  end if;
  return null;
end;
$$;
