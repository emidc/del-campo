'use client'

// El modal para crear o editar un evento del calendario interno. Guardar o borrar lo cierra;
// la página se actualiza sola porque la acción revalida /calendario. Editando, ofrece además
// agregarlo al Google Calendar de quien mira y borrarlo, con una confirmación en el lugar.

import type { TeamEvent } from '@del-campo/api'
import { useActionState, useEffect, useRef, useState } from 'react'

import { AgendarEnCalendarCliente } from '@/app/_componentes/AgendarEnCalendarCliente'

import { borrarEvento, crearEvento, editarEvento, type ResultadoDeBorrar, type ResultadoDeEvento } from './acciones'
import { FormularioDeEvento, type Integrante, type Opcion } from './FormularioDeEvento'

export type Avisos = readonly { readonly valor: string; readonly etiqueta: string }[]

type Abierto = { readonly tipo: 'nuevo'; readonly fecha: string } | { readonly tipo: 'editar'; readonly evento: TeamEvent }

/** Saca `?evento=` de la URL, para que recargar no vuelva a abrir el modal. */
const olvidarEventoDeLaUrl = () => {
  const url = new URL(window.location.href)
  if (!url.searchParams.has('evento')) return
  url.searchParams.delete('evento')
  window.history.replaceState(window.history.state, '', url)
}

export function ModalDeEvento({
  abierto,
  diasLargos,
  tipos,
  etiquetasDeTipo,
  integrantes,
  avisos,
  alCerrar,
}: {
  readonly abierto: Abierto
  readonly diasLargos: Readonly<Record<string, string>>
  readonly tipos: readonly Opcion[]
  readonly etiquetasDeTipo: Readonly<Record<string, string>>
  readonly integrantes: readonly Integrante[]
  readonly avisos: Avisos
  readonly alCerrar: () => void
}) {
  const dialogo = useRef<HTMLDialogElement>(null)
  const [confirmarBorrado, setConfirmarBorrado] = useState(false)

  useEffect(() => {
    dialogo.current?.showModal()
  }, [])

  const cerrar = () => {
    olvidarEventoDeLaUrl()
    dialogo.current?.close()
  }

  /** Guardar con éxito cierra el modal; un error lo deja abierto con lo escrito. */
  const conCierre =
    (accion: (previo: ResultadoDeEvento, form: FormData) => Promise<ResultadoDeEvento>) =>
    async (previo: ResultadoDeEvento, form: FormData): Promise<ResultadoDeEvento> => {
      const r = await accion(previo, form)
      if (r?.ok === true) cerrar()
      return r
    }

  const [, borrar] = useActionState<ResultadoDeBorrar, FormData>(async (previo, form) => {
    const r = await borrarEvento(previo, form)
    if (r?.ok === true) cerrar()
    return r
  }, null)

  const evento = abierto.tipo === 'editar' ? abierto.evento : null
  const titulo = evento === null ? 'Nuevo evento' : 'Editar evento'

  const cancelar = (
    <button type="button" className="boton boton--secundario" onClick={cerrar}>
      Cancelar
    </button>
  )

  return (
    <dialog
      ref={dialogo}
      className="dialogo dialogo--ancho dialogo--evento"
      aria-labelledby="modal-evento-titulo"
      onClose={alCerrar}
      onClick={(e) => {
        // Un clic en el fondo, fuera del recuadro, cierra.
        if (e.target === dialogo.current) cerrar()
      }}
    >
      <div className="dialogo__cabecera">
        <div>
          {evento === null ? null : <p className="antetitulo">{etiquetasDeTipo[evento.kind]}</p>}
          <h2 id="modal-evento-titulo">{titulo}</h2>
          {abierto.tipo === 'nuevo' ? <p className="meta">Empieza el {(diasLargos[abierto.fecha] ?? abierto.fecha).toLowerCase()}</p> : null}
          {evento === null ? null : (
            <p className="meta">
              Lo creó {evento.createdByName}
              {evento.updatedByName === evento.createdByName ? null : ` · último cambio: ${evento.updatedByName}`}
            </p>
          )}
        </div>
        <button type="button" className="boton-icono" aria-label="Cerrar" onClick={cerrar}>
          ✕
        </button>
      </div>

      {evento === null ? (
        <FormularioDeEvento
          accion={conCierre(crearEvento)}
          boton="Crear evento"
          tipos={tipos}
          integrantes={integrantes}
          pie={cancelar}
          valores={{
            tipo: 'REUNION',
            titulo: '',
            desde: abierto.tipo === 'nuevo' ? abierto.fecha : '',
            hasta: abierto.tipo === 'nuevo' ? abierto.fecha : '',
            todoElDia: false,
            horaDesde: '09:00',
            horaHasta: '10:00',
            nota: '',
            invitados: [],
          }}
        />
      ) : (
        <>
          <FormularioDeEvento
            accion={conCierre(editarEvento)}
            id={evento.id}
            boton="Guardar cambios"
            tipos={tipos}
            integrantes={integrantes}
            pie={
              confirmarBorrado ? (
                <span className="confirmar-borrado" role="group" aria-label="Confirmar el borrado">
                  <span>¿Borrarlo para todo el equipo?</span>
                  <button type="submit" form="borrar-evento" className="boton boton--peligro boton--chico">
                    Sí, borrar
                  </button>
                  <button
                    type="button"
                    className="boton boton--secundario boton--chico"
                    onClick={() => {
                      setConfirmarBorrado(false)
                    }}
                  >
                    No
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  className="boton boton--secundario boton--peligro-suave"
                  onClick={() => {
                    setConfirmarBorrado(true)
                  }}
                >
                  Borrar
                </button>
              )
            }
            valores={{
              tipo: evento.kind,
              titulo: evento.title,
              desde: evento.startsOn,
              hasta: evento.endsOn,
              todoElDia: evento.startsAt === null,
              horaDesde: evento.startsAt ?? '',
              horaHasta: evento.endsAt ?? '',
              nota: evento.note ?? '',
              invitados: evento.guests.map((g) => g.userId),
            }}
          />
          <form id="borrar-evento" action={borrar} hidden>
            <input type="hidden" name="id" value={evento.id} />
          </form>
          <div className="dialogo__google">
            <AgendarEnCalendarCliente
              que="EVENTO"
              id={evento.id}
              fecha={evento.startsOn}
              fijo
              aviso={evento.startsAt === null ? '1' : ''}
              avisos={avisos}
              boton="Agregar a mi Google Calendar"
              ayuda="Va a tu Google Calendar, no al de los invitados. Si ya estaba, se actualiza con los datos de acá."
              enlace={null}
            />
          </div>
        </>
      )}
    </dialog>
  )
}
