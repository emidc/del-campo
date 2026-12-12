-- Reversa de 0046: los envíos por WhatsApp quedan sin su mensaje; los mensajes siguen en la conversación.
drop index communication.unsupported_message_wa_id;
alter table communication.policy_delivery
  drop constraint policy_delivery_canal_del_hilo,
  drop constraint policy_delivery_canal_del_mensaje,
  drop column whatsapp_message_id;
