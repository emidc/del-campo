'use client'

// La casilla de un requisito de un siniestro, una renovación o una oportunidad: se guarda al tildar o destildar, sin botón. Si
// falla, vuelve al valor guardado y muestra el error.

import { useState, useTransition } from 'react'

import type { Resultado } from '@/app/_componentes/Edicion'

import { tildarRequisito } from './acciones'

export function CasillaDeRequisito({
  siniestro,
  requisito,
  nombre,
  cumplido,
  bloqueada = false,
  accion = tildarRequisito,
}: {
  readonly siniestro: string
  readonly requisito: string
  readonly nombre: string
  readonly cumplido: boolean
  /** Un cerrado se lee, no se tilda. */
  readonly bloqueada?: boolean
  /** Cómo se guarda; por defecto, la de siniestros. */
  readonly accion?: (gestion: string, requisito: string, cumplido: boolean) => Promise<Resultado>
}) {
  const [marcada, setMarcada] = useState(cumplido)
  const [error, setError] = useState<string | null>(null)
  const [enCurso, iniciar] = useTransition()

  const cambiar = (valor: boolean) => {
    setMarcada(valor)
    setError(null)
    iniciar(async () => {
      const resultado = await accion(siniestro, requisito, valor)
      if (resultado?.ok === false) {
        setMarcada(!valor)
        setError(resultado.error)
      }
    })
  }

  return (
    <label className="requisito__casilla">
      <input
        type="checkbox"
        checked={marcada}
        disabled={enCurso || bloqueada}
        onChange={(e) => {
          cambiar(e.target.checked)
        }}
      />
      <span className="requisito__nombre">{nombre}</span>
      {error === null ? null : (
        <span className="error-en-fila" role="alert">
          {error}
        </span>
      )}
    </label>
  )
}
