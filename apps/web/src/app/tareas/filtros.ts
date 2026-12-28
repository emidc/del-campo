// Filtros de la pantalla Tareas. Viven en la dirección (`?q=…&resp=…`) para que un filtro
// se pueda compartir y sobreviva a recargar; se aplican sobre la lista que ya trajo la
// pestaña, que para un equipo de ocho personas es chica.

import type { TaskSummary } from '@del-campo/api'

import { SEGMENTOS, type Ver } from './senales.ts'

export type Parametros = Readonly<Record<string, string | string[] | undefined>>

export interface Filtros {
  /** Texto en el título, el cliente, la gestión o la póliza. */
  readonly q: string
  /** Un integrante por id. */
  readonly resp: string | null
  /** El filtro con número elegido: «Para hoy», «Prioridad alta»… */
  readonly ver: Ver | null
}

const uno = (valor: string | string[] | undefined): string => {
  const crudo = Array.isArray(valor) ? valor[0] : valor
  return crudo === undefined ? '' : crudo.trim()
}

export const leerFiltros = (parametros: Parametros): Filtros => {
  const resp = uno(parametros.resp)
  const ver = uno(parametros.ver)
  return {
    q: uno(parametros.q).slice(0, 80),
    resp: resp === '' ? null : resp,
    ver: Object.hasOwn(SEGMENTOS, ver) ? (ver as Ver) : null,
  }
}

/** Sin mayúsculas ni tildes: «gestion» encuentra «Gestión». */
export const normalizar = (texto: string): string =>
  texto.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()

/** Lo buscado y el responsable. Los filtros con número se cuentan y se aplican sobre esto. */
export const filtrarTareas = (lista: readonly TaskSummary[], f: Pick<Filtros, 'q' | 'resp'>): TaskSummary[] => {
  const buscado = normalizar(f.q)
  return lista.filter((t) => {
    if (f.resp !== null && t.assignedUserId !== f.resp) return false
    const donde = [t.title, t.partyName, t.serviceCaseTitle, t.policyNumber].filter((v) => v !== null).join(' ')
    return normalizar(donde).includes(buscado)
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
