// Gestión de caución (0075_gestion_de_caucion.sql): del pedido de la garantía a la entrega de la
// póliza. Los requisitos los crea la base; los costos de cada compañía son propuestas, como en
// una cotización.

import type postgres from 'postgres'

import type { ServiceCaseStatus, SuretyStage } from './service-case.ts'
import { SURETY_STAGES } from './service-case.ts'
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

const R = SURETY_REQUIREMENTS
const ESPERA_AL_CLIENTE: ReadonlySet<string> = new Set([R.datos, R.pliego, R.aceptacion])
const ESPERA_A_LA_COMPANIA: ReadonlySet<string> = new Set([R.respuestas, R.recibida])

const esperaDelPaso = (step: Step<SuretyStage> | null): ServiceCaseStatus =>
  step === null ? 'EN_CURSO' : ESPERA_AL_CLIENTE.has(step.name) ? 'ESPERANDO_CLIENTE' : ESPERA_A_LA_COMPANIA.has(step.name) ? 'ESPERANDO_COMPANIA' : 'EN_CURSO'

/** Cumple un requisito de una caución, lo marca «No aplica» o lo vuelve a pendiente. */
export const setSuretyRequirement = (sql: QueryExecutor, id: string, requirementId: string, to: RequirementState): Promise<void> =>
  setStagedRequirement(sql, id, requirementId, to, { kind: 'CAUCION', stages: SURETY_STAGES, labels: SURETY_STAGE_LABELS, statusOf: esperaDelPaso })

export interface SuretyRequest {
  readonly guaranteeType: string | null
  readonly amount: string | null
  readonly beneficiary: string | null
  readonly beneficiaryTaxId: string | null
  readonly beneficiaryAddress: string | null
  readonly subject: string | null
  readonly term: string | null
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
  obligationEndsOn: null,
}

/** Con todo lo que hace falta para pedirla; el fin estimado se carga al entregar. */
export const isSuretyRequestComplete = (r: SuretyRequest): boolean =>
  [r.guaranteeType, r.amount, r.beneficiary, r.beneficiaryTaxId, r.beneficiaryAddress, r.subject, r.term].every((v) => v !== null)

export const getSuretyRequest = async (sql: QueryExecutor, id: string): Promise<SuretyRequest> => {
  const [r] = await sql<SuretyRequest[]>`
    select guarantee_type as "guaranteeType", amount, beneficiary, beneficiary_tax_id as "beneficiaryTaxId",
      beneficiary_address as "beneficiaryAddress", subject, term, to_char(obligation_ends_on, 'YYYY-MM-DD') as "obligationEndsOn"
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
    select status from service_case where id = ${id} and kind = 'CAUCION' for update`
  if (gestion === undefined) throw new Error('caución inexistente o fuera de alcance')
  if (gestion.status === 'CERRADA') throw new Error('la gestión está cerrada')
  const antes = await getSuretyRequest(sql, id)
  if ((Object.keys(VACIO) as (keyof SuretyRequest)[]).every((k) => antes[k] === datos[k])) return
  await sql`
    insert into surety_request (service_case_id, guarantee_type, amount, beneficiary, beneficiary_tax_id, beneficiary_address, subject, term, obligation_ends_on)
    values (${id}, ${datos.guaranteeType}, ${datos.amount}, ${datos.beneficiary}, ${datos.beneficiaryTaxId}, ${datos.beneficiaryAddress},
      ${datos.subject}, ${datos.term}, ${datos.obligationEndsOn}::date)
    on conflict (service_case_id) do update set
      guarantee_type = excluded.guarantee_type, amount = excluded.amount, beneficiary = excluded.beneficiary,
      beneficiary_tax_id = excluded.beneficiary_tax_id, beneficiary_address = excluded.beneficiary_address,
      subject = excluded.subject, term = excluded.term, obligation_ends_on = excluded.obligation_ends_on, updated_at = now()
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
