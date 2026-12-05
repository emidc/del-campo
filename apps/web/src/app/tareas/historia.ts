// Cómo se cuenta cada evento de la historia de una tarea, en la ficha y en el panel.

import type { TaskEvent } from '@del-campo/api'
import { ESTADOS_DE_TAREA } from '@del-campo/api'

import { fechaHora } from '@/lib/formato'

import type { RenglonDeHistoria } from './[id]/Historia'

const describir = (evento: TaskEvent): string => {
  switch (evento.kind) {
    case 'ALTA':
      return 'Creó la tarea'
    case 'COMENTARIO':
      return 'Comentario'
    case 'ASIGNACION':
      return `Pasó a ${evento.body ?? 'sin responsable'}`
    case 'ESTADO':
      return `Estado: ${evento.fromStatus === null ? '' : `${ESTADOS_DE_TAREA[evento.fromStatus]} → `}${ESTADOS_DE_TAREA[evento.toStatus ?? 'PENDIENTE']}`
    case 'CAMBIO':
    case 'ACCION':
      return evento.body ?? ''
  }
}

const conCuerpo = (evento: TaskEvent): boolean =>
  evento.body !== null && evento.kind !== 'ASIGNACION' && evento.kind !== 'CAMBIO' && evento.kind !== 'ACCION'

export const renglonesDeHistoria = (eventos: readonly TaskEvent[]): RenglonDeHistoria[] =>
  eventos.map((evento) => ({
    id: evento.id,
    cuando: fechaHora(evento.createdAt),
    autor: evento.authorName ?? 'integrante dado de baja',
    titulo: describir(evento),
    cuerpo: conCuerpo(evento) ? evento.body : null,
  }))
