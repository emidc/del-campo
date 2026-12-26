'use client'

// El control de la póliza nueva, dentro del próximo paso: qué cambió respecto de la anterior.
// Se tilda lo que no coincide con lo acordado y sale el reclamo a la compañía; sin nada
// tildado, la persona da por controlada la póliza. Lo tildado no se guarda.

import type { Comparacion, DatoControlado } from '@del-campo/api'
import { useCallback, useState, useTransition } from 'react'

import { ModalDeMail, type ResultadoDelEnvio } from '@/app/_componentes/ModalDeMail'
import { tildarRequisitoDeRenovacion } from '@/app/gestiones/acciones'
import { enviarReclamo, prepararReclamo } from '@/app/gestiones/mail-acciones'

import { TEXTOS } from './MailDeRenovacion'

const FALTAN: Readonly<Record<NonNullable<Comparacion['sinCoberturas']>, string>> = {
  ANTERIOR: 'Faltan cargar las coberturas de la póliza anterior',
  NUEVA: 'Faltan cargar las coberturas de la póliza nueva',
  LAS_DOS: 'Faltan cargar las coberturas de las dos pólizas',
}

export function ControlDePoliza({
  gestion,
  requisito,
  comparacion: c,
}: {
  readonly gestion: string
  readonly requisito: string
  readonly comparacion: Comparacion
}) {
  const [tildadas, setTildadas] = useState<readonly string[]>([])
  const [error, setError] = useState<string | null>(null)
  const [guardando, empezar] = useTransition()
  const preparar = useCallback(() => prepararReclamo(gestion, tildadas), [gestion, tildadas])
  const enviar = useCallback((previo: ResultadoDelEnvio, form: FormData) => enviarReclamo(tildadas, previo, form), [tildadas])

  const alternar = (clave: string) => {
    setTildadas((lista) => (lista.includes(clave) ? lista.filter((x) => x !== clave) : [...lista, clave]))
  }
  const controlada = () => {
    setError(null)
    empezar(async () => {
      const r = await tildarRequisitoDeRenovacion(gestion, requisito, true)
      if (r !== null && !r.ok) setError(r.error)
    })
  }

  const filas = (datos: readonly DatoControlado[]) =>
    datos.map((d) => (
      <tr key={d.clave}>
        <td className="control-poliza__casilla">
          <input
            type="checkbox"
            checked={tildadas.includes(d.clave)}
            onChange={() => {
              alternar(d.clave)
            }}
            aria-label={`Reclamar ${d.que}${d.detalle === null ? '' : `, ${d.detalle}`}: de ${d.antes ?? 'no figura'} a ${d.ahora ?? 'no figura'}`}
          />
        </td>
        <th scope="row">
          {d.que}
          {d.detalle === null ? null : <span className="meta">{d.detalle}</span>}
          {d.aviso === null ? null : (
            <span className="control-poliza__aviso">
              <span className="chip chip--plazo chip--por-vencer">{d.aviso}</span>
            </span>
          )}
        </th>
        <td className="control-poliza__antes">{d.antes ?? 'No figura'}</td>
        <td className="control-poliza__ahora" title={d.fuente ?? undefined}>
          {d.ahora ?? 'No figura'}
          {d.aviso === null || d.fuente === null ? null : (
            <span className="meta">
              {d.ahora === null ? 'En la anterior: ' : ''}
              {d.fuente}
            </span>
          )}
        </td>
      </tr>
    ))

  const tabla = (titulo: string, datos: readonly DatoControlado[], visible = true) =>
    datos.length === 0 ? null : (
      <div className="desborde">
        <table>
          <caption className={visible ? undefined : 'sr'}>{titulo}</caption>
          <thead>
            <tr>
              <th scope="col">Reclamar</th>
              <th scope="col">Qué</th>
              <th scope="col">Anterior</th>
              <th scope="col">Nueva</th>
            </tr>
          </thead>
          <tbody>{filas(datos)}</tbody>
        </table>
      </div>
    )

  return (
    <div className="control-poliza">
      {c.sinCoberturas === null ? null : (
        <p className="estado estado--aviso">
          {FALTAN[c.sinCoberturas]}: sólo se comparan los datos generales. Pedile a Dot que las cargue desde el PDF o controlá esa parte a mano.
        </p>
      )}
      <p className="meta">Tildá lo que no coincide con lo acordado.</p>
      {tabla('Para revisar', c.revisar)}
      {tabla('Otros cambios', c.otros)}
      {c.revisar.length > 0 || c.sinCoberturas !== null ? null : <p className="meta">En los datos cargados no hay cambios que perjudiquen al cliente.</p>}
      {c.iguales.length === 0 ? null : (
        <details className="reglas">
          <summary>
            {c.iguales.length === 1 ? '1 dato sin cambios' : `${String(c.iguales.length)} datos sin cambios`}: revisá que no falte algo que se había acordado cambiar
          </summary>
          {tabla('Sin cambios', c.iguales, false)}
        </details>
      )}
      {error === null ? null : (
        <p className="estado estado--aviso" role="alert">
          {error}
        </p>
      )}
      <div className="fila fila--fin" aria-live="polite">
        {tildadas.length === 0 ? (
          <button type="button" className="boton boton--chico" onClick={controlada} disabled={guardando} aria-busy={guardando}>
            {c.sinCoberturas === null ? 'Está como se acordó' : 'La controlé con el PDF'}
          </button>
        ) : (
          <ModalDeMail
            gestion={gestion}
            boton={`Reclamar a la compañía (${String(tildadas.length)})`}
            secundario={false}
            textos={TEXTOS}
            preparar={preparar}
            accion={enviar}
          />
        )}
      </div>
    </div>
  )
}
