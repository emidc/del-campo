-- Reversa de 0051. Borra las carpetas de Drive de las pólizas.
revoke update (drive_folder_url) on policy from broker_app;
alter table policy drop column drive_folder_url;
