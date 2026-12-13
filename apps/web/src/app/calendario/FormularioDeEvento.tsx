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
  readonly horaDesde: string
  readonly horaHasta: string
  readonly nota: string
  readonly invitados: readonly string[]
}

export function FormularioDeEvento({
  accion,
  valores,
  tipos,
  integrantes,
  id,
  boton,
  pie,
}: {
  readonly accion: (previo: ResultadoDeEvento, form: FormData) => Promise<ResultadoDeEvento>
  readonly valores: ValoresDeEvento
  readonly tipos: readonly { readonly valor: string; readonly etiqueta: string }[]
  readonly integrantes: readonly { readonly userId: string; readonly nombre: string }[]
  readonly id?: string
  readonly boton: string
  readonly pie?: ReactNode
}) {
  const [estado, enviar] = useActionState(accion, null)
  const [todoElDia, setTodoElDia] = useState(valores.horaDesde === '')
  const [desde, setDesde] = useState(valores.desde)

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
        <input id="evento-desde" name="desde" type="date" required value={desde} onChange={(e) => { setDesde(e.target.value) }} />
      </div>
      <div className="campo">
        <label htmlFor="evento-hasta">Hasta</label>
        <input id="evento-hasta" name="hasta" type="date" min={desde} defaultValue={valores.hasta} />
      </div>
      <label className="casilla">
        <input type="checkbox" name="todoElDia" value="1" checked={todoElDia} onChange={(e) => { setTodoElDia(e.target.checked) }} /> Todo el día
      </label>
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
      {estado?.ok === false ? (
        <p className="estado estado--aviso" role="alert">
          {estado.error}
        </p>
      ) : null}
      <div className="acciones fila">
        <BotonEnviar>{boton}</BotonEnviar>
        {pie}
      </div>
    </form>
  )
}
