// Comentarios del equipo en una póliza, como los ve y escribe el equipo desde la ficha. Por
// `conDatos`: como `broker_app`, a nombre de quien mira, con RLS decidiendo.

import type { PolicyComment } from '@del-campo/db'
import { addPolicyComment, cleanPolicyComment, deletePolicyComment, listPolicyComments, updatePolicyComment } from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import type { Principal } from '../session/admission.ts'
import { esUuid } from './edicion.ts'

export type { PolicyComment }

export type ResultadoDeComentarioDePoliza = 'guardado' | 'vacio' | 'inexistente'

export const MENSAJE_DE_COMENTARIO_DE_POLIZA: Readonly<Record<ResultadoDeComentarioDePoliza, string>> = {
  guardado: 'Guardado.',
  vacio: 'Escribí el comentario (hasta 5.000 caracteres).',
  inexistente: 'Ese comentario ya no está.',
}

export const comentariosDePolizaCon = (conexion: Conexion, principal: Principal, policyId: string): Promise<PolicyComment[]> =>
  esUuid(policyId) ? conDatos(conexion, principal, (tx) => listPolicyComments(tx, policyId)) : Promise.resolve([])

export const comentarPolizaCon = async (conexion: Conexion, principal: Principal, policyId: string, texto: string): Promise<ResultadoDeComentarioDePoliza> => {
  if (!esUuid(policyId)) return 'inexistente'
  const limpio = cleanPolicyComment(texto)
  if (limpio === null) return 'vacio'
  await conDatos(conexion, principal, (tx) => addPolicyComment(tx, policyId, limpio))
  return 'guardado'
}

export const editarComentarioDePolizaCon = async (
  conexion: Conexion,
  principal: Principal,
  policyId: string,
  id: string,
  texto: string,
): Promise<ResultadoDeComentarioDePoliza> => {
  if (!esUuid(policyId) || !esUuid(id)) return 'inexistente'
  const limpio = cleanPolicyComment(texto)
  if (limpio === null) return 'vacio'
  return (await conDatos(conexion, principal, (tx) => updatePolicyComment(tx, policyId, id, limpio))) ? 'guardado' : 'inexistente'
}

export const borrarComentarioDePolizaCon = async (conexion: Conexion, principal: Principal, policyId: string, id: string): Promise<ResultadoDeComentarioDePoliza> => {
  if (!esUuid(policyId) || !esUuid(id)) return 'inexistente'
  return (await conDatos(conexion, principal, (tx) => deletePolicyComment(tx, policyId, id))) ? 'guardado' : 'inexistente'
}

export const comentariosDePoliza = (principal: Principal, policyId: string): Promise<PolicyComment[]> => comentariosDePolizaCon(sql(), principal, policyId)
export const comentarPoliza = (principal: Principal, policyId: string, texto: string): Promise<ResultadoDeComentarioDePoliza> =>
  comentarPolizaCon(sql(), principal, policyId, texto)
export const editarComentarioDePoliza = (principal: Principal, policyId: string, id: string, texto: string): Promise<ResultadoDeComentarioDePoliza> =>
  editarComentarioDePolizaCon(sql(), principal, policyId, id, texto)
export const borrarComentarioDePoliza = (principal: Principal, policyId: string, id: string): Promise<ResultadoDeComentarioDePoliza> =>
  borrarComentarioDePolizaCon(sql(), principal, policyId, id)
