// T-0061 — Qué muestra la sección Riesgos de la ficha: las pestañas internas, los nombres de
// cada valor guardado y el código que se le sugiere a un ítem nuevo. El componente sólo dibuja.

import type { RiskList } from '@del-campo/api'

export const SUBSECCIONES = [
  'resumen',
  'riesgos',
  'plan',
  'polizas',
  'evidencia',
  'acciones',
  'transferencia',
  'retenciones',
  'faltantes',
  'fuentes',
  'relevamientos',
  'conclusiones',
] as const
export type Subseccion = (typeof SUBSECCIONES)[number]

export const esSubseccion = (valor: string | undefined): valor is Subseccion =>
  valor !== undefined && (SUBSECCIONES as readonly string[]).includes(valor)

/** Las cinco pantallas de riesgos; cada lista vive en una de ellas. */
export const PESTANAS = ['resumen', 'riesgos', 'plan', 'polizas', 'evidencia'] as const
export type Pestana = (typeof PESTANAS)[number]

export const pestanaDe = (s: Subseccion): Pestana => {
  switch (s) {
    case 'acciones':
      return 'plan'
    case 'transferencia':
    case 'retenciones':
      return 'polizas'
    case 'faltantes':
    case 'fuentes':
    case 'relevamientos':
    case 'conclusiones':
      return 'evidencia'
    default:
      return s
  }
}

export const NOMBRE_DE_LISTA: Readonly<Record<RiskList, string>> = {
  RIESGO: 'Riesgos',
  ACCION: 'Acciones',
  TRANSFERENCIA: 'Transferencia',
  RETENCION: 'Retenciones',
  FALTANTE: 'Información faltante',
  FUENTE: 'Fuentes',
}

/**
 * El código siguiente de la lista, con el formato de los que ya hay: R30 después de R29, A27
 * después de A26 (con el cero si la lista lo usa). Fuentes no se numera: queda vacío.
 */
export const codigoSiguiente = (prefijo: string, codigos: readonly string[]): string => {
  if (prefijo === '') return ''
  const patron = new RegExp(`^${prefijo}(\\d+)$`)
  const numeros = codigos.map((c) => patron.exec(c)).filter((m) => m !== null)
  const mayor = Math.max(0, ...numeros.map((m) => Number(m[1])))
  const ancho = Math.max(1, ...numeros.map((m) => m[1]?.length ?? 1))
  return `${prefijo}${String(mayor + 1).padStart(ancho, '0')}`
}

export const RESULTADO: Readonly<Record<string, string>> = {
  CUMPLE: 'Cumple',
  PARCIAL: 'Parcial',
  NO_CUMPLE: 'No cumple',
  NO_EXISTE: 'No existe',
  NO_VERIFICADO: 'No verificado',
}

export const ASPECTO: Readonly<Record<string, string>> = {
  PROTECCION: 'Protección',
  MANTENIMIENTO: 'Mantenimiento',
  PRUEBA: 'Prueba',
  HALLAZGO: 'Hallazgo',
}

export const PRIORIDAD: Readonly<Record<string, string>> = { CRITICA: 'Crítica', ALTA: 'Alta', MEDIA: 'Media', BAJA: 'Baja' }

export const ESTADO_DE_CONDICION: Readonly<Record<string, string>> = {
  DESCONOCIDO: 'Desconocida',
  DECLARADO: 'Declarada por el cliente',
  CONFIRMADO: 'Confirmada',
  PROPUESTO: 'Propuesta por el agente',
}

export const NIVEL: Readonly<Record<number, string>> = {
  1: '1 · Orientar',
  2: '2 · Caracterizar',
  3: '3 · Cobertura',
  4: '4 · Normativa o mercado',
}

/** `zona_inundable` → «Zona inundable». */
export const atributo = (clave: string): string => {
  const texto = clave.replaceAll('_', ' ')
  return texto.charAt(0).toUpperCase() + texto.slice(1)
}

// ── Bandas, mapa de calor y filtros de la lista Riesgos ─────────────────────────────────────

/** Bandas del puntaje P × V × I (de 1 a 125), aprobadas por Emiliano y Manuel el 06/12/2026. */
export const BANDAS = [
  { clave: 'critico', nombre: 'Crítico', desde: 45, rango: '45 o más' },
  { clave: 'alto', nombre: 'Alto', desde: 30, rango: '30 a 44' },
  { clave: 'medio', nombre: 'Medio', desde: 15, rango: '15 a 29' },
  { clave: 'bajo', nombre: 'Bajo', desde: 1, rango: 'menos de 15' },
] as const
export type Banda = (typeof BANDAS)[number]['clave'] | 'sin_valorar'

export const NOMBRE_DE_BANDA: Readonly<Record<Banda, string>> = {
  critico: 'Crítico',
  alto: 'Alto',
  medio: 'Medio',
  bajo: 'Bajo',
  sin_valorar: 'Sin valorar',
}

export const esBanda = (valor: string | undefined): valor is Banda => valor !== undefined && Object.hasOwn(NOMBRE_DE_BANDA, valor)

export const banda = (puntaje: number | null): Banda =>
  puntaje === null ? 'sin_valorar' : (BANDAS.find((b) => puntaje >= b.desde)?.clave ?? 'bajo')

/** Columnas del mapa de calor: tramos de probabilidad × vulnerabilidad (de 1 a 25). */
export const TRAMOS_PV = [
  [1, 4],
  [5, 8],
  [9, 12],
  [13, 16],
  [17, 25],
] as const

const nivel = (valor: string | undefined): number | null => (valor !== undefined && /^[1-5]$/.test(valor) ? Number(valor) : null)

/** La celda del mapa de un riesgo, como «impacto-tramo» (p. ej. «5-2»); `null` si le falta algún factor. */
export const celdaDe = (campos: Readonly<Record<string, string>>): string | null => {
  const p = nivel(campos.probabilidad)
  const v = nivel(campos.vulnerabilidad)
  const i = nivel(campos.impacto)
  if (p === null || v === null || i === null) return null
  const tramo = TRAMOS_PV.findIndex(([, hasta]) => p * v <= hasta)
  return `${String(i)}-${String(tramo)}`
}

const ORDEN_DE_BANDA: readonly Banda[] = ['sin_valorar', 'bajo', 'medio', 'alto', 'critico']

/** La banda más grave de una lista (la de una celda del mapa con varios riesgos). */
export const bandaMasGrave = (bandas: readonly Banda[]): Banda =>
  bandas.reduce<Banda>((max, b) => (ORDEN_DE_BANDA.indexOf(b) > ORDEN_DE_BANDA.indexOf(max) ? b : max), 'sin_valorar')

/** Una celda vacía se pinta con la banda del puntaje en el medio del tramo; una con riesgos, con la más grave de ellos. */
export const bandaDeCelda = (impacto: number, tramo: number): Banda => {
  const [desde, hasta] = TRAMOS_PV[tramo] ?? [1, 1]
  return banda(Math.round(((desde + hasta) / 2) * impacto))
}

/** Impacto 5: consecuencia catastrófica, se marca aparte de la banda. */
export const esCatastrofico = (campos: Readonly<Record<string, string>>): boolean => campos.impacto === '5'

export const SIN_TRATAMIENTO = 'Sin cargar'

export interface FiltrosDeRiesgos {
  readonly banda: Banda | null
  readonly tratamiento: string | null
  readonly celda: string | null
  readonly buscar: string
}

export const SIN_FILTROS: FiltrosDeRiesgos = { banda: null, tratamiento: null, celda: null, buscar: '' }

const plano = (texto: string): string => texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

/** Los riesgos que pasan los filtros. La búsqueda mira sólo el nombre del riesgo. */
export const filtrarRiesgos = <T extends { readonly fields: Readonly<Record<string, string>>; readonly score: number | null }>(
  riesgos: readonly T[],
  f: FiltrosDeRiesgos,
): T[] => {
  const buscado = plano(f.buscar.trim())
  return riesgos.filter(
    (r) =>
      (f.banda === null || banda(r.score) === f.banda) &&
      (f.tratamiento === null || (r.fields.tratamiento ?? SIN_TRATAMIENTO) === f.tratamiento) &&
      (f.celda === null || celdaDe(r.fields) === f.celda) &&
      (buscado === '' || plano(r.fields.riesgo ?? '').includes(buscado)),
  )
}

// ── Resumen de riesgos de la empresa ────────────────────────────────────────────────────────

/** Estados de una acción que ya no piden trabajo. */
const CERRADAS = new Set(['Verificada', 'Descartada'])

interface ItemResumible {
  readonly list: string
  readonly retired: boolean
  readonly fields: Readonly<Record<string, string>>
  readonly score: number | null
}

export interface ResumenDeRiesgos {
  readonly porBanda: Readonly<Record<Banda, number>>
  readonly catastroficos: number
  readonly sinTratamiento: number
  readonly acciones: {
    readonly pendientes: number
    readonly enCurso: number
    readonly porVerificar: number
    readonly vencidas: number
    readonly cerradas: number
  }
}

/** Una acción abierta con fecha objetivo anterior a hoy (AAAA-MM-DD). */
export const estaVencida = (campos: Readonly<Record<string, string>>, hoy: string): boolean => {
  const fecha = campos.fecha_objetivo ?? ''
  return /^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha < hoy && !CERRADAS.has(campos.estado ?? '')
}

export const resumirRiesgos = (items: readonly ItemResumible[], hoy: string): ResumenDeRiesgos => {
  const riesgos = items.filter((i) => i.list === 'RIESGO' && !i.retired)
  const acciones = items.filter((i) => i.list === 'ACCION' && !i.retired)
  const porBanda: Record<Banda, number> = { critico: 0, alto: 0, medio: 0, bajo: 0, sin_valorar: 0 }
  for (const r of riesgos) porBanda[banda(r.score)] += 1
  const conEstado = (e: string) => acciones.filter((a) => (a.fields.estado ?? 'Pendiente') === e).length
  return {
    porBanda,
    catastroficos: riesgos.filter((r) => esCatastrofico(r.fields)).length,
    sinTratamiento: riesgos.filter((r) => (r.fields.tratamiento ?? 'Sin decidir') === 'Sin decidir').length,
    acciones: {
      pendientes: conEstado('Pendiente'),
      enCurso: conEstado('En curso'),
      porVerificar: conEstado('Ejecutada por verificar'),
      vencidas: acciones.filter((a) => estaVencida(a.fields, hoy)).length,
      cerradas: acciones.filter((a) => CERRADAS.has(a.fields.estado ?? '')).length,
    },
  }
}
