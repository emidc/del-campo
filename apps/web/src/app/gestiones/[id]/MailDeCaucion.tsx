'use client'

// El mail del próximo paso de una caución: al cliente o a la compañía.

import type { MailAparteDeCaucion } from '@del-campo/api'
import { useCallback, useMemo } from 'react'

import { ModalDeMail } from '@/app/_componentes/ModalDeMail'
import { enviarMailDeLaCaucion, prepararMailDeLaCaucion } from '@/app/gestiones/mail-acciones'

import { TEXTOS } from './MailDeRenovacion'

export function MailDeCaucion({
  gestion,
  boton,
  aparte,
}: {
  readonly gestion: string
  readonly boton: string
  /** El reclamo o la corrección, en vez del próximo paso. */
  readonly aparte?: MailAparteDeCaucion
}) {
  const preparar = useCallback((para: string | null) => prepararMailDeLaCaucion(gestion, para, aparte ?? null), [gestion, aparte])
  const enviar = useMemo(() => enviarMailDeLaCaucion.bind(null, aparte ?? null), [aparte])
  return <ModalDeMail gestion={gestion} boton={boton} secundario={aparte !== undefined} textos={TEXTOS} preparar={preparar} accion={enviar} />
}
