'use client'

// «Pagada completa» desde la fila de Pagos: un botón como los demás de la fila que, después de
// confirmarlo, marca como pagadas esta cuota y todas las que siguen. Se deshace desmarcando
// cada cuota en la póliza. Una vez pagada completa, la fila muestra `IndicadorPagadaCompleta`.

import Link from 'next/link'
import { useState } from 'react'

import { IconoPagadaCompleta } from '@/app/_componentes/Iconos'

import { marcarPagadaCompletaDesde } from '../_cuotas/acciones'
import { ModalDeFormulario } from '../poliza/FormularioDePoliza'
import { AccionBoton } from '../renovaciones/Seguimiento'

export function PagadaCompleta({
  poliza,
  numeroDePoliza,
  cuota,
  total,
}: {
  readonly poliza: string
  readonly numeroDePoliza: string
  readonly cuota: number
  readonly total: number
}) {
  const [abierto, setAbierto] = useState(false)
  const cerrar = () => { setAbierto(false) }
  const cuotas = cuota === total - 1 ? `las cuotas ${String(cuota)} y ${String(total)}` : `las cuotas ${String(cuota)} a ${String(total)}`
  return (
    <>
      <AccionBoton nombre="Pagada completa" onClick={() => { setAbierto(true) }}>
        <IconoPagadaCompleta />
      </AccionBoton>
      <ModalDeFormulario titulo={`¿Marcar la póliza ${numeroDePoliza} como pagada completa?`} abierto={abierto} onCerrar={cerrar} accion={marcarPagadaCompletaDesde} enviar="Marcar como pagada completa">
        {() => (
          <>
            <input type="hidden" name="poliza" value={poliza} />
            <input type="hidden" name="cuota" value={String(cuota)} />
            <p>
              Se marcan como pagadas {cuotas} (de {total}). Las que ya estaban pagadas quedan como estaban.
            </p>
            <p className="meta">
              Si te equivocás, cada cuota se desmarca en las <Link href={`/poliza/${poliza}#cuotas`}>cuotas de la póliza</Link>.
            </p>
          </>
        )}
      </ModalDeFormulario>
    </>
  )
}

/** En la fila de una cuota pagada completa, en lugar de los botones. */
export const IndicadorPagadaCompleta = () => (
  <span
    className="accion-icono accion-icono--estado"
    role="img"
    tabIndex={0}
    aria-label="Pagada completa: no quedan cuotas por pagar"
    data-nombre="Pagada completa"
  >
    <IconoPagadaCompleta />
  </span>
)
