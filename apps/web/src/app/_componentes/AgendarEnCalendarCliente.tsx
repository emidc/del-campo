'use client'

// La parte interactiva de «Agendar en Google Calendar». Recibe del servidor si ya está en el
// Calendar de quien mira: si está, lo dice, con el link al evento, «Cambiar fecha u hora»
// (actualiza el mismo evento) y «Borrar de Google Calendar»; si no, ofrece agendarla.

import { useActionState, useState } from 'react'

import { agendar, quitar, type ResultadoDeAgendar, type ResultadoDeQuitar } from '@/app/agenda/acciones'
import { BotonEnviar } from '@/app/_componentes/BotonEnviar'

export interface PropiedadesDeAgenda {
  readonly que: 'TAREA' | 'PLAZO_DE_SINIESTRO' | 'EVENTO'
  readonly id: string
  /** Las fechas las pone lo que se agenda (un evento del calendario): sólo se elige el aviso. */
  readonly fijo?: boolean
  /** La fecha sugerida, `YYYY-MM-DD`, o vacía. */
  readonly fecha: string
  /** El aviso sugerido, en días antes; vacío: sin aviso. */
  readonly aviso: string
  readonly avisos: readonly { readonly valor: string; readonly etiqueta: string }[]
  readonly boton?: string
  readonly ayuda?: string
}

export function AgendarEnCalendarCliente({
  que,
  id,
  fecha,
  aviso,
  avisos,
  boton = 'Agendar en Google Calendar',
  ayuda,
  fijo = false,
  enlace: enlaceInicial,
}: PropiedadesDeAgenda & {
  /** El link del evento si ya está agendado; `null` si no. */
  readonly enlace: string | null
}) {
  const [enlace, setEnlace] = useState(enlaceInicial)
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

  const formulario = (
    <form action={enviar} className="formulario-compacto">
      {ocultos}
      {ayuda === undefined ? null : <p className="meta">{ayuda}</p>}
      {fijo ? (
        <input type="hidden" name="fecha" value={fecha} />
      ) : (
        <>
          <div className="campo">
            <label htmlFor={`${prefijo}-fecha`}>Fecha</label>
            <input id={`${prefijo}-fecha`} name="fecha" type="date" defaultValue={fecha} required />
          </div>
          <div className="campo">
            <label htmlFor={`${prefijo}-hora`}>Hora (vacía: todo el día)</label>
            <input id={`${prefijo}-hora`} name="hora" type="time" />
          </div>
        </>
      )}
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
        <BotonEnviar>{enlace === null ? 'Agendar' : 'Actualizar en Calendar'}</BotonEnviar>
      </div>
      {estado?.ok === false ? (
        <p className="estado estado--aviso" role="alert">
          {estado.error}
        </p>
      ) : null}
    </form>
  )

  if (enlace !== null) {
    return (
      <div className="agenda">
        <form action={borrar} className="agenda--agendada fila">
          {ocultos}
          <span className="agenda__marca" role="status">
            ✓ {que === 'EVENTO' ? 'Está' : 'Agendada'} en tu Google Calendar
          </span>
          <a href={enlace} target="_blank" rel="noreferrer">
            Ver en Calendar
          </a>
          <BotonEnviar className="boton boton--secundario boton--chico">Borrar de Google Calendar</BotonEnviar>
        </form>
        {borrado?.ok === false ? (
          <p className="estado estado--aviso" role="alert">
            {borrado.error}
          </p>
        ) : null}
        <details className="agenda">
          <summary className="meta">{fijo ? 'Actualizar en Calendar o cambiar el aviso' : 'Cambiar fecha u hora'}</summary>
          {formulario}
        </details>
      </div>
    )
  }

  return (
    <div className="agenda">
      {borrado?.ok === true ? (
        <p className="meta" role="status">
          Se borró de tu Google Calendar.
        </p>
      ) : null}
      <details className="agenda">
        <summary className="boton boton--secundario boton--chico">{boton}</summary>
        {formulario}
      </details>
    </div>
  )
}
