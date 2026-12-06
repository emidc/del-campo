// La vista Riesgos del menú: la cartera de riesgos de todas las empresas en una tabla, y las
// acciones con fecha de toda la cartera. Reusa las reglas de la ficha (bandas, alertas,
// vencidas). Sin React ni base: se prueba solo.

import type { PortfolioRiskItem } from '@del-campo/api'

import type { Banda, ResumenDeRiesgos } from '../parte/[id]/riesgos.ts'
import { BANDAS_CON_SIN_VALORAR, alertas, banda, bandaMasGrave, esBanda, estaAbierta, estaVencida, resumirRiesgos } from '../parte/[id]/riesgos.ts'

export type ItemDeCartera = PortfolioRiskItem

export interface EmpresaDeCartera {
  readonly partyId: string
  readonly nombre: string
  readonly resumen: ResumenDeRiesgos
  /** La banda de su riesgo más grave; null si todavía no tiene riesgos cargados (sólo acciones o coberturas). */
  readonly masGrave: Banda | null
  /** Cuántas alertas de la ficha tiene (comentarios de la empresa sin responder, vencidas, brechas, sin decisión, por verificar, sin valorar). */
  readonly alertas: number
  /** Ítems con un comentario de la empresa sin responder. */
  readonly consultas: number
  readonly brechas: number
  /** El último cambio en cualquiera de sus ítems. */
  readonly actualizado: string
}

const nombreDe = (i: ItemDeCartera): string => {
  const nombre = (i.partyName ?? '').trim()
  return nombre === '' ? 'Sin nombre' : nombre
}

const gravedad = (b: Banda | null): number => (b === null ? BANDAS_CON_SIN_VALORAR.length : BANDAS_CON_SIN_VALORAR.indexOf(b))

/** Una fila por empresa, de la más expuesta a la menos: banda más grave, críticos, alertas y nombre. */
export const resumirCartera = (items: readonly ItemDeCartera[], hoy: string): EmpresaDeCartera[] => {
  const porEmpresa = new Map<string, ItemDeCartera[]>()
  for (const i of items) {
    const propios = porEmpresa.get(i.partyId)
    if (propios === undefined) porEmpresa.set(i.partyId, [i])
    else propios.push(i)
  }
  const filas = [...porEmpresa.entries()].map(([partyId, propios]): EmpresaDeCartera => {
    const riesgos = propios.filter((i) => i.list === 'RIESGO')
    return {
      partyId,
      nombre: propios[0] === undefined ? 'Sin nombre' : nombreDe(propios[0]),
      resumen: resumirRiesgos(propios, hoy),
      masGrave: riesgos.length === 0 ? null : bandaMasGrave(riesgos.map((r) => banda(r.score))),
      alertas: alertas(propios, hoy).length + propios.filter((i) => i.pendingClientComment).length,
      consultas: propios.filter((i) => i.pendingClientComment).length,
      brechas: propios.filter((i) => i.list === 'TRANSFERENCIA' && i.fields.brecha === 'GAP comprobado').length,
      actualizado: propios.reduce((max, i) => (i.updatedAt > max ? i.updatedAt : max), ''),
    }
  })
  return filas.sort(
    (a, b) =>
      gravedad(a.masGrave) - gravedad(b.masGrave) ||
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

/** Por banda, cuántos riesgos tiene la cartera y en cuántas empresas están. */
export const totalPorBanda = (filas: readonly EmpresaDeCartera[]): Record<Banda, { riesgos: number; empresas: number }> => {
  const total = Object.fromEntries(BANDAS_CON_SIN_VALORAR.map((b) => [b, { riesgos: 0, empresas: 0 }])) as Record<Banda, { riesgos: number; empresas: number }>
  for (const f of filas)
    for (const b of BANDAS_CON_SIN_VALORAR) {
      total[b].riesgos += f.resumen.porBanda[b]
      if (f.resumen.porBanda[b] > 0) total[b].empresas += 1
    }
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
