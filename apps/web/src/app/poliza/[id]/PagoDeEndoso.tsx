'use client'

// El pago de un endoso: pendiente, cancelado o vacío. En el historial se edita en la misma
// celda con el lápiz que aparece al pasar el cursor.

import { useActionState, useEffect, useRef, useState } from 'react'

import { BotonLapiz, Confirmar } from '@/app/_componentes/Edicion'
import type { Resultado } from '@/app/_componentes/Edicion'
import { pagoDeEndoso } from '@/lib/formato'

import { cambiarPagoDeEndoso } from '../acciones'
import { Campo } from '../FormularioDePoliza'

const OPCIONES = [
  { valor: '', etiqueta: '—' },
  { valor: 'PENDIENTE', etiqueta: 'Pendiente' },
  { valor: 'CANCELADO', etiqueta: 'Cancelado' },
] as const

const Opciones = () => (
  <>
    {OPCIONES.map((o) => (
      <option key={o.valor} value={o.valor}>
        {o.etiqueta}
      </option>
    ))}
  </>
)

/** El campo Pago del modal de un endoso nuevo. */
export const CampoPago = () => (
  <Campo etiqueta="Pago">
    <select name="estadoPago" defaultValue="">
      <Opciones />
    </select>
  </Campo>
)

/** La celda Pago de una fila del historial con endoso. */
export function CeldaDePago({
  poliza,
  endoso,
  numero,
  pago,
}: {
  readonly poliza: string
  readonly endoso: string
  readonly numero: string
  readonly pago: 'PENDIENTE' | 'CANCELADO' | null
}) {
  const [editando, setEditando] = useState(false)
  const [estado, enviar] = useActionState(cambiarPagoDeEndoso, null)
  const ultimo = useRef<Resultado>(null)
  useEffect(() => {
    if (estado !== ultimo.current && estado?.ok === true) setEditando(false)
    ultimo.current = estado
  }, [estado])
  const cerrar = () => { setEditando(false); }
  const etiqueta = `Pago del endoso ${numero}`

  return (
    <td className={editando ? 'editable editable--abierto' : 'editable'}>
      {editando ? (
        <form
          action={enviar}
          className="edicion-en-fila"
          onKeyDown={(e) => {
            if (e.key === 'Escape') cerrar()
          }}
        >
          <input type="hidden" name="poliza" value={poliza} />
          <input type="hidden" name="endoso" value={endoso} />
          <select name="valor" defaultValue={pago ?? ''} aria-label={etiqueta} autoFocus>
            <Opciones />
          </select>
          <Confirmar onCancelar={cerrar} />
          {estado?.ok === false ? (
            <p className="error-en-fila" role="alert">
              {estado.error}
            </p>
          ) : null}
        </form>
      ) : (
        <span className="editable__valor">
          <span>{pagoDeEndoso(pago)}</span>
          <BotonLapiz etiqueta={`Editar ${etiqueta.toLowerCase()}`} onClick={() => { setEditando(true); }} />
        </span>
      )}
    </td>
  )
}
