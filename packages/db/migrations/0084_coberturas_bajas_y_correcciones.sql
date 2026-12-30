-- Dos cosas distintas que hasta acá no se podían registrar (dirección, 30/12/2026):
--
--   * Baja contractual (`is_removal`): una fila que termina a otra desde su fecha de efecto, con el
--     documento que lo dice. Antes de esa fecha la cobertura rigió.
--   * Corrección de carga (`voided_*`): la fila se cargó por error y nunca rigió. Queda guardada con
--     quién la anuló, cuándo y por qué, y no cuenta en ninguna fecha: lo que reemplazaba vuelve a
--     regir. `voided_at` es cuándo se registró la corrección, no una fecha del contrato.

alter table policy_coverage
  add column is_removal boolean not null default false,
  add column voided_at timestamptz,
  add column voided_by_user_id uuid references app_user (id),
  add column void_reason text check (btrim(void_reason) <> '' and length(void_reason) <= 500),
  add column void_agent text check (void_agent ~ '^[a-z][a-z0-9-]{1,40}@[0-9][0-9.]{0,15}$'),
  add column void_execution_id text check (length(void_execution_id) <= 120),
  add constraint policy_coverage_baja_sin_importe check (
    not is_removal or (replaces_id is not null and num_nonnulls(limit_amount, currency, limit_basis, deductible) = 0)
  ),
  add constraint policy_coverage_anulacion_completa check (
    num_nonnulls(voided_at, voided_by_user_id, void_reason) in (0, 3)
    and (voided_at is not null or num_nonnulls(void_agent, void_execution_id) = 0)
  ),
  -- Lo que confirmó el equipo no lo anula un agente.
  add constraint policy_coverage_anulada_sin_confirmar check (voided_at is null or confirmed_at is null);

-- Una fila anulada no ocupa lugar: ni como reemplazo de otra ni contra los duplicados.
alter table policy_coverage drop constraint policy_coverage_replaces_id_key;
create unique index policy_coverage_replaces_id_key on policy_coverage (replaces_id) where voided_at is null;

drop index policy_coverage_sin_repetir;
create unique index policy_coverage_sin_repetir on policy_coverage (
  policy_id, endorsement_id, kind, public.cobertura_comparable(coverage), location_id,
  public.cobertura_comparable(item_number), public.cobertura_comparable(asset), effective_from, replaces_id, occurrence
) nulls not distinct where voided_at is null;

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
  if new.replaces_id is not null and exists (
    select 1 from policy_coverage c where c.id = new.replaces_id and (c.is_removal or c.voided_at is not null)
  ) then
    raise exception 'una cobertura anulada o dada de baja no se reemplaza: si vuelve a regir, es una fila nueva';
  end if;
  return new;
end;
$$;

-- Anular una fila que otra ya reemplazó dejaría a las dos fuera de la cadena.
create function policy_coverage_anulacion() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if old.voided_at is not null then
    raise exception 'la cobertura ya está anulada';
  end if;
  if exists (select 1 from policy_coverage c where c.replaces_id = new.id and c.voided_at is null) then
    raise exception 'otra fila reemplaza a esta cobertura: anular también esa';
  end if;
  return new;
end;
$$;

create trigger policy_coverage_anulacion
  before update of voided_at on policy_coverage
  for each row execute function policy_coverage_anulacion();

create or replace function public.coberturas_a_fecha(poliza uuid, fecha date) returns setof public.policy_coverage
language sql stable security invoker set search_path = '' as $$
  select c.* from public.policy_coverage c
  where c.policy_id = poliza
    and c.effective_from <= fecha
    and c.voided_at is null
    and not c.is_removal
    and not exists (
      select 1 from public.policy_coverage r
      where r.replaces_id = c.id and r.effective_from <= fecha and r.voided_at is null
    )
  order by c.kind, c.coverage, c.location_id, c.asset
$$;

grant update (voided_at, voided_by_user_id, void_reason, void_agent, void_execution_id) on policy_coverage to broker_app;

alter policy policy_coverage_confirmar on policy_coverage
  using ((select authz.es_admin()) and authz.ve_poliza(policy_id) and confirmed_by_user_id is null and voided_at is null);
create policy policy_coverage_anular on policy_coverage for update to broker_app
  using ((select authz.es_admin()) and authz.ve_poliza(policy_id) and confirmed_by_user_id is null and voided_at is null)
  with check (voided_by_user_id = (select authz.usuario()));
