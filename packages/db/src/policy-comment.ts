// Comentarios del equipo en una póliza (0062_comentarios_de_poliza.sql). Corren con el
// Ejecutor que les dan: desde la app, la transacción restringida de `conDatos`, donde RLS
// decide y `authz.usuario()` es quien actúa.

import type postgres from 'postgres'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export interface PolicyComment {
  readonly id: string
  readonly body: string
  readonly author: string | null
  readonly createdAt: Date
}

/** El texto como se guarda, o `null` si está vacío o es muy largo. */
export const cleanPolicyComment = (body: string): string | null => {
  const b = body.replace(/\r\n/g, '\n').trim()
  return b === '' || b.length > 5000 ? null : b
}

/** Los comentarios de una póliza, del más nuevo al más viejo. */
export const listPolicyComments = async (sql: QueryExecutor, policyId: string): Promise<PolicyComment[]> =>
  sql<PolicyComment[]>`
    select c.id, c.body, authz.nombre_integrante(c.created_by_user_id) as author, c.created_at as "createdAt"
    from policy_comment c
    where c.policy_id = ${policyId}
    order by c.created_at desc, c.id`

export const addPolicyComment = async (sql: QueryExecutor, policyId: string, body: string): Promise<string> => {
  const [row] = await sql<{ id: string }[]>`
    insert into policy_comment (policy_id, body, created_by_user_id)
    values (${policyId}, ${body}, authz.usuario())
    returning id`
  if (row === undefined) throw new Error('el comentario no se guardó')
  return row.id
}

/** Borra el comentario. `false` si no era de esa póliza. */
export const deletePolicyComment = async (sql: QueryExecutor, policyId: string, id: string): Promise<boolean> => {
  const rows = await sql`delete from policy_comment where id = ${id} and policy_id = ${policyId} returning id`
  return rows.length === 1
}
