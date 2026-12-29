// Gestión de caución (0075): sus etapas y los datos de la garantía. Corre por `conDatos`, como
// `broker_app`, con RLS decidiendo qué gestiones ve y escribe la persona.

import type { SuretyRequest } from '@del-campo/db'
import { SURETY_STAGE_LABELS, getSuretyRequest, saveSuretyRequest, setSuretyRequirement, skipToSuretyRelease } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import type { Principal } from '../session/admission.ts'

export const ETAPAS_DE_CAUCION = SURETY_STAGE_LABELS

/** Lo que admite cada texto de la garantía, como en la base. */
export const LARGOS_DE_GARANTIA = {
  guaranteeType: 100,
  amount: 200,
  beneficiary: 200,
  beneficiaryTaxId: 20,
  beneficiaryAddress: 300,
  subject: 500,
  term: 200,
  policyNumber: 50,
} as const

export const datosDeGarantia = (principal: Principal, gestionId: string): Promise<SuretyRequest> =>
  conDatos(sql(), principal, (tx) => getSuretyRequest(tx, gestionId))

export const guardarDatosDeGarantia = (principal: Principal, gestionId: string, datos: SuretyRequest): Promise<void> =>
  conDatos(sql(), principal, (tx) => saveSuretyRequest(tx, gestionId, datos))

/** Cumple un requisito, lo marca «No aplica» o lo vuelve a pendiente; la etapa avanza sola. */
export const marcarRequisitoDeCaucion = (
  principal: Principal,
  gestionId: string,
  requisito: string,
  estado: 'CUMPLIDO' | 'NO_APLICA' | 'PENDIENTE',
): Promise<void> => conDatos(sql(), principal, (tx) => setSuretyRequirement(tx, gestionId, requisito, estado))

/** Para una póliza emitida antes de Broker OS: la gestión empieza en Baja. */
export const pasarCaucionABaja = (principal: Principal, gestionId: string): Promise<void> =>
  conDatos(sql(), principal, (tx) => skipToSuretyRelease(tx, gestionId))
