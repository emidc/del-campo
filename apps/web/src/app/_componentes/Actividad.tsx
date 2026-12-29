'use client'

// La actividad de una gestión o un siniestro: lo último a la vista y el resto a pedido, para
// que una historia larga no se vuelva una lista interminable. La nota nueva se abre con «+».
// Los hechos llegan ya dibujados por la página, del más nuevo al más viejo.

import { useId, useRef, useState, type ReactNode } from 'react'

import { Anotador } from '@/app/_componentes/Anotador'
import { IconoMas } from '@/app/_componentes/Iconos'

/** Cuántos hechos se ven al entrar y cuántos suma «Mostrar más». */
export const HECHOS_A_LA_VISTA = 5

export function Actividad({
  hechos,
  accion,
  id,
}: {
  readonly hechos: readonly ReactNode[]
  /** La acción de servidor que guarda la nota; recibe `id` y `nota`. */
  readonly accion: (form: FormData) => Promise<void>
  readonly id: string
}) {
  const [visibles, setVisibles] = useState(HECHOS_A_LA_VISTA)
  const [anotando, setAnotando] = useState(false)
  const botonMas = useRef<HTMLButtonElement>(null)
  const lista = useId()
  const panel = useId()
  const total = hechos.length
  const restan = Math.max(total - visibles, 0)
  const todos = restan === 0

  const cerrarNota = (): void => {
    setAnotando(false)
    requestAnimationFrame(() => botonMas.current?.focus())
  }

  return (
    <section className="tarjeta" aria-labelledby="actividad">
      <div className="encabezado-tarjeta actividad__cabeza">
        <h2 id="actividad">Actividad</h2>
        <div className="actividad__controles">
          {total <= HECHOS_A_LA_VISTA ? null : (
            <button
              type="button"
              className="actividad__ver-toda"
              aria-controls={lista}
              onClick={() => {
                setVisibles(todos ? HECHOS_A_LA_VISTA : total)
              }}
            >
              {todos ? `Ver sólo las últimas ${String(HECHOS_A_LA_VISTA)}` : `Ver toda la actividad (${String(total)})`}
            </button>
          )}
          <button
            ref={botonMas}
            type="button"
            className="actividad__nota-nueva"
            aria-expanded={anotando}
            aria-controls={panel}
            aria-label={anotando ? 'Cerrar la nota nueva' : 'Anotar una novedad'}
            title={anotando ? 'Cerrar' : 'Anotar una novedad'}
            onClick={() => {
              if (anotando) cerrarNota()
              else setAnotando(true)
            }}
          >
            <IconoMas />
          </button>
        </div>
      </div>
      <div id={panel}>{anotando ? <Anotador accion={accion} id={id} alCerrar={cerrarNota} /> : null}</div>
      <ol id={lista} className={todos ? 'actividad' : 'actividad actividad--sigue'}>
        {hechos.slice(0, visibles)}
      </ol>
      {todos ? null : (
        <p className="actividad__pie">
          <button
            type="button"
            className="actividad__mostrar-mas"
            aria-controls={lista}
            title={`Quedan ${String(restan)}`}
            onClick={() => {
              setVisibles((v) => v + HECHOS_A_LA_VISTA)
            }}
          >
            Mostrar {Math.min(restan, HECHOS_A_LA_VISTA)} más
            <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true" focusable="false">
              <path d="m2.5 4.5 3.5 3.5 3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </p>
      )}
    </section>
  )
}
