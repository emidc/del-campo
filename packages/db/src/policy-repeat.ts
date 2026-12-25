// Qué pasa cuando un agente repite un alta que ya se hizo: buscar lo que existe y decir en
// qué difiere de lo pedido. Se compara normalizado: importes como número, enlaces de Drive
// por el id del archivo y textos sin distinguir mayúsculas ni acentos. Un campo que no se
// pidió (vacío) no cuenta como diferencia.

import type postgres from 'postgres'

import type { PolicyTerms } from './policy-edit.ts'
import { listPolicyDocuments } from './policy-documents.ts'
import { parseAmount } from './policy-edit.ts'
import { policyNumberKey } from './policy-number.ts'
import { driveFileId } from './zoho-links/drive-url.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export interface Difference {
  readonly field: string
  readonly existing: string | null
  readonly requested: string | null
}

/** Las condiciones guardadas, con los nombres de `PolicyTerms`. */
interface StoredTerms {
  readonly termStartDate: string | null
  readonly termEndDate: string | null
  readonly premium: string | null
  readonly totalPremium: string | null
  readonly sumInsured: string | null
  readonly currency: string | null
  readonly producer: string | null
  readonly riskType: string | null
  readonly paymentMethod: string | null
  readonly renewalMode: 'AUTOMATIC' | 'MANUAL' | null
  readonly driveUrl: string | null
}

export interface ExistingPolicy extends StoredTerms {
  readonly policyId: string
  /** Como está guardado: puede no estar escrito igual que el pedido. */
  readonly policyNumber: string
  /** El tomador, siguiendo las fusiones de clientes. */
  readonly holderPartyId: string | null
  readonly holderName: string | null
  readonly renewedFromPolicyId: string | null
  /** El estado de hoy, que puede no ser el del alta. */
  readonly status: string | null
  /** Los PDF de la póliza. En una importada pueden estar sólo como vínculos, con `driveUrl` vacío. */
  readonly policyFiles: readonly string[]
}

export interface ExistingEndorsement extends StoredTerms {
  readonly number: string | null
  readonly kind: string
  readonly effectiveFrom: string | null
}

const terms = (sql: QueryExecutor) => sql`
  to_char(v.term_start_date, 'YYYY-MM-DD') as "termStartDate", to_char(v.term_end_date, 'YYYY-MM-DD') as "termEndDate",
  v.premium::text as premium, v.total_premium::text as "totalPremium", v.sum_insured::text as "sumInsured",
  v.currency, v.producer, v.product_reference as "riskType", v.payment_method as "paymentMethod", v.renewal_mode as "renewalMode"`

/**
 * La póliza con ese número en esa compañía, aunque esté escrito de otra forma, con las condiciones de su primera versión: las del
 * alta, que un endoso posterior no cambia.
 */
export const findPolicyByNumber = async (sql: QueryExecutor, insurerId: string, policyNumber: string): Promise<ExistingPolicy | null> => {
  const [row] = await sql<Omit<ExistingPolicy, 'policyFiles'>[]>`
    with recursive found as (
      select p.id, p.policy_number, p.renewed_from_policy_id, p.drive_url
      from policy p join insurer i on i.id = p.insurer_id
      where p.insurer_id = ${insurerId}
        and ${policyNumberKey(sql, sql`i.canonical_name`, sql`p.policy_number`)} = ${policyNumberKey(sql, sql`i.canonical_name`, sql`${policyNumber}::text`)}
      order by p.policy_number <> ${policyNumber.trim()}, length(p.policy_number), p.created_at, p.id
      limit 1
    ), v as (
      select pv.* from policy_version pv join found f on f.id = pv.policy_id order by pv.version_number limit 1
    ), holder as (
      select pa.id, pa.merged_into_party_id, pa.display_name_cache from party pa join v on v.holder_party_id = pa.id
      union all
      select pa.id, pa.merged_into_party_id, pa.display_name_cache from party pa join holder h on pa.id = h.merged_into_party_id
    )
    select f.id as "policyId", f.policy_number as "policyNumber", f.renewed_from_policy_id as "renewedFromPolicyId", f.drive_url as "driveUrl",
      h.id as "holderPartyId", h.display_name_cache as "holderName", ${terms(sql)},
      (select a.status from policy_version a where a.policy_id = f.id and a.effective_to is null) as status
    from found f left join v on true left join holder h on h.merged_into_party_id is null`
  if (row === undefined) return null
  const documents = (await listPolicyDocuments(sql, [row.policyId])).get(row.policyId) ?? []
  return { ...row, policyFiles: documents.filter((d) => d.type === 'POLIZA').map((d) => d.driveUrl ?? d.driveFileId) }
}

const endorsements = (sql: QueryExecutor, policyId: string) => sql<ExistingEndorsement[]>`
  select e.number, e.kind, to_char(e.effective_from, 'YYYY-MM-DD') as "effectiveFrom", e.drive_url as "driveUrl", ${terms(sql)}
  from endorsement e left join policy_version v on v.endorsement_id = e.id and v.policy_id = e.policy_id
  where e.policy_id = ${policyId}
  order by length(e.number), e.number, e.id`

export const findEndorsementByNumber = async (sql: QueryExecutor, policyId: string, number: number): Promise<ExistingEndorsement | null> =>
  (await endorsements(sql, policyId)).find((e) => /^\d{1,9}$/.test(e.number?.trim() ?? '') && Number(e.number) === number) ?? null

/**
 * Los endosos que rigen desde ese día y salieron del mismo archivo de Drive. Bloquea la póliza
 * hasta el final de la transacción: dos pedidos iguales a la vez no crean dos endosos.
 */
export const findEndorsementsByDocument = async (
  sql: QueryExecutor,
  policyId: string,
  effectiveFrom: string,
  driveUrl: string,
): Promise<ExistingEndorsement[]> => {
  await sql`select 1 from policy where id = ${policyId} for update`
  const file = driveFileId(driveUrl)
  if (file === null) return []
  return (await endorsements(sql, policyId)).filter(
    (e) => e.effectiveFrom === effectiveFrom && e.driveUrl !== null && driveFileId(e.driveUrl) === file,
  )
}

/** Hasta 120 caracteres, que es lo que guarda el alta. */
const asText = (v: string): string => v.trim().slice(0, 120).normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').toLowerCase()
/** Un importe en el formato de Postgres, sin ceros de más: «243731.030» es «243731.03». */
const asAmount = (v: string): string => v.replace(/^0+(?=\d)/, '').replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')
const asFile = (v: string): string => driveFileId(v) ?? v.trim()

const FIELDS: readonly (readonly [keyof PolicyTerms & keyof StoredTerms, string, (v: string) => string])[] = [
  ['termStartDate', 'inicio_vigencia', asText],
  ['termEndDate', 'fin_vigencia', asText],
  ['premium', 'prima', asAmount],
  ['totalPremium', 'premio', asAmount],
  ['sumInsured', 'suma_asegurada', asAmount],
  ['currency', 'moneda', asText],
  ['producer', 'productor', asText],
  ['riskType', 'tipo_riesgo', asText],
  ['paymentMethod', 'forma_pago', asText],
  ['renewalMode', 'renovacion', asText],
  ['driveUrl', 'drive_url', asFile],
]

/** En qué difieren las condiciones pedidas de las guardadas. Vacío: son los mismos datos. */
export const termDifferences = (existing: StoredTerms, requested: PolicyTerms): Difference[] =>
  FIELDS.flatMap(([key, field, normalize]) => {
    const raw = (requested[key] ?? '').trim()
    if (raw === '') return []
    const wanted = normalize === asAmount ? (parseAmount(raw) ?? raw) : raw
    const stored = existing[key]
    return stored !== null && normalize(stored) === normalize(wanted) ? [] : [{ field, existing: stored, requested: wanted }]
  })

/** Lo mismo para una póliza. Sin enlace propio, el PDF pedido se busca entre sus documentos. */
export const policyDifferences = (existing: ExistingPolicy, requested: PolicyTerms): Difference[] => {
  const wanted = asFile(requested.driveUrl ?? '')
  const linked = existing.policyFiles.find((f) => asFile(f) === wanted) ?? existing.policyFiles[0] ?? null
  return termDifferences({ ...existing, driveUrl: existing.driveUrl ?? linked }, requested)
}
