-- Dirección de cada cliente y ubicaciones de cada empresa, editables desde la ficha.
--
-- La dirección va en `party` con los mismos nombres que la ubicación: domicilio
-- (`address`), distrito (`locality`), provincia (`province`) y código postal
-- (`postal_code`). Las cuatro pueden quedar vacías. En Zoho son los campos «para
-- correspondencia» del contacto y «de facturación» de la cuenta (`direcciones-zoho.ts`).
--
-- Las ubicaciones son las de `client_location` (0029), que ya usa el agente de riesgos:
-- acá suman código postal y el equipo las puede corregir y borrar. Una ubicación con
-- condiciones, relevamientos o conclusiones de riesgos no se borra (lo impiden sus FK).

alter table party
  add column address text check (address is null or (btrim(address) <> '' and length(address) <= 300)),
  add column locality text check (locality is null or (btrim(locality) <> '' and length(locality) <= 120)),
  add column province text check (province is null or (btrim(province) <> '' and length(province) <= 120)),
  add column postal_code text check (postal_code is null or (btrim(postal_code) <> '' and length(postal_code) <= 20));

grant update (address, locality, province, postal_code) on party to broker_app;

alter table client_location
  add column postal_code text check (postal_code is null or (btrim(postal_code) <> '' and length(postal_code) <= 20)),
  add column updated_by_user_id uuid references app_user (id),
  add column updated_at timestamptz;

grant update (name, address, locality, province, postal_code, updated_by_user_id, updated_at) on client_location to broker_app;
grant delete on client_location to broker_app;

create policy client_location_editar on client_location for update to broker_app
  using ((select authz.es_admin()) and authz.ve_cliente(party_id))
  with check ((select authz.es_admin()) and updated_by_user_id = (select authz.usuario()));
create policy client_location_borrar on client_location for delete to broker_app
  using ((select authz.es_admin()) and authz.ve_cliente(party_id));
