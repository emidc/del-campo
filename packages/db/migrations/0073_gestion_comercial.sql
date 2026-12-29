-- Gestión comercial: seguir a un posible negocio desde el primer contacto hasta la póliza.
--
-- Una oportunidad es una gestión de tipo COMERCIAL. Pasa por cinco etapas: Contacto, Datos,
-- Cotización, Propuesta y Cierre. Como en una renovación (0069), la etapa no se guarda: es la
-- del primer requisito pendiente. Los requisitos los carga la app al crearla, según la cobertura.
--
--   * `commercial_opportunity`, una por gestión COMERCIAL: cobertura, origen, próximo contacto,
--     lo acordado para ese contacto, pausa, propuesta y cómo terminó.
--   * `service_case_requirement.answer`: lo que se escribió en un requisito que pide un dato
--     («Quién decide»).
--   * `service_case_event` CONTACTO: por dónde fue, qué se buscaba y cuál era el próximo paso.
--   * `commercial_review`: las oportunidades elegidas para la revisión de cada semana.
--
-- Acceso: sólo el equipo.

alter table service_case drop constraint service_case_kind_check;
alter table service_case add constraint service_case_kind_check check (kind in (
  'SINIESTRO', 'ENDOSO', 'COTIZACION', 'RENOVACION', 'RECLAMO_COMPANIA', 'FACTURACION', 'OTRO', 'COMERCIAL'
));

alter table service_case_requirement drop constraint service_case_requirement_stage_check;
alter table service_case_requirement add constraint service_case_requirement_stage_check
  check (stage in (
    'DENUNCIA', 'DOCUMENTACION', 'INSPECCION', 'LIQUIDACION', 'PAGO', 'CIERRE',
    'AVISO', 'RELEVAMIENTO', 'COTIZACION', 'ESTRATEGIA', 'DECISION', 'EMISION',
    'CONTACTO', 'DATOS', 'PROPUESTA'
  ));
alter table service_case_requirement
  add column answer text check (btrim(answer) <> '' and length(answer) <= 200);
grant update (answer) on service_case_requirement to broker_app;

alter table service_case_event drop constraint service_case_event_kind_check;
alter table service_case_event add constraint service_case_event_kind_check check (kind in (
  'ALTA', 'NOTA', 'ESTADO', 'CIERRE', 'ASIGNACION', 'ETAPA', 'REQUISITO', 'PROPUESTA', 'INTERLOCUTOR', 'CONTACTO'
));
alter table service_case_event
  add column channel text check (channel in ('WHATSAPP', 'LLAMADA', 'MAIL', 'VISITA', 'REUNION')),
  add column goal text check (length(goal) <= 200),
  add column next_step text check (length(next_step) <= 200),
  add constraint service_case_event_contacto_con_canal check ((kind = 'CONTACTO') = (channel is not null));

create table commercial_opportunity (
  service_case_id uuid primary key references service_case (id),
  coverage text not null check (btrim(coverage) <> '' and length(coverage) <= 100),
  origin text not null check (origin in ('REFERIDO', 'CLIENTE', 'CAMPANA', 'WEB', 'INSTAGRAM')),
  next_contact_on date not null,
  -- Lo acordado en el último contacto; vacío, la app sugiere el paso de la etapa.
  next_step text check (btrim(next_step) <> '' and length(next_step) <= 200),
  goal text check (btrim(goal) <> '' and length(goal) <= 200),
  -- Con motivo, sale del tablero hasta `next_contact_on`.
  pause_reason text check (btrim(pause_reason) <> '' and length(pause_reason) <= 100),
  -- Cuándo vence la póliza que tiene hoy, en Del Campo o en otro lado.
  current_policy_ends_on date,
  data_requested_at timestamptz,
  proposal text check (btrim(proposal) <> '' and length(proposal) <= 500),
  proposal_sent_on date,
  proposal_valid_until date,
  -- Contactos sin respuesta desde la propuesta.
  unanswered integer not null default 0 check (unanswered >= 0),
  acceptance_sent_at timestamptz,
  stage_advanced_at timestamptz,
  result text check (result in ('GANADA', 'PERDIDA')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table commercial_review (
  -- El lunes de la semana.
  week_start date primary key check (extract(isodow from week_start) = 1),
  -- Sin elegir a mano, la app propone las cinco que más lo necesitan.
  service_case_ids uuid[] check (cardinality(service_case_ids) <= 5),
  improvement text check (length(improvement) <= 300),
  updated_by_user_id uuid not null references app_user (id),
  updated_at timestamptz not null default now()
);

alter table commercial_opportunity enable row level security;
alter table commercial_review enable row level security;
grant select, insert, update on commercial_opportunity, commercial_review to broker_app;

create policy commercial_opportunity_equipo on commercial_opportunity to broker_app
  using ((select authz.es_admin()))
  with check (
    (select authz.es_admin())
    and exists (select 1 from service_case c where c.id = service_case_id and c.kind = 'COMERCIAL')
  );
create policy commercial_review_equipo on commercial_review to broker_app
  using ((select authz.es_admin()))
  with check ((select authz.es_admin()) and updated_by_user_id = (select authz.usuario()));
