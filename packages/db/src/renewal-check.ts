// Lo que hace falta para controlar una póliza renovada: la anterior y la nueva, con las
// coberturas que rigen en cada una al final de su vigencia, endosos incluidos.

import type postgres from 'postgres'

import { coveragesAt, type Coverage } from './riesgos.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export interface CheckedPolicy {
  readonly id: string
  readonly number: string
  readonly insurerName: string
  /** La compañía como parte, para sus gestores. */
  readonly insurerPartyId: string
  readonly productReference: string | null
  readonly termStartDate: string
  readonly termEndDate: string
  readonly premium: string | null
  readonly totalPremium: string | null
  readonly sumInsured: string | null
  readonly currency: string | null
  readonly paymentMethod: string | null
  readonly driveUrl: string | null
  readonly coverages: readonly (Coverage & { readonly locationName: string | null })[]
}

const leer = async (sql: QueryExecutor, id: string): Promise<CheckedPolicy | null> => {
  const [p] = await sql<Omit<CheckedPolicy, 'coverages'>[]>`
    select p.id, p.policy_number as number, i.canonical_name as "insurerName", i.organization_party_id as "insurerPartyId",
      nullif(btrim(v.product_reference), '') as "productReference", to_char(v.term_start_date, 'YYYY-MM-DD') as "termStartDate",
      to_char(v.term_end_date, 'YYYY-MM-DD') as "termEndDate", v.premium::text as premium, v.total_premium::text as "totalPremium",
      v.sum_insured::text as "sumInsured", v.currency, nullif(btrim(v.payment_method), '') as "paymentMethod", p.drive_url as "driveUrl"
    from policy p
    join insurer i on i.id = p.insurer_id
    join policy_version v on v.policy_id = p.id
    where p.id = ${id}
    order by (v.effective_to is null) desc, v.version_number desc
    limit 1`
  if (p === undefined) return null
  const coberturas = await coveragesAt(sql, id, p.termEndDate)
  const ids = coberturas.flatMap((c) => (c.locationId === null ? [] : [c.locationId]))
  const lugares = ids.length === 0 ? [] : await sql<{ id: string; name: string }[]>`select id, name from client_location where id = any(${ids})`
  const nombre = new Map(lugares.map((l) => [l.id, l.name]))
  return { ...p, coverages: coberturas.map((c) => ({ ...c, locationName: c.locationId === null ? null : (nombre.get(c.locationId) ?? null) })) }
}

/** La póliza de la gestión y la que la renueva; `next` es `null` mientras no esté cargada. */
export const policiesToCheck = async (
  sql: QueryExecutor,
  caseId: string,
): Promise<{ readonly previous: CheckedPolicy; readonly next: CheckedPolicy | null } | null> => {
  const [r] = await sql<{ anterior: string; nueva: string | null }[]>`
    select c.policy_id as anterior,
      (select s.id from policy s where s.renewed_from_policy_id = c.policy_id order by s.created_at desc, s.id limit 1) as nueva
    from service_case c
    where c.id = ${caseId} and c.kind = 'RENOVACION' and c.policy_id is not null`
  if (r === undefined) return null
  const previous = await leer(sql, r.anterior)
  return previous === null ? null : { previous, next: r.nueva === null ? null : await leer(sql, r.nueva) }
}
