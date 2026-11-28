// Formato de los textos de la ficha del cliente, aplicado al guardar: nombres de persona
// como nombre propio, razón social en mayúsculas y descripción tipo oración.

const colapsar = (texto: string): string => texto.trim().replace(/\s+/g, ' ')

const esTodoMayusculas = (texto: string): boolean =>
  texto.toLocaleUpperCase('es-AR') === texto && texto.toLocaleLowerCase('es-AR') !== texto

/**
 * Nombre propio: mayúscula en la primera letra de cada palabra («juan pérez» → «Juan
 * Pérez»). Si viene todo en mayúsculas, el resto de cada palabra pasa a minúsculas; si
 * no, se respeta («McDonald» queda igual).
 */
export const properName = (texto: string): string => {
  const limpio = colapsar(texto)
  const base = esTodoMayusculas(limpio) ? limpio.toLocaleLowerCase('es-AR') : limpio
  return base.replace(/(^|[\s'-])(\p{L})/gu, (_t, previo: string, letra: string) => `${previo}${letra.toLocaleUpperCase('es-AR')}`)
}

/** Razón social: todo en mayúsculas. */
export const upperName = (texto: string): string => colapsar(texto).toLocaleUpperCase('es-AR')

/**
 * Tipo oración: mayúscula al empezar cada oración. Si viene todo en mayúsculas, el resto
 * pasa a minúsculas; si no, se respetan las siglas que haya («YPF»).
 */
export const sentenceCase = (texto: string): string => {
  const limpio = colapsar(texto)
  const base = esTodoMayusculas(limpio) ? limpio.toLocaleLowerCase('es-AR') : limpio
  return base.replace(/(^|[.!?]\s+)([¿¡"«(]*)(\p{L})/gu, (_t, previo: string, signos: string, letra: string) => `${previo}${signos}${letra.toLocaleUpperCase('es-AR')}`)
}
