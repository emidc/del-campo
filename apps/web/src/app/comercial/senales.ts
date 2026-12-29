// Cómo se ve una oportunidad en las listas: cuándo toca, si está en pausa y qué la frena.

import type { CommercialChannel, CommercialOrigin, Opportunity } from '@del-campo/api'
import { commercialStage, cotizacionVencida, diaMes, sinRespuesta } from '@del-campo/api'

import { diasEntre } from '../siniestros/senales'

export const ORIGENES: Readonly<Record<CommercialOrigin, string>> = {
  REFERIDO: 'Referido',
  CLIENTE: 'Cliente actual',
  CAMPANA: 'Campaña',
  WEB: 'Página web',
  INSTAGRAM: 'Instagram',
}

export const CANALES: Readonly<Record<CommercialChannel, string>> = {
  WHATSAPP: 'WhatsApp',
  LLAMADA: 'Llamada',
  MAIL: 'Mail',
  VISITA: 'Visita',
  REUNION: 'Reunión',
}

export const MOTIVOS_DE_PAUSA = ['Vence la póliza actual', 'Temporada', 'Presupuesto', 'Decisión de un socio', 'Sin respuesta'] as const
export const MOTIVOS_DE_PERDIDA = [
  'Precio',
  'Poca diferencia de precio',
  'Conforme con la actual',
  'La compañía no la toma',
  'Otro productor',
  'Sin respuesta',
] as const

export const dias = (o: Pick<Opportunity, 'nextContactOn'>, hoy: string): number => diasEntre(hoy, o.nextContactOn)

/** Vuelve sola: el día del próximo contacto ya no está en pausa. */
export const enPausa = (o: Opportunity, hoy: string): boolean => o.closedOn === null && o.pauseReason !== null && o.nextContactOn > hoy
export const activa = (o: Opportunity, hoy: string): boolean => o.closedOn === null && !enPausa(o, hoy)

export type Urgencia = 'VENCIDO' | 'POR_VENCER' | null
export const urgencia = (o: Opportunity, hoy: string): Urgencia => {
  if (!activa(o, hoy)) return null
  const faltan = dias(o, hoy)
  return faltan < 0 ? 'VENCIDO' : faltan === 0 ? 'POR_VENCER' : null
}

export const cuando = (o: Pick<Opportunity, 'nextContactOn'>, hoy: string): string => {
  const faltan = dias(o, hoy)
  if (faltan < 0) return `Atrasado ${String(-faltan)} d`
  if (faltan === 0) return 'Hoy'
  if (faltan === 1) return 'Mañana'
  return o.nextContactOn.slice(0, 4) === hoy.slice(0, 4) || faltan < 180 ? diaMes(o.nextContactOn) : `${diaMes(o.nextContactOn)}/${o.nextContactOn.slice(0, 4)}`
}

/** Las que más necesitan una charla: atrasadas, sin respuesta, en Cierre o Propuesta, en Cotización. */
export const paraRevisar = (oportunidades: readonly Opportunity[], hoy: string): string[] => {
  const peso = (o: Opportunity): number => {
    if (dias(o, hoy) < 0) return 0
    if (sinRespuesta(o) || cotizacionVencida(o, hoy)) return 1
    const etapa = commercialStage(o)
    return etapa === 'PROPUESTA' || etapa === 'CIERRE' ? 2 : etapa === 'COTIZACION' ? 3 : 9
  }
  return oportunidades
    .filter((o) => activa(o, hoy) && peso(o) < 9)
    .sort((a, b) => peso(a) - peso(b) || a.nextContactOn.localeCompare(b.nextContactOn))
    .slice(0, 5)
    .map((o) => o.id)
}

