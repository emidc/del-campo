import type postgres from 'postgres'

import type { Address } from './address.ts'
import { todayInMendoza } from './policy-edit.ts'
import { formatCuit, formatDni } from './text-format.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql
type DateValue = Date | string

export interface PolicySearchCriteria {
  readonly firstName?: string
  readonly lastName?: string
  readonly dni?: string
  readonly cuit?: string
  readonly company?: string
  readonly policyNumber?: string
  readonly insurer?: string
  /** Patente de un automotor vinculado a la póliza; se compara normalizada, como se guarda (0035). */
  readonly plate?: string
  readonly asOf: string
}

export interface HolderSummary {
  readonly partyId: string
  readonly kind: 'PERSON' | 'ORGANIZATION'
  readonly displayName: string
  readonly dni: string | null
  readonly cuit: string | null
}

export interface InsurerSummary {
  readonly id: string
  readonly name: string
}

export interface CurrentPolicyVersion {
  readonly id: string
  readonly versionNumber: number
  readonly effectiveFrom: string
  readonly effectiveTo: string | null
  readonly termStartDate: string
  readonly termEndDate: string
  readonly status: string | null
}

export interface PolicyCandidate {
  readonly policyId: string
  readonly policyNumber: string
  readonly insurer: InsurerSummary
  readonly holder: HolderSummary | null
  readonly currentVersion: CurrentPolicyVersion | null
  readonly documents: {
    readonly state: 'NO_REFERENCE' | 'KNOWN_UNRESOLVED' | 'KNOWN_RESOLVED' | 'LINKED'
    readonly linkCount: number
    readonly referenceCount: number
    readonly unresolvedReasons: readonly string[]
  }
}

export type PolicySearchResult =
  | { readonly state: 'NO_RESULTS'; readonly candidates: readonly [] }
  | { readonly state: 'CANDIDATES'; readonly candidates: readonly PolicyCandidate[] }

export interface EndorsementSummary {
  readonly id: string
  readonly number: string | null
  readonly kind: string
  readonly effectiveFrom: string | null
  /** El documento del endoso en Drive, si el equipo lo cargó. */
  readonly driveUrl: string | null
  /** El número de la factura del endoso. */
  readonly invoiceNumber: string | null
  /** Si el endoso está pago (`CANCELADO`) o todavía no (`PENDIENTE`); sin dato, `null`. */
  readonly paymentStatus: 'PENDIENTE' | 'CANCELADO' | null
}

export interface PolicyVersionHistoryEntry extends CurrentPolicyVersion {
  readonly holder: HolderSummary
  readonly productReference: string | null
  readonly renewalMode: 'AUTOMATIC' | 'MANUAL'
  readonly premium: string | null
  readonly currency: string | null
  /** Premio: prima más impuestos y recargos. */
  readonly totalPremium: string | null
  readonly sumInsured: string | null
  readonly producer: string | null
  readonly paymentMethod: string | null
  readonly coverageData: unknown
  readonly endorsement: EndorsementSummary | null
}

/** Una póliza del otro lado de una renovación, con el número que se muestra en el enlace. */
export interface LinkedPolicy {
  readonly policyId: string
  readonly policyNumber: string
}

export interface DocumentLinkSummary {
  readonly id: string
  readonly driveFileId: string
  readonly driveUrl: string | null
  readonly driveItemType: 'FILE' | 'FOLDER'
  readonly documentKind: string | null
  readonly reconciliationStatus: string
  readonly lastSeenAt: string | null
}

export interface ExternalDocumentReferenceSummary {
  readonly id: string
  readonly sourceSystem: string
  readonly sourceEntityType: string
  readonly sourceExternalId: string | null
  readonly sourceValue: string | null
  readonly resolutionStatus: 'UNRESOLVED' | 'RESOLVED'
  readonly unresolvedReason: string | null
  readonly resolvedTargetType: string | null
  readonly resolvedTargetId: string | null
}

export interface PolicyDetail {
  readonly policyId: string
  readonly policyNumber: string
  /** El documento de la póliza en Drive, si el equipo lo cargó. */
  readonly driveUrl: string | null
  /** La carpeta de la póliza en Drive, si el equipo la cargó. */
  readonly driveFolderUrl: string | null
  readonly renewedFromPolicyId: string | null
  /** La póliza que esta renueva («Renueva a»). */
  readonly renewedFrom: LinkedPolicy | null
  /** La póliza que renovó a esta («Renovada por»). */
  readonly renewedBy: LinkedPolicy | null
  readonly insurer: InsurerSummary
  readonly holder: HolderSummary | null
  readonly currentVersion: CurrentPolicyVersion | null
  readonly history: readonly PolicyVersionHistoryEntry[]
  readonly documents: readonly DocumentLinkSummary[]
  readonly documentReferences: readonly ExternalDocumentReferenceSummary[]
}

export interface PartyMembershipSummary {
  readonly partyId: string
  readonly displayName: string
  readonly kind: string | null
  readonly roleOrPosition: string | null
  readonly isPrimary: boolean | null
}

export interface PartyOverview {
  readonly partyId: string
  readonly kind: 'PERSON' | 'ORGANIZATION'
  readonly displayName: string
  readonly firstName: string | null
  readonly lastName: string | null
  readonly dni: string | null
  /** Sólo personas: CUIT o CUIL, con guiones. */
  readonly cuil: string | null
  /** Sólo personas: AAAA-MM-DD. */
  readonly birthDate: string | null
  readonly cuit: string | null
  /** La carpeta de Drive del cliente: la comprobada por una persona o, si no hay, la que informó Zoho. */
  readonly driveFolderUrl: string | null
  /** Hasta 150 caracteres, tipo oración (0038). */
  readonly description: string | null
  /** A, AA o AAA (0038). */
  readonly rating: string | null
  /** Sólo empresas: hasta 500 caracteres, tipo oración (0038). */
  readonly activity: string | null
  /** Domicilio, distrito, provincia y código postal (0058). */
  readonly address: Address
  readonly policies: readonly PartyPolicy[]
  readonly organizations: readonly PartyMembershipSummary[]
  readonly contacts: readonly PartyMembershipSummary[]
}

/** Una póliza del cliente, con los datos de la versión que se muestra que lista su ficha. */
export interface PartyPolicy extends PolicyCandidate {
  /** El «Riesgo» de Zoho (`product_reference`). */
  readonly riskType: string | null
  readonly producer: string | null
  readonly premium: string | null
  /** Premio: prima más impuestos y recargos. */
  readonly totalPremium: string | null
  readonly currency: string | null
}

interface PartyPolicyRow extends CandidateRow {
  readonly product_reference: string | null
  readonly producer: string | null
  readonly premium: string | null
  readonly total_premium: string | null
  readonly currency: string | null
}

interface CandidateRow {
  readonly policy_id: string
  readonly policy_number: string
  readonly insurer_id: string
  readonly insurer_name: string
  readonly holder_party_id: string | null
  readonly holder_kind: 'PERSON' | 'ORGANIZATION' | null
  readonly holder_display_name: string | null
  readonly holder_dni: string | null
  readonly holder_cuit: string | null
  readonly current_version_id: string | null
  readonly version_number: number | null
  readonly effective_from: DateValue | null
  readonly effective_to: DateValue | null
  readonly term_start_date: DateValue | null
  readonly term_end_date: DateValue | null
  readonly version_status: string | null
  readonly document_count: number
  readonly document_reference_count: number
  readonly unresolved_reference_count: number
  readonly unresolved_reasons: string[]
}

interface PolicyIdentityRow extends CandidateRow {
  readonly drive_url: string | null
  readonly drive_folder_url: string | null
  readonly renewed_from_policy_id: string | null
  readonly renewed_from_number: string | null
  readonly renewed_by_id: string | null
  readonly renewed_by_number: string | null
}

interface HistoryRow {
  readonly id: string
  readonly version_number: number
  readonly effective_from: DateValue
  readonly effective_to: DateValue | null
  readonly term_start_date: DateValue
  readonly term_end_date: DateValue
  readonly status: string | null
  readonly holder_party_id: string
  readonly holder_kind: 'PERSON' | 'ORGANIZATION'
  readonly holder_display_name: string
  readonly holder_dni: string | null
  readonly holder_cuit: string | null
  readonly product_reference: string | null
  readonly renewal_mode: 'AUTOMATIC' | 'MANUAL'
  readonly premium: string | null
  readonly currency: string | null
  readonly total_premium: string | null
  readonly sum_insured: string | null
  readonly producer: string | null
  readonly payment_method: string | null
  readonly coverage_data: unknown
  readonly endorsement_id: string | null
  readonly endorsement_number: string | null
  readonly endorsement_kind: string | null
  readonly endorsement_effective_from: DateValue | null
  readonly endorsement_drive_url: string | null
  readonly endorsement_invoice_number: string | null
  readonly endorsement_payment_status: string | null
}

interface DocumentRow {
  readonly id: string
  readonly drive_file_id: string
  readonly drive_url: string | null
  readonly drive_item_type: 'FILE' | 'FOLDER'
  readonly document_kind: string | null
  readonly reconciliation_status: string
  readonly last_seen_at: Date | string | null
}

interface ExternalDocumentReferenceRow {
  readonly id: string
  readonly source_system: string
  readonly source_entity_type: string
  readonly source_external_id: string | null
  readonly source_value: string | null
  readonly resolution_status: 'UNRESOLVED' | 'RESOLVED'
  readonly unresolved_reason: string | null
  readonly resolved_target_type: string | null
  readonly resolved_target_id: string | null
}

interface PartyRow {
  readonly party_id: string
  readonly kind: 'PERSON' | 'ORGANIZATION'
  readonly display_name: string
  readonly first_name: string | null
  readonly last_name: string | null
  readonly dni: string | null
  readonly cuil: string | null
  readonly birth_date: string | null
  readonly cuit: string | null
  readonly drive_folder_url: string | null
  readonly description: string | null
  readonly rating: string | null
  readonly activity: string | null
  readonly address: string | null
  readonly locality: string | null
  readonly province: string | null
  readonly postal_code: string | null
}

interface MembershipRow {
  readonly party_id: string
  readonly display_name: string
  readonly kind: string | null
  readonly role_or_position: string | null
  readonly is_primary: boolean | null
}

const dateOnly = (value: DateValue): string =>
  typeof value === 'string' ? value.slice(0, 10) : value.toISOString().slice(0, 10)

const timestamp = (value: Date | string): string =>
  typeof value === 'string' ? value : value.toISOString()

const normalizeOptional = (value: string | undefined): string | null => {
  const normalized = value?.trim()
  return normalized === undefined || normalized === '' ? null : normalized
}

/** Como `vehicle.plate`: mayúsculas, sin espacios, guiones ni puntos. */
const normalizePlate = (value: string | undefined): string | null => {
  const plate = value?.toUpperCase().replace(/[^A-Z0-9]/g, '')
  return plate === undefined || plate === '' ? null : plate
}

const assertDate = (value: string): string => {
  const parsed = new Date(`${value}T00:00:00Z`)
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
    || Number.isNaN(parsed.getTime())
    || parsed.toISOString().slice(0, 10) !== value
  ) {
    throw new Error(`asOf must be a valid YYYY-MM-DD date; received ${JSON.stringify(value)}`)
  }
  return value
}

const assertZonedInstant = (value: string): string => {
  const hasExplicitZone = /(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
  const isIsoDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
  if (!hasExplicitZone || !isIsoDateTime || Number.isNaN(Date.parse(value))) {
    throw new Error(
      `membershipAt must be a valid ISO-8601 instant with Z or an explicit offset; received ${JSON.stringify(value)}`,
    )
  }
  return value
}

const holderFromRow = (row: CandidateRow): HolderSummary | null => {
  if (
    row.holder_party_id === null
    || row.holder_kind === null
    || row.holder_display_name === null
  ) return null

  return {
    partyId: row.holder_party_id,
    kind: row.holder_kind,
    displayName: row.holder_display_name,
    dni: formatDni(row.holder_dni),
    cuit: formatCuit(row.holder_cuit),
  }
}

const currentVersionFromRow = (row: CandidateRow): CurrentPolicyVersion | null => {
  if (
    row.current_version_id === null
    || row.version_number === null
    || row.effective_from === null
    || row.term_start_date === null
    || row.term_end_date === null
  ) return null

  return {
    id: row.current_version_id,
    versionNumber: row.version_number,
    effectiveFrom: dateOnly(row.effective_from),
    effectiveTo: row.effective_to === null ? null : dateOnly(row.effective_to),
    termStartDate: dateOnly(row.term_start_date),
    termEndDate: dateOnly(row.term_end_date),
    status: row.version_status,
  }
}

const candidateFromRow = (row: CandidateRow): PolicyCandidate => ({
  policyId: row.policy_id,
  policyNumber: row.policy_number,
  insurer: { id: row.insurer_id, name: row.insurer_name },
  holder: holderFromRow(row),
  currentVersion: currentVersionFromRow(row),
  documents: {
    state: row.document_count > 0
      ? 'LINKED'
      : row.unresolved_reference_count > 0
        ? 'KNOWN_UNRESOLVED'
        : row.document_reference_count > 0
          ? 'KNOWN_RESOLVED'
          : 'NO_REFERENCE',
    linkCount: row.document_count,
    referenceCount: row.document_reference_count,
    unresolvedReasons: row.unresolved_reasons,
  },
})

/**
 * Busca todas las coincidencias sin ranking ni selección implícita. Los criterios se
 * combinan con AND. Texto descriptivo usa coincidencia parcial case-insensitive;
 * identificadores (DNI, CUIT y número de póliza) usan igualdad case-insensitive. La
 * patente usa igualdad sobre la forma normalizada, que va por el índice único de `vehicle`.
 */
export const searchPolicies = async (
  sql: QueryExecutor,
  criteria: PolicySearchCriteria,
): Promise<PolicySearchResult> => {
  const firstName = normalizeOptional(criteria.firstName)
  const lastName = normalizeOptional(criteria.lastName)
  const dni = normalizeOptional(criteria.dni)
  const cuit = normalizeOptional(criteria.cuit)
  const company = normalizeOptional(criteria.company)
  const policyNumber = normalizeOptional(criteria.policyNumber)
  const insurer = normalizeOptional(criteria.insurer)
  const plate = normalizePlate(criteria.plate)
  const asOf = assertDate(criteria.asOf)

  if ([firstName, lastName, dni, cuit, company, policyNumber, insurer, plate].every((value) => value === null)) {
    throw new Error('at least one DOMAIN.md §65 search criterion is required')
  }

  // Primero se elige la versión de cada póliza y se resuelve sólo el tomador de esas
  // versiones; después se filtra, y recién sobre las pólizas que quedan se cuentan los
  // documentos. Los `materialized` impiden que el planificador mezcle esos pasos: con un
  // `ilike` sobre el nombre estimaba una sola fila y cruzaba personas con pólizas, y la
  // búsqueda por apellido tardaba minutos.
  const rows = await sql<CandidateRow[]>`
    with recursive selected_version as materialized (
      select distinct on (selected.policy_id) selected.*
      from policy_version selected
      where selected.effective_to is null or selected.effective_to > ${asOf}::date
      -- La vigente a esa fecha o, si todavía no empezó (una renovación cargada antes de su
      -- inicio), la próxima: así se ven su tomador y su estado.
      order by selected.policy_id, selected.effective_from > ${asOf}::date,
        abs(selected.effective_from - ${asOf}::date), selected.version_number desc
    ), party_resolution (origin_id, resolved_id) as (
      select holder_ids.id, holder_ids.id
      from (select distinct holder_party_id as id from selected_version) holder_ids
      union all
      select resolution.origin_id, current_party.merged_into_party_id
      from party_resolution resolution
      join party current_party on current_party.id = resolution.resolved_id
      where current_party.merged_into_party_id is not null
    ), canonical_party as materialized (
      select resolution.origin_id, resolution.resolved_id as canonical_id
      from party_resolution resolution
      join party canonical on canonical.id = resolution.resolved_id
      where canonical.merged_into_party_id is null
    ), matched as materialized (
      select
        p.id as policy_id,
        p.policy_number,
        i.id as insurer_id,
        i.canonical_name as insurer_name,
        holder.id as holder_party_id,
        holder.kind as holder_kind,
        coalesce(
          nullif(concat_ws(' ', pp.first_name, pp.last_name), ''),
          op.trade_name,
          op.legal_name
        ) as holder_display_name,
        pp.dni as holder_dni,
        op.cuit as holder_cuit,
        pv.id as current_version_id,
        pv.version_number,
        pv.effective_from,
        pv.effective_to,
        pv.term_start_date,
        pv.term_end_date,
        pv.status as version_status
      from policy p
      join insurer i on i.id = p.insurer_id
      left join selected_version pv on pv.policy_id = p.id
      left join canonical_party resolved_holder on resolved_holder.origin_id = pv.holder_party_id
      left join party holder on holder.id = resolved_holder.canonical_id
      left join person_profile pp on pp.party_id = holder.id
      left join organization_profile op on op.party_id = holder.id
      where (${firstName}::text is null or pp.first_name ilike '%' || ${firstName}::text || '%')
        and (${lastName}::text is null or pp.last_name ilike '%' || ${lastName}::text || '%')
        and (${dni}::text is null or lower(pp.dni) = lower(${dni}::text))
        and (${cuit}::text is null or regexp_replace(coalesce(op.cuit, ''), '\\D', '', 'g') = regexp_replace(${cuit}::text, '\\D', '', 'g'))
        and (
          ${company}::text is null
          or op.legal_name ilike '%' || ${company}::text || '%'
          or op.trade_name ilike '%' || ${company}::text || '%'
        )
        and (${policyNumber}::text is null or lower(p.policy_number) = lower(${policyNumber}::text))
        and (
          ${insurer}::text is null
          or i.canonical_name ilike '%' || ${insurer}::text || '%'
          or exists (
            select 1 from insurer_alias ia
            where ia.insurer_id = i.id and ia.alias ilike '%' || ${insurer}::text || '%'
          )
        )
        and (
          ${plate}::text is null
          or p.id in (
            select pvh.policy_id
            from vehicle v
            join policy_vehicle pvh on pvh.vehicle_id = v.id
            where v.plate = ${plate}::text
          )
        )
    )
    select
      m.*,
      (select count(*)::int from document_link dl
        where dl.resource_type = 'POLICY' and dl.resource_id = m.policy_id) as document_count,
      (select count(*)::int from policy_document_reference pdr
        where pdr.policy_id = m.policy_id) as document_reference_count,
      (select count(*)::int
        from policy_document_reference pdr
        join external_reference er on er.id = pdr.external_reference_id
        where pdr.policy_id = m.policy_id and er.resolution_status = 'UNRESOLVED'
      ) as unresolved_reference_count,
      coalesce((
        select array_agg(er.unresolved_reason order by er.id)
          filter (where er.unresolved_reason is not null)
        from policy_document_reference pdr
        join external_reference er on er.id = pdr.external_reference_id
        where pdr.policy_id = m.policy_id and er.resolution_status = 'UNRESOLVED'
      ), array[]::text[]) as unresolved_reasons
    from matched m
    order by m.insurer_name, m.policy_number, m.policy_id
  `

  if (rows.length === 0) return { state: 'NO_RESULTS', candidates: [] }
  return { state: 'CANDIDATES', candidates: rows.map(candidateFromRow) }
}

const policyIdentity = async (
  sql: QueryExecutor,
  policyId: string,
  asOf: string,
): Promise<PolicyIdentityRow | null> => {
  const rows = await sql<PolicyIdentityRow[]>`
    with recursive party_resolution (origin_id, resolved_id) as (
      select id, id from party
      union all
      select resolution.origin_id, current_party.merged_into_party_id
      from party_resolution resolution
      join party current_party on current_party.id = resolution.resolved_id
      where current_party.merged_into_party_id is not null
    ), canonical_party as (
      select resolution.origin_id, resolution.resolved_id as canonical_id
      from party_resolution resolution
      join party canonical on canonical.id = resolution.resolved_id
      where canonical.merged_into_party_id is null
    )
    select
      p.id as policy_id,
      p.policy_number,
      p.drive_url,
      p.drive_folder_url,
      p.renewed_from_policy_id,
      anterior.policy_number as renewed_from_number,
      sucesora.id as renewed_by_id,
      sucesora.policy_number as renewed_by_number,
      i.id as insurer_id,
      i.canonical_name as insurer_name,
      holder.id as holder_party_id,
      holder.kind as holder_kind,
      coalesce(
        nullif(concat_ws(' ', pp.first_name, pp.last_name), ''),
        op.trade_name,
        op.legal_name
      ) as holder_display_name,
      pp.dni as holder_dni,
      op.cuit as holder_cuit,
      pv.id as current_version_id,
      pv.version_number,
      pv.effective_from,
      pv.effective_to,
      pv.term_start_date,
      pv.term_end_date,
      pv.status as version_status,
      (select count(*)::int from document_link dl
        where dl.resource_type = 'POLICY' and dl.resource_id = p.id) as document_count,
      (select count(*)::int from policy_document_reference pdr
        where pdr.policy_id = p.id) as document_reference_count,
      (select count(*)::int
        from policy_document_reference pdr
        join external_reference er on er.id = pdr.external_reference_id
        where pdr.policy_id = p.id and er.resolution_status = 'UNRESOLVED'
      ) as unresolved_reference_count,
      coalesce((
        select array_agg(er.unresolved_reason order by er.id)
          filter (where er.unresolved_reason is not null)
        from policy_document_reference pdr
        join external_reference er on er.id = pdr.external_reference_id
        where pdr.policy_id = p.id and er.resolution_status = 'UNRESOLVED'
      ), array[]::text[]) as unresolved_reasons
    from policy p
    join insurer i on i.id = p.insurer_id
    left join policy anterior on anterior.id = p.renewed_from_policy_id
    left join lateral (
      select s.id, s.policy_number from policy s
      where s.renewed_from_policy_id = p.id
      order by s.created_at desc, s.id
      limit 1
    ) sucesora on true
    left join lateral (
      select selected.* from policy_version selected
      where selected.policy_id = p.id
        and (selected.effective_to is null or selected.effective_to > ${asOf}::date)
      -- La vigente a esa fecha o, si todavía no empezó (una renovación cargada antes de su
      -- inicio), la próxima: así se ven su tomador y su estado.
      order by selected.effective_from > ${asOf}::date, abs(selected.effective_from - ${asOf}::date), selected.version_number desc
      limit 1
    ) pv on true
    left join canonical_party resolved_holder on resolved_holder.origin_id = pv.holder_party_id
    left join party holder on holder.id = resolved_holder.canonical_id
    left join person_profile pp on pp.party_id = holder.id
    left join organization_profile op on op.party_id = holder.id
    where p.id = ${policyId}
  `
  return rows[0] ?? null
}

export const getPolicyDetail = async (
  sql: QueryExecutor,
  policyId: string,
  atDate: string,
): Promise<PolicyDetail | null> => {
  const asOf = assertDate(atDate)
  const identity = await policyIdentity(sql, policyId, asOf)
  if (identity === null) return null

  const [historyRows, documentRows, externalReferenceRows] = await Promise.all([
    sql<HistoryRow[]>`
      with recursive party_resolution (origin_id, resolved_id) as (
        select id, id from party
        union all
        select resolution.origin_id, current_party.merged_into_party_id
        from party_resolution resolution
        join party current_party on current_party.id = resolution.resolved_id
        where current_party.merged_into_party_id is not null
      ), canonical_party as (
        select resolution.origin_id, resolution.resolved_id as canonical_id
        from party_resolution resolution
        join party canonical on canonical.id = resolution.resolved_id
        where canonical.merged_into_party_id is null
      )
      select
        pv.id,
        pv.version_number,
        pv.effective_from,
        pv.effective_to,
        pv.term_start_date,
        pv.term_end_date,
        pv.status,
        holder.id as holder_party_id,
        holder.kind as holder_kind,
        coalesce(
          nullif(concat_ws(' ', pp.first_name, pp.last_name), ''),
          op.trade_name,
          op.legal_name
        ) as holder_display_name,
        pp.dni as holder_dni,
        op.cuit as holder_cuit,
        pv.product_reference,
        pv.renewal_mode,
        pv.premium::text,
        pv.currency,
        pv.total_premium::text,
        pv.sum_insured::text,
        pv.producer,
        pv.payment_method,
        pv.coverage_data,
        e.id as endorsement_id,
        e.number as endorsement_number,
        e.kind as endorsement_kind,
        e.effective_from as endorsement_effective_from,
        e.drive_url as endorsement_drive_url,
        e.invoice_number as endorsement_invoice_number,
        e.payment_status as endorsement_payment_status
      from policy_version pv
      join canonical_party resolved_holder on resolved_holder.origin_id = pv.holder_party_id
      join party holder on holder.id = resolved_holder.canonical_id
      left join person_profile pp on pp.party_id = holder.id
      left join organization_profile op on op.party_id = holder.id
      left join endorsement e on e.id = pv.endorsement_id and e.policy_id = pv.policy_id
      where pv.policy_id = ${policyId}
      order by pv.version_number desc
    `,
    sql<DocumentRow[]>`
      select
        id, drive_file_id, drive_url, drive_item_type, document_kind,
        reconciliation_status, last_seen_at
      from document_link
      where resource_type = 'POLICY' and resource_id = ${policyId}
      order by created_at, id
    `,
    sql<ExternalDocumentReferenceRow[]>`
      select
        er.id,
        er.source_system,
        er.source_entity_type,
        er.source_external_id,
        er.source_value,
        er.resolution_status,
        er.unresolved_reason,
        er.resolved_target_type,
        er.resolved_target_id
      from policy_document_reference pdr
      join external_reference er on er.id = pdr.external_reference_id
      where pdr.policy_id = ${policyId}
      order by er.created_at, er.id
    `,
  ])

  const history = historyRows.map<PolicyVersionHistoryEntry>((row) => ({
    id: row.id,
    versionNumber: row.version_number,
    effectiveFrom: dateOnly(row.effective_from),
    effectiveTo: row.effective_to === null ? null : dateOnly(row.effective_to),
    termStartDate: dateOnly(row.term_start_date),
    termEndDate: dateOnly(row.term_end_date),
    status: row.status,
    holder: {
      partyId: row.holder_party_id,
      kind: row.holder_kind,
      displayName: row.holder_display_name,
      dni: formatDni(row.holder_dni),
      cuit: formatCuit(row.holder_cuit),
    },
    productReference: row.product_reference,
    renewalMode: row.renewal_mode,
    premium: row.premium,
    currency: row.currency,
    totalPremium: row.total_premium,
    sumInsured: row.sum_insured,
    producer: row.producer,
    paymentMethod: row.payment_method,
    coverageData: row.coverage_data,
    endorsement: row.endorsement_id === null || row.endorsement_kind === null
      ? null
      : {
          id: row.endorsement_id,
          number: row.endorsement_number,
          kind: row.endorsement_kind,
          effectiveFrom: row.endorsement_effective_from === null
            ? null
            : dateOnly(row.endorsement_effective_from),
          driveUrl: row.endorsement_drive_url,
          invoiceNumber: row.endorsement_invoice_number,
          paymentStatus: row.endorsement_payment_status === 'PENDIENTE' || row.endorsement_payment_status === 'CANCELADO'
            ? row.endorsement_payment_status
            : null,
        },
  }))

  return {
    policyId: identity.policy_id,
    policyNumber: identity.policy_number,
    driveUrl: identity.drive_url,
    driveFolderUrl: identity.drive_folder_url,
    renewedFromPolicyId: identity.renewed_from_policy_id,
    renewedFrom: identity.renewed_from_policy_id === null || identity.renewed_from_number === null
      ? null
      : { policyId: identity.renewed_from_policy_id, policyNumber: identity.renewed_from_number },
    renewedBy: identity.renewed_by_id === null || identity.renewed_by_number === null
      ? null
      : { policyId: identity.renewed_by_id, policyNumber: identity.renewed_by_number },
    insurer: { id: identity.insurer_id, name: identity.insurer_name },
    holder: holderFromRow(identity),
    currentVersion: currentVersionFromRow(identity),
    history,
    documents: documentRows.map((row) => ({
      id: row.id,
      driveFileId: row.drive_file_id,
      driveUrl: row.drive_url,
      driveItemType: row.drive_item_type,
      documentKind: row.document_kind,
      reconciliationStatus: row.reconciliation_status,
      lastSeenAt: row.last_seen_at === null ? null : timestamp(row.last_seen_at),
    })),
    documentReferences: externalReferenceRows.map((row) => ({
      id: row.id,
      sourceSystem: row.source_system,
      sourceEntityType: row.source_entity_type,
      sourceExternalId: row.source_external_id,
      sourceValue: row.source_value,
      resolutionStatus: row.resolution_status,
      unresolvedReason: row.unresolved_reason,
      resolvedTargetType: row.resolved_target_type,
      resolvedTargetId: row.resolved_target_id,
    })),
  }
}

const policiesForParty = async (
  sql: QueryExecutor,
  partyId: string,
  asOf: string,
): Promise<PartyPolicy[]> => {
  // Los importes y el tipo de riesgo salen de la misma versión elegida en el lateral:
  // una sola consulta, sin una ida a la base por póliza.
  const rows = await sql<PartyPolicyRow[]>`
    with recursive party_resolution (origin_id, resolved_id) as (
      select id, id from party
      union all
      select resolution.origin_id, current_party.merged_into_party_id
      from party_resolution resolution
      join party current_party on current_party.id = resolution.resolved_id
      where current_party.merged_into_party_id is not null
    ), canonical_party as (
      select resolution.origin_id, resolution.resolved_id as canonical_id
      from party_resolution resolution
      join party canonical on canonical.id = resolution.resolved_id
      where canonical.merged_into_party_id is null
    )
    select
      p.id as policy_id,
      p.policy_number,
      i.id as insurer_id,
      i.canonical_name as insurer_name,
      holder.id as holder_party_id,
      holder.kind as holder_kind,
      coalesce(
        nullif(concat_ws(' ', pp.first_name, pp.last_name), ''),
        op.trade_name,
        op.legal_name
      ) as holder_display_name,
      pp.dni as holder_dni,
      op.cuit as holder_cuit,
      pv.id as current_version_id,
      pv.version_number,
      pv.effective_from,
      pv.effective_to,
      pv.term_start_date,
      pv.term_end_date,
      pv.status as version_status,
      pv.product_reference,
      pv.producer,
      pv.premium::text,
      pv.total_premium::text,
      pv.currency,
      (select count(*)::int from document_link dl
        where dl.resource_type = 'POLICY' and dl.resource_id = p.id) as document_count,
      (select count(*)::int from policy_document_reference pdr
        where pdr.policy_id = p.id) as document_reference_count,
      (select count(*)::int
        from policy_document_reference pdr
        join external_reference er on er.id = pdr.external_reference_id
        where pdr.policy_id = p.id and er.resolution_status = 'UNRESOLVED'
      ) as unresolved_reference_count,
      coalesce((
        select array_agg(er.unresolved_reason order by er.id)
          filter (where er.unresolved_reason is not null)
        from policy_document_reference pdr
        join external_reference er on er.id = pdr.external_reference_id
        where pdr.policy_id = p.id and er.resolution_status = 'UNRESOLVED'
      ), array[]::text[]) as unresolved_reasons
    from policy p
    join insurer i on i.id = p.insurer_id
    join lateral (
      select selected.* from policy_version selected
      where selected.policy_id = p.id
        and (selected.effective_to is null or selected.effective_to > ${asOf}::date)
      -- La vigente a esa fecha o, si todavía no empezó (una renovación cargada antes de su
      -- inicio), la próxima: así se ven su tomador y su estado.
      order by selected.effective_from > ${asOf}::date, abs(selected.effective_from - ${asOf}::date), selected.version_number desc
      limit 1
    ) pv on true
    join canonical_party resolved_holder on resolved_holder.origin_id = pv.holder_party_id
    join party holder on holder.id = resolved_holder.canonical_id
    left join person_profile pp on pp.party_id = holder.id
    left join organization_profile op on op.party_id = holder.id
    where resolved_holder.canonical_id = ${partyId}
    order by i.canonical_name, p.policy_number, p.id
  `
  return rows.map((row) => ({
    ...candidateFromRow(row),
    riskType: row.product_reference,
    producer: row.producer,
    premium: row.premium,
    totalPremium: row.total_premium,
    currency: row.currency,
  }))
}

const membershipFromRow = (row: MembershipRow): PartyMembershipSummary => ({
  partyId: row.party_id,
  displayName: row.display_name,
  kind: row.kind,
  roleOrPosition: row.role_or_position,
  isPrimary: row.is_primary,
})

export const getPartyOverview = async (
  sql: QueryExecutor,
  partyId: string,
  atDate: string,
  membershipAt: string,
): Promise<PartyOverview | null> => {
  const asOf = assertDate(atDate)
  const atInstant = assertZonedInstant(membershipAt)
  const partyRows = await sql<PartyRow[]>`
    with recursive resolution as (
      select id, kind, status, merged_into_party_id
      from party
      where id = ${partyId}
      union all
      select next_party.id, next_party.kind, next_party.status, next_party.merged_into_party_id
      from resolution current_party
      join party next_party on next_party.id = current_party.merged_into_party_id
    )
    select
      p.id as party_id,
      p.kind,
      coalesce(
        nullif(concat_ws(' ', pp.first_name, pp.last_name), ''),
        op.trade_name,
        op.legal_name,
        -- Una aseguradora del catálogo puede no tener perfil: se la ve como proveedor (0054).
        (select i.canonical_name from insurer i where i.organization_party_id = p.id order by i.canonical_name limit 1),
        p.display_name_cache
      ) as display_name,
      pp.first_name,
      pp.last_name,
      pp.dni,
      pp.cuil,
      to_char(pp.birth_date, 'YYYY-MM-DD') as birth_date,
      op.cuit,
      p.description,
      p.rating,
      p.activity,
      p.address,
      p.locality,
      p.province,
      p.postal_code,
      (
        select dl.drive_url from document_link dl
        where dl.resource_type = 'PARTY' and dl.resource_id = p.id
          and dl.drive_item_type = 'FOLDER' and dl.drive_url is not null
        order by (dl.link_level = 'HUMAN') desc, dl.created_at desc
        limit 1
      ) as drive_folder_url
    from resolution resolved
    join party p on p.id = resolved.id
    left join person_profile pp on pp.party_id = p.id
    left join organization_profile op on op.party_id = p.id
    where resolved.merged_into_party_id is null and p.status = 'ACTIVE'
  `
  const party = partyRows[0]
  if (party === undefined) return null
  const canonicalPartyId = party.party_id

  const [policies, organizationRows, contactRows] = await Promise.all([
    policiesForParty(sql, canonicalPartyId, asOf),
    sql<MembershipRow[]>`
      with recursive party_resolution (origin_id, resolved_id) as (
        select id, id from party
        union all
        select resolution.origin_id, current_party.merged_into_party_id
        from party_resolution resolution
        join party current_party on current_party.id = resolution.resolved_id
        where current_party.merged_into_party_id is not null
      ), canonical_party as (
        select resolution.origin_id, resolution.resolved_id as canonical_id
        from party_resolution resolution
        join party canonical on canonical.id = resolution.resolved_id
        where canonical.merged_into_party_id is null
      ), unique_memberships as (
        select distinct on (canonical_organization.canonical_id)
          organization.id as party_id,
          coalesce(op.trade_name, op.legal_name) as display_name,
          membership.kind,
          membership.role_or_position,
          membership.is_primary,
          membership.valid_from,
          membership.id
        from organization_membership membership
        join canonical_party canonical_person
          on canonical_person.origin_id = membership.person_party_id
        join canonical_party canonical_organization
          on canonical_organization.origin_id = membership.organization_party_id
        join party organization on organization.id = canonical_organization.canonical_id
        join organization_profile op on op.party_id = organization.id
        where canonical_person.canonical_id = ${canonicalPartyId}
          and membership.valid_from <= ${atInstant}::timestamptz
          and (membership.valid_to is null or membership.valid_to > ${atInstant}::timestamptz)
        order by canonical_organization.canonical_id, membership.valid_from desc, membership.id
      )
      select party_id, display_name, kind, role_or_position, is_primary
      from unique_memberships
      order by display_name, party_id
    `,
    sql<MembershipRow[]>`
      with recursive party_resolution (origin_id, resolved_id) as (
        select id, id from party
        union all
        select resolution.origin_id, current_party.merged_into_party_id
        from party_resolution resolution
        join party current_party on current_party.id = resolution.resolved_id
        where current_party.merged_into_party_id is not null
      ), canonical_party as (
        select resolution.origin_id, resolution.resolved_id as canonical_id
        from party_resolution resolution
        join party canonical on canonical.id = resolution.resolved_id
        where canonical.merged_into_party_id is null
      ), unique_memberships as (
        select distinct on (canonical_person.canonical_id)
          person.id as party_id,
          concat_ws(' ', pp.first_name, pp.last_name) as display_name,
          membership.kind,
          membership.role_or_position,
          membership.is_primary,
          membership.valid_from,
          membership.id
        from organization_membership membership
        join canonical_party canonical_organization
          on canonical_organization.origin_id = membership.organization_party_id
        join canonical_party canonical_person
          on canonical_person.origin_id = membership.person_party_id
        join party person on person.id = canonical_person.canonical_id
        join person_profile pp on pp.party_id = person.id
        where canonical_organization.canonical_id = ${canonicalPartyId}
          and membership.valid_from <= ${atInstant}::timestamptz
          and (membership.valid_to is null or membership.valid_to > ${atInstant}::timestamptz)
        order by canonical_person.canonical_id, membership.valid_from desc, membership.id
      )
      select party_id, display_name, kind, role_or_position, is_primary
      from unique_memberships
      order by display_name, party_id
    `,
  ])

  return {
    partyId: party.party_id,
    kind: party.kind,
    displayName: party.display_name,
    firstName: party.first_name,
    lastName: party.last_name,
    dni: formatDni(party.dni),
    cuil: formatCuit(party.cuil),
    birthDate: party.birth_date,
    cuit: formatCuit(party.cuit),
    driveFolderUrl: party.drive_folder_url,
    description: party.description,
    rating: party.rating,
    activity: party.activity,
    address: { address: party.address, locality: party.locality, province: party.province, postalCode: party.postal_code },
    policies,
    organizations: organizationRows.map(membershipFromRow),
    contacts: contactRows.map(membershipFromRow),
  }
}

export interface ClientSummary {
  readonly partyId: string
  readonly kind: 'PERSON' | 'ORGANIZATION'
  readonly displayName: string
  readonly dni: string | null
  readonly cuit: string | null
  readonly description: string | null
  readonly rating: string | null
  /** Pólizas vigentes hoy: versión Vigente que no llegó a su fin de vigencia. */
  readonly policies: number
  readonly contacts: number
}

export interface ClientList {
  readonly clients: readonly ClientSummary[]
  /** Cuántos coinciden en total; `clients` trae como mucho `limit`. */
  readonly total: number
}

interface ClientRow {
  readonly party_id: string
  readonly kind: 'PERSON' | 'ORGANIZATION'
  readonly display_name: string | null
  readonly dni: string | null
  readonly cuit: string | null
  readonly description: string | null
  readonly rating: string | null
  readonly policies: number
  readonly contacts: number
  readonly total: number
}

/**
 * La lista de clientes de un tipo, por nombre. Deja afuera las partes fusionadas, las
 * aseguradoras, los prospectos y los proveedores: están en `party`, pero no son clientes. El texto
 * filtra por nombre, CUIT o DNI; en los números ignora guiones y puntos.
 */
export const listClients = async (
  sql: QueryExecutor,
  kind: 'PERSON' | 'ORGANIZATION',
  text: string,
  limit: number,
  today: string = todayInMendoza(),
): Promise<ClientList> => {
  const needle = text.trim()
  const pattern = `%${needle.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  const digits = needle.replace(/\D/g, '')
  const digitPattern = digits === '' ? null : `%${digits}%`
  const rows = await sql<ClientRow[]>`
    with candidates as (
      select
        p.id as party_id,
        p.kind,
        coalesce(
          nullif(concat_ws(' ', pp.first_name, pp.last_name), ''),
          op.trade_name,
          op.legal_name
        ) as display_name,
        nullif(concat_ws(' ', pp.last_name, pp.first_name), '') as sort_name,
        op.legal_name,
        pp.dni,
        op.cuit,
        p.description,
        p.rating
      from party p
      left join person_profile pp on pp.party_id = p.id
      left join organization_profile op on op.party_id = p.id
      where p.kind = ${kind}
        and p.status = 'ACTIVE'
        and p.merged_into_party_id is null
        and not exists (select 1 from insurer i where i.organization_party_id = p.id)
        -- Un prospecto pendiente se lista en Prospectos (0025) y un proveedor, en Proveedores (0054).
        and not exists (
          select 1 from party_role r where r.party_id = p.id and r.role in ('PROSPECT', 'PROVEEDOR') and r.valid_to is null
        )
    ), matching as (
      select *
      from candidates c
      where ${needle} = ''
        or c.display_name ilike ${pattern}
        or c.sort_name ilike ${pattern}
        or c.legal_name ilike ${pattern}
        or (${digitPattern}::text is not null and (
          regexp_replace(coalesce(c.cuit, ''), '\\D', '', 'g') like ${digitPattern}
          or regexp_replace(coalesce(c.dni, ''), '\\D', '', 'g') like ${digitPattern}
        ))
    )
    select
      m.party_id,
      m.kind,
      m.display_name,
      m.dni,
      m.cuit,
      m.description,
      m.rating,
      (
        select count(distinct pv.policy_id) from policy_version pv
        where pv.holder_party_id = m.party_id
          and (pv.effective_to is null or pv.effective_to > ${today}::date)
          and pv.status = 'ACTIVE' and pv.term_end_date > ${today}::date
      )::int as policies,
      (
        select count(distinct om.person_party_id)
        from organization_membership om
        where om.organization_party_id = m.party_id and om.valid_to is null
      )::int as contacts,
      (count(*) over ())::int as total
    from matching m
    order by
      case m.rating when 'AAA' then 0 when 'AA' then 1 when 'A' then 2 else 3 end,
      lower(coalesce(m.sort_name, m.display_name, '')),
      m.party_id
    limit ${limit}
  `
  return {
    clients: rows.map((row) => ({
      partyId: row.party_id,
      kind: row.kind,
      displayName: row.display_name ?? 'sin nombre',
      dni: formatDni(row.dni),
      cuit: formatCuit(row.cuit),
      description: row.description,
      rating: row.rating,
      policies: row.policies,
      contacts: row.contacts,
    })),
    total: rows[0]?.total ?? 0,
  }
}
