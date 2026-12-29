// Las asignaciones de una tarea o de una gestión, con lo que el panel y la ficha muestran de cada una.

import type { TaskAction } from '@del-campo/api'

import { vencimientoDeFecha } from '../gestiones/senales'
import type { AsignacionDeTarea } from './Asignaciones'
import { chipDeVencimiento } from './ChipDeVencimiento'
import { diaDeCierre } from './filtros'

export const asignacionesDeTarea = (acciones: readonly TaskAction[], hoy: string): AsignacionDeTarea[] =>
  acciones.map((a) => ({
    ...a,
    vence: a.dueDate === null || a.status === 'HECHA' ? null : chipDeVencimiento(vencimientoDeFecha(a.dueDate, hoy)),
    hechaEl: a.doneAt === null ? null : diaDeCierre(a.doneAt),
  }))
