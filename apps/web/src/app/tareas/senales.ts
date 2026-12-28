// Lo que la vista de Tareas calcula para mostrar: cómo viene el vencimiento, los grupos por
// fecha, los filtros con número y las fechas de los atajos. Funciones puras, para probarlas.

import type { TaskSummary } from '@del-campo/api'

import { vencimientoDeFecha, type Vencimiento } from '../gestiones/senales.ts'
import { diasEntre } from '../siniestros/senales.ts'

type ConFecha = Pick<TaskSummary, 'dueDate' | 'status'>

/** Cómo viene el vencimiento de una tarea; `null` si no tiene fecha o ya está hecha. */
export const vencimientoDeTarea = (t: ConFecha, hoy: string): Vencimiento | null =>
  t.dueDate === null || t.status === 'HECHA' ? null : vencimientoDeFecha(t.dueDate, hoy)

/** La urgencia, para la franja de la fila. */
export const urgenciaDeTarea = (t: ConFecha, hoy: string): 'VENCIDO' | 'POR_VENCER' | null => {
  const tipo = vencimientoDeTarea(t, hoy)?.tipo
  return tipo === 'VENCIDA' ? 'VENCIDO' : tipo === 'POR_VENCER' ? 'POR_VENCER' : null
}

export type ClaveDeGrupo = 'VENCIDAS' | 'HOY' | 'SEMANA' | 'DESPUES' | 'SIN_FECHA'

const ETIQUETAS_DE_GRUPO: Readonly<Record<ClaveDeGrupo, string>> = {
  VENCIDAS: 'Vencidas',
  HOY: 'Hoy',
  SEMANA: 'Esta semana',
  DESPUES: 'Más adelante',
  SIN_FECHA: 'Sin fecha',
}

const grupoDe = (dueDate: string | null, hoy: string): ClaveDeGrupo => {
  if (dueDate === null) return 'SIN_FECHA'
  const faltan = diasEntre(hoy, dueDate)
  return faltan < 0 ? 'VENCIDAS' : faltan === 0 ? 'HOY' : faltan < 7 ? 'SEMANA' : 'DESPUES'
}

export interface GrupoDeTareas {
  readonly clave: ClaveDeGrupo
  readonly etiqueta: string
  readonly tareas: readonly TaskSummary[]
}

/** La lista en grupos por fecha, sin los vacíos. En cada uno, por fecha y las de prioridad alta primero. */
export const agruparPorFecha = (lista: readonly TaskSummary[], hoy: string): GrupoDeTareas[] => {
  const alta = (t: TaskSummary): number => (t.priority === 'ALTA' ? 0 : 1)
  const ordenada = [...lista].sort((a, b) => (a.dueDate ?? '').localeCompare(b.dueDate ?? '') || alta(a) - alta(b))
  return (Object.keys(ETIQUETAS_DE_GRUPO) as ClaveDeGrupo[])
    .map((clave) => ({
      clave,
      etiqueta: ETIQUETAS_DE_GRUPO[clave],
      tareas: ordenada.filter((t) => grupoDe(t.dueDate, hoy) === clave),
    }))
    .filter((g) => g.tareas.length > 0)
}

export type Ver = 'hoy' | 'alta' | 'semana' | 'sin' | 'bloqueadas'

/** Los filtros con número de la lista. «Para hoy» incluye las vencidas. */
export const SEGMENTOS: Readonly<Record<Ver, { readonly etiqueta: string; readonly entra: (t: TaskSummary, hoy: string) => boolean }>> = {
  hoy: { etiqueta: 'Para hoy', entra: (t, hoy) => t.dueDate !== null && t.dueDate <= hoy },
  alta: { etiqueta: 'Prioridad alta', entra: (t) => t.priority === 'ALTA' },
  semana: { etiqueta: 'De la semana', entra: (t) => t.weekly },
  sin: { etiqueta: 'Sin responsable', entra: (t) => t.assignedUserId === null },
  bloqueadas: { etiqueta: 'Bloqueadas', entra: (t) => t.status === 'TRABADA' },
}

const sumarDias = (iso: string, dias: number): string => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

export interface Atajo {
  readonly etiqueta: string
  readonly fecha: string
}

/** Hoy, mañana y el lunes que viene. Los domingos «Mañana» ya es el lunes y no se repite. */
export const atajosDeFecha = (hoy: string): Atajo[] => {
  const dia = new Date(`${hoy}T00:00:00Z`).getUTCDay()
  const hastaElLunes = (8 - dia) % 7 || 7
  return [
    { etiqueta: 'Hoy', fecha: hoy },
    { etiqueta: 'Mañana', fecha: sumarDias(hoy, 1) },
    ...(hastaElLunes === 1 ? [] : [{ etiqueta: 'Lunes', fecha: sumarDias(hoy, hastaElLunes) }]),
  ]
}
