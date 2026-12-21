-- Reversa de 0061. Borra los envíos de aniversario.
delete from communication.policy_delivery where reason = 'ANIVERSARIO';
alter table communication.policy_delivery
  drop constraint policy_delivery_otro_es_momento,
  add constraint policy_delivery_otro_es_momento check (channel <> 'OTRO' or reason in ('CUMPLEANOS', 'BIENVENIDA')),
  drop constraint policy_delivery_reason_check,
  add constraint policy_delivery_reason_check check (reason in ('RENOVACION', 'PAGO', 'CUMPLEANOS', 'BIENVENIDA'));
