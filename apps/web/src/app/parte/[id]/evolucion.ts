// La evolución de la exposición de una empresa a sus riesgos, para el gráfico del Resumen:
// se reproducen las versiones de cada riesgo día por día y se suma el puntaje (P × I × V) de
// los que estaban vigentes al cierre de cada día.

/** Desde acá un riesgo es alto o crítico: el mismo corte que `BANDAS` en riesgos.ts (lo cuida el test). */
export const PUNTAJE_GRAVE = 30

export interface VersionDeRiesgo {
  readonly itemId: string
  readonly fields: Readonly<Record<string, string>>
  readonly retired: boolean
  readonly createdAt: string
}

export interface PuntoDeExposicion {
  /** AAAA-MM-DD, en Argentina. */
  readonly dia: string
  /** Suma de P × I × V de los riesgos vigentes. */
  readonly exposicion: number
  /** Riesgos vigentes en banda alta o crítica. */
  readonly graves: number
}

export interface Evolucion {
  readonly puntos: readonly PuntoDeExposicion[]
  /** El punto más alto, para medir cuánto se redujo desde ahí. */
  readonly maximo: PuntoDeExposicion | null
  /** Cuánto bajó la exposición actual desde el máximo, de 0 a 100. */
  readonly reduccion: number
}

const diaEnArgentina = (iso: string): string =>
  new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' })

const puntaje = (campos: Readonly<Record<string, string>>): number | null => {
  let p = 1
  for (const v of [campos.probabilidad, campos.impacto, campos.vulnerabilidad]) {
    if (v === undefined || !/^[1-5]$/.test(v)) return null
    p *= Number(v)
  }
  return p
}

/** `versiones` en el orden en que se guardaron. Si el último cambio fue antes de hoy, la serie llega hasta hoy. */
export const evolucionDeExposicion = (versiones: readonly VersionDeRiesgo[], hoy: string): Evolucion => {
  const vigentes = new Map<string, number | null>()
  const puntos: PuntoDeExposicion[] = []
  const cerrar = (dia: string) => {
    const puntajes = [...vigentes.values()]
    const punto = {
      dia,
      exposicion: puntajes.reduce<number>((suma, p) => suma + (p ?? 0), 0),
      graves: puntajes.filter((p) => p !== null && p >= PUNTAJE_GRAVE).length,
    }
    if (puntos.at(-1)?.dia === dia) puntos[puntos.length - 1] = punto
    else puntos.push(punto)
  }
  for (const v of versiones) {
    const dia = diaEnArgentina(v.createdAt)
    if (v.retired) vigentes.delete(v.itemId)
    else vigentes.set(v.itemId, puntaje(v.fields))
    cerrar(dia)
  }
  const ultimo = puntos.at(-1)
  if (ultimo !== undefined && ultimo.dia < hoy) puntos.push({ ...ultimo, dia: hoy })
  const maximo = puntos.reduce<PuntoDeExposicion | null>((m, p) => (m === null || p.exposicion > m.exposicion ? p : m), null)
  const actual = puntos.at(-1)
  const reduccion =
    maximo === null || actual === undefined || maximo.exposicion === 0
      ? 0
      : Math.round(((maximo.exposicion - actual.exposicion) / maximo.exposicion) * 100)
  return { puntos, maximo, reduccion }
}
