-- Reversa de 0043. Los títulos y las gestiones de los hilos se pierden; los hilos quitados
-- vuelven a verse, sin correos.
drop trigger party_hilos_por_vincular on public.party;
drop function communication.hilos_del_cliente_eliminado();
drop policy email_attachment_borrar on communication.email_attachment;
drop policy email_message_borrar on communication.email_message;
drop policy email_thread_editar on communication.email_thread;
revoke delete on communication.email_message, communication.email_attachment from broker_app;
revoke update on communication.email_thread from broker_app;
drop index communication.email_thread_gestion;
-- Vuelven vacías: los adjuntos guardados después de 0043 no tienen archivo en Storage.
alter table communication.email_attachment
  add column sha256 bytea check (length(sha256) = 32),
  add column storage_key text;
alter table communication.email_thread
  drop constraint email_thread_quitado_por,
  drop constraint email_thread_gestion_con_cliente,
  drop column removed_by_user_id,
  drop column removed_at,
  drop column service_case_id,
  drop column title;
