// Cauciones y sus bajas (0075 y 0076): las etapas y los datos de la garantía. Corre por `conDatos`, como
// `broker_app`, con RLS decidiendo qué gestiones ve y escribe la persona.

import type { EndingSurety, SuretyRelease, SuretyRequest } from '@del-campo/db'
import {
  SURETY_RELEASE_STAGE_LABELS,
  SURETY_STAGE_LABELS,
  getSuretyRequest,
  listEndingSureties,
  postponeSuretyEnd,
  saveSuretyRequest,
  setSuretyRequirement,
  startSuretyRelease,
  suretyReleaseOf,
} from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import type { Principal } from '../session/admission.ts'

export const ETAPAS_DE_CAUCION = SURETY_STAGE_LABELS
export const ETAPAS_DE_BAJA = SURETY_RELEASE_STAGE_LABELS

/** Con cuánta anticipación se avisa que está por terminar la obligación de una caución. */
export const DIAS_DE_AVISO_DE_BAJA = 30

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

/** Las cauciones entregadas, sin baja, cuya obligación ya terminó o termina en los próximos días. */
export const caucionesPorTerminar = (principal: Principal, hoy: string): Promise<EndingSurety[]> => {
  const hasta = new Date(Date.parse(`${hoy}T00:00:00Z`) + DIAS_DE_AVISO_DE_BAJA * 86_400_000).toISOString().slice(0, 10)
  return conDatos(sql(), principal, (tx) => listEndingSureties(tx, hasta))
}

export const bajaDeCaucion = (principal: Principal, gestionId: string): Promise<SuretyRelease> =>
  conDatos(sql(), principal, (tx) => suretyReleaseOf(tx, gestionId))

/** Inicia la baja con los datos de la caución y devuelve su id; si ya existía, el de esa. */
export const iniciarBajaDeCaucion = (principal: Principal, gestionId: string): Promise<string> =>
  conDatos(sql(), principal, (tx) => startSuretyRelease(tx, gestionId))

export const prorrogarCaucion = (principal: Principal, gestionId: string, fin: string): Promise<void> =>
  conDatos(sql(), principal, (tx) => postponeSuretyEnd(tx, gestionId, fin))
