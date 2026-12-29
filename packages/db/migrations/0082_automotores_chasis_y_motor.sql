-- Los 0 km todavía no tienen patente (Emiliano, 29/12/2026): cada automotor lleva patente o
-- chasis, al menos uno. El chasis tampoco se repite; el motor es opcional. Se guardan como la
-- patente: mayúsculas, sin espacios ni signos. Lo ya cargado queda como está.

alter table vehicle
  alter column plate drop not null,
  add column chassis text unique check (chassis ~ '^[A-Z0-9]{4,25}$'),
  add column engine text check (engine ~ '^[A-Z0-9]{2,30}$'),
  add constraint vehicle_plate_or_chassis check (plate is not null or chassis is not null);

grant insert (chassis, engine), update (chassis, engine) on vehicle to broker_app;
