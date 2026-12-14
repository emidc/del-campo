'use client'

// El alta y la edición de un evento del calendario interno. «Todo el día» oculta las horas.

import type { ReactNode } from 'react'
import { useActionState, useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'

import type { ResultadoDeEvento } from './acciones'

export interface ValoresDeEvento {
  readonly tipo: string
  readonly titulo: string
  readonly desde: string
  readonly hasta: string
  readonly todoElDia: boolean
  readonly horaDesde: string
  readonly horaHasta: string
  readonly nota: string
  readonly invitados: readonly string[]
}

export function FormularioDeEvento(propiedades: {
  readonly accion: (previo: ResultadoDeEvento, form: FormData) => Promise<ResultadoDeEvento>
  readonly valores: ValoresDeEvento
  readonly tipos: readonly { readonly valor: string; readonly etiqueta: string }[]
  readonly integrantes: readonly { readonly userId: string; readonly nombre: string }[]
  readonly id?: string
  readonly boton: string
  readonly pie?: ReactNode
}) {
  const [estado, enviar] = useActionState(propiedades.accion, null)
  // Si la acción devolvió un error, el formulario se vuelve a armar con lo que se había escrito.
  return (
    <Campos
      key={estado?.intento ?? 'inicial'}
      {...propiedades}
      enviar={enviar}
      valores={estado?.valores ?? propiedades.valores}
      error={estado?.error ?? null}
    />
  )
}

function Campos({
  enviar,
  valores,
  tipos,
  integrantes,
  id,
  boton,
  pie,
  error,
}: {
  readonly enviar: (form: FormData) => void
  readonly valores: ValoresDeEvento
  readonly tipos: readonly { readonly valor: string; readonly etiqueta: string }[]
  readonly integrantes: readonly { readonly userId: string; readonly nombre: string }[]
  readonly id?: string
  readonly boton: string
  readonly pie?: ReactNode
  readonly error: string | null
}) {
  const [todoElDia, setTodoElDia] = useState(valores.todoElDia)
  const [desde, setDesde] = useState(valores.desde)
  const [hasta, setHasta] = useState(valores.hasta)
  return (
    <form action={enviar} className="tarjeta formulario-evento">
      {id === undefined ? null : <input type="hidden" name="id" value={id} />}
      <div className="campo">
        <label htmlFor="evento-tipo">Tipo</label>
        <select id="evento-tipo" name="tipo" required defaultValue={valores.tipo}>
          <option value="" disabled>
            Elegir…
          </option>
          {tipos.map((t) => (
            <option key={t.valor} value={t.valor}>
              {t.etiqueta}
            </option>
          ))}
        </select>
      </div>
      <div className="campo campo--ancho">
        <label htmlFor="evento-titulo">Nombre</label>
        <input id="evento-titulo" name="titulo" required maxLength={200} defaultValue={valores.titulo} />
      </div>
      <div className="campo">
        <label htmlFor="evento-desde">Desde</label>
        <input
          id="evento-desde"
          name="desde"
          type="date"
          required
          value={desde}
          onChange={(e) => {
            const nuevo = e.target.value
            setDesde(nuevo)
            // «Hasta» acompaña a «Desde»: nunca queda antes.
            if (hasta === '' || hasta < nuevo) setHasta(nuevo)
          }}
        />
      </div>
      <div className="campo">
        <label htmlFor="evento-hasta">Hasta</label>
        <input
          id="evento-hasta"
          name="hasta"
          type="date"
          min={desde}
          value={hasta}
          onChange={(e) => {
            setHasta(e.target.value)
          }}
        />
      </div>
      <label className="casilla">
        <input type="checkbox" name="todoElDia" value="1" checked={todoElDia} onChange={(e) => { setTodoElDia(e.target.checked) }} /> Todo el día
      </label>
      {todoElDia ? null : (
        <p className="meta campo--ancho">Si dura varios días, es el mismo horario cada día.</p>
      )}
      {todoElDia ? null : (
        <>
          <div className="campo">
            <label htmlFor="evento-hora-desde">Hora de inicio</label>
            <input id="evento-hora-desde" name="horaDesde" type="time" required defaultValue={valores.horaDesde} />
          </div>
          <div className="campo">
            <label htmlFor="evento-hora-hasta">Hora de fin</label>
            <input id="evento-hora-hasta" name="horaHasta" type="time" required defaultValue={valores.horaHasta} />
          </div>
        </>
      )}
      <fieldset className="campo campo--ancho invitados">
        <legend>Invitados (les aparece en Inicio)</legend>
        {integrantes.map((i) => (
          <label key={i.userId} className="casilla">
            <input type="checkbox" name="invitados" value={i.userId} defaultChecked={valores.invitados.includes(i.userId)} /> {i.nombre}
          </label>
        ))}
      </fieldset>
      <div className="campo campo--ancho">
        <label htmlFor="evento-nota">Nota (opcional)</label>
        <textarea id="evento-nota" name="nota" rows={3} maxLength={2000} defaultValue={valores.nota} />
      </div>
      {error === null ? null : (
        <p className="estado estado--aviso" role="alert">
          {error}
        </p>
      )}
      <div className="acciones fila">
        <BotonEnviar>{boton}</BotonEnviar>
        {pie}
      </div>
    </form>
  )
}
