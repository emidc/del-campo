import type { TeamMemberProfile } from '@del-campo/api'
import { TEAM_EVENT_KINDS, TIPOS_DE_EVENTO } from '@del-campo/api'

export const opcionesDeTipo = TEAM_EVENT_KINDS.map((t) => ({ valor: t, etiqueta: TIPOS_DE_EVENTO[t] }))

export const opcionesDeIntegrantes = (equipo: readonly TeamMemberProfile[]) =>
  equipo.map((i) => ({ userId: i.userId, nombre: i.name === '' ? i.email : i.name }))
