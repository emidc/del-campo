'use client'

// El mail del próximo paso de un siniestro: al asegurado, al gestor de la compañía o al liquidador.

import type { DestinatarioDeSiniestro, MailAparte } from '@del-campo/api'
import { useCallback } from 'react'

import { ModalDeMail, type TextosDelModal } from '@/app/_componentes/ModalDeMail'

import { enviarMailDelPaso, prepararMailDelPaso } from './mail-acciones'

const TEXTOS: TextosDelModal = {
  impedimentos: {
    INEXISTENTE: 'No se encontró el siniestro.',
    CERRADO: 'El siniestro está cerrado.',
    NO_CORRESPONDE: 'El siniestro cambió y este mail ya no corresponde. Cerrá y mirá el próximo paso.',
  },
  sinMail: (destinatario, etiqueta) =>
    destinatario === 'ASEGURADO'
      ? 'El cliente no tiene un mail cargado: escribilo acá o cargalo en su ficha.'
      : `No hay mail del ${etiqueta.toLocaleLowerCase('es')}: escribilo acá o sumalo en Interlocutores.`,
  dondeQueda: 'los correos del siniestro',
}

interface Props {
  readonly siniestro: string
  readonly boton: string
  /** Revisar la liquidación o reconsiderar el rechazo, en vez del próximo paso. */
  readonly aparte?: MailAparte
}

export function MailDelPaso({ siniestro, boton, aparte }: Props) {
  const preparar = useCallback(
    (para: string | null) => prepararMailDelPaso(siniestro, para as DestinatarioDeSiniestro | null, aparte ?? null),
    [siniestro, aparte],
  )
  return <ModalDeMail gestion={siniestro} boton={boton} secundario={aparte !== undefined} textos={TEXTOS} preparar={preparar} accion={enviarMailDelPaso} />
}
