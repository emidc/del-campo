'use client'

// El alta y la edición de un evento del calendario interno, dentro del modal. «Todo el día»
// oculta las horas; «Hasta» acompaña a «Desde»; los invitados se eligen en un desplegable.

import type { ReactNode } from 'react'
import { useActionState, useEffect, useRef, useState } from 'react'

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

export interface Opcion {
  readonly valor: string
  readonly etiqueta: string
}

export interface Integrante {
  readonly userId: string
  readonly nombre: string
}

interface Propiedades {
  readonly accion: (previo: ResultadoDeEvento, form: FormData) => Promise<ResultadoDeEvento>
  readonly valores: ValoresDeEvento
  readonly tipos: readonly Opcion[]
  readonly integrantes: readonly Integrante[]
  readonly id?: string
  readonly boton: string
  /** Lo que va al lado del botón de guardar: cancelar, borrar. */
  readonly pie?: ReactNode
}

export function FormularioDeEvento(propiedades: Propiedades) {
  const [estado, enviar] = useActionState(propiedades.accion, null)
  const fallo = estado?.ok === false ? estado : null
  // Si la acción devolvió un error, el formulario se vuelve a armar con lo que se había escrito.
  return (
    <Campos
      key={fallo?.intento ?? 'inicial'}
      {...propiedades}
      enviar={enviar}
      valores={fallo?.valores ?? propiedades.valores}
      error={fallo?.error ?? null}
    />
  )
}

/** «HH:MM» una hora más tarde, sin pasar de 23:59. */
export const unaHoraDespues = (hora: string): string => {
  const [h = 0, m = 0] = hora.split(':').map(Number)
  if (h >= 23) return '23:59'
  return `${String(h + 1).padStart(2, '0')}:${String(m).padStart(2, '0')}`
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
}: Omit<Propiedades, 'accion'> & { readonly enviar: (form: FormData) => void; readonly error: string | null }) {
  const [todoElDia, setTodoElDia] = useState(valores.todoElDia)
  const [desde, setDesde] = useState(valores.desde)
  const [hasta, setHasta] = useState(valores.hasta)
  const [horaDesde, setHoraDesde] = useState(valores.horaDesde)
  const [horaHasta, setHoraHasta] = useState(valores.horaHasta)
  const prefijo = `evento-${id ?? 'nuevo'}`

  return (
    <form action={enviar} className="formulario-evento">
      {id === undefined ? null : <input type="hidden" name="id" value={id} />}
      <div className="campo campo--ancho">
        <label htmlFor={`${prefijo}-titulo`}>Nombre</label>
        <input id={`${prefijo}-titulo`} name="titulo" required maxLength={200} defaultValue={valores.titulo} placeholder="Ej.: Reunión con Bodega" autoFocus />
      </div>
      <div className="campo">
        <label htmlFor={`${prefijo}-tipo`}>Tipo</label>
        <select
          id={`${prefijo}-tipo`}
          name="tipo"
          required
          defaultValue={valores.tipo}
          onChange={(e) => {
            // Las vacaciones casi siempre son días enteros.
            if (e.target.value === 'VACACIONES') setTodoElDia(true)
          }}
        >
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
      <div className="campo">
        <span className="campo__etiqueta" id={`${prefijo}-invitados-etiqueta`}>
          Invitados
        </span>
        <SelectorDeInvitados prefijo={prefijo} integrantes={integrantes} elegidos={valores.invitados} />
      </div>
      <div className="campo">
        <label htmlFor={`${prefijo}-desde`}>Desde</label>
        <input
          id={`${prefijo}-desde`}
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
        <label htmlFor={`${prefijo}-hasta`}>Hasta</label>
        <input
          id={`${prefijo}-hasta`}
          name="hasta"
          type="date"
          min={desde}
          value={hasta}
          onChange={(e) => {
            setHasta(e.target.value)
          }}
        />
      </div>
      <label className="casilla campo--ancho">
        <input
          type="checkbox"
          name="todoElDia"
          value="1"
          checked={todoElDia}
          onChange={(e) => {
            setTodoElDia(e.target.checked)
          }}
        />{' '}
        Todo el día
      </label>
      {todoElDia ? null : (
        <>
          <div className="campo">
            <label htmlFor={`${prefijo}-hora-desde`}>Hora de inicio</label>
            <input
              id={`${prefijo}-hora-desde`}
              name="horaDesde"
              type="time"
              required
              value={horaDesde}
              onChange={(e) => {
                const nueva = e.target.value
                setHoraDesde(nueva)
                // El fin acompaña al inicio: si quedaba igual o antes, pasa a una hora después.
                if (nueva !== '' && (horaHasta === '' || horaHasta <= nueva)) setHoraHasta(unaHoraDespues(nueva))
              }}
            />
          </div>
          <div className="campo">
            <label htmlFor={`${prefijo}-hora-hasta`}>Hora de fin</label>
            <input
              id={`${prefijo}-hora-hasta`}
              name="horaHasta"
              type="time"
              required
              value={horaHasta}
              onChange={(e) => {
                setHoraHasta(e.target.value)
              }}
            />
          </div>
          {desde === hasta ? null : <p className="meta campo--ancho">Dura varios días: es el mismo horario cada día.</p>}
        </>
      )}
      <div className="campo campo--ancho">
        <label htmlFor={`${prefijo}-nota`}>Nota (opcional)</label>
        <textarea id={`${prefijo}-nota`} name="nota" rows={1} maxLength={2000} defaultValue={valores.nota} />
      </div>
      {error === null ? null : (
        <p className="estado estado--aviso campo--ancho" role="alert">
          {error}
        </p>
      )}
      <div className="formulario-evento__pie campo--ancho">
        {pie}
        <BotonEnviar>{boton}</BotonEnviar>
      </div>
    </form>
  )
}

/**
 * Los invitados en un desplegable con casillas. El botón muestra a quiénes se eligió; el panel
 * se cierra al hacer clic afuera o con Escape. Cada casilla va en el formulario como `invitados`.
 */
function SelectorDeInvitados({
  prefijo,
  integrantes,
  elegidos: iniciales,
}: {
  readonly prefijo: string
  readonly integrantes: readonly Integrante[]
  readonly elegidos: readonly string[]
}) {
  const [abierto, setAbierto] = useState(false)
  const [elegidos, setElegidos] = useState<readonly string[]>(iniciales)
  const caja = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!abierto) return
    const afuera = (e: MouseEvent) => {
      if (caja.current !== null && !caja.current.contains(e.target as Node)) setAbierto(false)
    }
    document.addEventListener('mousedown', afuera)
    return () => {
      document.removeEventListener('mousedown', afuera)
    }
  }, [abierto])

  const nombres = integrantes.filter((i) => elegidos.includes(i.userId)).map((i) => i.nombre)
  const resumen = nombres.length === 0 ? 'Nadie' : nombres.length <= 2 ? nombres.join(', ') : `${nombres.slice(0, 2).join(', ')} y ${String(nombres.length - 2)} más`
  const panel = `${prefijo}-invitados-panel`

  return (
    <div
      className="selector"
      ref={caja}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && abierto) {
          // Escape cierra el desplegable, no el modal.
          e.stopPropagation()
          e.preventDefault()
          setAbierto(false)
        }
      }}
    >
      <button
        type="button"
        className="selector__boton"
        aria-haspopup="true"
        aria-expanded={abierto}
        aria-controls={panel}
        aria-labelledby={`${prefijo}-invitados-etiqueta ${prefijo}-invitados-resumen`}
        onClick={() => {
          setAbierto(!abierto)
        }}
      >
        <span id={`${prefijo}-invitados-resumen`}>{resumen}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {elegidos.map((idDeIntegrante) => (
        <input key={idDeIntegrante} type="hidden" name="invitados" value={idDeIntegrante} />
      ))}
      <div id={panel} className="selector__panel" hidden={!abierto} role="group" aria-label="Elegí a quiénes invitar">
        {integrantes.length === 0 ? <p className="meta">No hay otros integrantes.</p> : null}
        {integrantes.map((i) => (
          <label key={i.userId} className="selector__opcion">
            <input
              type="checkbox"
              checked={elegidos.includes(i.userId)}
              onChange={(e) => {
                setElegidos(e.target.checked ? [...elegidos, i.userId] : elegidos.filter((x) => x !== i.userId))
              }}
            />{' '}
            {i.nombre}
          </label>
        ))}
      </div>
    </div>
  )
}
