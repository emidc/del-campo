-- Cargar coberturas por el MCP sin duplicarlas (dirección, 30/12/2026).
--
--   * `item_number`: el ítem que le da ese contrato a la ubicación o al bien. La ubicación es la
--     misma aunque cambie de ítem en la renovación.
--   * `occurrence`: distingue coberturas iguales que el contrato repite de verdad.
--   * `execution_id`: la corrida del agente que la cargó, la misma de `agent_operation` (0064).
--
-- La carga ya busca la cobertura antes de escribirla, con la póliza bloqueada. El índice es la
-- garantía: dos filas iguales no entran por ningún camino.

alter table policy_coverage
  add column item_number text check (btrim(item_number) <> '' and length(item_number) <= 40),
  add column occurrence integer not null default 1 check (occurrence between 1 and 200),
  add column execution_id text check (length(execution_id) <= 120);

-- Sin mayúsculas, tildes ni espacios de más. Vacío y sin dato son lo mismo.
create function cobertura_comparable(valor text) returns text
language sql immutable parallel safe set search_path = '' as $$
  select translate(lower(btrim(regexp_replace(coalesce(valor, ''), '\s+', ' ', 'g'))), 'áéíóúüñ', 'aeiouun')
$$;

-- Lo ya cargado no se borra: si hay filas iguales, quedan numeradas por orden de carga.
update policy_coverage c set occurrence = n.orden
from (
  select id, row_number() over (
    partition by policy_id, endorsement_id, kind, public.cobertura_comparable(coverage), location_id,
      public.cobertura_comparable(asset), effective_from, replaces_id
    order by created_at, id
  ) as orden
  from policy_coverage
) n
where n.id = c.id and n.orden > 1;

create unique index policy_coverage_sin_repetir on policy_coverage (
  policy_id, endorsement_id, kind, public.cobertura_comparable(coverage), location_id,
  public.cobertura_comparable(item_number), public.cobertura_comparable(asset), effective_from, replaces_id, occurrence
) nulls not distinct;

-- La ubicación es de un titular de la póliza, de cualquiera de sus versiones.
create function policy_coverage_ubicacion_del_titular() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from client_location l
    join policy_version v on v.holder_party_id = l.party_id and v.policy_id = new.policy_id
    where l.id = new.location_id
  ) then
    raise exception 'la ubicación no es de un titular de la póliza';
  end if;
  return new;
end;
$$;

create trigger policy_coverage_ubicacion_del_titular
  before insert on policy_coverage
  for each row when (new.location_id is not null)
  execute function policy_coverage_ubicacion_del_titular();
