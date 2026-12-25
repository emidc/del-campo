// Siniestros como sección propia (0053_siniestros.sql). Un siniestro es una gestión de tipo
// SINIESTRO (etapas, requisitos, interlocutores e historia en `service-case.ts` y
// `claim-contact.ts`) más su fila de `claim`: compañía, número de siniestro, evento, relato y
// montos. Corren con el Ejecutor que les dan: desde la app, la transacción restringida de
// `conDatos`, donde RLS decide qué siniestros ve y escribe la persona.

import type postgres from 'postgres'

import { classifyDriveUrl } from './zoho-links/drive-url.ts'
import type { ClaimStage, ServiceCaseDetail, ServiceCaseStatus } from './service-case.ts'
import { changeServiceCaseStatus, createServiceCase, getServiceCase, moveClaimStage } from './service-case.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

/** Tipos de evento, los mismos que usaba el módulo Siniestros de Zoho. */
export const CLAIM_EVENT_TYPES = [
  'CHOQUE',
  'CRISTALES',
  'ROBO',
  'GRANIZO',
  'INCENDIO',
  'RESPONSABILIDAD_CIVIL',
  'ACCIDENTES_PERSONALES',
  'MUERTE',
  'TODO_RIESGO_OPERATIVO',
  'CERRADURAS',
  'OTROS',
] as const
export type ClaimEventType = (typeof CLAIM_EVENT_TYPES)[number]

export const CLAIM_EVENT_TYPE_LABELS: Readonly<Record<ClaimEventType, string>> = {
  CHOQUE: 'Choque',
  CRISTALES: 'Cristales',
  ROBO: 'Robo',
  GRANIZO: 'Granizo',
  INCENDIO: 'Incendio',
  RESPONSABILIDAD_CIVIL: 'Responsabilidad civil',
  ACCIDENTES_PERSONALES: 'Accidentes personales',
  MUERTE: 'Muerte',
  TODO_RIESGO_OPERATIVO: 'Todo riesgo operativo',
  CERRADURAS: 'Cerraduras',
  OTROS: 'Otros',
}

export const isClaimEventType = (valor: unknown): valor is ClaimEventType =>
  typeof valor === 'string' && (CLAIM_EVENT_TYPES as readonly string[]).includes(valor)

export type ClaimCurrency = 'ARS' | 'USD'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** El requisito de fábrica que marca la documentación completa: desde ahí corren los 30 días de la compañía. */
export const DOCUMENTATION_DELIVERED_REQUIREMENT = 'Documentación completa entregada a la compañía o al liquidador'
/** El requisito de fábrica que marca que la compañía se pronunció: ahí deja de correr el plazo. */
export const INSURER_RESPONSE_REQUIREMENT = 'Liquidación o rechazo de la compañía'

/** El juicio o la mediación de un siniestro (0066). */
export interface ClaimLitigation {
  /** Desde cuándo, `AAAA-MM-DD`. */
  readonly since: string
  /** El estudio o abogado que lo lleva. */
  readonly lawyer: string | null
  readonly fileNumber: string | null
  /** La próxima audiencia o vencimiento, `AAAA-MM-DD`. */
  readonly nextDate: string | null
}

export interface ClaimSummary {
  readonly id: string
  readonly title: string
  readonly status: ServiceCaseStatus
  readonly stage: ClaimStage
  readonly partyId: string
  readonly partyName: string | null
  readonly policyId: string | null
  /** El de la póliza en Broker OS o, si no está, el que vino de Zoho. */
  readonly policyNumber: string | null
  readonly insurerId: string | null
  readonly insurerName: string | null
  readonly claimNumber: string | null
  readonly eventType: ClaimEventType | null
  readonly occurredOn: string | null
  /** La fecha del hecho o, si no se cargó, la de la denuncia, en hora argentina: `AAAA-MM-DD`. */
  readonly claimDate: string
  readonly assignedUserId: string | null
  readonly assignedEmail: string | null
  readonly assignedToMe: boolean
  /** Requisitos de la etapa actual: cumplidos (o «No aplica») sobre el total. */
  readonly stageDone: number
  readonly stageTotal: number
  /** El primer requisito pendiente de la etapa actual. */
  readonly firstPending: string | null
  /** Está en juicio o mediación; `null` si no. */
  readonly litigation: ClaimLitigation | null
  /**
   * Sólo en Inspección y Liquidación, abierto y sin juicio: el día (`AAAA-MM-DD`, hora argentina) en que se
   * entregó la documentación completa. Desde ahí corren los 30 días de la compañía.
   */
  readonly documentationCompleteAt: string | null
  /** En Inspección o Liquidación, la compañía ya liquidó o rechazó: el plazo dejó de correr. */
  readonly insurerResponded: boolean
  /** El último movimiento (un cambio, una nota, un requisito o un contacto), en hora argentina. */
  readonly lastActivityAt: string
  readonly createdAt: string
  readonly closedAt: string | null
  readonly outcome: string | null
  readonly settledAmount: string | null
  readonly currency: ClaimCurrency
  /** Vino del módulo Siniestros de Zoho. */
  readonly imported: boolean
}

export interface ClaimDetail extends ClaimSummary {
  /** El primer nombre del cliente si es una persona; `null` si es una empresa. */
  readonly partyFirstName: string | null
  readonly occurredTime: string | null
  readonly location: string | null
  /** El «Riesgo» de la póliza, como en Zoho. */
  readonly risk: string | null
  /** Descripción del siniestro. */
  readonly narrative: string | null
  /** El relato con las palabras del asegurado. */
  readonly insuredStatement: string | null
  readonly cause: string | null
  readonly estimatedAmount: string | null
  readonly driveFolderUrl: string | null
  /** Cuándo se importó de Zoho; `null` si nació en Broker OS. */
  readonly importedAt: string | null
  readonly case: ServiceCaseDetail
}

export type ClaimScope = 'ABIERTOS' | 'CERRADOS' | 'TODOS'

export interface ClaimFilter {
  /** Por defecto, los abiertos. */
  readonly scope?: ClaimScope
  readonly partyId?: string
  readonly policyId?: string
  readonly onlyMine?: boolean
  /** Un integrante, o `SIN_RESPONSABLE`. */
  readonly assignedUserId?: string
  /** Cliente, número de siniestro o número de póliza. */
  readonly text?: string
  /** Año del evento (o de la denuncia, si no hay fecha del evento). */
  readonly year?: number
  readonly limit?: number
  readonly offset?: number
}

export interface ClaimPage {
  readonly claims: readonly ClaimSummary[]
  readonly total: number
}

interface SummaryRow {
  readonly id: string
  readonly title: string
  readonly status: ServiceCaseStatus
  readonly stage: ClaimStage
  readonly party_id: string
  readonly party_name: string | null
  readonly party_first_name: string | null
  readonly policy_id: string | null
  readonly policy_number: string | null
  readonly insurer_id: string | null
  readonly insurer_name: string | null
  readonly claim_number: string | null
  readonly event_type: ClaimEventType | null
  readonly occurred_on: string | null
  readonly claim_date: string
  readonly occurred_time: string | null
  readonly location: string | null
  readonly risk: string | null
  readonly narrative: string | null
  readonly insured_statement: string | null
  readonly drive_folder_url: string | null
  readonly cause: string | null
  readonly estimated_amount: string | null
  readonly settled_amount: string | null
  readonly currency: ClaimCurrency
  readonly assigned_user_id: string | null
  readonly assigned_email: string | null
  readonly assigned_to_me: boolean
  readonly stage_done: number
  readonly stage_total: number
  readonly first_pending: string | null
  readonly litigation_since: string | null
  readonly litigation_lawyer: string | null
  readonly litigation_file_number: string | null
  readonly litigation_next_date: string | null
  readonly documentation_complete_at: string | null
  readonly insurer_responded: boolean
  readonly last_activity_at: string
  readonly created_at: string
  readonly closed_at: string | null
  readonly outcome: string | null
  readonly imported_at: string | null
  readonly total: number
}

const resumen = (r: SummaryRow): ClaimSummary => ({
  id: r.id,
  title: r.title,
  status: r.status,
  stage: r.stage,
  partyId: r.party_id,
  partyName: r.party_name,
  policyId: r.policy_id,
  policyNumber: r.policy_number,
  insurerId: r.insurer_id,
  insurerName: r.insurer_name,
  claimNumber: r.claim_number,
  eventType: r.event_type,
  occurredOn: r.occurred_on,
  claimDate: r.claim_date,
  assignedUserId: r.assigned_user_id,
  assignedEmail: r.assigned_email,
  assignedToMe: r.assigned_to_me,
  stageDone: r.stage_done,
  stageTotal: r.stage_total,
  firstPending: r.first_pending,
  litigation:
    r.litigation_since === null
      ? null
      : { since: r.litigation_since, lawyer: r.litigation_lawyer, fileNumber: r.litigation_file_number, nextDate: r.litigation_next_date },
  documentationCompleteAt: r.documentation_complete_at,
  insurerResponded: r.insurer_responded,
  lastActivityAt: r.last_activity_at,
  createdAt: r.created_at,
  closedAt: r.closed_at,
  outcome: r.outcome,
  settledAmount: r.settled_amount,
  currency: r.currency,
  imported: r.imported_at !== null,
})

const seleccion = (sql: QueryExecutor) => sql`
  select
    c.id, c.title, c.status, c.claim_stage as stage, c.party_id,
    coalesce(
      nullif(concat_ws(' ', pp.first_name, pp.last_name), ''),
      op.trade_name,
      op.legal_name,
      pa.display_name_cache
    ) as party_name,
    nullif(split_part(trim(pp.first_name), ' ', 1), '') as party_first_name,
    c.policy_id,
    coalesce(p.policy_number, policy_number_canonical(i.canonical_name, cl.policy_reference)) as policy_number,
    cl.insurer_id, i.canonical_name as insurer_name,
    cl.insurer_claim_number as claim_number, cl.event_type,
    to_char(cl.occurred_on, 'YYYY-MM-DD') as occurred_on,
    to_char(coalesce(cl.occurred_on, (c.created_at at time zone 'America/Argentina/Buenos_Aires')::date), 'YYYY-MM-DD') as claim_date,
    to_char(cl.occurred_time, 'HH24:MI') as occurred_time,
    cl.location, cl.risk, cl.narrative, cl.insured_statement, cl.drive_folder_url, cl.cause,
    cl.estimated_amount::text as estimated_amount, cl.settled_amount::text as settled_amount,
    coalesce(cl.currency, 'ARS') as currency,
    c.assigned_user_id,
    authz.correo_integrante(c.assigned_user_id) as assigned_email,
    coalesce(c.assigned_user_id = authz.usuario(), false) as assigned_to_me,
    coalesce(etapa.done, 0) as stage_done,
    coalesce(etapa.total, 0) as stage_total,
    etapa.first_pending,
    to_char(cl.litigation_since, 'YYYY-MM-DD') as litigation_since,
    cl.litigation_lawyer, cl.litigation_file_number,
    to_char(cl.litigation_next_date, 'YYYY-MM-DD') as litigation_next_date,
    case when c.claim_stage in ('INSPECCION', 'LIQUIDACION') and c.status <> 'CERRADA' and cl.litigation_since is null then
      to_char(coalesce(
        (select r.done_at from service_case_requirement r
          where r.service_case_id = c.id and r.stage = 'DOCUMENTACION' and not r.not_applicable
            and r.name = ${DOCUMENTATION_DELIVERED_REQUIREMENT}
          order by r.done_at desc nulls last limit 1),
        (select max(e.created_at) from service_case_event e
          where e.service_case_id = c.id and e.kind = 'ETAPA' and e.body like 'Documentación →%')
      ) at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD')
    end as documentation_complete_at,
    c.claim_stage in ('INSPECCION', 'LIQUIDACION') and exists (
      select 1 from service_case_requirement r
      where r.service_case_id = c.id and r.name = ${INSURER_RESPONSE_REQUIREMENT} and r.done_at is not null
    ) as insurer_responded,
    to_char(greatest(c.updated_at, cl.updated_at, ultimo.en) at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD HH24:MI:SS') as last_activity_at,
    c.created_at::text as created_at,
    c.closed_at::text as closed_at,
    c.outcome,
    case when cl.source_system is not null then cl.created_at::text end as imported_at
  from service_case c
  left join claim cl on cl.service_case_id = c.id
  left join insurer i on i.id = cl.insurer_id
  left join party pa on pa.id = c.party_id
  left join person_profile pp on pp.party_id = c.party_id
  left join organization_profile op on op.party_id = c.party_id
  left join policy p on p.id = c.policy_id
  left join lateral (
    select count(*) filter (where r.done_at is not null)::int as done,
      count(*)::int as total,
      (array_agg(r.name order by r.position, r.created_at) filter (where r.done_at is null))[1] as first_pending
    from service_case_requirement r
    where r.service_case_id = c.id and r.stage = c.claim_stage
  ) etapa on true
  left join lateral (
    select max(e.created_at) as en from service_case_event e where e.service_case_id = c.id
  ) ultimo on true
`

/** Siniestros que la persona ve: abiertos (por defecto), cerrados o todos, con búsqueda y página. */
export const listClaims = async (sql: QueryExecutor, filter: ClaimFilter = {}): Promise<ClaimPage> => {
  for (const id of [filter.partyId, filter.policyId]) if (id !== undefined && !UUID.test(id)) return { claims: [], total: 0 }
  const sinResponsable = filter.assignedUserId === 'SIN_RESPONSABLE'
  const responsable = filter.assignedUserId !== undefined && !sinResponsable ? filter.assignedUserId : null
  if (responsable !== null && !UUID.test(responsable)) return { claims: [], total: 0 }
  const scope = filter.scope ?? 'ABIERTOS'
  const texto = (filter.text ?? '').trim().slice(0, 100)
  const patron = texto === '' ? null : `%${texto.replace(/[\\%_]/g, (m) => `\\${m}`)}%`
  const limit = Math.min(Math.max(filter.limit ?? 500, 1), 500)
  const offset = Math.max(filter.offset ?? 0, 0)
  const rows = await sql<SummaryRow[]>`
    select *, count(*) over ()::int as total from (${seleccion(sql)}
      where c.kind = 'SINIESTRO'
        and (${scope === 'TODOS'} or (c.status = 'CERRADA') = ${scope === 'CERRADOS'})
        and (${filter.partyId ?? null}::uuid is null or c.party_id = ${filter.partyId ?? null}::uuid)
        and (${filter.policyId ?? null}::uuid is null or c.policy_id = ${filter.policyId ?? null}::uuid)
        and (${filter.onlyMine !== true} or c.assigned_user_id = authz.usuario())
        and (${!sinResponsable} or c.assigned_user_id is null)
        and (${responsable}::uuid is null or c.assigned_user_id = ${responsable}::uuid)
    ) s
    where (${patron}::text is null
        or s.party_name ilike ${patron}
        or s.claim_number ilike ${patron}
        or s.policy_number ilike ${patron}
        or policy_number_canonical(s.insurer_name, s.policy_number) = policy_number_canonical(s.insurer_name, ${texto}::text))
      and (${filter.year ?? null}::int is null or extract(year from s.claim_date::date) = ${filter.year ?? null}::int)
    order by s.claim_date desc, s.created_at::timestamptz desc
    limit ${limit} offset ${offset}
  `
  return { claims: rows.map(resumen), total: rows[0]?.total ?? 0 }
}

/** El siniestro con su gestión completa (requisitos, historia); `null` si no existe o no se ve. */
export const getClaim = async (sql: QueryExecutor, id: string): Promise<ClaimDetail | null> => {
  if (!UUID.test(id)) return null
  const [row] = await sql<SummaryRow[]>`
    select *, 1 as total from (${seleccion(sql)} where c.id = ${id} and c.kind = 'SINIESTRO') s
  `
  if (row === undefined) return null
  const caso = await getServiceCase(sql, id)
  if (caso === null) return null
  return {
    ...resumen(row),
    partyFirstName: row.party_first_name,
    occurredTime: row.occurred_time,
    location: row.location,
    risk: row.risk,
    narrative: row.narrative,
    insuredStatement: row.insured_statement,
    cause: row.cause,
    estimatedAmount: row.estimated_amount,
    driveFolderUrl: row.drive_folder_url,
    importedAt: row.imported_at,
    case: caso,
  }
}

const fechaLegible = (iso: string): string => {
  const [a, m, d] = iso.split('-')
  return `${d ?? ''}/${m ?? ''}/${a ?? ''}`
}

/** El nombre de la gestión de un siniestro: «Choque · 03/12/2026». */
export const claimTitle = (eventType: ClaimEventType | null, occurredOn: string | null): string =>
  [eventType === null ? 'Siniestro' : CLAIM_EVENT_TYPE_LABELS[eventType], occurredOn === null ? null : fechaLegible(occurredOn)]
    .filter((x) => x !== null)
    .join(' · ')

/** Los datos propios del siniestro que el equipo carga o corrige. */
export interface ClaimData {
  readonly insurerId: string | null
  readonly claimNumber: string | null
  readonly eventType: ClaimEventType | null
  readonly risk: string | null
  readonly occurredOn: string | null
  readonly occurredTime: string | null
  readonly location: string | null
  readonly narrative: string | null
  readonly insuredStatement: string | null
  readonly cause: string | null
  readonly estimatedAmount: string | null
  readonly settledAmount: string | null
  readonly currency: ClaimCurrency
  readonly driveFolderUrl: string | null
}

export interface NewClaim {
  readonly partyId: string
  readonly policyId: string | null
  /** Sin compañía, queda la de la póliza. */
  readonly insurerId: string | null
  readonly eventType: ClaimEventType
  /** Sin riesgo, queda el de la póliza. */
  readonly risk: string | null
  readonly occurredOn: string | null
  readonly occurredTime: string | null
  readonly location: string | null
  readonly narrative: string | null
  readonly insuredStatement: string | null
  readonly claimNumber: string | null
}

const limpio = (valor: string | null, max: number): string | null => {
  const t = valor?.trim() ?? ''
  return t === '' ? null : t.slice(0, max)
}

/** Denuncia un siniestro: nace en Denuncia, a nombre de quien actúa, con los requisitos de fábrica. */
export const createClaim = async (sql: QueryExecutor, input: NewClaim): Promise<string> => {
  const id = await createServiceCase(sql, {
    kind: 'SINIESTRO',
    title: claimTitle(input.eventType, input.occurredOn),
    partyId: input.partyId,
    policyId: input.policyId,
    dueDate: null,
    note: null,
  })
  await sql`
    update claim set
      insurer_id = coalesce(${input.insurerId}::uuid, insurer_id),
      insurer_claim_number = ${limpio(input.claimNumber, 60)},
      event_type = ${input.eventType},
      risk = coalesce(${limpio(input.risk, 100)}, risk),
      occurred_on = ${input.occurredOn}::date,
      occurred_time = ${input.occurredTime}::time,
      location = ${limpio(input.location, 300)},
      narrative = ${limpio(input.narrative, 5000)},
      insured_statement = ${limpio(input.insuredStatement, 5000)}
    where service_case_id = ${id}
  `
  return id
}

const ETIQUETAS: Readonly<Record<keyof ClaimData, string>> = {
  insurerId: 'Compañía',
  claimNumber: 'N.º de siniestro',
  eventType: 'Tipo',
  risk: 'Riesgo',
  occurredOn: 'Fecha del evento',
  occurredTime: 'Hora',
  location: 'Lugar',
  narrative: 'Descripción',
  insuredStatement: 'Relato del asegurado',
  cause: 'Causa',
  estimatedAmount: 'Monto estimado',
  settledAmount: 'Monto liquidado',
  currency: 'Moneda',
  driveFolderUrl: 'Carpeta de Drive',
}

/** La URL de una carpeta de Drive; `null` si está vacía, `undefined` si no es una carpeta. */
export const cleanClaimDriveFolder = (raw: string | null): string | null | undefined => {
  const limpia = (raw ?? '').trim()
  if (limpia === '') return null
  const carpeta = classifyDriveUrl(limpia)
  return carpeta.ok && carpeta.target === 'FOLDER' && limpia.length <= 500 ? limpia : undefined
}

/**
 * Guarda los datos del siniestro y deja en la historia qué cambió. Si el nombre de la
 * gestión era el automático, se actualiza con el nuevo tipo y fecha.
 */
export const updateClaim = async (sql: QueryExecutor, id: string, data: ClaimData): Promise<void> => {
  const actual = await getClaim(sql, id)
  if (actual === null) throw new Error('siniestro inexistente o fuera de alcance')
  const carpeta = cleanClaimDriveFolder(data.driveFolderUrl)
  if (carpeta === undefined) throw new Error('la carpeta no es una carpeta de Drive')
  const nuevo: ClaimData = {
    insurerId: data.insurerId,
    claimNumber: limpio(data.claimNumber, 60),
    eventType: data.eventType,
    risk: limpio(data.risk, 100),
    occurredOn: data.occurredOn,
    occurredTime: data.occurredTime,
    location: limpio(data.location, 300),
    narrative: limpio(data.narrative, 5000),
    insuredStatement: limpio(data.insuredStatement, 5000),
    cause: limpio(data.cause, 500),
    estimatedAmount: data.estimatedAmount,
    settledAmount: data.settledAmount,
    currency: data.currency,
    driveFolderUrl: carpeta,
  }
  const antes: ClaimData = {
    insurerId: actual.insurerId,
    claimNumber: actual.claimNumber,
    eventType: actual.eventType,
    risk: actual.risk,
    occurredOn: actual.occurredOn,
    occurredTime: actual.occurredTime,
    location: actual.location,
    narrative: actual.narrative,
    insuredStatement: actual.insuredStatement,
    cause: actual.cause,
    estimatedAmount: actual.estimatedAmount,
    settledAmount: actual.settledAmount,
    currency: actual.currency,
    driveFolderUrl: actual.driveFolderUrl,
  }
  const monto = (v: string | null): string | null => (v === null ? null : Number(v).toFixed(2))
  const igual = (k: keyof ClaimData): boolean =>
    k === 'estimatedAmount' || k === 'settledAmount' ? monto(antes[k]) === monto(nuevo[k]) : antes[k] === nuevo[k]
  const cambios = (Object.keys(ETIQUETAS) as (keyof ClaimData)[]).filter((k) => !igual(k))
  if (cambios.length === 0) return
  await sql`
    update claim set
      insurer_id = ${nuevo.insurerId}::uuid,
      insurer_claim_number = ${nuevo.claimNumber},
      event_type = ${nuevo.eventType},
      risk = ${nuevo.risk},
      occurred_on = ${nuevo.occurredOn}::date,
      occurred_time = ${nuevo.occurredTime}::time,
      location = ${nuevo.location},
      narrative = ${nuevo.narrative},
      insured_statement = ${nuevo.insuredStatement},
      cause = ${nuevo.cause},
      estimated_amount = ${nuevo.estimatedAmount}::numeric,
      settled_amount = ${nuevo.settledAmount}::numeric,
      currency = ${nuevo.currency},
      drive_folder_url = ${nuevo.driveFolderUrl},
      updated_at = now()
    where service_case_id = ${id}
  `
  const tituloAutomatico = actual.title === claimTitle(antes.eventType, antes.occurredOn)
  const titulo = claimTitle(nuevo.eventType, nuevo.occurredOn)
  await sql`
    update service_case set
      title = ${tituloAutomatico ? titulo : actual.title},
      updated_at = now()
    where id = ${id}
  `
  // La historia dice qué había y qué quedó, legible; de los textos largos sólo que cambiaron.
  const companias = new Map(
    (
      await sql<{ id: string; nombre: string }[]>`
        select id::text as id, canonical_name as nombre from insurer
        where id = any(${[antes.insurerId, nuevo.insurerId].filter((x) => x !== null)}::uuid[])`
    ).map((r) => [r.id, r.nombre]),
  )
  const legible = (k: keyof ClaimData, v: string | null): string => {
    if (v === null) return '—'
    if (k === 'insurerId') return companias.get(v) ?? '—'
    if (k === 'eventType') return isClaimEventType(v) ? CLAIM_EVENT_TYPE_LABELS[v] : v
    if (k === 'occurredOn') return fechaLegible(v)
    if (k === 'estimatedAmount' || k === 'settledAmount') return monto(v) ?? '—'
    return v
  }
  const largos = new Set<keyof ClaimData>(['narrative', 'insuredStatement', 'cause', 'driveFolderUrl'])
  const detalle = cambios
    .map((k) => (largos.has(k) ? ETIQUETAS[k] : `${ETIQUETAS[k]}: ${legible(k, antes[k])} → ${legible(k, nuevo[k])}`))
    .join(' · ')
  await sql`
    insert into service_case_event (service_case_id, kind, body, author_user_id)
    values (${id}, 'NOTA', ${`Cambió datos del siniestro: ${detalle}`}, authz.usuario())
  `
}

/**
 * Pasa el siniestro a juicio, corrige los datos del juicio o, con `null`, lo saca. Uno cerrado
 * se reabre al pasar a juicio: si no, no aparecería en el tablero. Queda en la historia.
 */
export const setClaimLitigation = async (sql: QueryExecutor, id: string, litigation: ClaimLitigation | null): Promise<void> => {
  const actual = await getClaim(sql, id)
  if (actual === null) throw new Error('siniestro inexistente o fuera de alcance')
  const nuevo: ClaimLitigation | null =
    litigation === null
      ? null
      : {
          since: litigation.since,
          lawyer: limpio(litigation.lawyer, 200),
          fileNumber: limpio(litigation.fileNumber, 100),
          nextDate: litigation.nextDate,
        }
  const antes = actual.litigation
  if (nuevo === null && antes === null) return
  const detalle =
    nuevo === null
      ? []
      : [
          nuevo.since === antes?.since ? null : `desde el ${fechaLegible(nuevo.since)}`,
          nuevo.lawyer === (antes?.lawyer ?? null) ? null : `estudio o abogado: ${nuevo.lawyer ?? '—'}`,
          nuevo.fileNumber === (antes?.fileNumber ?? null) ? null : `expediente: ${nuevo.fileNumber ?? '—'}`,
          nuevo.nextDate === (antes?.nextDate ?? null) ? null : `próxima fecha: ${nuevo.nextDate === null ? '—' : fechaLegible(nuevo.nextDate)}`,
        ].filter((x) => x !== null)
  const reabre = nuevo !== null && actual.status === 'CERRADA'
  if (nuevo !== null && antes !== null && detalle.length === 0 && !reabre) return
  if (reabre) await changeServiceCaseStatus(sql, id, 'EN_CURSO', 'Pasó a juicio')
  await sql`
    update claim set
      litigation_since = ${nuevo?.since ?? null}::date,
      litigation_lawyer = ${nuevo?.lawyer ?? null},
      litigation_file_number = ${nuevo?.fileNumber ?? null},
      litigation_next_date = ${nuevo?.nextDate ?? null}::date,
      updated_at = now()
    where service_case_id = ${id}
  `
  await sql`update service_case set updated_at = now() where id = ${id}`
  const texto = nuevo === null ? 'Salió de juicio' : `${antes === null ? 'Pasó a juicio' : 'Cambió datos del juicio'}: ${detalle.join(' · ')}`
  await sql`
    insert into service_case_event (service_case_id, kind, body, author_user_id)
    values (${id}, 'NOTA', ${texto}, authz.usuario())
  `
}

/** Marca un requisito como «No aplica» (cuenta como cumplido) o lo vuelve a pendiente. */
export const setClaimRequirementNotApplicable = async (
  sql: QueryExecutor,
  requirementId: string,
  notApplicable: boolean,
): Promise<void> => {
  const [r] = await sql<{ service_case_id: string; name: string; not_applicable: boolean }[]>`
    select service_case_id, name, not_applicable
    from service_case_requirement where id = ${requirementId} for update
  `
  if (r === undefined) throw new Error('requisito inexistente o fuera de alcance')
  if (r.not_applicable === notApplicable) return
  await sql`
    update service_case_requirement set
      done_at = case when ${notApplicable} then now() end,
      done_by_user_id = case when ${notApplicable} then authz.usuario() end,
      not_applicable = ${notApplicable}
    where id = ${requirementId}
  `
  await sql`
    insert into service_case_event (service_case_id, kind, body, author_user_id)
    values (${r.service_case_id}, 'REQUISITO', ${`${notApplicable ? 'No aplica' : 'Pendiente otra vez'}: ${r.name}`}, authz.usuario())
  `
  await sql`update service_case set updated_at = now() where id = ${r.service_case_id}`
}

/**
 * Cierra el siniestro desde Pago: pasa a Cierre (la base exige los requisitos de
 * Pago cumplidos) y queda cerrado con su resultado y, si se informa, el monto liquidado.
 */
export const closeClaim = async (
  sql: QueryExecutor,
  id: string,
  outcome: string,
  settledAmount: string | null,
): Promise<void> => {
  const actual = await getClaim(sql, id)
  if (actual === null) throw new Error('siniestro inexistente o fuera de alcance')
  if (actual.stage !== 'PAGO' && actual.stage !== 'CIERRE') throw new Error('para cerrar, el siniestro tiene que estar en Pago')
  if (actual.stage === 'PAGO') await moveClaimStage(sql, id, 'NEXT')
  const anterior = actual.settledAmount === null ? null : Number(actual.settledAmount).toFixed(2)
  const liquidado = settledAmount === null ? null : Number(settledAmount).toFixed(2)
  if (liquidado !== null && liquidado !== anterior) {
    await sql`update claim set settled_amount = ${liquidado}::numeric, updated_at = now() where service_case_id = ${id}`
    await sql`
      insert into service_case_event (service_case_id, kind, body, author_user_id)
      values (${id}, 'NOTA', ${`Monto liquidado: ${anterior ?? '—'} → ${liquidado}`}, authz.usuario())
    `
  }
  await changeServiceCaseStatus(sql, id, 'CERRADA', outcome)
}

/**
 * Los riesgos para elegir en un siniestro: los de las pólizas y los que ya tienen otros
 * siniestros, sin repetir mayúsculas.
 */
export const listClaimRisks = async (sql: QueryExecutor): Promise<string[]> => {
  const filas = await sql<{ risk: string }[]>`
    select distinct on (lower(risk)) risk from (
      select btrim(product_reference) as risk from policy_version where btrim(coalesce(product_reference, '')) <> ''
      union
      select risk from claim where risk is not null
    ) r
    where length(risk) <= 100
    order by lower(risk), risk`
  return filas.map((f) => f.risk)
}

/** Siniestralidad de un cliente o de una póliza: cuántos siniestros hubo y de qué tipo. */
export interface ClaimRecord {
  readonly total: number
  readonly open: number
  /** Desde `since` (incluido). */
  readonly recent: number
  readonly recentByType: readonly { readonly eventType: ClaimEventType | null; readonly count: number }[]
}

export const getClaimRecord = async (
  sql: QueryExecutor,
  of: { readonly partyId?: string; readonly policyId?: string },
  since: string,
): Promise<ClaimRecord> => {
  const vacio: ClaimRecord = { total: 0, open: 0, recent: 0, recentByType: [] }
  if (of.partyId === undefined && of.policyId === undefined) return vacio
  for (const id of [of.partyId, of.policyId]) if (id !== undefined && !UUID.test(id)) return vacio
  const rows = await sql<{ event_type: ClaimEventType | null; total: number; open: number; recent: number }[]>`
    select cl.event_type,
      count(*)::int as total,
      count(*) filter (where c.status <> 'CERRADA')::int as open,
      count(*) filter (
        where coalesce(cl.occurred_on, (c.created_at at time zone 'America/Argentina/Buenos_Aires')::date) >= ${since}::date
      )::int as recent
    from service_case c
    left join claim cl on cl.service_case_id = c.id
    where c.kind = 'SINIESTRO'
      and (${of.partyId ?? null}::uuid is null or c.party_id = ${of.partyId ?? null}::uuid)
      and (${of.policyId ?? null}::uuid is null or c.policy_id = ${of.policyId ?? null}::uuid)
    group by cl.event_type
  `
  return {
    total: rows.reduce((s, r) => s + r.total, 0),
    open: rows.reduce((s, r) => s + r.open, 0),
    recent: rows.reduce((s, r) => s + r.recent, 0),
    recentByType: rows
      .filter((r) => r.recent > 0)
      .map((r) => ({ eventType: r.event_type, count: r.recent }))
      .sort((a, b) => b.count - a.count),
  }
}
