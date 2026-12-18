-- Reversa de 0057. Borra las direcciones de los clientes y el código postal de las ubicaciones.
drop policy client_location_borrar on client_location;
drop policy client_location_editar on client_location;
revoke delete on client_location from broker_app;
revoke update (name, address, locality, province, postal_code, updated_by_user_id, updated_at) on client_location from broker_app;
alter table client_location drop column postal_code, drop column updated_by_user_id, drop column updated_at;
revoke update (address, locality, province, postal_code) on party from broker_app;
alter table party drop column address, drop column locality, drop column province, drop column postal_code;
