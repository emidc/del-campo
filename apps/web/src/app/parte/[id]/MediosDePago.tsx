'use client'

// «Medios de pago» de un cliente: tarjetas de crédito y débitos en cuenta. El número entero no
// viaja con la página: se ven los cuatro últimos, y el resto se pide al tocar Ver o Copiar
// (`ValorOculto`), con cada pedido registrado. La marca sale del número y el banco del CBU. El
// código de seguridad no se pide ni se guarda. El lápiz abre la edición, con Eliminar.

import { useActionState, useEffect, useRef, useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import type { Resultado } from '@/app/_componentes/Edicion'
import { BotonLapiz } from '@/app/_componentes/Edicion'
import { IconoMas, IconoPapelera } from '@/app/_componentes/Iconos'

import { borrarMedioDePago, guardarMedioDePagoDeCliente, pedirNumero } from './acciones-medios-de-pago'
import { ValorOculto } from './ValorOculto'

export interface MedioDeFicha {
  readonly id: string
  readonly tipo: 'CREDITO' | 'DEBITO'
  /** La clave de la marca (`VISA`) y su nombre (`Visa`); `null` en un débito. */
  readonly marca: string | null
  readonly nombreDeMarca: string | null
  readonly titular: string | null
  /** «08/29»; `null` en un débito. */
  readonly vencimiento: string | null
  readonly vencida: boolean
  /** `null` si no se supo al traerlo de Zoho. */
  readonly banco: string | null
  readonly ultimos: string
  /** «Actualizado el 12/11/2026 por Victoria Gonzalez», ya armado. */
  readonly cambio: string
}

export interface MarcaDeTarjeta {
  readonly clave: string
  readonly nombre: string
}

const useCerrarAlGuardar = (estado: Resultado, cerrar: () => void): void => {
  const ultimo = useRef<Resultado>(null)
  useEffect(() => {
    if (estado !== ultimo.current && estado?.ok === true) cerrar()
    ultimo.current = estado
  }, [estado, cerrar])
}

const MensajeDeError = ({ estado }: { readonly estado: Resultado }) =>
  estado?.ok === false ? (
    <p className="error-en-fila" role="alert">
      {estado.error}
    </p>
  ) : null

/** El número a la vista: la tarjeta de a cuatro (American Express 4-6-5), el CBU en sus dos bloques. */
const formatear = (tipo: MedioDeFicha['tipo'], numero: string): string => {
  if (tipo === 'DEBITO') return `${numero.slice(0, 8)} ${numero.slice(8)}`
  if (numero.length === 15) return `${numero.slice(0, 4)} ${numero.slice(4, 10)} ${numero.slice(10)}`
  return numero.replace(/(\d{4})(?=\d)/g, '$1 ')
}

/** Los campos de un medio de pago, para sumarlo o editarlo. Al editar, el tipo queda el que era. */
function FormularioDeMedio({
  parte,
  medio,
  marcas,
  bancos,
  conClave,
  onCancelar,
}: {
  readonly parte: string
  readonly medio?: MedioDeFicha
  readonly marcas: readonly MarcaDeTarjeta[]
  readonly bancos: readonly string[]
  readonly conClave: boolean
  readonly onCancelar: () => void
}) {
  const [estado, guardar] = useActionState(guardarMedioDePagoDeCliente, null)
  const [estadoBorrado, borrar] = useActionState(borrarMedioDePago, null)
  const [confirmando, setConfirmando] = useState(false)
  const [tipo, setTipo] = useState<MedioDeFicha['tipo']>(medio?.tipo ?? 'CREDITO')
  useCerrarAlGuardar(estado, onCancelar)
  const clave = medio?.id ?? 'nuevo'
  const lista = `bancos-${clave}`
  const editando = medio !== undefined
  const sinNumero = !conClave ? 'Falta MEDIOS_DE_PAGO_KEY' : editando ? 'Vacío: queda el actual' : ''
  return (
    <div className="medios-de-pago__edicion">
      <form action={guardar} className="medios-de-pago__formulario" autoComplete="off">
        <input type="hidden" name="parte" value={parte} />
        {editando ? <input type="hidden" name="medio" value={medio.id} /> : null}
        {editando ? null : (
          <div className="campo medios-de-pago__ancho">
            <label htmlFor={`tipo-${clave}`}>Tipo</label>
            <select
              id={`tipo-${clave}`}
              name="tipo"
              value={tipo}
              onChange={(e) => {
                setTipo(e.target.value === 'DEBITO' ? 'DEBITO' : 'CREDITO')
              }}
            >
              <option value="CREDITO">Crédito</option>
              <option value="DEBITO">Débito (CBU)</option>
            </select>
          </div>
        )}
        {tipo === 'CREDITO' ? (
          <>
            <div className="campo">
              <label htmlFor={`numero-${clave}`}>{editando ? 'Número nuevo' : 'Número de tarjeta'}</label>
              <input
                id={`numero-${clave}`}
                name="numero"
                inputMode="numeric"
                maxLength={30}
                required={!editando}
                disabled={!conClave}
                placeholder={sinNumero}
                autoComplete="off"
                spellCheck={false}
                autoFocus
              />
            </div>
            <div className="campo">
              <label htmlFor={`marca-${clave}`}>Marca</label>
              <select id={`marca-${clave}`} name="marca" defaultValue={medio?.marca ?? ''}>
                <option value="">Según el número</option>
                {marcas.map((m) => (
                  <option key={m.clave} value={m.clave}>
                    {m.nombre}
                  </option>
                ))}
              </select>
            </div>
            <div className="campo">
              <label htmlFor={`titular-${clave}`}>Nombre del titular</label>
              <input id={`titular-${clave}`} name="titular" required={!editando} maxLength={120} defaultValue={medio?.titular ?? ''} autoComplete="off" />
            </div>
            <div className="campo">
              <label htmlFor={`vencimiento-${clave}`}>Vencimiento</label>
              <input
                id={`vencimiento-${clave}`}
                name="vencimiento"
                required
                maxLength={7}
                inputMode="numeric"
                placeholder="MM/AA"
                defaultValue={medio?.vencimiento ?? ''}
                autoComplete="off"
              />
            </div>
          </>
        ) : (
          <div className="campo">
            <label htmlFor={`numero-${clave}`}>{editando ? 'CBU nuevo' : 'CBU'}</label>
            <input
              id={`numero-${clave}`}
              name="numero"
              inputMode="numeric"
              maxLength={30}
              required={!editando}
              disabled={!conClave}
              placeholder={sinNumero === '' ? '22 dígitos' : sinNumero}
              autoComplete="off"
              spellCheck={false}
              autoFocus={editando}
            />
          </div>
        )}
        <div className="campo">
          <label htmlFor={`banco-${clave}`}>Banco</label>
          <input
            id={`banco-${clave}`}
            name="banco"
            list={lista}
            maxLength={80}
            required={tipo === 'CREDITO' && !editando}
            defaultValue={medio?.banco ?? ''}
            placeholder={tipo === 'DEBITO' ? 'Sale del CBU' : 'Banco emisor'}
            autoComplete="off"
          />
          <datalist id={lista}>
            {bancos.map((b) => (
              <option key={b} value={b} />
            ))}
          </datalist>
        </div>
        {tipo === 'CREDITO' ? <p className="meta medios-de-pago__ancho">El código de seguridad no se pide ni se guarda.</p> : null}
        <MensajeDeError estado={estado} />
        <div className="fila fila--fin medios-de-pago__ancho">
          <button type="button" className="boton boton--secundario boton--chico" onClick={onCancelar}>
            Cancelar
          </button>
          <BotonEnviar className="boton--chico">Guardar</BotonEnviar>
        </div>
      </form>
      {!editando ? null : confirmando ? (
        <form action={borrar} className="fila">
          <input type="hidden" name="parte" value={parte} />
          <input type="hidden" name="medio" value={medio.id} />
          <span className="meta">¿Eliminar este medio de pago para siempre?</span>
          <button
            type="button"
            className="boton boton--secundario boton--chico"
            onClick={() => {
              setConfirmando(false)
            }}
          >
            No
          </button>
          <BotonEnviar className="boton--secundario boton--chico boton--peligro-suave">Sí, eliminar</BotonEnviar>
          <MensajeDeError estado={estadoBorrado} />
        </form>
      ) : (
        <div className="fila">
          <button
            type="button"
            className="boton boton--secundario boton--chico boton--peligro-suave"
            onClick={() => {
              setConfirmando(true)
            }}
          >
            <IconoPapelera /> Eliminar medio de pago
          </button>
        </div>
      )}
    </div>
  )
}

/** Un medio de pago: tipo, marca y banco; el número oculto con sus cuatro últimos, y el titular y el vencimiento de una tarjeta. */
function FilaDeMedio({
  parte,
  medio,
  marcas,
  bancos,
  conClave,
}: {
  readonly parte: string
  readonly medio: MedioDeFicha
  readonly marcas: readonly MarcaDeTarjeta[]
  readonly bancos: readonly string[]
  readonly conClave: boolean
}) {
  const [editando, setEditando] = useState(false)
  const credito = medio.tipo === 'CREDITO'
  if (editando)
    return (
      <li className="medios-de-pago__medio">
        <FormularioDeMedio
          parte={parte}
          medio={medio}
          marcas={marcas}
          bancos={bancos}
          conClave={conClave}
          onCancelar={() => {
            setEditando(false)
          }}
        />
      </li>
    )
  return (
    <li className="medios-de-pago__medio editable">
      <div className="editable__valor">
        <span>
          <span className="nombre">{credito ? `Crédito ${medio.nombreDeMarca ?? ''}`.trim() : 'Débito'}</span>
          <span className="meta"> · {medio.banco ?? 'Banco sin cargar'}</span>
        </span>
        <span className="fila-acciones">
          <BotonLapiz
            etiqueta="Editar el medio de pago"
            onClick={() => {
              setEditando(true)
            }}
          />
        </span>
      </div>
      <dl className="medios-de-pago__datos">
        <dt>{credito ? 'Número' : 'CBU'}</dt>
        <dd>
          <ValorOculto
            etiquetaCopiar={credito ? `Copiar el número de la tarjeta terminada en ${medio.ultimos}` : `Copiar el CBU terminado en ${medio.ultimos}`}
            oculto={`•••• ${medio.ultimos}`}
            mostrar={(numero) => formatear(medio.tipo, numero)}
            pedir={() => pedirNumero(parte, medio.id)}
          />
        </dd>
        {credito ? (
          <>
            <dt>Titular</dt>
            <dd>{medio.titular ?? <span className="meta">Sin cargar</span>}</dd>
            <dt>Vencimiento</dt>
            <dd>
              {medio.vencimiento}
              {medio.vencida ? <span className="chip chip--alerta medios-de-pago__vencida">Vencida</span> : null}
            </dd>
          </>
        ) : null}
      </dl>
      <p className="meta">{medio.cambio}</p>
    </li>
  )
}

/** La tarjeta entera: el + abre arriba el formulario de un medio nuevo; abajo, los cargados. */
export function TarjetaDeMediosDePago({
  parte,
  medios,
  marcas,
  bancos,
  conClave,
}: {
  readonly parte: string
  readonly medios: readonly MedioDeFicha[]
  readonly marcas: readonly MarcaDeTarjeta[]
  readonly bancos: readonly string[]
  readonly conClave: boolean
}) {
  const [abierto, setAbierto] = useState(false)
  return (
    <section className="tarjeta medios-de-pago" id="medios-de-pago">
      <div className="encabezado-tarjeta">
        <h2>Medios de pago</h2>
        {abierto || !conClave ? null : (
          <button
            type="button"
            className="boton-icono boton-icono--agregar"
            onClick={() => {
              setAbierto(true)
            }}
            aria-label="Agregar un medio de pago"
            title="Agregar un medio de pago"
          >
            <IconoMas />
          </button>
        )}
      </div>
      {conClave ? null : <p className="estado estado--aviso">Para guardar y ver los números falta configurar MEDIOS_DE_PAGO_KEY en Vercel.</p>}
      {abierto ? (
        <FormularioDeMedio
          parte={parte}
          marcas={marcas}
          bancos={bancos}
          conClave={conClave}
          onCancelar={() => {
            setAbierto(false)
          }}
        />
      ) : null}
      {medios.length === 0 ? (
        abierto ? null : (
          <p className="meta">Ninguno cargado. Con el + se suma una tarjeta de crédito o un débito en cuenta: el número queda cifrado y se muestra al tocar Ver o Copiar.</p>
        )
      ) : (
        <ul className="lista">
          {medios.map((m) => (
            <FilaDeMedio key={m.id} parte={parte} medio={m} marcas={marcas} bancos={bancos} conClave={conClave} />
          ))}
        </ul>
      )}
    </section>
  )
}
