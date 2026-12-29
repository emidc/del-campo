// El recuadro «Asignaciones» de la ficha de una gestión, un siniestro o una oportunidad.

import type { Principal, TeamMember, TeamMemberProfile } from '@del-campo/api'
import { asignacionesDeGestion } from '@del-campo/api'

import { consultar } from '@/lib/sesion'

import { Asignaciones } from './Asignaciones'
import { asignacionesDeTarea } from './asignaciones-de-tarea'
import { AvisosDeTareas } from './AvisosDeTareas'
import { atajosDeFecha } from './senales'

export async function AsignacionesDeGestion({
  principal,
  gestion,
  equipo,
  asignables,
  hoy,
  cerrada,
}: {
  readonly principal: Principal
  readonly gestion: string
  readonly equipo: readonly TeamMemberProfile[]
  /** A quiénes se les puede asignar: los que ven al cliente. */
  readonly asignables: readonly TeamMember[]
  readonly hoy: string
  readonly cerrada: boolean
}) {
  const asignaciones = await consultar(asignacionesDeGestion(principal, gestion))
  const pueden = new Set(asignables.map((i) => i.userId))
  return (
    <div className="tarjeta tareas tareas--angosta">
      <AvisosDeTareas>
        <Asignaciones
          origen={{ type: 'GESTION', id: gestion }}
          asignaciones={asignacionesDeTarea(asignaciones, hoy)}
          equipo={equipo}
          integrantes={equipo.filter((i) => pueden.has(i.userId))}
          yo={principal.email}
          atajos={atajosDeFecha(hoy)}
          cerrada={cerrada}
        />
      </AvisosDeTareas>
    </div>
  )
}
