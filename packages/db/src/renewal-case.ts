// Etapas de una renovación (0069_renovacion_etapas.sql). La etapa no se guarda: es la del
// primer requisito pendiente. Al tildar un requisito la gestión avanza sola, lo deja en la
// historia y pasa a esperar a quien le toca mover.

import type postgres from 'postgres'

import type { RenewalStage, ServiceCaseStatus } from './service-case.ts'
import { RENEWAL_STAGES } from './service-case.ts'
import type { RequirementState, Step } from './staged-case.ts'
import { setStagedRequirement } from './staged-case.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export const RENEWAL_STAGE_LABELS: Readonly<Record<RenewalStage, string>> = {
  AVISO: 'Aviso',
  RELEVAMIENTO: 'Relevamiento',
  COTIZACION: 'Cotización',
  ESTRATEGIA: 'Estrategia',
  DECISION: 'Decisión',
  EMISION: 'Emisión y entrega',
}

/** El requisito que dice que la renovación ya está pedida; sin él, cerca del vencimiento hay alerta. */
export const RENEWAL_ORDER_REQUIREMENT = 'Orden cargada en la compañía'

/** El control de lo que emitió la compañía, antes de enviárselo al cliente. */
export const RENEWAL_CHECK_REQUIREMENT = 'Póliza nueva controlada contra lo acordado'

/** Requisitos que cumple el broker en etapas donde después mueve otro. */
const DEL_BROKER: ReadonlySet<string> = new Set([
  'Póliza vigente revisada: cobertura, suma, premio y siniestros',
  'Propuesta presentada al cliente',
])

const ESPERA: Readonly<Record<RenewalStage, ServiceCaseStatus>> = {
  AVISO: 'EN_CURSO',
  RELEVAMIENTO: 'ESPERANDO_CLIENTE',
  COTIZACION: 'ESPERANDO_COMPANIA',
  ESTRATEGIA: 'EN_CURSO',
  DECISION: 'ESPERANDO_CLIENTE',
  EMISION: 'EN_CURSO',
}

export type RenewalStep = Step<RenewalStage>

/** A quién se espera para cumplir un paso; con todo cumplido, nos toca cerrar. */
export const renewalStepStatus = (step: RenewalStep | null): ServiceCaseStatus =>
  step === null || DEL_BROKER.has(step.name) ? 'EN_CURSO' : ESPERA[step.stage]

/** Cumple un requisito de una renovación, lo marca «No aplica» o lo vuelve a pendiente. */
export const setRenewalRequirement = (sql: QueryExecutor, id: string, requirementId: string, to: RequirementState): Promise<void> =>
  setStagedRequirement(sql, id, requirementId, to, {
    kind: 'RENOVACION',
    stages: RENEWAL_STAGES,
    labels: RENEWAL_STAGE_LABELS,
    statusOf: renewalStepStatus,
    // Con un reclamo, el control esperaba a la compañía; controlada, nos toca enviarla.
    claimedAt: RENEWAL_CHECK_REQUIREMENT,
  })

/** Deja en la historia lo que se le reclamó a la compañía y pasa a esperarla. */
export const recordPolicyClaim = async (sql: QueryExecutor, id: string, what: string): Promise<void> => {
  const [gestion] = await sql<{ status: ServiceCaseStatus }[]>`
    select status from service_case where id = ${id} and kind = 'RENOVACION' and status <> 'CERRADA' for update`
  if (gestion === undefined) throw new Error('renovación inexistente, cerrada o fuera de alcance')
  await sql`update service_case set status = 'ESPERANDO_COMPANIA', updated_at = now() where id = ${id}`
  await sql`
    insert into service_case_event (service_case_id, kind, body, from_status, to_status, author_user_id)
    values (${id}, 'ESTADO', ${what}, ${gestion.status}, 'ESPERANDO_COMPANIA', authz.usuario())`
}
