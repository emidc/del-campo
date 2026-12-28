'use client'

// Hoy, Mañana y Lunes: cambian el vencimiento de la tarea con un toque.

import { useTransition } from 'react'

import { editarCampo } from '@/app/tareas/acciones'

import { useAvisos } from './AvisosDeTareas'
import type { Atajo } from './senales'

export function AtajosDeVencimiento({
  id,
  actual,
  atajos,
}: {
  readonly id: string
  readonly actual: string | null
  readonly atajos: readonly Atajo[]
}) {
  const { avisar } = useAvisos()
  const [enCurso, iniciar] = useTransition()
  return (
    <span className="atajos" role="group" aria-label="Cambiar el vencimiento">
      {atajos.map((a) => (
        <button
          key={a.etiqueta}
          type="button"
          className="boton boton--secundario"
          aria-pressed={a.fecha === actual}
          onClick={() => {
            if (enCurso || a.fecha === actual) return
            iniciar(async () => {
              const form = new FormData()
              form.set('id', id)
              form.set('campo', 'vencimiento')
              form.set('valor', a.fecha)
              const r = await editarCampo(null, form)
              if (r?.ok === false) avisar({ texto: r.error, error: true })
              else if (r?.aviso !== undefined) avisar({ texto: r.aviso })
            })
          }}
        >
          {a.etiqueta}
        </button>
      ))}
    </span>
  )
}
