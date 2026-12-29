-- Reversa de 0077. Los enlaces cargados se pierden; las carpetas de Drive no se tocan.
revoke update (drive_folder_url) on service_case from broker_app;
alter table service_case drop column drive_folder_url;
