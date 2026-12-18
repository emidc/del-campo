'use client'

// «Pagada completa» desde la fila de Pagos: marca como pagadas esta cuota y todas las que
// siguen de la póliza. Se deshace desmarcando cada cuota en la póliza.

import { useState, useTransition } from 'react'

import { marcarPagadaCompletaDesde } from '../_cuotas/acciones'

export function PagadaCompleta({ poliza, numeroDePoliza, cuota }: { readonly poliza: string; readonly numeroDePoliza: string; readonly cuota: number }) {
  const [error, setError] = useState<string | null>(null)
  const [guardando, iniciar] = useTransition()
  return (
    <>
      <button
        type="button"
        className="boton boton--secundario boton--chico"
        disabled={guardando}
        aria-busy={guardando}
        title={`Marca como pagadas la cuota ${String(cuota)} y todas las siguientes de la póliza ${numeroDePoliza}`}
        onClick={() => {
          setError(null)
          iniciar(async () => {
            const r = await marcarPagadaCompletaDesde(poliza, cuota)
            if (!r.ok) setError(r.error)
          })
        }}
      >
        {guardando ? 'Guardando…' : 'Pagada completa'}
      </button>
      {error === null ? null : (
        <span className="error-en-fila" role="alert">
          {error}
        </span>
      )}
    </>
  )
}
