'use client'

// Las asignaciones de una tarea o de una gestión, en el panel y en la ficha: cada parte que se le pidió a
// alguien, para cuándo y si ya está. Cada uno marca la suya; quien la pidió puede quitarla.

import type { AssignmentOrigin, TaskAction, TeamMemberProfile } from '@del-campo/api'
import { useState, useTransition } from 'react'

import { IconoMas } from '@/app/_componentes/Iconos'
import { Retrato } from '@/app/_componentes/Retrato'
import { asignar, quitarParte } from '@/app/tareas/acciones'

import { useAvisos } from './AvisosDeTareas'
import { MarcarAsignacion, PuntoDeAsignacion } from './MarcarAsignacion'
import type { Atajo } from './senales'

export interface AsignacionDeTarea extends TaskAction {
  /** El chip del vencimiento; `null` si no tiene fecha o ya está hecha. */
  readonly vence: { readonly clase: string; readonly texto: string } | null
  /** «28/12/2026», si está hecha. */
  readonly hechaEl: string | null
}

export function Asignaciones({
  origen,
  asignaciones,
  equipo,
  integrantes,
  yo,
  atajos,
  cerrada,
}: {
  readonly origen: AssignmentOrigin
  readonly asignaciones: readonly AsignacionDeTarea[]
  /** Todo el equipo, para las fotos. */
  readonly equipo: readonly TeamMemberProfile[]
  /** A quiénes se les puede asignar. */
  readonly integrantes: readonly TeamMemberProfile[]
  /** El correo de quien está en sesión. */
  readonly yo: string
  readonly atajos: readonly Atajo[]
  /** La tarea está hecha o la gestión, cerrada: ya no se asigna. */
  readonly cerrada: boolean
}) {
  const { avisar } = useAvisos()
  const [asignando, setAsignando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [enCurso, iniciar] = useTransition()
  const hechas = asignaciones.filter((a) => a.status === 'HECHA').length
  const cuantas = asignaciones.length

  const quitar = (a: AsignacionDeTarea) => {
    if (enCurso) return
    iniciar(async () => {
      const r = await quitarParte(origen, a.id)
      if (r?.ok === false) avisar({ texto: r.error, error: true })
      else
        avisar({
          texto: 'Asignación quitada.',
          deshacer: () => asignar({ origen, persona: a.assignedUserId, que: a.description, vence: a.dueDate ?? '' }),
        })
    })
  }

  return (
    <section aria-labelledby="asignaciones">
      <div className="asignaciones__cabeza">
        <h2 id="asignaciones">Asignaciones</h2>
        {cuantas === 0 ? null : (
          <>
            <span className="asignaciones__avance" aria-hidden="true">
              <i style={{ width: `${String((hechas / cuantas) * 100)}%` }} />
            </span>
            <span className="meta">
              {hechas} de {cuantas}
              <span className="sr"> hechas</span>
            </span>
          </>
        )}
      </div>
      {cuantas === 0 && !asignando ? (
        <p className="meta">{cerrada ? 'No tuvo asignaciones.' : `Pedile algo puntual de esta ${origen.type === 'TAREA' ? 'tarea' : 'gestión'} a alguien del equipo. Le aparece en Asignaciones.`}</p>
      ) : null}
      {cuantas === 0 ? null : (
        <ul className="asignaciones">
          {asignaciones.map((a) => {
            const hecha = a.status === 'HECHA'
            const nombre = a.assignedToMe ? 'Vos' : (a.assignedName ?? 'integrante dado de baja')
            return (
              <li key={a.id} className={hecha ? 'asignacion asignacion--hecha' : 'asignacion'}>
                {!hecha && a.assignedToMe && !cerrada ? (
                  <MarcarAsignacion origen={origen} asignacion={a.id} que={a.description} />
                ) : (
                  <PuntoDeAsignacion hecha={hecha} {...(hecha ? {} : { titulo: `La marca hecha ${nombre}` })} />
                )}
                <div>
                  <p className="asignacion__que">{a.description}</p>
                  <p className="asignacion__de">
                    <Retrato
                      usuario={a.assignedUserId}
                      nombre={a.assignedName ?? '?'}
                      conFoto={equipo.find((i) => i.userId === a.assignedUserId)?.hasPhoto ?? false}
                      tamano={20}
                    />
                    <span>
                      {nombre}
                      {a.hechaEl === null ? '' : ` · hecha el ${a.hechaEl}`}
                      {a.outcome === null ? '' : ` · ${a.outcome}`}
                    </span>
                    {!hecha && a.requestedByMe && !cerrada ? (
                      <button
                        type="button"
                        className="liso liso--rojo asignacion__quitar"
                        aria-label={`Quitar la asignación de ${nombre}: ${a.description}`}
                        onClick={() => {
                          quitar(a)
                        }}
                      >
                        Quitar
                      </button>
                    ) : null}
                  </p>
                </div>
                {a.vence === null ? null : <span className={a.vence.clase}>{a.vence.texto}</span>}
              </li>
            )
          })}
        </ul>
      )}
      {cerrada ? null : asignando ? (
        <form
          className="alta-de-asignacion"
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            e.preventDefault()
            setAsignando(false)
          }}
          onSubmit={(e) => {
            e.preventDefault()
            if (enCurso) return
            const form = new FormData(e.currentTarget)
            const dato = (campo: string): string => {
              const valor = form.get(campo)
              return typeof valor === 'string' ? valor : ''
            }
            iniciar(async () => {
              const persona = dato('persona')
              const r = await asignar({ origen, persona, que: dato('que'), vence: dato('vence') })
              if (r?.ok === false) {
                setError(r.error)
                return
              }
              const quien = integrantes.find((i) => i.userId === persona)
              setAsignando(false)
              avisar({ texto: quien === undefined || quien.email === yo ? 'Asignación agregada.' : `Asignada a ${quien.name}. Le aparece en Asignaciones.` })
            })
          }}
        >
          <input name="que" required maxLength={2000} autoFocus aria-label="Qué hay que hacer" placeholder="¿Qué hay que hacer?" autoComplete="off" />
          <div className="gente" role="radiogroup" aria-label="Para quién">
            {integrantes.map((i) => (
              <label key={i.userId}>
                <input type="radio" name="persona" value={i.userId} required />
                <Retrato usuario={i.userId} nombre={i.name} conFoto={i.hasPhoto} tamano={26} />
                {i.email === yo ? 'Vos' : i.name}
              </label>
            ))}
          </div>
          {error === null ? null : (
            <p className="error-en-fila" role="alert">
              {error}
            </p>
          )}
          <div className="alta-de-asignacion__pie">
            <select name="vence" className="pastilla" aria-label="Vence" defaultValue="">
              <option value="">Sin fecha</option>
              {atajos.map((a, n) => (
                <option key={a.etiqueta} value={a.fecha}>
                  {n === 0 ? 'Vence hoy' : a.etiqueta === 'Lunes' ? 'El lunes' : a.etiqueta}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="liso"
              onClick={() => {
                setAsignando(false)
              }}
            >
              Cancelar
            </button>
            <button type="submit" className="boton boton--chico" disabled={enCurso}>
              Asignar
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          className="liso asignaciones__sumar"
          onClick={() => {
            setError(null)
            setAsignando(true)
          }}
        >
          <IconoMas />
          Asignar a alguien
        </button>
      )}
    </section>
  )
}
