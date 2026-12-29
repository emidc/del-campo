// Lo que la vista de Gestiones calcula para mostrar: cómo viene el vencimiento, cuántos días
// lleva quieta, el orden de la lista, la búsqueda y la propuesta más barata de una
// cotización. Funciones puras, sin base, para poder probarlas.

import type { QuoteOption, ServiceCaseKind, ServiceCaseSummary } from '@del-campo/api'

import { normalizar } from '../renovaciones/filtros.ts'
import { diasEntre } from '../siniestros/senales.ts'

/** Hasta cuántos días antes de vencer una gestión se marca «por vencer»: cubre un fin de semana. */
export const DIAS_POR_VENCER = 3

/** Desde cuántos días sin movimiento una gestión abierta se marca «quieta». */
export const DIAS_QUIETA = 7

export interface Vencimiento {
  readonly tipo: 'VENCIDA' | 'POR_VENCER' | 'EN_FECHA'
  /** Para el chip: «Vencida hace 5 d», «Vence hoy», «Vence 28/12». */
  readonly texto: string
}

const diaYMes = (iso: string, hoy: string): string =>
  iso.slice(0, 4) === hoy.slice(0, 4) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`

/** Cómo viene un vencimiento, de una gestión o de una tarea. */
export const vencimientoDeFecha = (dueDate: string, hoy: string): Vencimiento => {
  const faltan = diasEntre(hoy, dueDate)
  if (faltan < 0) return { tipo: 'VENCIDA', texto: faltan === -1 ? 'Venció ayer' : `Vencida hace ${String(-faltan)} d` }
  if (faltan === 0) return { tipo: 'POR_VENCER', texto: 'Vence hoy' }
  if (faltan === 1) return { tipo: 'POR_VENCER', texto: 'Vence mañana' }
  if (faltan <= DIAS_POR_VENCER) return { tipo: 'POR_VENCER', texto: `Vence en ${String(faltan)} días` }
  return { tipo: 'EN_FECHA', texto: `Vence ${diaYMes(dueDate, hoy)}` }
}

/** Cómo viene el vencimiento de una gestión abierta; `null` si no tiene fecha o está cerrada. */
export const vencimientoDe = (g: Pick<ServiceCaseSummary, 'dueDate' | 'status'>, hoy: string): Vencimiento | null =>
  g.dueDate === null || g.status === 'CERRADA' ? null : vencimientoDeFecha(g.dueDate, hoy)

/** Días sin movimiento de una gestión abierta, si son al menos `DIAS_QUIETA`. */
export const diasQuieta = (g: Pick<ServiceCaseSummary, 'updatedAt' | 'status'> & { readonly inForce?: boolean }, hoy: string): number | null => {
  if (g.status === 'CERRADA' || g.inForce === true) return null
  const dias = diasEntre(g.updatedAt.slice(0, 10), hoy)
  return dias >= DIAS_QUIETA ? dias : null
}

export type Urgencia = 'VENCIDO' | 'POR_VENCER' | 'QUIETO'

/** La urgencia de una gestión, para la franja de su fila. `null` si no hay nada que apurar. */
export const urgenciaDe = (g: Pick<ServiceCaseSummary, 'dueDate' | 'status' | 'updatedAt'> & { readonly inForce?: boolean }, hoy: string): Urgencia | null => {
  const v = vencimientoDe(g, hoy)
  if (v?.tipo === 'VENCIDA') return 'VENCIDO'
  if (v?.tipo === 'POR_VENCER') return 'POR_VENCER'
  return diasQuieta(g, hoy) === null ? null : 'QUIETO'
}

/**
 * El orden de la lista: por vencimiento, así las vencidas quedan arriba (la más vieja
 * primero); las que no tienen fecha van al final, las más quietas primero.
 */
export const ordenDeGestiones = <T extends Pick<ServiceCaseSummary, 'dueDate' | 'updatedAt'>>(lista: readonly T[]): T[] =>
  [...lista].sort((a, b) => {
    if (a.dueDate !== null && b.dueDate !== null) return a.dueDate.localeCompare(b.dueDate) || a.updatedAt.localeCompare(b.updatedAt)
    if (a.dueDate !== null) return -1
    if (b.dueDate !== null) return 1
    return a.updatedAt.localeCompare(b.updatedAt)
  })

/** Si la gestión coincide con lo buscado, por su nombre, su cliente o su póliza, sin mayúsculas ni tildes. */
export const coincide = (g: Pick<ServiceCaseSummary, 'title' | 'partyName' | 'policyNumber'>, buscado: string): boolean => {
  const texto = normalizar(buscado.trim())
  if (texto === '') return true
  return [g.title, g.partyName, g.policyNumber].some((campo) => campo !== null && normalizar(campo).includes(texto))
}

/**
 * Las propuestas más baratas de una cotización: una por moneda, entre las que cotizaron, y
 * sólo si en esa moneda cotizaron al menos dos (con una sola no hay con qué comparar).
 */
export const masBaratas = (opciones: readonly Pick<QuoteOption, 'id' | 'status' | 'premium' | 'currency'>[]): ReadonlySet<string> => {
  const ids = new Set<string>()
  const cotizadas = opciones.filter((o) => (o.status === 'COTIZADA' || o.status === 'ELEGIDA') && o.premium !== null)
  for (const moneda of new Set(cotizadas.map((o) => o.currency))) {
    const enMoneda = cotizadas.filter((o) => o.currency === moneda)
    if (enMoneda.length < 2) continue
    const minimo = Math.min(...enMoneda.map((o) => Number(o.premium)))
    for (const o of enMoneda) if (Number(o.premium) === minimo) ids.add(o.id)
  }
  return ids
}

/** La ficha de una gestión: los siniestros y las oportunidades tienen la suya. */
export const fichaDeGestion = (kind: ServiceCaseKind, id: string): string =>
  `/${kind === 'SINIESTRO' ? 'siniestros' : kind === 'COMERCIAL' ? 'comercial' : 'gestiones'}/${id}`
