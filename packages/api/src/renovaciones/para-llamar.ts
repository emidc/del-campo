// A quién conviene llamar primero entre los autos que se renuevan (criterio de Emiliano,
// 24 y 25/12/2026): la póliza nueva subió fuerte o hay un siniestro abierto. No todos.

import type { RenewalItem } from '@del-campo/db'
import { renewalCallSignals } from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import { conDatos } from '../acceso/datos.ts'
import { sql } from '../db.ts'
import { aumento, claveDeRiesgo, mismaVigencia, umbralDeAumento } from '../marketing/reglas.ts'
import type { Principal } from '../session/admission.ts'

/** La interanual del INDEC con la que se explica el límite. Actualizarla cuando cambie mucho. */
const INFLACION = { anual: 31.9, mes: 'noviembre de 2026' } as const

export interface LlamadoPorAumento {
  readonly motivo: 'AUMENTO'
  readonly pct: number
  readonly antes: number
  readonly ahora: number
  readonly moneda: string
  /** La vigencia anterior: el tiempo que pasó entre un precio y el otro. */
  readonly meses: number
  /** Las dos vigencias duran lo mismo; si no, se comparan por día. */
  readonly mismaVigencia: boolean
  readonly umbral: number
  /** `null` si la póliza no es en pesos. */
  readonly inflacion: { readonly delPeriodo: number; readonly anual: number; readonly mes: string } | null
}

export type MotivoDeLlamado = LlamadoPorAumento | { readonly motivo: 'SINIESTRO' }

/** La inflación anual llevada a los días de la vigencia, con interés compuesto. */
export const inflacionDe = (dias: number): number => ((1 + INFLACION.anual / 100) ** (dias / 365) - 1) * 100

const esAuto = (riesgo: string | null): boolean => /^(automotor|motoveh|trailer|flota automotor)/.test(claveDeRiesgo(riesgo))

const dias = (desde: string, hasta: string): number => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000)

type Renovacion = Pick<RenewalItem, 'policyId' | 'productReference' | 'state' | 'termStartDate' | 'termEndDate' | 'premium' | 'currency' | 'successor'>

/** El aumento se sabe recién con la póliza nueva cargada; el siniestro importa antes de renovar. */
export const motivoDeLlamado = (r: Renovacion, umbralAnual: number, conSiniestro: ReadonlySet<string>): MotivoDeLlamado | null => {
  if (!esAuto(r.productReference) || r.state === 'ANULADA' || r.state === 'NO_SE_RENUEVA') return null
  const nueva = r.successor
  if (nueva === null) return conSiniestro.has(r.policyId) ? { motivo: 'SINIESTRO' } : null
  const previousTermDays = dias(r.termStartDate, r.termEndDate)
  const termDays = dias(nueva.termStartDate, nueva.termEndDate)
  const pct = aumento({
    premium: nueva.premium,
    termDays,
    currency: nueva.currency,
    previousPremium: r.premium,
    previousTermDays,
    previousCurrency: r.currency,
  })
  const umbral = umbralDeAumento(umbralAnual, previousTermDays)
  if (pct === null || pct < umbral) return null
  const moneda = r.currency ?? 'ARS'
  return {
    motivo: 'AUMENTO',
    pct,
    antes: Number(r.premium),
    ahora: Number(nueva.premium),
    moneda,
    meses: Math.max(1, Math.round(previousTermDays / 30.4)),
    mismaVigencia: mismaVigencia(termDays, previousTermDays),
    umbral,
    inflacion: moneda === 'ARS' ? { delPeriodo: inflacionDe(previousTermDays), anual: INFLACION.anual, mes: INFLACION.mes } : null,
  }
}

/** Los autos para llamar de una lista de renovaciones, por póliza. */
export const autosParaLlamarCon = async (conexion: Conexion, principal: Principal, lista: readonly Renovacion[]): Promise<ReadonlyMap<string, MotivoDeLlamado>> => {
  const { strongIncreasePct, openClaimPolicies } = await conDatos(conexion, principal, renewalCallSignals)
  const conSiniestro = new Set(openClaimPolicies)
  return new Map(
    lista.flatMap((r) => {
      const motivo = motivoDeLlamado(r, strongIncreasePct, conSiniestro)
      return motivo === null ? [] : [[r.policyId, motivo] as const]
    }),
  )
}

export const autosParaLlamar = (principal: Principal, lista: readonly Renovacion[]): Promise<ReadonlyMap<string, MotivoDeLlamado>> =>
  autosParaLlamarCon(sql(), principal, lista)
