// Siniestros como sección propia (0053). Como toda consulta de Broker OS, corren por
// `conDatos`: como `broker_app`, con el principal declarado y RLS decidiendo el alcance.

import type {
  ClaimCurrency,
  ClaimData,
  ClaimDetail,
  ClaimEventType,
  ClaimFilter,
  ClaimLitigation,
  ClaimPage,
  ClaimRecord,
  ClaimScope,
  ClaimSummary,
  NewClaim,
} from '@del-campo/db'
import {
  CLAIM_EVENT_TYPES,
  CLAIM_EVENT_TYPE_LABELS,
  claimTitle,
  cleanClaimDriveFolder,
  closeClaim,
  createClaim,
  getClaim,
  getClaimRecord,
  isClaimEventType,
  listClaimRisks,
  listClaims,
  setClaimLitigation,
  setClaimRequirementNotApplicable,
  updateClaim,
} from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import type { Principal } from '../session/admission.ts'

export type {
  ClaimCurrency,
  ClaimData,
  ClaimDetail,
  ClaimEventType,
  ClaimFilter,
  ClaimLitigation,
  ClaimPage,
  ClaimRecord,
  ClaimScope,
  ClaimSummary,
  NewClaim,
}
export { CLAIM_EVENT_TYPES, claimTitle }

/** La URL de una carpeta de Drive; `null` si está vacía, `undefined` si no es una carpeta. */
export const carpetaDeSiniestro = cleanClaimDriveFolder

export const TIPOS_DE_SINIESTRO = CLAIM_EVENT_TYPE_LABELS
export const esTipoDeSiniestro = isClaimEventType

export const siniestros = async (principal: Principal, filtro: ClaimFilter = {}): Promise<ClaimPage> =>
  conDatos(sql(), principal, (ejecutor) => listClaims(ejecutor, filtro))

export const siniestro = async (principal: Principal, id: string): Promise<ClaimDetail | null> =>
  conDatos(sql(), principal, (ejecutor) => getClaim(ejecutor, id))

export const riesgosDeSiniestro = async (principal: Principal): Promise<string[]> =>
  conDatos(sql(), principal, (ejecutor) => listClaimRisks(ejecutor))

export const denunciarSiniestro = async (principal: Principal, nuevo: NewClaim): Promise<string> =>
  conDatos(sql(), principal, (ejecutor) => createClaim(ejecutor, nuevo))

export const guardarDatosDeSiniestro = async (principal: Principal, id: string, datos: ClaimData): Promise<void> =>
  conDatos(sql(), principal, (ejecutor) => updateClaim(ejecutor, id, datos))

/** Pasa el siniestro a juicio o mediación, corrige sus datos o, con `null`, lo saca. */
export const guardarJuicio = async (principal: Principal, id: string, juicio: ClaimLitigation | null): Promise<void> =>
  conDatos(sql(), principal, (ejecutor) => setClaimLitigation(ejecutor, id, juicio))

export const marcarNoAplica = async (principal: Principal, requisito: string, noAplica: boolean): Promise<void> =>
  conDatos(sql(), principal, (ejecutor) => setClaimRequirementNotApplicable(ejecutor, requisito, noAplica))

export const cerrarSiniestro = async (
  principal: Principal,
  id: string,
  resultado: string,
  montoLiquidado: string | null,
): Promise<void> => conDatos(sql(), principal, (ejecutor) => closeClaim(ejecutor, id, resultado, montoLiquidado))

export const siniestralidad = async (
  principal: Principal,
  de: { readonly partyId?: string; readonly policyId?: string },
  desde: string,
): Promise<ClaimRecord> => conDatos(sql(), principal, (ejecutor) => getClaimRecord(ejecutor, de, desde))

/** «3 siniestros en los últimos 3 años: choque (2), cristales (1)». Sin siniestros, `null`. */
export const resumenDeSiniestralidad = (r: ClaimRecord, anios: number): string | null => {
  if (r.total === 0) return null
  const plural = (n: number, uno: string, varios: string): string => `${String(n)} ${n === 1 ? uno : varios}`
  if (r.recent === 0) return `${plural(r.total, 'siniestro', 'siniestros')} en total, ninguno en los últimos ${String(anios)} años`
  const tipos = r.recentByType
    .map((t) => `${(t.eventType === null ? 'sin tipo' : CLAIM_EVENT_TYPE_LABELS[t.eventType]).toLowerCase()} (${String(t.count)})`)
    .join(', ')
  const total = r.total > r.recent ? `; ${String(r.total)} en total` : ''
  return `${plural(r.recent, 'siniestro', 'siniestros')} en los últimos ${String(anios)} años: ${tipos}${total}`
}
