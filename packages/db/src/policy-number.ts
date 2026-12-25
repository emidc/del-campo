// El mismo número de póliza se escribe de varias formas: el PDF dice 001530268 y Broker OS
// guarda 1530268. Para comparar se ignoran mayúsculas, espacios, puntos, guiones, barras y los
// ceros de adelante. El número guardado no se toca: hay compañías que lo usan con sus ceros.
//
// La Segunda imprime además el número completo, 002-030-0060123456-000000: sucursal, sección,
// póliza en diez dígitos y endoso. De ese formato exacto se toma sólo la póliza.

import type postgres from 'postgres'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

/** La forma comparable de un número, en SQL. */
export const policyNumberKey = (sql: QueryExecutor, number: postgres.Fragment) =>
  sql`regexp_replace(regexp_replace(
    regexp_replace(lower(${number}), '^\\s*[0-9]{1,3}\\s*-\\s*[0-9]{3}\\s*-\\s*([0-9]{10})\\s*-\\s*[0-9]{6}\\s*$', '\\1'),
    '[\\s.\\-/]', '', 'g'), '^0+(?=.)', '')`

/**
 * Si un número termina en el otro, como 10100614405 y 614405 (Zurich antepone un prefijo) o
 * 30-60123456 y 60123456 (La Segunda, la sección). Es sólo un parecido: pueden ser dos pólizas.
 * Pide seis dígitos para no juntar números cortos.
 */
export const similarPolicyNumber = (sql: QueryExecutor, number: postgres.Fragment, wanted: string) => {
  const a = policyNumberKey(sql, number)
  const b = policyNumberKey(sql, sql`${wanted}::text`)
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
  const wanted = policyNumberKey(sql, sql`${number}::text`)
  await sql`select pg_advisory_xact_lock(hashtextextended(${insurerId}::uuid::text || ':' || ${wanted}, 0))`
  const [row] = await sql<NumberedPolicy[]>`
    select id, policy_number as "policyNumber" from policy
    where insurer_id = ${insurerId} and ${policyNumberKey(sql, sql`policy_number`)} = ${wanted}
      and (${exceptPolicyId}::uuid is null or id <> ${exceptPolicyId}::uuid)
    order by policy_number <> ${number}, length(policy_number), created_at, id
    limit 1`
  return row ?? null
}

/** Otras pólizas de la compañía con un número parecido, para revisarlas. */
export const listSimilarPolicyNumbers = (sql: QueryExecutor, insurerId: string, number: string): Promise<NumberedPolicy[]> =>
  sql<NumberedPolicy[]>`
    select id, policy_number as "policyNumber" from policy
    where insurer_id = ${insurerId} and ${similarPolicyNumber(sql, sql`policy_number`, number)}
    order by policy_number limit 10`
