// La vista Riesgos del menú: la cartera de riesgos de todas las empresas en una tabla, y las
// acciones con fecha de toda la cartera. Reusa las reglas de la ficha (bandas, alertas,
// vencidas). Sin React ni base: se prueba solo.

import type { Banda, ResumenDeRiesgos } from '../parte/[id]/riesgos.ts'
import { BANDAS, alertas, banda, bandaMasGrave, esBanda, estaAbierta, estaVencida, resumirRiesgos } from '../parte/[id]/riesgos.ts'

export interface ItemDeCartera {
  readonly id: string
  readonly partyId: string
  readonly partyName: string | null
  readonly list: string
  readonly code: string
  readonly fields: Readonly<Record<string, string>>
  readonly score: number | null
  readonly updatedAt: string
}

export interface EmpresaDeCartera {
  readonly partyId: string
  readonly nombre: string
  readonly riesgos: number
  readonly resumen: ResumenDeRiesgos
  readonly masGrave: Banda
  /** Cuántas alertas de la ficha tiene (vencidas, brechas, sin decisión, por verificar, sin valorar). */
  readonly alertas: number
  readonly brechas: number
  readonly accionesAbiertas: number
  /** El último cambio en cualquiera de sus ítems. */
  readonly actualizado: string
}

const ORDEN_DE_BANDA: readonly Banda[] = [...BANDAS.map((b) => b.clave), 'sin_valorar']

const nombreDe = (i: ItemDeCartera): string => (i.partyName ?? '').trim() === '' ? 'Sin nombre' : (i.partyName ?? '').trim()

/** Una fila por empresa, de la más expuesta a la menos: banda más grave, críticos, alertas y nombre. */
export const resumirCartera = (items: readonly ItemDeCartera[], hoy: string): EmpresaDeCartera[] => {
  const porEmpresa = new Map<string, ItemDeCartera[]>()
  for (const i of items) porEmpresa.set(i.partyId, [...(porEmpresa.get(i.partyId) ?? []), i])
  const filas = [...porEmpresa.values()].map((propios): EmpresaDeCartera => {
    const [primero] = propios
    const vigentes = propios.map((i) => ({ ...i, retired: false }))
    const riesgos = vigentes.filter((i) => i.list === 'RIESGO')
    const resumen = resumirRiesgos(vigentes, hoy)
    return {
      partyId: primero?.partyId ?? '',
      nombre: primero === undefined ? 'Sin nombre' : nombreDe(primero),
      riesgos: riesgos.length,
      resumen,
      masGrave: riesgos.length === 0 ? 'sin_valorar' : bandaMasGrave(riesgos.map((r) => banda(r.score))),
      alertas: alertas(vigentes, hoy).length,
      brechas: vigentes.filter((i) => i.list === 'TRANSFERENCIA' && i.fields.brecha === 'GAP comprobado').length,
      accionesAbiertas: vigentes.filter((i) => i.list === 'ACCION' && estaAbierta(i.fields)).length,
      actualizado: propios.reduce((max, i) => (i.updatedAt > max ? i.updatedAt : max), ''),
    }
  })
  return filas.sort(
    (a, b) =>
      ORDEN_DE_BANDA.indexOf(a.masGrave) - ORDEN_DE_BANDA.indexOf(b.masGrave) ||
      b.resumen.porBanda.critico - a.resumen.porBanda.critico ||
      b.alertas - a.alertas ||
      a.nombre.localeCompare(b.nombre, 'es'),
  )
}

/** Las empresas que tienen al menos un riesgo en la banda; sin banda, todas. */
export const filtrarPorBanda = (filas: readonly EmpresaDeCartera[], b: Banda | null): readonly EmpresaDeCartera[] =>
  b === null ? filas : filas.filter((f) => f.resumen.porBanda[b] > 0)

export const leerBanda = (valor: string | string[] | undefined): Banda | null => {
  const v = Array.isArray(valor) ? valor[0] : valor
  return esBanda(v) ? v : null
}

/** Suma de los riesgos por banda de toda la cartera. */
export const totalPorBanda = (filas: readonly EmpresaDeCartera[]): Record<Banda, number> => {
  const total: Record<Banda, number> = { critico: 0, alto: 0, medio: 0, bajo: 0, sin_valorar: 0 }
  for (const f of filas) for (const b of ORDEN_DE_BANDA) total[b] += f.resumen.porBanda[b]
  return total
}

export interface AccionConFecha {
  readonly item: ItemDeCartera
  readonly empresa: string
  readonly vencida: boolean
}

/** AAAA-MM-DD más n días. */
export const sumarDias = (fecha: string, dias: number): string => {
  const d = new Date(`${fecha}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

/** Acciones abiertas vencidas o con fecha objetivo dentro de los próximos `dias`, por fecha. */
export const accionesConFecha = (items: readonly ItemDeCartera[], hoy: string, dias = 30): AccionConFecha[] => {
  const limite = sumarDias(hoy, dias)
  return items
    .filter((i) => i.list === 'ACCION' && estaAbierta(i.fields))
    .filter((i) => /^\d{4}-\d{2}-\d{2}$/.test(i.fields.fecha_objetivo ?? '') && (i.fields.fecha_objetivo ?? '') <= limite)
    .map((item) => ({ item, empresa: nombreDe(item), vencida: estaVencida(item.fields, hoy) }))
    .sort((a, b) => (a.item.fields.fecha_objetivo ?? '').localeCompare(b.item.fields.fecha_objetivo ?? '') || a.empresa.localeCompare(b.empresa, 'es'))
}
