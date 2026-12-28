// Las filas de Tareas dentro de otra pantalla (la ficha de un cliente, una gestión, un
// siniestro, Inicio). Marcar una hecha funciona igual que en Tareas.

import type { TaskSummary, TeamMemberProfile } from '@del-campo/api'
import type { ReactNode } from 'react'

import { AvisosDeTareas } from './AvisosDeTareas'
import { FilaDeTarea } from './FilaDeTarea'

/** El marco: los avisos y los estilos de Tareas, en una columna angosta. */
export const MarcoDeTareas = ({ children }: { readonly children: ReactNode }) => (
  <div className="tareas tareas--angosta">
    <AvisosDeTareas>
      <ul className="lista-gestiones">{children}</ul>
    </AvisosDeTareas>
  </div>
)

export function ListaDeTareas({
  tareas,
  equipo,
  hoy,
}: {
  readonly tareas: readonly TaskSummary[]
  readonly equipo: readonly TeamMemberProfile[]
  readonly hoy: string
}) {
  return (
    <MarcoDeTareas>
      {tareas.map((t) => (
        <FilaDeTarea key={t.id} t={t} hoy={hoy} equipo={equipo} href={`/tareas/${t.id}`} />
      ))}
    </MarcoDeTareas>
  )
}
