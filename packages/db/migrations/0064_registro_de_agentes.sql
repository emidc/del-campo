-- Quién hizo cada carga del MCP (Broker OS V1.1, punto 1). `audit_event` sigue siendo el
-- registro general, sin payloads; esta tabla guarda, por cada escritura de un agente, lo que
-- sabe el servidor (usuario, aplicación conectada, póliza o cliente y resultado) y lo que
-- declara el agente (nombre, skill, documento, quién aprobó), que el servidor no comprueba.
--
-- Se escribe en la misma transacción que la carga: si falla una, no queda la otra. Sólo
-- inserción. Si se borra la póliza, el cliente o el comentario, el registro queda sin el vínculo.
--
-- `renewal_mode_requested` y `renewal_mode_saved` son la modalidad de renovación que pidió el
-- agente y la que se guardó: separan las confirmadas de las cargadas como MANUAL por omisión.

create table agent_operation (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default clock_timestamp(),
  user_id uuid not null references app_user (id),
  connection text not null check (connection in ('OAUTH', 'TOKEN')),
  connected_app text check (length(connected_app) <= 200),
  tool text not null check (tool ~ '^[a-z][a-z_]{2,63}$'),
  outcome text not null check (outcome in ('CREATED', 'EXISTING', 'CONFLICT')),
  policy_id uuid references policy (id) on delete set null,
  party_id uuid references party (id) on delete set null,
  comment_id uuid references policy_comment (id) on delete set null,
  agent_name text check (length(agent_name) <= 120),
  skill_name text check (length(skill_name) <= 120),
  skill_version text check (length(skill_version) <= 120),
  source_drive_file_id text check (length(source_drive_file_id) <= 200),
  approved_by text check (length(approved_by) <= 120),
  execution_id text check (length(execution_id) <= 120),
  execution_mode text not null default 'SUPERVISADA' check (execution_mode in ('SUPERVISADA', 'AUTONOMA')),
  renewal_mode_requested text check (renewal_mode_requested in ('MANUAL', 'AUTOMATIC', 'SIN_CONFIRMAR')),
  renewal_mode_saved text check (renewal_mode_saved in ('MANUAL', 'AUTOMATIC'))
);

create index agent_operation_policy_idx on agent_operation (policy_id, created_at);
create index agent_operation_party_idx on agent_operation (party_id);
create index agent_operation_comment_idx on agent_operation (comment_id);

alter table agent_operation enable row level security;

grant select, insert on agent_operation to broker_app;

create policy agent_operation_leer on agent_operation for select to broker_app
  using ((select authz.es_admin()));
create policy agent_operation_crear on agent_operation for insert to broker_app
  with check ((select authz.es_admin()) and user_id = (select authz.usuario()));
