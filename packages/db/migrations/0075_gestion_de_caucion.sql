-- Gestión de caución: del pedido a la entrega de la póliza (etapas aprobadas por Emiliano, 29/12/2026).
--
-- Una caución es una gestión de tipo CAUCION, con cuatro etapas: Pedido, Cotización, Emisión, y
-- Control y entrega. Como en una renovación (0069), la etapa no se guarda: es la del primer
-- requisito pendiente. Las compañías consultadas y sus costos son propuestas de
-- `service_case_quote_option`, como en una cotización.
--
--   * `surety_request`, a lo sumo una por gestión CAUCION: los datos de la garantía que se piden
--     al cliente, se le pasan a la compañía y se controlan en la póliza. `obligation_ends_on`
--     es la fecha estimada en que termina la obligación garantizada.
--
-- La fecha de apertura de la licitación, o para cuándo se necesita, es el vencimiento de la gestión.

alter table service_case drop constraint service_case_kind_check;
alter table service_case add constraint service_case_kind_check check (kind in (
  'SINIESTRO', 'ENDOSO', 'COTIZACION', 'RENOVACION', 'RECLAMO_COMPANIA', 'FACTURACION', 'OTRO', 'COMERCIAL', 'CAUCION'
));

alter table service_case_requirement drop constraint service_case_requirement_stage_check;
alter table service_case_requirement add constraint service_case_requirement_stage_check
  check (stage in (
    'DENUNCIA', 'DOCUMENTACION', 'INSPECCION', 'LIQUIDACION', 'PAGO', 'CIERRE',
    'AVISO', 'RELEVAMIENTO', 'COTIZACION', 'ESTRATEGIA', 'DECISION', 'EMISION',
    'CONTACTO', 'DATOS', 'PROPUESTA',
    'PEDIDO', 'ENTREGA'
  ));

create or replace function cotizacion_solo_propuestas() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from service_case c where c.id = new.service_case_id and c.kind in ('COTIZACION', 'CAUCION')) then
    raise exception 'sólo una cotización o una caución tiene propuestas';
  end if;
  return new;
end;
$$;

-- Corre con los permisos de quien crea la gestión: RLS aplica.
create function caucion_requisitos_de_fabrica() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  insert into service_case_requirement (service_case_id, stage, name, position)
  values
    (new.id, 'PEDIDO', 'Datos de la garantía completos', 1),
    (new.id, 'PEDIDO', 'Pliego o contrato recibido', 2),
    (new.id, 'COTIZACION', 'Pedido enviado a las compañías', 1),
    (new.id, 'COTIZACION', 'Respuesta de las compañías consultadas', 2),
    (new.id, 'COTIZACION', 'Costo enviado al cliente', 3),
    (new.id, 'COTIZACION', 'Aceptación del cliente', 4),
    (new.id, 'EMISION', 'Orden de emisión enviada', 1),
    (new.id, 'EMISION', 'Póliza y factura recibidas', 2),
    (new.id, 'ENTREGA', 'Póliza controlada contra el pliego y factura contra la cotización', 1),
    (new.id, 'ENTREGA', 'Póliza entregada al cliente', 2),
    (new.id, 'ENTREGA', 'Fin estimado de la obligación registrado', 3);
  return null;
end;
$$;

create trigger caucion_requisitos_de_fabrica
  after insert on service_case
  for each row when (new.kind = 'CAUCION')
  execute function caucion_requisitos_de_fabrica();

create table surety_request (
  service_case_id uuid primary key references service_case (id),
  -- «Cumplimiento de contrato», «Mantenimiento de oferta»…
  guarantee_type text check (btrim(guarantee_type) <> '' and length(guarantee_type) <= 100),
  -- Suma o porcentaje, como lo dice el pliego: «$ 12.500.000» o «5 % del contrato».
  amount text check (btrim(amount) <> '' and length(amount) <= 200),
  beneficiary text check (btrim(beneficiary) <> '' and length(beneficiary) <= 200),
  beneficiary_tax_id text check (btrim(beneficiary_tax_id) <> '' and length(beneficiary_tax_id) <= 20),
  beneficiary_address text check (btrim(beneficiary_address) <> '' and length(beneficiary_address) <= 300),
  -- La licitación, el contrato o el expediente, con su nombre completo.
  subject text check (btrim(subject) <> '' and length(subject) <= 500),
  term text check (btrim(term) <> '' and length(term) <= 200),
  obligation_ends_on date,
  updated_at timestamptz not null default now()
);

alter table surety_request enable row level security;
grant select, insert, update on surety_request to broker_app;

create policy surety_request_leer on surety_request for select to broker_app
  using (exists (select 1 from service_case c where c.id = service_case_id));
create policy surety_request_crear on surety_request for insert to broker_app
  with check (exists (select 1 from service_case c where c.id = service_case_id and c.kind = 'CAUCION'));
create policy surety_request_editar on surety_request for update to broker_app
  using (exists (select 1 from service_case c where c.id = service_case_id))
  with check (exists (select 1 from service_case c where c.id = service_case_id and c.kind = 'CAUCION'));
