-- Medios de pago de un cliente (persona o empresa): tarjeta de crédito o débito en cuenta.
--
-- Crédito: marca, número, titular, vencimiento y banco emisor. Débito: CBU (o CVU) y banco.
-- El número entero (de la tarjeta o el CBU) llega cifrado desde la app (AES-256-GCM con
-- `MEDIOS_DE_PAGO_KEY`, que vive en Vercel y no en la base): una copia de la base sola no
-- alcanza para leerlo. En claro quedan sólo los cuatro últimos dígitos, para reconocerlo. El
-- equipo ve el número entero cuando lo pide, y cada vez queda en `audit_event`
-- (`payment_method.reveal`). El código de seguridad no se guarda nunca. El portal de clientes
-- no lo lee y ninguna herramienta del MCP lo expone.
--
-- Se borran con la parte, como las notas.

create table party_payment_method (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references party (id) on delete cascade,
  kind text not null check (kind in ('CREDITO', 'DEBITO')),
  card_brand text check (card_brand in ('VISA', 'MASTERCARD', 'AMEX', 'CABAL', 'NARANJA', 'DINERS', 'OTRA')),
  holder_name text check (holder_name is null or (btrim(holder_name) <> '' and length(holder_name) <= 120)),
  -- El primer día del mes en que vence la tarjeta.
  card_expiry date check (card_expiry is null or extract(day from card_expiry) = 1),
  bank text not null check (btrim(bank) <> '' and length(bank) <= 80),
  number_last4 text not null check (number_last4 ~ '^[0-9]{4}$'),
  -- iv (12 bytes) · tag (16) · texto cifrado.
  number_cipher bytea not null check (octet_length(number_cipher) between 29 and 1024),
  created_by_user_id uuid not null references app_user (id),
  created_at timestamptz not null default clock_timestamp(),
  updated_by_user_id uuid references app_user (id),
  updated_at timestamptz,
  constraint party_payment_method_por_tipo check (
    case kind
      when 'CREDITO' then card_brand is not null and holder_name is not null and card_expiry is not null
      else card_brand is null and holder_name is null and card_expiry is null
    end
  )
);

create index party_payment_method_party_idx on party_payment_method (party_id, created_at);

alter table party_payment_method enable row level security;

grant select, delete on party_payment_method to broker_app;
grant insert (party_id, kind, card_brand, holder_name, card_expiry, bank, number_last4, number_cipher, created_by_user_id)
  on party_payment_method to broker_app;
grant update (card_brand, holder_name, card_expiry, bank, number_last4, number_cipher, updated_by_user_id, updated_at)
  on party_payment_method to broker_app;

create policy party_payment_method_leer on party_payment_method for select to broker_app
  using ((select authz.es_admin()));
create policy party_payment_method_crear on party_payment_method for insert to broker_app
  with check ((select authz.es_admin()) and created_by_user_id = (select authz.usuario()));
create policy party_payment_method_editar on party_payment_method for update to broker_app
  using ((select authz.es_admin()))
  with check ((select authz.es_admin()) and updated_by_user_id = (select authz.usuario()));
create policy party_payment_method_borrar on party_payment_method for delete to broker_app
  using ((select authz.es_admin()));
