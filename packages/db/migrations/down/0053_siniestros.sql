-- Reversa de 0053. Borra los datos de siniestro, el «No aplica» de los requisitos y vuelve
-- a los requisitos de fábrica de 0015. Si ya se importaron siniestros de Zoho no corre:
-- sin `claim` se pierde qué registro de Zoho es cada uno y una reimportación los duplicaría.
do $$
begin
  if exists (select 1 from claim where source_system is not null) then
    raise exception 'hay siniestros importados de Zoho: borralos antes de revertir 0053';
  end if;
end;
$$;

drop policy service_case_leer on service_case;
create policy service_case_leer on service_case for select to broker_app
  using (authz.ve_cliente(party_id) and (policy_id is null or authz.ve_poliza(policy_id)));
drop policy service_case_event_leer on service_case_event;
create policy service_case_event_leer on service_case_event for select to broker_app
  using (exists (select 1 from service_case c where c.id = service_case_id));
drop policy service_case_requirement_leer on service_case_requirement;
create policy service_case_requirement_leer on service_case_requirement for select to broker_app
  using (exists (select 1 from service_case c where c.id = service_case_id));

drop policy service_case_event_crear on service_case_event;
create policy service_case_event_crear on service_case_event for insert to broker_app
  with check (
    author_user_id = (select authz.usuario())
    and exists (select 1 from service_case c where c.id = service_case_id)
  );
drop index service_case_event_origen_unico;
alter table service_case_event drop column source_record_id;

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
