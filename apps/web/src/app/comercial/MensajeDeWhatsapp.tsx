'use client'

// Un mensaje listo para mandar por WhatsApp: abre la conversación con el texto y lo deja anotado.
// Quién lo envía es la persona, desde su WhatsApp.

import { useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'

import { anotarWhatsapp } from './acciones'

export function MensajeDeWhatsapp({
  id,
  motivo,
  texto,
  numero,
  fecha,
  manana,
}: {
  readonly id: string
  readonly motivo: string
  readonly texto: string
  /** Sin número, WhatsApp pregunta a quién. */
  readonly numero: string | null
  readonly fecha: string
  readonly manana: string
}) {
  const [mensaje, setMensaje] = useState(texto)
  const falta = /\[(completar|revisar)/.test(mensaje)
  return (
    <form
      action={anotarWhatsapp}
      className="contacto"
      onSubmit={() => {
        window.open(`https://wa.me/${numero ?? ''}?text=${encodeURIComponent(mensaje)}`, '_blank', 'noopener')
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="motivo" value={motivo} />
      <label>
        Mensaje
        <textarea
          name="mensaje"
          rows={5}
          maxLength={1000}
          required
          value={mensaje}
          onChange={(e) => {
            setMensaje(e.target.value)
          }}
        />
      </label>
      {falta ? <p className="meta">Completá o borrá las partes entre corchetes para poder enviarlo.</p> : null}
      <label>
        Próximo contacto
        <input type="date" name="fecha" required min={manana} defaultValue={fecha} />
      </label>
      <BotonEnviar className="boton--chico" disabled={falta}>
        Abrir WhatsApp y anotarlo
      </BotonEnviar>
    </form>
  )
}
