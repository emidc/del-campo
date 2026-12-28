-- Las tareas que crea un agente por el MCP. La tarea es una tarea común (0017): lo que se
-- agrega al registro de agentes (0064) es cuál creó y la clave del hallazgo que la motivó.
--
-- La clave la define la skill del agente («vencimiento», «importes-endoso-5»). Con la póliza
-- o el cliente dice si un hallazgo ya tiene tarea, aunque lo encuentre otra corrida. Si la
-- tarea se elimina, el registro queda con la clave y sin el vínculo.

alter table agent_operation
  add column task_id uuid references task (id) on delete set null,
  add column task_key text check (task_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(task_key) <= 80);

create index agent_operation_task_idx on agent_operation (task_id) where task_id is not null;
create index agent_operation_task_key_idx on agent_operation (task_key) where task_key is not null;
