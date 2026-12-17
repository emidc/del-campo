'use client'

// Un texto largo (la descripción o el relato del asegurado) que muestra las primeras líneas
// y «Ver más» para leerlo entero.

import { useState } from 'react'

/** Desde cuántos caracteres o renglones se pliega. */
const LARGO = 260
const RENGLONES = 4

export function TextoPlegable({ texto }: { readonly texto: string }) {
  const [abierto, setAbierto] = useState(false)
  const largo = texto.length > LARGO || texto.split('\n').length > RENGLONES
  return (
    <>
      <span className={largo && !abierto ? 'texto-plegable texto-plegable--plegado' : 'texto-plegable'}>{texto}</span>
      {largo ? (
        <button
          type="button"
          className="texto-plegable__mas"
          aria-expanded={abierto}
          onClick={() => {
            setAbierto((a) => !a)
          }}
        >
          {abierto ? 'Ver menos' : 'Ver más'}
        </button>
      ) : null}
    </>
  )
}
