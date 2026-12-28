import type { Vencimiento } from '../gestiones/senales'

const CLASES = {
  VENCIDA: 'chip chip--plazo chip--vencido',
  POR_VENCER: 'chip chip--plazo chip--por-vencer',
  EN_FECHA: 'chip chip--plazo',
} as const

/** La clase y el texto del chip que dice cómo viene el vencimiento. */
export const chipDeVencimiento = (v: Vencimiento | null): { readonly clase: string; readonly texto: string } =>
  v === null ? { clase: CLASES.EN_FECHA, texto: 'Sin fecha' } : { clase: CLASES[v.tipo], texto: v.texto }
