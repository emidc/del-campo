// Cómo se cuenta cada evento de la historia de una tarea, en la ficha y en el panel.

import type { TaskEvent, TeamMemberProfile } from '@del-campo/api'
import { ESTADOS_DE_TAREA } from '@del-campo/api'

import { cuandoFue } from '../siniestros/senales.ts'

export interface RenglonDeHistoria {
  readonly id: string
  readonly cuando: string
  readonly autor: string
  /** El integrante, para su foto; `undefined` si se dio de baja. */
  readonly integrante: TeamMemberProfile | undefined
  /** Lo que hizo, después del nombre: «creó la tarea»; vacío en una nota. */
  readonly que: string
  readonly cuerpo: string | null
}

const describir = (evento: TaskEvent): string => {
  switch (evento.kind) {
    case 'ALTA':
      return 'creó la tarea'
    case 'COMENTARIO':
      return ''
    case 'ASIGNACION':
      return evento.body === null ? 'la dejó sin responsable' : `se la pasó a ${evento.body}`
    case 'ESTADO':
      return evento.toStatus === 'HECHA'
        ? 'la marcó hecha'
        : evento.fromStatus === 'HECHA'
          ? 'la reabrió'
          : `la pasó a «${ESTADOS_DE_TAREA[evento.toStatus ?? 'PENDIENTE']}»`
    case 'CAMBIO':
    case 'ACCION':
      return `· ${evento.body ?? ''}`
  }
}

const conCuerpo = (evento: TaskEvent): boolean =>
  evento.body !== null && evento.kind !== 'ASIGNACION' && evento.kind !== 'CAMBIO' && evento.kind !== 'ACCION'

const MENDOZA = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Argentina/Mendoza', dateStyle: 'short', timeStyle: 'short' })

/** La marca de Postgres (`2026-12-13 21:56:06.62+00`) como día y hora de Mendoza. */
const enMendoza = (marca: string): string => {
  const cuando = new Date(marca.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'))
  return Number.isNaN(cuando.getTime()) ? marca : MENDOZA.format(cuando)
}

/** Lo más nuevo primero. */
export const renglonesDeHistoria = (
  eventos: readonly TaskEvent[],
  integrantes: readonly TeamMemberProfile[],
  hoy: string,
): RenglonDeHistoria[] =>
  [...eventos].reverse().map((evento) => ({
    id: evento.id,
    cuando: cuandoFue(enMendoza(evento.createdAt), hoy),
    autor: evento.authorName ?? 'integrante dado de baja',
    integrante: integrantes.find((i) => i.email === evento.authorEmail),
    que: describir(evento),
    cuerpo: conCuerpo(evento) ? evento.body : null,
  }))
