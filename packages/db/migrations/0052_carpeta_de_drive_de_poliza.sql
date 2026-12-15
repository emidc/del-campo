-- Carpeta de Google Drive de una póliza. Algunas pólizas tienen una carpeta propia además del
-- documento (0034). El equipo la carga desde la ficha; no viene de Zoho. Es la URL completa de
-- una carpeta de Drive; la app valida la forma. Vacío no se guarda: queda `null`.

alter table policy
  add column drive_folder_url text check (drive_folder_url is null or (btrim(drive_folder_url) <> '' and length(drive_folder_url) <= 500));

grant update (drive_folder_url) on policy to broker_app;
