-- La póliza renovada y el recordatorio de pago por WhatsApp, con las plantillas aprobadas por
-- Meta (12/12/2026). El envío apunta a su mensaje: así la fila muestra si se entregó, si se
-- leyó o si falló, y lleva a la conversación. Un mensaje es un solo envío.

alter table communication.policy_delivery
  add column whatsapp_message_id bigint references communication.message (id),
  add constraint policy_delivery_canal_del_mensaje check (channel = 'WHATSAPP' or whatsapp_message_id is null),
  add constraint policy_delivery_canal_del_hilo check (channel = 'EMAIL' or email_thread_id is null);

create unique index policy_delivery_mensaje on communication.policy_delivery (whatsapp_message_id)
  where whatsapp_message_id is not null;

-- La fila lleva a la conversación, cuyo id es el menor de los mensajes del teléfono; los de tipos
-- fuera de alcance no tenían índice por teléfono.
create index unsupported_message_wa_id on communication.unsupported_message (wa_id, id) where wa_id is not null;
