'use client'

// Una póliza que el equipo marcó como Anulada o No se renueva desde Renovaciones: muestra
// el estado y «Deshacer», que la devuelve a Vigente (o a Vencida si ya terminó).

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'

import { cambiarEstadoDesdeRenovaciones } from '../poliza/acciones'

export function EstadoCerrado({
  poliza,
  numero,
  estado,
}: {
  readonly poliza: string
  readonly numero: string
  readonly estado: 'ANULADA' | 'NO_SE_RENUEVA'
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [guardando, iniciar] = useTransition()
  const nombre = estado === 'ANULADA' ? 'Anulada' : 'No se renueva'
  return (
    <span className="estado-cerrado">
      <span className="etiqueta-estado-cerrado">{nombre}</span>
      <button
        type="button"
        className="boton-enlace"
        disabled={guardando}
        aria-busy={guardando}
        aria-label={`Deshacer «${nombre}» de la póliza ${numero}`}
        onClick={() => {
          setError(null)
          iniciar(async () => {
            const form = new FormData()
            form.set('poliza', poliza)
            form.set('estado', 'DESHACER')
            const r = await cambiarEstadoDesdeRenovaciones(null, form)
            if (r?.ok === false) setError(r.error)
            else router.refresh()
          })
        }}
      >
        {guardando ? 'Guardando…' : 'Deshacer'}
      </button>
      {error === null ? null : (
        <span className="error-en-fila" role="alert">
          {error}
        </span>
      )}
    </span>
  )
}
