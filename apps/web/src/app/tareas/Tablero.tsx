'use client'

// Tablero de tareas: una columna por estado y una tarjeta por tarea. Al soltar una tarjeta
// en otra columna se guarda el estado con la misma acción que la ficha; si falla, la
// tarjeta vuelve a su columna y se muestra el error. Tocar una tarjeta abre su panel.

import type { TaskStatus, TaskSummary, TeamMemberProfile } from '@del-campo/api'
import Link from 'next/link'
import { useState, useTransition } from 'react'

import { PersonaEnLista } from '@/app/_componentes/Retrato'
import { editarCampo } from '@/app/tareas/acciones'

const ESTADOS: readonly TaskStatus[] = ['PENDIENTE', 'EN_CURSO', 'TRABADA', 'EN_REVISION', 'HECHA']

export function Tablero({
  tareas,
  nombres,
  vencimientos,
  integrantes,
  enlaces,
  abierta,
}: {
  readonly tareas: readonly TaskSummary[]
  readonly nombres: Readonly<Record<TaskStatus, string>>
  /** El chip del vencimiento de cada tarea, por id; las que no tienen fecha no están. */
  readonly vencimientos: Readonly<Record<string, { readonly clase: string; readonly texto: string }>>
  /** Foto y nombre de cada integrante, por id. */
  readonly integrantes: Readonly<Record<string, TeamMemberProfile>>
  /** A dónde lleva cada tarjeta, por id: la misma pantalla con su panel abierto. */
  readonly enlaces: Readonly<Record<string, string>>
  /** La tarea cuyo panel está abierto. */
  readonly abierta: string | null
}) {
  const [estados, setEstados] = useState<Readonly<Record<string, TaskStatus>>>(() =>
    Object.fromEntries(tareas.map((t) => [t.id, t.status])),
  )
  const [arrastrada, setArrastrada] = useState<string | null>(null)
  const [destino, setDestino] = useState<TaskStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [, iniciar] = useTransition()

  const estadoDe = (t: TaskSummary): TaskStatus => estados[t.id] ?? t.status

  const mover = (id: string, hacia: TaskStatus) => {
    const tarea = tareas.find((t) => t.id === id)
    if (tarea === undefined) return
    const desde = estadoDe(tarea)
    if (desde === hacia) return
    setEstados((previos) => ({ ...previos, [id]: hacia }))
    setError(null)
    iniciar(async () => {
      const form = new FormData()
      form.set('id', id)
      form.set('campo', 'estado')
      form.set('valor', hacia)
      const resultado = await editarCampo(null, form)
      if (resultado?.ok === false) {
        setEstados((previos) => ({ ...previos, [id]: desde }))
        setError(`No se pudo mover «${tarea.title}». ${resultado.error}`)
      }
    })
  }

  return (
    <>
      {error === null ? null : (
        <p className="estado estado--aviso" role="alert">
          {error}
        </p>
      )}
      <div className="tablero">
        {ESTADOS.map((estado) => {
          const columna = tareas.filter((t) => estadoDe(t) === estado)
          return (
            <section
              key={estado}
              className={destino === estado ? 'tablero__columna tablero__columna--destino' : 'tablero__columna'}
              aria-label={nombres[estado]}
              onDragOver={(e) => {
                if (arrastrada === null) return
                e.preventDefault()
                setDestino(estado)
              }}
              onDragLeave={() => { setDestino((d) => (d === estado ? null : d)); }}
              onDrop={(e) => {
                e.preventDefault()
                const id = arrastrada ?? e.dataTransfer.getData('text/plain')
                setArrastrada(null)
                setDestino(null)
                if (id !== '') mover(id, estado)
              }}
            >
              <h2 className="tablero__titulo">
                {nombres[estado]} <span className="meta">({columna.length})</span>
              </h2>
              {columna.map((t) => {
                const vence = estadoDe(t) === 'HECHA' ? undefined : vencimientos[t.id]
                return (
                <article
                  key={t.id}
                  className={[
                    'tarjeta-tarea',
                    arrastrada === t.id ? 'tarjeta-tarea--arrastrada' : '',
                    abierta === t.id ? 'tarjeta-tarea--abierta' : '',
                  ].join(' ').trim()}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', t.id)
                    e.dataTransfer.effectAllowed = 'move'
                    setArrastrada(t.id)
                  }}
                  onDragEnd={() => {
                    setArrastrada(null)
                    setDestino(null)
                  }}
                >
                  <Link
                    href={enlaces[t.id] ?? `/tareas/${t.id}`}
                    scroll={false}
                    draggable={false}
                    className="tarjeta-tarea__titulo"
                    aria-current={abierta === t.id ? 'true' : undefined}
                  >
                    {t.title}
                  </Link>
                  {t.partyName === null ? null : <p className="tarjeta-tarea__cliente">{t.partyName}</p>}
                  <p className="meta">
                    {t.assignedUserId === null ? (
                      'Sin responsable'
                    ) : (
                      <PersonaEnLista integrante={integrantes[t.assignedUserId]} reemplazo={t.assignedName ?? 'integrante dado de baja'} />
                    )}
                  </p>
                  <div className="chips">
                    {t.priority === 'ALTA' ? <span className="chip chip--alta">Prioridad alta</span> : null}
                    {vence === undefined ? null : <span className={vence.clase}>{vence.texto}</span>}
                  </div>
                </article>
                )
              })}
            </section>
          )
        })}
      </div>
    </>
  )
}
