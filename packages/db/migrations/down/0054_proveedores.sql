-- Reversa de 0054. Los proveedores que no son aseguradoras vuelven a ser Party sueltas (se
-- listan como clientes) y los interlocutores pierden el vínculo con su Party. Un interlocutor
-- Gestor pasa a Otro.

create or replace function public.bloqueos_de_contacto(contacto uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when exists (select 1 from public.policy_version where holder_party_id = contacto) then 'POLIZAS' end,
    case when exists (select 1 from public.service_case where party_id = contacto) then 'GESTIONES' end,
    case when exists (select 1 from public.task where party_id = contacto) then 'TAREAS' end
  ], null)
$$;

drop index service_case_contact_party_idx;
alter table service_case_contact drop column party_id;
alter table service_case_contact drop constraint service_case_contact_role_check;
update service_case_contact set role = 'OTRO' where role = 'GESTOR';
alter table service_case_contact add constraint service_case_contact_role_check
  check (role in ('CLIENTE', 'COMPANIA', 'PERITO', 'TALLER', 'LIQUIDADOR', 'ABOGADO', 'TERCERO', 'OTRO'));

delete from party_source_link where source_entity_type = 'Proveedores';
alter table party_source_link drop constraint party_source_link_source_entity_type_check;
alter table party_source_link add constraint party_source_link_source_entity_type_check
  check (source_entity_type in ('Contactos', 'Cuentas'));

drop trigger aseguradora_es_proveedor on insurer;
drop function aseguradora_es_proveedor();

drop policy party_role_crear on party_role;
create policy party_role_crear on party_role for insert to broker_app
  with check ((select authz.es_admin()) and role = 'PROSPECT' and created_by_user_id = (select authz.usuario()));
revoke update (provider_category) on party_role from broker_app;
revoke insert (provider_category) on party_role from broker_app;

-- Un rol no se borra (INV-004) salvo con la marca del borrado definitivo, que vale en esta
-- transacción.
select set_config('broker.borrado_definitivo', 'on', true);
delete from party_role where role = 'PROVEEDOR';
select set_config('broker.borrado_definitivo', '', true);

alter table party_role
  drop constraint party_role_categoria_de_proveedor,
  drop column provider_category,
  drop constraint party_role_role_check;
alter table party_role add constraint party_role_role_check check (role in ('PROSPECT'));
