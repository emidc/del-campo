-- T-0073 — Los correos guardados en la ficha, agrupados por tema (D-0091).
--
-- Un tema es un hilo suelto, con su título, o una gestión de Broker OS que reúne varios
-- hilos (lo hablado con el cliente y con la compañía suele ir en correos distintos).
--
--   * `title`: el título que eligió el equipo; nulo, se muestra el asunto.
--   * `service_case_id`: la gestión del mismo cliente bajo la que queda el hilo.
--   * `removed_at`: un hilo marcado por error se quita. Sus correos y adjuntos se borran y
--     el hilo queda como marca, para que la sincronización no lo vuelva a copiar.
--
-- Si se elimina un cliente, sus hilos vuelven a «Por vincular» en vez de impedir el borrado
-- (los hilos bajo una gestión no llegan a este caso: una gestión ya impide eliminarlo).
--
-- Los adjuntos quedan sólo en Gmail (Emiliano, 10/12/2026): de cada uno se guarda el nombre,
-- el tipo y el tamaño, y el correo se abre en Gmail. Se van el hash y la ruta de Storage.
--
-- El equipo (`authz.es_admin()`) cambia el título, el cliente y la gestión, y quita hilos.

alter table communication.email_thread
  add column title              text check (title is null or btrim(title) <> ''),
  add column service_case_id    uuid references public.service_case (id),
  add column removed_at         timestamptz,
  add column removed_by_user_id uuid references public.app_user (id),
  add constraint email_thread_gestion_con_cliente check (service_case_id is null or party_id is not null),
  add constraint email_thread_quitado_por check ((removed_at is null) = (removed_by_user_id is null));

alter table communication.email_attachment
  drop column sha256,
  drop column storage_key;

create index email_thread_gestion on communication.email_thread (service_case_id) where service_case_id is not null;

grant update (title, party_id, linked_by_user_id, linked_at, service_case_id, removed_at, removed_by_user_id)
  on communication.email_thread to broker_app;
grant delete on communication.email_message, communication.email_attachment to broker_app;

create policy email_thread_editar on communication.email_thread for update to broker_app
  using ((select authz.es_admin())) with check ((select authz.es_admin()));
create policy email_message_borrar on communication.email_message for delete to broker_app
  using ((select authz.es_admin()));
create policy email_attachment_borrar on communication.email_attachment for delete to broker_app
  using ((select authz.es_admin()));

create function communication.hilos_del_cliente_eliminado() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update communication.email_thread
  set party_id = null, linked_at = null, linked_by_user_id = null, service_case_id = null
  where party_id = old.id;
  return old;
end $$;

create trigger party_hilos_por_vincular before delete on public.party
  for each row execute function communication.hilos_del_cliente_eliminado();
