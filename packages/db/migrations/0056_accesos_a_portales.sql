-- Accesos de los productores al portal web de cada compañía.
--
-- Cada compañía le da a cada productor inscripto un usuario y una contraseña para su portal.
-- Se guardan en la ficha de la compañía, uno por fila: el productor, el usuario, la
-- contraseña, el código de productor y la dirección del portal.
--
-- La contraseña llega cifrada desde la app (AES-256-GCM con `PORTALES_KEY`, que vive en
-- Vercel y no en la base): una copia de la base sola no alcanza para leerla. La ve el equipo
-- cuando la pide, y cada vez queda en `audit_event` (`portal_access.reveal`). El portal de
-- clientes no la lee y ninguna herramienta del MCP la expone.
--
-- Se borran con la parte, como las notas.

create table portal_access (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references party (id) on delete cascade,
  producer text not null check (btrim(producer) <> '' and length(producer) <= 80),
  username text not null check (btrim(username) <> '' and length(username) <= 200),
  -- iv (12 bytes) · tag (16) · texto cifrado. Nula mientras no se cargó.
  password_cipher bytea check (octet_length(password_cipher) between 29 and 1024),
  producer_code text check (producer_code is null or (btrim(producer_code) <> '' and length(producer_code) <= 60)),
  portal_url text check (portal_url is null or (portal_url ~ '^https?://' and length(portal_url) <= 500)),
  password_changed_at timestamptz,
  password_changed_by_user_id uuid references app_user (id),
  created_by_user_id uuid not null references app_user (id),
  created_at timestamptz not null default clock_timestamp(),
  updated_by_user_id uuid references app_user (id),
  updated_at timestamptz,
  constraint portal_access_cambio_de_clave check ((password_cipher is null) = (password_changed_at is null))
);

create index portal_access_party_idx on portal_access (party_id, producer);

alter table portal_access enable row level security;

grant select, delete on portal_access to broker_app;
grant insert (party_id, producer, username, password_cipher, producer_code, portal_url,
  password_changed_at, password_changed_by_user_id, created_by_user_id) on portal_access to broker_app;
grant update (producer, username, password_cipher, producer_code, portal_url,
  password_changed_at, password_changed_by_user_id, updated_by_user_id, updated_at) on portal_access to broker_app;

create policy portal_access_leer on portal_access for select to broker_app
  using ((select authz.es_admin()));
create policy portal_access_crear on portal_access for insert to broker_app
  with check ((select authz.es_admin()) and created_by_user_id = (select authz.usuario()));
create policy portal_access_editar on portal_access for update to broker_app
  using ((select authz.es_admin()))
  with check ((select authz.es_admin()) and updated_by_user_id = (select authz.usuario()));
create policy portal_access_borrar on portal_access for delete to broker_app
  using ((select authz.es_admin()));
