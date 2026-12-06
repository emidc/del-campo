'use client'

// T-0064 — Los formularios del acceso de la empresa al portal: invitar a una persona y
// quitarle el acceso.

import { useActionState, useEffect, useRef } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'

import { invitarAlPortalDeEmpresa, quitarDelPortalDeEmpresa } from './acciones-riesgos'

export function InvitarAlPortal({ parte }: { readonly parte: string }) {
  const [estado, invitar] = useActionState(invitarAlPortalDeEmpresa, null)
  const formulario = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (estado?.ok === true) formulario.current?.reset()
  }, [estado])
  return (
    <form action={invitar} ref={formulario} className="fila">
      <input type="hidden" name="parte" value={parte} />
      <label className="sr" htmlFor="email-portal">
        Correo de Google de la persona
      </label>
      <input id="email-portal" name="email" type="email" placeholder="correo@empresa.com" required autoComplete="off" />
      <BotonEnviar className="boton boton--secundario boton--chico">Dar acceso</BotonEnviar>
      {estado?.ok === true ? (
        <p className="meta" role="status">
          Listo. Avisale que entre con esa cuenta de Google; la invitación vale 30 días.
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

export function QuitarDelPortal({ parte, usuario, email }: { readonly parte: string; readonly usuario: string; readonly email: string }) {
  const [estado, quitar] = useActionState(quitarDelPortalDeEmpresa, null)
  return (
    <form action={quitar}>
      <input type="hidden" name="parte" value={parte} />
      <input type="hidden" name="usuario" value={usuario} />
      <BotonEnviar className="boton boton--secundario boton--chico boton--peligro-suave" aria-label={`Quitar el acceso de ${email}`}>
        Quitar acceso
      </BotonEnviar>
      {estado?.ok === false ? (
        <p className="error-en-fila" role="alert">
          {estado.error}
        </p>
      ) : null}
    </form>
  )
}
