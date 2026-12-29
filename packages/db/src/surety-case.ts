// Cauciones: del pedido de la garantía a la entrega de la póliza (0075_gestion_de_caucion.sql), y
// su baja cuando termina la obligación (0076_baja_de_caucion.sql). Los requisitos los crea la base; los costos de cada compañía son propuestas, como en
// una cotización.

import type postgres from 'postgres'

import type { ServiceCaseStatus, SuretyReleaseStage, SuretyStage } from './service-case.ts'
import { SURETY_RELEASE_STAGES, SURETY_STAGES, createServiceCase } from './service-case.ts'
import type { RequirementState, Step } from './staged-case.ts'
import { setStagedRequirement } from './staged-case.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export const SURETY_STAGE_LABELS: Readonly<Record<SuretyStage, string>> = {
  PEDIDO: 'Pedido',
  COTIZACION: 'Cotización',
  EMISION: 'Emisión',
  ENTREGA: 'Control y entrega',
}

/** Los nombres con los que la base crea los requisitos. */
export const SURETY_REQUIREMENTS = {
  datos: 'Datos de la garantía completos',
  pliego: 'Pliego o contrato recibido',
  pedido: 'Pedido enviado a las compañías',
  respuestas: 'Respuesta de las compañías consultadas',
  costo: 'Costo enviado al cliente',
  aceptacion: 'Aceptación del cliente',
  orden: 'Orden de emisión enviada',
  recibida: 'Póliza y factura recibidas',
  control: 'Póliza controlada contra el pliego y factura contra la cotización',
  entrega: 'Póliza entregada al cliente',
  fin: 'Fin estimado de la obligación registrado',
} as const

export const SURETY_RELEASE_STAGE_LABELS: Readonly<Record<SuretyReleaseStage, string>> = {
  FIN: 'Fin de la obligación',
  NOTA: 'Nota',
  TRAMITE: 'Trámite',
  CIERRE: 'Cierre',
}

export const SURETY_RELEASE_REQUIREMENTS = {
  fin: 'Fin de la obligación confirmado',
  nota: 'Nota o acta del beneficiario recibida',
  notaControlada: 'Nota controlada: número de póliza, firma, aclaración y sello',
  pedido: 'Pedido de baja enviado a la compañía',
  endoso: 'Endoso de baja recibido',
  entregado: 'Endoso de baja entregado al cliente',
  refacturaciones: 'Refacturaciones posteriores anuladas',
  deuda: 'Deuda anterior aclarada',
} as const

const R = SURETY_REQUIREMENTS
const B = SURETY_RELEASE_REQUIREMENTS
const ESPERA_AL_CLIENTE: ReadonlySet<string> = new Set([R.datos, R.pliego, R.aceptacion, B.nota])
const ESPERA_A_LA_COMPANIA: ReadonlySet<string> = new Set([R.respuestas, R.recibida, B.endoso])

const esperaDelPaso = (step: Step<string> | null): ServiceCaseStatus =>
  step === null ? 'EN_CURSO' : ESPERA_AL_CLIENTE.has(step.name) ? 'ESPERANDO_CLIENTE' : ESPERA_A_LA_COMPANIA.has(step.name) ? 'ESPERANDO_COMPANIA' : 'EN_CURSO'

/** Cumple un requisito de una caución o de su baja, lo marca «No aplica» o lo vuelve a pendiente. */
export const setSuretyRequirement = async (sql: QueryExecutor, id: string, requirementId: string, to: RequirementState): Promise<void> => {
  const [baja] = await sql`select 1 from service_case where id = ${id} and kind = 'BAJA_CAUCION'`
  await (baja === undefined
    ? setStagedRequirement(sql, id, requirementId, to, { kind: 'CAUCION', stages: SURETY_STAGES, labels: SURETY_STAGE_LABELS, statusOf: esperaDelPaso })
    : setStagedRequirement(sql, id, requirementId, to, {
        kind: 'BAJA_CAUCION',
        stages: SURETY_RELEASE_STAGES,
        labels: SURETY_RELEASE_STAGE_LABELS,
        statusOf: esperaDelPaso,
      }))
}

export interface SuretyRequest {
  readonly guaranteeType: string | null
  readonly amount: string | null
  readonly beneficiary: string | null
  readonly beneficiaryTaxId: string | null
  readonly beneficiaryAddress: string | null
  readonly subject: string | null
  readonly term: string | null
  /** Como figura en la póliza, una vez emitida. */
  readonly policyNumber: string | null
  /** `AAAA-MM-DD`: cuándo se estima que termina la obligación garantizada. */
  readonly obligationEndsOn: string | null
}

const VACIO: SuretyRequest = {
  guaranteeType: null,
  amount: null,
  beneficiary: null,
  beneficiaryTaxId: null,
  beneficiaryAddress: null,
  subject: null,
  term: null,
  policyNumber: null,
  obligationEndsOn: null,
}

/** Con todo lo que hace falta para pedirla; el número de póliza y el fin estimado se cargan después. */
export const isSuretyRequestComplete = (r: SuretyRequest): boolean =>
  [r.guaranteeType, r.amount, r.beneficiary, r.beneficiaryTaxId, r.beneficiaryAddress, r.subject, r.term].every((v) => v !== null)

export const getSuretyRequest = async (sql: QueryExecutor, id: string): Promise<SuretyRequest> => {
  const [r] = await sql<SuretyRequest[]>`
    select guarantee_type as "guaranteeType", amount, beneficiary, beneficiary_tax_id as "beneficiaryTaxId",
      beneficiary_address as "beneficiaryAddress", subject, term, policy_number as "policyNumber", to_char(obligation_ends_on, 'YYYY-MM-DD') as "obligationEndsOn"
    from surety_request where service_case_id = ${id}
  `
  return r === undefined ? VACIO : { ...r }
}

const cumplirSiFalta = async (sql: QueryExecutor, id: string, nombre: string, to: 'CUMPLIDO' | 'PENDIENTE'): Promise<void> => {
  const [r] = await sql<{ id: string }[]>`
    select id from service_case_requirement
    where service_case_id = ${id} and name = ${nombre} and (done_at is null) = ${to === 'CUMPLIDO'}
  `
  if (r !== undefined) await setSuretyRequirement(sql, id, r.id, to)
}

/**
 * Guarda los datos de la garantía y lo deja en la historia. Al quedar completos cumple su
 * requisito; con el fin estimado, el de la fecha. Vaciar un dato no lo vuelve a pendiente.
 */
export const saveSuretyRequest = async (sql: QueryExecutor, id: string, datos: SuretyRequest): Promise<void> => {
  const [gestion] = await sql<{ status: ServiceCaseStatus }[]>`
    select status from service_case where id = ${id} and kind in ('CAUCION', 'BAJA_CAUCION') for update`
  if (gestion === undefined) throw new Error('caución inexistente o fuera de alcance')
  if (gestion.status === 'CERRADA') throw new Error('la gestión está cerrada')
  const antes = await getSuretyRequest(sql, id)
  if ((Object.keys(VACIO) as (keyof SuretyRequest)[]).every((k) => antes[k] === datos[k])) return
  await sql`
    insert into surety_request (service_case_id, guarantee_type, amount, beneficiary, beneficiary_tax_id, beneficiary_address, subject, term, policy_number, obligation_ends_on)
    values (${id}, ${datos.guaranteeType}, ${datos.amount}, ${datos.beneficiary}, ${datos.beneficiaryTaxId}, ${datos.beneficiaryAddress},
      ${datos.subject}, ${datos.term}, ${datos.policyNumber}, ${datos.obligationEndsOn}::date)
    on conflict (service_case_id) do update set
      guarantee_type = excluded.guarantee_type, amount = excluded.amount, beneficiary = excluded.beneficiary,
      beneficiary_tax_id = excluded.beneficiary_tax_id, beneficiary_address = excluded.beneficiary_address,
      subject = excluded.subject, term = excluded.term, policy_number = excluded.policy_number, obligation_ends_on = excluded.obligation_ends_on, updated_at = now()
  `
  await sql`update service_case set updated_at = now() where id = ${id}`
  await sql`
    insert into service_case_event (service_case_id, kind, body, author_user_id)
    values (${id}, 'NOTA', 'Actualizó los datos de la garantía', authz.usuario())`
  if (isSuretyRequestComplete(datos)) await cumplirSiFalta(sql, id, R.datos, 'CUMPLIDO')
  if (datos.obligationEndsOn !== null) await cumplirSiFalta(sql, id, R.fin, 'CUMPLIDO')
}

/** Se le pidió una corrección a la compañía: la póliza vuelve a Emisión, a esperar la corregida. */
export const sendSuretyPolicyBack = (sql: QueryExecutor, id: string): Promise<void> => cumplirSiFalta(sql, id, R.recibida, 'PENDIENTE')

export interface EndingSurety {
  readonly id: string
  readonly title: string
  readonly partyName: string | null
  readonly beneficiary: string | null
  /** `AAAA-MM-DD`. */
  readonly endsOn: string
}

/** Cauciones entregadas cuya obligación termina a más tardar en `until` y que no tienen una baja. */
export const listEndingSureties = async (sql: QueryExecutor, until: string): Promise<EndingSurety[]> => {
  const filas = await sql<EndingSurety[]>`
    select c.id, c.title, s.beneficiary, to_char(s.obligation_ends_on, 'YYYY-MM-DD') as "endsOn",
      coalesce(nullif(concat_ws(' ', pp.first_name, pp.last_name), ''), op.trade_name, op.legal_name, pa.display_name_cache) as "partyName"
    from surety_request s
    join service_case c on c.id = s.service_case_id and c.kind = 'CAUCION'
    left join party pa on pa.id = c.party_id
    left join person_profile pp on pp.party_id = c.party_id
    left join organization_profile op on op.party_id = c.party_id
    where s.obligation_ends_on <= ${until}::date
      and exists (
        select 1 from service_case_requirement r
        where r.service_case_id = c.id and r.name = ${R.entrega} and r.done_at is not null and not r.not_applicable
      )
      and not exists (select 1 from surety_request b where b.origin_case_id = c.id)
    order by s.obligation_ends_on, c.title
  `
  return filas.map((f) => ({ ...f }))
}

export interface SuretyRelease {
  /** La baja de esta caución, si se inició. */
  readonly releaseId: string | null
  /** Si es una baja, la caución de la que salió. */
  readonly originId: string | null
}

export const suretyReleaseOf = async (sql: QueryExecutor, id: string): Promise<SuretyRelease> => {
  const [r] = await sql<SuretyRelease[]>`
    select (select service_case_id from surety_request where origin_case_id = ${id}) as "releaseId",
      (select origin_case_id from surety_request where service_case_id = ${id}) as "originId"`
  return { releaseId: r?.releaseId ?? null, originId: r?.originId ?? null }
}

/** Inicia la baja de una caución entregada, con sus datos. Si ya tiene una, devuelve esa. */
export const startSuretyRelease = async (sql: QueryExecutor, id: string): Promise<string> => {
  const [origen] = await sql<{ title: string; party_id: string; policy_id: string | null; entregada: boolean }[]>`
    select c.title, c.party_id, c.policy_id, exists (
      select 1 from service_case_requirement r
      where r.service_case_id = c.id and r.name = ${R.entrega} and r.done_at is not null and not r.not_applicable
    ) as entregada
    from service_case c where c.id = ${id} and c.kind = 'CAUCION' for update`
  if (origen === undefined) throw new Error('caución inexistente o fuera de alcance')
  const { releaseId } = await suretyReleaseOf(sql, id)
  if (releaseId !== null) return releaseId
  if (!origen.entregada) throw new Error('la póliza todavía no se entregó')
  const { obligationEndsOn } = await getSuretyRequest(sql, id)
  const baja = await createServiceCase(sql, {
    kind: 'BAJA_CAUCION',
    title: `Baja: ${origen.title}`.slice(0, 200),
    partyId: origen.party_id,
    policyId: origen.policy_id,
    dueDate: obligationEndsOn,
    note: null,
  })
  await sql`
    insert into surety_request (service_case_id, origin_case_id, guarantee_type, amount, beneficiary, beneficiary_tax_id,
      beneficiary_address, subject, term, policy_number, obligation_ends_on)
    select ${baja}, ${id}, s.guarantee_type, s.amount, s.beneficiary, s.beneficiary_tax_id,
      s.beneficiary_address, s.subject, s.term, s.policy_number, s.obligation_ends_on
    from (select 1) uno left join surety_request s on s.service_case_id = ${id}`
  return baja
}

/** La obligación se prorrogó: cambia el fin estimado, también con la caución cerrada, que es lo habitual. */
export const postponeSuretyEnd = async (sql: QueryExecutor, id: string, endsOn: string): Promise<void> => {
  const [r] = await sql`
    update surety_request s set obligation_ends_on = ${endsOn}::date, updated_at = now()
    where s.service_case_id = ${id} and exists (select 1 from service_case c where c.id = s.service_case_id and c.kind = 'CAUCION')
    returning 1`
  if (r === undefined) throw new Error('caución inexistente o fuera de alcance')
  await sql`
    insert into service_case_event (service_case_id, kind, body, author_user_id)
    values (${id}, 'NOTA', ${`Cambió el fin estimado de la obligación al ${endsOn.slice(8, 10)}/${endsOn.slice(5, 7)}/${endsOn.slice(0, 4)}`}, authz.usuario())`
}
