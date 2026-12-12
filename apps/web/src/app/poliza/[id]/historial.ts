/** De a cuántas versiones se muestra el historial. */
export const DE_A = 5

/** Cuántas filas se muestran después de `veces` clics en "Mostrar más". */
export const filasVisibles = (total: number, veces: number): number => Math.min(total, DE_A * (veces + 1))
