-- Los avisos de las cargas de un agente (Emiliano, 28/12/2026) no se guardan: son las filas
-- de `agent_operation` (0064) que crearon algo, así que no pueden repetirse ni faltar. Esta
-- tabla guarda lo único que no se sabe de otro lado: quién marcó cada una como leída y
-- cuándo. Leer un aviso no cambia la carga.

create table agent_operation_read (
  operation_id uuid not null references agent_operation (id) on delete cascade,
  user_id uuid not null references app_user (id),
  read_at timestamptz not null default clock_timestamp(),
  primary key (operation_id, user_id)
);

create index agent_operation_read_user_idx on agent_operation_read (user_id);

alter table agent_operation_read enable row level security;

grant select, insert on agent_operation_read to broker_app;

-- Cada uno ve y marca sólo lo suyo.
create policy agent_operation_read_leer on agent_operation_read for select to broker_app
  using ((select authz.es_admin()) and user_id = (select authz.usuario()));
create policy agent_operation_read_crear on agent_operation_read for insert to broker_app
  with check ((select authz.es_admin()) and user_id = (select authz.usuario()));
