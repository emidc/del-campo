-- Reversa de 0074. No borra nada: con asignaciones de gestiones cargadas, falla y no cambia nada.
do $$
begin
  if exists (select 1 from public.task_action where service_case_id is not null)
    or exists (select 1 from public.service_case_event where kind = 'ACCION') then
    raise exception 'hay asignaciones de gestiones cargadas: 0074 no se revierte';
  end if;
end;
$$;

drop policy task_action_quitar on task_action;
create policy task_action_quitar on task_action for delete to broker_app
  using (
    created_by_user_id = (select authz.usuario())
    and status = 'PENDIENTE'
    and exists (select 1 from task t where t.id = task_id)
  );
drop policy task_action_marcar on task_action;
create policy task_action_marcar on task_action for update to broker_app
  using (assigned_user_id = (select authz.usuario()) and exists (select 1 from task t where t.id = task_id))
  with check (assigned_user_id = (select authz.usuario()));
drop policy task_action_crear on task_action;
create policy task_action_crear on task_action for insert to broker_app
  with check (
    created_by_user_id = (select authz.usuario())
    and exists (
      select 1 from task t
      where t.id = task_id
        and assigned_user_id in (select i.id from authz.integrantes_que_ven(t.party_id) i)
    )
  );
drop policy task_action_leer on task_action;
create policy task_action_leer on task_action for select to broker_app
  using (exists (select 1 from task t where t.id = task_id));

alter table service_case_event drop constraint service_case_event_kind_check;
alter table service_case_event add constraint service_case_event_kind_check check (kind in (
  'ALTA', 'NOTA', 'ESTADO', 'CIERRE', 'ASIGNACION', 'ETAPA', 'REQUISITO', 'PROPUESTA', 'INTERLOCUTOR', 'CONTACTO'
));

drop index task_action_gestion_idx;
alter table task_action
  drop constraint task_action_de_tarea_o_gestion,
  drop column service_case_id,
  alter column task_id set not null;
