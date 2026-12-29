// La historia de lo cobrado, en pesos de cada momento y ajustada por inflación: cada cobro se
// lleva a pesos del último mes con IPC publicado.

import type { MonthlyCollection, PriceIndex } from '@del-campo/db'

import { sumarMeses } from './estado.ts'

export interface Totales {
  readonly nominal: number
  readonly ajustado: number
}

export interface AnioDeComisiones extends Totales {
  readonly anio: string
  /** El último mes con cobros del año, `AAAA-MM`. */
  readonly hasta: string
  /** El primer mes con cobros del año, `AAAA-MM`. */
  readonly desde: string
}

export interface GrupoDeComisiones {
  readonly nombre: string
  /** Últimos 12 meses en pesos de cada momento. */
  readonly nominal: number
  /** Últimos 12 meses y los 12 anteriores, ajustados. */
  readonly ultimos: number
  readonly anteriores: number
  readonly ultimoCobro: string
}

export interface HistoriaDeComisiones {
  /** A pesos de qué mes se ajusta. */
  readonly base: string
  readonly anios: readonly AnioDeComisiones[]
  /** Los 12 meses que se comparan, `AAAA-MM`. */
  readonly periodo: { readonly desde: string; readonly hasta: string }
  readonly ultimos: Totales
  /** `null` si la historia no cubre los 12 meses anteriores completos. */
  readonly anteriores: Totales | null
  readonly companias: readonly GrupoDeComisiones[]
  readonly titulares: readonly GrupoDeComisiones[]
  /** La que más pagó en los últimos 12 meses, con todos sus ramos juntos. */
  readonly mayor: { readonly nombre: string; readonly parte: number } | null
}

/** Por cuánto se multiplica un importe de cada mes para llevarlo a pesos de `base`. */
export const coeficientes = (indice: readonly PriceIndex[]): { readonly base: string; readonly de: (mes: string) => number } | null => {
  const [primero, ultimo] = [indice[0], indice.at(-1)]
  if (primero === undefined || ultimo === undefined) return null
  const valor = new Map(indice.map((i) => [i.month, Number(i.value)]))
  const final = Number(ultimo.value)
  return {
    base: ultimo.month,
    // Un mes todavía sin IPC queda como está; uno anterior a la serie toma el primero.
    de: (mes) => final / (valor.get(mes) ?? (mes > ultimo.month ? final : Number(primero.value))),
  }
}

/** «La Segunda ART» y «La Segunda Generales» son la misma compañía a la hora de medir cuánto se depende de ella. */
const sinRamo = (compania: string): string => compania.replace(/ (ART|Generales|Personas|Retiro)$/i, '')

/** Lo cobrado en un mes, y en el mismo mes del año anterior en pesos comparables. */
export interface TotalDelMes {
  readonly cobrado: number
  /** `null` si el mes no terminó, todavía no tiene IPC o no hay cobros un año antes. */
  readonly variacion: number | null
}

export const totalDelMes = (cobros: readonly MonthlyCollection[], indice: readonly PriceIndex[], mes: string, mesActual: string): TotalDelMes => {
  const sumar = (m: string): number => cobros.reduce((n, c) => (c.month === m ? n + Number(c.amount) : n), 0)
  const cobrado = sumar(mes)
  const ajuste = coeficientes(indice)
  if (ajuste === null || mes >= mesActual || mes > ajuste.base) return { cobrado, variacion: null }
  const antes = sumarMeses(mes, -12)
  const anterior = sumar(antes) * (ajuste.de(antes) / ajuste.de(mes))
  return { cobrado, variacion: anterior > 0 ? cobrado / anterior - 1 : null }
}

export const armarHistoria = (cobros: readonly MonthlyCollection[], indice: readonly PriceIndex[], mesActual: string): HistoriaDeComisiones | null => {
  const ajuste = coeficientes(indice)
  const [primero] = [...cobros].sort((a, b) => a.month.localeCompare(b.month))
  if (ajuste === null || primero === undefined) return null

  // El mes en curso está incompleto, y uno sin IPC no se puede comparar: quedan afuera.
  const cerrado = sumarMeses(mesActual, -1)
  const hasta = cerrado < ajuste.base ? cerrado : ajuste.base
  const desde = sumarMeses(hasta, -11)
  const antes = sumarMeses(desde, -12)

  const anios = new Map<string, { nominal: number; ajustado: number; desde: string; hasta: string }>()
  const ultimos = { nominal: 0, ajustado: 0 }
  const anteriores = { nominal: 0, ajustado: 0 }
  const companias = new Map<string, { nombre: string; nominal: number; ultimos: number; anteriores: number; ultimoCobro: string }>()
  const titulares: typeof companias = new Map()

  for (const c of cobros) {
    const nominal = Number(c.amount)
    const ajustado = nominal * ajuste.de(c.month)
    const anio = anios.get(c.month.slice(0, 4)) ?? { nominal: 0, ajustado: 0, desde: c.month, hasta: c.month }
    anio.nominal += nominal
    anio.ajustado += ajustado
    if (c.month > anio.hasta) anio.hasta = c.month
    if (c.month < anio.desde) anio.desde = c.month
    anios.set(c.month.slice(0, 4), anio)

    const reciente = c.month >= desde && c.month <= hasta
    const previo = c.month >= antes && c.month < desde
    if (reciente) {
      ultimos.nominal += nominal
      ultimos.ajustado += ajustado
    }
    if (previo) {
      anteriores.nominal += nominal
      anteriores.ajustado += ajustado
    }
    for (const [grupos, nombre] of [
      [companias, c.company],
      [titulares, c.holder ?? 'Sin titular'],
    ] as const) {
      const g = grupos.get(nombre) ?? { nombre, nominal: 0, ultimos: 0, anteriores: 0, ultimoCobro: c.lastOn }
      if (reciente) {
        g.ultimos += ajustado
        g.nominal += nominal
      }
      if (previo) g.anteriores += ajustado
      if (c.lastOn > g.ultimoCobro) g.ultimoCobro = c.lastOn
      grupos.set(nombre, g)
    }
  }

  const ordenar = (grupos: typeof companias): GrupoDeComisiones[] =>
    [...grupos.values()].filter((g) => g.ultimos !== 0 || g.anteriores !== 0).sort((a, b) => b.ultimos - a.ultimos || b.ultimoCobro.localeCompare(a.ultimoCobro) || a.nombre.localeCompare(b.nombre, 'es'))
  const porGrupo = new Map<string, number>()
  for (const c of companias.values()) porGrupo.set(sinRamo(c.nombre), (porGrupo.get(sinRamo(c.nombre)) ?? 0) + c.ultimos)
  const [mayor] = [...porGrupo.entries()].sort((a, b) => b[1] - a[1])
  return {
    base: ajuste.base,
    mayor: mayor === undefined || ultimos.ajustado <= 0 ? null : { nombre: mayor[0], parte: mayor[1] / ultimos.ajustado },
    anios: [...anios.entries()].map(([anio, t]) => ({ anio, ...t })).sort((a, b) => a.anio.localeCompare(b.anio)),
    periodo: { desde, hasta },
    ultimos,
    anteriores: primero.month <= antes ? anteriores : null,
    companias: ordenar(companias),
    titulares: ordenar(titulares),
  }
}
