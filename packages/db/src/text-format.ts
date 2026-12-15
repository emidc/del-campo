// Formato de los nombres y textos que se guardan: personas, empresas, interlocutores y
// vehículos como nombre propio; descripciones tipo oración. Lo que llega todo en
// mayúsculas (casi todo lo que vino de Zoho) se lleva a minúsculas antes; lo que llega
// escrito con minúsculas se respeta, salvo la primera letra de cada palabra.

const colapsar = (texto: string): string => texto.trim().replace(/\s+/g, ' ')

/** Tiene letras y ninguna en minúscula. */
export const esTodoMayusculas = (texto: string): boolean =>
  texto.toLocaleUpperCase('es-AR') === texto && texto.toLocaleLowerCase('es-AR') !== texto

/** Las formas societarias, que quedan en mayúsculas («S.A.», «SRL»). */
const SIGLAS_SOCIETARIAS = new Set([
  'sa', 'sas', 'sau', 'srl', 'sh', 'sc', 'sca', 'saci', 'sacif', 'sacifi', 'sacifia', 'saic', 'saica', 'saicf', 'saicyf', 'sgr', 'ute', 'sapem', 'llc',
])
/** Van en minúscula salvo al principio: «Juan de la Cruz», «Pérez y Cía», «SA en formación». */
const CONECTORES = new Set(['de', 'del', 'y', 'en'])
/** Van en minúscula después de «de»: «María de los Ángeles», «Transportes de la Costa». */
const ARTICULOS = new Set(['la', 'las', 'los', 'el'])
const ROMANOS = new Set(['ii', 'iii', 'iv', 'vi', 'vii', 'viii', 'ix', 'xi', 'xii'])
const VOCALES = /[aeiouáéíóúü]/u

const clave = (palabra: string): string => palabra.toLocaleLowerCase('es-AR').replace(/[^\p{L}]/gu, '')

/** Una palabra que va en mayúsculas tal como vino: sigla societaria, iniciales con punto, sigla sin vocales, código con números o número romano. */
const quedaEnMayusculas = (palabra: string, desdeMayusculas: boolean): boolean => {
  const letras = clave(palabra)
  if (SIGLAS_SOCIETARIAS.has(letras)) return true
  if (/^(\p{L}\.){2,}$/u.test(palabra)) return true
  if (!desdeMayusculas) return false
  if (/\p{N}/u.test(palabra) && /\p{L}/u.test(palabra)) return true
  return letras.length >= 2 && (!VOCALES.test(letras) || ROMANOS.has(letras))
}

/**
 * Nombre propio: mayúscula en la primera letra de cada palabra («juan pérez» → «Juan
 * Pérez»), con «de», «del», «y» y los artículos después de «de» en minúscula. Si viene todo
 * en mayúsculas, el resto de cada palabra pasa a minúsculas, salvo las siglas («TRANSPORTES
 * DEL SUR S.A.» → «Transportes del Sur S.A.», «YPF» y «4X4» quedan); si no, se respeta
 * («McDonald» queda igual).
 */
export const properName = (texto: string): string => {
  const limpio = colapsar(texto)
  const desdeMayusculas = esTodoMayusculas(limpio)
  const palabras = limpio === '' ? [] : limpio.split(' ')
  return palabras
    .map((palabra, i) => {
      if (quedaEnMayusculas(palabra, desdeMayusculas)) return palabra.toLocaleUpperCase('es-AR')
      const base = desdeMayusculas ? palabra.toLocaleLowerCase('es-AR') : palabra
      if (i > 0 && (CONECTORES.has(base) || (ARTICULOS.has(base) && clave(palabras[i - 1] ?? '') === 'de'))) return base
      return base.replace(/(^|[^\p{L}\p{N}])(\p{L})/gu, (_t, previo: string, letra: string) => `${previo}${letra.toLocaleUpperCase('es-AR')}`)
    })
    .join(' ')
}

/**
 * El modelo de un vehículo: como nombre propio, pero las palabras cortas que siguen al
 * nombre del modelo son versiones y quedan en mayúsculas («AMAROK 2.0 TDI 4X2 HIGHLINE» →
 * «Amarok 2.0 TDI 4X2 Highline»). Lo que no viene todo en mayúsculas queda como vino.
 */
export const vehicleModel = (texto: string): string => {
  const limpio = colapsar(texto)
  if (!esTodoMayusculas(limpio)) return limpio
  const [primera = '', ...resto] = limpio.split(' ')
  return [properName(primera), ...resto.map((p) => (clave(p).length <= 3 ? p : properName(p)))].join(' ')
}

/** Un CUIT de 11 dígitos con guiones (20-34068833-4). Lo que no tiene 11 dígitos queda como vino. */
export const formatCuit = <T extends string | null>(cuit: T): T => {
  if (cuit === null) return cuit
  const d = cuit.replace(/\D/g, '')
  return (d.length === 11 ? `${d.slice(0, 2)}-${d.slice(2, 10)}-${d.slice(10)}` : cuit) as T
}

/** Un DNI sólo con sus dígitos, sin puntos ni espacios. */
export const formatDni = <T extends string | null>(dni: T): T => (dni === null ? dni : (dni.replace(/\D/g, '') || dni) as T)

/**
 * Tipo oración: mayúscula al empezar cada oración. Si viene todo en mayúsculas, el resto
 * pasa a minúsculas; si no, se respetan las siglas que haya («YPF»).
 */
export const sentenceCase = (texto: string): string => {
  const limpio = colapsar(texto)
  const base = esTodoMayusculas(limpio) ? limpio.toLocaleLowerCase('es-AR') : limpio
  return base.replace(/(^|[.!?]\s+)([¿¡"«(]*)(\p{L})/gu, (_t, previo: string, signos: string, letra: string) => `${previo}${signos}${letra.toLocaleUpperCase('es-AR')}`)
}

/** Un texto largo que vino todo en mayúsculas, tipo oración renglón por renglón; si no, queda como vino. */
export const sentenceCaseByLine = (texto: string): string =>
  esTodoMayusculas(texto) ? texto.split(/\r?\n/).map((renglon) => sentenceCase(renglon)).join('\n') : texto
