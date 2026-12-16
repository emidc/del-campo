-- Mail y teléfono principal del cliente (Emiliano, 16/12/2026). En la ficha se elige un mail y
-- un teléfono como principal; los demás quedan como secundarios. Si ninguno está marcado, el
-- principal es el primero que se cargó. La columna `is_primary` existe desde 0001: el equipo
-- ahora puede cambiarla.

grant update (is_primary) on contact_point to broker_app;
