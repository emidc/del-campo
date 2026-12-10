-- Comunicación con clientes (Emiliano, 10/12/2026): la póliza renovada y el recordatorio de
-- pago se envían desde Broker OS, y cada envío queda registrado para mostrarlo en la fila con
-- el ícono del canal, en lugar de escribir «Enviada x mail» en el comentario. Lo escribe la
-- conexión dueña después de enviar, a nombre de quien tocó el botón; el equipo lo lee.

create table communication.policy_delivery (
  id                 uuid primary key default gen_random_uuid(),
  -- Si se elimina la póliza (una carga equivocada), sus envíos se van con ella.
  policy_id          uuid not null references public.policy (id) on delete cascade,
  reason             text not null check (reason in ('RENOVACION', 'PAGO')),
  installment_number integer check (installment_number > 0),
  channel            text not null check (channel in ('EMAIL', 'WHATSAPP')),
  recipient          text not null check (recipient <> ''),
  sent_by_user_id    uuid not null references public.app_user (id),
  sent_at            timestamptz not null default now(),
  -- El mail enviado, guardado como hilo en la ficha del cliente.
  email_thread_id    uuid references communication.email_thread (id),
  check ((reason = 'PAGO') = (installment_number is not null))
);

create index policy_delivery_policy on communication.policy_delivery (policy_id, sent_at desc);
-- La pestaña Comunicación marca el mail de un envío buscando por su hilo.
create index policy_delivery_hilo on communication.policy_delivery (email_thread_id) where email_thread_id is not null;

alter table communication.policy_delivery enable row level security;
grant select on communication.policy_delivery to broker_app;
create policy policy_delivery_leer on communication.policy_delivery for select to broker_app
  using ((select authz.es_admin()));
