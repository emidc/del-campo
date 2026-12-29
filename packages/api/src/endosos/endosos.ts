// Gestión de endoso en tres pasos (0078). Corre por `conDatos`, como `broker_app`, con RLS
// decidiendo qué gestiones ve y escribe la persona.

import { ENDORSEMENT_STAGE_LABELS, getRequestNumber, saveRequestNumber, setEndorsementRequirement } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import type { Principal } from '../session/admission.ts'

export const PASOS_DE_ENDOSO = ENDORSEMENT_STAGE_LABELS

/** Lo que admite el número de solicitud, como en la base. */
export const LARGO_DE_SOLICITUD = 50

export const marcarPasoDeEndoso = (principal: Principal, gestionId: string, requisito: string, estado: 'CUMPLIDO' | 'PENDIENTE'): Promise<void> =>
  conDatos(sql(), principal, (tx) => setEndorsementRequirement(tx, gestionId, requisito, estado))

export const numeroDeSolicitud = (principal: Principal, gestionId: string): Promise<string | null> =>
  conDatos(sql(), principal, (tx) => getRequestNumber(tx, gestionId))

export const guardarNumeroDeSolicitud = (principal: Principal, gestionId: string, numero: string): Promise<void> =>
  conDatos(sql(), principal, (tx) => saveRequestNumber(tx, gestionId, numero))
