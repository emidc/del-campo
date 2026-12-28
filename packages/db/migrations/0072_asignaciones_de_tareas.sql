-- Asignaciones de una tarea con seguimiento, y sumarle el cliente a una tarea interna.
--
-- 1. Cada asignación (`task_action`, 0026) puede tener su fecha y contar cómo quedó. Las que
--    ya existen quedan sin fecha.
-- 2. Quien la pidió puede quitarla mientras esté pendiente. Marcarla hecha, o volverla a
--    pendiente, sigue siendo sólo de la persona asignada.
-- 3. El cliente de una tarea se puede cargar después de crearla. La política de 0017 ya
--    exige ver al cliente, y el disparador, que la gestión sea suya.

alter table task_action
  add column due_date date,
  add column outcome text check (btrim(outcome) <> '' and length(outcome) <= 2000);

create index task_action_pedidas_idx on task_action (created_by_user_id);

grant update (outcome) on task_action to broker_app;
grant delete on task_action to broker_app;
grant update (party_id) on task to broker_app;

create policy task_action_quitar on task_action for delete to broker_app
  using (
    created_by_user_id = (select authz.usuario())
    and status = 'PENDIENTE'
    and exists (select 1 from task t where t.id = task_id)
  );
