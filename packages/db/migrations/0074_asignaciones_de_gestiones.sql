-- Asignaciones en las gestiones: un pedido puntual a otro integrante, igual que en una tarea.
--
-- Una asignación (`task_action`, 0026 y 0072) es de una tarea o de una gestión, nunca de las
-- dos. Valen las mismas reglas: la marca hecha quien la tiene y la quita, mientras esté
-- pendiente, quien la pidió. En la historia de la gestión queda con el evento ACCION.
-- Sirve para todas las gestiones, incluidos los siniestros y las oportunidades comerciales.

alter table task_action
  alter column task_id drop not null,
  add column service_case_id uuid references service_case (id),
  add constraint task_action_de_tarea_o_gestion check (num_nonnulls(task_id, service_case_id) = 1);

create index task_action_gestion_idx on task_action (service_case_id, created_at) where service_case_id is not null;

alter table service_case_event drop constraint service_case_event_kind_check;
alter table service_case_event add constraint service_case_event_kind_check check (kind in (
  'ALTA', 'NOTA', 'ESTADO', 'CIERRE', 'ASIGNACION', 'ETAPA', 'REQUISITO', 'PROPUESTA', 'INTERLOCUTOR', 'CONTACTO', 'ACCION'
));

drop policy task_action_leer on task_action;
create policy task_action_leer on task_action for select to broker_app
  using (
    exists (select 1 from task t where t.id = task_id)
    or exists (select 1 from service_case c where c.id = service_case_id)
  );

drop policy task_action_crear on task_action;
create policy task_action_crear on task_action for insert to broker_app
  with check (
    created_by_user_id = (select authz.usuario())
    and (
      exists (
        select 1 from task t
        where t.id = task_id
          and assigned_user_id in (select i.id from authz.integrantes_que_ven(t.party_id) i)
      )
      or exists (
        select 1 from service_case c
        where c.id = service_case_id
          and assigned_user_id in (select i.id from authz.integrantes_que_ven(c.party_id) i)
      )
    )
  );

drop policy task_action_marcar on task_action;
create policy task_action_marcar on task_action for update to broker_app
  using (
    assigned_user_id = (select authz.usuario())
    and (
      exists (select 1 from task t where t.id = task_id)
      or exists (select 1 from service_case c where c.id = service_case_id)
    )
  )
  with check (assigned_user_id = (select authz.usuario()));

drop policy task_action_quitar on task_action;
create policy task_action_quitar on task_action for delete to broker_app
  using (
    created_by_user_id = (select authz.usuario())
    and status = 'PENDIENTE'
    and (
      exists (select 1 from task t where t.id = task_id)
      or exists (select 1 from service_case c where c.id = service_case_id)
    )
  );
