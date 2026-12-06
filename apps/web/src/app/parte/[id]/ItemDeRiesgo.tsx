'use client'

// T-0061 — Los formularios de un ítem de las listas de riesgos: editar todas sus columnas,
// agregar uno nuevo, comentarlo y darlo de baja o reactivarlo.

import type { RiskListColumn } from '@del-campo/api'
import { useActionState, useEffect, useRef, useState } from 'react'

import { BotonEnviar } from '@/app/_componentes/BotonEnviar'
import type { Resultado } from '@/app/_componentes/Edicion'
import { IconoLapiz, IconoMas } from '@/app/_componentes/Iconos'

import { bajaDeItem, comentarItem, crearItem, editarItem } from './acciones-riesgos'

const useAlGuardar = (estado: Resultado, alGuardar: () => void): void => {
  const ultimo = useRef<Resultado>(null)
  useEffect(() => {
    if (estado !== ultimo.current && estado?.ok === true) alGuardar()
    ultimo.current = estado
  }, [estado, alGuardar])
}

const MensajeDeError = ({ estado }: { readonly estado: Resultado }) =>
  estado?.ok === false ? (
    <p className="error-en-fila" role="alert">
      {estado.error}
    </p>
  ) : null

const NIVELES: readonly string[] = ['1', '2', '3', '4', '5']

/** Un nivel o una opción: lista desplegable. Un valor viejo que no es opción se ofrece igual, marcado. */
const Eleccion = ({ columna, valor }: { readonly columna: RiskListColumn; readonly valor: string }) => {
  const opciones = columna.kind === 'nivel' ? NIVELES : (columna.options ?? [])
  return (
    <select id={`campo_${columna.key}`} name={`campo_${columna.key}`} defaultValue={valor}>
      <option value="">—</option>
      {valor !== '' && !opciones.includes(valor) ? <option value={valor}>{valor} (valor anterior, elegí otro)</option> : null}
      {opciones.map((o) => (
        <option key={o} value={o}>
          {o}
        </option>
      ))}
    </select>
  )
}

const Etiquetas = ({ columna, valor }: { readonly columna: RiskListColumn; readonly valor: string }) => {
  const marcadas = valor.split(',').map((v) => v.trim())
  return (
    <fieldset className="fila" id={`campo_${columna.key}`}>
      {(columna.options ?? []).map((o) => (
        <label key={o}>
          <input type="checkbox" name={`campo_${columna.key}`} value={o} defaultChecked={marcadas.includes(o)} /> {o}
        </label>
      ))}
    </fieldset>
  )
}

const ES_FECHA = /^\d{4}-\d{2}-\d{2}$/

/** Un día. Un plazo viejo en texto («30 días») no entra en el calendario: se avisa y pasa al disparador. */
const Fecha = ({ columna, valor }: { readonly columna: RiskListColumn; readonly valor: string }) => (
  <>
    <input type="date" id={`campo_${columna.key}`} name={`campo_${columna.key}`} defaultValue={ES_FECHA.test(valor) ? valor : ''} />
    {valor !== '' && !ES_FECHA.test(valor) ? <p className="meta">Decía «{valor}»: elegí la fecha; el texto queda en el disparador.</p> : null}
  </>
)

const Campo = ({ columna, valor }: { readonly columna: RiskListColumn; readonly valor: string }) => {
  const nombre = `campo_${columna.key}`
  if (columna.kind === 'fecha') return <Fecha columna={columna} valor={valor} />
  if (columna.kind === 'nivel' || columna.kind === 'opcion') return <Eleccion columna={columna} valor={valor} />
  if (columna.kind === 'etiquetas') return <Etiquetas columna={columna} valor={valor} />
  if (columna.long === true) return <textarea id={nombre} name={nombre} defaultValue={valor} rows={3} maxLength={4000} />
  return <input id={nombre} name={nombre} defaultValue={valor} maxLength={4000} />
}

// Una fecha objetivo vieja en texto se ofrece como disparador, si no hay otro.
const conDisparador = (valores: Readonly<Record<string, string>>): Readonly<Record<string, string>> => {
  const plazo = valores.fecha_objetivo
  return plazo === undefined || ES_FECHA.test(plazo) || (valores.disparador ?? '') !== '' ? valores : { ...valores, disparador: plazo }
}

const Campos = ({ columnas, valores: crudos }: { readonly columnas: readonly RiskListColumn[]; readonly valores: Readonly<Record<string, string>> }) => {
  const valores = conDisparador(crudos)
  return (
  <div className="campos-riesgo">
    {columnas.map((c) => (
      <div key={c.key} className={c.long === true ? 'campo campo--ancho' : 'campo'}>
        <label htmlFor={`campo_${c.key}`}>
          {c.label}
          {c.kind === 'nivel' ? ' (1 a 5)' : ''}
        </label>
        <Campo columna={c} valor={valores[c.key] ?? ''} />
      </div>
    ))}
  </div>
  )
}

export function EditarItem({
  parte,
  lista,
  item,
  columnas,
  valores,
}: {
  readonly parte: string
  readonly lista: string
  readonly item: string
  readonly columnas: readonly RiskListColumn[]
  readonly valores: Readonly<Record<string, string>>
}) {
  const [abierto, setAbierto] = useState(false)
  const [estado, guardar] = useActionState(editarItem, null)
  useAlGuardar(estado, () => { setAbierto(false) })
  if (!abierto)
    return (
      <button type="button" className="boton boton--secundario boton--chico" onClick={() => { setAbierto(true) }}>
        <IconoLapiz /> Editar
      </button>
    )
  return (
    <form action={guardar} className="formulario-riesgo">
      <input type="hidden" name="parte" value={parte} />
      <input type="hidden" name="lista" value={lista} />
      <input type="hidden" name="item" value={item} />
      <Campos columnas={columnas} valores={valores} />
      <div className="fila">
        <BotonEnviar className="boton boton--chico">Guardar</BotonEnviar>
        <button type="button" className="boton boton--secundario boton--chico" onClick={() => { setAbierto(false) }}>
          Cancelar
        </button>
      </div>
      <MensajeDeError estado={estado} />
    </form>
  )
}

export function NuevoItem({
  parte,
  lista,
  nombre,
  codigoSugerido,
  columnas,
}: {
  readonly parte: string
  readonly lista: string
  readonly nombre: string
  readonly codigoSugerido: string
  readonly columnas: readonly RiskListColumn[]
}) {
  const [abierto, setAbierto] = useState(false)
  const [estado, guardar] = useActionState(crearItem, null)
  useAlGuardar(estado, () => { setAbierto(false) })
  if (!abierto)
    return (
      <button type="button" className="boton boton--chico" onClick={() => { setAbierto(true) }}>
        <IconoMas /> Agregar a {nombre}
      </button>
    )
  return (
    <form action={guardar} className="formulario-riesgo tarjeta">
      <h3>Nuevo ítem en {nombre}</h3>
      <input type="hidden" name="parte" value={parte} />
      <input type="hidden" name="lista" value={lista} />
      <div className="campo">
        <label htmlFor="codigo">Código</label>
        <input id="codigo" name="codigo" defaultValue={codigoSugerido} required maxLength={10} />
      </div>
      <Campos columnas={columnas} valores={{}} />
      <div className="fila">
        <BotonEnviar className="boton boton--chico">Agregar</BotonEnviar>
        <button type="button" className="boton boton--secundario boton--chico" onClick={() => { setAbierto(false) }}>
          Cancelar
        </button>
      </div>
      <MensajeDeError estado={estado} />
    </form>
  )
}

/** `conPortal`: el ítem se ve en el portal de la empresa, y el comentario puede ir para ella. */
export function ComentarItem({ parte, item, conPortal = false }: { readonly parte: string; readonly item: string; readonly conPortal?: boolean }) {
  const [estado, guardar] = useActionState(comentarItem, null)
  const formulario = useRef<HTMLFormElement>(null)
  useAlGuardar(estado, () => { formulario.current?.reset() })
  return (
    <form action={guardar} ref={formulario} className="formulario-riesgo">
      <input type="hidden" name="parte" value={parte} />
      <input type="hidden" name="item" value={item} />
      <div className="campo campo--ancho">
        <label htmlFor={`comentario-${item}`}>Comentario</label>
        <textarea id={`comentario-${item}`} name="comentario" rows={2} maxLength={4000} required />
      </div>
      <div className="fila">
        {conPortal ? (
          <label className="casilla-con-texto">
            <input type="checkbox" name="para_empresa" value="si" /> Para la empresa (se ve en su portal)
          </label>
        ) : null}
        <BotonEnviar className="boton boton--secundario boton--chico">Comentar</BotonEnviar>
      </div>
      <MensajeDeError estado={estado} />
    </form>
  )
}

export function BajaDeItem({ parte, item, dadoDeBaja }: { readonly parte: string; readonly item: string; readonly dadoDeBaja: boolean }) {
  const [estado, guardar] = useActionState(bajaDeItem, null)
  return (
    <form action={guardar}>
      <input type="hidden" name="parte" value={parte} />
      <input type="hidden" name="item" value={item} />
      <input type="hidden" name="baja" value={dadoDeBaja ? 'no' : 'si'} />
      <BotonEnviar className={dadoDeBaja ? 'boton boton--secundario boton--chico' : 'boton boton--secundario boton--chico boton--peligro-suave'}>
        {dadoDeBaja ? 'Reactivar' : 'Dar de baja'}
      </BotonEnviar>
      <MensajeDeError estado={estado} />
    </form>
  )
}
