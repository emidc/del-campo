'use client'

// Las compañías con su titular. Se marcan las repetidas y se unen en una sola.

import type { CommissionAccount } from '@del-campo/api'
import { useCallback, useState } from 'react'

import { Campo, ModalDeFormulario } from '../poliza/FormularioDePoliza'

import { unirCuentasDesde } from './acciones'
import { EditarCuenta } from './Formularios'
import { nombreDeCuenta } from './nombre'

export function Companias({ cuentas }: { readonly cuentas: readonly CommissionAccount[] }) {
  const [marcadas, setMarcadas] = useState<readonly string[]>([])
  const [abierto, setAbierto] = useState(false)
  const unir: typeof unirCuentasDesde = async (previo, form) => {
    const r = await unirCuentasDesde(previo, form)
    if (r?.ok === true) setMarcadas([])
    return r
  }
  const cerrar = useCallback(() => { setAbierto(false) }, [])
  // Después de unir, las que ya no existen dejan de contar.
  const elegidas = cuentas.filter((c) => marcadas.includes(c.id))
  const companias = [...new Set(elegidas.map((c) => c.company))]
  const titulares = [...new Set(cuentas.flatMap((c) => (c.holder === null ? [] : [c.holder])))].sort((a, b) => a.localeCompare(b, 'es'))

  return (
    <section className="tarjeta">
      <div className="encabezado-tarjeta">
        <h2>Compañías</h2>
        <EditarCuenta texto="Agregar compañía" className="boton boton--secundario boton--chico" />
      </div>
      <p className="meta">Marcá las que son la misma para unirlas. Tocá un nombre para editarla.</p>
      <ul className="comision-cuentas">
        {cuentas.map((c) => (
          <li key={c.id}>
            <input
              type="checkbox"
              aria-label={`Marcar ${nombreDeCuenta(c)}`}
              checked={marcadas.includes(c.id)}
              onChange={(e) => { setMarcadas(e.target.checked ? [...marcadas, c.id] : marcadas.filter((id) => id !== c.id)) }}
            />
            <div>
              <EditarCuenta cuenta={c} texto={nombreDeCuenta(c)} />
              <span className="meta">
                {[c.monthly ? 'liquida todos los meses' : null, c.billingNote, c.billByDay === null ? null : `facturar antes del ${String(c.billByDay)}`].filter((x) => x !== null).join(' · ')}
              </span>
            </div>
          </li>
        ))}
      </ul>
      {elegidas.length === 0 ? null : (
        <div className="comision-union" role="region" aria-label="Unir compañías">
          <span>{elegidas.length === 1 ? '1 marcada' : `${String(elegidas.length)} marcadas`}</span>
          <button type="button" className="boton boton--secundario boton--chico" onClick={() => { setMarcadas([]) }}>
            Desmarcar
          </button>
          <button type="button" className="boton boton--chico" disabled={elegidas.length < 2} onClick={() => { setAbierto(true) }}>
            Unir
          </button>
        </div>
      )}
      <ModalDeFormulario titulo="Unir compañías" enviar="Unir" abierto={abierto} onCerrar={cerrar} accion={unir}>
        {() => (
          <>
            <p>{elegidas.map(nombreDeCuenta).join(', ')}</p>
            {elegidas.map((c) => (
              <input key={c.id} type="hidden" name="cuentas" value={c.id} />
            ))}
            <div className="formulario-modal">
              <Campo etiqueta="Queda como">
                <input name="compania" list="companias-a-unir" defaultValue={companias[0] ?? ''} maxLength={100} required autoFocus />
              </Campo>
              <Campo etiqueta="Titular">
                <select name="titular" defaultValue="CONSERVAR">
                  <option value="CONSERVAR">El que tiene cada una</option>
                  <option value="NINGUNO">Sin titular</option>
                  {titulares.map((t) => (
                    <option key={t} value={`=${t}`}>
                      {t}
                    </option>
                  ))}
                </select>
              </Campo>
            </div>
            <datalist id="companias-a-unir">
              {companias.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
            <p className="meta">Los cobros y las comisiones pasan a la que queda. No se puede deshacer.</p>
          </>
        )}
      </ModalDeFormulario>
    </section>
  )
}
