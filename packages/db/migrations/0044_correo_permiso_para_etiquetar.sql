-- T-0073 — Broker OS pone y saca la etiqueta «Broker OS» en Gmail (Emiliano, 10/12/2026).
-- El permiso pasa a `gmail.modify`. Cada casilla guarda los permisos que dio Google, para
-- pedir que reconecte a quien todavía tiene sólo el de lectura.

alter table communication.mailbox add column scopes text[] not null default '{}';

grant select (scopes) on communication.mailbox to broker_app;
