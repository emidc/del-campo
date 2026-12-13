// Filtros de la pantalla Tareas. Viven en la dirección (`?q=…&resp=…`) para que un filtro
// se pueda compartir y sobreviva a recargar; se aplican sobre la lista que ya trajo la
// pestaña, que para un equipo de ocho personas es chica.

import type { TaskPriority, TaskStatus, TaskSummary } from '@del-campo/api'

export type Parametros = Readonly<Record<string, string | string[] | undefined>>

export type Vencimiento = 'vencidas' | 'semana' | 'sin'

export interface Filtros {
  /** Texto en el título, el cliente, la gestión o la póliza. */
  readonly q: string
  /** Un integrante por id, o `nadie` para las que no tienen responsable. */
  readonly resp: string | null
  readonly prio: TaskPriority | 'sin' | null
  readonly vence: Vencimiento | null
  readonly est: TaskStatus | null
}

/** Los parámetros que son filtros: los que se borran con «Limpiar filtros». */
export const PARAMETROS_DE_FILTRO = ['q', 'resp', 'prio', 'vence', 'est'] as const

const PRIORIDADES = ['ALTA', 'MEDIA', 'BAJA', 'sin'] as const
const VENCIMIENTOS = ['vencidas', 'semana', 'sin'] as const
const ESTADOS = ['PENDIENTE', 'EN_CURSO', 'TRABADA', 'EN_REVISION', 'HECHA'] as const

const uno = (valor: string | string[] | undefined): string => {
  const crudo = Array.isArray(valor) ? valor[0] : valor
  return crudo === undefined ? '' : crudo.trim()
}

const entre = <T extends string>(valores: readonly T[], valor: string): T | null =>
  (valores as readonly string[]).includes(valor) ? (valor as T) : null

export const leerFiltros = (parametros: Parametros): Filtros => {
  const resp = uno(parametros.resp)
  return {
    q: uno(parametros.q).slice(0, 80),
    resp: resp === '' ? null : resp,
    prio: entre(PRIORIDADES, uno(parametros.prio)),
    vence: entre(VENCIMIENTOS, uno(parametros.vence)),
    est: entre(ESTADOS, uno(parametros.est)),
  }
}

export const hayFiltros = (f: Filtros): boolean =>
  f.q !== '' || f.resp !== null || f.prio !== null || f.vence !== null || f.est !== null

/** Sin mayúsculas ni tildes: «gestion» encuentra «Gestión». */
const normalizar = (texto: string): string =>
  texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

const sumarDias = (iso: string, dias: number): string => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

export const filtrarTareas = (lista: readonly TaskSummary[], f: Filtros, hoy: string): TaskSummary[] => {
  const buscado = normalizar(f.q)
  const enUnaSemana = sumarDias(hoy, 7)
  return lista.filter((t) => {
    if (buscado !== '') {
      const donde = [t.title, t.partyName, t.serviceCaseTitle, t.policyNumber].filter((v) => v !== null).join(' ')
      if (!normalizar(donde).includes(buscado)) return false
    }
    if (f.resp === 'nadie' ? t.assignedUserId !== null : f.resp !== null && t.assignedUserId !== f.resp) return false
    if (f.prio === 'sin' ? t.priority !== null : f.prio !== null && t.priority !== f.prio) return false
    if (f.est !== null && t.status !== f.est) return false
    switch (f.vence) {
      case 'vencidas':
        return t.dueDate !== null && t.dueDate < hoy && t.status !== 'HECHA'
      case 'semana':
        return t.dueDate !== null && t.dueDate >= hoy && t.dueDate <= enUnaSemana
      case 'sin':
        return t.dueDate === null
      case null:
        return true
    }
  })
}

/**
 * La dirección de Tareas con algunos parámetros cambiados: `null` lo quita. Conserva el
 * resto, así cambiar de vista o abrir una tarea no pierde los filtros.
 */
export const enlaceDeTareas = (parametros: Parametros, cambios: Readonly<Record<string, string | null>>): string => {
  const params = new URLSearchParams()
  for (const [clave, valor] of Object.entries(parametros)) {
    const v = uno(valor)
    if (v !== '' && !(clave in cambios)) params.set(clave, v)
  }
  for (const [clave, valor] of Object.entries(cambios)) {
    if (valor !== null && valor !== '') params.set(clave, valor)
  }
  const consulta = params.toString()
  return consulta === '' ? '/tareas' : `/tareas?${consulta}`
}

/** Un instante de Postgres (`2026-12-13 21:56:06.62+00`) como fecha. */
const instante = (texto: string): Date => new Date(texto.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'))

const MES = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric', timeZone: 'America/Argentina/Mendoza' })
const CLAVE_DE_MES = new Intl.DateTimeFormat('en-CA', { month: '2-digit', year: 'numeric', timeZone: 'America/Argentina/Mendoza' })

const DIA = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Argentina/Mendoza' })

/** El día en que se cerró, en hora de Mendoza, como lo agrupa `agruparPorMesDeCierre`: «30/11/2026». */
export const diaDeCierre = (doneAt: string): string => {
  const cuando = instante(doneAt)
  return Number.isNaN(cuando.getTime()) ? '—' : DIA.format(cuando)
}

export interface MesDeHechas {
  /** `YYYY-MM`. */
  readonly clave: string
  /** «Diciembre de 2026». */
  readonly etiqueta: string
  readonly tareas: readonly TaskSummary[]
}

/** Las hechas agrupadas por el mes en que se cerraron, en hora de Mendoza, en el orden en que vienen. */
export const agruparPorMesDeCierre = (lista: readonly TaskSummary[]): MesDeHechas[] => {
  const meses: { clave: string; etiqueta: string; tareas: TaskSummary[] }[] = []
  for (const t of lista) {
    const cuando = t.doneAt === null ? null : instante(t.doneAt)
    const valida = cuando !== null && !Number.isNaN(cuando.getTime())
    const clave = valida ? CLAVE_DE_MES.format(cuando) : 'sin-fecha'
    const ultimo = meses.at(-1)
    if (ultimo?.clave === clave) ultimo.tareas.push(t)
    else {
      const texto = valida ? MES.format(cuando) : 'Sin fecha de cierre'
      meses.push({ clave, etiqueta: texto.charAt(0).toUpperCase() + texto.slice(1), tareas: [t] })
    }
  }
  return meses
}
