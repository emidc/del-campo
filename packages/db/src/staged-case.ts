// Lo común de las gestiones cuya etapa no se guarda: es la del primer requisito pendiente. Al
// tildar un requisito la gestión avanza sola, lo deja en la historia y pasa a esperar a quien
// le toca mover. La usan las renovaciones y las cauciones.

import type postgres from 'postgres'

import { setClaimRequirementNotApplicable } from './claim.ts'
import type { ServiceCaseKind, ServiceCaseStatus } from './service-case.ts'
import { setClaimRequirementDone } from './service-case.ts'

type QueryExecutor = postgres.Sql | postgres.TransactionSql

export type RequirementState = 'CUMPLIDO' | 'NO_APLICA' | 'PENDIENTE'

export interface Step<S extends string> {
  readonly stage: S
  readonly name: string
}

export interface StagedKind<S extends string> {
  readonly kind: ServiceCaseKind
  readonly stages: readonly S[]
  readonly labels: Readonly<Record<S, string>>
  /** A quién se espera en un paso; `null` es todo cumplido. */
  readonly statusOf: (step: Step<S> | null) => ServiceCaseStatus
  /** Un requisito nuestro que, con un reclamo, espera a la compañía: al cumplirlo nos vuelve a tocar. */
  readonly claimedAt?: string
}

const pasoActual = async <S extends string>(sql: QueryExecutor, id: string, stages: readonly S[]): Promise<Step<S> | null> => {
  const [r] = await sql<Step<S>[]>`
    select stage, name from service_case_requirement
    where service_case_id = ${id} and done_at is null
    order by array_position(${[...stages]}::text[], stage), position, created_at
    limit 1
  `
  return r ?? null
}

export const setStagedRequirement = async <S extends string>(
  sql: QueryExecutor,
  id: string,
  requirementId: string,
  to: RequirementState,
  de: StagedKind<S>,
): Promise<void> => {
  const [gestion] = await sql<{ status: ServiceCaseStatus }[]>`
    select c.status from service_case c
    where c.id = ${id} and c.kind = ${de.kind}
      and exists (select 1 from service_case_requirement r where r.id = ${requirementId} and r.service_case_id = c.id)
    for update of c
  `
  if (gestion === undefined) throw new Error('requisito inexistente o fuera de alcance')
  if (gestion.status === 'CERRADA') throw new Error('la gestión está cerrada')
  const antes = await pasoActual(sql, id, de.stages)
  if (to === 'NO_APLICA') await setClaimRequirementNotApplicable(sql, requirementId, true)
  else await setClaimRequirementDone(sql, requirementId, to === 'CUMPLIDO')
  const despues = await pasoActual(sql, id, de.stages)

  if (antes?.stage !== despues?.stage) {
    const nombre = (p: Step<S> | null): string => (p === null ? 'Lista para cerrar' : de.labels[p.stage])
    await sql`
      insert into service_case_event (service_case_id, kind, body, author_user_id)
      values (${id}, 'ETAPA', ${`${nombre(antes)} → ${nombre(despues)}`}, authz.usuario())
    `
  }
  // Sólo cuando cambia a quién le toca: si alguien lo corrigió a mano, se respeta.
  const espera = de.statusOf(despues)
  const reclamoResuelto = antes !== null && antes.name === de.claimedAt && despues?.name !== antes.name && gestion.status === 'ESPERANDO_COMPANIA'
  if (espera !== de.statusOf(antes) || reclamoResuelto) await sql`update service_case set status = ${espera} where id = ${id}`
}
