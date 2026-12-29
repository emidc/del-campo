'use client'

// El círculo de una asignación propia: la marca hecha y ofrece contar cómo quedó.

import type { AssignmentOrigin } from '@del-campo/api'
import { useOptimistic, useTransition } from 'react'

import { IconoCheck } from '@/app/_componentes/Iconos'
import { contarComoQuedo, marcarAsignacion } from '@/app/tareas/acciones'

import { useAvisos } from './AvisosDeTareas'

export function MarcarAsignacion({ origen, asignacion, que }: { readonly origen: AssignmentOrigin; readonly asignacion: string; readonly que: string }) {
  const { avisar } = useAvisos()
  const [hecha, setHecha] = useOptimistic(false)
  const [enCurso, iniciar] = useTransition()
  return (
    <button
      type="button"
      className={hecha ? 'hacer hacer--hecha' : 'hacer'}
      title="Marcar hecha tu asignación"
      aria-label={`Marcar hecha tu asignación: ${que}`}
      onClick={() => {
        if (enCurso) return
        iniciar(async () => {
          setHecha(true)
          const r = await marcarAsignacion(origen, asignacion, true)
          if (r?.ok === false) avisar({ texto: r.error, error: true })
          else
            avisar({
              texto: 'Asignación hecha.',
              deshacer: () => marcarAsignacion(origen, asignacion, false),
              contar: { etiqueta: 'Contar cómo quedó', guardar: (texto) => contarComoQuedo(origen, asignacion, texto) },
            })
        })
      }}
    >
      <IconoCheck />
    </button>
  )
}

/** El lugar del círculo cuando la asignación es de otro, o ya está hecha. */
export const PuntoDeAsignacion = ({ hecha, titulo }: { readonly hecha: boolean; readonly titulo?: string }) => (
  <span className={hecha ? 'punto punto--hecho' : 'punto'} title={titulo} aria-hidden="true">
    {hecha ? <IconoCheck /> : null}
  </span>
)
