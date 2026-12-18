-- Medios de pago traídos de Zoho: Zoho no guarda el titular de la tarjeta y a veces tampoco
-- el banco. Quedan vacíos («sin cargar») en vez de suponer que el titular es el cliente.
-- La app los sigue pidiendo al cargar uno nuevo; al editar pueden quedar vacíos.

alter table party_payment_method drop constraint party_payment_method_por_tipo;
alter table party_payment_method alter column bank drop not null;
alter table party_payment_method add constraint party_payment_method_por_tipo check (
  case kind
    when 'CREDITO' then card_brand is not null and card_expiry is not null
    else card_brand is null and holder_name is null and card_expiry is null
  end
);
