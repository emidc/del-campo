-- Vista Marketing, primera versión (Emiliano, 21/12/2026). Una lista diaria de acciones
-- puntuales: momentos del cliente (cumpleaños y bienvenida), oportunidades de cartera,
-- clientes en riesgo y resultados. La IA propone y una persona envía.
--
--   * Los envíos de cumpleaños y bienvenida van con el mismo modal y el mismo registro que
--     la póliza renovada (`communication.policy_delivery`, 0045): el motivo suma
--     CUMPLEANOS y BIENVENIDA, y el canal suma OTRO para lo que el equipo marca a mano
--     («lo saludé por teléfono»). Lo marcado a mano lo escribe quien lo marca.
--   * `party_marketing`: el permiso para recibir ofertas (sí o no, con fecha y canal) y
--     «no contactar». Sin fila, el permiso no se pidió.
--   * `marketing_opportunity`: el seguimiento de una oportunidad que detecta la vista. Sin
--     fila, la oportunidad es nueva. Una descartada no vuelve por 12 meses (lo decide la app).
--   * `marketing_setting`: el umbral de aumento de prima que marca «Aumento fuerte»,
--     editable desde la vista; por defecto, 40 %.
--
-- Todo es de uso interno: el portal no lo lee.

alter table communication.policy_delivery
  drop constraint policy_delivery_reason_check,
  add constraint policy_delivery_reason_check check (reason in ('RENOVACION', 'PAGO', 'CUMPLEANOS', 'BIENVENIDA')),
  drop constraint policy_delivery_channel_check,
  add constraint policy_delivery_channel_check check (channel in ('EMAIL', 'WHATSAPP', 'OTRO')),
  -- A mano sólo se marcan los momentos.
  add constraint policy_delivery_otro_es_momento check (channel <> 'OTRO' or reason in ('CUMPLEANOS', 'BIENVENIDA'));

grant insert (policy_id, reason, channel, recipient, sent_by_user_id) on communication.policy_delivery to broker_app;
create policy policy_delivery_marcar on communication.policy_delivery for insert to broker_app
  with check (
    (select authz.es_admin()) and channel = 'OTRO' and sent_by_user_id = (select authz.usuario())
  );

create table party_marketing (
  party_id uuid primary key references party (id) on delete cascade,
  offers_consent boolean,
  consent_channel text check (consent_channel in ('EMAIL', 'WHATSAPP', 'TELEFONO', 'PERSONAL')),
  consent_on date,
  do_not_contact boolean not null default false,
  updated_by_user_id uuid not null references app_user (id),
  updated_at timestamptz not null default clock_timestamp(),
  constraint party_marketing_permiso_completo
    check ((offers_consent is null) = (consent_channel is null) and (offers_consent is null) = (consent_on is null))
);

alter table party_marketing enable row level security;
grant select, insert, update on party_marketing to broker_app;
create policy party_marketing_leer on party_marketing for select to broker_app
  using ((select authz.es_admin()) and authz.ve_cliente(party_id));
create policy party_marketing_crear on party_marketing for insert to broker_app
  with check ((select authz.es_admin()) and authz.ve_cliente(party_id) and updated_by_user_id = (select authz.usuario()));
create policy party_marketing_editar on party_marketing for update to broker_app
  using ((select authz.es_admin()) and authz.ve_cliente(party_id))
  with check ((select authz.es_admin()) and updated_by_user_id = (select authz.usuario()));

create table marketing_opportunity (
  id uuid primary key default gen_random_uuid(),
  party_id uuid not null references party (id) on delete cascade,
  kind text not null check (kind in ('RIESGO_SIN_TRANSFERIR', 'EMPRESA_SIN_RC', 'AUTO_SIN_HOGAR')),
  -- Sólo en un riesgo sin transferir: el ítem de la lista Transferencia.
  risk_item_id uuid references risk_item (id) on delete cascade,
  status text not null check (status in ('OFRECIDA', 'COTIZADA', 'GANADA', 'DESCARTADA')),
  discard_reason text check (discard_reason is null or (btrim(discard_reason) <> '' and length(discard_reason) <= 300)),
  won_policy_id uuid references policy (id) on delete set null,
  -- Cuándo se ofreció por última vez: cuenta para la regla de una oferta cada 60 días.
  offered_at timestamptz,
  updated_by_user_id uuid not null references app_user (id),
  updated_at timestamptz not null default clock_timestamp(),
  created_at timestamptz not null default clock_timestamp(),
  constraint marketing_opportunity_item check ((kind = 'RIESGO_SIN_TRANSFERIR') = (risk_item_id is not null)),
  constraint marketing_opportunity_motivo check ((status = 'DESCARTADA') = (discard_reason is not null))
);

create unique index marketing_opportunity_unica on marketing_opportunity
  (party_id, kind, coalesce(risk_item_id, '00000000-0000-0000-0000-000000000000'::uuid));

alter table marketing_opportunity enable row level security;
grant select, insert, update on marketing_opportunity to broker_app;
create policy marketing_opportunity_leer on marketing_opportunity for select to broker_app
  using ((select authz.es_admin()) and authz.ve_cliente(party_id));
create policy marketing_opportunity_crear on marketing_opportunity for insert to broker_app
  with check ((select authz.es_admin()) and authz.ve_cliente(party_id) and updated_by_user_id = (select authz.usuario()));
create policy marketing_opportunity_editar on marketing_opportunity for update to broker_app
  using ((select authz.es_admin()) and authz.ve_cliente(party_id))
  with check ((select authz.es_admin()) and updated_by_user_id = (select authz.usuario()));

create table marketing_setting (
  id boolean primary key default true check (id),
  strong_increase_pct integer not null default 40 check (strong_increase_pct between 1 and 1000),
  updated_by_user_id uuid references app_user (id),
  updated_at timestamptz not null default clock_timestamp()
);

insert into marketing_setting default values;

alter table marketing_setting enable row level security;
grant select on marketing_setting to broker_app;
grant update (strong_increase_pct, updated_by_user_id, updated_at) on marketing_setting to broker_app;
create policy marketing_setting_leer on marketing_setting for select to broker_app using ((select authz.es_admin()));
create policy marketing_setting_editar on marketing_setting for update to broker_app
  using ((select authz.es_admin()))
  with check ((select authz.es_admin()) and updated_by_user_id = (select authz.usuario()));
