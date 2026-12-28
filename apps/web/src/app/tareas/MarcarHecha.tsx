'use client'

// El círculo de cada fila: marca la tarea como hecha, o la reabre, sin abrirla.

import type { TaskStatus } from '@del-campo/api'
import { useOptimistic, useTransition } from 'react'

import { IconoCheck } from '@/app/_componentes/Iconos'

import { useAvisos } from './AvisosDeTareas'

export function MarcarHecha({
  id,
  titulo,
  estado,
  sinHacer,
}: {
  readonly id: string
  readonly titulo: string
  readonly estado: TaskStatus
  /** Cuántas de sus asignaciones siguen pendientes. */
  readonly sinHacer: number
}) {
  const { pasarA } = useAvisos()
  const [visto, setVisto] = useOptimistic(estado)
  const [enCurso, iniciar] = useTransition()
  const hecha = visto === 'HECHA'
  const accion = estado === 'HECHA' ? 'Reabrir' : 'Marcar hecha'
  return (
    <button
      type="button"
      className={hecha ? 'hacer hacer--hecha' : 'hacer'}
      title={accion}
      aria-label={`${accion}: ${titulo}`}
      onClick={() => {
        if (enCurso) return
        const hacia: TaskStatus = estado === 'HECHA' ? 'PENDIENTE' : 'HECHA'
        iniciar(async () => {
          setVisto(hacia)
          await pasarA(id, estado, hacia, sinHacer)
        })
      }}
    >
      <IconoCheck />
    </button>
  )
}
