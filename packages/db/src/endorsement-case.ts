// Gestión de endoso en tres pasos (0080): se pide, la compañía lo emite, se controla y se
// entrega. Los requisitos, uno por paso, los crea la base.

import type postgres from 'postgres'

import type { ServiceCaseStatus } from './service-case.ts'
import type { RequirementState, Step } from './staged-case.ts'
import { setStagedRequirement } from './staged-case.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export const ENDORSEMENT_STAGES = ['PEDIDO', 'EMISION', 'ENTREGA'] as const
export type EndorsementStage = (typeof ENDORSEMENT_STAGES)[number]

export const ENDORSEMENT_STAGE_LABELS: Readonly<Record<EndorsementStage, string>> = {
  PEDIDO: 'Pedido',
  EMISION: 'Emisión',
  ENTREGA: 'Control y entrega',
}

const esperaDelPaso = (step: Step<EndorsementStage> | null): ServiceCaseStatus => (step?.stage === 'EMISION' ? 'ESPERANDO_COMPANIA' : 'EN_CURSO')

/** Cumple el requisito de un paso o lo vuelve a pendiente; el paso avanza o vuelve solo. */
export const setEndorsementRequirement = (sql: QueryExecutor, id: string, requirementId: string, to: RequirementState): Promise<void> =>
  setStagedRequirement(sql, id, requirementId, to, { kind: 'ENDOSO', stages: ENDORSEMENT_STAGES, labels: ENDORSEMENT_STAGE_LABELS, statusOf: esperaDelPaso })

/** Se le pidió una corrección a la compañía: vuelve a Emisión, a esperar el endoso corregido. */
export const sendEndorsementBack = async (sql: QueryExecutor, id: string): Promise<void> => {
  const [r] = await sql<{ id: string }[]>`
    select id from service_case_requirement where service_case_id = ${id} and stage = 'EMISION' and done_at is not null`
  if (r !== undefined) await setEndorsementRequirement(sql, id, r.id, 'PENDIENTE')
}

/** El número de solicitud que dio la compañía. */
export const getRequestNumber = async (sql: QueryExecutor, id: string): Promise<string | null> => {
  const [r] = await sql<{ numero: string | null }[]>`select request_number as numero from service_case where id = ${id}`
  return r?.numero ?? null
}

/** Vacío lo quita. */
export const saveRequestNumber = async (sql: QueryExecutor, id: string, numero: string): Promise<void> => {
  const limpio = numero.trim()
  const filas = await sql`
    update service_case set request_number = ${limpio === '' ? null : limpio}, updated_at = now()
    where id = ${id} and kind = 'ENDOSO' returning id`
  if (filas.length !== 1) throw new Error('endoso inexistente o fuera de alcance')
}
