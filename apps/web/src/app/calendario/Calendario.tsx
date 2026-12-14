'use client'

// La grilla del mes con sus modales. Al pasar sobre un día aparece «+» para crear un evento
// que empieza ese día; al hacer clic en un evento se abre para editarlo. Las tareas llevan a
// su ficha. Con `?evento=` en la URL (desde Inicio o desde Google Calendar) el evento llega
// abierto.

import type { TeamEvent } from '@del-campo/api'
import Link from 'next/link'
import { useState } from 'react'

import { ocupa, type DiaDeLaGrilla } from './mes'
import { ModalDeEvento, type Avisos } from './ModalDeEvento'
import type { Integrante, Opcion } from './FormularioDeEvento'

export interface TareaDelCalendario {
  readonly id: string
  readonly titulo: string
  readonly vence: string
}

type Abierto = { readonly tipo: 'nuevo'; readonly fecha: string } | { readonly tipo: 'editar'; readonly evento: TeamEvent } | null

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const DIAS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
/** Cuántos renglones muestra un día antes de «+N más». */
const VISIBLES = 4

export function Calendario({
  semanas,
  hoy,
  eventos,
  tareas,
  tipos,
  etiquetasDeTipo,
  integrantes,
  avisos,
  diasLargos,
  eventoInicial,
}: {
  readonly semanas: readonly (readonly DiaDeLaGrilla[])[]
  readonly hoy: string
  readonly eventos: readonly TeamEvent[]
  readonly tareas: readonly TareaDelCalendario[]
  readonly tipos: readonly Opcion[]
  readonly etiquetasDeTipo: Readonly<Record<string, string>>
  readonly integrantes: readonly Integrante[]
  readonly avisos: Avisos
  /** «domingo 13 de diciembre» por fecha, para los lectores de pantalla. */
  readonly diasLargos: Readonly<Record<string, string>>
  readonly eventoInicial: string | null
}) {
  const [abierto, setAbierto] = useState<Abierto>(() => {
    const evento = eventos.find((e) => e.id === eventoInicial)
    return evento === undefined ? null : { tipo: 'editar', evento }
  })
  const [desplegados, setDesplegados] = useState<ReadonlySet<string>>(new Set())

  return (
    <>
      <div className="desborde">
        <table className="calendario">
          <thead>
            <tr>
              {DIAS.map((d) => (
                <th key={d} scope="col">
                  {d}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {semanas.map((semana) => (
              <tr key={semana[0]?.fecha}>
                {semana.map((dia, columna) => {
                  // Primero los que empezaron antes (así una barra de varios días no salta de
                  // renglón), después por hora; los de todo el día van antes que los con hora.
                  const delDia = eventos
                    .filter((e) => ocupa(e.startsOn, e.endsOn, dia.fecha))
                    .toSorted((a, b) => a.startsOn.localeCompare(b.startsOn) || (a.startsAt ?? '').localeCompare(b.startsAt ?? ''))
                  const tareasDelDia = tareas.filter((t) => t.vence === dia.fecha)
                  const total = delDia.length + tareasDelDia.length
                  const todos = desplegados.has(dia.fecha) || total <= VISIBLES
                  const lugar = todos ? total : VISIBLES - 1
                  const eventosVisibles = delDia.slice(0, lugar)
                  const tareasVisibles = tareasDelDia.slice(0, Math.max(0, lugar - eventosVisibles.length))
                  const largo = diasLargos[dia.fecha] ?? dia.fecha
                  const clases = ['calendario__dia', dia.delMes ? null : 'calendario__dia--fuera', dia.fecha === hoy ? 'calendario__dia--hoy' : null]
                    .filter((c) => c !== null)
                    .join(' ')
                  return (
                    <td key={dia.fecha} className={clases} aria-current={dia.fecha === hoy ? 'date' : undefined}>
                      <div className="calendario__cabeza">
                        <span className="calendario__numero">
                          {dia.fecha === hoy ? <span className="sr">Hoy, </span> : null}
                          {Number(dia.fecha.slice(8, 10))}
                          {!dia.delMes && dia.fecha.endsWith('-01') ? <span className="calendario__mes-corto"> {MESES_CORTOS[Number(dia.fecha.slice(5, 7)) - 1]}</span> : null}
                        </span>
                        <button
                          type="button"
                          className="calendario__agregar"
                          aria-label={`Nuevo evento el ${largo}`}
                          title="Nuevo evento"
                          onClick={() => {
                            setAbierto({ tipo: 'nuevo', fecha: dia.fecha })
                          }}
                        >
                          +
                        </button>
                      </div>
                      <ul className="calendario__items">
                        {eventosVisibles.map((e) => {
                          const continua = e.startsOn < dia.fecha
                          // Un evento de varios días muestra el nombre el primer día y cada lunes.
                          const conTexto = !continua || columna === 0
                          const sigueManana = e.endsOn > dia.fecha && columna < semana.length - 1
                          return (
                            <li key={e.id}>
                              <button
                                type="button"
                                className={`calendario__evento calendario__evento--${e.kind.toLowerCase()}${continua ? ' calendario__evento--sigue' : ''}${sigueManana ? ' calendario__evento--seguira' : ''}`}
                                title={`${etiquetasDeTipo[e.kind] ?? ''}: ${e.title}`}
                                onClick={() => {
                                  setAbierto({ tipo: 'editar', evento: e })
                                }}
                              >
                                {e.startsAt === null || !conTexto ? null : <span className="calendario__hora">{e.startsAt}</span>}
                                <span className={conTexto ? 'calendario__texto' : 'sr'}>{e.title}</span>
                                <span className="sr"> · {etiquetasDeTipo[e.kind]}</span>
                              </button>
                            </li>
                          )
                        })}
                        {tareasVisibles.map((t) => (
                          <li key={t.id}>
                            <Link className="calendario__tarea" href={`/tareas/${t.id}`} title={`Tarea: ${t.titulo}`}>
                              <span className="calendario__casilla" aria-hidden="true" />
                              <span className="sr">Tarea: </span>
                              <span className="calendario__texto">{t.titulo}</span>
                            </Link>
                          </li>
                        ))}
                        {todos ? null : (
                          <li>
                            <button
                              type="button"
                              className="calendario__mas"
                              onClick={() => {
                                setDesplegados(new Set([...desplegados, dia.fecha]))
                              }}
                            >
                              +{total - lugar} más
                            </button>
                          </li>
                        )}
                      </ul>
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {abierto === null ? null : (
        <ModalDeEvento
          key={abierto.tipo === 'nuevo' ? `nuevo-${abierto.fecha}` : abierto.evento.id}
          abierto={abierto}
          diasLargos={diasLargos}
          tipos={tipos}
          etiquetasDeTipo={etiquetasDeTipo}
          integrantes={integrantes}
          avisos={avisos}
          alCerrar={() => {
            setAbierto(null)
          }}
        />
      )}
    </>
  )
}
