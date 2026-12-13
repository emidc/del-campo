-- Una tarea puede no tener cliente: hay trabajo interno del equipo (renovar una
-- matrícula, preparar una reunión) que no es de nadie en particular.
--
-- Los permisos no cambian: `authz.ve_cliente(null)` vale lo que vale `authz.es_admin()`,
-- así que una tarea sin cliente la ve y la edita el equipo, y nunca un cliente del portal.
-- La gestión de una tarea sigue siendo de su cliente: sin cliente, no hay gestión
-- (`tarea_gestion_del_cliente`).

alter table task alter column party_id drop not null;
