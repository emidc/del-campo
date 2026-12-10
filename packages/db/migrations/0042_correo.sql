-- T-0073 — Correos del equipo guardados en Broker OS (D-0091).
--
-- Cada integrante conecta su Gmail con permiso de lectura. Lo que marca con la etiqueta
-- «Broker OS» se copia acá entero (texto y adjuntos) y lo ve todo el equipo; lo que no se
-- marca no se guarda. Reemplaza a D-0010, que sólo guardaba un índice.
--
--   * `mailbox`: la casilla conectada de cada persona, con su permiso de Google cifrado.
--   * `email_thread`: un hilo guardado, con el cliente al que quedó vinculado. Sin
--     cliente, está «Por vincular».
--   * `email_thread_source`: de qué casilla y qué hilo de Gmail sale, quién lo marcó y
--     cuándo. El mismo correo puede estar en varias casillas (gestion@ es un Grupo).
--   * `email_message`: cada correo una sola vez, por su Message-ID.
--   * `email_attachment`: los adjuntos; el contenido vive en Supabase Storage.
--
-- Quién toca qué: la sincronización y la conexión escriben con la conexión dueña. El
-- equipo (`authz.es_admin()`) lee todo menos el permiso de Google, que no tiene grant.

create table communication.mailbox (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null unique references public.app_user (id),
  email_address text not null check (email_address <> ''),
  -- Cifrado con GMAIL_TOKEN_KEY (AES-256-GCM). Sólo existe mientras la casilla está activa.
  refresh_token bytea,
  -- La etiqueta «Broker OS» de esa casilla y desde qué punto se leen sus cambios.
  label_id      text,
  history_id    text,
  status        text not null default 'ACTIVE' check (status in ('ACTIVE', 'RECONNECT', 'DISCONNECTED')),
  connected_at  timestamptz not null default now(),
  last_sync_at  timestamptz,
  -- Quién la está copiando: una corrida la reclama y nadie más la toma por un minuto.
  sync_claimed_at timestamptz,
  last_error    text,
  check ((status = 'ACTIVE') = (refresh_token is not null)),
  check (status <> 'ACTIVE' or (label_id is not null and history_id is not null))
);

create table communication.email_thread (
  id                uuid primary key default gen_random_uuid(),
  subject           text not null,
  -- Nulo: «Por vincular».
  party_id          uuid references public.party (id),
  -- Quién lo vinculó; nulo con `linked_at`: lo vinculó Broker OS por el remitente.
  linked_by_user_id uuid references public.app_user (id),
  linked_at         timestamptz,
  created_at        timestamptz not null default now(),
  last_message_at   timestamptz not null,
  check ((party_id is null) = (linked_at is null)),
  check (linked_by_user_id is null or linked_at is not null)
);

create index email_thread_party on communication.email_thread (party_id, last_message_at desc);
create index email_thread_por_vincular on communication.email_thread (last_message_at desc) where party_id is null;

create table communication.email_thread_source (
  mailbox_id        uuid not null references communication.mailbox (id),
  gmail_thread_id   text not null,
  email_thread_id   uuid not null references communication.email_thread (id),
  marked_by_user_id uuid not null references public.app_user (id),
  marked_at         timestamptz not null default now(),
  primary key (mailbox_id, gmail_thread_id)
);

create index email_thread_source_thread on communication.email_thread_source (email_thread_id);

create table communication.email_message (
  id               uuid primary key default gen_random_uuid(),
  email_thread_id  uuid not null references communication.email_thread (id),
  -- El Message-ID del correo: el mismo en todas las casillas que lo recibieron.
  rfc_message_id   text not null unique check (rfc_message_id <> ''),
  in_reply_to      text,
  references_ids   text,
  from_address     text not null,
  from_name        text,
  to_addresses     text[] not null default '{}',
  cc_addresses     text[] not null default '{}',
  subject          text not null default '',
  sent_at          timestamptz not null,
  body_text        text not null default '',
  -- El HTML tal como llegó: se sanea al mostrarlo, nunca se inserta crudo.
  body_html        text,
  mailbox_id       uuid not null references communication.mailbox (id),
  gmail_message_id text not null,
  captured_at      timestamptz not null default now()
);

create index email_message_thread on communication.email_message (email_thread_id, sent_at, id);

create table communication.email_attachment (
  id               uuid primary key default gen_random_uuid(),
  email_message_id uuid not null references communication.email_message (id),
  filename         text not null,
  mime_type        text not null,
  size_bytes       integer not null check (size_bytes >= 0),
  sha256           bytea not null check (length(sha256) = 32),
  -- Ruta en el bucket privado de Storage. Mismo contenido, misma ruta.
  storage_key      text not null
);

create index email_attachment_message on communication.email_attachment (email_message_id);

-- ── Acceso ───────────────────────────────────────────────────────────────────

alter table communication.mailbox enable row level security;
alter table communication.email_thread enable row level security;
alter table communication.email_thread_source enable row level security;
alter table communication.email_message enable row level security;
alter table communication.email_attachment enable row level security;

-- Sin `refresh_token`: el permiso de Google sólo lo lee la conexión dueña.
grant select (id, user_id, email_address, status, connected_at, last_sync_at, last_error)
  on communication.mailbox to broker_app;
grant select on communication.email_thread, communication.email_thread_source,
  communication.email_message, communication.email_attachment to broker_app;

create policy mailbox_leer on communication.mailbox for select to broker_app
  using ((select authz.es_admin()));
create policy email_thread_leer on communication.email_thread for select to broker_app
  using ((select authz.es_admin()));
create policy email_thread_source_leer on communication.email_thread_source for select to broker_app
  using ((select authz.es_admin()));
create policy email_message_leer on communication.email_message for select to broker_app
  using ((select authz.es_admin()));
create policy email_attachment_leer on communication.email_attachment for select to broker_app
  using ((select authz.es_admin()));
