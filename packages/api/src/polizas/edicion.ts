// Pólizas editables desde la app: edición por campo, renovación, refacturación, borrado
// definitivo y vencimiento automático. Como toda escritura de Broker OS, corre por
// `conDatos`: como `broker_app`, a nombre de quien actúa, con RLS decidiendo y en una sola
// transacción. El vencimiento corre fuera de la sesión, con la conexión de la app.

import type {
  DeleteBlocker,
  EditResult,
  EndorsementEdit,
  NewPolicyInput,
  PolicyEdit,
  PolicyField,
  PolicyTerms,
  RebillingInput,
  RebillingResult,
  RenewResult,
  RenewalInput,
  RenewalOutcome,
} from '@del-campo/db'
import {
  ENDORSEMENT_KINDS,
  POLICY_FIELDS,
  cancelOption,
  createPolicy,
  deletePolicy,
  effectiveStatus,
  expirePolicies,
  inForce,
  isPolicyField,
  nextEndorsementNumber,
  registerRebilling,
  renewPolicy,
  setEndorsementPayment,
  setPolicyCancelled,
  setRenewalOutcome,
  todayInMendoza,
  updateEndorsement,
  updatePolicy,
  updatePolicyField,
} from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import { conDatos } from '../acceso/datos.ts'
import { jobDenial } from '../comunicacion/entrada.ts'
import { sql } from '../db.ts'
import type { Principal } from '../session/admission.ts'

export type { DeleteBlocker, EditResult, EndorsementEdit, NewPolicyInput, PolicyEdit, PolicyField, PolicyTerms, RebillingInput, RebillingResult, RenewResult, RenewalInput, RenewalOutcome }
export { ENDORSEMENT_KINDS, POLICY_FIELDS, cancelOption, effectiveStatus, inForce as enVigencia, isPolicyField, todayInMendoza }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const esUuid = (valor: string): boolean => UUID.test(valor)

/** Cómo se nombra cada vínculo que impide borrar. */
export const BLOQUEOS: Readonly<Record<DeleteBlocker, string>> = {
  POLIZAS: 'pólizas',
  GESTIONES: 'gestiones',
  TAREAS: 'tareas',
}

/** «Tiene gestiones y tareas vinculadas.» */
export const describirBloqueos = (bloqueos: readonly DeleteBlocker[]): string => {
  const nombres = bloqueos.map((b) => BLOQUEOS[b])
  const lista = nombres.length <= 1 ? (nombres[0] ?? '') : `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1) ?? ''}`
  return `Tiene ${lista} vinculadas.`
}

export const editarCampoDePolizaCon = (
  conexion: Conexion,
  principal: Principal,
  policyId: string,
  campo: PolicyField,
  valor: string,
): Promise<EditResult> =>
  esUuid(policyId)
    ? conDatos(conexion, principal, (tx) => updatePolicyField(tx, policyId, campo, valor))
    : Promise.resolve({ kind: 'not_found' })

export const renovarPolizaCon = (conexion: Conexion, principal: Principal, datos: RenewalInput): Promise<RenewResult> =>
  esUuid(datos.previousPolicyId) && esUuid(datos.insurerId)
    ? conDatos(conexion, principal, (tx) => renewPolicy(tx, datos))
    : Promise.resolve({ kind: 'invalid', message: 'Elegí la compañía.' })

export const crearPolizaCon = (conexion: Conexion, principal: Principal, datos: NewPolicyInput): Promise<RenewResult> =>
  esUuid(datos.holderPartyId) && esUuid(datos.insurerId)
    ? conDatos(conexion, principal, (tx) => createPolicy(tx, datos))
    : Promise.resolve({ kind: 'invalid', message: 'Falta el tomador o la compañía.' })

export const siguienteEndosoCon = (conexion: Conexion, principal: Principal, policyId: string): Promise<number> =>
  esUuid(policyId) ? conDatos(conexion, principal, (tx) => nextEndorsementNumber(tx, policyId)) : Promise.resolve(1)

export const refacturarCon = (conexion: Conexion, principal: Principal, datos: RebillingInput): Promise<RebillingResult> =>
  esUuid(datos.policyId)
    ? conDatos(conexion, principal, (tx) => registerRebilling(tx, datos))
    : Promise.resolve({ kind: 'not_found' })

export const editarEndosoCon = (conexion: Conexion, principal: Principal, datos: EndorsementEdit): Promise<EditResult> =>
  esUuid(datos.policyId) && esUuid(datos.endorsementId)
    ? conDatos(conexion, principal, (tx) => updateEndorsement(tx, datos))
    : Promise.resolve({ kind: 'not_found' })

export const editarPolizaCon = (conexion: Conexion, principal: Principal, datos: PolicyEdit): Promise<EditResult> =>
  esUuid(datos.policyId)
    ? conDatos(conexion, principal, (tx) => updatePolicy(tx, datos))
    : Promise.resolve({ kind: 'not_found' })

export const pagoDeEndosoCon = (
  conexion: Conexion,
  principal: Principal,
  policyId: string,
  endorsementId: string,
  valor: string,
): Promise<EditResult> =>
  esUuid(policyId) && esUuid(endorsementId)
    ? conDatos(conexion, principal, (tx) => setEndorsementPayment(tx, policyId, endorsementId, valor))
    : Promise.resolve({ kind: 'not_found' })

/** Anula la póliza o deshace la anulación, con la fecha de hoy en Mendoza. */
export const anularPolizaCon = (
  conexion: Conexion,
  principal: Principal,
  policyId: string,
  deshacer: boolean,
  hoy: string = todayInMendoza(),
): Promise<EditResult> =>
  esUuid(policyId)
    ? conDatos(conexion, principal, (tx) => setPolicyCancelled(tx, policyId, hoy, deshacer))
    : Promise.resolve({ kind: 'not_found' })

/** Desde Renovaciones: la póliza pasa a Anulada o a No se renueva, o vuelve atrás. */
export const estadoDeRenovacionCon = (
  conexion: Conexion,
  principal: Principal,
  policyId: string,
  estado: RenewalOutcome,
  hoy: string = todayInMendoza(),
): Promise<EditResult> =>
  esUuid(policyId)
    ? conDatos(conexion, principal, (tx) => setRenewalOutcome(tx, policyId, estado, hoy))
    : Promise.resolve({ kind: 'not_found' })

export const eliminarPolizaCon = (conexion: Conexion, principal: Principal, policyId: string): Promise<DeleteBlocker[]> =>
  conDatos(conexion, principal, (tx) => deletePolicy(tx, policyId))

export const editarCampoDePoliza = (principal: Principal, policyId: string, campo: PolicyField, valor: string): Promise<EditResult> =>
  editarCampoDePolizaCon(sql(), principal, policyId, campo, valor)
export const renovarPoliza = (principal: Principal, datos: RenewalInput): Promise<RenewResult> => renovarPolizaCon(sql(), principal, datos)
export const siguienteEndoso = (principal: Principal, policyId: string): Promise<number> => siguienteEndosoCon(sql(), principal, policyId)
export const refacturar = (principal: Principal, datos: RebillingInput): Promise<RebillingResult> => refacturarCon(sql(), principal, datos)
export const editarEndoso = (principal: Principal, datos: EndorsementEdit): Promise<EditResult> => editarEndosoCon(sql(), principal, datos)
export const pagoDeEndoso = (principal: Principal, policyId: string, endorsementId: string, valor: string): Promise<EditResult> =>
  pagoDeEndosoCon(sql(), principal, policyId, endorsementId, valor)
export const editarPoliza = (principal: Principal, datos: PolicyEdit): Promise<EditResult> => editarPolizaCon(sql(), principal, datos)
export const anularPoliza = (principal: Principal, policyId: string, deshacer: boolean): Promise<EditResult> =>
  anularPolizaCon(sql(), principal, policyId, deshacer)
export const estadoDeRenovacion = (principal: Principal, policyId: string, estado: RenewalOutcome): Promise<EditResult> =>
  estadoDeRenovacionCon(sql(), principal, policyId, estado)
export const eliminarPoliza = (principal: Principal, policyId: string): Promise<DeleteBlocker[]> =>
  eliminarPolizaCon(sql(), principal, policyId)

/**
 * Vencimiento automático. Vercel la llama todos los días a las 03:00 UTC, que son las
 * 00:00 de Mendoza (Argentina no tiene horario de verano). Exige `CRON_SECRET`.
 */
export const tareaDeVencimiento = async (
  request: Request,
  env: Readonly<Record<string, string | undefined>> = process.env,
  conexion: () => Conexion = sql,
  ahora: () => Date = () => new Date(),
): Promise<Response> => {
  const denied = jobDenial(request, env)
  if (denied !== null) return denied
  const hoy = todayInMendoza(ahora())
  const vencidas = await expirePolicies(conexion(), hoy)
  await conexion()`
    insert into audit_event (actor_user_id, origin, action, object_type, object_id, outcome)
    values (null, 'worker', 'policy.expire', null, ${String(vencidas)}, 'ok')`
  return new Response(JSON.stringify({ hoy, vencidas }), { headers: { 'content-type': 'application/json' } })
}
