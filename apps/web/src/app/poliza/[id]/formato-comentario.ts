// Formato de los comentarios de la póliza: un Markdown chico, para que se lean mejor los que
// escribe el equipo y los que deja el agente de emisión. Admite títulos (#), viñetas (- o *),
// listas numeradas (1.), **negrita**, *cursiva* o _cursiva_ y ==resaltado==. Lo demás queda
// como texto.

export type Bloque =
  | { readonly tipo: 'titulo'; readonly texto: string }
  | { readonly tipo: 'parrafo'; readonly lineas: readonly string[] }
  | { readonly tipo: 'vinetas' | 'numerada'; readonly items: readonly string[] }

export interface Tramo {
  readonly texto: string
  readonly negrita?: true
  readonly cursiva?: true
  readonly resaltado?: true
}

const TITULO = /^#{1,6}\s+(.*)$/
const VINETA = /^\s*[-*•]\s+(.*)$/
const NUMERO = /^\s*\d+[.)]\s+(.*)$/

/** El texto en bloques: títulos, párrafos (separados por una línea vacía) y listas. */
export const bloques = (texto: string): Bloque[] => {
  interface Lista {
    readonly tipo: 'vinetas' | 'numerada'
    readonly items: string[]
  }
  const salida: Bloque[] = []
  const actual: { parrafo: string[]; lista: Lista | null } = { parrafo: [], lista: null }
  const cerrar = () => {
    if (actual.parrafo.length > 0) salida.push({ tipo: 'parrafo', lineas: actual.parrafo })
    if (actual.lista !== null) salida.push(actual.lista)
    actual.parrafo = []
    actual.lista = null
  }
  for (const linea of texto.replace(/\r\n?/g, '\n').split('\n')) {
    const titulo = TITULO.exec(linea)
    const item = VINETA.exec(linea) ?? NUMERO.exec(linea)
    if (linea.trim() === '') cerrar()
    else if (titulo) {
      cerrar()
      salida.push({ tipo: 'titulo', texto: titulo[1] ?? '' })
    } else if (item) {
      const tipo = VINETA.test(linea) ? 'vinetas' : 'numerada'
      if (actual.lista?.tipo !== tipo) cerrar()
      actual.lista ??= { tipo, items: [] }
      actual.lista.items.push(item[1] ?? '')
    } else if (actual.lista !== null && actual.lista.items.length > 0 && /^\s{2,}\S/.test(linea)) {
      const ultimo = actual.lista.items.length - 1
      actual.lista.items[ultimo] = `${actual.lista.items[ultimo] ?? ''} ${linea.trim()}`
    } else {
      if (actual.lista !== null) cerrar()
      actual.parrafo.push(linea)
    }
  }
  cerrar()
  return salida
}

const MARCA = /(\*\*[^*\n]+?\*\*|==[^=\n]+?==|\*[^*\s][^*\n]*?\*|(?<![\w])_[^_\s][^_\n]*?_(?![\w]))/

/** Una línea en tramos con su estilo. Las marcas se pueden anidar una vez (**==así==**). */
export const tramos = (linea: string, base: Omit<Tramo, 'texto'> = {}): Tramo[] => {
  const salida: Tramo[] = []
  let resto = linea
  for (;;) {
    const m = MARCA.exec(resto)
    if (m === null) break
    if (m.index > 0) salida.push({ ...base, texto: resto.slice(0, m.index) })
    const marca = m[0]
    if (marca.startsWith('**')) salida.push(...tramos(marca.slice(2, -2), { ...base, negrita: true }))
    else if (marca.startsWith('==')) salida.push(...tramos(marca.slice(2, -2), { ...base, resaltado: true }))
    else salida.push(...tramos(marca.slice(1, -1), { ...base, cursiva: true }))
    resto = resto.slice(m.index + marca.length)
  }
  if (resto !== '') salida.push({ ...base, texto: resto })
  return salida
}
