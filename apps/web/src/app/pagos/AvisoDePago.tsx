'use client'

// El recordatorio de una cuota impaga por mail, desde la fila de Pagos: el botón y su modal.
// El modal se monta al abrirlo, así cada apertura empieza sin el aviso de un envío anterior.

import { useState } from 'react'

import { IconoCorreo } from '@/app/_componentes/Iconos'

import { EnvioPorMail } from '../renovaciones/EnvioPorMail'
import { AccionBoton } from '../renovaciones/Seguimiento'

export function AvisoDePago({
  poliza,
  numeroDePoliza,
  cuota,
  enviado,
}: {
  readonly poliza: string
  readonly numeroDePoliza: string
  readonly cuota: number
  /** Si ya se le mandó el recordatorio de esta cuota. */
  readonly enviado: boolean
}) {
  const [abierto, setAbierto] = useState(false)
  const cerrar = () => { setAbierto(false); }
  return (
    <>
      <AccionBoton nombre={enviado ? 'Enviar de nuevo el recordatorio por mail' : 'Enviar el recordatorio por mail'} onClick={() => { setAbierto(true); }}>
        <IconoCorreo />
      </AccionBoton>
      {abierto ? (
        <EnvioPorMail
          poliza={poliza}
          cuota={cuota}
          titulo={`Recordatorio de la cuota ${String(cuota)} de la póliza ${numeroDePoliza}`}
          abierto
          onCerrar={cerrar}
        />
      ) : null}
    </>
  )
}
