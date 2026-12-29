// Qué falta en cada comisión. Sale de los datos cargados: no hay un estado que alguien tenga
// que mover. El orden no importa, porque algunas compañías pagan antes de recibir la factura.

import type { Commission, CommissionAccount } from '@del-campo/db'

export type Falta = 'RECLAMAR' | 'FACTURAR' | 'LIQUIDACION' | 'COBRO' | 'NADA'

/** Días sin cobrar después de facturar para pasar de esperar a reclamar. */
export const DIAS_PARA_RECLAMAR = 15
/** Desde qué día del mes se da por demorada la liquidación del mes anterior. */
export const DIA_DE_LIQUIDACION = 5

/** El primer mes que se controla: cargar comisiones más viejas no marca faltantes. */
export const PRIMER_MES = '2026-12'
/** Con cuántos días de margen una factura por vencer pasa adelante de todo. */
const DIAS_DE_MARGEN = 5

const ORDEN: Readonly<Record<Falta, number>> = { RECLAMAR: 0, FACTURAR: 1, LIQUIDACION: 2, COBRO: 3, NADA: 4 }

const dias = (desde: string, hasta: string): number => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86_400_000)

const faltaFactura = (c: Commission): boolean => c.invoiceNeeded && c.invoicedOn === null

export const queFalta = (c: Commission, hoy: string): Falta => {
  if (faltaFactura(c)) return 'FACTURAR'
  if (c.collectedOn !== null) return 'NADA'
  const desde = c.invoicedOn ?? c.settledOn
  return desde !== null && dias(desde, hoy) > DIAS_PARA_RECLAMAR ? 'RECLAMAR' : 'COBRO'
}

/** Hasta cuándo se puede facturar: el primer día límite de la compañía desde que liquidó o pagó. */
export const limiteParaFacturar = (c: Commission, cuenta: CommissionAccount): string | null => {
  const base = c.settledOn ?? c.collectedOn
  if (cuenta.billByDay === null || base === null || !faltaFactura(c)) return null
  const enElMes = (mes: string): string => {
    const ultimo = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate()
    return `${mes}-${String(Math.min(cuenta.billByDay ?? 31, ultimo)).padStart(2, '0')}`
  }
  const limite = enElMes(base.slice(0, 7))
  return limite >= base ? limite : enElMes(sumarMeses(base.slice(0, 7), 1))
}

/** `AAAA-MM`, `n` meses después (o antes). */
export const sumarMeses = (mes: string, n: number): string => {
  const d = new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1 + n, 1))
  return d.toISOString().slice(0, 7)
}

export interface FilaDeComision {
  readonly cuenta: CommissionAccount
  /** `AAAA-MM`. */
  readonly mes: string
  /** `null` si la cuenta liquida todos los meses y de éste no hay nada cargado. */
  readonly comision: Commission | null
  readonly falta: Falta
  readonly limite: string | null
}

/** Lo liquidado que todavía no entró, por lo que falta hacer. */
export interface Pendiente {
  readonly facturado: number
  readonly porFacturar: number
  /** Cuántas de ésas no tienen cargado el importe liquidado. */
  readonly sinImporte: number
}

export interface ControlDeComisiones {
  readonly pendiente: Pendiente
  /** Lo que hay que mover, de todos los meses: primero lo que hay que reclamar. */
  readonly porMover: readonly FilaDeComision[]
  readonly delMes: readonly FilaDeComision[]
}

export const armarControl = (cuentas: readonly CommissionAccount[], comisiones: readonly Commission[], mes: string, hoy: string, primerMes: string = PRIMER_MES): ControlDeComisiones => {
  const porId = new Map(cuentas.map((c) => [c.id, c]))
  const filas = comisiones.flatMap((c): FilaDeComision[] => {
    const cuenta = porId.get(c.accountId)
    return cuenta === undefined ? [] : [{ cuenta, mes: c.period.slice(0, 7), comision: c, falta: queFalta(c, hoy), limite: limiteParaFacturar(c, cuenta) }]
  })

  // Hasta que se carga la primera comisión no falta nada.
  const primero = filas.map((f) => f.mes).filter((m) => m >= primerMes).sort()[0]
  const actual = hoy.slice(0, 7)
  const cerrado = sumarMeses(actual, Number(hoy.slice(8, 10)) >= DIA_DE_LIQUIDACION ? -1 : -2)
  const sinLiquidar = (m: string): FilaDeComision[] =>
    primero === undefined || m < primero || m > cerrado
      ? []
      : cuentas
          .filter((c) => c.monthly && !filas.some((f) => f.mes === m && f.cuenta.id === c.id))
          .map((cuenta) => ({ cuenta, mes: m, comision: null, falta: 'LIQUIDACION' as const, limite: null }))

  const meses: string[] = []
  if (primero !== undefined) for (let m = primero; m <= cerrado; m = sumarMeses(m, 1)) meses.push(m)

  const nombre = (f: FilaDeComision): string => `${f.cuenta.company} ${f.cuenta.holder ?? ''}`
  const porNombre = (a: FilaDeComision, b: FilaDeComision): number => nombre(a).localeCompare(nombre(b), 'es')
  // Primero lo que se vence, después lo que hay que reclamar, de mayor a menor importe.
  const orden = (f: FilaDeComision): number => (f.limite !== null && dias(hoy, f.limite) <= DIAS_DE_MARGEN ? -1 : ORDEN[f.falta])
  const liquidado = (f: FilaDeComision): number => Number(f.comision?.settledAmount ?? 0)
  const sinCobrar = filas.filter((f) => f.comision?.collectedOn === null)
  const sumar = (de: readonly FilaDeComision[]): number => de.reduce((n, f) => n + liquidado(f), 0)
  return {
    pendiente: {
      facturado: sumar(sinCobrar.filter((f) => f.falta !== 'FACTURAR')),
      porFacturar: sumar(sinCobrar.filter((f) => f.falta === 'FACTURAR')),
      sinImporte: sinCobrar.filter((f) => f.comision?.settledAmount === null).length,
    },
    porMover: [...filas.filter((f) => f.falta !== 'NADA'), ...meses.flatMap(sinLiquidar)].sort(
      (a, b) => orden(a) - orden(b) || (a.limite ?? '9').localeCompare(b.limite ?? '9') || liquidado(b) - liquidado(a) || a.mes.localeCompare(b.mes) || porNombre(a, b),
    ),
    delMes: [...filas.filter((f) => f.mes === mes), ...sinLiquidar(mes)].sort(porNombre),
  }
}
