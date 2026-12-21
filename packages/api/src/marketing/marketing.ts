// La vista Marketing por `conDatos`, como `broker_app`: RLS decide qué clientes entran y
// quién escribe. Lee la cartera una vez y arma las cuatro pestañas con `reglas.ts`.

import type { ConsentChannel, OpportunityKind, OpportunityStatus } from '@del-campo/db'
import {
  CONSENT_CHANNELS,
  OPPORTUNITY_KINDS,
  OPPORTUNITY_STATUSES,
  isDate,
  lastOtherOffer,
  markMoment,
  marketingSnapshot,
  saveConsent,
  saveDoNotContact,
  saveOpportunity,
  saveStrongIncrease,
  todayInMendoza,
} from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import type { Momento } from '../envios/mail.ts'
import { esUuid } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'
import type { Aniversario, Bienvenida, Cumpleanos, EnRiesgo, Oportunidad, Resultados } from './reglas.ts'
import { DIAS_ENTRE_OFERTAS, aniversarios, bienvenidas, cumpleanos, enRiesgo, oportunidades, resultados } from './reglas.ts'

export interface Marketing {
  readonly hoy: string
  readonly umbral: number
  readonly cumpleanos: readonly Cumpleanos[]
  readonly bienvenidas: readonly Bienvenida[]
  readonly aniversarios: readonly Aniversario[]
  readonly oportunidades: readonly Oportunidad[]
  readonly enRiesgo: readonly EnRiesgo[]
  readonly resultados: Resultados
}

export const marketingCon = async (conexion: Conexion, principal: Principal, hoy: string = todayInMendoza()): Promise<Marketing> => {
  const datos = await conDatos(conexion, principal, (tx) => marketingSnapshot(tx, hoy))
  const riesgo = enRiesgo(datos, hoy)
  return {
    hoy,
    umbral: datos.strongIncreasePct,
    cumpleanos: cumpleanos(datos, hoy),
    bienvenidas: bienvenidas(datos, hoy),
    aniversarios: aniversarios(datos, hoy),
    oportunidades: oportunidades(datos, hoy, riesgo),
    enRiesgo: riesgo,
    resultados: resultados(datos, hoy),
  }
}

export const marketing = (principal: Principal): Promise<Marketing> => marketingCon(sql(), principal)

/** `esperar`: al cliente se le ofreció otra cosa hace menos de 60 días. */
export type ResultadoDeMarketing = 'guardado' | 'invalido' | 'inexistente' | 'esperar'

const esTipo = (v: string): v is OpportunityKind => (OPPORTUNITY_KINDS as readonly string[]).includes(v)
const esEstado = (v: string): v is OpportunityStatus => (OPPORTUNITY_STATUSES as readonly string[]).includes(v)
const esCanal = (v: string): v is ConsentChannel => (CONSENT_CHANNELS as readonly string[]).includes(v)

export interface PedidoDeOportunidad {
  readonly partyId: string
  readonly tipo: string
  readonly itemId: string
  readonly estado: string
  readonly motivo: string
  readonly polizaId: string
}

/** Cambia el estado de una oportunidad. Descartar pide el motivo; ganar, la póliza. */
export const seguirOportunidadCon = async (conexion: Conexion, principal: Principal, p: PedidoDeOportunidad): Promise<ResultadoDeMarketing> => {
  if (!esUuid(p.partyId) || !esTipo(p.tipo) || !esEstado(p.estado)) return 'invalido'
  const itemId = p.tipo === 'RIESGO_SIN_TRANSFERIR' ? p.itemId : null
  if (itemId !== null && !esUuid(itemId)) return 'invalido'
  const motivo = p.motivo.replace(/\s+/g, ' ').trim()
  if (p.estado === 'DESCARTADA' && (motivo === '' || motivo.length > 300)) return 'invalido'
  if (p.estado === 'GANADA' && !esUuid(p.polizaId)) return 'invalido'
  const guardado = await conDatos(conexion, principal, async (tx) => {
    if (p.estado === 'OFRECIDA') {
      const otra = await lastOtherOffer(tx, p.partyId, p.tipo as OpportunityKind, itemId)
      if (otra !== null && Date.now() - otra.getTime() < DIAS_ENTRE_OFERTAS * 86_400_000) return 'esperar' as const
    }
    return saveOpportunity(tx, {
      partyId: p.partyId,
      kind: p.tipo as OpportunityKind,
      riskItemId: itemId,
      status: p.estado as OpportunityStatus,
      discardReason: p.estado === 'DESCARTADA' ? motivo : null,
      wonPolicyId: p.estado === 'GANADA' ? p.polizaId : null,
    })
  })
  if (guardado === 'esperar') return 'esperar'
  return guardado ? 'guardado' : 'inexistente'
}

export const seguirOportunidad = (principal: Principal, p: PedidoDeOportunidad): Promise<ResultadoDeMarketing> => seguirOportunidadCon(sql(), principal, p)

/** Guarda el permiso para ofertas: «si», «no» o «» (no se pidió), con canal y fecha. */
export const guardarPermisoCon = async (
  conexion: Conexion,
  principal: Principal,
  partyId: string,
  valor: string,
  canal: string,
  dia: string,
): Promise<ResultadoDeMarketing> => {
  if (!esUuid(partyId) || !['si', 'no', ''].includes(valor)) return 'invalido'
  const consent = valor === '' ? null : valor === 'si'
  if (consent !== null && (!esCanal(canal) || !isDate(dia) || dia > todayInMendoza())) return 'invalido'
  const guardado = await conDatos(conexion, principal, (tx) =>
    saveConsent(tx, partyId, { consent, channel: consent === null ? null : (canal as ConsentChannel), on: consent === null ? null : dia }),
  )
  return guardado ? 'guardado' : 'inexistente'
}

export const guardarPermiso = (principal: Principal, partyId: string, valor: string, canal: string, dia: string): Promise<ResultadoDeMarketing> =>
  guardarPermisoCon(sql(), principal, partyId, valor, canal, dia)

export const noContactarCon = async (conexion: Conexion, principal: Principal, partyId: string, valor: boolean): Promise<ResultadoDeMarketing> => {
  if (!esUuid(partyId)) return 'invalido'
  return (await conDatos(conexion, principal, (tx) => saveDoNotContact(tx, partyId, valor))) ? 'guardado' : 'inexistente'
}

export const noContactar = (principal: Principal, partyId: string, valor: boolean): Promise<ResultadoDeMarketing> =>
  noContactarCon(sql(), principal, partyId, valor)

/** El umbral de «Aumento fuerte», un entero de 1 a 1000. */
export const guardarUmbralCon = async (conexion: Conexion, principal: Principal, valor: string): Promise<ResultadoDeMarketing> => {
  const limpio = valor.replace('%', '').trim()
  if (!/^\d{1,4}$/.test(limpio)) return 'invalido'
  const pct = Number(limpio)
  if (pct < 1 || pct > 1000) return 'invalido'
  return (await conDatos(conexion, principal, (tx) => saveStrongIncrease(tx, pct))) ? 'guardado' : 'inexistente'
}

export const guardarUmbral = (principal: Principal, valor: string): Promise<ResultadoDeMarketing> => guardarUmbralCon(sql(), principal, valor)

/** Registra un cumpleaños o una bienvenida hechos por otro medio: sale de la lista. */
export const marcarMomentoCon = async (conexion: Conexion, principal: Principal, polizaId: string, momento: Momento): Promise<ResultadoDeMarketing> => {
  if (!esUuid(polizaId)) return 'invalido'
  return (await conDatos(conexion, principal, (tx) => markMoment(tx, polizaId, momento))) ? 'guardado' : 'inexistente'
}

export const marcarMomento = (principal: Principal, polizaId: string, momento: Momento): Promise<ResultadoDeMarketing> =>
  marcarMomentoCon(sql(), principal, polizaId, momento)
