-- Reversa de 0072. Se pierden la fecha de las asignaciones y cómo quedaron.
drop policy task_action_quitar on task_action;
revoke update (party_id) on task from broker_app;
revoke delete on task_action from broker_app;
drop index task_action_pedidas_idx;
alter table task_action drop column outcome, drop column due_date;
