'use client'

import { useActionState, useEffect, useRef } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'

import { comentarDesdeElPortal } from './acciones'

export function Comentar({ item }: { readonly item: string }) {
  const [estado, enviar] = useActionState(comentarDesdeElPortal, null)
  const formulario = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (estado?.ok === true) formulario.current?.reset()
  }, [estado])
  return (
    <form action={enviar} ref={formulario} className="formulario-riesgo">
      <input type="hidden" name="item" value={item} />
      <div className="campo campo--ancho">
        <label htmlFor={`comentario-${item}`}>Escribile al equipo de Del Campo</label>
        <textarea id={`comentario-${item}`} name="comentario" rows={3} maxLength={4000} required />
      </div>
      <div className="fila">
        <BotonEnviar className="boton boton--chico">Enviar comentario</BotonEnviar>
      </div>
      {estado?.ok === true ? (
        <p className="meta" role="status">
          Enviado. El equipo de Del Campo lo va a ver.
        </p>
      ) : null}
      {estado?.ok === false ? (
        <p className="error-en-fila" role="alert">
          {estado.error}
        </p>
      ) : null}
    </form>
  )
}
