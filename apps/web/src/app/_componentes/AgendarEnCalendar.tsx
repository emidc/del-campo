'use client'

// «Agendar en Google Calendar», opcional, en la ficha de una tarea o de un siniestro y en el
// panel de una tarea. Al abrirse pregunta si ya está en el Calendar de quien mira: si está,
// lo dice, con el link al evento y «Borrar de Google Calendar»; si no, ofrece agendarla. La
// fecha viene sugerida y se puede cambiar. Volver a agendar actualiza el mismo evento.

import { useActionState, useEffect, useState } from 'react'

import { agendar, estadoDeAgenda, quitar, type ResultadoDeAgendar, type ResultadoDeQuitar } from '@/app/agenda/acciones'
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
  /** El link del evento si está agendado; `null` si no; `undefined` mientras se pregunta. */
  const [enlace, setEnlace] = useState<string | null | undefined>(undefined)

  useEffect(() => {
    let vigente = true
    estadoDeAgenda(que, id).then(
      (r) => {
        if (vigente) setEnlace(r.estado === 'AGENDADO' ? r.enlace : null)
      },
      () => {
        if (vigente) setEnlace(null)
      },
    )
    return () => {
      vigente = false
    }
  }, [que, id])

  const [estado, enviar] = useActionState<ResultadoDeAgendar, FormData>(async (previo, form) => {
    const r = await agendar(previo, form)
    if (r?.ok === true) setEnlace(r.enlace)
    return r
  }, null)
  const [borrado, borrar] = useActionState<ResultadoDeQuitar, FormData>(async (previo, form) => {
    const r = await quitar(previo, form)
    if (r?.ok === true) setEnlace(null)
    return r
  }, null)
  const prefijo = `agenda-${que}-${id}`
  const ocultos = (
    <>
      <input type="hidden" name="que" value={que} />
      <input type="hidden" name="id" value={id} />
    </>
  )

  if (enlace === undefined) {
    return (
      <p className="agenda meta" aria-live="polite">
        Consultando Google Calendar…
      </p>
    )
  }

  if (enlace !== null) {
    return (
      <form action={borrar} className="agenda agenda--agendada fila">
        {ocultos}
        <span className="agenda__marca" role="status">
          ✓ Agendada en tu Google Calendar
        </span>
        <a href={enlace} target="_blank" rel="noreferrer">
          Ver en Calendar
        </a>
        <BotonEnviar className="boton boton--secundario boton--chico">Borrar de Google Calendar</BotonEnviar>
        {borrado?.ok === false ? (
          <p className="estado estado--aviso" role="alert">
            {borrado.error}
          </p>
        ) : null}
      </form>
    )
  }

  return (
    <details className="agenda">
      <summary className="boton boton--secundario boton--chico">{boton}</summary>
      <form action={enviar} className="formulario-compacto">
        {ocultos}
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
        {borrado?.ok === true ? (
          <p className="estado" role="status">
            Se borró de tu Google Calendar.
          </p>
        ) : null}
        {estado?.ok === false ? (
          <p className="estado estado--aviso" role="alert">
            {estado.error}
          </p>
        ) : null}
      </form>
    </details>
  )
}
