'use client'

// La barra de una tarea, en el panel y en la ficha: Pendiente o En curso con un toque, cómo
// viene el vencimiento y «Marcar hecha». Bloqueada y En revisión se eligen en Datos; si la
// tarea está en uno de esos estados, también se ve acá.

import type { TaskStatus } from '@del-campo/api'
import { useRouter } from 'next/navigation'
import { useOptimistic, useTransition } from 'react'

import { useAvisos } from './AvisosDeTareas'

export function BarraDeTarea({
  id,
  estado,
  nombres,
  vence,
  cerrada,
  sinHacer,
  cerrar,
}: {
  readonly id: string
  readonly estado: TaskStatus
  readonly nombres: Readonly<Record<TaskStatus, string>>
  /** El chip del vencimiento: su clase y su texto. */
  readonly vence: { readonly clase: string; readonly texto: string }
  /** El día en que se cerró, si está hecha. */
  readonly cerrada: string | null
  /** Cuántas de sus asignaciones siguen pendientes. */
  readonly sinHacer: number
  /** A dónde ir al marcarla hecha: la lista sin el panel. */
  readonly cerrar?: string
}) {
  const { pasarA } = useAvisos()
  const router = useRouter()
  const [visto, setVisto] = useOptimistic(estado)
  const [enCurso, iniciar] = useTransition()

  const cambiar = (hacia: TaskStatus) => {
    if (enCurso || hacia === estado) return
    iniciar(async () => {
      setVisto(hacia)
      const pudo = await pasarA(id, estado, hacia, sinHacer)
      if (pudo && hacia === 'HECHA' && cerrar !== undefined) router.replace(cerrar, { scroll: false })
    })
  }

  if (estado === 'HECHA') {
    return (
      <div className="cierre cierre--gestion">
        <p>
          <strong>Hecha{cerrada === null ? '' : ` el ${cerrada}`}.</strong>
        </p>
        <button
          type="button"
          className="boton boton--secundario boton--chico"
          onClick={() => {
            cambiar('PENDIENTE')
          }}
        >
          Reabrir
        </button>
      </div>
    )
  }

  const opciones: readonly TaskStatus[] = [
    'PENDIENTE',
    'EN_CURSO',
    ...(estado === 'TRABADA' || estado === 'EN_REVISION' ? [estado] : []),
  ]
  return (
    <div className="barra-siniestro">
      <div className="mueve" role="group" aria-label="Estado">
        {opciones.map((e) => (
          <button
            key={e}
            type="button"
            className={visto === e ? 'mueve__opcion mueve__opcion--activa' : 'mueve__opcion'}
            aria-pressed={visto === e}
            onClick={() => {
              cambiar(e)
            }}
          >
            {nombres[e]}
          </button>
        ))}
      </div>
      <span className={vence.clase}>{vence.texto}</span>
      <button
        type="button"
        className="boton boton--chico barra-siniestro__fin"
        onClick={() => {
          cambiar('HECHA')
        }}
      >
        Marcar hecha
      </button>
    </div>
  )
}
