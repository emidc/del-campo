// Panel lateral de una tarea, abierto desde la lista o el tablero con `?tarea=<id>`: el
// estado, Google Calendar, las asignaciones y la historia a la vista; los datos, plegados en un renglón. Lo
// demás (pasar con comentario, eliminar) queda en la ficha completa.

import type { ServiceCaseSummary, TaskDetail, TeamMemberProfile } from '@del-campo/api'
import { ESTADOS_DE_TAREA } from '@del-campo/api'
import Link from 'next/link'

import { TituloEditable } from '@/app/_componentes/Edicion'
import { IconoCruz } from '@/app/_componentes/Iconos'
import { Retrato } from '@/app/_componentes/Retrato'
import { renombrar } from '@/app/tareas/acciones'

import { Historia } from './[id]/Historia'
import { Asignaciones } from './Asignaciones'
import { asignacionesDeTarea } from './asignaciones-de-tarea'
import { BarraDeTarea } from './BarraDeTarea'
import { CalendarDeTarea } from './CalendarDeTarea'
import { CerrarConEscape } from './CerrarConEscape'
import { chipDeVencimiento } from './ChipDeVencimiento'
import { DatosDeTarea } from './DatosDeTarea'
import { diaDeCierre } from './filtros'
import { renglonesDeHistoria } from './historia'
import { HistoriaConNota } from './HistoriaConNota'
import { atajosDeFecha, vencimientoDeTarea } from './senales'

export function PanelDeTarea({
  tarea: t,
  equipo,
  integrantes,
  gestiones,
  hoy,
  yo,
  cerrar,
}: {
  readonly tarea: TaskDetail
  /** Todo el equipo, para las fotos de la historia. */
  readonly equipo: readonly TeamMemberProfile[]
  /** Quiénes pueden ser responsables. */
  readonly integrantes: readonly TeamMemberProfile[]
  readonly gestiones: readonly ServiceCaseSummary[]
  readonly hoy: string
  /** El correo de quien está en sesión. */
  readonly yo: string
  /** La misma pantalla sin el panel. */
  readonly cerrar: string
}) {
  const responsable = equipo.find((i) => i.userId === t.assignedUserId)
  return (
    <aside className="panel-tarea" aria-label={`Tarea: ${t.title}`}>
      <CerrarConEscape href={cerrar} />
      <header className="panel-tarea__cabecera">
        <div>
          <p className="antetitulo">Tarea</p>
          <TituloEditable titulo={t.title} etiqueta="Nombre de la tarea" accion={renombrar} ocultos={{ id: t.id }} />
          <p className="panel-tarea__cliente">
            {t.partyId === null ? 'Interna, sin cliente' : <Link href={`/parte/${t.partyId}`}>{t.partyName ?? 'sin nombre'}</Link>}
            {t.priority === 'ALTA' ? <span className="chip chip--alta">Prioridad alta</span> : null}
            {t.agentName === null ? null : <span className="chip chip--agente">La creó {t.agentName}</span>}
          </p>
        </div>
        <Link href={cerrar} scroll={false} className="boton-icono" aria-label="Cerrar panel" title="Cerrar (Esc)">
          <IconoCruz />
        </Link>
      </header>

      <div className="panel-tarea__cuerpo">
        <BarraDeTarea
          id={t.id}
          estado={t.status}
          nombres={ESTADOS_DE_TAREA}
          vence={chipDeVencimiento(vencimientoDeTarea(t, hoy))}
          cerrada={t.doneAt === null ? null : diaDeCierre(t.doneAt)}
          sinHacer={t.actions.filter((a) => a.status === 'PENDIENTE').length}
          cerrar={cerrar}
        />
        {t.status === 'HECHA' ? null : <CalendarDeTarea id={t.id} fecha={t.dueDate ?? hoy} />}

        <Asignaciones
          origen={{ type: 'TAREA', id: t.id }}
          asignaciones={asignacionesDeTarea(t.actions, hoy)}
          equipo={equipo}
          integrantes={integrantes}
          yo={yo}
          atajos={atajosDeFecha(hoy)}
          cerrada={t.status === 'HECHA'}
        />

        <details className="pliegue">
          <summary>
            <span className="pliegue__titulo">Datos</span>
            <span className="pliegue__resumen">
              {t.assignedUserId === null ? (
                'Sin responsable'
              ) : (
                <>
                  <Retrato usuario={t.assignedUserId} nombre={t.assignedName ?? ''} conFoto={responsable?.hasPhoto ?? false} tamano={22} />
                  {t.assignedName ?? 'integrante dado de baja'}
                </>
              )}
              {t.policyNumber === null ? null : ` · Póliza ${t.policyNumber}`}
            </span>
          </summary>
          <DatosDeTarea t={t} integrantes={integrantes} gestiones={gestiones} hoy={hoy} />
        </details>

        <HistoriaConNota id={t.id}>
          <Historia eventos={renglonesDeHistoria(t.events, equipo, hoy)} />
        </HistoriaConNota>
      </div>

      <footer className="panel-tarea__pie">
        <Link href={`/tareas/${t.id}`}>Abrir ficha completa</Link>
        <span className="meta">Pasar con comentario y eliminar</span>
      </footer>
    </aside>
  )
}
