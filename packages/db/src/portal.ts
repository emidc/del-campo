// T-0064 — Portal de empresa: la empresa del usuario cliente y los accesos de una empresa.
// RLS decide qué se ve (0041): un cliente sólo llega a su empresa y a sus ítems de Riesgos,
// Acciones y Transferencia, con los comentarios marcados para la empresa.

import type postgres from 'postgres'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export interface ClientCompany {
  readonly partyId: string
  readonly name: string | null
}

/** La empresa del cliente que consulta; null si quien consulta no es un cliente con empresa vigente. */
export const getClientCompany = async (sql: QueryExecutor): Promise<ClientCompany | null> => {
  const [fila] = await sql<ClientCompany[]>`
    select p.id as "partyId", p.display_name_cache as name
    from party p
    where p.id = authz.empresa_del_cliente()
  `
  return fila ?? null
}

export interface PortalUser {
  readonly id: string
  readonly email: string
  readonly status: 'INVITED' | 'ACTIVE' | 'INACTIVE'
  readonly name: string | null
}

/** Los usuarios cliente de una empresa, con acceso vigente o dados de baja. Sólo el equipo los ve. */
export const listPortalUsers = async (sql: QueryExecutor, partyId: string): Promise<readonly PortalUser[]> =>
  sql<PortalUser[]>`
    select distinct u.id, u.email, u.status, u.display_name as name
    from app_user u
    join client_assignment a on a.user_id = u.id
    where u.role = 'CLIENTE' and a.client_party_id = ${partyId}
    order by u.email
  `
