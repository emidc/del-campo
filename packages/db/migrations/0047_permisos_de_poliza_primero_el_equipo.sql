-- Buscar pólizas tardaba alrededor de un segundo: el permiso de leer cada póliza y cada
-- versión llamaba a una función fila por fila, aunque quien consulta sea del equipo.
--
-- Ahora se pregunta primero si es del equipo, una sola vez por consulta (`(select …)`), y
-- sólo si no lo es se mira póliza por póliza. Da el mismo resultado: `ve_poliza`, que está
-- dentro de las dos funciones, ya empieza por `es_admin()`.

alter policy policy_leer on policy
  using ((select authz.es_admin()) or authz.ve_cabecera_poliza(id));

alter policy policy_version_leer on policy_version
  using ((select authz.es_admin()) or authz.ve_version(policy_id, holder_party_id));
