-- Reversa de 0082. Se pierden los chasis y motores cargados. Si quedan automotores sin patente
-- falla sin cambiar nada: antes hay que completarles la patente o eliminarlos.
alter table vehicle
  alter column plate set not null,
  drop constraint vehicle_plate_or_chassis,
  drop column chassis,
  drop column engine;
