'use client'

// Los formularios de Comisiones, en un modal: una comisión, una cuenta (compañía y titular) y
// la inflación del mes.

import type { Commission, CommissionAccount } from '@del-campo/api'
import { useActionState, useCallback, useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import { importeEditable } from '@/lib/formato'

import { Campo, ModalDeFormulario } from '../poliza/FormularioDePoliza'

import { cargarInflacionDesde, guardarComisionDesde, guardarCuentaDesde } from './acciones'

export const nombreDeCuenta = (c: Pick<CommissionAccount, 'company' | 'holder'>): string => (c.holder === null ? c.company : `${c.company} · ${c.holder}`)

/** Abre una comisión para completarla o, sin `comision`, una nueva. */
export function EditarComision({
  cuentas,
  cuenta,
  mes,
  comision = null,
  texto,
  className = 'boton-enlace',
}: {
  readonly cuentas: readonly CommissionAccount[]
  readonly cuenta?: CommissionAccount
  readonly mes: string
  readonly comision?: Commission | null
  readonly texto: string
  readonly className?: string
}) {
  const [abierto, setAbierto] = useState(false)
  const cerrar = useCallback(() => { setAbierto(false) }, [])
  return (
    <>
      <button type="button" className={className} onClick={() => { setAbierto(true) }}>
        {texto}
      </button>
      <ModalDeFormulario titulo={comision === null ? 'Cargar comisión' : 'Comisión'} abierto={abierto} onCerrar={cerrar} accion={guardarComisionDesde}>
        {() => (
          <>
            <p className="meta">Completá lo que tengas, en cualquier orden. Lo demás se agrega después.</p>
            <input type="hidden" name="id" value={comision?.id ?? ''} />
            <div className="formulario-modal">
              <Campo etiqueta="Compañía y titular">
                <select name="cuenta" defaultValue={cuenta?.id ?? ''} required>
                  <option value="" disabled>
                    Elegir…
                  </option>
                  {cuentas.map((c) => (
                    <option key={c.id} value={c.id}>
                      {nombreDeCuenta(c)}
                    </option>
                  ))}
                </select>
              </Campo>
              <Campo etiqueta="Mes al que corresponde">
                <input name="mes" type="month" defaultValue={mes} required />
              </Campo>
              <Campo etiqueta="Detalle (si hay más de una)">
                <input name="detalle" defaultValue={comision?.reference ?? ''} maxLength={60} placeholder="1ª quincena" />
              </Campo>
            </div>
            <div className="comision-pasos">
              <fieldset>
                <legend>Liquidada</legend>
                <Campo etiqueta="Fecha">
                  <input name="liquidada" type="date" defaultValue={comision?.settledOn ?? ''} />
                </Campo>
                <Campo etiqueta="Total a facturar">
                  <input name="importeLiquidado" inputMode="decimal" defaultValue={importeEditable(comision?.settledAmount)} />
                </Campo>
              </fieldset>
              <fieldset>
                <legend>Facturada</legend>
                <Campo etiqueta="Fecha">
                  <input name="facturada" type="date" defaultValue={comision?.invoicedOn ?? ''} />
                </Campo>
                <Campo etiqueta="N.º de factura">
                  <input name="factura" defaultValue={comision?.invoiceNumber ?? ''} maxLength={40} />
                </Campo>
                <label className="casilla-con-texto">
                  <input name="sinFactura" type="checkbox" defaultChecked={comision?.invoiceNeeded === false} /> No lleva factura
                </label>
              </fieldset>
              <fieldset>
                <legend>Cobrada</legend>
                <Campo etiqueta="Fecha">
                  <input name="cobrada" type="date" defaultValue={comision?.collectedOn ?? ''} />
                </Campo>
                <Campo etiqueta="Neto depositado">
                  <input name="importeCobrado" inputMode="decimal" defaultValue={importeEditable(comision?.collectedAmount)} />
                </Campo>
              </fieldset>
            </div>
            <div className="campo">
              <label htmlFor="nota-de-comision">Nota</label>
              <textarea id="nota-de-comision" name="nota" rows={2} maxLength={1000} defaultValue={comision?.note ?? ''} placeholder="Un rechazo, un reclamo, una diferencia…" />
            </div>
            {comision === null ? null : (
              <label className="casilla-con-texto comision-eliminar">
                <input name="eliminar" type="checkbox" /> Eliminar esta comisión al guardar
              </label>
            )}
          </>
        )}
      </ModalDeFormulario>
    </>
  )
}

export function EditarCuenta({ cuenta = null, texto, className = 'boton-enlace' }: { readonly cuenta?: CommissionAccount | null; readonly texto: string; readonly className?: string }) {
  const [abierto, setAbierto] = useState(false)
  const cerrar = useCallback(() => { setAbierto(false) }, [])
  return (
    <>
      <button type="button" className={className} onClick={() => { setAbierto(true) }}>
        {texto}
      </button>
      <ModalDeFormulario titulo={cuenta === null ? 'Agregar compañía' : nombreDeCuenta(cuenta)} abierto={abierto} onCerrar={cerrar} accion={guardarCuentaDesde}>
        {() => (
          <>
            <input type="hidden" name="id" value={cuenta?.id ?? ''} />
            <div className="formulario-modal">
              <Campo etiqueta="Compañía">
                <input name="compania" defaultValue={cuenta?.company ?? ''} maxLength={100} required autoFocus />
              </Campo>
              <Campo etiqueta="Titular de la factura">
                <input name="titular" defaultValue={cuenta?.holder ?? ''} maxLength={100} />
              </Campo>
              <Campo etiqueta="Cómo se factura">
                <input name="comoSeFactura" defaultValue={cuenta?.billingNote ?? ''} maxLength={300} placeholder="Portal, factura C" />
              </Campo>
              <Campo etiqueta="Facturar antes del día">
                <input name="diaLimite" type="number" min={1} max={31} defaultValue={cuenta?.billByDay ?? ''} />
              </Campo>
            </div>
            <label className="casilla-con-texto">
              <input name="mensual" type="checkbox" defaultChecked={cuenta?.monthly ?? true} /> Liquida todos los meses: avisar si falta
            </label>
          </>
        )}
      </ModalDeFormulario>
    </>
  )
}

export function CargarInflacion({ mes, nombre }: { readonly mes: string; readonly nombre: string }) {
  const [estado, enviar] = useActionState(cargarInflacionDesde, null)
  return (
    <form action={enviar} className="comision-inflacion">
      <input type="hidden" name="mes" value={mes} />
      <label>
        Inflación de {nombre} (INDEC) <input name="inflacion" inputMode="decimal" size={5} placeholder="1,5" required /> %
      </label>
      <BotonEnviar className="boton boton--secundario boton--chico">Cargar</BotonEnviar>
      {estado?.ok === false ? (
        <span className="error-en-fila" role="alert">
          {estado.error}
        </span>
      ) : null}
    </form>
  )
}
