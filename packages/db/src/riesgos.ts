// Modelo de datos de riesgos (0029_modelo_de_riesgos.sql): ubicaciones y sus condiciones,
// coberturas de póliza con su historia de endosos, relevamientos y conclusiones del agente.
// Corren con el Ejecutor que les dan: RLS decide qué se ve y `authz.usuario()` es quien
// actúa. `agent` es el agente que escribió la fila (`riesgos@1`), o null si fue una persona.

import type postgres from 'postgres'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export type FactStatus = 'DESCONOCIDO' | 'DECLARADO' | 'CONFIRMADO' | 'PROPUESTO'
export type FactSource = 'CLIENTE' | 'VISITA' | 'DOCUMENTO' | 'POLIZA' | 'AGENTE'
export type CoverageKind = 'COBERTURA' | 'SUBLIMITE' | 'CONDICION' | 'EXCLUSION'
export type FindingAspect = 'PROTECCION' | 'MANTENIMIENTO' | 'PRUEBA' | 'HALLAZGO'
export type FindingResult = 'CUMPLE' | 'PARCIAL' | 'NO_CUMPLE' | 'NO_EXISTE' | 'NO_VERIFICADO'
export type FindingPriority = 'CRITICA' | 'ALTA' | 'MEDIA' | 'BAJA'
export type ConclusionLevel = 1 | 2 | 3 | 4

interface Id {
  readonly id: string
}

const idDe = (filas: readonly Id[]): string => {
  const [fila] = filas
  if (fila === undefined) throw new Error('la inserción no devolvió fila')
  return fila.id
}

// ── Ubicaciones y condiciones ───────────────────────────────────────────────

export interface NewLocation {
  readonly partyId: string
  readonly name: string
  readonly address?: string | null
  readonly locality?: string | null
  readonly province?: string | null
  readonly agent?: string | null
}

export const createLocation = async (sql: QueryExecutor, l: NewLocation): Promise<string> =>
  idDe(
    await sql<Id[]>`
      insert into client_location (party_id, name, address, locality, province, created_by_user_id, agent)
      values (${l.partyId}, ${l.name}, ${l.address ?? null}, ${l.locality ?? null}, ${l.province ?? null},
              authz.usuario(), ${l.agent ?? null})
      returning id
    `,
  )

/** Para comparar nombres y domicilios: sin mayúsculas, tildes, puntuación ni espacios de más. */
const comparable = (t: string | null | undefined): string =>
  (t ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

export type LocationMatch =
  | { readonly kind: 'existing'; readonly location: Location }
  | { readonly kind: 'ambiguous'; readonly candidates: readonly Location[] }
  | { readonly kind: 'new' }

/**
 * Si la ubicación ya está entre las de la empresa. Es la misma sólo si coinciden nombre,
 * domicilio y localidad, y la provincia no se contradice. Con el mismo nombre o el mismo
 * domicilio y sin esa evidencia, es ambigua: la elige una persona.
 *
 * `distinct`: una persona ya dijo que es otra. Igual necesita domicilio y localidad, que son
 * lo que la distingue y lo que evita crearla dos veces en un reintento.
 */
export const matchLocation = (l: NewLocation, existing: readonly Location[], distinct: boolean): LocationMatch => {
  const [nombre, domicilio, localidad, provincia] = [l.name, l.address, l.locality, l.province].map(comparable) as [string, string, string, string]
  const mismoDomicilio = (e: Location): boolean => {
    const suya = comparable(e.province)
    return (
      domicilio !== '' && localidad !== '' && comparable(e.address) === domicilio && comparable(e.locality) === localidad &&
      (provincia === '' || suya === '' || provincia === suya)
    )
  }
  const candidatas = existing.filter((e) => comparable(e.name) === nombre || mismoDomicilio(e))
  const iguales = candidatas.filter((e) => comparable(e.name) === nombre && mismoDomicilio(e))
  const [igual] = iguales
  if (igual !== undefined && iguales.length === 1) return { kind: 'existing', location: igual }
  if (candidatas.length === 0) return { kind: 'new' }
  return distinct && iguales.length === 0 && domicilio !== '' && localidad !== '' ? { kind: 'new' } : { kind: 'ambiguous', candidates: candidatas }
}

export type LocationRegistration =
  | { readonly kind: 'created'; readonly id: string }
  | Exclude<LocationMatch, { readonly kind: 'new' }>
  /** Sólo con `dryRun`: se crearía. */
  | { readonly kind: 'new' }
  | { readonly kind: 'not_found' }

/** Registra la ubicación si no está. Bloquea la empresa: de dos pedidos a la vez, el segundo ve lo que creó el primero. */
export const registerLocation = async (
  sql: QueryExecutor,
  l: NewLocation,
  { distinct = false, dryRun = false }: { readonly distinct?: boolean; readonly dryRun?: boolean } = {},
): Promise<LocationRegistration> => {
  if (!(await canReadRisks(sql, l.partyId))) return { kind: 'not_found' }
  if (!dryRun) await sql`select 1 from party where id = ${l.partyId} for no key update`
  const match = matchLocation(l, await listLocations(sql, l.partyId), distinct)
  return match.kind !== 'new' || dryRun ? match : { kind: 'created', id: await createLocation(sql, l) }
}

export interface NewFact {
  readonly partyId: string
  /** null: vale para toda la empresa. */
  readonly locationId: string | null
  readonly attribute: string
  readonly value: string | null
  readonly status: FactStatus
  readonly source: FactSource
  readonly sourceReference?: string | null
  readonly observedOn?: string | null
  readonly agent?: string | null
}

/** Registra una condición. No pisa la anterior: la vigente es la última. */
export const recordFact = async (sql: QueryExecutor, f: NewFact): Promise<string> =>
  idDe(
    await sql<Id[]>`
      insert into location_fact (party_id, location_id, attribute, value, status, source, source_reference,
                                 observed_on, created_by_user_id, agent)
      values (${f.partyId}, ${f.locationId}, ${f.attribute}, ${f.value}, ${f.status}, ${f.source},
              ${f.sourceReference ?? null}, ${f.observedOn ?? null}, authz.usuario(), ${f.agent ?? null})
      returning id
    `,
  )

export interface CurrentFact {
  readonly id: string
  readonly locationId: string | null
  readonly locationName: string | null
  readonly attribute: string
  readonly value: string | null
  readonly status: FactStatus
  readonly source: FactSource
  readonly sourceReference: string | null
  readonly observedOn: string | null
}

export const listCurrentFacts = async (sql: QueryExecutor, partyId: string): Promise<readonly CurrentFact[]> =>
  sql<CurrentFact[]>`
    select f.id, f.location_id as "locationId", l.name as "locationName", f.attribute, f.value, f.status,
           f.source, f.source_reference as "sourceReference", f.observed_on::text as "observedOn"
    from location_fact_current f
    left join client_location l on l.id = f.location_id
    where f.party_id = ${partyId}
    order by l.name nulls first, f.attribute
  `

export interface PortfolioMatch {
  readonly partyId: string
  readonly partyName: string | null
  /** Las ubicaciones que activaron el filtro; null si la condición es de toda la empresa. */
  readonly locations: readonly { readonly id: string | null; readonly name: string | null; readonly status: FactStatus }[]
}

/**
 * Las empresas de la cartera con una condición vigente: una fila por empresa, con las
 * ubicaciones que la activaron. Por defecto cuenta declaradas y confirmadas; lo propuesto
 * por el agente y lo desconocido no activan.
 */
export const portfolioWithCondition = async (
  sql: QueryExecutor,
  filtro: { readonly attribute: string; readonly value: string; readonly statuses?: readonly FactStatus[] },
): Promise<readonly PortfolioMatch[]> => {
  const estados = filtro.statuses ?? ['DECLARADO', 'CONFIRMADO']
  return sql<PortfolioMatch[]>`
    select f.party_id as "partyId", p.display_name_cache as "partyName",
           json_agg(json_build_object('id', f.location_id, 'name', l.name, 'status', f.status)
                    order by l.name nulls first) as locations
    from location_fact_current f
    join party p on p.id = f.party_id
    left join client_location l on l.id = f.location_id
    where f.attribute = ${filtro.attribute} and f.value = ${filtro.value} and f.status = any(${estados as string[]})
    group by f.party_id, p.display_name_cache
    order by p.display_name_cache, f.party_id
  `
}

// ── Coberturas ──────────────────────────────────────────────────────────────

export interface NewCoverage {
  readonly policyId: string
  /** null: la póliza base. */
  readonly endorsementId: string | null
  readonly kind: CoverageKind
  readonly coverage: string
  readonly locationId?: string | null
  readonly asset?: string | null
  readonly limitAmount?: number | null
  readonly currency?: string | null
  readonly limitBasis?: string | null
  readonly deductible?: string | null
  readonly detail?: string | null
  readonly effectiveFrom: string
  /** La cobertura que este endoso modifica. */
  readonly replacesId?: string | null
  readonly sourceDocument: string
  /** Página, cláusula o anexo. */
  readonly sourceLocation: string
  /** El ítem de ese contrato, que puede cambiar en la renovación. */
  readonly itemNumber?: string | null
  /** Una baja contractual: termina a la que reemplaza, desde `effectiveFrom`. */
  readonly isRemoval?: boolean
  /** Distingue coberturas iguales que el contrato repite. Por omisión, 1. */
  readonly occurrence?: number
  readonly agent?: string | null
  readonly executionId?: string | null
}

export const recordCoverage = async (sql: QueryExecutor, c: NewCoverage): Promise<string> =>
  idDe(
    await sql<Id[]>`
      insert into policy_coverage (policy_id, endorsement_id, kind, coverage, location_id, asset, limit_amount,
                                   currency, limit_basis, deductible, detail, effective_from, replaces_id,
                                   source_document, source_location, item_number, occurrence, created_by_user_id, agent, execution_id,
                                   is_removal)
      values (${c.policyId}, ${c.endorsementId}, ${c.kind}, ${c.coverage}, ${c.locationId ?? null}, ${c.asset ?? null},
              ${c.limitAmount ?? null}, ${c.currency ?? null}, ${c.limitBasis ?? null}, ${c.deductible ?? null},
              ${c.detail ?? null}, ${c.effectiveFrom}, ${c.replacesId ?? null}, ${c.sourceDocument},
              ${c.sourceLocation}, ${c.itemNumber ?? null}, ${c.occurrence ?? 1}, authz.usuario(), ${c.agent ?? null},
              ${c.executionId ?? null}, ${c.isRemoval ?? false})
      returning id
    `,
  )

/** Anula una fila cargada por error: deja de contar en todas las fechas. `false` si no está o ya no se puede. */
export const voidCoverage = async (
  sql: QueryExecutor,
  v: { readonly coverageId: string; readonly reason: string; readonly agent: string | null; readonly executionId: string | null },
): Promise<boolean> => {
  const filas = await sql<Id[]>`
    update policy_coverage set voided_at = clock_timestamp(), voided_by_user_id = authz.usuario(), void_reason = ${v.reason},
      void_agent = ${v.agent}, void_execution_id = ${v.executionId}
    where id = ${v.coverageId} and voided_at is null and confirmed_at is null
    returning id
  `
  return filas.length === 1
}

export const confirmCoverage = async (sql: QueryExecutor, coverageId: string): Promise<boolean> => {
  const filas = await sql<Id[]>`
    update policy_coverage set confirmed_by_user_id = authz.usuario(), confirmed_at = now()
    where id = ${coverageId} and confirmed_by_user_id is null
    returning id
  `
  return filas.length === 1
}

export interface Coverage {
  readonly id: string
  readonly endorsementId: string | null
  readonly endorsementNumber: string | null
  readonly kind: CoverageKind
  readonly coverage: string
  readonly locationId: string | null
  readonly asset: string | null
  readonly limitAmount: string | null
  readonly currency: string | null
  readonly limitBasis: string | null
  readonly deductible: string | null
  readonly detail: string | null
  readonly effectiveFrom: string
  readonly replacesId: string | null
  readonly sourceDocument: string
  readonly sourceLocation: string
  readonly confirmed: boolean
}

/** Lo que rige en la póliza en una fecha, con la cita de cada valor. */
export const coveragesAt = async (sql: QueryExecutor, policyId: string, date: string): Promise<readonly Coverage[]> =>
  sql<Coverage[]>`
    select c.id, c.endorsement_id as "endorsementId", e.number as "endorsementNumber", c.kind, c.coverage,
           c.location_id as "locationId", c.asset, c.limit_amount::text as "limitAmount", c.currency,
           c.limit_basis as "limitBasis", c.deductible, c.detail, c.effective_from::text as "effectiveFrom",
           c.replaces_id as "replacesId", c.source_document as "sourceDocument",
           c.source_location as "sourceLocation", c.confirmed_at is not null as confirmed
    from coberturas_a_fecha(${policyId}, ${date}) c
    left join endorsement e on e.id = c.endorsement_id
  `

/** La cadena de valores de una cobertura, del más nuevo al original. */
export const coverageHistory = async (sql: QueryExecutor, coverageId: string): Promise<readonly Coverage[]> =>
  sql<Coverage[]>`
    with recursive cadena as (
      select c.*, 0 as paso from policy_coverage c where c.id = ${coverageId}
      union all
      select c.*, cadena.paso + 1 from policy_coverage c join cadena on c.id = cadena.replaces_id
    )
    select c.id, c.endorsement_id as "endorsementId", e.number as "endorsementNumber", c.kind, c.coverage,
           c.location_id as "locationId", c.asset, c.limit_amount::text as "limitAmount", c.currency,
           c.limit_basis as "limitBasis", c.deductible, c.detail, c.effective_from::text as "effectiveFrom",
           c.replaces_id as "replacesId", c.source_document as "sourceDocument",
           c.source_location as "sourceLocation", c.confirmed_at is not null as confirmed
    from cadena c
    left join endorsement e on e.id = c.endorsement_id
    order by c.paso
  `

/** Una cobertura con quién la cargó y el nombre de su ubicación. */
export interface LoadedCoverage extends Coverage {
  readonly locationName: string | null
  readonly itemNumber: string | null
  readonly occurrence: number
  readonly agent: string | null
  readonly executionId: string | null
  /** El integrante del equipo con cuya cuenta se cargó. */
  readonly loadedBy: string | null
  readonly loadedAt: Date
  readonly isRemoval: boolean
  /** Si se cargó por error: cuándo se registró la corrección, quién y por qué. No rigió en ninguna fecha. */
  readonly voidedAt: Date | null
  readonly voidedBy: string | null
  readonly voidReason: string | null
}

export interface CoverageReading {
  readonly policyId: string
  readonly policyNumber: string
  readonly holderPartyId: string
  readonly holderName: string | null
  readonly termStartDate: string
  readonly termEndDate: string
  /** Las filas de la póliza, también las reemplazadas, las bajas y las que todavía no rigen. Sin las anuladas. */
  readonly total: number
  readonly voided: number
  readonly inForce: readonly LoadedCoverage[]
  /** Todas las filas, por fecha de efecto y de carga; `null` si no se pidieron. */
  readonly history: readonly LoadedCoverage[] | null
}

/** Las coberturas de una póliza, o `null` si no existe o quien mira no puede leerlas: una lista vacía es que no hay. */
export const readCoverages = async (
  sql: QueryExecutor,
  policyId: string,
  date: string,
  withHistory: boolean,
): Promise<CoverageReading | null> => {
  const [poliza] = await sql<Omit<CoverageReading, 'inForce' | 'history'>[]>`
    select p.id as "policyId", p.policy_number as "policyNumber", v.holder_party_id as "holderPartyId",
      t.display_name_cache as "holderName", v.term_start_date::text as "termStartDate", v.term_end_date::text as "termEndDate",
      (select count(*)::int from policy_coverage c where c.policy_id = p.id and c.voided_at is null) as total,
      (select count(*)::int from policy_coverage c where c.policy_id = p.id and c.voided_at is not null) as voided
    from policy p
    join policy_version v on v.policy_id = p.id
    left join party t on t.id = v.holder_party_id
    where p.id = ${policyId} and authz.es_admin() and authz.ve_poliza(p.id)
    order by (v.effective_to is null) desc, v.version_number desc
    limit 1`
  if (poliza === undefined) return null
  const leer = (filas: postgres.PendingQuery<postgres.Row[]>) => sql<LoadedCoverage[]>`
    select c.id, c.endorsement_id as "endorsementId", e.number as "endorsementNumber", c.kind, c.coverage,
           c.location_id as "locationId", l.name as "locationName", c.asset, c.limit_amount::text as "limitAmount", c.currency,
           c.limit_basis as "limitBasis", c.deductible, c.detail, c.effective_from::text as "effectiveFrom",
           c.replaces_id as "replacesId", c.source_document as "sourceDocument",
           c.source_location as "sourceLocation", c.confirmed_at is not null as confirmed,
           c.item_number as "itemNumber", c.occurrence, c.execution_id as "executionId",
           c.agent, authz.nombre_integrante(c.created_by_user_id) as "loadedBy", c.created_at as "loadedAt",
           c.is_removal as "isRemoval", c.voided_at as "voidedAt", authz.nombre_integrante(c.voided_by_user_id) as "voidedBy",
           c.void_reason as "voidReason"
    from ${filas} c
    left join endorsement e on e.id = c.endorsement_id
    left join client_location l on l.id = c.location_id
    order by c.effective_from, c.created_at, c.id`
  return {
    ...poliza,
    inForce: await leer(sql`coberturas_a_fecha(${policyId}, ${date})`),
    history: withHistory ? await leer(sql`(select * from policy_coverage where policy_id = ${policyId})`) : null,
  }
}

/** Si quien mira puede leer los riesgos de ese cliente. */
export const canReadRisks = async (sql: QueryExecutor, partyId: string): Promise<boolean> => {
  const filas = await sql`select 1 from party where id = ${partyId} and authz.es_admin() and authz.ve_cliente(id)`
  return filas.length === 1
}

// ── Relevamientos ───────────────────────────────────────────────────────────

export interface NewFinding {
  readonly area?: string | null
  readonly topic: string
  readonly aspect: FindingAspect
  readonly result: FindingResult
  readonly priority?: FindingPriority | null
  readonly description: string
  readonly recommendation?: string | null
  readonly sourceLocation?: string | null
}

export interface NewSurvey {
  readonly partyId: string
  readonly locationId: string | null
  readonly visitedOn: string
  readonly performedBy: string
  readonly sourceDocument?: string | null
  readonly summary?: string | null
  readonly findings: readonly NewFinding[]
  readonly agent?: string | null
}

/** Guarda un relevamiento con sus hallazgos. Devuelve el id del relevamiento. */
export const recordSurvey = async (sql: QueryExecutor, s: NewSurvey): Promise<string> => {
  const id = idDe(
    await sql<Id[]>`
      insert into survey (party_id, location_id, visited_on, performed_by, source_document, summary,
                          created_by_user_id, agent)
      values (${s.partyId}, ${s.locationId}, ${s.visitedOn}, ${s.performedBy}, ${s.sourceDocument ?? null},
              ${s.summary ?? null}, authz.usuario(), ${s.agent ?? null})
      returning id
    `,
  )
  for (const h of s.findings) {
    await sql`
      insert into survey_finding (survey_id, area, topic, aspect, result, priority, description, recommendation,
                                  source_location, created_by_user_id, agent)
      values (${id}, ${h.area ?? null}, ${h.topic}, ${h.aspect}, ${h.result}, ${h.priority ?? null},
              ${h.description}, ${h.recommendation ?? null}, ${h.sourceLocation ?? null}, authz.usuario(),
              ${s.agent ?? null})
    `
  }
  return id
}

export interface FindingTally {
  readonly result: FindingResult
  /** Empresas distintas con ese resultado en su último relevamiento del tema. */
  readonly companies: number
}

/**
 * Cifra de cartera de un tema y aspecto (por ejemplo, bomba de incendio · prueba): cuántas
 * empresas tienen cada resultado, mirando el relevamiento más reciente de cada una.
 */
export const tallyFindings = async (
  sql: QueryExecutor,
  filtro: { readonly topic: string; readonly aspect: FindingAspect },
): Promise<readonly FindingTally[]> =>
  sql<FindingTally[]>`
    with ultimo as (
      select distinct on (s.party_id) s.party_id, h.result
      from survey_finding h
      join survey s on s.id = h.survey_id
      where h.topic = ${filtro.topic} and h.aspect = ${filtro.aspect}
      order by s.party_id, s.visited_on desc, h.created_at desc
    )
    select result, count(*)::int as companies from ultimo group by result order by result
  `

// ── Conclusiones ────────────────────────────────────────────────────────────

export type NewEvidence =
  | { readonly locationFactId: string }
  | { readonly policyCoverageId: string }
  | { readonly surveyFindingId: string }
  | { readonly document: string; readonly documentLocation: string }

export interface NewConclusion {
  readonly partyId: string
  readonly locationId?: string | null
  readonly level: ConclusionLevel
  readonly statement: string
  /** ID de la nota del cerebro de riesgos (CLI-001, F-LEA-WEB-12…). */
  readonly noteId: string
  readonly noteVersion?: string | null
  readonly policyId?: string | null
  readonly endorsementId?: string | null
  /** Si falta, la conclusión queda pendiente y dice qué documento hace falta. */
  readonly missingDocument?: string | null
  readonly evidence: readonly NewEvidence[]
  readonly agent?: string | null
}

export const recordConclusion = async (sql: QueryExecutor, c: NewConclusion): Promise<string> => {
  const faltante = c.missingDocument ?? null
  const id = idDe(
    await sql<Id[]>`
      insert into risk_conclusion (party_id, location_id, level, statement, note_id, note_version, policy_id,
                                   endorsement_id, status, missing_document, created_by_user_id, agent)
      values (${c.partyId}, ${c.locationId ?? null}, ${c.level}, ${c.statement}, ${c.noteId}, ${c.noteVersion ?? null},
              ${c.policyId ?? null}, ${c.endorsementId ?? null}, ${faltante === null ? 'RESPALDADA' : 'PENDIENTE'},
              ${faltante}, authz.usuario(), ${c.agent ?? null})
      returning id
    `,
  )
  for (const e of c.evidence) {
    await sql`
      insert into risk_conclusion_evidence (conclusion_id, location_fact_id, policy_coverage_id, survey_finding_id,
                                            document, document_location)
      values (${id}, ${'locationFactId' in e ? e.locationFactId : null},
              ${'policyCoverageId' in e ? e.policyCoverageId : null},
              ${'surveyFindingId' in e ? e.surveyFindingId : null},
              ${'document' in e ? e.document : null}, ${'document' in e ? e.documentLocation : null})
    `
  }
  return id
}

export const reviewConclusion = async (
  sql: QueryExecutor,
  conclusionId: string,
  review: 'ACEPTADA' | 'RECHAZADA',
  comment: string | null,
): Promise<boolean> => {
  const filas = await sql<Id[]>`
    update risk_conclusion
    set review = ${review}, review_comment = ${comment}, reviewed_by_user_id = authz.usuario(), reviewed_at = now()
    where id = ${conclusionId} and review is null
    returning id
  `
  return filas.length === 1
}

export interface Conclusion {
  readonly id: string
  readonly locationId: string | null
  readonly level: ConclusionLevel
  readonly statement: string
  readonly noteId: string
  readonly noteVersion: string | null
  readonly policyId: string | null
  readonly endorsementId: string | null
  readonly status: 'PENDIENTE' | 'RESPALDADA'
  readonly missingDocument: string | null
  readonly agent: string | null
  readonly review: 'ACEPTADA' | 'RECHAZADA' | null
  readonly evidenceCount: number
  readonly createdAt: string
}

/** Las conclusiones de una empresa; `toReview` deja sólo las que nadie revisó. */
export const listConclusions = async (
  sql: QueryExecutor,
  partyId: string,
  opciones: { readonly toReview?: boolean } = {},
): Promise<readonly Conclusion[]> =>
  sql<Conclusion[]>`
    select c.id, c.location_id as "locationId", c.level, c.statement, c.note_id as "noteId",
           c.note_version as "noteVersion", c.policy_id as "policyId", c.endorsement_id as "endorsementId",
           c.status, c.missing_document as "missingDocument", c.agent, c.review,
           (select count(*)::int from risk_conclusion_evidence e where e.conclusion_id = c.id) as "evidenceCount",
           c.created_at::text as "createdAt"
    from risk_conclusion c
    where c.party_id = ${partyId} and (${opciones.toReview !== true} or c.review is null)
    order by c.created_at
  `

// ── Lo que muestra la ficha ─────────────────────────────────────────────────

export interface Location {
  readonly id: string
  readonly name: string
  readonly address: string | null
  readonly locality: string | null
  readonly province: string | null
}

export const listLocations = async (sql: QueryExecutor, partyId: string): Promise<readonly Location[]> =>
  sql<Location[]>`
    select id, name, address, locality, province from client_location where party_id = ${partyId} order by name, id
  `

export interface Finding {
  readonly id: string
  readonly area: string | null
  readonly topic: string
  readonly aspect: FindingAspect
  readonly result: FindingResult
  readonly priority: FindingPriority | null
  readonly description: string
  readonly recommendation: string | null
  readonly sourceLocation: string | null
}

export interface Survey {
  readonly id: string
  readonly locationName: string | null
  readonly visitedOn: string
  readonly performedBy: string
  readonly sourceDocument: string | null
  readonly summary: string | null
  readonly findings: readonly Finding[]
}

/** Los relevamientos de una empresa, del más reciente al más viejo, con sus hallazgos. */
export const listSurveys = async (sql: QueryExecutor, partyId: string): Promise<readonly Survey[]> =>
  sql<Survey[]>`
    select s.id, l.name as "locationName", s.visited_on::text as "visitedOn", s.performed_by as "performedBy",
           s.source_document as "sourceDocument", s.summary,
           coalesce((
             select json_agg(json_build_object(
                      'id', h.id, 'area', h.area, 'topic', h.topic, 'aspect', h.aspect, 'result', h.result,
                      'priority', h.priority, 'description', h.description, 'recommendation', h.recommendation,
                      'sourceLocation', h.source_location)
                    order by array_position(array['CRITICA','ALTA','MEDIA','BAJA'], h.priority) nulls last, h.created_at, h.id)
             from survey_finding h where h.survey_id = s.id
           ), '[]'::json) as findings
    from survey s
    left join client_location l on l.id = s.location_id
    where s.party_id = ${partyId}
    order by s.visited_on desc, s.created_at desc
  `
