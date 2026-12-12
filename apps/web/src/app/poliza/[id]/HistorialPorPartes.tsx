'use client'

// La tabla del historial de versiones: muestra las 5 más recientes y, con un botón
// discreto, 5 más cada vez.

import type { ReactNode } from 'react'
import { useState } from 'react'

import { DE_A, filasVisibles } from './historial'

export function HistorialPorPartes({ encabezado, filas }: { readonly encabezado: ReactNode; readonly filas: readonly ReactNode[] }) {
  const [veces, setVeces] = useState(0)
  const visibles = filasVisibles(filas.length, veces)
  const faltan = filas.length - visibles
  return (
    <>
      <div className="desborde">
        <table>
          <thead>{encabezado}</thead>
          <tbody>{filas.slice(0, visibles)}</tbody>
        </table>
      </div>
      {faltan > 0 ? (
        <p className="meta">
          <button type="button" className="boton-enlace" onClick={() => { setVeces((v) => v + 1); }}>
            Mostrar {String(Math.min(DE_A, faltan))} más
          </button>{' '}
          · {String(visibles)} de {String(filas.length)}
        </p>
      ) : null}
    </>
  )
}
