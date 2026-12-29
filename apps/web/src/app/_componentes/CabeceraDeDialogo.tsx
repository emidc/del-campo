// El título de un modal con la «x» para cerrarlo sin hacer nada, arriba a la derecha.

import { IconoCruz } from './Iconos'

export function CabeceraDeDialogo({
  titulo,
  onCerrar,
  cerrar = 'Cerrar sin enviar',
}: {
  readonly titulo: string
  readonly onCerrar: () => void
  /** Qué dice la «x». */
  readonly cerrar?: string
}) {
  return (
    <div className="dialogo__cabecera">
      <h2>{titulo}</h2>
      <button type="button" className="boton-icono" onClick={onCerrar} aria-label={cerrar} title={cerrar}>
        <IconoCruz />
      </button>
    </div>
  )
}
