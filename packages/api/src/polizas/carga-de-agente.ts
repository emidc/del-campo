// Qué agente cargó la póliza o creó la tarea, como lo muestran sus fichas.

import type { AgentOrigin, PolicyAgentLoad } from '@del-campo/db'
import { getPolicyAgentLoad, getTaskAgentOrigin } from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import type { Principal } from '../session/admission.ts'
import { esUuid } from './edicion.ts'

export type { AgentOrigin, PolicyAgentLoad }

export const cargaDeAgenteCon = (conexion: Conexion, principal: Principal, policyId: string): Promise<PolicyAgentLoad | null> =>
  esUuid(policyId) ? conDatos(conexion, principal, (tx) => getPolicyAgentLoad(tx, policyId)) : Promise.resolve(null)

export const cargaDeAgente = (principal: Principal, policyId: string): Promise<PolicyAgentLoad | null> => cargaDeAgenteCon(sql(), principal, policyId)

/** Qué agente creó la tarea; `null` si la creó una persona. */
export const origenDeTareaCon = (conexion: Conexion, principal: Principal, taskId: string): Promise<AgentOrigin | null> =>
  esUuid(taskId) ? conDatos(conexion, principal, (tx) => getTaskAgentOrigin(tx, taskId)) : Promise.resolve(null)

export const origenDeTarea = (principal: Principal, taskId: string): Promise<AgentOrigin | null> => origenDeTareaCon(sql(), principal, taskId)
