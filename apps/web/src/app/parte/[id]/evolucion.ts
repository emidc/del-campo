// La evolución de la exposición de una empresa a sus riesgos, para el Resumen: se reproducen
// las versiones de cada riesgo día por día y se suma el puntaje (P × I × V) de los que estaban
// vigentes al cierre de cada día. Cada día guarda qué riesgo cambió y de cuánto a cuánto.

import type { Banda } from './riesgos.ts'
import { banda } from './riesgos.ts'

export interface VersionDeRiesgo {
  readonly itemId: string
  readonly fields: Readonly<Record<string, string>>
  readonly retired: boolean
  readonly createdAt: string
}

/** Lo que le pasó a un riesgo en un día. `null` en un puntaje: sin valorar, o no existía. */
export interface CambioDeRiesgo {
  readonly itemId: string
  readonly tipo: 'nuevo' | 'baja' | 'valoracion'
  readonly antes: number | null
  readonly despues: number | null
}

export interface PuntoDeExposicion {
  /** AAAA-MM-DD, en Argentina. */
  readonly dia: string
  /** Suma de P × I × V de los riesgos vigentes. */
  readonly exposicion: number
  /** Riesgos vigentes en cada banda. */
  readonly porBanda: Readonly<Record<Banda, number>>
  /** Los riesgos que cambiaron ese día; vacío en el punto que sólo lleva la serie hasta hoy. */
  readonly cambios: readonly CambioDeRiesgo[]
}

export interface Evolucion {
  readonly puntos: readonly PuntoDeExposicion[]
  /**
   * La referencia contra la que se mide: el punto más alto de la primera semana, porque una
   * carga puede llevar varios días y el primero queda incompleto.
   */
  readonly base: PuntoDeExposicion | null
  /** El puntaje de cada riesgo vigente en la base. */
  readonly puntajesEnBase: ReadonlyMap<string, number | null>
  /** Si algo cambió después de la base; si no, todavía no hay evolución que mostrar. */
  readonly hayCambios: boolean
}

/** Días de la carga: la base se busca en este plazo desde el primer día. */
const DIAS_DE_CARGA = 7

const diaEnArgentina = (iso: string): string =>
  new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' })

const dias = (dia: string): number => Date.parse(`${dia}T00:00:00Z`) / 86_400_000

const puntaje = (campos: Readonly<Record<string, string>>): number | null => {
  let p = 1
  for (const v of [campos.probabilidad, campos.impacto, campos.vulnerabilidad]) {
    if (v === undefined || !/^[1-5]$/.test(v)) return null
    p *= Number(v)
  }
  return p
}

const contarPorBanda = (puntajes: Iterable<number | null>): Record<Banda, number> => {
  const cuenta: Record<Banda, number> = { critico: 0, alto: 0, medio: 0, bajo: 0, sin_valorar: 0 }
  for (const p of puntajes) cuenta[banda(p)] += 1
  return cuenta
}

/** `versiones` en el orden en que se guardaron. Si el último cambio fue antes de hoy, la serie llega hasta hoy. */
export const evolucionDeExposicion = (versiones: readonly VersionDeRiesgo[], hoy: string): Evolucion => {
  const vigentes = new Map<string, number | null>()
  const puntos: PuntoDeExposicion[] = []
  // Cómo estaba lo vigente al cierre de cada día de la carga, para quedarse con el de la base.
  const fotos = new Map<string, ReadonlyMap<string, number | null>>()
  // Lo que había al empezar el día de cada riesgo que se tocó (`undefined`: no existía).
  let tocados = new Map<string, number | null | undefined>()
  let dia: string | null = null

  const cerrar = () => {
    if (dia === null) return
    const cambios: CambioDeRiesgo[] = []
    for (const [itemId, antes] of tocados) {
      const sigue = vigentes.has(itemId)
      const despues = vigentes.get(itemId) ?? null
      if (antes === undefined && sigue) cambios.push({ itemId, tipo: 'nuevo', antes: null, despues })
      else if (antes !== undefined && !sigue) cambios.push({ itemId, tipo: 'baja', antes, despues: null })
      else if (antes !== undefined && antes !== despues) cambios.push({ itemId, tipo: 'valoracion', antes, despues })
    }
    tocados = new Map()
    if (cambios.length === 0 && puntos.length > 0) return
    const puntajes = [...vigentes.values()]
    puntos.push({
      dia,
      exposicion: puntajes.reduce<number>((suma, p) => suma + (p ?? 0), 0),
      porBanda: contarPorBanda(puntajes),
      cambios,
    })
    const [primero] = puntos
    if (primero !== undefined && dias(dia) - dias(primero.dia) < DIAS_DE_CARGA) fotos.set(dia, new Map(vigentes))
  }

  for (const v of versiones) {
    const delDia = diaEnArgentina(v.createdAt)
    if (delDia !== dia) {
      cerrar()
      dia = delDia
    }
    if (!tocados.has(v.itemId)) tocados.set(v.itemId, vigentes.has(v.itemId) ? (vigentes.get(v.itemId) ?? null) : undefined)
    if (v.retired) vigentes.delete(v.itemId)
    else vigentes.set(v.itemId, puntaje(v.fields))
  }
  cerrar()

  const ultimo = puntos.at(-1)
  if (ultimo !== undefined && ultimo.dia < hoy) puntos.push({ ...ultimo, dia: hoy, cambios: [] })
  const base = puntos
    .filter((p) => fotos.has(p.dia))
    .reduce<PuntoDeExposicion | null>((m, p) => (m === null || p.exposicion > m.exposicion ? p : m), null)
  return {
    puntos,
    base,
    puntajesEnBase: base === null ? new Map() : (fotos.get(base.dia) ?? new Map()),
    hayCambios: base !== null && puntos.some((p) => p.dia > base.dia && p.cambios.length > 0),
  }
}
