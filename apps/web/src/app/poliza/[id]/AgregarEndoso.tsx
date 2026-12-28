'use client'

// El + discreto del historial de versiones y su modal: el mismo de "Registrar
// refacturación" en Renovaciones, con el tipo de endoso, la factura y el pago. El endoso
// se guarda como una versión nueva de la póliza.

import { useState } from 'react'

import { IconoMas } from '@/app/_componentes/Iconos'

import { registrarEndoso } from '../acciones'
import type { Valores } from '../FormularioDePoliza'
import { Campo, CampoDrive, CamposDelAlta, ModalDeFormulario } from '../FormularioDePoliza'

import { CampoPago } from './PagoDeEndoso'

const REFACTURACION = 'REFACTURACION'

export function AgregarEndoso({
  poliza,
  numeroDePoliza,
  siguiente,
  hoy,
  actuales,
  tipos,
}: {
  readonly poliza: string
  readonly numeroDePoliza: string
  /** El número de endoso que se propone: el siguiente libre. */
  readonly siguiente: number
  readonly hoy: string
  /** Las condiciones de la versión abierta, para precargar. */
  readonly actuales: Valores
  readonly tipos: readonly { readonly code: string; readonly label: string }[]
}) {
  const [abierto, setAbierto] = useState(false)
  const [tipo, setTipo] = useState(REFACTURACION)
  const cerrar = () => { setAbierto(false); setTipo(REFACTURACION) }
  return (
    <>
      <button
        type="button"
        className="boton-icono boton-icono--agregar"
        onClick={() => { setAbierto(true); }}
        aria-label="Agregar endoso"
        title="Agregar endoso"
      >
        <IconoMas />
      </button>
      <ModalDeFormulario titulo={`Agregar endoso a la póliza ${numeroDePoliza}`} abierto={abierto} onCerrar={cerrar} accion={registrarEndoso}>
        {(estado) => {
          const numero = estado?.ok === false && estado.siguiente !== undefined ? estado.siguiente : siguiente
          return (
            <>
              <p className="meta">Se guarda como una versión nueva de la misma póliza. La versión actual queda en el historial.</p>
              <input type="hidden" name="poliza" value={poliza} />
              <div className="formulario-modal">
                <Campo etiqueta="Tipo de endoso">
                  <select name="tipo" value={tipo} onChange={(e) => { setTipo(e.target.value) }} required autoFocus>
                    {tipos.map((t) => (
                      <option key={t.code} value={t.code}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </Campo>
                <Campo etiqueta="Número de endoso">
                  <input key={numero} name="endoso" type="number" min={1} max={999999999} step={1} defaultValue={String(numero)} required />
                </Campo>
                <Campo etiqueta="Rige desde">
                  <input name="desde" type="date" defaultValue={hoy} required />
                </Campo>
                <CamposDelAlta v={actuales} importesNuevos={tipo === REFACTURACION} />
                <Campo etiqueta="Factura">
                  <input name="factura" maxLength={40} />
                </Campo>
                <CampoPago />
                <CampoDrive etiqueta="Endoso en Google Drive" />
              </div>
            </>
          )
        }}
      </ModalDeFormulario>
    </>
  )
}
