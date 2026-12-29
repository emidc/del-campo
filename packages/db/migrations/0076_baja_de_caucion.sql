-- Baja de una caución: desde que termina la obligación garantizada hasta que la compañía deja de
-- facturarla (etapas aprobadas por Emiliano, 29/12/2026).
--
-- Es una gestión de tipo BAJA_CAUCION con cuatro etapas: Fin de la obligación, Nota, Trámite y
-- Cierre. La etapa es la del primer requisito pendiente, como en la caución (0075). Se inicia
-- desde la caución entregada, con sus datos, o a mano para una póliza anterior a Broker OS.
--
--   * `surety_request` pasa a tener también los datos de una baja. `origin_case_id` es la caución
--     que se da de baja: una caución tiene a lo sumo una baja.
--   * `surety_request.policy_number`: el número como figura en la póliza, que tiene que estar en
--     la nota del beneficiario.

alter table service_case drop constraint service_case_kind_check;
alter table service_case add constraint service_case_kind_check check (kind in (
  'SINIESTRO', 'ENDOSO', 'COTIZACION', 'RENOVACION', 'RECLAMO_COMPANIA', 'FACTURACION', 'OTRO', 'COMERCIAL', 'CAUCION', 'BAJA_CAUCION'
));

alter table service_case_requirement drop constraint service_case_requirement_stage_check;
alter table service_case_requirement add constraint service_case_requirement_stage_check
  check (stage in (
    'DENUNCIA', 'DOCUMENTACION', 'INSPECCION', 'LIQUIDACION', 'PAGO', 'CIERRE',
    'AVISO', 'RELEVAMIENTO', 'COTIZACION', 'ESTRATEGIA', 'DECISION', 'EMISION',
    'CONTACTO', 'DATOS', 'PROPUESTA',
    'PEDIDO', 'ENTREGA',
    'FIN', 'NOTA', 'TRAMITE'
  ));

-- Corre con los permisos de quien crea la gestión: RLS aplica.
create function baja_de_caucion_requisitos_de_fabrica() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  insert into service_case_requirement (service_case_id, stage, name, position)
  values
    (new.id, 'FIN', 'Fin de la obligación confirmado', 1),
    (new.id, 'NOTA', 'Nota o acta del beneficiario recibida', 1),
    (new.id, 'NOTA', 'Nota controlada: número de póliza, firma, aclaración y sello', 2),
    (new.id, 'TRAMITE', 'Pedido de baja enviado a la compañía', 1),
    (new.id, 'TRAMITE', 'Endoso de baja recibido', 2),
    (new.id, 'CIERRE', 'Endoso de baja entregado al cliente', 1),
    (new.id, 'CIERRE', 'Refacturaciones posteriores anuladas', 2),
    (new.id, 'CIERRE', 'Deuda anterior aclarada', 3);
  return null;
end;
$$;

create trigger baja_de_caucion_requisitos_de_fabrica
  after insert on service_case
  for each row when (new.kind = 'BAJA_CAUCION')
  execute function baja_de_caucion_requisitos_de_fabrica();

alter table surety_request
  add column policy_number text check (btrim(policy_number) <> '' and length(policy_number) <= 50),
  add column origin_case_id uuid unique references service_case (id),
  add constraint surety_request_origen_distinto check (origin_case_id <> service_case_id);

drop policy surety_request_crear on surety_request;
create policy surety_request_crear on surety_request for insert to broker_app
  with check (
    exists (
      select 1 from service_case c
      where c.id = service_case_id and (c.kind = 'BAJA_CAUCION' or (c.kind = 'CAUCION' and origin_case_id is null))
    )
    and (origin_case_id is null or exists (select 1 from service_case o where o.id = origin_case_id and o.kind = 'CAUCION'))
  );
drop policy surety_request_editar on surety_request;
create policy surety_request_editar on surety_request for update to broker_app
  using (exists (select 1 from service_case c where c.id = service_case_id))
  with check (exists (select 1 from service_case c where c.id = service_case_id and c.kind in ('CAUCION', 'BAJA_CAUCION')));
