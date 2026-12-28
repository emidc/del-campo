'use client'

// La historia de una tarea con su botón «+»: el campo para escribir una nota aparece sólo al
// tocarlo, así lo que ya pasó queda a la vista.

import type { ReactNode } from 'react'
import { useState, useTransition } from 'react'

import { IconoMas } from '@/app/_componentes/Iconos'
import { comentar } from '@/app/tareas/acciones'

export function HistoriaConNota({ id, children }: { readonly id: string; readonly children: ReactNode }) {
  const [abierta, setAbierta] = useState(false)
  const [error, setError] = useState(false)
  const [enviando, iniciar] = useTransition()
  const accion = abierta ? 'Cerrar la nota' : 'Escribir una nota'

  return (
    <section aria-labelledby="historia">
      <div className="historia-tarea__cabeza">
        <h2 id="historia">Historia</h2>
        <button
          type="button"
          className={abierta ? 'mas1 mas1--abierto' : 'mas1'}
          aria-expanded={abierta}
          aria-label={accion}
          title={accion}
          onClick={() => {
            setError(false)
            setAbierta((a) => !a)
          }}
        >
          <IconoMas />
        </button>
      </div>
      {abierta ? (
        <form
          className="anotador"
          onSubmit={(e) => {
            e.preventDefault()
            if (enviando) return
            const form = new FormData(e.currentTarget)
            iniciar(async () => {
              try {
                await comentar(form)
                setAbierta(false)
              } catch {
                setError(true)
              }
            })
          }}
        >
          <input type="hidden" name="id" value={id} />
          <textarea
            name="comentario"
            rows={3}
            required
            maxLength={2000}
            autoFocus
            aria-label="Nota"
            placeholder="Escribí una nota"
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                setAbierta(false)
              } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault()
                e.currentTarget.form?.requestSubmit()
              }
            }}
          />
          <div className="anotador__pie">
            <span className="anotador__ayuda">Ctrl+Enter para guardar</span>
            <button type="submit" className="boton boton--chico" disabled={enviando}>
              Guardar
            </button>
          </div>
          {error ? (
            <p className="error-en-fila" role="alert">
              No se pudo guardar. Probá de nuevo en un momento.
            </p>
          ) : null}
        </form>
      ) : null}
      {children}
    </section>
  )
}
