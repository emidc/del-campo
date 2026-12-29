-- Reversa de 0076. Con alguna baja empezada, falla y no cambia nada. El número de póliza se pierde.
do $$
begin
  if exists (select 1 from public.service_case_requirement where stage = 'BAJA' and done_at is not null) then
    raise exception 'hay bajas de caución empezadas: 0076 no se revierte';
  end if;
end;
$$;

delete from service_case_requirement where stage = 'BAJA';

alter table surety_request drop column policy_number;

create or replace function caucion_requisitos_de_fabrica() returns trigger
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

alter table service_case_requirement drop constraint service_case_requirement_stage_check;
alter table service_case_requirement add constraint service_case_requirement_stage_check
  check (stage in (
    'DENUNCIA', 'DOCUMENTACION', 'INSPECCION', 'LIQUIDACION', 'PAGO', 'CIERRE',
    'AVISO', 'RELEVAMIENTO', 'COTIZACION', 'ESTRATEGIA', 'DECISION', 'EMISION',
    'CONTACTO', 'DATOS', 'PROPUESTA',
    'PEDIDO', 'ENTREGA'
  ));
