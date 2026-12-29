'use client'

// El texto de una nota de la actividad. Una nota larga se ve en sus primeras líneas, con
// «Ver más» para leerla entera; una corta se ve como siempre.

import { useEffect, useId, useRef, useState } from 'react'

export function CuerpoDeNota({ texto }: { readonly texto: string }) {
  const caja = useRef<HTMLDivElement>(null)
  const [larga, setLarga] = useState(false)
  const [entera, setEntera] = useState(false)
  const id = useId()

  useEffect(() => {
    const el = caja.current
    if (el === null || entera) return
    const medir = (): void => {
      setLarga(el.scrollHeight > el.clientHeight + 1)
    }
    medir()
    const observador = new ResizeObserver(medir)
    observador.observe(el)
    return () => {
      observador.disconnect()
    }
  }, [entera, texto])

  const clases = ['actividad__texto', entera ? null : 'actividad__texto--plegado', larga && !entera ? 'actividad__texto--larga' : null]
    .filter((c) => c !== null)
    .join(' ')

  return (
    <div className="actividad__cuerpo">
      <div ref={caja} id={id} className={clases}>
        {texto}
      </div>
      {larga || entera ? (
        <button
          type="button"
          className="actividad__ver-mas"
          aria-expanded={entera}
          aria-controls={id}
          onClick={() => {
            setEntera(!entera)
          }}
        >
          {entera ? 'Ver menos' : 'Ver más'}
        </button>
      ) : null}
    </div>
  )
}
