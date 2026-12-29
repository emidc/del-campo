-- Reversa de 0076. No borra bajas: con alguna cargada, falla y no cambia nada.
do $$
begin
  if exists (select 1 from public.service_case where kind = 'BAJA_CAUCION') then
    raise exception 'hay bajas de caución cargadas: 0076 no se revierte';
  end if;
end;
$$;

drop policy surety_request_editar on surety_request;
create policy surety_request_editar on surety_request for update to broker_app
  using (exists (select 1 from service_case c where c.id = service_case_id))
  with check (exists (select 1 from service_case c where c.id = service_case_id and c.kind = 'CAUCION'));
drop policy surety_request_crear on surety_request;
create policy surety_request_crear on surety_request for insert to broker_app
  with check (exists (select 1 from service_case c where c.id = service_case_id and c.kind = 'CAUCION'));

alter table surety_request
  drop constraint surety_request_origen_distinto,
  drop column origin_case_id,
  drop column policy_number;

drop trigger baja_de_caucion_requisitos_de_fabrica on service_case;
drop function baja_de_caucion_requisitos_de_fabrica();

alter table service_case_requirement drop constraint service_case_requirement_stage_check;
alter table service_case_requirement add constraint service_case_requirement_stage_check
  check (stage in (
    'DENUNCIA', 'DOCUMENTACION', 'INSPECCION', 'LIQUIDACION', 'PAGO', 'CIERRE',
    'AVISO', 'RELEVAMIENTO', 'COTIZACION', 'ESTRATEGIA', 'DECISION', 'EMISION',
    'CONTACTO', 'DATOS', 'PROPUESTA',
    'PEDIDO', 'ENTREGA'
  ));

alter table service_case drop constraint service_case_kind_check;
alter table service_case add constraint service_case_kind_check check (kind in (
  'SINIESTRO', 'ENDOSO', 'COTIZACION', 'RENOVACION', 'RECLAMO_COMPANIA', 'FACTURACION', 'OTRO', 'COMERCIAL', 'CAUCION'
));
