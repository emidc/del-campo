-- T-0064 / T-0060 — Portal de empresa: el usuario cliente.
--
-- Un usuario cliente (rol CLIENTE) está asociado a una sola empresa por `client_assignment`
-- y en el portal ve sólo el panel de riesgos de esa empresa: Riesgos, Acciones y
-- Transferencia. Puede comentar esos ítems; no puede editarlos.
--
-- Por qué no le abre nada más:
--   * `authz.es_admin()` («es del equipo») sigue siendo ADMINISTRADOR u OPERADOR: todas las
--     políticas que cuelgan de él le dan falso a un cliente.
--   * `authz.clientes_asignados()` sólo mira asignaciones de un OPERADOR: la asignación de
--     un cliente no le abre `ve_cliente` ni `ve_poliza`.
--   * Las políticas nuevas son sólo para `broker_app` y exigen el rol CLIENTE y la empresa
--     asignada vigente.
--
-- Comentarios: los del equipo son internos salvo que se marquen para la empresa
-- (`for_client`). El cliente ve sólo esos y los de su empresa, y lo que escribe es siempre
-- para el equipo y la empresa (`from_client`, guardado al escribirlo).
--
-- Versiones: el cliente lee sólo la vigente de cada ítem (la historia puede tener columnas
-- de trabajo que después se limpiaron) y no escribe ninguna: no edita ni da de baja.
--
-- Funciones del equipo: las que devuelven correos, nombres o fotos del equipo pasan a
-- exigir ser del equipo. `nombre_integrante` le sigue dando al cliente el nombre de quien
-- firmó un comentario que ve: alguien del equipo o de su misma empresa.

alter table app_user drop constraint app_user_role_check;
alter table app_user
  add constraint app_user_role_check check (role in ('ADMINISTRADOR', 'OPERADOR', 'REVISOR', 'CLIENTE'));

comment on column app_user.role is
  'Administrador u Operador: el equipo Del Campo. Cliente: entra al portal y ve sólo su empresa (T-0064). Revisor: sin acceso.';

-- La empresa del cliente que consulta: la de su asignación vigente. Null para el equipo.
create function authz.empresa_del_cliente() returns uuid
language sql stable security definer set search_path = '' as $$
  select a.client_party_id from public.client_assignment a
  where authz.rol() = 'CLIENTE'
    and a.user_id = authz.usuario()
    and a.valid @> pg_catalog.now()
  order by pg_catalog.lower(a.valid) desc
  limit 1
$$;

revoke all on function authz.empresa_del_cliente() from public;
grant execute on function authz.empresa_del_cliente() to broker_app, broker_mcp;

alter table risk_item_comment
  add column for_client boolean not null default false,
  add column from_client boolean not null default false,
  add constraint risk_item_comment_del_cliente_es_para_el check (not from_client or for_client);
comment on column risk_item_comment.for_client is
  'T-0064: el comentario se ve en el portal de la empresa. Los del cliente lo son siempre.';
comment on column risk_item_comment.from_client is
  'T-0064: lo escribió un usuario de la empresa desde el portal.';

-- El cliente lee la fila de su empresa (el nombre) y sus ítems de las tres listas del panel.
create policy party_leer_cliente on party for select to broker_app
  using (id = (select authz.empresa_del_cliente()));

create policy risk_item_leer_cliente on risk_item for select to broker_app
  using (party_id = (select authz.empresa_del_cliente()) and list in ('RIESGO', 'ACCION', 'TRANSFERENCIA'));

-- Comentarios: el equipo ve todos; el cliente, sólo los que son para la empresa.
drop policy risk_item_comment_leer on risk_item_comment;
create policy risk_item_comment_leer on risk_item_comment for select to broker_app
  using (exists (select 1 from risk_item i where i.id = item_id) and ((select authz.es_admin()) or for_client));

drop policy risk_item_comment_crear on risk_item_comment;
create policy risk_item_comment_crear on risk_item_comment for insert to broker_app
  with check (
    exists (select 1 from risk_item i where i.id = item_id)
    and created_by_user_id = (select authz.usuario())
    and (
      ((select authz.es_admin()) and not from_client)
      or ((select authz.rol()) = 'CLIENTE' and from_client and for_client and agent is null)
    )
  );

-- La versión vigente de un ítem. SECURITY DEFINER: la política de lectura de versiones la
-- usa sin volver a pasar por sí misma.
create function authz.version_vigente(item uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select v.id from public.risk_item_version v where v.item_id = item order by v.created_at desc, v.id desc limit 1
$$;

revoke all on function authz.version_vigente(uuid) from public;
grant execute on function authz.version_vigente(uuid) to broker_app, broker_mcp;

drop policy risk_item_version_leer on risk_item_version;
create policy risk_item_version_leer on risk_item_version for select to broker_app
  using (
    exists (select 1 from risk_item i where i.id = item_id)
    and ((select authz.es_admin()) or id = authz.version_vigente(item_id))
  );

drop policy risk_item_version_crear on risk_item_version;
create policy risk_item_version_crear on risk_item_version for insert to broker_app
  with check ((select authz.es_admin()) and exists (select 1 from risk_item i where i.id = item_id) and created_by_user_id = (select authz.usuario()));

-- ── Funciones del equipo: sólo para el equipo ────────────────────────────────

create or replace function authz.correo_integrante(usuario uuid) returns text
language sql stable security definer set search_path = '' as $$
  select u.email from public.app_user u
  where u.id = usuario and u.status = 'ACTIVE' and u.role is not null
    and authz.es_admin()
$$;

create or replace function authz.integrantes_que_ven(cliente uuid) returns table (id uuid, email text)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email from public.app_user u
  where authz.es_admin()
    and u.status = 'ACTIVE'
    and u.role in ('ADMINISTRADOR', 'OPERADOR')
  order by u.email
$$;

create or replace function authz.equipo_visible() returns table (id uuid, email text, nombre text, con_foto boolean)
language sql stable security definer set search_path = '' as $$
  select u.id, u.email, coalesce(u.display_name, u.email), u.photo is not null
  from public.app_user u
  where authz.es_admin()
    and u.status = 'ACTIVE'
    and u.role in ('ADMINISTRADOR', 'OPERADOR')
  order by coalesce(u.display_name, u.email), u.email
$$;

create or replace function authz.foto_integrante(usuario uuid) returns table (photo bytea, photo_type text)
language sql stable security definer set search_path = '' as $$
  select u.photo, u.photo_type from public.app_user u
  where u.id = usuario and u.photo is not null and authz.es_admin()
$$;

-- El equipo ve el nombre de cualquiera; un cliente, el del equipo, el suyo y el de las
-- personas de su misma empresa.
create or replace function authz.nombre_integrante(usuario uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(u.display_name, u.email) from public.app_user u
  where u.id = usuario and authz.usuario() is not null
    and (
      authz.es_admin()
      or u.role in ('ADMINISTRADOR', 'OPERADOR')
      or u.id = authz.usuario()
      or exists (
        select 1 from public.client_assignment a
        where a.user_id = u.id and a.client_party_id = authz.empresa_del_cliente()
      )
    )
$$;
