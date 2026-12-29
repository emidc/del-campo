-- La baja es la última etapa de la caución (Emiliano, 29/12/2026: una sola gestión).
--
-- Entregada la póliza, la gestión sigue abierta y vence cuando termina la obligación: hasta 30
-- días antes está «vigente» y no aparece entre las que hay que mover.
--
--   * `surety_request.policy_number`: el número como figura en la póliza, para pedir la baja.

alter table service_case_requirement drop constraint service_case_requirement_stage_check;
alter table service_case_requirement add constraint service_case_requirement_stage_check
  check (stage in (
    'DENUNCIA', 'DOCUMENTACION', 'INSPECCION', 'LIQUIDACION', 'PAGO', 'CIERRE',
    'AVISO', 'RELEVAMIENTO', 'COTIZACION', 'ESTRATEGIA', 'DECISION', 'EMISION',
    'CONTACTO', 'DATOS', 'PROPUESTA',
    'PEDIDO', 'ENTREGA', 'BAJA'
  ));

-- Corre con los permisos de quien crea la gestión: RLS aplica.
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
    (new.id, 'ENTREGA', 'Fin estimado de la obligación registrado', 3),
    (new.id, 'BAJA', 'Nota o acta del beneficiario recibida, firmada y sellada', 1),
    (new.id, 'BAJA', 'Baja pedida a la compañía', 2),
    (new.id, 'BAJA', 'Endoso de baja recibido', 3),
    (new.id, 'BAJA', 'Endoso entregado al cliente, sin saldos pendientes', 4);
  return null;
end;
$$;

alter table surety_request
  add column policy_number text check (btrim(policy_number) <> '' and length(policy_number) <= 50);

-- Las que ya están abiertas suman la etapa; las cerradas quedan como están.
insert into service_case_requirement (service_case_id, stage, name, position)
select c.id, 'BAJA', r.name, r.position
from service_case c
cross join (values
  ('Nota o acta del beneficiario recibida, firmada y sellada', 1),
  ('Baja pedida a la compañía', 2),
  ('Endoso de baja recibido', 3),
  ('Endoso entregado al cliente, sin saldos pendientes', 4)
) as r (name, position)
where c.kind = 'CAUCION' and c.status <> 'CERRADA';

update service_case c set due_date = s.obligation_ends_on
from surety_request s
where s.service_case_id = c.id and c.kind = 'CAUCION' and c.status <> 'CERRADA'
  and not exists (
    select 1 from service_case_requirement r
    where r.service_case_id = c.id and r.stage <> 'BAJA' and r.done_at is null
  );
