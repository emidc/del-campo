-- Reversa de 0041. Falla si ya hay usuarios con rol CLIENTE: darlos de baja no alcanza, hay
-- que decidir antes qué hacer con ellos.
create or replace function authz.nombre_integrante(usuario uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(u.display_name, u.email) from public.app_user u
  where u.id = usuario and authz.usuario() is not null
$$;
create or replace function authz.foto_integrante(usuario uuid) returns table (photo bytea, photo_type text)
language sql stable security definer set search_path = '' as $$
  select u.photo, u.photo_type from public.app_user u
  where u.id = usuario and u.photo is not null and authz.usuario() is not null
$$;
create or replace function authz.equipo_visible() returns table (id uuid, email text, nombre text, con_foto boolean)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email, coalesce(u.display_name, u.email), u.photo is not null
  from public.app_user u
  where authz.usuario() is not null
    and u.status = 'ACTIVE'
    and u.role in ('ADMINISTRADOR', 'OPERADOR')
  order by coalesce(u.display_name, u.email), u.email
$$;
create or replace function authz.integrantes_que_ven(cliente uuid) returns table (id uuid, email text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email from public.app_user u
  where authz.usuario() is not null
    and u.status = 'ACTIVE'
    and u.role in ('ADMINISTRADOR', 'OPERADOR')
  order by u.email
$$;
create or replace function authz.correo_integrante(usuario uuid) returns text
language sql stable security definer set search_path = '' as $$
  select u.email from public.app_user u
  where u.id = usuario and u.status = 'ACTIVE' and u.role is not null
    and authz.usuario() is not null
$$;
drop policy risk_item_version_crear on risk_item_version;
create policy risk_item_version_crear on risk_item_version for insert to broker_app
  with check (exists (select 1 from risk_item i where i.id = item_id) and created_by_user_id = (select authz.usuario()));
drop policy risk_item_version_leer on risk_item_version;
create policy risk_item_version_leer on risk_item_version for select to broker_app
  using (exists (select 1 from risk_item i where i.id = item_id));
drop policy risk_item_comment_crear on risk_item_comment;
create policy risk_item_comment_crear on risk_item_comment for insert to broker_app
  with check (exists (select 1 from risk_item i where i.id = item_id) and created_by_user_id = (select authz.usuario()));
drop policy risk_item_comment_leer on risk_item_comment;
create policy risk_item_comment_leer on risk_item_comment for select to broker_app
  using (exists (select 1 from risk_item i where i.id = item_id));
drop function authz.version_vigente(uuid);
drop policy risk_item_leer_cliente on risk_item;
drop policy party_leer_cliente on party;
alter table risk_item_comment drop constraint risk_item_comment_del_cliente_es_para_el, drop column from_client, drop column for_client;
drop function authz.empresa_del_cliente();
alter table app_user drop constraint app_user_role_check;
alter table app_user
  add constraint app_user_role_check check (role in ('ADMINISTRADOR', 'OPERADOR', 'REVISOR'));
