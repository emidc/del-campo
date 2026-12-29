'use client'

// El campo para anotar una novedad en la actividad de un siniestro o una gestión: crece con
// el texto (de dos a seis líneas) y Ctrl+Enter (⌘+Enter en Mac) anota sin ir al botón.
// Con `alCerrar`, se abrió con un botón: tiene Cancelar, Escape lo cierra si está vacío y,
// anotada la nota, se cierra solo.

import { useRef } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'

const ajustar = (campo: HTMLTextAreaElement | null): void => {
  if (campo === null) return
  campo.style.height = 'auto'
  const alto = Number.parseFloat(getComputedStyle(campo).lineHeight) || 21
  const maximo = alto * 6 + 18
  campo.style.height = `${String(Math.min(campo.scrollHeight + 2, maximo))}px`
  campo.style.overflowY = campo.scrollHeight + 2 > maximo ? 'auto' : 'hidden'
}

export function Anotador({
  accion,
  id,
  ayuda = 'Anotá una novedad: qué dijo la compañía, qué mandó el cliente…',
  alCerrar,
}: {
  /** La acción de servidor que guarda la nota; recibe `id` y `nota`. */
  readonly accion: (form: FormData) => Promise<void>
  readonly id: string
  readonly ayuda?: string
  /** Si está, el campo se abrió con un botón y esto lo vuelve a cerrar. */
  readonly alCerrar?: () => void
}) {
  const campo = useRef<HTMLTextAreaElement>(null)
  return (
    <form
      action={accion}
      className="anotador"
      onReset={() => {
        if (alCerrar !== undefined) {
          alCerrar()
          return
        }
        requestAnimationFrame(() => {
          ajustar(campo.current)
        })
      }}
    >
      <input type="hidden" name="id" value={id} />
      <label className="sr" htmlFor="nota">
        Nota
      </label>
      <textarea
        ref={campo}
        id="nota"
        name="nota"
        rows={2}
        required
        maxLength={5000}
        placeholder={ayuda}
        autoFocus={alCerrar !== undefined}
        onInput={(e) => {
          ajustar(e.currentTarget)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            e.currentTarget.form?.requestSubmit()
          }
          if (e.key === 'Escape' && alCerrar !== undefined && e.currentTarget.value.trim() === '') {
            e.preventDefault()
            alCerrar()
          }
        }}
      />
      <div className="anotador__pie">
        <span className="anotador__ayuda">Ctrl+Enter para anotar</span>
        <span className="anotador__botones">
          {alCerrar === undefined ? null : (
            <button type="button" className="boton-texto" onClick={alCerrar}>
              Cancelar
            </button>
          )}
          <BotonEnviar className="boton--chico">Anotar</BotonEnviar>
        </span>
      </div>
    </form>
  )
}
