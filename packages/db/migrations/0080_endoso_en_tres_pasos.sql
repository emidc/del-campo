-- Gestión de endoso en tres pasos: Pedido, Emisión, y Control y entrega (Emiliano, 29/12/2026).
--
-- Como en una renovación (0069) o una caución (0075), el paso no se guarda: es el del primer
-- requisito pendiente. Acá cada paso tiene un solo requisito.
--
--   * `service_case.request_number`: el número de solicitud que da la compañía, para reclamar.

alter table service_case
  add column request_number text check (btrim(request_number) <> '' and length(request_number) <= 50);

grant update (request_number) on service_case to broker_app;

-- Corre con los permisos de quien crea la gestión: RLS aplica.
create function endoso_requisitos_de_fabrica() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  insert into service_case_requirement (service_case_id, stage, name, position)
  values
    (new.id, 'PEDIDO', 'Pedido enviado a la compañía', 1),
    (new.id, 'EMISION', 'Endoso recibido', 1),
    (new.id, 'ENTREGA', 'Endoso controlado y enviado al cliente', 1);
  return null;
end;
$$;

create trigger endoso_requisitos_de_fabrica
  after insert on service_case
  for each row when (new.kind = 'ENDOSO')
  execute function endoso_requisitos_de_fabrica();

-- Los endosos abiertos suman los pasos; los cerrados quedan como están. El que ya espera a la
-- compañía tiene el pedido hecho: por quien lo marcó así, y en esa fecha.
insert into service_case_requirement (service_case_id, stage, name, position, done_at, done_by_user_id)
select c.id, r.stage, r.name, 1,
  case when r.stage = 'PEDIDO' then e.created_at end,
  case when r.stage = 'PEDIDO' then e.author_user_id end
from service_case c
cross join (values
  ('PEDIDO', 'Pedido enviado a la compañía'),
  ('EMISION', 'Endoso recibido'),
  ('ENTREGA', 'Endoso controlado y enviado al cliente')
) as r (stage, name)
left join lateral (
  select v.created_at, v.author_user_id
  from service_case_event v
  where v.service_case_id = c.id and v.to_status = 'ESPERANDO_COMPANIA' and v.author_user_id is not null
  order by v.created_at desc
  limit 1
) e on c.status = 'ESPERANDO_COMPANIA'
where c.kind = 'ENDOSO' and c.status <> 'CERRADA';
