-- Comisiones que pagan las compañías (Emiliano, 29/12/2026): qué se liquidó, se facturó y se
-- cobró por compañía y titular, con la historia traída de ContaMoney y ajustada por inflación.
--
-- Es la excepción a «el equipo ve todo» (0020): las ven y las cargan sólo las personas con
-- `app_user.sees_commissions`, que son Jimena y Manuel. La app no puede cambiar esa marca: se
-- cambia con una migración. Un agente la hereda de quien lo conectó.
--
--   * `commission_account`: una compañía (o un broker que liquida) y a nombre de quién se factura.
--   * `commission`: una liquidación o un cobro. Las fechas se completan en cualquier orden,
--     porque algunas compañías pagan antes de recibir la factura. Las importadas de ContaMoney
--     tienen sólo el cobro: no dicen a qué mes corresponden (`period` nulo).
--   * `price_index`: IPC nacional del INDEC, nivel general, base diciembre 2016 = 100.

alter table app_user add column sees_commissions boolean not null default false;
comment on column app_user.sees_commissions is '0078: ve y carga las comisiones de las compañías.';

update app_user set sees_commissions = true
where lower(email) in ('jgv@delcamposeguros.com', 'manuel@delcamposeguros.com');

create function authz.ve_comisiones() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select u.sees_commissions and u.role in ('ADMINISTRADOR', 'OPERADOR') from public.app_user u where u.id = authz.usuario()),
    false)
$$;

revoke all on function authz.ve_comisiones() from public;
grant execute on function authz.ve_comisiones() to broker_app, broker_mcp;

create table commission_account (
  id uuid primary key default gen_random_uuid(),
  company text not null check (btrim(company) <> '' and length(company) <= 100),
  holder text check (btrim(holder) <> '' and length(holder) <= 100),
  -- Dónde y cómo se factura: «Portal, factura C».
  billing_note text check (btrim(billing_note) <> '' and length(billing_note) <= 300),
  bill_by_day integer check (bill_by_day between 1 and 31),
  -- Liquida todos los meses: si un mes no hay nada cargado, falta la liquidación.
  monthly boolean not null default true,
  created_by_user_id uuid not null references app_user (id),
  created_at timestamptz not null default clock_timestamp(),
  updated_by_user_id uuid references app_user (id),
  updated_at timestamptz
);

create unique index commission_account_unica on commission_account (lower(company), lower(coalesce(holder, '')));

create table commission (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references commission_account (id),
  period date check (extract(day from period) = 1),
  -- Distingue dos liquidaciones del mismo mes: «1ª quincena».
  reference text check (btrim(reference) <> '' and length(reference) <= 60),
  settled_on date,
  settled_amount numeric(18, 2),
  invoice_needed boolean not null default true,
  invoiced_on date,
  invoice_number text check (btrim(invoice_number) <> '' and length(invoice_number) <= 40),
  collected_on date,
  collected_amount numeric(18, 2),
  note text check (btrim(note) <> '' and length(note) <= 1000),
  source text not null check (source in ('MANUAL', 'AGENTE', 'CONTAMONEY')),
  -- Fecha, concepto e importe del movimiento: volver a importar no lo repite.
  import_key text unique,
  imported_concept text,
  created_by_user_id uuid not null references app_user (id),
  created_at timestamptz not null default clock_timestamp(),
  updated_by_user_id uuid references app_user (id),
  updated_at timestamptz,
  constraint commission_importada check (
    case when source = 'CONTAMONEY'
      then import_key is not null and imported_concept is not null and collected_on is not null and collected_amount is not null
      else import_key is null and imported_concept is null and period is not null
    end
  ),
  constraint commission_cobro_completo check ((collected_on is null) = (collected_amount is null))
);

create unique index commission_unica on commission (account_id, period, lower(coalesce(reference, ''))) where source <> 'CONTAMONEY';
create index commission_cobro_idx on commission (collected_on) where collected_on is not null;

create table price_index (
  month date primary key check (extract(day from month) = 1),
  value numeric(18, 4) not null check (value > 0)
);

alter table commission_account enable row level security;
alter table commission enable row level security;
alter table price_index enable row level security;

grant select on commission_account, commission, price_index to broker_app;
grant delete on commission to broker_app;
grant insert (company, holder, billing_note, bill_by_day, monthly, created_by_user_id) on commission_account to broker_app;
grant update (company, holder, billing_note, bill_by_day, monthly, updated_by_user_id, updated_at) on commission_account to broker_app;
grant insert (account_id, period, reference, settled_on, settled_amount, invoice_needed, invoiced_on, invoice_number, collected_on, collected_amount,
  note, source, import_key, imported_concept, created_by_user_id) on commission to broker_app;
grant update (account_id, period, reference, settled_on, settled_amount, invoice_needed, invoiced_on, invoice_number, collected_on, collected_amount,
  note, updated_by_user_id, updated_at) on commission to broker_app;
grant insert (month, value), update (value) on price_index to broker_app;

create policy commission_account_leer on commission_account for select to broker_app using ((select authz.ve_comisiones()));
create policy commission_account_crear on commission_account for insert to broker_app
  with check ((select authz.ve_comisiones()) and created_by_user_id = (select authz.usuario()));
create policy commission_account_editar on commission_account for update to broker_app
  using ((select authz.ve_comisiones()))
  with check ((select authz.ve_comisiones()) and updated_by_user_id = (select authz.usuario()));

create policy commission_leer on commission for select to broker_app using ((select authz.ve_comisiones()));
create policy commission_crear on commission for insert to broker_app
  with check ((select authz.ve_comisiones()) and created_by_user_id = (select authz.usuario()));
create policy commission_editar on commission for update to broker_app
  using ((select authz.ve_comisiones()))
  with check ((select authz.ve_comisiones()) and updated_by_user_id = (select authz.usuario()));
create policy commission_borrar on commission for delete to broker_app using ((select authz.ve_comisiones()));

create policy price_index_leer on price_index for select to broker_app using ((select authz.ve_comisiones()));
create policy price_index_crear on price_index for insert to broker_app with check ((select authz.ve_comisiones()));
create policy price_index_editar on price_index for update to broker_app
  using ((select authz.ve_comisiones())) with check ((select authz.ve_comisiones()));

insert into price_index (month, value) values
  ('2016-12-01', 100),
  ('2017-01-01', 101.5859),
  ('2017-02-01', 103.6859),
  ('2017-03-01', 106.1476),
  ('2017-04-01', 108.9667),
  ('2017-05-01', 110.5301),
  ('2017-06-01', 111.8477),
  ('2017-07-01', 113.7852),
  ('2017-08-01', 115.3819),
  ('2017-09-01', 117.5719),
  ('2017-10-01', 119.3528),
  ('2017-11-01', 120.994),
  ('2017-12-01', 124.7956),
  ('2018-01-01', 126.9887),
  ('2018-02-01', 130.0606),
  ('2018-03-01', 133.1054),
  ('2018-04-01', 136.7512),
  ('2018-05-01', 139.5893),
  ('2018-06-01', 144.8053),
  ('2018-07-01', 149.2966),
  ('2018-08-01', 155.1034),
  ('2018-09-01', 165.2383),
  ('2018-10-01', 174.1473),
  ('2018-11-01', 179.6388),
  ('2018-12-01', 184.2552),
  ('2019-01-01', 189.6101),
  ('2019-02-01', 196.7501),
  ('2019-03-01', 205.9571),
  ('2019-04-01', 213.0517),
  ('2019-05-01', 219.5691),
  ('2019-06-01', 225.537),
  ('2019-07-01', 230.494),
  ('2019-08-01', 239.6077),
  ('2019-09-01', 253.7102),
  ('2019-10-01', 262.0661),
  ('2019-11-01', 273.2158),
  ('2019-12-01', 283.4442),
  ('2020-01-01', 289.8299),
  ('2020-02-01', 295.666),
  ('2020-03-01', 305.5515),
  ('2020-04-01', 310.1243),
  ('2020-05-01', 314.9087),
  ('2020-06-01', 321.9738),
  ('2020-07-01', 328.2014),
  ('2020-08-01', 337.0632),
  ('2020-09-01', 346.6207),
  ('2020-10-01', 359.657),
  ('2020-11-01', 371.0211),
  ('2020-12-01', 385.8826),
  ('2021-01-01', 401.5071),
  ('2021-02-01', 415.8595),
  ('2021-03-01', 435.8657),
  ('2021-04-01', 453.6503),
  ('2021-05-01', 468.725),
  ('2021-06-01', 483.6049),
  ('2021-07-01', 498.0987),
  ('2021-08-01', 510.3942),
  ('2021-09-01', 528.4968),
  ('2021-10-01', 547.0802),
  ('2021-11-01', 560.9184),
  ('2021-12-01', 582.4575),
  ('2022-01-01', 605.0317),
  ('2022-02-01', 633.4341),
  ('2022-03-01', 676.0566),
  ('2022-04-01', 716.9399),
  ('2022-05-01', 753.147),
  ('2022-06-01', 793.0278),
  ('2022-07-01', 851.761),
  ('2022-08-01', 911.1316),
  ('2022-09-01', 967.3076),
  ('2022-10-01', 1028.706),
  ('2022-11-01', 1079.2787),
  ('2022-12-01', 1134.5875),
  ('2023-01-01', 1202.979),
  ('2023-02-01', 1282.7091),
  ('2023-03-01', 1381.1601),
  ('2023-04-01', 1497.2147),
  ('2023-05-01', 1613.5895),
  ('2023-06-01', 1709.6115),
  ('2023-07-01', 1818.0838),
  ('2023-08-01', 2044.2832),
  ('2023-09-01', 2304.9242),
  ('2023-10-01', 2496.273),
  ('2023-11-01', 2816.0628),
  ('2023-12-01', 3533.1922),
  ('2024-01-01', 4261.5324),
  ('2024-02-01', 4825.7881),
  ('2024-03-01', 5357.0929),
  ('2024-04-01', 5830.227),
  ('2024-05-01', 6073.717),
  ('2024-06-01', 6351.715),
  ('2024-07-01', 6607.748),
  ('2024-08-01', 6883.441),
  ('2024-09-01', 7122.242),
  ('2024-10-01', 7313.954),
  ('2024-11-01', 7491.431),
  ('2024-12-01', 7694.0075),
  ('2025-01-01', 7864.1257),
  ('2025-02-01', 8052.9927),
  ('2025-03-01', 8353.3158),
  ('2025-04-01', 8585.6078),
  ('2025-05-01', 8714.4871),
  ('2025-06-01', 8855.5681),
  ('2025-07-01', 9023.973),
  ('2025-08-01', 9193.2441),
  ('2025-09-01', 9384.0922),
  ('2025-10-01', 9603.8623),
  ('2025-11-01', 9841.3581),
  ('2025-12-01', 10121.3715),
  ('2026-01-01', 10413.0309),
  ('2026-02-01', 10714.6255),
  ('2026-03-01', 11077.0608),
  ('2026-04-01', 11363.0904),
  ('2026-05-01', 11607.3937),
  ('2026-06-01', 11826.4103),
  ('2026-07-01', 12076.3937),
  ('2026-08-01', 12276.766),
  ('2026-09-01', 12514.1508),
  ('2026-10-01', 12785.9321),
  ('2026-11-01', 12980.678);
