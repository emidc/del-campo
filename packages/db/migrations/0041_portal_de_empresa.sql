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
-- (`for_client`). El cliente ve sólo esos y los suyos, y lo que escribe es siempre para el
-- equipo y la empresa.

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

alter table risk_item_comment add column for_client boolean not null default false;
comment on column risk_item_comment.for_client is
  'T-0064: el comentario se ve en el portal de la empresa. Los del cliente lo son siempre.';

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
    and ((select authz.es_admin()) or (for_client and agent is null))
  );
