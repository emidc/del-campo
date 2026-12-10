-- Reversa de 0044.
revoke select (scopes) on communication.mailbox from broker_app;
alter table communication.mailbox drop column scopes;
