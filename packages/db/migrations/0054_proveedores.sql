-- Proveedores: las compañías de seguro, los estudios liquidadores, de riesgo y de abogados,
-- los talleres y otros con los que trabaja el equipo.
--
-- Como un prospecto (0025), un proveedor es una Party con un `party_role` vigente:
-- PROVEEDOR, con su categoría. No se lista entre los clientes. Las aseguradoras ya son Party
-- (0001): quedan como proveedores de categoría Compañía, y también las que se sumen después.
--
-- Un interlocutor de un siniestro puede apuntar a una Party (el cliente, uno de sus contactos
-- o un proveedor): la ficha muestra sus teléfonos y correos de la base. Se suma el rol Gestor,
-- quien lleva el siniestro en la compañía.

alter table party_role drop constraint party_role_role_check;
alter table party_role
  add constraint party_role_role_check check (role in ('PROSPECT', 'PROVEEDOR')),
  add column provider_category text check (provider_category in (
    'COMPANIA', 'LIQUIDADOR', 'ESTUDIO_DE_RIESGO', 'ABOGADOS', 'TALLER', 'OTRO'
  )),
  add constraint party_role_categoria_de_proveedor check ((role = 'PROVEEDOR') = (provider_category is not null));

grant insert (provider_category) on party_role to broker_app;
grant update (provider_category) on party_role to broker_app;

drop policy party_role_crear on party_role;
create policy party_role_crear on party_role for insert to broker_app
  with check (
    (select authz.es_admin()) and role in ('PROSPECT', 'PROVEEDOR') and created_by_user_id = (select authz.usuario())
  );

insert into party_role (party_id, role, provider_category)
select distinct i.organization_party_id, 'PROVEEDOR', 'COMPANIA'
from insurer i
where not exists (
  select 1 from party_role r where r.party_id = i.organization_party_id and r.role = 'PROVEEDOR' and r.valid_to is null
);

create function aseguradora_es_proveedor() returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  insert into party_role (party_id, role, provider_category)
  select new.organization_party_id, 'PROVEEDOR', 'COMPANIA'
  where not exists (
    select 1 from party_role r where r.party_id = new.organization_party_id and r.role = 'PROVEEDOR' and r.valid_to is null
  );
  return null;
end;
$$;

create trigger aseguradora_es_proveedor
  after insert on insurer
  for each row execute function aseguradora_es_proveedor();

-- Un proveedor que vino del módulo Proveedores de Zoho guarda su «ID de registro».
alter table party_source_link drop constraint party_source_link_source_entity_type_check;
alter table party_source_link add constraint party_source_link_source_entity_type_check
  check (source_entity_type in ('Contactos', 'Cuentas', 'Proveedores'));

alter table service_case_contact drop constraint service_case_contact_role_check;
alter table service_case_contact
  add constraint service_case_contact_role_check check (role in (
    'CLIENTE', 'COMPANIA', 'GESTOR', 'PERITO', 'TALLER', 'LIQUIDADOR', 'ABOGADO', 'TERCERO', 'OTRO'
  )),
  add column party_id uuid references party (id);

create index service_case_contact_party_idx on service_case_contact (party_id) where party_id is not null;

-- Un contacto que es interlocutor de un siniestro no se elimina: se avisa como las gestiones.
create or replace function public.bloqueos_de_contacto(contacto uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when exists (select 1 from public.policy_version where holder_party_id = contacto) then 'POLIZAS' end,
    case when exists (select 1 from public.service_case where party_id = contacto)
      or exists (select 1 from public.service_case_contact where party_id = contacto) then 'GESTIONES' end,
    case when exists (select 1 from public.task where party_id = contacto) then 'TAREAS' end
  ], null)
$$;
