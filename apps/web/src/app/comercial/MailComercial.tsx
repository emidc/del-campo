'use client'

// El mail del próximo paso de una oportunidad, con la plantilla de la etapa ya elegida.

import { useCallback } from 'react'

import { ModalDeMail, type TextosDelModal } from '@/app/_componentes/ModalDeMail'

import { enviarMail, prepararMail } from './mail-acciones'

const TEXTOS: TextosDelModal = {
  impedimentos: {
    INEXISTENTE: 'No se encontró la oportunidad.',
    CERRADO: 'La oportunidad está cerrada.',
    NO_CORRESPONDE: 'La oportunidad cambió y este mail ya no corresponde. Cerrá y mirá el próximo paso.',
  },
  opciones: 'Plantilla',
  sinMail: (plantilla) =>
    plantilla === 'PEDIR_COTIZACION' || plantilla === 'RECLAMAR_COTIZACION' || plantilla === 'PEDIR_EMISION'
      ? 'Escribí el mail de la compañía. Si son varias, mandá uno a cada una.'
      : 'El cliente no tiene un mail cargado: escribilo acá o cargalo en su ficha.',
  dondeQueda: 'los correos de la oportunidad',
}

export function MailComercial({ oportunidad, boton, secundario = false }: { readonly oportunidad: string; readonly boton: string; readonly secundario?: boolean }) {
  const preparar = useCallback((plantilla: string | null) => prepararMail(oportunidad, plantilla), [oportunidad])
  return <ModalDeMail gestion={oportunidad} boton={boton} secundario={secundario} textos={TEXTOS} preparar={preparar} accion={enviarMail} />
}
