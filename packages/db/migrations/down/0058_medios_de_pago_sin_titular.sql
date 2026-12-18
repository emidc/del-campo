-- Reversa de 0058. Falla si hay tarjetas sin titular o medios sin banco: completarlos antes.
alter table party_payment_method drop constraint party_payment_method_por_tipo;
alter table party_payment_method alter column bank set not null;
alter table party_payment_method add constraint party_payment_method_por_tipo check (
  case kind
    when 'CREDITO' then card_brand is not null and holder_name is not null and card_expiry is not null
    else card_brand is null and holder_name is null and card_expiry is null
  end
);
