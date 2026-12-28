// Etapas de una renovación (0069_renovacion_etapas.sql). La etapa no se guarda: es la del
// primer requisito pendiente. Al tildar un requisito la gestión avanza sola, lo deja en la
// historia y pasa a esperar a quien le toca mover.

import type postgres from 'postgres'

import { setClaimRequirementNotApplicable } from './claim.ts'
import type { RenewalStage, ServiceCaseStatus } from './service-case.ts'
import { RENEWAL_STAGES, setClaimRequirementDone } from './service-case.ts'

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

export interface RenewalStep {
  readonly stage: RenewalStage
  readonly name: string
}

/** A quién se espera para cumplir un paso; con todo cumplido, nos toca cerrar. */
export const renewalStepStatus = (step: RenewalStep | null): ServiceCaseStatus =>
  step === null || DEL_BROKER.has(step.name) ? 'EN_CURSO' : ESPERA[step.stage]

const pasoActual = async (sql: QueryExecutor, id: string): Promise<RenewalStep | null> => {
  const [r] = await sql<RenewalStep[]>`
    select stage, name from service_case_requirement
    where service_case_id = ${id} and done_at is null
    order by array_position(${RENEWAL_STAGES}::text[], stage), position, created_at
    limit 1
  `
  return r ?? null
}

/** Cumple un requisito de una renovación, lo marca «No aplica» o lo vuelve a pendiente. */
export const setRenewalRequirement = async (
  sql: QueryExecutor,
  id: string,
  requirementId: string,
  to: 'CUMPLIDO' | 'NO_APLICA' | 'PENDIENTE',
): Promise<void> => {
  const [gestion] = await sql<{ status: ServiceCaseStatus }[]>`
    select c.status from service_case c
    where c.id = ${id} and c.kind = 'RENOVACION'
      and exists (select 1 from service_case_requirement r where r.id = ${requirementId} and r.service_case_id = c.id)
    for update of c
  `
  if (gestion === undefined) throw new Error('requisito inexistente o fuera de alcance')
  if (gestion.status === 'CERRADA') throw new Error('la renovación está cerrada')
  const antes = await pasoActual(sql, id)
  if (to === 'NO_APLICA') await setClaimRequirementNotApplicable(sql, requirementId, true)
  else await setClaimRequirementDone(sql, requirementId, to === 'CUMPLIDO')
  const despues = await pasoActual(sql, id)

  if (antes?.stage !== despues?.stage) {
    const nombre = (p: RenewalStep | null): string => (p === null ? 'Lista para cerrar' : RENEWAL_STAGE_LABELS[p.stage])
    await sql`
      insert into service_case_event (service_case_id, kind, body, author_user_id)
      values (${id}, 'ETAPA', ${`${nombre(antes)} → ${nombre(despues)}`}, authz.usuario())
    `
  }
  // Sólo cuando cambia a quién le toca: si alguien lo corrigió a mano, se respeta.
  const espera = renewalStepStatus(despues)
  // El control es la excepción: con un reclamo esperaba a la compañía y, controlada, nos toca enviarla.
  const reclamoResuelto = antes?.name === RENEWAL_CHECK_REQUIREMENT && despues?.name !== antes.name && gestion.status === 'ESPERANDO_COMPANIA'
  if (espera !== renewalStepStatus(antes) || reclamoResuelto) await sql`update service_case set status = ${espera} where id = ${id}`
}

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
