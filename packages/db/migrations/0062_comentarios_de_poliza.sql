-- Comentarios del equipo en la ficha de póliza (Emiliano, 21/12/2026). Reemplazan las
-- secciones de vínculos documentales y referencias del origen, que nadie usaba. Cada
-- comentario guarda quién lo escribió y cuándo; se agregan y se borran, no se editan. Se
-- borran con la póliza. Es de uso interno: el portal no los lee.

create table policy_comment (
  id uuid primary key default gen_random_uuid(),
  policy_id uuid not null references policy (id) on delete cascade,
  body text not null check (btrim(body) <> '' and length(body) <= 5000),
  created_by_user_id uuid not null references app_user (id),
  created_at timestamptz not null default clock_timestamp()
);

create index policy_comment_policy_idx on policy_comment (policy_id, created_at desc);

alter table policy_comment enable row level security;

grant select, delete on policy_comment to broker_app;
grant insert (policy_id, body, created_by_user_id) on policy_comment to broker_app;

create policy policy_comment_leer on policy_comment for select to broker_app
  using ((select authz.es_admin()) and authz.ve_poliza(policy_id));
create policy policy_comment_crear on policy_comment for insert to broker_app
  with check ((select authz.es_admin()) and authz.ve_poliza(policy_id) and created_by_user_id = (select authz.usuario()));
create policy policy_comment_borrar on policy_comment for delete to broker_app
  using ((select authz.es_admin()) and authz.ve_poliza(policy_id));
