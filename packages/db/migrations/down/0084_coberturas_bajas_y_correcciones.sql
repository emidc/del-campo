-- Reversa de 0084. Si hay bajas o anulaciones cargadas falla sin cambiar nada: sin las columnas,
-- una fila anulada o una baja se leerían como coberturas vigentes.
do $$
begin
  if exists (select 1 from policy_coverage where is_removal or voided_at is not null) then
    raise exception 'hay bajas o anulaciones de coberturas cargadas: no se puede volver atrás sin resolverlas';
  end if;
end;
$$;

drop policy policy_coverage_anular on policy_coverage;
alter policy policy_coverage_confirmar on policy_coverage
  using ((select authz.es_admin()) and authz.ve_poliza(policy_id) and confirmed_by_user_id is null);

create or replace function public.coberturas_a_fecha(poliza uuid, fecha date) returns setof public.policy_coverage
language sql stable security invoker set search_path = '' as $$
  select c.* from public.policy_coverage c
  where c.policy_id = poliza
    and c.effective_from <= fecha
    and not exists (
      select 1 from public.policy_coverage n
      where n.replaces_id = c.id and n.effective_from <= fecha
    )
  order by c.kind, c.coverage, c.location_id, c.asset
$$;

drop trigger policy_coverage_anulacion on policy_coverage;
drop function policy_coverage_anulacion();

create or replace function policy_coverage_reemplazo_posterior() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.replaces_id is not null and exists (
    select 1 from policy_coverage c where c.id = new.replaces_id and c.effective_from > new.effective_from
  ) then
    raise exception 'el reemplazo de una cobertura no puede regir antes que la cobertura que reemplaza';
  end if;
  return new;
end;
$$;

drop index policy_coverage_sin_repetir;
create unique index policy_coverage_sin_repetir on policy_coverage (
  policy_id, endorsement_id, kind, public.cobertura_comparable(coverage), location_id,
  public.cobertura_comparable(item_number), public.cobertura_comparable(asset), effective_from, replaces_id, occurrence
) nulls not distinct;

drop index policy_coverage_replaces_id_key;
alter table policy_coverage
  add constraint policy_coverage_replaces_id_key unique (replaces_id),
  drop constraint policy_coverage_baja_sin_importe,
  drop constraint policy_coverage_anulacion_completa,
  drop constraint policy_coverage_anulada_sin_confirmar,
  drop column is_removal,
  drop column voided_at,
  drop column voided_by_user_id,
  drop column void_reason,
  drop column void_agent,
  drop column void_execution_id;
