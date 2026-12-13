// El título de un modal con la «x» para cerrarlo sin hacer nada, arriba a la derecha.

import { IconoCruz } from './Iconos'

export function CabeceraDeDialogo({ titulo, onCerrar }: { readonly titulo: string; readonly onCerrar: () => void }) {
  return (
    <div className="dialogo__cabecera">
      <h2>{titulo}</h2>
      <button type="button" className="boton-icono" onClick={onCerrar} aria-label="Cerrar sin enviar" title="Cerrar sin enviar">
        <IconoCruz />
      </button>
    </div>
  )
}
