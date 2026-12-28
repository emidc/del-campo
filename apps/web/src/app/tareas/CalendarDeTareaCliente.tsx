'use client'

import { useActionState, useState } from 'react'

import { agendar, quitar, type ResultadoDeAgendar, type ResultadoDeQuitar } from '@/app/agenda/acciones'
import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { IconoCalendario } from '@/app/_componentes/Iconos'

interface Evento {
  readonly enlace: string
  readonly fecha: string | null
  readonly hora: string | null
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']

/** El día como una hoja de almanaque. */
const Hoja = ({ fecha }: { readonly fecha: string }) => (
  <span className="hoja" aria-hidden="true">
    <b>{MESES[Number(fecha.slice(5, 7)) - 1]}</b>
    {Number(fecha.slice(8, 10))}
  </span>
)

const campo = (form: FormData, nombre: string): string => {
  const valor = form.get(nombre)
  return typeof valor === 'string' ? valor : ''
}

export function CalendarDeTareaCliente({
  id,
  fecha,
  evento: inicial,
  avisos,
}: {
  readonly id: string
  readonly fecha: string
  /** El evento, si ya está en el Calendar de quien mira. */
  readonly evento: Evento | null
  readonly avisos: readonly { readonly valor: string; readonly etiqueta: string }[]
}) {
  const [evento, setEvento] = useState(inicial)
  const [editando, setEditando] = useState(false)
  const [guardado, guardar] = useActionState<ResultadoDeAgendar, FormData>(async (previo, form) => {
    const r = await agendar(previo, form)
    if (r?.ok === true) {
      const hora = campo(form, 'hora')
      setEvento({ enlace: r.enlace, fecha: campo(form, 'fecha'), hora: hora === '' ? null : hora })
      setEditando(false)
    }
    return r
  }, null)
  const [quitado, sacar] = useActionState<ResultadoDeQuitar, FormData>(async (previo, form) => {
    const r = await quitar(previo, form)
    if (r?.ok === true) setEvento(null)
    return r
  }, null)
  const ocultos = (
    <>
      <input type="hidden" name="que" value="TAREA" />
      <input type="hidden" name="id" value={id} />
    </>
  )

  if (editando) {
    const dia = evento?.fecha ?? fecha
    return (
      <section className="calendar-tarea" aria-label="Google Calendar">
        <Hoja fecha={dia} />
        <div>
          <p className="calendar-tarea__titulo">Guardar en tu Google Calendar</p>
          <p className="meta">Sin hora queda como evento de todo el día</p>
        </div>
        <form
          action={guardar}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            e.preventDefault()
            setEditando(false)
          }}
        >
          {ocultos}
          <div className="calendar-tarea__campos">
            <label>
              Fecha
              <input name="fecha" type="date" required defaultValue={dia} autoFocus />
            </label>
            <label>
              Hora
              <input name="hora" type="time" defaultValue={evento?.hora ?? ''} />
            </label>
            <label>
              Aviso
              <select name="aviso" defaultValue="1">
                {avisos.map((a) => (
                  <option key={a.valor} value={a.valor}>
                    {a.etiqueta}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {guardado?.ok === false ? (
            <p className="error-en-fila" role="alert">
              {guardado.error}
            </p>
          ) : null}
          <div className="fila fila--fin">
            <button
              type="button"
              className="liso"
              onClick={() => {
                setEditando(false)
              }}
            >
              Cancelar
            </button>
            <BotonEnviar className="boton boton--chico">Guardar</BotonEnviar>
          </div>
        </form>
      </section>
    )
  }

  const abrir = () => {
    setEditando(true)
  }
  if (evento === null) {
    return (
      <p className="calendar-tarea--linea">
        <button type="button" className="liso" onClick={abrir}>
          <IconoCalendario />
          Guardar en Google Calendar
        </button>
      </p>
    )
  }

  return (
    <section className="calendar-tarea calendar-tarea--guardada" aria-label="Google Calendar">
      <Hoja fecha={evento.fecha ?? fecha} />
      <div>
        <p className="calendar-tarea__titulo">
          En tu Google Calendar<span className="meta"> · {evento.hora ?? 'todo el día'}</span>
        </p>
        <form action={sacar} className="calendar-tarea__acciones">
          {ocultos}
          <a className="liso" href={evento.enlace} target="_blank" rel="noreferrer">
            Abrir
          </a>
          <button type="button" className="liso" onClick={abrir}>
            Cambiar
          </button>
          <BotonEnviar className="liso liso--rojo">Quitar</BotonEnviar>
        </form>
      </div>
      {quitado?.ok === false ? (
        <p className="error-en-fila" role="alert">
          {quitado.error}
        </p>
      ) : null}
    </section>
  )
}
