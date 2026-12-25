// El mismo número de póliza se escribe de varias formas según el papel. Broker OS guarda una
// sola: la define `policy_number_canonical` en la base (migración 0068) y la aplica un trigger
// en toda alta y edición. Acá se usa la misma función para buscar y comparar.

import type postgres from 'postgres'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

/** El número como lo guarda Broker OS para esa compañía. */
export const canonicalPolicyNumber = (sql: QueryExecutor, insurerName: postgres.Fragment, number: postgres.Fragment) =>
  sql`policy_number_canonical(${insurerName}, ${number})`

/** La forma comparable: el número unificado, sin mayúsculas ni separadores si además tiene letras. */
export const policyNumberKey = (sql: QueryExecutor, insurerName: postgres.Fragment, number: postgres.Fragment) =>
  sql`regexp_replace(lower(${canonicalPolicyNumber(sql, insurerName, number)}), '[\\s.\\-]', '', 'g')`

/**
 * Si un número termina en el otro, como 10100614405 y 614405: alguien antepuso un prefijo que
 * la regla no conoce. Es sólo un parecido: pueden ser dos pólizas. Pide seis dígitos para no
 * juntar números cortos.
 */
export const similarPolicyNumber = (sql: QueryExecutor, insurerName: postgres.Fragment, number: postgres.Fragment, wanted: string) => {
  const a = policyNumberKey(sql, insurerName, number)
  const b = policyNumberKey(sql, insurerName, sql`${wanted}::text`)
  return sql`(${a} <> ${b} and ${a} ~ '^[0-9]{6,}$' and ${b} ~ '^[0-9]{6,}$'
    and (right(${a}, length(${b})) = ${b} or right(${b}, length(${a})) = ${a}))`
}

export interface NumberedPolicy {
  readonly id: string
  readonly policyNumber: string
}

/**
 * La póliza de esa compañía que ya usa ese número, escrito igual o de otra forma. Reserva el
 * número hasta el final de la transacción: de dos altas a la vez con escrituras distintas, la
 * segunda espera y encuentra a la primera.
 */
export const claimPolicyNumber = async (
  sql: QueryExecutor,
  insurerId: string,
  number: string,
  exceptPolicyId: string | null = null,
): Promise<NumberedPolicy | null> => {
  const insurerName = sql`(select canonical_name from insurer where id = ${insurerId})`
  const wanted = policyNumberKey(sql, insurerName, sql`${number}::text`)
  await sql`select pg_advisory_xact_lock(hashtextextended(${insurerId}::uuid::text || ':' || ${wanted}, 0))`
  const [row] = await sql<NumberedPolicy[]>`
    select id, policy_number as "policyNumber" from policy
    where insurer_id = ${insurerId} and ${policyNumberKey(sql, insurerName, sql`policy_number`)} = ${wanted}
      and (${exceptPolicyId}::uuid is null or id <> ${exceptPolicyId}::uuid)
    order by policy_number <> ${number}, length(policy_number), created_at, id
    limit 1`
  return row ?? null
}

/** Otras pólizas de la compañía con un número parecido, para revisarlas. */
export const listSimilarPolicyNumbers = (sql: QueryExecutor, insurerId: string, number: string): Promise<NumberedPolicy[]> =>
  sql<NumberedPolicy[]>`
    select id, policy_number as "policyNumber" from policy
    where insurer_id = ${insurerId} and ${similarPolicyNumber(sql, sql`(select canonical_name from insurer where id = ${insurerId})`, sql`policy_number`, number)}
    order by policy_number limit 10`
