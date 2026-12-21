// Cifras de la cartera de pólizas para que el agente de emisión funde sus inferencias
// (renovación, forma de pago...) en datos de Broker OS. Cuenta cada póliza una vez, por su
// versión actual: los endosos y refacturaciones no multiplican. Separa por origen las
// importadas de Zoho de las cargadas en Broker OS (por la app o por un agente), para que
// las cargas recientes no se conviertan en evidencia de sí mismas.

import { effectiveStatus } from '@del-campo/db'

import type { Conexion } from '../acceso/base.ts'
import { conDatos } from '../acceso/datos.ts'
import { todayInMendoza } from '../polizas/edicion.ts'
import type { Principal } from '../session/admission.ts'

export const DIMENSIONES = ['tipo_riesgo', 'compania', 'renovacion', 'forma_pago', 'productor', 'duracion', 'estado', 'origen'] as const
export type Dimension = (typeof DIMENSIONES)[number]

interface Fila {
  readonly tipo_riesgo: string | null
  readonly compania: string
  readonly renovacion: string | null
  readonly forma_pago: string | null
  readonly productor: string | null
  readonly inicio: string
  readonly fin: string
  readonly status: string | null
  readonly origen: string
}

const duracion = (inicio: string, fin: string): string => {
  const dias = Math.round((Date.parse(`${fin}T00:00:00Z`) - Date.parse(`${inicio}T00:00:00Z`)) / 86_400_000)
  if (dias <= 31) return 'hasta 1 mes'
  if (dias <= 186) return 'hasta 6 meses'
  if (dias <= 366) return 'hasta 1 año'
  return 'más de 1 año'
}

const SIN_DATO = '(sin dato)'

const valor = (f: Fila, d: Dimension, hoy: string): string => {
  switch (d) {
    case 'duracion':
      return duracion(f.inicio, f.fin)
    case 'estado':
      return effectiveStatus(f.status, f.fin, hoy) ?? SIN_DATO
    default: {
      const v = f[d]
      return v === null || v.trim() === '' ? SIN_DATO : v
    }
  }
}

export interface Estadisticas {
  readonly total: number
  readonly agrupado_por: readonly Dimension[]
  readonly grupos: readonly (Record<string, string | number> & { cantidad: number; porcentaje: number })[]
}

export const estadisticasDePolizasCon = async (
  conexion: Conexion,
  principal: Principal,
  agruparPor: readonly Dimension[],
  filtros: Partial<Record<Dimension, string>>,
): Promise<Estadisticas> => {
  const filas = await conDatos(
    conexion,
    principal,
    (tx) => tx<Fila[]>`
      select pv.product_reference as tipo_riesgo, i.canonical_name as compania, pv.renewal_mode as renovacion,
             pv.payment_method as forma_pago, pv.producer as productor, pv.term_start_date::text as inicio,
             pv.term_end_date::text as fin, pv.status,
             case when coalesce(primera.source_event_type, '') like 'BrokerOS.%' then 'Broker OS' else 'Zoho' end as origen
      from policy p
      join insurer i on i.id = p.insurer_id
      join lateral (
        select * from policy_version v where v.policy_id = p.id
        order by (v.effective_to is null) desc, v.version_number desc limit 1
      ) pv on true
      join lateral (
        select v.source_event_type from policy_version v where v.policy_id = p.id order by v.version_number limit 1
      ) primera on true`,
  )
  const hoy = todayInMendoza()
  const iguales = (a: string, b: string): boolean => a.localeCompare(b, 'es', { sensitivity: 'base' }) === 0
  const filtradas = filas.filter((f) => Object.entries(filtros).every(([d, v]) => iguales(valor(f, d as Dimension, hoy), v)))
  const grupos = new Map<string, { claves: string[]; cantidad: number }>()
  for (const f of filtradas) {
    const claves = agruparPor.map((d) => valor(f, d, hoy))
    const clave = JSON.stringify(claves)
    const g = grupos.get(clave) ?? { claves, cantidad: 0 }
    g.cantidad += 1
    grupos.set(clave, g)
  }
  const total = filtradas.length
  return {
    total,
    agrupado_por: agruparPor,
    grupos: [...grupos.values()]
      .sort((a, b) => b.cantidad - a.cantidad)
      .map((g) => ({
        ...Object.fromEntries(agruparPor.map((d, i) => [d, g.claves[i] ?? SIN_DATO])),
        cantidad: g.cantidad,
        porcentaje: total === 0 ? 0 : Math.round((g.cantidad / total) * 1000) / 10,
      })),
  }
}
