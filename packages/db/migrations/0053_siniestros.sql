-- Siniestros como sección propia de Broker OS.
--
-- Un siniestro sigue siendo una gestión de tipo SINIESTRO con etapa (0015) e interlocutores
-- (0018). Esta migración le suma lo que el equipo cargaba en el módulo Siniestros de Zoho:
--
--   * `claim`, uno por siniestro: compañía y su número de siniestro, tipo y riesgo, fecha,
--     hora y lugar del evento, descripción, relato del asegurado, causa, montos, carpeta de
--     Drive y, si vino de Zoho, su «ID de registro». La crea un trigger junto con el
--     siniestro, así que todo siniestro tiene la suya.
--   * Los requisitos de fábrica pasan a ser los tildes que el equipo usaba en Zoho, ordenados
--     en las seis etapas de Broker OS. Los siniestros que ya existían conservan los suyos.
--   * «No aplica» en un requisito: cuenta como cumplido para avanzar (un siniestro de
--     cristales no tiene inspección), y queda quién lo marcó y cuándo.
--   * Las notas de Zoho entran como notas del siniestro con el «ID de registro» de la nota
--     (`service_case_event.source_record_id`): reimportarlas no las duplica. La app no lo
--     escribe.
--
-- Acceso, igual que los requisitos: se ve y se escribe si se ve la gestión.

create table claim (
  service_case_id uuid primary key references service_case (id),
  insurer_id uuid references insurer (id),
  insurer_claim_number text check (btrim(insurer_claim_number) <> '' and length(insurer_claim_number) <= 60),
  event_type text check (event_type in (
    'CHOQUE', 'CRISTALES', 'ROBO', 'GRANIZO', 'INCENDIO', 'RESPONSABILIDAD_CIVIL',
    'ACCIDENTES_PERSONALES', 'MUERTE', 'TODO_RIESGO_OPERATIVO', 'CERRADURAS', 'OTROS'
  )),
  occurred_on date,
  occurred_time time,
  location text check (btrim(location) <> '' and length(location) <= 300),
  -- El «Riesgo» de la póliza (`policy_version.product_reference`), como en Zoho.
  risk text check (btrim(risk) <> '' and length(risk) <= 100),
  -- Descripción del siniestro, de quien lo carga.
  narrative text check (btrim(narrative) <> '' and length(narrative) <= 5000),
  -- El relato con las palabras del asegurado.
  insured_statement text check (btrim(insured_statement) <> '' and length(insured_statement) <= 5000),
  cause text check (btrim(cause) <> '' and length(cause) <= 500),
  -- El número de póliza tal como vino de Zoho, cuando la póliza no está en Broker OS.
  policy_reference text check (btrim(policy_reference) <> '' and length(policy_reference) <= 60),
  estimated_amount numeric(16, 2) check (estimated_amount >= 0),
  settled_amount numeric(16, 2) check (settled_amount >= 0),
  currency text not null default 'ARS' check (currency in ('ARS', 'USD')),
  drive_folder_url text check (btrim(drive_folder_url) <> '' and length(drive_folder_url) <= 500),
  source_system text,
  source_record_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint claim_origen_completo check ((source_system is null) = (source_record_id is null)),
  constraint claim_origen_unico unique (source_system, source_record_id)
);

create index claim_insurer_idx on claim (insurer_id) where insurer_id is not null;

-- Sólo un siniestro tiene `claim`, y todo siniestro tiene la suya.
create function siniestro_claim_de_siniestro() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not exists (
    select 1 from service_case c where c.id = new.service_case_id and c.kind = 'SINIESTRO'
  ) then
    raise exception 'sólo un siniestro tiene datos de siniestro';
  end if;
  return new;
end;
$$;

create trigger siniestro_claim_de_siniestro
  before insert on claim
  for each row execute function siniestro_claim_de_siniestro();

-- La compañía y el riesgo arrancan siendo los de la póliza, si la hay. Corre con los permisos
-- de quien crea el siniestro: RLS aplica.
create function siniestro_claim_inicial() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.kind = 'SINIESTRO' then
    insert into claim (service_case_id, insurer_id, risk)
    values (
      new.id,
      (select p.insurer_id from policy p where p.id = new.policy_id),
      (select left(nullif(btrim(pv.product_reference), ''), 100) from policy_version pv
        where pv.policy_id = new.policy_id order by pv.effective_to is null desc, pv.version_number desc limit 1)
    );
  end if;
  return null;
end;
$$;

create trigger siniestro_claim_inicial
  after insert on service_case
  for each row execute function siniestro_claim_inicial();

insert into claim (service_case_id, insurer_id, risk)
select c.id, p.insurer_id,
  (select left(nullif(btrim(pv.product_reference), ''), 100) from policy_version pv
    where pv.policy_id = c.policy_id order by pv.effective_to is null desc, pv.version_number desc limit 1)
from service_case c
left join policy p on p.id = c.policy_id
where c.kind = 'SINIESTRO';

-- Los requisitos de fábrica, a partir de los tildes de Zoho. El último de Documentación
-- marca desde cuándo corren los 30 días de la compañía (art. 56, Ley 17.418).
create or replace function siniestro_requisitos_de_fabrica() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.kind = 'SINIESTRO' then
    insert into service_case_requirement (service_case_id, stage, name, position)
    values
      (new.id, 'DENUNCIA', 'Contacto del asegurado verificado', 1),
      (new.id, 'DENUNCIA', 'Cobertura financiera verificada', 2),
      (new.id, 'DENUNCIA', 'Denuncia presentada a la compañía', 3),
      (new.id, 'DOCUMENTACION', 'Pedido de documentación enviado al asegurado', 1),
      (new.id, 'DOCUMENTACION', 'Fotos o constancias del daño', 2),
      (new.id, 'DOCUMENTACION', 'Presupuesto o detalle de daños', 3),
      (new.id, 'DOCUMENTACION', 'Documentación completa entregada a la compañía o al liquidador', 4),
      (new.id, 'INSPECCION', 'Inspección o peritaje realizado', 1),
      (new.id, 'LIQUIDACION', 'Liquidación o rechazo de la compañía', 1),
      (new.id, 'LIQUIDACION', 'Liquidación aceptada por el asegurado', 2),
      (new.id, 'PAGO', 'Indemnización transferida por la compañía', 1),
      (new.id, 'PAGO', 'Asegurado recibió la indemnización', 2);
  end if;
  return null;
end;
$$;

alter table service_case_requirement
  add column not_applicable boolean not null default false,
  add constraint service_case_requirement_no_aplica_cumplido check (not not_applicable or done_at is not null);

alter table service_case_event add column source_record_id text;
create unique index service_case_event_origen_unico on service_case_event (source_record_id) where source_record_id is not null;
drop policy service_case_event_crear on service_case_event;
create policy service_case_event_crear on service_case_event for insert to broker_app
  with check (
    source_record_id is null
    and author_user_id = (select authz.usuario())
    and exists (select 1 from service_case c where c.id = service_case_id)
  );

alter table claim enable row level security;
grant select, insert on claim to broker_app;
grant update (
  insurer_id, insurer_claim_number, event_type, risk, occurred_on, occurred_time, location, narrative,
  insured_statement, cause, estimated_amount, settled_amount, currency, drive_folder_url, updated_at
) on claim to broker_app;
grant update (not_applicable) on service_case_requirement to broker_app;

create policy claim_leer on claim for select to broker_app
  using ((select authz.es_admin()) or exists (select 1 from service_case c where c.id = service_case_id));
create policy claim_crear on claim for insert to broker_app
  with check (source_system is null and exists (select 1 from service_case c where c.id = service_case_id));
create policy claim_actualizar on claim for update to broker_app
  using (exists (select 1 from service_case c where c.id = service_case_id))
  with check (exists (select 1 from service_case c where c.id = service_case_id));

-- Lecturas: `ve_cliente` y `ve_poliza` empiezan por `es_admin()`, pero como función por fila
-- se evalúan una vez por cada gestión, requisito y evento. Con `(select authz.es_admin())`
-- Postgres la calcula una vez por consulta y el tablero de siniestros baja de ~0,5 s a
-- ~0,1 s con mil siniestros. Para el equipo es lo mismo; para el resto, el control de siempre.
drop policy service_case_leer on service_case;
create policy service_case_leer on service_case for select to broker_app
  using ((select authz.es_admin()) or (authz.ve_cliente(party_id) and (policy_id is null or authz.ve_poliza(policy_id))));
drop policy service_case_event_leer on service_case_event;
create policy service_case_event_leer on service_case_event for select to broker_app
  using ((select authz.es_admin()) or exists (select 1 from service_case c where c.id = service_case_id));
drop policy service_case_requirement_leer on service_case_requirement;
create policy service_case_requirement_leer on service_case_requirement for select to broker_app
  using ((select authz.es_admin()) or exists (select 1 from service_case c where c.id = service_case_id));
