// Gestión comercial (0073). Como toda consulta de Broker OS, corren por `conDatos`: como
// `broker_app`, con el principal declarado y RLS decidiendo el alcance.

import type {
  CommercialReview,
  NewContact,
  NewOpportunity,
  NewProspect,
  Opportunity,
  OpportunityDetail,
  SentMessage,
  StageChange,
} from '@del-campo/db'
import {
  answerProposal,
  createOpportunity,
  createProspect,
  getCommercialReview,
  getOpportunity,
  listOpportunities,
  loseOpportunity,
  pauseOpportunity,
  recordCommercialContact,
  recordCommercialMessage,
  reopenOpportunity,
  resumeOpportunity,
  saveCommercialReview,
  setCommercialRequirement,
  updateProposal,
} from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import type { Principal } from '../session/admission.ts'

/** El lunes de la semana de un día. */
export const lunesDe = (dia: string): string => {
  const d = new Date(`${dia}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

export const oportunidades = (principal: Principal): Promise<Opportunity[]> => conDatos(sql(), principal, (tx) => listOpportunities(tx))

export const oportunidad = (principal: Principal, id: string): Promise<OpportunityDetail | null> =>
  conDatos(sql(), principal, (tx) => getOpportunity(tx, id))

/** Los datos de alguien que todavía no está en Broker OS: queda como prospecto. */
export type ProspectoNuevo = Pick<NewProspect, 'kind' | 'name' | 'lastName' | 'phone' | 'email' | 'origin'>

export type OportunidadCreada = { readonly ok: true; readonly id: string } | { readonly ok: false; readonly error: string }

/** Crea la oportunidad y, si hace falta, el prospecto, en la misma transacción. */
export const crearOportunidad = (
  principal: Principal,
  quien: { readonly partyId: string } | { readonly nuevo: ProspectoNuevo },
  datos: Omit<NewOpportunity, 'partyId'>,
): Promise<OportunidadCreada> =>
  conDatos(sql(), principal, async (tx) => {
    let partyId: string
    if ('partyId' in quien) partyId = quien.partyId
    else {
      const creado = await createProspect(tx, { ...quien.nuevo, identifier: '', driveFolderUrl: '' })
      if (creado.kind === 'invalid') return { ok: false, error: creado.message }
      partyId = creado.partyId
    }
    return { ok: true, id: await createOpportunity(tx, { ...datos, partyId }) }
  })

export const marcarRequisitoComercial = (
  principal: Principal,
  id: string,
  requisito: string,
  a: Parameters<typeof setCommercialRequirement>[3],
  hoy: string,
): Promise<StageChange> => conDatos(sql(), principal, (tx) => setCommercialRequirement(tx, id, requisito, a, hoy))

export const anotarContacto = (principal: Principal, id: string, contacto: NewContact): Promise<StageChange> =>
  conDatos(sql(), principal, (tx) => recordCommercialContact(tx, id, contacto))

export const anotarMensaje = (principal: Principal, id: string, mensaje: SentMessage): Promise<StageChange> =>
  conDatos(sql(), principal, (tx) => recordCommercialMessage(tx, id, mensaje))

export const responderPropuesta = (principal: Principal, id: string, respuesta: 'ACEPTO' | 'AJUSTE', hoy: string): Promise<StageChange> =>
  conDatos(sql(), principal, (tx) => answerProposal(tx, id, respuesta, hoy))

export const pausarOportunidad = (principal: Principal, id: string, motivo: string, hasta: string): Promise<void> =>
  conDatos(sql(), principal, (tx) => pauseOpportunity(tx, id, motivo, hasta))

export const retomarOportunidad = (principal: Principal, id: string, hoy: string): Promise<void> =>
  conDatos(sql(), principal, (tx) => resumeOpportunity(tx, id, hoy))

export const perderOportunidad = (principal: Principal, id: string, motivo: string, volver: string | null): Promise<void> =>
  conDatos(sql(), principal, (tx) => loseOpportunity(tx, id, motivo, volver))

export const reabrirOportunidad = (principal: Principal, id: string, hoy: string): Promise<void> =>
  conDatos(sql(), principal, (tx) => reopenOpportunity(tx, id, hoy))

export const cambiarPropuesta = (principal: Principal, id: string, cambio: Parameters<typeof updateProposal>[2]): Promise<void> =>
  conDatos(sql(), principal, (tx) => updateProposal(tx, id, cambio))

export const revisionComercial = (principal: Principal, hoy: string): Promise<CommercialReview> =>
  conDatos(sql(), principal, (tx) => getCommercialReview(tx, lunesDe(hoy)))

export const guardarRevisionComercial = (principal: Principal, hoy: string, cambio: Parameters<typeof saveCommercialReview>[2]): Promise<void> =>
  conDatos(sql(), principal, (tx) => saveCommercialReview(tx, lunesDe(hoy), cambio))
