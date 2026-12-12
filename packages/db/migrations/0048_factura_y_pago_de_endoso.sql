-- Factura y pago de cada endoso, como los lleva Zoho ("Nro de Factura" y "Pago"). El
-- equipo los ve y los corrige en el historial de versiones de la póliza. El pago es
-- `PENDIENTE`, `CANCELADO` (pagado) o queda sin dato.
--
-- Los endosos ya importados toman los valores del export de Zoho más reciente que haya en
-- staging; los que no aparecen ahí quedan vacíos.

alter table endorsement
  add column invoice_number text check (invoice_number is null or (btrim(invoice_number) <> '' and length(invoice_number) <= 40)),
  add column payment_status text check (payment_status is null or payment_status in ('PENDIENTE', 'CANCELADO'));

grant insert (invoice_number, payment_status) on endorsement to broker_app;
grant update (invoice_number, payment_status) on endorsement to broker_app;

update endorsement e set
  invoice_number = nullif(left(btrim(s.raw ->> 'Nro de Factura'), 40), ''),
  payment_status = case lower(btrim(s.raw ->> 'Pago')) when 'pendiente' then 'PENDIENTE' when 'cancelado' then 'CANCELADO' end
from (
  select distinct on (source_record_id) source_record_id, raw
  from staging_endorsement
  order by source_record_id, imported_at desc
) s
where s.source_record_id = e.source_reference;
