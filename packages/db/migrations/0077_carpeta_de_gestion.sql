-- La carpeta de Drive de cada gestión: Broker OS sólo guarda el enlace (Emiliano, 29/12/2026).
-- Los siniestros ya tienen el suyo en `claim`.

alter table service_case
  add column drive_folder_url text check (btrim(drive_folder_url) <> '' and length(drive_folder_url) <= 500);

grant update (drive_folder_url) on service_case to broker_app;
