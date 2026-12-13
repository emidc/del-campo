'use client'

// «Agendar en Google Calendar», opcional, en la ficha de una tarea o de un siniestro. Se abre
// al tocarlo; la fecha viene sugerida y se puede cambiar. Volver a agendar actualiza el mismo
// evento.

import { useActionState } from 'react'

import { agendar, type ResultadoDeAgendar } from '@/app/agenda/acciones'
import { BotonEnviar } from '@/app/_componentes/BotonEnviar'

export function AgendarEnCalendar({
  que,
  id,
  fecha,
  aviso,
  avisos,
  boton = 'Agendar en Google Calendar',
  ayuda,
}: {
  readonly que: 'TAREA' | 'PLAZO_DE_SINIESTRO'
  readonly id: string
  /** La fecha sugerida, `YYYY-MM-DD`, o vacía. */
  readonly fecha: string
  /** El aviso sugerido, en días antes; vacío: sin aviso. */
  readonly aviso: string
  readonly avisos: readonly { readonly valor: string; readonly etiqueta: string }[]
  readonly boton?: string
  readonly ayuda?: string
}) {
  const [estado, enviar] = useActionState<ResultadoDeAgendar, FormData>(agendar, null)
  const prefijo = `agenda-${que}-${id}`

  return (
    <details className="agenda">
      <summary className="boton boton--secundario boton--chico">{boton}</summary>
      <form action={enviar} className="formulario-compacto">
        <input type="hidden" name="que" value={que} />
        <input type="hidden" name="id" value={id} />
        {ayuda === undefined ? null : <p className="meta">{ayuda}</p>}
        <div className="campo">
          <label htmlFor={`${prefijo}-fecha`}>Fecha</label>
          <input id={`${prefijo}-fecha`} name="fecha" type="date" defaultValue={fecha} required />
        </div>
        <div className="campo">
          <label htmlFor={`${prefijo}-hora`}>Hora (vacía: todo el día)</label>
          <input id={`${prefijo}-hora`} name="hora" type="time" />
        </div>
        <div className="campo">
          <label htmlFor={`${prefijo}-aviso`}>Aviso</label>
          <select id={`${prefijo}-aviso`} name="aviso" defaultValue={aviso}>
            {avisos.map((a) => (
              <option key={a.valor} value={a.valor}>
                {a.etiqueta}
              </option>
            ))}
          </select>
        </div>
        <div className="acciones">
          <BotonEnviar>Agendar</BotonEnviar>
        </div>
        {estado === null ? null : estado.ok ? (
          <p className="estado" role="status">
            {estado.mensaje}{' '}
            <a href={estado.enlace} target="_blank" rel="noreferrer">
              Ver en Calendar
            </a>
          </p>
        ) : (
          <p className="estado estado--aviso" role="alert">
            {estado.error}
          </p>
        )}
      </form>
    </details>
  )
}
