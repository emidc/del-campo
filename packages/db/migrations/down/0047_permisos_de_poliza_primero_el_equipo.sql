-- Reversa de 0047: los permisos de póliza y versión vuelven a llamar a la función en cada fila.
alter policy policy_leer on policy
  using (authz.ve_cabecera_poliza(id));

alter policy policy_version_leer on policy_version
  using (authz.ve_version(policy_id, holder_party_id));
