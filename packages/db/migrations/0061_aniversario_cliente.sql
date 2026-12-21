-- Marketing: el aniversario como cliente (Emiliano, 21/12/2026). Se saluda a quien cumple
-- años con Del Campo desde su primera póliza, con el mismo modal y el mismo registro que el
-- cumpleaños: el motivo suma ANIVERSARIO, que también se puede marcar a mano.

alter table communication.policy_delivery
  drop constraint policy_delivery_reason_check,
  add constraint policy_delivery_reason_check check (reason in ('RENOVACION', 'PAGO', 'CUMPLEANOS', 'BIENVENIDA', 'ANIVERSARIO')),
  drop constraint policy_delivery_otro_es_momento,
  add constraint policy_delivery_otro_es_momento check (channel <> 'OTRO' or reason in ('CUMPLEANOS', 'BIENVENIDA', 'ANIVERSARIO'));
