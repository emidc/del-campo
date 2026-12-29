'use client'

// Automotores en la ficha del cliente (+ para agregar) y en la de la póliza (+ para sumar
// uno del tomador o cargar uno nuevo, ✕ para quitarlo de la póliza). En las dos, un clic en
// la fila abre el modal con todos los datos.

import { useActionState, useCallback, useEffect, useRef, useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import type { Resultado } from '@/app/_componentes/Edicion'
import { Confirmar } from '@/app/_componentes/Edicion'
import { IconoCruz, IconoMas, IconoPapelera } from '@/app/_componentes/Iconos'
import { Campo, ModalDeFormulario } from '@/app/poliza/FormularioDePoliza'

import { agregarAlCliente, corregirDelCliente, eliminarDelCliente, quitarDePoliza, sumarAPoliza } from './acciones'

export interface AutomotorDeFicha {
  readonly id: string
  readonly partyId: string
  /** `null` en un 0 km que todavía no la tiene. */
  readonly plate: string | null
  readonly chassis: string | null
  readonly engine: string | null
  readonly brand: string | null
  readonly model: string | null
  readonly year: number | null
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

/** «Marca Modelo · Año», o `null` si no tiene ninguno. */
export const descripcion = (a: AutomotorDeFicha): string | null => {
  const partes = [[a.brand, a.model].filter((x) => x !== null).join(' '), a.year === null ? '' : String(a.year)].filter((x) => x !== '')
  return partes.length === 0 ? null : partes.join(' · ')
}

const nombre = (a: AutomotorDeFicha): string => a.plate ?? 'Sin patente'

const CAMPOS = [
  { name: 'patente', dato: 'plate', etiqueta: 'Patente', maxLength: 16 },
  { name: 'marca', dato: 'brand', etiqueta: 'Marca', maxLength: 80 },
  { name: 'modelo', dato: 'model', etiqueta: 'Modelo', maxLength: 120 },
  { name: 'anio', dato: 'year', etiqueta: 'Año', maxLength: 4 },
  { name: 'chasis', dato: 'chassis', etiqueta: 'Chasis', maxLength: 40 },
  { name: 'motor', dato: 'engine', etiqueta: 'Motor', maxLength: 40 },
] as const

const atributos = ({ name, maxLength }: (typeof CAMPOS)[number]) => ({
  name,
  maxLength,
  ...(name === 'anio' ? { inputMode: 'numeric' as const, pattern: '\\d{4}' } : {}),
})

/** Los campos de un automotor nuevo. Lleva patente o chasis; lo demás es opcional. */
const Campos = ({ onEscape }: { readonly onEscape: () => void }) => (
  <>
    {CAMPOS.map((c) => (
      <input
        key={c.name}
        {...atributos(c)}
        placeholder={c.etiqueta}
        aria-label={c.etiqueta}
        autoFocus={c.name === 'patente'}
        className={c.name === 'anio' ? 'automotor-anio' : undefined}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onEscape()
        }}
      />
    ))}
  </>
)

/** La fila abre el modal con todos los datos del automotor, también chasis y motor, para verlos y editarlos. */
const VistaConModal = ({ automotor, poliza }: { readonly automotor: AutomotorDeFicha; readonly poliza?: string }) => {
  const [abierto, setAbierto] = useState(false)
  const [estadoBaja, eliminar] = useActionState(eliminarDelCliente, null)
  const cerrar = useCallback(() => {
    setAbierto(false)
  }, [])
  const detalle = descripcion(automotor)
  return (
    <>
      <button
        type="button"
        className="automotor-abrir"
        title="Ver y editar el automotor"
        onClick={() => {
          setAbierto(true)
        }}
      >
        <span className="automotor-patente">{nombre(automotor)}</span>
        {detalle === null ? null : <span className="meta"> · {detalle}</span>}
      </button>
      <ModalDeFormulario titulo="Automotor" abierto={abierto} onCerrar={cerrar} accion={corregirDelCliente}>
        {() => (
          <>
            <input type="hidden" name="parte" value={automotor.partyId} />
            <input type="hidden" name="automotor" value={automotor.id} />
            {poliza === undefined ? null : <input type="hidden" name="poliza" value={poliza} />}
            <div className="formulario-modal">
              {CAMPOS.map((c) => (
                <Campo key={c.name} etiqueta={c.etiqueta}>
                  <input {...atributos(c)} defaultValue={automotor[c.dato] ?? ''} />
                </Campo>
              ))}
            </div>
            {poliza === undefined ? (
              <div className="fila">
                <BotonEnviar formAction={eliminar} formNoValidate className="boton--secundario boton--chico boton--peligro-suave">
                  <IconoPapelera /> Eliminar automotor
                </BotonEnviar>
                <MensajeDeError estado={estadoBaja} />
              </div>
            ) : null}
          </>
        )}
      </ModalDeFormulario>
    </>
  )
}

/** Una fila de la ficha del cliente. */
export function FilaDeAutomotor({ automotor }: { readonly automotor: AutomotorDeFicha }) {
  return (
    <li className="contacto">
      <VistaConModal automotor={automotor} />
    </li>
  )
}

/** El + de la ficha del cliente: abre una fila para cargar un automotor. */
export function NuevoAutomotor({ parte }: { readonly parte: string }) {
  const [abierto, setAbierto] = useState(false)
  const [estado, guardar] = useActionState(agregarAlCliente, null)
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
        aria-label="Agregar automotor"
        title="Agregar automotor"
      >
        <IconoMas />
      </button>
    )
  return (
    <form action={guardar} className="edicion-en-fila contacto-nuevo-fila">
      <input type="hidden" name="parte" value={parte} />
      <Campos onEscape={cerrar} />
      <Confirmar onCancelar={cerrar} etiqueta="Agregar" />
      <MensajeDeError estado={estado} />
    </form>
  )
}

/** Una fila de la ficha de la póliza: ✕ la quita de la póliza; sigue en el cliente. */
export function FilaDeAutomotorEnPoliza({ poliza, automotor }: { readonly poliza: string; readonly automotor: AutomotorDeFicha }) {
  const [estado, quitar] = useActionState(quitarDePoliza, null)
  return (
    <li className="contacto editable">
      <div>
        <span className="editable__valor">
          <VistaConModal automotor={automotor} poliza={poliza} />
          <form action={quitar}>
            <input type="hidden" name="poliza" value={poliza} />
            <input type="hidden" name="automotor" value={automotor.id} />
            <BotonEnviar className="boton-icono lapiz" aria-label={`Quitar ${nombre(automotor)} de la póliza`} title="Quitar de la póliza">
              <IconoCruz />
            </BotonEnviar>
          </form>
        </span>
        <MensajeDeError estado={estado} />
      </div>
    </li>
  )
}

/** El + de la póliza: elegir un automotor del tomador o cargar uno nuevo, que se suma también al tomador. */
export function SumarAutomotor({
  poliza,
  tomador,
  delTomador,
}: {
  readonly poliza: string
  readonly tomador: string
  readonly delTomador: readonly AutomotorDeFicha[]
}) {
  const [abierto, setAbierto] = useState(false)
  const [elegido, setElegido] = useState('')
  const [estado, guardar] = useActionState(sumarAPoliza, null)
  const cerrar = () => {
    setAbierto(false)
    setElegido('')
  }
  useCerrarAlGuardar(estado, cerrar)
  if (!abierto)
    return (
      <button
        type="button"
        className="boton-icono boton-icono--agregar"
        onClick={() => {
          setAbierto(true)
          setElegido(delTomador[0]?.id ?? 'nuevo')
        }}
        aria-label="Sumar automotor"
        title="Sumar automotor"
      >
        <IconoMas />
      </button>
    )
  return (
    <form action={guardar} className="edicion-en-fila contacto-nuevo-fila">
      <input type="hidden" name="poliza" value={poliza} />
      <input type="hidden" name="tomador" value={tomador} />
      <select
        name="automotor"
        value={elegido}
        onChange={(e) => {
          setElegido(e.target.value)
        }}
        aria-label="Automotor del tomador o uno nuevo"
        className="automotor-elegir"
        autoFocus
      >
        {delTomador.map((a) => (
          <option key={a.id} value={a.id}>
            {[nombre(a), descripcion(a)].filter((x) => x !== null).join(' · ')}
          </option>
        ))}
        <option value="nuevo">Nuevo automotor…</option>
      </select>
      {elegido === 'nuevo' ? <Campos onEscape={cerrar} /> : null}
      <Confirmar onCancelar={cerrar} etiqueta="Sumar" />
      <MensajeDeError estado={estado} />
    </form>
  )
}
