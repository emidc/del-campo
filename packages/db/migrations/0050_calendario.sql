-- Calendario interno del equipo: eventos con tipo, fechas y, si no son de todo el día,
-- horas de inicio y fin en hora de Mendoza. Todo el equipo los ve, los edita y los borra;
-- cada evento guarda quién lo creó y quién lo cambió por última vez. Se puede invitar a otros
-- integrantes, que lo ven en Inicio.
--
--   * `team_event`: el evento. Sin horas es de todo el día (unas vacaciones de varios días).
--     Con horas y varios días, es el mismo horario cada día (una inspección de 9 a 13 del 15
--     al 17).
--   * `team_event_guest`: los integrantes invitados.
--
-- Un cliente del portal nunca los ve: todas las políticas piden `authz.es_admin()`, que es
-- ser del equipo (0020).

create table team_event (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('VACACIONES', 'REUNION', 'TURNO_MEDICO', 'INSPECCION', 'OTRO')),
  title text not null check (btrim(title) <> '' and length(title) <= 200),
  starts_on date not null,
  ends_on date not null,
  starts_at time,
  ends_at time,
  note text check (note is null or length(note) <= 2000),
  created_by_user_id uuid not null references app_user (id),
  created_at timestamptz not null default now(),
  updated_by_user_id uuid not null references app_user (id),
  updated_at timestamptz not null default now(),
  constraint team_event_fin_despues check (ends_on >= starts_on),
  constraint team_event_horas_juntas check ((starts_at is null) = (ends_at is null)),
  constraint team_event_hora_fin_despues check (starts_at is null or ends_at > starts_at)
);

create index team_event_rango_idx on team_event (starts_on, ends_on);

create table team_event_guest (
  event_id uuid not null references team_event (id) on delete cascade,
  user_id uuid not null references app_user (id),
  primary key (event_id, user_id)
);

create index team_event_guest_user_idx on team_event_guest (user_id);

alter table team_event enable row level security;
alter table team_event_guest enable row level security;

grant select, insert, delete on team_event, team_event_guest to broker_app;
grant update (kind, title, starts_on, ends_on, starts_at, ends_at, note, updated_by_user_id, updated_at) on team_event to broker_app;

create policy team_event_leer on team_event for select to broker_app
  using ((select authz.es_admin()));
create policy team_event_crear on team_event for insert to broker_app
  with check ((select authz.es_admin()) and created_by_user_id = (select authz.usuario()) and updated_by_user_id = (select authz.usuario()));
create policy team_event_editar on team_event for update to broker_app
  using ((select authz.es_admin()))
  with check ((select authz.es_admin()) and updated_by_user_id = (select authz.usuario()));
create policy team_event_borrar on team_event for delete to broker_app
  using ((select authz.es_admin()));

create policy team_event_guest_leer on team_event_guest for select to broker_app
  using ((select authz.es_admin()));
create policy team_event_guest_crear on team_event_guest for insert to broker_app
  with check ((select authz.es_admin()));
create policy team_event_guest_borrar on team_event_guest for delete to broker_app
  using ((select authz.es_admin()));
