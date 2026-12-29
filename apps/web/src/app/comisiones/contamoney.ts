// Lee los movimientos de ContaMoney (su PDF impreso o el texto copiado) y se queda sólo con
// los «Ingresos por Comisiones». Corre en el navegador: los demás movimientos, que son
// personales, no salen de la computadora de quien importa.

export interface CobroLeido {
  readonly clave: string
  readonly fecha: string
  /** En minúsculas, sin tildes ni espacios de más: agrupa «Berkley» con «berkley». */
  readonly concepto: string
  /** Con dos decimales y punto, como lo guarda la base. */
  readonly importe: string
}

export interface Lectura {
  readonly movimientos: number
  readonly cobros: readonly CobroLeido[]
  /** Fechas que no se pudieron leer como un movimiento completo. */
  readonly sinLeer: number
  /** Ingresos por comisiones en otra moneda: no se importan. */
  readonly otraMoneda: number
  /** Movimientos de otras categorías que nombran comisiones, como las pagadas a productores. */
  readonly otrasComisiones: number
}

const PIE = /\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}(\s*[ap]\.?\s?m\.?)?\s+Movimientos\s*\|\s*ContaMoney|https?:\/\/\S*contamoney\S*(\s+\d+\s*\/\s*\d+)?|Fecha\s+Categor[ií]a\s+Prioridad\s+Concepto\s+Importe/gi
const FECHA = /\b\d{2}-\d{2}-\s*\d{4}\b/g
const MOVIMIENTO = /\b(\d{2})-(\d{2})-\s*(\d{4})\b((?:(?!\b\d{2}-\d{2}-\s*\d{4}\b)[\s\S])*?)\$\s?([A-Z]{2,3})\s*(-?\s?[\d.]+,\d{2})/g
const CATEGORIA = /^ingresos?\s+por\s+comisi[oó]n(?:es)?\s*(?:otros|necesario|imprescindible)?\s*/i

export const normalizar = (texto: string): string =>
  texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()

export const leerMovimientos = (crudo: string): Lectura => {
  const texto = crudo.replace(PIE, ' ')
  const cobros: CobroLeido[] = []
  const repeticiones = new Map<string, number>()
  let [movimientos, otraMoneda, otrasComisiones] = [0, 0, 0]
  for (const [, dia = '', mes = '', anio = '', medio = '', moneda = '', importe = ''] of texto.matchAll(MOVIMIENTO)) {
    movimientos += 1
    const detalle = medio.replace(/\s+/g, ' ').trim()
    if (!CATEGORIA.test(detalle)) {
      if (normalizar(detalle).startsWith("comisi")) otrasComisiones += 1
      continue
    }
    if (moneda !== 'AR') {
      otraMoneda += 1
      continue
    }
    const concepto = normalizar(detalle.replace(CATEGORIA, '')).slice(0, 200) || 'sin concepto'
    const fecha = `${anio}-${mes}-${dia}`
    const decimal = importe.replace(/[\s.]/g, '').replace(',', '.')
    // Dos movimientos iguales el mismo día pueden ser dos cobros: se numeran y se conservan.
    const base = `${fecha}|${concepto}|${decimal}`
    const n = (repeticiones.get(base) ?? 0) + 1
    repeticiones.set(base, n)
    cobros.push({ clave: `${base}|${String(n)}`, fecha, concepto, importe: decimal })
  }
  return { movimientos, cobros, otraMoneda, otrasComisiones, sinLeer: (texto.match(FECHA)?.length ?? 0) - movimientos }
}

/** Junta varios archivos. Si dos se superponen, el mismo movimiento queda una sola vez. */
export const juntar = (lecturas: readonly Lectura[]): Lectura => {
  const cobros = new Map(lecturas.flatMap((l) => l.cobros.map((c) => [c.clave, c] as const)))
  const suma = (de: (l: Lectura) => number): number => lecturas.reduce((n, l) => n + de(l), 0)
  return {
    cobros: [...cobros.values()],
    movimientos: suma((l) => l.movimientos),
    sinLeer: suma((l) => l.sinLeer),
    otraMoneda: suma((l) => l.otraMoneda),
    otrasComisiones: suma((l) => l.otrasComisiones),
  }
}

// ── A qué compañía y titular corresponde cada concepto ─────────────────────────────────────

const COMPANIAS: readonly (readonly [RegExp, string])[] = [
  [/\bla ?segunda\b/, 'La Segunda'],
  [/\bm[ea]ridi?onal\b/, 'Meridional'],
  [/\bzurich\b/, 'Zurich'],
  [/\bberc?kley\b/, 'Berkley'],
  [/\ballianz\b/, 'Allianz'],
  [/\bmercantil\b|\blma\b/, 'Mercantil Andina'],
  [/\bgalicia\b/, 'Galicia'],
  [/\bsancor\b/, 'Sancor'],
  [/\bprevencion\b/, 'Prevención'],
  [/\basociart\b/, 'Asociart'],
  [/\bsmg\b|\bswiss\b/, 'SMG'],
  [/\bintegrity\b/, 'Integrity'],
  [/\btutelar\b/, 'Tutelar'],
  [/\bholando\b|\blhs\b/, 'La Holando'],
  [/\bchubb\b/, 'Chubb'],
  [/\blife\b/, 'Life'],
  [/\bnational\b/, 'National Brokers'],
  [/\baires\b/, 'Aires Brokers'],
  [/\bnorden\b/, 'Norden Brokers'],
  [/\binsur\b/, 'Insur'],
  [/\bla caja\b/, 'La Caja'],
  [/\bsan cristobal\b/, 'San Cristóbal'],
  [/\bfederacion\b/, 'Federación Patronal'],
  [/\bexperta\b/, 'Experta'],
  [/\bprovincia\b/, 'Provincia'],
  [/\bnacion\b/, 'Nación Seguros'],
]

const RAMOS: readonly (readonly [RegExp, string])[] = [
  [/\bart\b|\basoc\.? ?riesg/, 'ART'],
  [/\bpersonas\b/, 'Personas'],
  [/\bgenerales\b/, 'Generales'],
  [/\bretiro\b/, 'Retiro'],
]

const TITULARES: readonly (readonly [RegExp, string])[] = [
  [/\bmanuel\b|\bmanu\b/, 'Manuel'],
  [/\bjimena\b|\bjime\b/, 'Jimena'],
  [/\bvicky\b|\bvictoria\b/, 'Victoria'],
  [/\bjosefina\b|\bjose\b/, 'Josefina'],
]

export interface Sugerencia {
  readonly compania: string
  readonly titular: string
  /** No se reconoció la compañía, o hay una inicial que puede ser de más de una persona. */
  readonly revisar: boolean
}

const primera = (texto: string, opciones: readonly (readonly [RegExp, string])[]): string => opciones.find(([patron]) => patron.test(texto))?.[1] ?? ''

export const sugerir = (concepto: string): Sugerencia => {
  const compania = primera(concepto, COMPANIAS)
  const titular = primera(concepto, TITULARES)
  if (compania === '') return { compania: concepto.charAt(0).toUpperCase() + concepto.slice(1), titular: '', revisar: true }
  const ramo = primera(concepto, RAMOS)
  return {
    // Asociart ya es una ART: no hace falta repetirlo.
    compania: ramo === '' || compania === 'Asociart' ? compania : `${compania} ${ramo}`,
    titular,
    revisar: titular === '' && /(^| )[a-z]( |$)/.test(concepto),
  }
}

export interface GrupoDeConcepto extends Sugerencia {
  readonly concepto: string
  readonly cantidad: number
  readonly total: number
  readonly desde: string
  readonly hasta: string
}

/** Un renglón por concepto: primero los que hay que revisar, después los de más importe. */
export const agrupar = (
  cobros: readonly CobroLeido[],
  conocidos: readonly { readonly concepto: string; readonly compania: string; readonly titular: string }[],
): GrupoDeConcepto[] => {
  const porConcepto = new Map(conocidos.map((c) => [c.concepto, c]))
  const grupos = new Map<string, { cantidad: number; total: number; desde: string; hasta: string }>()
  for (const c of cobros) {
    const g = grupos.get(c.concepto) ?? { cantidad: 0, total: 0, desde: c.fecha, hasta: c.fecha }
    g.cantidad += 1
    g.total += Number(c.importe)
    if (c.fecha < g.desde) g.desde = c.fecha
    if (c.fecha > g.hasta) g.hasta = c.fecha
    grupos.set(c.concepto, g)
  }
  return [...grupos.entries()]
    .map(([concepto, g]) => {
      const antes = porConcepto.get(concepto)
      return { concepto, ...g, ...(antes === undefined ? sugerir(concepto) : { compania: antes.compania, titular: antes.titular, revisar: false }) }
    })
    .sort((a, b) => Number(b.revisar) - Number(a.revisar) || b.total - a.total)
}

/** Los que figuran más de una vez el mismo día con el mismo concepto e importe. */
export const repetidos = (cobros: readonly CobroLeido[]): readonly CobroLeido[] => cobros.filter((c) => !c.clave.endsWith('|1'))
