-- Reversa de 0048: se quitan la factura y el pago de los endosos.
alter table endorsement
  drop column invoice_number,
  drop column payment_status;
