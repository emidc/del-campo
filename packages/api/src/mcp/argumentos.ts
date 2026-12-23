// Cómo se leen los argumentos que manda un agente.

import { ErrorDeHerramienta } from './servidor.ts'

export type Args = Readonly<Record<string, unknown>>

export const texto = (a: Args, campo: string): string => {
  const valor = a[campo]
  if (valor === undefined || valor === null) return ''
  if (typeof valor === 'number') return String(valor)
  if (typeof valor !== 'string') throw new ErrorDeHerramienta(`"${campo}" tiene que ser texto.`)
  return valor.trim()
}
