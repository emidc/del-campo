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
  /** Quién lo editó por última vez y cuándo; `null` si nunca se editó. */
  readonly editedBy: string | null
  readonly editedAt: Date | null
}

/** El texto como se guarda, o `null` si está vacío o es muy largo. */
export const cleanPolicyComment = (body: string): string | null => {
  const b = body.replace(/\r\n/g, '\n').trim()
  return b === '' || b.length > 5000 ? null : b
}

/** Los comentarios de una póliza, del más nuevo al más viejo. */
export const listPolicyComments = async (sql: QueryExecutor, policyId: string): Promise<PolicyComment[]> =>
  sql<PolicyComment[]>`
    select c.id, c.body, authz.nombre_integrante(c.created_by_user_id) as author, c.created_at as "createdAt",
           case when c.updated_by_user_id is null then null else authz.nombre_integrante(c.updated_by_user_id) end as "editedBy",
           c.updated_at as "editedAt"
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

/** Cambia el texto del comentario y deja quién lo editó. `false` si no era de esa póliza. */
export const updatePolicyComment = async (sql: QueryExecutor, policyId: string, id: string, body: string): Promise<boolean> => {
  const rows = await sql`
    update policy_comment set body = ${body}, updated_by_user_id = authz.usuario(), updated_at = clock_timestamp()
    where id = ${id} and policy_id = ${policyId}
    returning id`
  return rows.length === 1
}

/** Borra el comentario. `false` si no era de esa póliza. */
export const deletePolicyComment = async (sql: QueryExecutor, policyId: string, id: string): Promise<boolean> => {
  const rows = await sql`delete from policy_comment where id = ${id} and policy_id = ${policyId} returning id`
  return rows.length === 1
}
