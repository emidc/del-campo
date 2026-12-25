-- Gestores de cada compañía (pedido de Emiliano, 24/12/2026).
--
-- Cada compañía asigna gestores a los siniestros. Se guardan en la ficha de la compañía, uno
-- por fila: nombre, teléfono y mail. Al sumar un interlocutor «Gestor» a un siniestro se
-- elige de esta lista, y la ficha sugiere los que ya aparecen como interlocutores o en los
-- correos de los siniestros de la compañía.
--
-- No son Party: no se listan entre los clientes. Lo ve y lo edita el equipo, como los accesos
-- al portal (0056). Se borran con la parte; cada baja queda en `audit_event`.

create table insurer_handler (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references party (id) on delete cascade,
  name text not null check (btrim(name) <> '' and length(name) <= 120),
  phone text check (phone is null or (btrim(phone) <> '' and length(phone) <= 60)),
  email text check (email is null or (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(email) <= 200)),
  created_by_user_id uuid not null references app_user (id),
  created_at timestamptz not null default clock_timestamp(),
  updated_by_user_id uuid references app_user (id),
  updated_at timestamptz
);

create index insurer_handler_party_idx on insurer_handler (party_id, lower(name));
-- El mismo mail no se carga dos veces en una compañía.
create unique index insurer_handler_mail_unico on insurer_handler (party_id, email) where email is not null;

alter table insurer_handler enable row level security;

grant select, delete on insurer_handler to broker_app;
grant insert (party_id, name, phone, email, created_by_user_id) on insurer_handler to broker_app;
grant update (name, phone, email, updated_by_user_id, updated_at) on insurer_handler to broker_app;

create policy insurer_handler_leer on insurer_handler for select to broker_app
  using ((select authz.es_admin()));
create policy insurer_handler_crear on insurer_handler for insert to broker_app
  with check ((select authz.es_admin()) and created_by_user_id = (select authz.usuario()));
create policy insurer_handler_editar on insurer_handler for update to broker_app
  using ((select authz.es_admin()))
  with check ((select authz.es_admin()) and updated_by_user_id = (select authz.usuario()));
create policy insurer_handler_borrar on insurer_handler for delete to broker_app
  using ((select authz.es_admin()));
