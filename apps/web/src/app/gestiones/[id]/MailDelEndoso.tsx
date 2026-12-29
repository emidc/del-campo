'use client'

// Un mail de un endoso: el pedido, el reclamo, la corrección o la entrega.

import type { MailDeEndoso } from '@del-campo/api'
import { useCallback, useMemo } from 'react'

import { ModalDeMail, type TextosDelModal } from '@/app/_componentes/ModalDeMail'
import { enviarMailDelEndoso, prepararMailDelEndoso } from '@/app/gestiones/mail-acciones'

import { TEXTOS } from './MailDeRenovacion'

const TEXTOS_DE_ENDOSO: TextosDelModal = {
  ...TEXTOS,
  sinMail: (destinatario, etiqueta) =>
    destinatario === 'CLIENTE'
      ? TEXTOS.sinMail(destinatario, etiqueta)
      : 'Escribí el mail de quien lleva los endosos en la compañía. Si la compañía tiene gestores cargados, aparecen al escribir.',
}

export function MailDelEndoso({ gestion, mail, boton }: { readonly gestion: string; readonly mail: MailDeEndoso; readonly boton: string }) {
  const preparar = useCallback(() => prepararMailDelEndoso(gestion, mail), [gestion, mail])
  const enviar = useMemo(() => enviarMailDelEndoso.bind(null, mail), [mail])
  return (
    <ModalDeMail gestion={gestion} boton={boton} secundario={mail === 'RECLAMO' || mail === 'CORRECCION'} textos={TEXTOS_DE_ENDOSO} preparar={preparar} accion={enviar} />
  )
}
