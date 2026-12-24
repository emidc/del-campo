// Cuándo empezar una renovación y cuándo es urgente. Sólo para las manuales: las automáticas
// las renueva la compañía. Las cauciones siguen su propio proceso.

import type { RenewalItem } from '@del-campo/api'

/** Sin mayúsculas ni tildes, para comparar «Motovehículo» con «Motovehiculo». */
export const normalizar = (texto: string): string =>
  texto.normalize('NFD').replace(/[̀-ͯ]/g, '').trim().toLowerCase()

/** Faltando estos días sin la orden cargada, hay que cubrir al cliente. */
export const DIAS_DE_URGENCIA = 7

/** Con cuántos días de anticipación se empieza, según el ramo; `null` si no lleva aviso. */
export const anticipacion = (ramo: string | null): number | null => {
  const r = normalizar(ramo ?? '')
  if (r.startsWith('caucion')) return null
  if (/^(todo riesgo operativo|incendio|responsabilidad civil|transporte)/.test(r)) return 60
  if (/^(automotor|motoveh|trailer|bicicleta|combinado familiar|multicobertura vivienda)/.test(r)) return 30
  return 45
}

export type Aviso = 'EMPEZAR' | 'URGENTE'

export const diasHasta = (fecha: string, hoy: string): number =>
  Math.round((Date.parse(`${fecha}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / 86_400_000)

export const avisoDe = (
  r: Pick<RenewalItem, 'state' | 'renewalMode' | 'productReference' | 'termEndDate' | 'caseOrderPlaced'>,
  hoy: string,
): Aviso | null => {
  const dias = anticipacion(r.productReference)
  if (dias === null || r.renewalMode !== 'MANUAL' || (r.state !== 'PENDIENTE' && r.state !== 'CON_GESTION')) return null
  const faltan = diasHasta(r.termEndDate, hoy)
  if (faltan <= DIAS_DE_URGENCIA) return r.caseOrderPlaced ? null : 'URGENTE'
  return r.state === 'PENDIENTE' && faltan <= dias ? 'EMPEZAR' : null
}

/** El aviso en pocas palabras, para la fila, y qué hacer, para quien se detiene en él. */
export const textoDeAviso = (aviso: Aviso, termEndDate: string, hoy: string): { readonly corto: string; readonly detalle: string } => {
  const d = diasHasta(termEndDate, hoy)
  const dias = d === 1 ? '1 día' : `${String(d)} días`
  if (aviso === 'EMPEZAR') return { corto: `Empezar · ${dias}`, detalle: `Vence en ${dias}: es momento de empezar la renovación.` }
  return {
    corto: d < 0 ? 'Venció sin orden' : d === 0 ? 'Vence hoy sin orden' : `${dias} sin orden`,
    detalle: 'La orden no está cargada en la compañía: pedí una prórroga o un certificado provisorio.',
  }
}
