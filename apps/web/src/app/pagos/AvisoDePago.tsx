'use client'

// El recordatorio de una cuota impaga desde la fila de Pagos, por mail o por WhatsApp: los
// botones y sus modales. El modal se monta al abrirlo, así cada apertura empieza sin el aviso
// de un envío anterior.

import { useState } from 'react'

import { IconoCorreo, IconoWhatsapp } from '@/app/_componentes/Iconos'

import { EnvioPorMail } from '../renovaciones/EnvioPorMail'
import { EnvioPorWhatsapp } from '../renovaciones/EnvioPorWhatsapp'
import { AccionBoton } from '../renovaciones/Seguimiento'

export function AvisoDePago({
  poliza,
  numeroDePoliza,
  cuota,
  porMail,
  porWhatsapp,
}: {
  readonly poliza: string
  readonly numeroDePoliza: string
  readonly cuota: number
  /** Si ya se le mandó el recordatorio de esta cuota por cada canal. */
  readonly porMail: boolean
  readonly porWhatsapp: boolean
}) {
  const [abierto, setAbierto] = useState<'mail' | 'whatsapp' | null>(null)
  const cerrar = () => { setAbierto(null); }
  const titulo = `Recordatorio de la cuota ${String(cuota)} de la póliza ${numeroDePoliza}`
  return (
    <>
      <AccionBoton nombre={porMail ? 'Enviar de nuevo el recordatorio por mail' : 'Enviar el recordatorio por mail'} onClick={() => { setAbierto('mail'); }}>
        <IconoCorreo />
      </AccionBoton>
      <AccionBoton
        nombre={porWhatsapp ? 'Enviar de nuevo el recordatorio por WhatsApp' : 'Enviar el recordatorio por WhatsApp'}
        onClick={() => { setAbierto('whatsapp'); }}
      >
        <IconoWhatsapp />
      </AccionBoton>
      {abierto === 'mail' ? <EnvioPorMail poliza={poliza} cuota={cuota} titulo={titulo} abierto onCerrar={cerrar} /> : null}
      {abierto === 'whatsapp' ? <EnvioPorWhatsapp poliza={poliza} cuota={cuota} titulo={titulo} onCerrar={cerrar} /> : null}
    </>
  )
}
