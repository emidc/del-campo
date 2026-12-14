// Calendario interno del equipo: los eventos que ve todo el equipo y, para quien mira, sus
// tareas con fecha. Como toda consulta de Broker OS, corren por `conDatos`.

import type { TaskSummary, TeamEvent, TeamEventInput } from '@del-campo/db'
import { createTeamEvent, deleteTeamEvent, getTeamEvent, listMyUpcomingTeamEvents, listTasks, listTeamEvents, updateTeamEvent } from '@del-campo/db'

import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import type { Principal } from '../session/admission.ts'

export interface MesDelCalendario {
  readonly eventos: readonly TeamEvent[]
  /** Las tareas sin hacer de quien mira que vencen entre `desde` y `hasta`. */
  readonly tareas: readonly TaskSummary[]
}

/** Lo que muestra el calendario entre `desde` y `hasta` (`YYYY-MM-DD`, inclusive). */
export const calendario = (principal: Principal, desde: string, hasta: string): Promise<MesDelCalendario> =>
  conDatos(sql(), principal, async (tx) => {
    const [eventos, mias] = await Promise.all([listTeamEvents(tx, desde, hasta), listTasks(tx, { onlyMine: true })])
    const tareas = mias.filter((t) => t.dueDate !== null && t.dueDate >= desde && t.dueDate <= hasta)
    return { eventos, tareas }
  })

export const eventoDelEquipo = (principal: Principal, id: string): Promise<TeamEvent | null> =>
  conDatos(sql(), principal, (tx) => getTeamEvent(tx, id))

/** Los próximos eventos a los que invitaron a quien mira, para Inicio. */
export const misProximosEventos = (principal: Principal, hoy: string): Promise<TeamEvent[]> =>
  conDatos(sql(), principal, (tx) => listMyUpcomingTeamEvents(tx, hoy))

export const crearEventoDelEquipo = (principal: Principal, evento: TeamEventInput): Promise<string> =>
  conDatos(sql(), principal, (tx) => createTeamEvent(tx, evento))

export const editarEventoDelEquipo = (principal: Principal, id: string, evento: TeamEventInput): Promise<void> =>
  conDatos(sql(), principal, (tx) => updateTeamEvent(tx, id, evento))

export const borrarEventoDelEquipo = (principal: Principal, id: string): Promise<void> =>
  conDatos(sql(), principal, (tx) => deleteTeamEvent(tx, id))
