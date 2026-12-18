'use client'

// La dirección del cliente en Datos (una fila con domicilio, distrito, provincia y código
// postal, editables juntos) y la sección Ubicaciones de la empresa (como Automotores: lápiz
// para editar en la misma fila y + para agregar).

import type { KeyboardEvent } from 'react'
import { useActionState, useEffect, useRef, useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import type { Resultado } from '@/app/_componentes/Edicion'
import { BotonLapiz, Confirmar } from '@/app/_componentes/Edicion'
import { IconoMas, IconoPapelera } from '@/app/_componentes/Iconos'

import { agregarUbicacionDeEmpresa, corregirUbicacionDeEmpresa, eliminarUbicacionDeEmpresa, guardarDireccion } from './acciones-direccion'

export interface DireccionDeFicha {
  readonly address: string | null
  readonly locality: string | null
  readonly province: string | null
  readonly postalCode: string | null
}

export interface UbicacionDeFicha extends DireccionDeFicha {
  readonly id: string
  readonly name: string
}

/** «Domicilio, Distrito, Provincia (CP)», o `null` si no hay nada cargado. */
const enUnaLinea = (d: DireccionDeFicha): string | null => {
  const linea = [d.address, d.locality, d.province].filter((p) => p !== null).join(', ')
  const todo = [linea, d.postalCode === null ? '' : `(${d.postalCode})`].filter((p) => p !== '').join(' ')
  return todo === '' ? null : todo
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

/** Provincia, distrito, domicilio y código postal. Todos opcionales. */
const CamposDeDireccion = ({ valores, onEscape, foco }: { readonly valores?: DireccionDeFicha | undefined; readonly onEscape: () => void; readonly foco: boolean }) => {
  const escape = (e: KeyboardEvent) => {
    if (e.key === 'Escape') onEscape()
  }
  return (
    <>
      <input name="provincia" defaultValue={valores?.province ?? ''} maxLength={120} placeholder="Provincia" aria-label="Provincia" autoFocus={foco} onKeyDown={escape} />
      <input name="distrito" defaultValue={valores?.locality ?? ''} maxLength={120} placeholder="Distrito" aria-label="Distrito" onKeyDown={escape} />
      <input name="domicilio" defaultValue={valores?.address ?? ''} maxLength={300} placeholder="Domicilio" aria-label="Domicilio" onKeyDown={escape} />
      <input
        name="cp"
        defaultValue={valores?.postalCode ?? ''}
        maxLength={20}
        placeholder="Código postal"
        aria-label="Código postal"
        className="direccion-cp"
        onKeyDown={escape}
      />
    </>
  )
}

/** La fila Dirección de Datos. */
export function DireccionEditable({ parte, direccion }: { readonly parte: string; readonly direccion: DireccionDeFicha }) {
  const [editando, setEditando] = useState(false)
  const [estado, guardar] = useActionState(guardarDireccion, null)
  const cerrar = () => {
    setEditando(false)
  }
  useCerrarAlGuardar(estado, cerrar)
  return (
    <>
      <dt>Dirección</dt>
      <dd className={editando ? 'editable editable--abierto' : 'editable'}>
        {editando ? (
          <form action={guardar} className="edicion-en-fila">
            <input type="hidden" name="parte" value={parte} />
            <CamposDeDireccion valores={direccion} onEscape={cerrar} foco />
            <Confirmar onCancelar={cerrar} />
            <MensajeDeError estado={estado} />
          </form>
        ) : (
          <span className="editable__valor">
            <span>{enUnaLinea(direccion) ?? '—'}</span>
            <BotonLapiz
              etiqueta="Editar dirección"
              onClick={() => {
                setEditando(true)
              }}
            />
          </span>
        )}
      </dd>
    </>
  )
}

const CamposDeUbicacion = ({ valores, onEscape }: { readonly valores?: UbicacionDeFicha; readonly onEscape: () => void }) => (
  <>
    <input
      name="nombre"
      defaultValue={valores?.name ?? ''}
      required
      maxLength={200}
      placeholder="Nombre (Planta, Depósito…)"
      aria-label="Nombre de la ubicación"
      className="ubicacion-nombre"
      autoFocus
      onKeyDown={(e) => {
        if (e.key === 'Escape') onEscape()
      }}
    />
    <CamposDeDireccion valores={valores} onEscape={onEscape} foco={false} />
  </>
)

/** Una ubicación: lápiz para editar; al editar, ✕, ✓ y Eliminar. */
export function FilaDeUbicacion({ parte, ubicacion }: { readonly parte: string; readonly ubicacion: UbicacionDeFicha }) {
  const [editando, setEditando] = useState(false)
  const [estado, guardar] = useActionState(corregirUbicacionDeEmpresa, null)
  const [estadoBaja, eliminar] = useActionState(eliminarUbicacionDeEmpresa, null)
  const cerrar = () => {
    setEditando(false)
  }
  useCerrarAlGuardar(estado, cerrar)
  const linea = enUnaLinea(ubicacion)
  return (
    <li className={editando ? 'contacto editable editable--abierto' : 'contacto editable'}>
      <div>
        {editando ? (
          <>
            <form action={guardar} className="edicion-en-fila">
              <input type="hidden" name="parte" value={parte} />
              <input type="hidden" name="ubicacion" value={ubicacion.id} />
              <CamposDeUbicacion valores={ubicacion} onEscape={cerrar} />
              <Confirmar onCancelar={cerrar} />
              <MensajeDeError estado={estado} />
            </form>
            <form action={eliminar} className="fila">
              <input type="hidden" name="parte" value={parte} />
              <input type="hidden" name="ubicacion" value={ubicacion.id} />
              <BotonEnviar className="boton--secundario boton--chico boton--peligro-suave">
                <IconoPapelera /> Eliminar ubicación
              </BotonEnviar>
              <MensajeDeError estado={estadoBaja} />
            </form>
          </>
        ) : (
          <span className="editable__valor">
            <span>
              <span className="nombre">{ubicacion.name}</span>
              {linea === null ? null : <span className="meta"> · {linea}</span>}
            </span>
            <BotonLapiz
              etiqueta={`Editar ubicación ${ubicacion.name}`}
              onClick={() => {
                setEditando(true)
              }}
            />
          </span>
        )}
      </div>
    </li>
  )
}

/** El + de Ubicaciones: abre una fila para cargar una. */
export function NuevaUbicacion({ parte }: { readonly parte: string }) {
  const [abierto, setAbierto] = useState(false)
  const [estado, guardar] = useActionState(agregarUbicacionDeEmpresa, null)
  const cerrar = () => {
    setAbierto(false)
  }
  useCerrarAlGuardar(estado, cerrar)
  if (!abierto)
    return (
      <button
        type="button"
        className="boton-icono boton-icono--agregar"
        onClick={() => {
          setAbierto(true)
        }}
        aria-label="Agregar ubicación"
        title="Agregar ubicación"
      >
        <IconoMas />
      </button>
    )
  return (
    <form action={guardar} className="edicion-en-fila contacto-nuevo-fila">
      <input type="hidden" name="parte" value={parte} />
      <CamposDeUbicacion onEscape={cerrar} />
      <Confirmar onCancelar={cerrar} etiqueta="Agregar" />
      <MensajeDeError estado={estado} />
    </form>
  )
}
