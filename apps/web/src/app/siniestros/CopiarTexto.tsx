'use client'

// Un texto listo para pegar (por ejemplo en WhatsApp) con un botón que lo copia.

import { useState } from 'react'

export function CopiarTexto({ texto, boton }: { readonly texto: string; readonly boton: string }) {
  const [copiado, setCopiado] = useState(false)
  return (
    <div className="copiar-texto">
      <p className="copiar-texto__texto">{texto}</p>
      <button
        type="button"
        className="boton boton--secundario boton--chico"
        onClick={() => {
          void navigator.clipboard.writeText(texto).then(() => {
            setCopiado(true)
            setTimeout(() => {
              setCopiado(false)
            }, 2000)
          })
        }}
      >
        {copiado ? 'Copiado' : boton}
      </button>
    </div>
  )
}
