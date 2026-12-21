-- Reversa de 0060. Borra el permiso para ofertas, las oportunidades, el umbral y los envíos
-- de cumpleaños y bienvenida.
drop table marketing_setting;
drop table marketing_opportunity;
drop table party_marketing;
drop policy policy_delivery_marcar on communication.policy_delivery;
revoke insert on communication.policy_delivery from broker_app;
delete from communication.policy_delivery where reason in ('CUMPLEANOS', 'BIENVENIDA');
alter table communication.policy_delivery
  drop constraint policy_delivery_otro_es_momento,
  drop constraint policy_delivery_channel_check,
  add constraint policy_delivery_channel_check check (channel in ('EMAIL', 'WHATSAPP')),
  drop constraint policy_delivery_reason_check,
  add constraint policy_delivery_reason_check check (reason in ('RENOVACION', 'PAGO'));
