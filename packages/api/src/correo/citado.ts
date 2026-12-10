// El texto citado de una respuesta: lo que el programa de correo copia debajo («El lun, …
// escribió:», el encabezado «De: / Enviado:» de Outlook, las líneas con «>»). En un tema
// cada correo se guarda una sola vez, así que lo citado repite lo que ya está más arriba:
// se muestra plegado. Un reenvío no es cita: su contenido es lo que se quiso compartir.

export interface TextoSeparado {
  /** Lo que escribió quien envió el correo. */
  readonly propio: string
  /** Lo citado de correos anteriores, o nulo si no hay. */
  readonly citado: string | null
}

const SEPARADOR_ORIGINAL = /^\s*-{2,}\s*(mensaje original|original message)\s*-{2,}\s*$/i
const REENVIO = /^\s*-{2,}\s*(forwarded message|mensaje reenviado)\s*-{2,}\s*$/i
const DE = /^\s*\*?(de|from)\s*:\*?\s/i
const ENVIADO = /^\s*\*?(enviado|sent|fecha|date)\s*:\*?\s/i
const ESCRIBIO = /(escribió|wrote|a écrit)\s*:\s*$/i
const ENCABEZADO = /^\s*(el|on)\s/i
const RAYA = /^\s*_{10,}\s*$/

/** El primer renglón de la cita, o -1. */
const comienzoDeLaCita = (lineas: readonly string[]): number => {
  for (let i = 0; i < lineas.length; i += 1) {
    const linea = lineas[i] ?? ''
    if (SEPARADOR_ORIGINAL.test(linea)) return i
    if (DE.test(linea) && lineas.slice(i + 1, i + 5).some((l) => ENVIADO.test(l))) {
      const anterior = lineas.slice(0, i).reverse().find((l) => l.trim() !== '') ?? ''
      if (!REENVIO.test(anterior)) return i
    }
    // «El lun, 9 dic 2026 a las 10:15, Ana (<ana@…>) escribió:» puede ocupar hasta tres renglones.
    if (ESCRIBIO.test(linea)) {
      for (let j = i; j >= Math.max(0, i - 2); j -= 1) {
        if (ENCABEZADO.test(lineas[j] ?? '')) return j
      }
    }
    if (linea.startsWith('>') && lineas.slice(i).every((l) => l.trim() === '' || l.startsWith('>'))) return i
  }
  return -1
}

export const separarCitado = (texto: string): TextoSeparado => {
  const lineas = texto.replace(/\r\n?/g, '\n').split('\n')
  const inicio = comienzoDeLaCita(lineas)
  if (inicio <= 0) return { propio: texto.trim(), citado: null }
  const propias = lineas.slice(0, inicio)
  while (propias.length > 0 && ((propias.at(-1) ?? '').trim() === '' || RAYA.test(propias.at(-1) ?? ''))) propias.pop()
  const propio = propias.join('\n').trim()
  if (propio === '') return { propio: texto.trim(), citado: null }
  return { propio, citado: lineas.slice(inicio).join('\n').trim() }
}
