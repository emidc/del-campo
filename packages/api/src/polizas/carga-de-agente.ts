// Quién cargó la póliza cuando la cargó un agente, como lo muestra la ficha.

import type { PolicyAgentLoad } from '@del-campo/db'
import { getPolicyAgentLoad } from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import type { Principal } from '../session/admission.ts'
import { esUuid } from './edicion.ts'

export type { PolicyAgentLoad }

export const cargaDeAgenteCon = (conexion: Conexion, principal: Principal, policyId: string): Promise<PolicyAgentLoad | null> =>
  esUuid(policyId) ? conDatos(conexion, principal, (tx) => getPolicyAgentLoad(tx, policyId)) : Promise.resolve(null)

export const cargaDeAgente = (principal: Principal, policyId: string): Promise<PolicyAgentLoad | null> => cargaDeAgenteCon(sql(), principal, policyId)
