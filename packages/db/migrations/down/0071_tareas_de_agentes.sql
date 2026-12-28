-- Reversa de 0071. Las tareas quedan; se pierde qué agente las creó y por qué hallazgo.
alter table agent_operation drop column task_key, drop column task_id;
