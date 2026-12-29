// La pestaña Asignaciones: lo que te pidieron, lo que pediste y lo que ya está.

import type { TaskAssignment } from '@del-campo/api'

import { normalizar } from './filtros.ts'

export type GrupoDeAsignaciones = 'mias' | 'pedidas' | 'listas'

export const GRUPOS_DE_ASIGNACIONES: Readonly<
  Record<GrupoDeAsignaciones, { readonly etiqueta: string; readonly vacio: string; readonly entra: (a: TaskAssignment) => boolean }>
> = {
  mias: { etiqueta: 'Te pidieron', vacio: 'No tenés asignaciones pendientes.', entra: (a) => a.status === 'PENDIENTE' && a.assignedToMe },
  pedidas: {
    etiqueta: 'Pediste',
    vacio: 'No hay nada pendiente de lo que pediste.',
    entra: (a) => a.status === 'PENDIENTE' && !a.assignedToMe,
  },
  listas: { etiqueta: 'Listas', vacio: 'Todavía no hay asignaciones listas.', entra: (a) => a.status === 'HECHA' },
}

export const leerGrupo = (valor: string | undefined): GrupoDeAsignaciones => (valor === 'pedidas' || valor === 'listas' ? valor : 'mias')

export const filtrarAsignaciones = (lista: readonly TaskAssignment[], q: string): TaskAssignment[] =>
  lista.filter((a) =>
    normalizar([a.description, a.originTitle, a.partyName, a.assignedName, a.requestedByName].filter((v) => v !== null).join(' ')).includes(normalizar(q)),
  )
