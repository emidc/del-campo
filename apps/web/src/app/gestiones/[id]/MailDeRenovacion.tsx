'use client'

// El mail del próximo paso de una renovación: al cliente o a la compañía.

import type { MailAparteDeRenovacion } from '@del-campo/api'
import { useCallback } from 'react'

import { ModalDeMail, type TextosDelModal } from '@/app/_componentes/ModalDeMail'
import { enviarMailDeLaRenovacion, prepararMailDeLaRenovacion } from '@/app/gestiones/mail-acciones'

export const TEXTOS: TextosDelModal = {
  impedimentos: {
    INEXISTENTE: 'No se encontró la gestión.',
    CERRADO: 'La gestión está cerrada.',
    NO_CORRESPONDE: 'La gestión cambió y este mail ya no corresponde. Cerrá y mirá el próximo paso.',
  },
  sinMail: (destinatario) =>
    destinatario === 'CLIENTE'
      ? 'El cliente no tiene un mail cargado: escribilo acá o cargalo en su ficha.'
      : 'Escribí el mail de quien cotiza en la compañía. Si la compañía tiene gestores cargados, aparecen al escribir.',
  dondeQueda: 'los correos de la gestión',
}

export function MailDeRenovacion({
  gestion,
  boton,
  aparte,
}: {
  readonly gestion: string
  readonly boton: string
  /** El reclamo o la prórroga, en vez del próximo paso. */
  readonly aparte?: MailAparteDeRenovacion
}) {
  const preparar = useCallback((para: string | null) => prepararMailDeLaRenovacion(gestion, para, aparte ?? null), [gestion, aparte])
  return (
    <ModalDeMail gestion={gestion} boton={boton} secundario={aparte !== undefined} textos={TEXTOS} preparar={preparar} accion={enviarMailDeLaRenovacion} />
  )
}
