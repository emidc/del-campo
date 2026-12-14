// La grilla de un mes: semanas de lunes a domingo, con los días de los meses vecinos para
// completarlas. Todo en fechas `YYYY-MM-DD`, sin zonas horarias.

export interface DiaDeLaGrilla {
  readonly fecha: string
  readonly delMes: boolean
}

const MES = /^(\d{4})-(0[1-9]|1[0-2])$/

const iso = (d: Date): string => d.toISOString().slice(0, 10)

/** El mes pedido (`YYYY-MM`) o, si no es válido, el de `hoy`. */
export const mesDe = (pedido: string | undefined, hoy: string): string => (pedido !== undefined && MES.test(pedido) ? pedido : hoy.slice(0, 7))

/** El mes anterior o el siguiente. */
export const moverMes = (mes: string, cuanto: number): string => {
  const d = new Date(`${mes}-01T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + cuanto)
  return iso(d).slice(0, 7)
}

/** Las semanas que muestran el mes completo. */
export const grillaDelMes = (mes: string): DiaDeLaGrilla[][] => {
  const primero = new Date(`${mes}-01T00:00:00Z`)
  // getUTCDay: 0 es domingo. La semana empieza el lunes.
  const corrimiento = (primero.getUTCDay() + 6) % 7
  const inicio = new Date(primero)
  inicio.setUTCDate(1 - corrimiento)
  const semanas: DiaDeLaGrilla[][] = []
  const d = new Date(inicio)
  do {
    const semana: DiaDeLaGrilla[] = []
    for (let i = 0; i < 7; i++) {
      semana.push({ fecha: iso(d), delMes: iso(d).startsWith(mes) })
      d.setUTCDate(d.getUTCDate() + 1)
    }
    semanas.push(semana)
  } while (iso(d).startsWith(mes))
  return semanas
}

/** Si un evento de `desde` a `hasta` cae en `dia`. */
export const ocupa = (desde: string, hasta: string, dia: string): boolean => desde <= dia && dia <= hasta

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

/** «Diciembre de 2026». */
export const nombreDelMes = (mes: string): string => {
  const nombre = MESES[Number(mes.slice(5, 7)) - 1] ?? ''
  return `${nombre.charAt(0).toUpperCase()}${nombre.slice(1)} de ${mes.slice(0, 4)}`
}
