-- Reversa de 0040. Falla si ya hay ítems en RETENCION o FALTANTE: darlos de baja no alcanza,
-- hay que decidir antes qué hacer con ellos.
alter table risk_item drop constraint risk_item_list_check;
alter table risk_item add constraint risk_item_list_check
  check (list in ('RIESGO', 'ACCION', 'TRANSFERENCIA', 'FUENTE'));
