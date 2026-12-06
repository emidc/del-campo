-- Reversa de 0041. Falla si ya hay usuarios con rol CLIENTE: darlos de baja no alcanza, hay
-- que decidir antes qué hacer con ellos.
drop policy risk_item_comment_crear on risk_item_comment;
create policy risk_item_comment_crear on risk_item_comment for insert to broker_app
  with check (exists (select 1 from risk_item i where i.id = item_id) and created_by_user_id = (select authz.usuario()));
drop policy risk_item_comment_leer on risk_item_comment;
create policy risk_item_comment_leer on risk_item_comment for select to broker_app
  using (exists (select 1 from risk_item i where i.id = item_id));
drop policy risk_item_leer_cliente on risk_item;
drop policy party_leer_cliente on party;
alter table risk_item_comment drop column for_client;
drop function authz.empresa_del_cliente();
alter table app_user drop constraint app_user_role_check;
alter table app_user
  add constraint app_user_role_check check (role in ('ADMINISTRADOR', 'OPERADOR', 'REVISOR'));
